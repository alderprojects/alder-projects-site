/**
 * v7.5.4 — U.S. Drought Monitor county statistics (NDMC, University of
 * Nebraska-Lincoln). Free, no key. Commercial use is permitted ("authorized
 * for use by third parties, including by commercial and non-commercial
 * entities", droughtmonitor.unl.edu/About/Permission.aspx), with the credit
 * line below. The map updates on Thursdays.
 *
 * statisticsType=1 gives cumulative percent of the county area: D0 is the
 * share in D0 or worse, D1 the share in D1 or worse, and so on. CSV columns
 * verified live on 21 Dec 2026: MapDate,FIPS,County,State,None,D0,D1,D2,D3,D4,
 * ValidStart,ValidEnd,StatisticFormatID.
 */
import { feedUserAgent } from './http'

export const DROUGHT_CREDIT = 'Map/data courtesy of NDMC, via https://droughtmonitor.unl.edu.'

const BASE = 'https://usdmdataservices.unl.edu/api/CountyStatistics/GetDroughtSeverityStatisticsByAreaPercent'
const mdy = (d: Date) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`

export interface DroughtRow {
  mapDate: string // YYYY-MM-DD
  fips: string
  county: string
  state: string
  none: number
  d0: number
  d1: number
  d2: number
  d3: number
  d4: number
}

export async function fetchDroughtCsv(fips: string, from: Date, to: Date): Promise<string> {
  const url = `${BASE}?aoi=${encodeURIComponent(fips)}&startdate=${mdy(from)}&enddate=${mdy(to)}&statisticsType=1`
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 10_000)
  try {
    const res = await fetch(url, { headers: { 'User-Agent': feedUserAgent(), Accept: 'text/csv' }, signal: ctrl.signal, cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status} drought ${fips}`)
    return await res.text()
  } finally {
    clearTimeout(t)
  }
}

/** Parse the CSV by header names, not positions. Pure. */
export function parseDroughtCsv(csv: string): DroughtRow[] {
  const lines = csv.replace(/\r/g, '').trim().split('\n').filter(Boolean)
  if (lines.length < 2) return []
  const head = lines[0].split(',').map((h) => h.trim())
  const ix = (n: string) => head.indexOf(n)
  const need = ['MapDate', 'FIPS', 'County', 'State', 'None', 'D0', 'D1', 'D2', 'D3', 'D4']
  if (need.some((n) => ix(n) < 0)) throw new Error('drought CSV header changed: ' + head.join(','))
  return lines.slice(1).map((l) => {
    const c = l.split(',')
    const md = c[ix('MapDate')].trim()
    return {
      mapDate: `${md.slice(0, 4)}-${md.slice(4, 6)}-${md.slice(6, 8)}`,
      fips: c[ix('FIPS')].trim().padStart(5, '0'),
      county: c[ix('County')].trim(),
      state: c[ix('State')].trim(),
      none: Number(c[ix('None')]),
      d0: Number(c[ix('D0')]),
      d1: Number(c[ix('D1')]),
      d2: Number(c[ix('D2')]),
      d3: Number(c[ix('D3')]),
      d4: Number(c[ix('D4')]),
    }
  })
}

const LEVELS: { key: 'd4' | 'd3' | 'd2' | 'd1' | 'd0'; code: string; name: string }[] = [
  { key: 'd4', code: 'D4', name: 'exceptional drought' },
  { key: 'd3', code: 'D3', name: 'extreme drought' },
  { key: 'd2', code: 'D2', name: 'severe drought' },
  { key: 'd1', code: 'D1', name: 'moderate drought' },
  { key: 'd0', code: 'D0', name: 'abnormally dry' },
]

/**
 * One line: the worst level that covers at least 10% of the county, with the
 * share of the county at that level or worse. Under 10% abnormally dry, no
 * line (nothing worth a reader's time). Shown to houses on a well first.
 */
export function droughtLine(latest: DroughtRow, prior: DroughtRow | null): { line: string; level: string } | null {
  const lvl = LEVELS.find((l) => latest[l.key] >= 10)
  if (!lvl) return null
  const pct = Math.round(latest[lvl.key])
  const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(latest.mapDate + 'T00:00:00Z'))
  const share = pct >= 99 ? 'All of' : `${pct}% of`
  let trend = ''
  if (prior) {
    const before = Math.round(prior[lvl.key])
    if (pct - before >= 10) trend = ' That is up from last week.'
    else if (before - pct >= 10) trend = ' That is down from last week.'
  }
  const what = lvl.code === 'D0' ? lvl.name : `in ${lvl.name} (${lvl.code}) or worse`
  return { line: `${share} ${latest.county} is ${what}, as of ${date}.${trend}`, level: lvl.code }
}

export function droughtBlock(latest: DroughtRow | null, prior: DroughtRow | null, hasWell: boolean) {
  if (!latest) return null
  const l = droughtLine(latest, prior)
  if (!l) return null
  return {
    title: 'Drought',
    lines: [l.line],
    question: hasWell
      ? { id: 'well_water_ok', text: 'Has the well been keeping up at the house?', buttons: ['Yes', 'Not sure', 'It has been low'] }
      : undefined,
    source: `From the U.S. Drought Monitor, updated Thursdays. ${DROUGHT_CREDIT}`,
  }
}
