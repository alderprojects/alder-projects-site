/**
 * v7.5.1 — National Weather Service client (api.weather.gov).
 *
 * Free, no key. NWS asks every caller to send a User-Agent that identifies
 * the app and a contact. Set NWS_USER_AGENT in Vercel to include a contact
 * the founder chooses; the default names the site only.
 *
 * Endpoints used:
 *   /points/{lat},{lon}                    -> grid office, x, y, zones (cache: changes rarely)
 *   /gridpoints/{office}/{x},{y}/forecast  -> 14 twelve-hour periods
 *   /alerts/active?area={ST}               -> every active alert in one state (one call per state)
 *
 * Every number shown to an owner comes from these responses; no model
 * writes a temperature or an alert.
 */

const BASE = 'https://api.weather.gov'
const TIMEOUT_MS = 8_000

function userAgent(): string {
  return process.env.NWS_USER_AGENT || 'AlderProjects second-home calendar (alderprojects.com)'
}

async function getJson<T>(path: string): Promise<T> {
  let lastErr: unknown
  // One retry, then stop.
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(BASE + path, {
        headers: { 'User-Agent': userAgent(), Accept: 'application/geo+json' },
        signal: ctrl.signal,
        cache: 'no-store',
      })
      if (res.status === 404) throw new Error(`NWS 404 ${path}`)
      if (!res.ok) throw new Error(`NWS ${res.status} ${path}`)
      return (await res.json()) as T
    } catch (e) {
      lastErr = e
      if ((e as Error).message.startsWith('NWS 404')) break
    } finally {
      clearTimeout(timer)
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

export interface NwsPoint {
  gridId: string
  gridX: number
  gridY: number
  forecastZone: string // e.g. "NYZ057"
  countyZone: string // e.g. "NYC025"
  timeZone: string
}

export interface NwsPeriod {
  number: number
  name: string
  startTime: string
  endTime: string
  isDaytime: boolean
  temperature: number
  temperatureUnit: 'F' | 'C'
  probabilityOfPrecipitation?: { value: number | null } | null
  windSpeed?: string
  shortForecast: string
}

export interface NwsAlert {
  id: string
  event: string
  severity: string // Extreme | Severe | Moderate | Minor | Unknown
  urgency: string
  certainty: string
  onset: string | null
  ends: string | null
  expires: string | null
  headline: string | null
  areaDesc: string
  ugc: string[] // zone and county codes, e.g. ["NYZ057", "NYC025"]
}

const lastPart = (url: string | undefined): string => (url ? url.split('/').pop() || '' : '')

export async function fetchPoint(lat: number, lon: number): Promise<NwsPoint> {
  const r = await getJson<{ properties: Record<string, unknown> }>(
    `/points/${lat.toFixed(4)},${lon.toFixed(4)}`
  )
  const p = r.properties
  return {
    gridId: String(p.gridId),
    gridX: Number(p.gridX),
    gridY: Number(p.gridY),
    forecastZone: lastPart(p.forecastZone as string),
    countyZone: lastPart(p.county as string),
    timeZone: p.timeZone ? String(p.timeZone) : 'America/New_York',
  }
}

export async function fetchForecast(pt: Pick<NwsPoint, 'gridId' | 'gridX' | 'gridY'>): Promise<{
  generatedAt: string
  periods: NwsPeriod[]
}> {
  const r = await getJson<{ properties: { generatedAt: string; periods: NwsPeriod[] } }>(
    `/gridpoints/${pt.gridId}/${pt.gridX},${pt.gridY}/forecast`
  )
  return { generatedAt: r.properties.generatedAt, periods: r.properties.periods || [] }
}

export async function fetchStateAlerts(state: string): Promise<NwsAlert[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await getJson<{ features: { id: string; properties: Record<string, any> }[] }>(
    `/alerts/active?area=${encodeURIComponent(state)}&status=actual&message_type=alert,update`
  )
  return (r.features || []).map((f) => {
    const p = f.properties || {}
    return {
      id: String(p.id || f.id),
      event: String(p.event || ''),
      severity: String(p.severity || 'Unknown'),
      urgency: String(p.urgency || 'Unknown'),
      certainty: String(p.certainty || 'Unknown'),
      onset: p.onset ?? p.effective ?? null,
      ends: p.ends ?? null,
      expires: p.expires ?? null,
      headline: p.headline ?? null,
      areaDesc: String(p.areaDesc || ''),
      ugc: Array.isArray(p.geocode?.UGC) ? p.geocode.UGC.map(String) : [],
    }
  })
}

/** Alerts that cover this place: its forecast zone or its county zone. */
export function alertsForPoint(alerts: NwsAlert[], pt: Pick<NwsPoint, 'forecastZone' | 'countyZone'>): NwsAlert[] {
  return alerts.filter((a) => a.ugc.includes(pt.forecastZone) || a.ugc.includes(pt.countyZone))
}
