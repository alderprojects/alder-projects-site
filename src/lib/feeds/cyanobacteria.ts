/**
 * v7.5.4 — Vermont Department of Health cyanobacteria (blue-green algae)
 * tracker, ArcGIS MapServer "VDH/EnvHealthCyanobacteria_View", layer 0
 * (Current Reports). Free, no key; no license is stated, so we credit the
 * Department and link it, and store only the named fields below.
 *
 * PRIVACY: other layers carry volunteer names and emails. Never request
 * outFields=*, never store any field not in OUT_FIELDS. A test checks this.
 *
 * WORDING: the tracker's own status field says things like "Generally
 * Safe". We do not repeat it: our copy never says "safe". We report the
 * bloom level observed and link the Department's page, which has the advice.
 */
import { getJson } from './http'

const URL_Q = 'https://maps.healthvermont.gov/arcgis/rest/services/VDH/EnvHealthCyanobacteria_View/MapServer/0/query'
export const OUT_FIELDS = ['ReportDate', 'Waterbody', 'Municipality', 'SiteName', 'BloomIntensityAll', 'Status_Mod'] as const
export const TRACKER_URL = 'https://www.healthvermont.gov/environment/health-environment/cyanobacteria-blue-green-algae'

export interface CyanoReport {
  reportDate: string // YYYY-MM-DD
  waterbody: string
  municipality: string
  site: string
  level: 'none' | 'low' | 'bloom' | 'unknown'
  levelText: string
}

/** "1a - No Cyanobacteria Observed - clear water" -> code 1, text. Pure. */
export function parseIntensity(s: string | null | undefined): { level: CyanoReport['level']; text: string } {
  const raw = String(s || '').trim()
  const m = raw.match(/^(\d)[a-z]?\s*-\s*(.+)$/i)
  const text = (m ? m[2] : raw).replace(/\s*-\s*/g, ', ').trim()
  const code = m ? Number(m[1]) : NaN
  const level = code === 1 ? 'none' : code === 2 ? 'low' : code === 3 ? 'bloom' : 'unknown'
  return { level, text: text.charAt(0).toLowerCase() + text.slice(1) }
}

export async function fetchCyano(towns: string[]): Promise<CyanoReport[]> {
  if (!towns.length) return []
  const list = towns.map((t) => `'${t.replace(/'/g, "''")}'`).join(',')
  const q = new URLSearchParams({
    where: `Status_Mod='Approved' AND Municipality IN (${list})`,
    outFields: OUT_FIELDS.join(','),
    returnGeometry: 'false',
    f: 'json',
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await getJson<{ features?: { attributes: Record<string, any> }[]; error?: { message?: string } }>(`${URL_Q}?${q}`)
  if (r.error) throw new Error(`VDH tracker: ${r.error.message || 'error'}`)
  return (r.features || []).map(({ attributes: a }) => {
    const p = parseIntensity(a.BloomIntensityAll)
    return {
      reportDate: a.ReportDate ? new Date(Number(a.ReportDate)).toISOString().slice(0, 10) : '',
      waterbody: String(a.Waterbody || '').trim(),
      municipality: String(a.Municipality || '').trim(),
      site: String(a.SiteName || '').trim(),
      level: p.level,
      levelText: p.text,
    }
  })
}

/** Newest report per waterbody, worst level on a tie of dates. Pure. */
export function latestByWater(reports: CyanoReport[]): CyanoReport[] {
  const rank = { bloom: 3, low: 2, none: 1, unknown: 0 }
  const by = new Map<string, CyanoReport>()
  for (const r of reports) {
    if (!r.waterbody || !r.reportDate) continue
    const cur = by.get(r.waterbody)
    if (!cur || r.reportDate > cur.reportDate || (r.reportDate === cur.reportDate && rank[r.level] > rank[cur.level])) by.set(r.waterbody, r)
  }
  return Array.from(by.values()).sort((a, b) => a.waterbody.localeCompare(b.waterbody))
}

export function cyanoBlock(reports: CyanoReport[], now: Date) {
  const fresh = latestByWater(reports).filter((r) => now.getTime() - new Date(r.reportDate).getTime() <= 14 * 86_400_000)
  if (!fresh.length) return null
  const day = (iso: string) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'))
  return {
    title: 'Algae on the lake',
    lines: fresh.map((r) => `${r.waterbody}, ${day(r.reportDate)}: ${r.levelText}${r.site ? ` (${r.site})` : ''}.`),
    notable: fresh.some((r) => r.level === 'bloom'),
    links: [TRACKER_URL],
    source: "From the Vermont Department of Health's cyanobacteria tracker. Its page has what each level means.",
  }
}
