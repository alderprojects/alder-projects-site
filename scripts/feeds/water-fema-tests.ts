/**
 * v7.5.3 — pure tests for FEMA declarations and USGS water levels.
 * The FEMA fixture follows the live record DR-4834-FL (Hurricane Milton,
 * Lee County, declared 2024-10-11; fetched 21 Dec 2026). USGS fixtures
 * follow the documented "daily" feature properties (time, value,
 * unit_of_measure).
 */
import { countiesFor, countyKey, femaBlock, FEMA_CREDIT, type FemaDeclaration } from '@/lib/feeds/fema'
import { levelChange, waterBlock, waterLine, type DailyValue } from '@/lib/feeds/water'
import { BANNED } from '@/lib/weather/copy'

let pass = 0
let fail = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  [PASS] ${name}`) } else { fail++; console.log(`  [FAIL] ${name} ${detail}`) }
}

const MILTON: FemaDeclaration = {
  femaDeclarationString: 'DR-4834-FL',
  disasterNumber: 4834,
  state: 'FL',
  declarationType: 'DR',
  declarationDate: '2024-10-11T00:00:00.000Z',
  incidentType: 'Hurricane',
  declarationTitle: 'HURRICANE MILTON',
  ihProgramDeclared: true,
  iaProgramDeclared: false,
  paProgramDeclared: true,
  hmProgramDeclared: true,
  incidentBeginDate: '2024-10-05T00:00:00.000Z',
  incidentEndDate: '2024-11-02T00:00:00.000Z',
  fipsStateCode: '12',
  fipsCountyCode: '071',
  designatedArea: 'Lee (County)',
  lastIAFilingDate: '2025-01-08T00:00:00.000Z',
}
const STATEWIDE: FemaDeclaration = { ...MILTON, femaDeclarationString: 'EM-3600-FL', declarationType: 'EM', fipsCountyCode: '000', designatedArea: 'Statewide', ihProgramDeclared: false, lastIAFilingDate: null, declarationDate: '2024-10-07T00:00:00.000Z' }
const TRIBAL: FemaDeclaration = { ...STATEWIDE, femaDeclarationString: 'DR-4900-FL', designatedArea: 'Seminole Tribe of Florida', tribalRequest: true }

console.log('\n=== FEMA ===')
{
  check('county key pads codes', countyKey({ fipsStateCode: '12', fipsCountyCode: '71' }) === '12071')
  check('county declaration hits only that county', countiesFor(MILTON, ['12071', '12015', '50001']).join() === '12071')
  check('statewide declaration hits every covered county in the state', countiesFor(STATEWIDE, ['12071', '12015', '50001']).join() === '12071,12015')
  check('a tribal row with county 000 does not fan out', countiesFor(TRIBAL, ['12071', '12015']).length === 0)
  check('a 3-digit county code is never matched', countiesFor(STATEWIDE, ['071']).length === 0)
  check('uncovered county ignored', countiesFor(MILTON, ['50001']).length === 0)
  const b = femaBlock([MILTON, STATEWIDE, MILTON], 'Lee County', new Date('2026-12-21T18:30:00Z'), new Date('2024-10-20T12:00:00Z'))!
  check('one line per declaration, newest first', b.lines.length === 2 && b.lines[0].startsWith('Lee County is part of a federal major-disaster'), b.lines.join(' / '))
  check('major disaster line', b.lines[0] === 'Lee County is part of a federal major-disaster declaration made on Oct 11, 2024: Hurricane Milton. Help for individuals is part of it. FEMA lists Jan 8, 2025 as the last day to apply.', b.lines[0])
  check('emergency line without help or last day', b.lines[1] === 'Lee County is part of a federal emergency declaration made on Oct 7, 2024: Hurricane Milton.', b.lines[1])
  const late = femaBlock([MILTON], 'Lee County', new Date('2026-12-21T18:30:00Z'))!
  check('a last day to apply that has passed is not shown', !/last day to apply/.test(late.lines[0]), late.lines[0])
  check('source carries retrieval time and the required FEMA line', b.source.includes('retrieved Dec 21') && b.source.endsWith(FEMA_CREDIT), b.source)
  check('links DisasterAssistance.gov', b.links[0] === 'https://www.disasterassistance.gov/')
  check('no rows, no block', femaBlock([], 'Lee County', new Date()) === null)
}

console.log('\n=== USGS water ===')
function D(time: string, value: number, unit = 'ft'): DailyValue {
  return { time, value, unit }
}
{
  const rising = [D('2027-04-01', 10.0), D('2027-04-04', 10.3), D('2027-04-08', 11.25)]
  const c = levelChange(rising)!
  check('change against 7 days earlier', c.latestDay === '2027-04-08' && c.weekAgoDay === '2027-04-01' && c.changeFt === 1.25, JSON.stringify(c))
  check('fast rise is notable', waterLine('Lake Dunmore', c).notable && waterLine('Lake Dunmore', c).line === 'Lake Dunmore: 1.3 ft higher than a week ago.', waterLine('Lake Dunmore', c).line)
  const steady = levelChange([D('2027-01-01', 5.0), D('2027-01-08', 5.04)])!
  check('under 0.1 ft is about the same', waterLine('Lake Bomoseen', steady).line === 'Lake Bomoseen: about the same as a week ago.')
  const falling = levelChange([D('2027-10-01', 7.0), D('2027-10-09', 6.5)])!
  check('±1 day tolerance and lower wording', falling.weekAgoDay === '2027-10-01' && waterLine('Lake', falling).line === 'Lake: 0.5 ft lower than a week ago.', JSON.stringify(falling))
  const near = levelChange([D('2027-04-01', 10.0), D('2027-04-08', 10.96)])!
  check('0.96 ft prints 1.0 and counts as notable', waterLine('Lake', near).line === 'Lake: 1.0 ft higher than a week ago.' && waterLine('Lake', near).notable)
  const gap = levelChange([D('2027-10-01', 7.0), D('2027-10-04', 6.9)])!
  check('no week-ago reading says so', waterLine('Lake', { ...gap, weekAgoDay: null, changeFt: null }).line === 'Lake: no reading from a week ago to compare.')
  check('non-foot units are ignored', levelChange([D('2027-01-01', 300, 'ft3/s')]) === null)
  check('empty gives no block', waterBlock([]) === null)
  const blk = waterBlock([{ name: 'Lake Dunmore', change: c }])!
  check('block marks provisional data', /provisional/.test(blk.source) && blk.notable)
}

console.log('\n=== words ===')
{
  const b = femaBlock([MILTON], 'Lee County', new Date('2026-12-21T18:30:00Z'))!
  const w = waterBlock([{ name: 'Lake Dunmore', change: levelChange([D('2027-04-01', 10), D('2027-04-08', 11.25)])! }])!
  const text = [b.title, ...b.lines, b.question.text, ...b.question.buttons, w.title, ...w.lines, w.source].join(' ')
  const hits = BANNED.filter((r) => r.test(text))
  check('no banned words', hits.length === 0, hits.map(String).join())
  check('never says the owner qualifies', !/qualif|eligible|you can get/i.test(text))
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
