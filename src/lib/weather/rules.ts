/**
 * v7.5.1 — turn an NWS forecast and alerts into the weekly email's "Watch"
 * part. Pure functions: no fetch, no database, no model.
 *
 * Product rules carried here, not only in copy:
 *  - Never "safe", never a promise. Weather is described, not judged.
 *  - Every item names its source (National Weather Service) and when it was issued.
 *  - Alerts are checked once each morning by the daily job, so the email
 *    never says "live" or "real time".
 *  - A quiet week says so; it does not invent a reason to worry.
 */
import type { NwsAlert, NwsPeriod } from './nws'

export type WatchKind =
  | 'tropical'
  | 'winter_storm'
  | 'ice'
  | 'extreme_cold'
  | 'freeze'
  | 'flood'
  | 'wind'
  | 'heat'
  | 'first_freeze'
  | 'deep_cold'
  | 'hot_days'

export interface WatchItem {
  kind: WatchKind
  fromAlert: boolean
  /** Severe items may trigger a separate morning alert email (capped). */
  severe: boolean
  /** Sort key, lower first. */
  rank: number
  /** Facts for the copy layer. Numbers here come straight from NWS. */
  facts: {
    event?: string
    startsLocal?: string // e.g. "Thursday"
    endsLocal?: string
    lowF?: number
    lowDay?: string
    highF?: number
    highDay?: string
  }
}

export interface WatchResult {
  items: WatchItem[]
  quiet: boolean
  severe: boolean
  issuedAt: string | null
  /** Alert ids that are severe, for the follow-up next week. */
  severeAlertIds: string[]
}

// NWS event names -> our kinds. Watches and advisories are kept, but only
// warnings (and the hurricane/tropical-storm watches) count as severe.
const EVENT_MAP: { match: RegExp; kind: WatchKind; rank: number; severeIf: RegExp }[] = [
  { match: /hurricane|tropical storm|storm surge/i, kind: 'tropical', rank: 1, severeIf: /warning|watch/i },
  { match: /blizzard|winter storm|heavy snow|lake effect snow/i, kind: 'winter_storm', rank: 2, severeIf: /warning/i },
  { match: /ice storm|freezing rain/i, kind: 'ice', rank: 2, severeIf: /warning/i },
  { match: /extreme cold|wind chill|cold weather advisory/i, kind: 'extreme_cold', rank: 3, severeIf: /warning/i },
  { match: /hard freeze|freeze warning|freeze watch/i, kind: 'freeze', rank: 4, severeIf: /hard freeze warning/i },
  { match: /flood|flash flood|coastal flood/i, kind: 'flood', rank: 3, severeIf: /warning/i },
  { match: /high wind|extreme wind/i, kind: 'wind', rank: 5, severeIf: /warning/i },
  { match: /heat/i, kind: 'heat', rank: 5, severeIf: /extreme heat warning|excessive heat warning/i },
]

/** Forecast thresholds (°F). Chosen for an empty house, not for people. */
export const DEEP_COLD_F = 10
export const FREEZE_F = 32
export const HOT_DAY_F = 95

function dayName(iso: string | null | undefined, timeZone: string): string | undefined {
  if (!iso) return undefined
  try {
    return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone }).format(new Date(iso))
  } catch {
    return undefined
  }
}

function toF(p: NwsPeriod): number {
  return p.temperatureUnit === 'C' ? Math.round((p.temperature * 9) / 5 + 32) : p.temperature
}

export interface WatchInput {
  periods: NwsPeriod[]
  issuedAt: string | null
  alerts: NwsAlert[] // already filtered to this place
  timeZone: string
  /** Lowest night low seen in this place's snapshots over the last 30 days, or null if none. */
  recentLowF: number | null
  now: Date
}

export function buildWatch(input: WatchInput): WatchResult {
  const { periods, alerts, timeZone, now } = input
  const items: WatchItem[] = []
  const severeAlertIds: string[] = []
  const seenKinds = new Set<WatchKind>()

  // 1. Alerts, de-duplicated by kind (the strongest one per kind wins).
  const live = alerts.filter((a) => !a.expires || new Date(a.expires) > now)
  for (const a of live) {
    const m = EVENT_MAP.find((e) => e.match.test(a.event))
    if (!m) continue
    const severe = m.severeIf.test(a.event)
    if (severe) severeAlertIds.push(a.id)
    if (seenKinds.has(m.kind)) {
      const prev = items.find((i) => i.kind === m.kind)!
      if (severe && !prev.severe) Object.assign(prev, { severe: true, facts: { ...prev.facts, event: a.event } })
      continue
    }
    seenKinds.add(m.kind)
    items.push({
      kind: m.kind,
      fromAlert: true,
      severe,
      rank: m.rank,
      facts: { event: a.event, startsLocal: dayName(a.onset, timeZone), endsLocal: dayName(a.ends, timeZone) },
    })
  }

  // 2. Forecast reads, only where no alert already covers the same thing.
  const nights = periods.filter((p) => !p.isDaytime)
  const days = periods.filter((p) => p.isDaytime)
  const coldest = nights.reduce<NwsPeriod | null>((m, p) => (m === null || toF(p) < toF(m) ? p : m), null)
  const hottest = days.reduce<NwsPeriod | null>((m, p) => (m === null || toF(p) > toF(m) ? p : m), null)
  const coldCovered = seenKinds.has('extreme_cold') || seenKinds.has('freeze') || seenKinds.has('winter_storm')

  if (coldest && !coldCovered) {
    const low = toF(coldest)
    const lowDay = dayName(coldest.startTime, timeZone)
    if (low <= DEEP_COLD_F) {
      items.push({ kind: 'deep_cold', fromAlert: false, severe: false, rank: 6, facts: { lowF: low, lowDay } })
    } else if (low <= FREEZE_F && (input.recentLowF === null || input.recentLowF > FREEZE_F)) {
      items.push({ kind: 'first_freeze', fromAlert: false, severe: false, rank: 6, facts: { lowF: low, lowDay } })
    }
  }
  if (hottest && !seenKinds.has('heat') && toF(hottest) >= HOT_DAY_F) {
    items.push({
      kind: 'hot_days',
      fromAlert: false,
      severe: false,
      rank: 7,
      facts: { highF: toF(hottest), highDay: dayName(hottest.startTime, timeZone) },
    })
  }

  items.sort((a, b) => a.rank - b.rank)
  const lowAll = coldest ? toF(coldest) : undefined
  const highAll = hottest ? toF(hottest) : undefined
  // Quiet weeks still carry the range, so the part is never empty.
  if (items.length === 0 && (lowAll !== undefined || highAll !== undefined)) {
    return {
      items: [],
      quiet: true,
      severe: false,
      issuedAt: input.issuedAt,
      severeAlertIds,
    }
  }
  return {
    items: items.slice(0, 3),
    quiet: items.length === 0,
    severe: items.some((i) => i.severe),
    issuedAt: input.issuedAt,
    severeAlertIds,
  }
}

/** Range for the quiet-week line and the top sentence. */
export function weekRange(periods: NwsPeriod[]): { lowF?: number; highF?: number } {
  const n = periods.filter((p) => !p.isDaytime).map(toF)
  const d = periods.filter((p) => p.isDaytime).map(toF)
  return { lowF: n.length ? Math.min(...n) : undefined, highF: d.length ? Math.max(...d) : undefined }
}

/**
 * Follow-up: a severe alert covered the place since the last weekly email
 * and has now ended. Next email asks whether anyone has looked at the house.
 */
export function needsFollowUp(previousSevereIds: string[], currentSevereIds: string[]): boolean {
  return previousSevereIds.some((id) => !currentSevereIds.includes(id))
}

/**
 * Separate morning alert email: only for severe items, at most one per place
 * every 48 hours, and only to owners who opted in to weather alerts.
 */
export const ALERT_EMAIL_MIN_GAP_MS = 48 * 60 * 60 * 1000
export function shouldSendAlertEmail(watch: WatchResult, lastAlertSentAt: Date | null, now: Date, optedIn: boolean): boolean {
  if (!optedIn || !watch.severe) return false
  if (lastAlertSentAt && now.getTime() - lastAlertSentAt.getTime() < ALERT_EMAIL_MIN_GAP_MS) return false
  return true
}
