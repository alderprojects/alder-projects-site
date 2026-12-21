/**
 * v7.5.3 — FEMA disaster declarations (OpenFEMA API v2,
 * DisasterDeclarationsSummaries). Free, no key, refreshed about every 20
 * minutes by FEMA. Terms require two things we carry in every email line:
 *   - the date (and time) the data was retrieved;
 *   - "This product uses the Federal Emergency Management Agency's OpenFEMA
 *     API, but is not endorsed by FEMA."
 *
 * One call a night pulls every declaration made in the last 45 days
 * nationwide; we keep the counties we cover. Statewide declarations carry
 * fipsCountyCode "000" and apply to every covered county in that state.
 *
 * We say what was declared and link DisasterAssistance.gov. We never say a
 * household qualifies, and never give the assistance deadline as advice:
 * lastIAFilingDate is shown as FEMA's stated last day to apply.
 */
import { getJson } from './http'

const URL_BASE = 'https://www.fema.gov/api/open/v2/DisasterDeclarationsSummaries'
export const FEMA_CREDIT = "This product uses the Federal Emergency Management Agency's OpenFEMA API, but is not endorsed by FEMA."

export interface FemaDeclaration {
  femaDeclarationString: string // e.g. "DR-4834-FL"
  disasterNumber: number
  state: string
  declarationType: string // DR | EM | FM
  declarationDate: string
  incidentType: string
  declarationTitle: string
  ihProgramDeclared: boolean
  iaProgramDeclared: boolean
  paProgramDeclared: boolean
  hmProgramDeclared: boolean
  incidentBeginDate: string | null
  incidentEndDate: string | null
  fipsStateCode: string
  fipsCountyCode: string
  designatedArea: string
  lastIAFilingDate?: string | null
  tribalRequest?: boolean
}

/**
 * Paged with $skip so a heavy season is never cut at 1000 rows. Counties
 * added to a declaration later by amendment keep the original
 * declarationDate (to confirm on a live amendment), so callers use a window
 * well past the 45 days we show: 120 days.
 */
export async function fetchRecentDeclarations(since: Date): Promise<FemaDeclaration[]> {
  const filter = `declarationDate ge '${since.toISOString().slice(0, 10)}T00:00:00.000Z'`
  const out: FemaDeclaration[] = []
  for (let skip = 0; skip < 10_000; skip += 1000) {
    const url = `${URL_BASE}?$filter=${encodeURIComponent(filter)}&$orderby=${encodeURIComponent('declarationDate desc')}&$top=1000&$skip=${skip}`
    const r = await getJson<{ DisasterDeclarationsSummaries?: FemaDeclaration[] }>(url)
    const rows = r.DisasterDeclarationsSummaries || []
    out.push(...rows)
    if (rows.length < 1000) break
  }
  return out
}

/** 5-digit county FIPS this row covers, or "<ss>000" for statewide. */
export const countyKey = (d: Pick<FemaDeclaration, 'fipsStateCode' | 'fipsCountyCode'>) =>
  `${String(d.fipsStateCode).padStart(2, '0')}${String(d.fipsCountyCode).padStart(3, '0')}`

/** Which covered counties a declaration applies to. Pure. */
export function countiesFor(d: FemaDeclaration, covered: string[]): string[] {
  const five = covered.filter((c) => /^\d{5}$/.test(c))
  const k = countyKey(d)
  if (k.endsWith('000')) {
    // Fan out only for a true statewide row, never a tribal request.
    if (d.tribalRequest || !/statewide/i.test(d.designatedArea || '')) return []
    return five.filter((c) => c.startsWith(k.slice(0, 2)))
  }
  return five.includes(k) ? [k] : []
}

const TYPE: Record<string, string> = {
  DR: 'a federal major-disaster declaration',
  EM: 'a federal emergency declaration',
  FM: 'a federal fire management assistance declaration',
}

const day = (iso: string) =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso))

export function femaBlock(rows: FemaDeclaration[], countyName: string, retrievedAt: Date, now: Date = retrievedAt) {
  if (!rows.length) return null
  // One line per declaration string; the newest first.
  const seen = new Set<string>()
  const uniq = rows
    .filter((r) => (seen.has(r.femaDeclarationString) ? false : (seen.add(r.femaDeclarationString), true)))
    .sort((a, b) => b.declarationDate.localeCompare(a.declarationDate))
    .slice(0, 2)
  const lines = uniq.map((r) => {
    const kind = TYPE[r.declarationType] || 'a federal declaration'
    const help = r.ihProgramDeclared || r.iaProgramDeclared ? ' Help for individuals is part of it.' : ''
    const future = r.lastIAFilingDate && new Date(r.lastIAFilingDate).getTime() >= now.getTime()
    const last = future ? ` FEMA lists ${day(r.lastIAFilingDate as string)} as the last day to apply.` : ''
    return `${countyName} is part of ${kind} made on ${day(r.declarationDate)}: ${titleCase(r.declarationTitle)}.${help}${last}`
  })
  const stamp = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' }).format(retrievedAt)
  return {
    title: 'Federal disaster declaration',
    lines,
    links: ['https://www.disasterassistance.gov/'],
    question: {
      id: 'fema_house_ok',
      text: 'Was the house affected?',
      buttons: ['No', 'Yes, some damage', 'Not sure yet'],
    },
    source: `From FEMA, retrieved ${stamp}. ${FEMA_CREDIT}`,
  }
}

function titleCase(s: string): string {
  const small = new Set(['and', 'or', 'of', 'the', 'in', 'on', 'a', 'an', 'to', 'for'])
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
}
