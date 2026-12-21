/**
 * v7.5.3 — lake and river levels from the USGS Water Data APIs (the new
 * OGC API at api.waterdata.usgs.gov; the legacy waterservices endpoints are
 * being retired). Free; an optional key (USGS_API_KEY, sent as api_key)
 * raises rate limits.
 *
 * Gauges are chosen per place by hand and stored in WaterGauge, because
 * not every lake has one and the nearest stream gauge can say nothing about
 * the lake. No gauge, no line.
 *
 * We read the daily mean for the last 9 days (collection "daily",
 * parameters monitoring_location_id, parameter_code, datetime — documented
 * on the USGS OGC API page) and report the change over the last 7 days in
 * feet. We do not compare with "normal" in v1: that needs the statistics
 * service and a per-gauge check.
 */
import { getJson, isoDay } from './http'

const BASE = 'https://api.waterdata.usgs.gov/ogcapi/v0/collections'

// USGS parameter codes for levels in feet.
export const PARAM_GAGE_HEIGHT = '00065' // gage height, ft
export const PARAM_LAKE_ELEVATION = '62614' // lake or reservoir water surface elevation above NGVD 1929, ft
export const PARAM_LAKE_ELEVATION_NAVD = '62615' // above NAVD 1988, ft

export interface DailyValue {
  time: string // YYYY-MM-DD
  value: number
  unit: string
}

export async function fetchDaily(monitoringLocationId: string, parameterCode: string, from: Date, to: Date): Promise<DailyValue[]> {
  const q = new URLSearchParams({
    f: 'json',
    monitoring_location_id: monitoringLocationId,
    parameter_code: parameterCode,
    statistic_id: '00003', // daily mean
    datetime: `${isoDay(from)}/${isoDay(to)}`,
    limit: '50',
  })
  if (process.env.USGS_API_KEY) q.set('api_key', process.env.USGS_API_KEY)
  const r = await getJson<{ features?: { properties?: { time?: string; value?: string | number; unit_of_measure?: string } }[] }>(
    `${BASE}/daily/items?${q.toString()}`,
    'application/geo+json, application/json'
  )
  return (r.features || [])
    .map((f) => f.properties || {})
    .map((p) => ({ time: String(p.time || '').slice(0, 10), value: Number(p.value), unit: String(p.unit_of_measure || '') }))
    .filter((d) => d.time && Number.isFinite(d.value))
}

export interface LevelChange {
  latestDay: string
  latestFt: number
  weekAgoDay: string | null
  changeFt: number | null
}

/** Latest daily mean and its change against the value 7 days before (±1). Pure. */
export function levelChange(values: DailyValue[]): LevelChange | null {
  const ft = values.filter((v) => /^(ft|feet)$/i.test(v.unit.trim()) || v.unit === '').sort((a, b) => a.time.localeCompare(b.time))
  if (!ft.length) return null
  const last = ft[ft.length - 1]
  const target = new Date(last.time).getTime() - 7 * 86_400_000
  const prior = ft
    .filter((v) => Math.abs(new Date(v.time).getTime() - target) <= 86_400_000)
    .sort((a, b) => Math.abs(new Date(a.time).getTime() - target) - Math.abs(new Date(b.time).getTime() - target))[0]
  return {
    latestDay: last.time,
    latestFt: last.value,
    weekAgoDay: prior ? prior.time : null,
    changeFt: prior ? Math.round((last.value - prior.value) * 100) / 100 : null,
  }
}

/** Below this, a weekly change is reported as "about the same". */
export const STEADY_FT = 0.1
/** At or above this rise in a week, the line leads the Watch part. */
export const FAST_RISE_FT = 1.0

export function waterLine(name: string, c: LevelChange): { line: string; notable: boolean } {
  if (c.changeFt === null) return { line: `${name}: no reading from a week ago to compare.`, notable: false }
  // Compare the number we print, so "1.0 ft higher" is always notable.
  const shown = Math.round(Math.abs(c.changeFt) * 10) / 10
  if (shown < STEADY_FT) return { line: `${name}: about the same as a week ago.`, notable: false }
  const dir = c.changeFt > 0 ? 'higher' : 'lower'
  return { line: `${name}: ${shown.toFixed(1)} ft ${dir} than a week ago.`, notable: c.changeFt > 0 && shown >= FAST_RISE_FT }
}

export function waterBlock(readings: { name: string; change: LevelChange }[]) {
  if (!readings.length) return null
  const lines = readings.map((r) => waterLine(r.name, r.change))
  return {
    title: 'Water level',
    lines: lines.map((l) => l.line),
    notable: lines.some((l) => l.notable),
    source: 'Daily means from U.S. Geological Survey gauges. Recent readings are provisional and can be revised.',
  }
}
