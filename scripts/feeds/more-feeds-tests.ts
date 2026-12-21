/**
 * v7.5.4 — pure tests for drought, tides, wildfire and the Vermont
 * cyanobacteria tracker. Fixtures follow live responses of 21 Dec 2026
 * (Drought Monitor CSV for Addison County VT; NOAA predictions shape;
 * WFIGS attribute names; VDH tracker field values).
 */
import { droughtBlock, droughtLine, parseDroughtCsv, DROUGHT_CREDIT } from '@/lib/feeds/drought'
import { highestHigh, milesBetween, nearestStation, tideBlock, tideLine, type TideStation } from '@/lib/feeds/tides'
import { fireBlock, fireLine, notableFires, type FireIncident } from '@/lib/feeds/wildfire'
import { cyanoBlock, latestByWater, OUT_FIELDS, parseIntensity, type CyanoReport } from '@/lib/feeds/cyanobacteria'
import { BANNED } from '@/lib/weather/copy'

let pass = 0
let fail = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  [PASS] ${name}`) } else { fail++; console.log(`  [FAIL] ${name} ${detail}`) }
}

console.log('\n=== drought ===')
const CSV = [
  'MapDate,FIPS,County,State,None,D0,D1,D2,D3,D4,ValidStart,ValidEnd,StatisticFormatID',
  '20261215,50001,Addison County,VT,0.00,100.00,87.82,0.00,0.00,0.00,2026-12-15,2026-12-21,1', // live row
  '20261208,50001,Addison County,VT,0.00,100.00,70.10,0.00,0.00,0.00,2026-12-08,2026-12-14,1',
].join('\r\n')
{
  const rows = parseDroughtCsv(CSV)
  check('parses by header names', rows.length === 2 && rows[0].mapDate === '2026-12-15' && rows[0].d1 === 87.82 && rows[0].fips === '50001')
  const l = droughtLine(rows[0], rows[1])!
  check('worst level covering 10%+ (D1), with trend', l.line === '88% of Addison County is in moderate drought (D1) or worse, as of Dec 15. That is up from last week.', l.line)
  const allDry = { ...rows[0], d1: 5 }
  check('abnormally dry wording when only D0 is widespread', droughtLine(allDry, null)!.line === 'All of Addison County is abnormally dry, as of Dec 15.', droughtLine(allDry, null)!.line)
  check('no line when under 10% even D0', droughtLine({ ...rows[0], d0: 4, d1: 0 }, null) === null)
  check('header change is an error, not a wrong number', (() => { try { parseDroughtCsv('MapDate,FIPS\n1,2'); return false } catch { return true } })())
  const b = droughtBlock(rows[0], rows[1], true)!
  check('well houses get the well question', b.question?.id === 'well_water_ok')
  check('required credit line', b.source.endsWith(DROUGHT_CREDIT))
  check('no well, no question', !droughtBlock(rows[0], rows[1], false)!.question)
}

console.log('\n=== tides ===')
const STN: TideStation[] = [
  { id: '8725520', name: 'Fort Myers, Caloosahatchee River', state: 'FL', lat: 26.6477, lng: -81.8712, type: 'R' },
  { id: '8725541', name: 'Redfish Pass', state: 'FL', lat: 26.5467, lng: -82.1867, type: 'S' },
  { id: '8447435', name: 'Chatham, Lydia Cove', state: 'MA', lat: 41.6885, lng: -69.9511, type: 'R' },
]
{
  check('distance roughly right (Fort Myers to Chatham > 1,000 mi)', milesBetween(26.65, -81.87, 41.69, -69.95) > 1000)
  const n = nearestStation(26.6, -81.9, STN)!
  check('nearest reference station within 15 mi wins', n.id === '8725520' && n.miles < 15, JSON.stringify(n))
  check('no station beyond 30 mi', nearestStation(44.0, -73.1, STN) === null)
  const preds = [
    { t: '2026-12-22 06:42', v: 1.9, type: 'H' as const },
    { t: '2026-12-22 13:10', v: -0.2, type: 'L' as const },
    { t: '2026-12-24 07:12', v: 2.94, type: 'H' as const },
  ]
  check('highest high', highestHigh(preds)?.v === 2.94)
  check('tide line uses station local time as given', tideLine('Fort Myers', highestHigh(preds)!) === 'Highest tide this week at Fort Myers: 2.9 ft on Thursday at 7:12 AM.', tideLine('Fort Myers', highestHigh(preds)!))
  check('says predictions can be beaten by wind and storms', /Wind and storms/.test(tideBlock('Fort Myers', preds)!.source))
  check('no highs, no block', tideBlock('x', [{ t: '2026-12-22 13:10', v: -0.2, type: 'L' }]) === null)
}

console.log('\n=== wildfire ===')
function F(name: string, acres: number | null, contained: number | null): FireIncident {
  return { name, countyFips: '08117', county: 'Summit', state: 'CO', acres, contained, discovered: '2027-07-02T18:00:00.000Z' }
}
{
  const n = notableFires([F('TINY', 2, 0), F('BUFFALO MOUNTAIN', 1240, 30), F('SILVERTHORNE FIRE', 55, 80), F('OTHER', 12, null)])
  check('10 acres or more, largest first, at most 2', n.length === 2 && n[0].name === 'BUFFALO MOUNTAIN')
  check('fire line', fireLine(n[0], 'Summit County') === 'Wildfire in Summit County: Buffalo Mountain Fire, about 1,240 acres, 30% contained.', fireLine(n[0], 'Summit County'))
  check('no double "Fire"', fireLine(F('SILVERTHORNE FIRE', 55, 80), 'Summit County').includes('Silverthorne Fire,'))
  check('unknown size and containment are left out', fireLine(F('X', null, null), 'Summit County') === 'Wildfire in Summit County: X Fire.')
  const b = fireBlock([F('BUFFALO MOUNTAIN', 1240, 30)], 'Summit County', null)!
  check('points to the county emergency office for orders', /emergency office/.test(b.source))
  check('no small fires, no block', fireBlock([F('TINY', 2, 0)], 'Summit County', null) === null)
}

console.log('\n=== Vermont cyanobacteria ===')
{
  const p = parseIntensity('1a - No Cyanobacteria Observed - clear water')
  check('intensity parsed (live value)', p.level === 'none' && p.text === 'no cyanobacteria observed, clear water', JSON.stringify(p))
  check('bloom level', parseIntensity('3 - Bloom - cyanobacteria present').level === 'bloom')
  const R = function (water: string, date: string, level: CyanoReport['level'], text: string): CyanoReport {
    return { reportDate: date, waterbody: water, municipality: 'Salisbury', site: 'Town beach', level, levelText: text }
  }
  const latest = latestByWater([
    R('Lake Dunmore', '2027-07-01', 'none', 'no cyanobacteria seen'),
    R('Lake Dunmore', '2027-07-08', 'low', 'some cyanobacteria seen'),
    R('Lake Dunmore', '2027-07-08', 'bloom', 'bloom'),
  ])
  check('newest per lake, worst on a tie', latest.length === 1 && latest[0].level === 'bloom')
  const b = cyanoBlock(latest, new Date('2027-07-10T12:00:00Z'))!
  check('line and bloom flagged', b.lines[0] === 'Lake Dunmore, Jul 8: bloom (Town beach).' && b.notable, b.lines[0])
  check('older than 14 days is left out', cyanoBlock(latest, new Date('2027-08-01T12:00:00Z')) === null)
  check('privacy: only named fields, no names or emails', !OUT_FIELDS.some((f) => /name|email|observer|volunteer|phone|contact/i.test(f) && f !== 'SiteName'))
  check('never repeats the tracker status ("Generally Safe")', !OUT_FIELDS.includes('Status_Web' as never))
}

console.log('\n=== words ===')
{
  const rows = parseDroughtCsv(CSV)
  const texts = [
    droughtBlock(rows[0], rows[1], true)!,
    tideBlock('Fort Myers', [{ t: '2026-12-24 07:12', v: 2.94, type: 'H' }])!,
    fireBlock([F('BUFFALO MOUNTAIN', 1240, 30)], 'Summit County', null)!,
    cyanoBlock([{ reportDate: '2027-07-08', waterbody: 'Lake Dunmore', municipality: 'Salisbury', site: '', level: 'none', levelText: 'no cyanobacteria seen' }], new Date('2027-07-10T12:00:00Z'))!,
  ]
  // The drought credit line carries a URL ("...unl.edu."); check our words only.
  const text = texts.map((b) => [b.title, ...b.lines, b.source.replace(DROUGHT_CREDIT, '')].join(' ')).join(' ')
  const hits = BANNED.filter((r) => r.test(text))
  check('no banned words', hits.length === 0, hits.map(String).join())
  check('no go/stay advice on fires', !/evacuate now|leave now|stay put/i.test(text))
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
