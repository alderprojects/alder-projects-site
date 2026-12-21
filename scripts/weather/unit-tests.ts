/**
 * v7.5.1 — pure tests for the second-home weather "Watch" part.
 * No network: fixtures follow the api.weather.gov shapes (forecast periods
 * from Hancock NY, BGM 89,53, fetched 21 Dec 2026; alert properties per the
 * NWS CAP GeoJSON fields).
 */
import { alertsForPoint, type NwsAlert, type NwsPeriod } from '@/lib/weather/nws'
import { buildWatch, needsFollowUp, seasonOpen, shouldSendAlertEmail, weekRange, ALERT_EMAIL_MIN_GAP_MS, type FreezeState } from '@/lib/weather/rules'
import { BANNED, followUpBlock, topLine, watchBlock } from '@/lib/weather/copy'

let pass = 0
let fail = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  [PASS] ${name}`) } else { fail++; console.log(`  [FAIL] ${name} ${detail}`) }
}

const TZ = 'America/New_York'
const NOW = new Date('2026-12-21T18:00:00Z')
const NOFLAG: FreezeState = { canFlag: false, flagged: null }
const CANFLAG: FreezeState = { canFlag: true, flagged: null }

function period(n: number, name: string, start: string, isDaytime: boolean, t: number, short = 'Mostly Sunny'): NwsPeriod {
  return { number: n, name, startTime: start, endTime: start, isDaytime, temperature: t, temperatureUnit: 'F', shortForecast: short }
}
// Real first four periods for Hancock NY, then a made-up rest of the week.
const MILD: NwsPeriod[] = [
  period(1, 'This Afternoon', '2026-12-21T12:00:00-05:00', true, 40),
  period(2, 'Tonight', '2026-12-21T18:00:00-05:00', false, 24, 'Partly Cloudy'),
  period(3, 'Tuesday', '2026-12-22T06:00:00-05:00', true, 39),
  period(4, 'Tuesday Night', '2026-12-22T18:00:00-05:00', false, 29, 'Mostly Cloudy'),
]
const DEEP: NwsPeriod[] = [...MILD, period(5, 'Thursday Night', '2026-12-24T18:00:00-05:00', false, -4, 'Clear')]
const HOT: NwsPeriod[] = [
  period(1, 'Today', '2027-07-12T06:00:00-04:00', true, 97),
  period(2, 'Tonight', '2027-07-12T18:00:00-04:00', false, 78),
]

function alert(id: string, event: string, ugc: string[], onset: string, ends: string, expires = ends): NwsAlert {
  return { id, event, severity: 'Severe', urgency: 'Expected', certainty: 'Likely', onset, ends, expires, headline: event, areaDesc: 'Delaware', ugc }
}
const PT = { forecastZone: 'NYZ057', countyZone: 'NYC025' }
const WSW = alert('a1', 'Winter Storm Warning', ['NYZ057'], '2026-12-24T06:00:00-05:00', '2026-12-25T12:00:00-05:00')
const WSA = alert('a2', 'Winter Storm Watch', ['NYZ057'], '2026-12-24T06:00:00-05:00', '2026-12-25T12:00:00-05:00')
const OTHER = alert('a3', 'High Wind Warning', ['NYZ999'], '2026-12-22T06:00:00-05:00', '2026-12-22T20:00:00-05:00')
const EXPIRED = alert('a4', 'Flood Warning', ['NYC025'], '2026-12-19T06:00:00-05:00', '2026-12-20T06:00:00-05:00')

console.log('\n=== alerts match by zone or county ===')
{
  const m = alertsForPoint([WSW, OTHER, EXPIRED], PT)
  check('matches forecast zone and county, not other zones', m.map((a) => a.id).join() === 'a1,a4', m.map((a) => a.id).join())
}

console.log('\n=== quiet week ===')
{
  const w = buildWatch({ periods: MILD, issuedAt: '2026-12-21T17:57:19+00:00', alerts: [], timeZone: TZ, freeze: NOFLAG, now: NOW })
  check('quiet when lows already below freezing this month and nothing severe', w.quiet && w.items.length === 0)
  const b = watchBlock(w, 'Hancock', TZ, weekRange(MILD))
  check('quiet line carries the range', b.lines[0] === 'A quiet week of weather at the house. Lows near 24°F, highs near 40°F.', b.lines[0])
  check('quiet block asks nothing', !b.question)
  check('source names NWS and the issue time', /National Weather Service, issued Mon/.test(b.source), b.source)
}

console.log('\n=== first freeze ===')
{
  const w = buildWatch({ periods: MILD, issuedAt: null, alerts: [], timeZone: TZ, freeze: CANFLAG, now: NOW })
  check('first freeze when the last 30 days stayed above 32°F', w.items[0]?.kind === 'first_freeze')
  check('flag is returned for refresh to save', w.firstFreezeFlagged?.lowF === 24 && w.firstFreezeFlagged.lowDay === 'Monday night', JSON.stringify(w.firstFreezeFlagged))
  const later = buildWatch({ periods: MILD.slice(0, 1), issuedAt: null, alerts: [], timeZone: TZ, freeze: { canFlag: false, flagged: { lowF: 24, lowDay: 'Monday night', until: '2026-12-22T06:00:00-05:00' } }, now: NOW })
  check('a flagged first freeze keeps showing on later runs until its night passes', later.items[0]?.kind === 'first_freeze' && !later.firstFreezeFlagged)
  const after = buildWatch({ periods: MILD, issuedAt: null, alerts: [], timeZone: TZ, freeze: { canFlag: false, flagged: { lowF: 24, lowDay: 'Monday night', until: '2026-12-20T06:00:00-05:00' } }, now: NOW })
  check('and stops after it', !after.items.some((i) => i.kind === 'first_freeze'))
  check('no first freeze when it cannot be flagged', !buildWatch({ periods: MILD, issuedAt: null, alerts: [], timeZone: TZ, freeze: NOFLAG, now: NOW }).items.length)
  check('season: not at launch (no history)', !seasonOpen({ now: new Date('2026-10-05T12:00:00Z'), historyDays: 0, recentLowF: null, flaggedSeason: null }))
  check('season: not in January', !seasonOpen({ now: new Date('2027-01-20T12:00:00Z'), historyDays: 90, recentLowF: 40, flaggedSeason: null }))
  check('season: not twice', !seasonOpen({ now: new Date('2026-11-20T12:00:00Z'), historyDays: 90, recentLowF: 40, flaggedSeason: 2026 }))
  check('season: open in fall with history and no recent freeze', seasonOpen({ now: new Date('2026-10-05T12:00:00Z'), historyDays: 40, recentLowF: 38, flaggedSeason: null }))
  const b = watchBlock(w, 'Hancock', TZ, weekRange(MILD))
  check('first-freeze line uses the coldest night', b.lines[0] === 'First freeze of the season looks likely: down to 24°F on Monday night.', b.lines[0])
  check('first-freeze buttons answer the question', b.question?.buttons.join('|') === 'Heat stays on|Water is shut off|Not yet|Not sure')
}

console.log('\n=== deep cold ===')
{
  const w = buildWatch({ periods: DEEP, issuedAt: null, alerts: [], timeZone: TZ, freeze: NOFLAG, now: NOW })
  check('deep cold at or below 10°F', w.items[0]?.kind === 'deep_cold' && w.items[0].facts.lowF === -4)
  check('deep cold alone is not severe (no alert email)', !w.severe)
  check('top line', topLine(w, 'Hancock', TZ, weekRange(DEEP)) === 'Very cold night ahead: down to -4°F on Thursday night.', topLine(w, 'Hancock', TZ, weekRange(DEEP)))
}

console.log('\n=== warnings ===')
{
  const w = buildWatch({ periods: DEEP, issuedAt: null, alerts: [WSA, WSW], timeZone: TZ, freeze: NOFLAG, now: NOW })
  check('watch and warning merge into one winter item, severe', w.items.filter((i) => i.kind === 'winter_storm').length === 1 && w.severe)
  check('forecast cold is dropped when a winter alert covers it', !w.items.some((i) => i.kind === 'deep_cold'))
  const b = watchBlock(w, 'Hancock', TZ, weekRange(DEEP))
  check('warning line', b.lines[0] === 'Winter Storm Warning for Hancock from Thursday. Snow can block the drive and bring down lines.', b.lines[0])
  check('warning asks about someone nearby', b.question?.id === 'weather_contact')
  const watchOnly = buildWatch({ periods: MILD, issuedAt: null, alerts: [WSA], timeZone: TZ, freeze: NOFLAG, now: NOW })
  check('a winter storm watch alone is not severe', !watchOnly.severe)
  const expired = buildWatch({ periods: MILD, issuedAt: null, alerts: [EXPIRED], timeZone: TZ, freeze: NOFLAG, now: NOW })
  check('expired alerts are ignored', expired.items.length === 0)
  const hurricane = buildWatch({ periods: HOT, issuedAt: null, alerts: [alert('h', 'Hurricane Watch', ['FLZ065'], '2027-07-13T06:00:00-04:00', '2027-07-14T06:00:00-04:00')], timeZone: TZ, freeze: NOFLAG, now: new Date('2027-07-12T12:00:00Z') })
  check('hurricane watch counts as severe and ranks first', hurricane.severe && hurricane.items[0].kind === 'tropical')
}

console.log('\n=== unknown alerts and empty forecasts ===')
{
  const tor = alert('t', 'Tornado Warning', ['NYZ057'], '2026-12-22T14:00:00-05:00', '2026-12-22T15:00:00-05:00')
  const w = buildWatch({ periods: MILD, issuedAt: null, alerts: [tor], timeZone: TZ, freeze: NOFLAG, now: NOW })
  check('an unmapped warning is shown, severe, never quiet', w.items[0]?.kind === 'other_alert' && w.severe && !w.quiet)
  check('unmapped warning line', watchBlock(w, 'Hancock', TZ, weekRange(MILD)).lines[0] === 'Tornado Warning for Hancock from Tuesday.', watchBlock(w, 'Hancock', TZ, weekRange(MILD)).lines[0])
  const adv = alert('w', 'Winter Weather Advisory', ['NYZ057'], '2026-12-23T06:00:00-05:00', '2026-12-23T18:00:00-05:00')
  const wa = buildWatch({ periods: MILD, issuedAt: null, alerts: [adv], timeZone: TZ, freeze: NOFLAG, now: NOW })
  check('winter weather advisory shows as winter, not severe', wa.items[0]?.kind === 'winter_storm' && !wa.severe)
  const empty = buildWatch({ periods: [], issuedAt: null, alerts: [], timeZone: TZ, freeze: CANFLAG, now: NOW })
  check('empty forecast is not quiet', !empty.quiet)
  check('empty forecast says it was not available', /not available/.test(watchBlock(empty, 'Hancock', TZ, weekRange([])).lines[0]))
  check('bad time zone does not throw in the source line', /National Weather Service/.test(watchBlock(empty, 'Hancock', 'Not/AZone', {}).source))
}

console.log('\n=== heat ===')
{
  const w = buildWatch({ periods: HOT, issuedAt: null, alerts: [], timeZone: TZ, freeze: NOFLAG, now: new Date('2027-07-12T12:00:00Z') })
  check('hot stretch at 95°F or more', w.items[0]?.kind === 'hot_days' && w.items[0].facts.highF === 97)
  check('heat question allows "No AC"', watchBlock(w, 'Fort Myers', TZ, weekRange(HOT)).question?.buttons.includes('No AC') === true)
}

console.log('\n=== follow-up and alert email cap ===')
{
  check('follow-up when last week had a severe kind that ended', needsFollowUp(['winter_storm'], []))
  check('no follow-up while a warning of that kind is live (NWS gives updates new ids)', !needsFollowUp(['winter_storm'], ['winter_storm']))
  check('follow-up buttons', followUpBlock().question?.buttons.join('|') === 'Yes, all fine|Yes, something needs fixing|Not yet|Not sure')
  const sev = buildWatch({ periods: DEEP, issuedAt: null, alerts: [WSW], timeZone: TZ, freeze: NOFLAG, now: NOW })
  check('alert email needs opt-in', !shouldSendAlertEmail(sev, null, NOW, false))
  check('alert email when severe and opted in', shouldSendAlertEmail(sev, null, NOW, true))
  check('at most one per 48h', !shouldSendAlertEmail(sev, new Date(NOW.getTime() - ALERT_EMAIL_MIN_GAP_MS + 60_000), NOW, true))
}

console.log('\n=== banned words across every block ===')
{
  const blocks = [
    watchBlock(buildWatch({ periods: DEEP, issuedAt: null, alerts: [WSW], timeZone: TZ, freeze: NOFLAG, now: NOW }), 'Hancock', TZ, weekRange(DEEP)),
    watchBlock(buildWatch({ periods: MILD, issuedAt: null, alerts: [], timeZone: TZ, freeze: NOFLAG, now: NOW }), 'Hancock', TZ, weekRange(MILD)),
    watchBlock(buildWatch({ periods: HOT, issuedAt: null, alerts: [], timeZone: TZ, freeze: NOFLAG, now: NOW }), 'Fort Myers', TZ, weekRange(HOT)),
    followUpBlock(),
  ]
  const text = blocks.map((b) => [b.title, ...b.lines, b.question?.text, ...(b.question?.buttons || []), b.source].join(' ')).join(' ')
  const hits = BANNED.filter((r) => r.test(text))
  check('no banned words', hits.length === 0, hits.map(String).join())
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
