/**
 * v7.5.2 / v7.5.3 — daily step "public-feeds" (CPSC, EIA, FEMA, USGS). Each source runs on its own, inside
 * the step's budget, and reports one line. A source that fails is reported
 * and retried tomorrow; it never blocks the others.
 *
 * Writes FeedItem rows only (upsert on sourceId, so re-runs are idempotent).
 * Reads no owner data and sends nothing.
 */
import { prisma } from '@/lib/db'
import { classifyRecall, fetchRecalls } from './recalls'
import { fetchFuelRows, latestFuelPrices } from './fuel'
import { countiesFor, fetchRecentDeclarations } from './fema'
import { fetchDaily, levelChange } from './water'

const DAY = 24 * 60 * 60 * 1000

export interface SourceResult {
  source: string
  status: 'ok' | 'skipped' | 'failed'
  written: number
  detail: string
}

async function upsert(item: {
  source: string
  sourceId: string
  kind: string
  state?: string | null
  jurisdictionId?: string | null
  publishedAt?: Date | null
  facts: object
  url?: string | null
}) {
  await prisma.feedItem.upsert({
    where: { sourceId: item.sourceId },
    create: { ...item, retrievedAt: new Date() },
    update: { facts: item.facts, url: item.url, publishedAt: item.publishedAt, retrievedAt: new Date() },
  })
}

export async function refreshRecalls(now = new Date()): Promise<SourceResult> {
  if (process.env.DISABLE_FEED_CPSC === 'true') return { source: 'cpsc', status: 'skipped', written: 0, detail: 'DISABLE_FEED_CPSC' }
  try {
    const recalls = await fetchRecalls(new Date(now.getTime() - 8 * DAY), now)
    let written = 0
    for (const r of recalls) {
      const item = classifyRecall(r)
      if (!item) continue
      await upsert({
        source: 'cpsc',
        sourceId: item.sourceId,
        kind: 'recall',
        publishedAt: new Date(item.recallDate + 'T00:00:00Z'),
        facts: item,
        url: item.url,
      })
      written++
    }
    return { source: 'cpsc', status: 'ok', written, detail: `${recalls.length} recalls read, ${written} kept` }
  } catch (e) {
    return { source: 'cpsc', status: 'failed', written: 0, detail: (e as Error).message.slice(0, 160) }
  }
}

export async function refreshFuel(now = new Date()): Promise<SourceResult> {
  if (process.env.DISABLE_FEED_EIA === 'true') return { source: 'eia', status: 'skipped', written: 0, detail: 'DISABLE_FEED_EIA' }
  const key = process.env.EIA_API_KEY
  if (!key) return { source: 'eia', status: 'skipped', written: 0, detail: 'no EIA_API_KEY' }
  try {
    const rows = await fetchFuelRows(key, new Date(now.getTime() - 380 * DAY))
    const prices = latestFuelPrices(rows)
    for (const p of prices) {
      await upsert({
        source: 'eia',
        sourceId: `eia:${p.state}:${p.fuel}:${p.week}`,
        kind: 'fuel_price',
        state: p.state,
        publishedAt: new Date(p.week + 'T00:00:00Z'),
        facts: p,
        url: 'https://www.eia.gov/petroleum/heatingoilpropane/',
      })
    }
    return { source: 'eia', status: 'ok', written: prices.length, detail: `${rows.length} rows, ${prices.length} state prices` }
  } catch (e) {
    return { source: 'eia', status: 'failed', written: 0, detail: (e as Error).message.slice(0, 160) }
  }
}

export async function refreshFema(now = new Date()): Promise<SourceResult> {
  if (process.env.DISABLE_FEED_FEMA === 'true') return { source: 'fema', status: 'skipped', written: 0, detail: 'DISABLE_FEED_FEMA' }
  try {
    const places = await prisma.jurisdiction.findMany({
      where: { kind: 'county', countyFips: { not: null } },
      select: { id: true, countyFips: true },
    })
    if (!places.length) return { source: 'fema', status: 'skipped', written: 0, detail: 'no counties loaded' }
    const byFips = new Map(places.map((p) => [p.countyFips as string, p.id]))
    const covered = Array.from(byFips.keys())
    const decls = await fetchRecentDeclarations(new Date(now.getTime() - 120 * DAY))
    let written = 0
    for (const d of decls) {
      for (const fips of countiesFor(d, covered)) {
        await upsert({
          source: 'fema',
          sourceId: `fema:${d.femaDeclarationString}:${fips}`,
          kind: 'disaster_declaration',
          jurisdictionId: byFips.get(fips) || null,
          state: d.state,
          publishedAt: new Date(d.declarationDate),
          facts: d,
          url: `https://www.fema.gov/disaster/${d.disasterNumber}`,
        })
        written++
      }
    }
    return { source: 'fema', status: 'ok', written, detail: `${decls.length} declaration rows in 120 days, ${written} for covered counties` }
  } catch (e) {
    return { source: 'fema', status: 'failed', written: 0, detail: (e as Error).message.slice(0, 160) }
  }
}

export async function refreshWater(now = new Date(), deadline = Date.now() + 20_000): Promise<SourceResult> {
  if (process.env.DISABLE_FEED_USGS === 'true') return { source: 'usgs', status: 'skipped', written: 0, detail: 'DISABLE_FEED_USGS' }
  const gauges = await prisma.waterGauge.findMany({ where: { active: true } })
  if (!gauges.length) return { source: 'usgs', status: 'skipped', written: 0, detail: 'no gauges registered' }
  let written = 0
  let failed = 0
  for (const g of gauges) {
    if (Date.now() > deadline) break
    try {
      const vals = await fetchDaily(g.monitoringLocationId, g.parameterCode, new Date(now.getTime() - 9 * DAY), now)
      const c = levelChange(vals)
      if (!c) continue
      await upsert({
        source: 'usgs',
        sourceId: `usgs:${g.monitoringLocationId}:${g.parameterCode}:${c.latestDay}`,
        kind: 'water_level',
        jurisdictionId: g.jurisdictionId,
        publishedAt: new Date(c.latestDay + 'T00:00:00Z'),
        facts: { gaugeId: g.id, name: g.name, kind: g.kind, ...c },
        url: `https://waterdata.usgs.gov/monitoring-location/${g.monitoringLocationId}/`,
      })
      written++
    } catch {
      failed++
    }
  }
  const status = failed && !written ? 'failed' : 'ok'
  return { source: 'usgs', status, written, detail: `${gauges.length} gauges, ${written} written, ${failed} failed` }
}

/**
 * Each source starts only while the deadline has room for its worst case
 * (two 10 s tries plus writes, about 25 s). A source that does not fit is
 * reported as deferred and runs tomorrow.
 */
const SOURCE_WORST_MS = 25_000
export async function runPublicFeeds(now = new Date(), budgetMs = 45_000): Promise<SourceResult[]> {
  const deadline = Date.now() + budgetMs
  const sources: [string, () => Promise<SourceResult>][] = [
    ['cpsc', () => refreshRecalls(now)],
    ['eia', () => refreshFuel(now)],
    ['fema', () => refreshFema(now)],
    ['usgs', () => refreshWater(now, Math.min(deadline, Date.now() + 20_000))],
  ]
  const out: SourceResult[] = []
  for (const [name, run] of sources) {
    if (deadline - Date.now() < SOURCE_WORST_MS) {
      out.push({ source: name, status: 'skipped', written: 0, detail: 'deferred: out of time' })
      continue
    }
    out.push(await run())
  }
  return out
}

export function feedsDetail(rs: SourceResult[]): string {
  return rs.map((r) => `${r.source}: ${r.status}${r.status === 'ok' ? ` ${r.written}` : ''} (${r.detail})`).join('; ')
}
