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
import { fetchDroughtCsv, parseDroughtCsv } from './drought'
import { fetchHiLo, fetchTideStations, nearestStation } from './tides'
import { fetchFires } from './wildfire'
import { fetchCyano, latestByWater } from './cyanobacteria'

async function pool<T>(items: T[], n: number, deadline: number, fn: (t: T) => Promise<void>): Promise<number> {
  let i = 0
  let done = 0
  const worker = async () => {
    while (i < items.length && Date.now() < deadline) {
      const t = items[i++]
      await fn(t)
      done++
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker))
  return done
}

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
  const gauges = await prisma.waterGauge.findMany({ where: { active: true, kind: { in: ['lake', 'river'] } } })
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

export async function refreshFires(now = new Date()): Promise<SourceResult> {
  if (process.env.DISABLE_FEED_WFIGS === 'true') return { source: 'wfigs', status: 'skipped', written: 0, detail: 'DISABLE_FEED_WFIGS' }
  try {
    const places = await prisma.jurisdiction.findMany({ where: { kind: 'county', countyFips: { not: null } }, select: { id: true, countyFips: true } })
    if (!places.length) return { source: 'wfigs', status: 'skipped', written: 0, detail: 'no counties loaded' }
    const byFips = new Map(places.map((p) => [p.countyFips as string, p.id]))
    const fires = await fetchFires(Array.from(byFips.keys()))
    const day = now.toISOString().slice(0, 10)
    for (const f of fires) {
      await upsert({
        source: 'wfigs',
        // one row per fire per day, so size and containment have a history
        sourceId: `wfigs:${f.countyFips}:${f.name}:${day}`,
        kind: 'wildfire',
        jurisdictionId: byFips.get(f.countyFips) || null,
        state: f.state,
        publishedAt: f.discovered ? new Date(f.discovered) : null,
        facts: f,
        url: null,
      })
    }
    return { source: 'wfigs', status: 'ok', written: fires.length, detail: `${fires.length} wildfires in covered counties` }
  } catch (e) {
    return { source: 'wfigs', status: 'failed', written: 0, detail: (e as Error).message.slice(0, 160) }
  }
}

/** June through October only; Vermont towns by name. */
export async function refreshCyano(now = new Date()): Promise<SourceResult> {
  if (process.env.DISABLE_FEED_VDH === 'true') return { source: 'vdh', status: 'skipped', written: 0, detail: 'DISABLE_FEED_VDH' }
  const m = now.getUTCMonth()
  if (m < 5 || m > 9) return { source: 'vdh', status: 'skipped', written: 0, detail: 'out of season' }
  try {
    const towns = await prisma.jurisdiction.findMany({ where: { state: 'VT', kind: 'town' }, select: { id: true, name: true } })
    if (!towns.length) return { source: 'vdh', status: 'skipped', written: 0, detail: 'no Vermont towns loaded' }
    const byName = new Map(towns.map((t) => [t.name.toLowerCase(), t.id]))
    const reports = latestByWater(await fetchCyano(towns.map((t) => t.name)))
    for (const r of reports) {
      await upsert({
        source: 'vdh',
        sourceId: `vdh:${r.waterbody}:${r.reportDate}`,
        kind: 'cyanobacteria',
        jurisdictionId: byName.get(r.municipality.toLowerCase()) || null,
        state: 'VT',
        publishedAt: new Date(r.reportDate + 'T00:00:00Z'),
        facts: r,
        url: 'https://www.healthvermont.gov/environment/health-environment/cyanobacteria-blue-green-algae',
      })
    }
    return { source: 'vdh', status: 'ok', written: reports.length, detail: `${reports.length} waterbodies` }
  } catch (e) {
    return { source: 'vdh', status: 'failed', written: 0, detail: (e as Error).message.slice(0, 160) }
  }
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
    // Most important first: if time runs short, the tail waits a day.
    ['wfigs', () => refreshFires(now)],
    ['fema', () => refreshFema(now)],
    ['cpsc', () => refreshRecalls(now)],
    ['eia', () => refreshFuel(now)],
    ['usgs', () => refreshWater(now, Math.min(deadline, Date.now() + 20_000))],
    ['vdh', () => refreshCyano(now)],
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

// ─── weekly sources (Fridays): drought map (updated Thursdays) and tides ───

export async function refreshDrought(now = new Date(), deadline = Date.now() + 30_000): Promise<SourceResult> {
  if (process.env.DISABLE_FEED_USDM === 'true') return { source: 'usdm', status: 'skipped', written: 0, detail: 'DISABLE_FEED_USDM' }
  const places = await prisma.jurisdiction.findMany({ where: { kind: 'county', countyFips: { not: null } }, select: { id: true, countyFips: true } })
  if (!places.length) return { source: 'usdm', status: 'skipped', written: 0, detail: 'no counties loaded' }
  let written = 0
  let failed = 0
  const done = await pool(places, 6, deadline, async (p) => {
    try {
      const rows = parseDroughtCsv(await fetchDroughtCsv(p.countyFips as string, new Date(now.getTime() - 21 * DAY), now))
      for (const r of rows) {
        await upsert({
          source: 'usdm',
          sourceId: `usdm:${r.fips}:${r.mapDate}`,
          kind: 'drought',
          jurisdictionId: p.id,
          state: r.state,
          publishedAt: new Date(r.mapDate + 'T00:00:00Z'),
          facts: r,
          url: 'https://droughtmonitor.unl.edu/',
        })
        written++
      }
    } catch {
      failed++
    }
  })
  const deferred = places.length - done
  return { source: 'usdm', status: failed && !written ? 'failed' : 'ok', written, detail: `${done} counties read, ${failed} failed, ${deferred} deferred` }
}

export async function refreshTides(now = new Date(), deadline = Date.now() + 20_000): Promise<SourceResult> {
  if (process.env.DISABLE_FEED_TIDES === 'true') return { source: 'tides', status: 'skipped', written: 0, detail: 'DISABLE_FEED_TIDES' }
  const coastal = await prisma.jurisdiction.findMany({
    where: { coastal: true },
    select: { id: true, weatherPoint: { select: { lat: true, lon: true } }, waterGauges: { where: { kind: 'tide', active: true } } },
  })
  if (!coastal.length) return { source: 'tides', status: 'skipped', written: 0, detail: 'no coastal places loaded' }
  try {
    // Assign the nearest station once per place (auto; a person can replace it).
    const need = coastal.filter((c) => !c.waterGauges.length && c.weatherPoint)
    if (need.length) {
      const stations = await fetchTideStations()
      for (const c of need) {
        const s = nearestStation(c.weatherPoint!.lat, c.weatherPoint!.lon, stations)
        if (!s) continue
        const g = await prisma.waterGauge.create({
          data: { jurisdictionId: c.id, monitoringLocationId: `NOAA-${s.id}`, name: s.name, parameterCode: 'hilo', kind: 'tide', checkedBy: `auto:nearest ${s.miles.toFixed(1)} mi` },
        })
        c.waterGauges.push(g)
      }
    }
    let written = 0
    let failed = 0
    for (const c of coastal) {
      for (const g of c.waterGauges) {
        if (Date.now() > deadline) break
        try {
          const preds = await fetchHiLo(g.monitoringLocationId.replace(/^NOAA-/, ''), now, 192)
          await upsert({
            source: 'tides',
            sourceId: `tides:${g.monitoringLocationId}:${now.toISOString().slice(0, 10)}`,
            kind: 'tide_predictions',
            jurisdictionId: c.id,
            publishedAt: now,
            facts: { station: g.name, stationId: g.monitoringLocationId, predictions: preds },
            url: `https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=${g.monitoringLocationId.replace(/^NOAA-/, '')}`,
          })
          written++
        } catch {
          failed++
        }
      }
    }
    return { source: 'tides', status: failed && !written ? 'failed' : 'ok', written, detail: `${coastal.length} coastal places, ${written} stations, ${failed} failed` }
  } catch (e) {
    return { source: 'tides', status: 'failed', written: 0, detail: (e as Error).message.slice(0, 160) }
  }
}

export async function runWeeklyFeeds(now = new Date(), budgetMs = 55_000): Promise<SourceResult[]> {
  // Leave 15 s back for one slow call and the writes; drought gets most of it.
  const end = Date.now() + Math.max(0, budgetMs - 15_000)
  const drought = await refreshDrought(now, Date.now() + Math.max(0, (end - Date.now()) * 0.6))
  const tides = end - Date.now() > 5_000 ? await refreshTides(now, end) : { source: 'tides', status: 'skipped' as const, written: 0, detail: 'deferred: out of time' }
  return [drought, tides]
}

export function feedsDetail(rs: SourceResult[]): string {
  return rs.map((r) => `${r.source}: ${r.status}${r.status === 'ok' ? ` ${r.written}` : ''} (${r.detail})`).join('; ')
}
