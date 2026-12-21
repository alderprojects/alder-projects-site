/**
 * v7.5.2 — daily step "public-feeds". Each source runs on its own, inside
 * the step's budget, and reports one line. A source that fails is reported
 * and retried tomorrow; it never blocks the others.
 *
 * Writes FeedItem rows only (upsert on sourceId, so re-runs are idempotent).
 * Reads no owner data and sends nothing.
 */
import { prisma } from '@/lib/db'
import { classifyRecall, fetchRecalls } from './recalls'
import { fetchFuelRows, latestFuelPrices } from './fuel'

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

export async function runPublicFeeds(now = new Date()): Promise<SourceResult[]> {
  const out: SourceResult[] = []
  out.push(await refreshRecalls(now))
  out.push(await refreshFuel(now))
  return out
}

export function feedsDetail(rs: SourceResult[]): string {
  return rs.map((r) => `${r.source}: ${r.status}${r.status === 'ok' ? ` ${r.written}` : ''} (${r.detail})`).join('; ')
}
