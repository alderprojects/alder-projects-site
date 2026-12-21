/**
 * v7.5.4 — current wildfire incidents from NIFC's WFIGS service (ArcGIS
 * FeatureServer "WFIGS_Incident_Locations_Current"). Free, no key. Fields
 * verified live on 21 Dec 2026: IncidentName, POOCounty, POOState ("US-OR"),
 * POOFips, IncidentSize (acres), PercentContained, FireDiscoveryDateTime
 * (epoch ms), IncidentTypeCategory (WF wildfire, RX prescribed).
 *
 * Wildfires only (no prescribed burns), in a covered county (POOFips), at
 * least 10 acres. We report what NIFC reports and link the county's emergency
 * office; we never tell an owner whether to go or stay.
 */
import { getJson } from './http'

const URL_Q = 'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Incident_Locations_Current/FeatureServer/0/query'
export const FIRE_MIN_ACRES = 10

export interface FireIncident {
  name: string
  countyFips: string
  county: string | null
  state: string | null
  acres: number | null
  contained: number | null
  discovered: string | null // ISO
}

export async function fetchFires(countyFips: string[]): Promise<FireIncident[]> {
  if (!countyFips.length) return []
  const list = countyFips.map((f) => `'${f.replace(/[^0-9]/g, '')}'`).join(',')
  const q = new URLSearchParams({
    where: `IncidentTypeCategory='WF' AND POOFips IN (${list})`,
    outFields: 'IncidentName,POOCounty,POOState,POOFips,IncidentSize,PercentContained,FireDiscoveryDateTime',
    returnGeometry: 'false',
    f: 'json',
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await getJson<{ features?: { attributes: Record<string, any> }[]; error?: { message?: string } }>(`${URL_Q}?${q}`)
  if (r.error) throw new Error(`WFIGS: ${r.error.message || 'error'}`)
  return (r.features || []).map(({ attributes: a }) => ({
    name: String(a.IncidentName || '').trim(),
    countyFips: String(a.POOFips || '').padStart(5, '0'),
    county: a.POOCounty ?? null,
    state: a.POOState ? String(a.POOState).replace(/^US-/, '') : null,
    acres: a.IncidentSize === null || a.IncidentSize === undefined ? null : Number(a.IncidentSize),
    contained: a.PercentContained === null || a.PercentContained === undefined ? null : Number(a.PercentContained),
    discovered: a.FireDiscoveryDateTime ? new Date(Number(a.FireDiscoveryDateTime)).toISOString() : null,
  }))
}

/** Keep fires big enough to mention, largest first, at most 2. Pure. */
export function notableFires(fires: FireIncident[]): FireIncident[] {
  return fires
    .filter((f) => f.name && (f.acres ?? 0) >= FIRE_MIN_ACRES)
    .sort((a, b) => (b.acres ?? 0) - (a.acres ?? 0))
    .slice(0, 2)
}

const acresFmt = (n: number) => Math.round(n).toLocaleString('en-US')
const titleName = (s: string) => s.replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())

export function fireLine(f: FireIncident, countyName: string): string {
  const name = /fire$/i.test(f.name) ? titleName(f.name) : `${titleName(f.name)} Fire`
  const size = f.acres !== null ? `, about ${acresFmt(f.acres)} acres` : ''
  const cont = f.contained !== null ? `, ${Math.round(f.contained)}% contained` : ''
  return `Wildfire in ${countyName}: ${name}${size}${cont}.`
}

export function fireBlock(fires: FireIncident[], countyName: string, emergencyUrl: string | null) {
  const n = notableFires(fires)
  if (!n.length) return null
  return {
    title: 'Wildfire',
    lines: n.map((f) => fireLine(f, countyName)),
    links: emergencyUrl ? [emergencyUrl] : [],
    question: { id: 'fire_contact', text: 'Does someone nearby have a key to the house?', buttons: ['Yes', 'Not yet', 'Not sure'] },
    source: 'From the National Interagency Fire Center (WFIGS current incidents). The county emergency office has evacuation orders.',
  }
}
