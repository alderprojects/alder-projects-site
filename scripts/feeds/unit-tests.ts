/**
 * v7.5.2 — pure tests for public feeds: CPSC recalls and EIA fuel prices.
 * No network. CPSC fixtures use the field names of a live response (21 Dec
 * 2026); the two real recalls of that week are included as-is in shape.
 * EIA fixtures follow the API v2 row shape (period, duoarea, product-name,
 * process-name, series-description, value, units).
 */
import { classifyRecall, matchRecall, recallBlock, type CpscRecall } from '@/lib/feeds/recalls'
import { fuelBlock, inHeatingSeason, latestFuelPrices, type EiaRow } from '@/lib/feeds/fuel'
import { redact } from '@/lib/feeds/http'
import { BANNED } from '@/lib/weather/copy'

let pass = 0
let fail = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  [PASS] ${name}`) } else { fail++; console.log(`  [FAIL] ${name} ${detail}`) }
}

const R = (id: number, title: string, product: string, type: string, maker?: string): CpscRecall => ({
  RecallID: id,
  RecallNumber: String(27000 + id),
  RecallDate: '2026-12-17T00:00:00',
  Title: title,
  URL: `https://www.cpsc.gov/Recalls/2027/r${id}`,
  Products: [{ Name: product, Type: type, CategoryID: '1', NumberOfUnits: 'About 1,000' }],
  Hazards: [{ Name: 'A hazard.' }],
  Remedies: [{ Name: 'A remedy.' }],
  Manufacturers: maker ? [{ Name: maker }] : [],
})
// Real titles from the week of 17 Dec 2026 (shape only):
const SWING = R(11101, "American Play Recalls Vuly Play Children's Playground Equipment Due to Risk of Serious Injury from Fall Hazard", 'Vuly Play Max 2.1 Swing Sets', 'Swings or Swing Sets')
const TIMER = R(11110, 'Arbor Scientific Recalls Digital Timers and Calipers Due to Risk of Serious Injury or Death from Battery Ingestion', 'Digital Stopwatch Timers', 'Timers')
// Made-up examples of the kinds we keep:
const GEN = R(1, 'Generac Recalls Portable Generators Due to Fire Hazard', 'GP-series portable generators', 'Generators', 'Generac Power Systems')
const HEATER = R(2, 'Acme Recalls Space Heaters Due to Fire Hazard', 'Ceramic space heater', 'Heaters')
const PFD = R(3, 'Wave Co. Recalls Life Jackets Due to Drowning Hazard', 'Inflatable life jackets', 'Personal Flotation Devices')
const KIDHEATER = R(4, "Tiny Co. Recalls Children's Toy Heater Sets", 'Toy heater kitchen set', 'Toys')
const STOVE = R(5, 'Hearth Ltd. Recalls Pellet Stoves Due to Burn Hazard', 'Pellet stoves', 'Stoves')

console.log('\n=== CPSC classify ===')
{
  check('swing set is not a second-home topic', classifyRecall(SWING) === null)
  check('stopwatch timers are not a topic', classifyRecall(TIMER) === null)
  const g = classifyRecall(GEN)!
  check('generator kept with feature generator', g && g.features.includes('generator') && g.topics[0] === 'generator')
  check('brand from manufacturer and title', g.brands.includes('Generac Power Systems') && g.brands.includes('Generac'), g.brands.join('|'))
  check('space heater is an every-house topic', classifyRecall(HEATER)!.features.includes('all'))
  check('life jackets go to boat houses', classifyRecall(PFD)!.features.includes('boat'))
  check("children's toy with a topic word is dropped", classifyRecall(KIDHEATER) === null)
  check('pellet stove goes to chimney houses', classifyRecall(STOVE)!.features.includes('chimney'))
  const real = (title: string, type: string) => classifyRecall(R(9, title, title, type))
  check('real Oct-Dec 2026 recall: above-ground pools go to pool houses', real('Bestway Recalls Certain Bestway and Coleman Above-Ground Pools with Compression Straps Due to Drowning Hazard', 'Above-ground Swimming Pools')?.features.includes('pool') === true)
  check('real: youth ATVs go to off-road houses', real('Right Way Light Recalls Funride Youth All-Terrain Vehicles (ATVs) Due to Risk of Serious Injury or Death from Crash Hazard', 'All Terrain Vehicles (ATVs)')?.features.includes('off_road') === true)
  check('real: pressure washer hoses are an every-house yard topic', real('Forney Recalls Pressure Washer Hoses Due to Risk of Serious Injury from Impact and Burn Hazards', 'Gardening Supplies')?.features.includes('all') === true)
  check('real: hand warmers are dropped', real('CLAM Outdoors Recalls Rechargeable Hand Warmers Due to Risk of Serious Injury or Death from Fire and Burn Hazards', 'Electric Blankets/Warmers') === null)
  check('real: blenders are dropped', real('Capital Brands Recalls About 31.5 Million Nutribullet 600 and 900 Series Blenders Due to Laceration and Burn Hazards', 'Blenders') === null)
  const co = real('Champion Recalls Portable Generators Due to Carbon Monoxide Poisoning Hazard', 'Generators')!
  check('generator with a CO hazard goes to generator houses only', co.features.join() === 'generator', co.features.join())
  check('CO alarm recall is an every-house topic', real('Kidde Recalls Smoke and Carbon Monoxide Alarms Due to Failure to Alert', 'Smoke Alarms')?.features.includes('all') === true)
  check('child bike trailers are not boating', real('Burley Recalls Child Bike Trailers Due to Fall Hazard', 'Bicycle Trailers') === null)
  check('kids toys dropped', real("Fun Co. Recalls Kids' Toy Space Heater Play Sets", 'Toys') === null)
  check('date is a day', g.recallDate === '2026-12-17')
}

console.log('\n=== CPSC match ===')
{
  const g = classifyRecall(GEN)!
  check('brand match when the house book has that make', matchRecall(g, { features: ['generator'], makes: ['Generac'] }) === 'brand')
  check('feature match without a make', matchRecall(g, { features: ['generator'], makes: [] }) === 'feature')
  check('no match without the feature', matchRecall(g, { features: ['boat'], makes: ['Generac'] }) === null)
  check('short makes are ignored', matchRecall(g, { features: ['generator'], makes: ['GE'] }) === 'feature')
  check('whole words only: Ace does not match Space Heaters', matchRecall(classifyRecall(HEATER)!, { features: [], makes: ['Ace'] }) === 'feature')
  const blank = { ...g, brands: ['—', ''] }
  check('a blank brand never matches every make', matchRecall(blank, { features: ['generator'], makes: ['Honda'] }) === 'feature')
  const h = classifyRecall(HEATER)!
  check('every-house topic matches any house', matchRecall(h, { features: [], makes: [] }) === 'feature')
  const b = recallBlock([
    { item: h, strength: 'feature' },
    { item: g, strength: 'brand' },
    { item: classifyRecall(PFD)!, strength: 'feature' },
    { item: classifyRecall(STOVE)!, strength: 'feature' },
  ])!
  check('brand match leads, at most two feature matches follow', b.lines.length === 3 && b.lines[0].startsWith('Generac'), b.lines.join(' / '))
  check('brand match asks a yes/no/not sure question', b.question?.buttons.join('|') === 'Yes|No|Not sure')
  check('feature-only block asks nothing', !recallBlock([{ item: h, strength: 'feature' }])!.question)
  check('no matches, no block', recallBlock([]) === null)
}

console.log('\n=== EIA fuel ===')
const row = (period: string, duoarea: string, prod: 'oil' | 'propane', proc: 'Residential' | 'Wholesale', value: number | string | null, units = '$/GAL'): EiaRow => ({
  period,
  duoarea,
  'product-name': prod === 'oil' ? 'No 2 Fuel Oil / Heating Oil' : 'Propane',
  'process-name': proc === 'Residential' ? 'Residential Price' : 'Wholesale/Resale Price',
  'series-description': `${duoarea} ${proc} ${prod === 'oil' ? 'No. 2 Heating Oil' : 'Propane'} Price (Dollars per Gallon)`,
  value,
  units,
})
const ROWS: EiaRow[] = [
  row('2026-12-14', 'SVT', 'oil', 'Residential', 3.621),
  row('2026-12-07', 'SVT', 'oil', 'Residential', 3.588),
  row('2025-12-15', 'SVT', 'oil', 'Residential', '3.714'),
  row('2026-12-14', 'SVT', 'propane', 'Residential', 3.105),
  row('2026-12-14', 'SVT', 'oil', 'Wholesale', 2.41),
  row('2026-12-14', 'R1X', 'oil', 'Residential', 3.5), // a region, not a state
  row('2026-12-14', 'SNY', 'oil', 'Residential', null),
  row('2026-12-14', 'SNH', 'propane', 'Residential', 3.2, '$/MMBTU'),
]
{
  const p = latestFuelPrices(ROWS)
  const vtOil = p.find((x) => x.state === 'VT' && x.fuel === 'heating_oil')!
  check('latest residential VT oil', vtOil && vtOil.dollarsPerGallon === 3.62 && vtOil.week === '2026-12-14', JSON.stringify(vtOil))
  check('year-ago from the same week (string value parsed)', vtOil.yearAgo === 3.71 && vtOil.yearAgoWeek === '2025-12-15')
  check('wholesale, regions, nulls and non-gallon units are dropped', p.length === 2, JSON.stringify(p.map((x) => x.state + x.fuel)))
  const b = fuelBlock(p, 'VT', new Date('2026-12-21T12:00:00Z'))!
  check('fuel line wording', b.lines[0] === 'Heating oil in Vermont: $3.62 a gallon, week of Dec 14. A year ago: $3.71.', b.lines[0])
  check('propane line without year-ago', b.lines[1] === 'Propane in Vermont: $3.11 a gallon, week of Dec 14.', b.lines[1])
  check('says before taxes and names EIA', /before taxes.*Energy Information Administration/.test(b.source))
  check('no block in July', fuelBlock(p, 'VT', new Date('2027-07-01T12:00:00Z')) === null)
  check('no block for a state with no price', fuelBlock(p, 'FL', new Date('2026-12-21T12:00:00Z')) === null)
  check('no block when the price is over 21 days old', fuelBlock(p, 'VT', new Date('2027-01-20T12:00:00Z')) === null)
  check('season gate', inHeatingSeason(new Date('2026-10-01T00:00:00Z')) && !inHeatingSeason(new Date('2026-04-15T00:00:00Z')))
}

console.log('\n=== secrets and words ===')
{
  check('every api key redacted', redact('https://x?api_key=a&b=1&api_key=b') === 'https://x?api_key=***&b=1&api_key=***')
  check('api key redacted', redact('https://api.eia.gov/v2/x?api_key=abc123&frequency=weekly') === 'https://api.eia.gov/v2/x?api_key=***&frequency=weekly')
  const g = classifyRecall(GEN)!
  const blocks = [recallBlock([{ item: g, strength: 'brand' }])!, fuelBlock(latestFuelPrices(ROWS), 'VT', new Date('2026-12-21T12:00:00Z'))!]
  const text = blocks.map((b) => [b.title, b.question?.text, ...(b.question?.buttons || []), b.source].join(' ')).join(' ')
  const hits = BANNED.filter((r) => r.test(text))
  check('no banned words in our own text', hits.length === 0, hits.map(String).join())
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
