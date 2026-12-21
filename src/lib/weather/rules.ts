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
  | 'other_alert'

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
  /** Alert ids that are severe (NWS gives each update a new id). */
  severeAlertIds: string[]
  /** Kinds of severe alerts live now; the follow-up compares these, not ids. */
  severeKinds: WatchKind[]
  /** Set when this run flagged the season's first freeze (refresh persists it). */
  firstFreezeFlagged?: { lowF: number; lowDay: string; until: string }
}

// NWS event names -> our kinds. Watches and advisories are kept, but only
// warnings (and the hurricane/tropical-storm watches) count as severe.
const EVENT_MAP: { match: RegExp; kind: WatchKind; rank: number; severeIf: RegExp }[] = [
  { match: /hurricane|tropical storm|storm surge/i, kind: 'tropical', rank: 1, severeIf: /warning|watch/i },
  { match: /blizzard|winter storm|winter weather|heavy snow|lake effect snow/i, kind: 'winter_storm', rank: 2, severeIf: /warning/i },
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

function nightName(iso: string, timeZone: string): string | undefined {
  const d = dayName(iso, timeZone)
  return d ? `${d} night` : undefined
}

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

export interface FreezeState {
  /**
   * True only when a first freeze may be flagged now: August through
   * December, at least 25 days of snapshot history, no forecast low at or
   * below 32°F in the last 30 days, and none flagged yet this season.
   * Worked out by refresh.ts (seasonOpen).
   */
  canFlag: boolean
  /** A first freeze already flagged this season, shown until its night has passed. */
  flagged: { lowF: number; lowDay: string; until: string } | null
}

export interface WatchInput {
  periods: NwsPeriod[]
  issuedAt: string | null
  alerts: NwsAlert[] // already filtered to this place
  timeZone: string
  freeze: FreezeState
  now: Date
}

/** Whether a first freeze may be flagged. Pure; inputs come from the database. */
export function seasonOpen(args: {
  now: Date
  historyDays: number
  recentLowF: number | null
  flaggedSeason: number | null
}): boolean {
  const m = args.now.getUTCMonth()
  if (m < 7) return false // August (7) to December (11) only
  if (args.historyDays < 25) return false
  if (args.flaggedSeason === args.now.getUTCFullYear()) return false
  return args.recentLowF === null || args.recentLowF > FREEZE_F
}

export function buildWatch(input: WatchInput): WatchResult {
  const { periods, alerts, timeZone, now } = input
  const items: WatchItem[] = []
  const severeAlertIds: string[] = []
  let firstFreezeFlagged: WatchResult['firstFreezeFlagged']
  const seenKinds = new Set<WatchKind>()

  // 1. Alerts, de-duplicated by kind (the strongest one per kind wins).
  const live = alerts.filter((a) => !a.expires || new Date(a.expires) > now)
  for (const a of live) {
    const mapped = EVENT_MAP.find((e) => e.match.test(a.event))
    // Unmapped warnings, and anything NWS rates Severe or Extreme, still show.
    const generic = !mapped && (/warning/i.test(a.event) || /^(severe|extreme)$/i.test(a.severity))
    if (!mapped && !generic) continue
    const m = mapped || { kind: 'other_alert' as WatchKind, rank: 3, severeIf: /warning/i }
    const severe = m.severeIf.test(a.event) || (!mapped && /^(severe|extreme)$/i.test(a.severity))
    if (severe) severeAlertIds.push(a.id)
    if (m.kind !== 'other_alert' && seenKinds.has(m.kind)) {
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
  const fl = input.freeze.flagged
  const stillFlagged = !!fl && now.getTime() <= new Date(fl.until).getTime()
  const deepCold = coldest !== null && toF(coldest) <= DEEP_COLD_F
  if (stillFlagged && !coldCovered && !deepCold) {
    items.push({ kind: 'first_freeze', fromAlert: false, severe: false, rank: 6, facts: { lowF: fl!.lowF, lowDay: fl!.lowDay } })
  }

  if (coldest && !coldCovered) {
    const low = toF(coldest)
    const lowDay = nightName(coldest.startTime, timeZone)
    if (low <= DEEP_COLD_F) {
      items.push({ kind: 'deep_cold', fromAlert: false, severe: false, rank: 6, facts: { lowF: low, lowDay } })
    } else if (stillFlagged) {
      // shown below
    } else if (low <= FREEZE_F && input.freeze.canFlag) {
      items.push({ kind: 'first_freeze', fromAlert: false, severe: false, rank: 6, facts: { lowF: low, lowDay } })
      firstFreezeFlagged = { lowF: low, lowDay: lowDay || '', until: coldest.endTime }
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
  const severeKinds = Array.from(new Set(items.filter((i) => i.severe).map((i) => i.kind)))
  // "Quiet" needs a real forecast range and no alert of any kind.
  const hasRange = coldest !== null || hottest !== null
  return {
    items: items.slice(0, 3),
    quiet: items.length === 0 && hasRange,
    severe: items.some((i) => i.severe),
    issuedAt: input.issuedAt,
    severeAlertIds,
    severeKinds,
    firstFreezeFlagged,
  }
}

/** Range for the quiet-week line and the top sentence. */
export function weekRange(periods: NwsPeriod[]): { lowF?: number; highF?: number } {
  const n = periods.filter((p) => !p.isDaytime).map(toF)
  const d = periods.filter((p) => p.isDaytime).map(toF)
  return { lowF: n.length ? Math.min(...n) : undefined, highF: d.length ? Math.max(...d) : undefined }
}

/**
 * Follow-up: a severe alert of some kind covered the place since the last
 * weekly email and no severe alert of that kind is live now. Compared by
 * kind, because NWS issues each update of a warning with a new id.
 */
export function needsFollowUp(previousSevereKinds: string[], currentSevereKinds: string[]): boolean {
  return previousSevereKinds.some((k) => !currentSevereKinds.includes(k))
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
