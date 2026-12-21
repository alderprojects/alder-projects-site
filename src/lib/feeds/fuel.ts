/**
 * v7.5.2 — weekly residential heating oil and propane prices by state,
 * from the U.S. Energy Information Administration (API v2, route
 * petroleum/pri/wfr). Needs a free key in EIA_API_KEY; without it the
 * nightly step reports "skipped: no key" and the email leaves the line out.
 *
 * EIA collects these weekly from October through March (and monthly in
 * summer). Residential prices are for home delivery and exclude taxes and
 * prompt-pay discounts (EIA definitions page). The copy says "before taxes".
 *
 * Rows are matched by their descriptive names rather than hard-coded
 * product codes, so a code change at EIA breaks a test, not a price.
 */
import { getJson, isoDay } from './http'

const ROUTE = 'https://api.eia.gov/v2/petroleum/pri/wfr/data/'

export interface EiaRow {
  period: string // YYYY-MM-DD
  duoarea: string // e.g. "SVT"
  'area-name'?: string
  product?: string
  'product-name'?: string
  process?: string
  'process-name'?: string
  series?: string
  'series-description'?: string
  value: number | string | null
  units?: string
}

export async function fetchFuelRows(apiKey: string, start: Date): Promise<EiaRow[]> {
  // Residential only (process PRS), paged so year-ago weeks are never cut
  // off by the 5000-row cap. The parser still checks names, so a wrong
  // facet code shows up as zero prices, not a wrong price.
  const out: EiaRow[] = []
  for (let offset = 0; offset < 50_000; offset += 5000) {
    const q = new URLSearchParams({ api_key: apiKey, frequency: 'weekly', start: isoDay(start), length: '5000', offset: String(offset) })
    q.append('data[0]', 'value')
    q.append('facets[process][]', 'PRS')
    q.append('sort[0][column]', 'period')
    q.append('sort[0][direction]', 'desc')
    const r = await getJson<{ response?: { total?: number | string; data?: EiaRow[] } }>(`${ROUTE}?${q.toString()}`)
    const rows = r.response?.data || []
    out.push(...rows)
    const total = Number(r.response?.total ?? rows.length)
    if (rows.length < 5000 || out.length >= total) break
  }
  return out
}

export type Fuel = 'heating_oil' | 'propane'

export interface FuelPrice {
  state: string // two letters
  fuel: Fuel
  week: string // YYYY-MM-DD
  dollarsPerGallon: number
  yearAgo: number | null
  yearAgoWeek: string | null
}

function fuelOf(r: EiaRow): Fuel | null {
  const d = `${r['product-name'] || ''} ${r['series-description'] || ''}`
  if (/no\.? ?2 heating oil/i.test(d)) return 'heating_oil'
  if (/propane/i.test(d)) return 'propane'
  return null
}
const isResidential = (r: EiaRow) => /residential/i.test(`${r['process-name'] || ''} ${r['series-description'] || ''}`)
const stateOf = (r: EiaRow): string | null => (/^S[A-Z]{2}$/.test(r.duoarea) ? r.duoarea.slice(1) : null)
const DAY = 24 * 60 * 60 * 1000

/** Latest residential price per state and fuel, with the same week a year earlier (±10 days). Pure. */
export function latestFuelPrices(rows: EiaRow[]): FuelPrice[] {
  const by = new Map<string, { period: string; v: number }[]>()
  for (const r of rows) {
    const fuel = fuelOf(r)
    const st = stateOf(r)
    const v = typeof r.value === 'string' ? Number(r.value) : r.value
    if (!fuel || !st || !isResidential(r) || v === null || !Number.isFinite(v) || v <= 0) continue
    if (r.units && !/gal/i.test(r.units)) continue
    const k = `${st}|${fuel}`
    if (!by.has(k)) by.set(k, [])
    by.get(k)!.push({ period: r.period, v: v as number })
  }
  const out: FuelPrice[] = []
  for (const [k, list] of Array.from(by.entries())) {
    list.sort((a, b) => b.period.localeCompare(a.period))
    const [state, fuel] = k.split('|') as [string, Fuel]
    const latest = list[0]
    const target = new Date(latest.period).getTime() - 364 * DAY
    const prior = list
      .filter((x) => Math.abs(new Date(x.period).getTime() - target) <= 10 * DAY)
      .sort((a, b) => Math.abs(new Date(a.period).getTime() - target) - Math.abs(new Date(b.period).getTime() - target))[0]
    out.push({
      state,
      fuel,
      week: latest.period,
      dollarsPerGallon: Math.round(latest.v * 100) / 100,
      yearAgo: prior ? Math.round(prior.v * 100) / 100 : null,
      yearAgoWeek: prior ? prior.period : null,
    })
  }
  return out.sort((a, b) => a.state.localeCompare(b.state) || a.fuel.localeCompare(b.fuel))
}

const STATE_NAMES: Record<string, string> = {
  AL: 'Alabama', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'Washington, D.C.', FL: 'Florida', GA: 'Georgia', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
}

/** Heating season gate: October through March. */
export const inHeatingSeason = (d: Date) => d.getUTCMonth() >= 9 || d.getUTCMonth() <= 2

const money = (n: number) => `$${n.toFixed(2)}`
const weekOf = (iso: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'))

/**
 * One line per fuel for a house that heats with oil or propane. Shown only in
 * heating season and only when the state's price is at most 21 days old.
 */
export function fuelBlock(prices: FuelPrice[], state: string, now: Date) {
  if (!inHeatingSeason(now)) return null
  const fresh = prices.filter((p) => p.state === state && now.getTime() - new Date(p.week).getTime() <= 21 * DAY)
  if (!fresh.length) return null
  const name = STATE_NAMES[state] || state
  const label = (f: Fuel) => (f === 'heating_oil' ? 'Heating oil' : 'Propane')
  const lines = fresh.map((p) => {
    const ya = p.yearAgo === null ? '' : ` A year ago: ${money(p.yearAgo)}.`
    return `${label(p.fuel)} in ${name}: ${money(p.dollarsPerGallon)} a gallon, week of ${weekOf(p.week)}.${ya}`
  })
  return {
    title: 'Heating fuel prices this week',
    lines,
    question: { id: 'fuel_level', text: 'How full is the tank at the house?', buttons: ['Full', 'About half', 'Low', 'Not sure'] },
    source: 'State averages for home delivery, before taxes, from the U.S. Energy Information Administration.',
  }
}
