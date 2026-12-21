/**
 * v7.5.1 — daily step "second-home-weather".
 *
 * 1. Resolve new WeatherPoints to an NWS grid (a few per run; cached after).
 * 2. One alerts call per state that has resolved places.
 * 3. One forecast call per place, a few at a time, inside a time budget.
 * 4. Store a WeatherSnapshot per place for the weekly email and follow-ups.
 *
 * Idempotent: a second run the same day only adds a fresher snapshot.
 * Read-only towards NWS. Ends with one line: written / skipped / failed.
 * Sending email is NOT done here; the weekly-email builder reads snapshots.
 */
import { prisma } from '@/lib/db'
import { alertsForPoint, fetchForecast, fetchPoint, fetchStateAlerts, type NwsAlert } from './nws'
import { buildWatch, seasonOpen, weekRange } from './rules'

const RESOLVE_PER_RUN = 40
const CONCURRENCY = 6
const DAY = 24 * 60 * 60 * 1000

export interface WeatherRefreshResult {
  resolved: number
  resolveFailed: number
  states: number
  snapshots: number
  failed: number
  deferred: number
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>, deadline: number): Promise<number> {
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

export async function runWeatherRefresh(budgetMs = 60_000, now = new Date()): Promise<WeatherRefreshResult> {
  const deadline = Date.now() + budgetMs
  const out: WeatherRefreshResult = { resolved: 0, resolveFailed: 0, states: 0, snapshots: 0, failed: 0, deferred: 0 }

  // 1. Resolve grid points not yet resolved.
  // Oldest first; a point that failed in the last 7 days waits, so a few bad
  // points can never block new ones from resolving.
  const unresolved = await prisma.weatherPoint.findMany({
    where: { gridId: null, OR: [{ lastError: null }, { updatedAt: { lt: new Date(now.getTime() - 7 * DAY) } }] },
    orderBy: { updatedAt: 'asc' },
    take: RESOLVE_PER_RUN,
  })
  for (const p of unresolved) {
    if (Date.now() > deadline) break
    try {
      const pt = await fetchPoint(p.lat, p.lon)
      await prisma.weatherPoint.update({
        where: { jurisdictionId: p.jurisdictionId },
        data: { ...pt, resolvedAt: now, lastError: null },
      })
      out.resolved++
    } catch (e) {
      out.resolveFailed++
      await prisma.weatherPoint.update({
        where: { jurisdictionId: p.jurisdictionId },
        data: { lastError: (e as Error).message.slice(0, 200) },
      })
    }
  }

  // 2. Alerts by state.
  const points = await prisma.weatherPoint.findMany({
    where: { gridId: { not: null } },
    include: { jurisdiction: { select: { state: true, name: true } } },
  })
  const states = Array.from(new Set(points.map((p) => p.jurisdiction.state)))
  const alertsByState = new Map<string, NwsAlert[]>()
  for (const st of states) {
    if (Date.now() > deadline) break
    try {
      alertsByState.set(st, await fetchStateAlerts(st))
      out.states++
    } catch {
      // A state whose alerts failed gets no snapshot today rather than a
      // snapshot that wrongly says "quiet".
    }
  }

  // 3 + 4. Forecast and snapshot per place.
  const todo = points.filter((p) => alertsByState.has(p.jurisdiction.state))
  const done = await pool(
    todo,
    CONCURRENCY,
    async (p) => {
      try {
        const fc = await fetchForecast({ gridId: p.gridId!, gridX: p.gridX!, gridY: p.gridY! })
        // An empty forecast is a failed read, never a "quiet week".
        if (!fc.periods.length) throw new Error('NWS returned no forecast periods')
        const [recent, oldest] = await Promise.all([
          prisma.weatherSnapshot.aggregate({
            where: { jurisdictionId: p.jurisdictionId, fetchedAt: { gte: new Date(now.getTime() - 30 * DAY) } },
            _min: { lowF: true },
          }),
          prisma.weatherSnapshot.findFirst({ where: { jurisdictionId: p.jurisdictionId }, orderBy: { fetchedAt: 'asc' }, select: { fetchedAt: true } }),
        ])
        const historyDays = oldest ? (now.getTime() - oldest.fetchedAt.getTime()) / DAY : 0
        const flagged =
          p.firstFreezeSeason === now.getUTCFullYear() && p.firstFreezeUntil && p.firstFreezeLowF !== null
            ? { lowF: p.firstFreezeLowF, lowDay: p.firstFreezeDay || '', until: p.firstFreezeUntil.toISOString() }
            : null
        const alerts = alertsForPoint(alertsByState.get(p.jurisdiction.state) || [], {
          forecastZone: p.forecastZone || '',
          countyZone: p.countyZone || '',
        })
        const tz = p.timeZone || 'America/New_York'
        const watch = buildWatch({
          periods: fc.periods,
          issuedAt: fc.generatedAt,
          alerts,
          timeZone: tz,
          freeze: {
            canFlag: seasonOpen({ now, historyDays, recentLowF: recent._min.lowF ?? null, flaggedSeason: p.firstFreezeSeason ?? null }),
            flagged,
          },
          now,
        })
        if (watch.firstFreezeFlagged) {
          await prisma.weatherPoint.update({
            where: { jurisdictionId: p.jurisdictionId },
            data: {
              firstFreezeSeason: now.getUTCFullYear(),
              firstFreezeLowF: watch.firstFreezeFlagged.lowF,
              firstFreezeDay: watch.firstFreezeFlagged.lowDay,
              firstFreezeUntil: new Date(watch.firstFreezeFlagged.until),
            },
          })
        }
        const r = weekRange(fc.periods)
        await prisma.weatherSnapshot.create({
          data: {
            jurisdictionId: p.jurisdictionId,
            issuedAt: fc.generatedAt ? new Date(fc.generatedAt) : null,
            lowF: r.lowF ?? null,
            highF: r.highF ?? null,
            watch: watch as unknown as object,
            severeAlertIds: watch.severeAlertIds,
          },
        })
        out.snapshots++
      } catch {
        out.failed++
      }
    },
    deadline
  )
  out.deferred = todo.length - done
  return out
}

export function weatherDetail(r: WeatherRefreshResult): string {
  return `${r.snapshots} places written, ${r.failed} failed, ${r.deferred} deferred; ${r.states} states of alerts; ${r.resolved} new points (${r.resolveFailed} failed)`
}
