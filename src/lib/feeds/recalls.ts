/**
 * v7.5.2 — CPSC product recalls (saferproducts.gov Recall API).
 *
 * Public, no key, "publicly available" rights (data.gov catalog entry).
 * Field names verified against a live response on 21 Dec 2026:
 * RecallID, RecallNumber, RecallDate, Title, URL, Products[{Name, Type,
 * CategoryID, NumberOfUnits}], Hazards[{Name}], Remedies[{Name}],
 * Manufacturers[{Name}], Retailers, ProductUPCs ...
 *
 * We keep only recalls of things a second home is likely to have, and match
 * them to a house by its features (generator, oil_or_propane, chimney, boat,
 * dock, well, septic) and, where the house book records a make, by brand.
 * We describe the recall and link CPSC; we never say whether a product is
 * "safe" and never give the remedy in our own words beyond the CPSC line.
 */
import { getJson, isoDay } from './http'

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const BASE = 'https://www.saferproducts.gov/RestWebServices/Recall'

export interface CpscRecall {
  RecallID: number
  RecallNumber: string
  RecallDate: string
  Title: string
  URL: string
  Products?: { Name?: string; Type?: string; CategoryID?: string; NumberOfUnits?: string }[]
  Hazards?: { Name?: string }[]
  Remedies?: { Name?: string }[]
  Manufacturers?: { Name?: string }[]
  Retailers?: { Name?: string }[]
}

export async function fetchRecalls(from: Date, to: Date): Promise<CpscRecall[]> {
  const url = `${BASE}?format=json&RecallDateStart=${isoDay(from)}&RecallDateEnd=${isoDay(to)}`
  const r = await getJson<CpscRecall[]>(url)
  return Array.isArray(r) ? r : []
}

/**
 * Topics: which house feature makes a recall relevant, and the words that
 * identify it. "all" applies to every house. Order matters only for display.
 */
export const RECALL_TOPICS: { topic: string; feature: string; words: RegExp }[] = [
  { topic: 'generator', feature: 'generator', words: /\bgenerators?\b|transfer switch/i },
  { topic: 'heating', feature: 'oil_or_propane', words: /\b(furnace|boiler|propane|kerosene|oil[- ]filled|heating oil)\b/i },
  { topic: 'wood heat', feature: 'chimney', words: /\b(wood ?stove|pellet stove|fireplace|chimney|fire ?log)s?\b/i },
  { topic: 'boating', feature: 'boat', words: /\b(boat|outboard|life ?jacket|personal flotation|pfd|kayak|paddle ?board|boat trailer)s?\b/i },
  { topic: 'water', feature: 'well', words: /\b(well pump|pressure tank|water softener|water filter)s?\b/i },
  { topic: 'alarms', feature: 'all', words: /\b(smoke (alarm|detector)|(carbon monoxide|co) (alarm|detector)|smoke and (carbon monoxide|co) (alarm|detector)|fire extinguisher)s?\b/i },
  { topic: 'heaters', feature: 'all', words: /\b(space heater|portable heater|electric heater|heated blanket|electric blanket)s?\b/i },
  { topic: 'pool and hot tub', feature: 'pool', words: /\b(pool|spa|hot tub|swim jet|pool pump|pool heater)s?\b/i },
  { topic: 'off-road', feature: 'off_road', words: /\b(all-terrain vehicle|atv|utv|rov|off-road vehicle|snowmobile|golf cart)s?\b/i },
  { topic: 'yard and outdoor', feature: 'all', words: /\b(pressure washer|lawn ?mower|leaf blower|string trimmer|log splitter|grill|camping stove|propane tank|patio heater|fire pit)s?\b/i },
  { topic: 'house systems', feature: 'all', words: /\b(dehumidifier|water heater|sump pump|surge protector|extension cord|power strip|snow ?blower|snow ?thrower|chain ?saw|ladder)s?\b/i },
]

export interface RecallItem {
  sourceId: string // "cpsc:<RecallID>"
  recallNumber: string
  recallDate: string // YYYY-MM-DD
  title: string
  url: string
  topics: string[]
  features: string[] // house features it applies to ("all" for every house)
  brands: string[]
  product: string | null
  units: string | null
  hazard: string | null
}

/**
 * What the product is, without the hazard: CPSC titles end "Due to ... Hazard",
 * and words there ("Carbon Monoxide Poisoning") would match the wrong topic.
 */
function text(r: CpscRecall): string {
  const title = r.Title.replace(/\s+due to\b.*$/i, '')
  return [title, ...(r.Products || []).map((p) => `${p.Name || ''} ${p.Type || ''}`)].join(' ')
}

/** Keep a recall only if it hits a second-home topic. Pure. */
export function classifyRecall(r: CpscRecall): RecallItem | null {
  const t = text(r)
  const hits = RECALL_TOPICS.filter((x) => x.words.test(t))
  if (!hits.length) return null
  // Personal items that only share a word with a house topic.
  if (/\bhand ?warmers?\b|\bheated (vest|jacket|gloves?|socks)\b/i.test(t)) return null
  // Children's products are out of scope, except pools and off-road vehicles,
  // which a second home may well have for visiting grandchildren.
  if (/\b(child|children|children'?s|toddlers?|infants?|bab(y|ies)|cribs?|toys?|kids?'?)\b/i.test(r.Title) && !hits.some((h) => h.feature === 'pool' || h.feature === 'off_road')) return null
  const brands = [
    ...(r.Manufacturers || []).map((m) => m.Name || ''),
    // CPSC titles start with the company: "Acme Recalls ..."
    (r.Title.match(/^(.+?)\s+Recalls?\b/i) || [])[1] || '',
  ]
    .map((s) => s.trim())
    .filter((s) => norm(s).length >= 3)
  return {
    sourceId: `cpsc:${r.RecallID}`,
    recallNumber: String(r.RecallNumber),
    recallDate: String(r.RecallDate).slice(0, 10),
    title: r.Title,
    url: r.URL,
    topics: Array.from(new Set(hits.map((h) => h.topic))),
    features: Array.from(new Set(hits.map((h) => h.feature))),
    brands: Array.from(new Set(brands)),
    product: r.Products?.[0]?.Name || null,
    units: r.Products?.[0]?.NumberOfUnits || null,
    hazard: r.Hazards?.[0]?.Name || null,
  }
}

/**
 * Does a recall apply to this house? Returns the strength of the match:
 *  "brand"   — the house book records this make for a matching topic
 *  "feature" — the house has the feature (or it is an every-house topic)
 *  null      — not for this house
 */
export function matchRecall(
  item: RecallItem,
  house: { features: string[]; makes: string[] }
): 'brand' | 'feature' | null {
  // Whole words only: a make of "Ace" must not match "Space Heaters".
  const makes = house.makes.map(norm).filter((m) => m.length >= 3)
  const brands = item.brands.map(norm).filter((b) => b.length >= 3)
  const hasWords = (hay: string, needle: string) => (' ' + hay + ' ').includes(' ' + needle + ' ')
  const brandHit = makes.some((m) => brands.some((b) => hasWords(b, m) || hasWords(m, b)) || hasWords(norm(item.title), m))
  const featureHit = item.features.some((f) => f === 'all' || house.features.includes(f))
  if (brandHit && featureHit) return 'brand'
  if (featureHit) return 'feature'
  return null
}

/** Email lines. Brand matches lead; at most two feature matches follow. */
export function recallBlock(matches: { item: RecallItem; strength: 'brand' | 'feature' }[]) {
  const sorted = [...matches].sort((a, b) => (a.strength === b.strength ? b.item.recallDate.localeCompare(a.item.recallDate) : a.strength === 'brand' ? -1 : 1))
  const brand = sorted.filter((m) => m.strength === 'brand')
  const feature = sorted.filter((m) => m.strength === 'feature').slice(0, 2)
  const shown = [...brand, ...feature]
  if (!shown.length) return null
  return {
    title: brand.length ? 'A recall that may match your house book' : 'Recalls this week for things many second homes have',
    lines: shown.map((m) => `${m.item.title}.`),
    links: shown.map((m) => m.item.url),
    question: brand.length
      ? {
          id: `recall_check:${brand[0].item.recallNumber}`,
          text: 'Is this the one at your house?',
          buttons: ['Yes', 'No', 'Not sure'],
        }
      : undefined,
    source: 'From the U.S. Consumer Product Safety Commission. The CPSC page has the model numbers and what to do.',
  }
}
