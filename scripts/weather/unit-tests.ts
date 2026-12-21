/**
 * v7.5.1 — pure tests for the second-home weather "Watch" part.
 * No network: fixtures follow the api.weather.gov shapes (forecast periods
 * from Hancock NY, BGM 89,53, fetched 21 Dec 2026; alert properties per the
 * NWS CAP GeoJSON fields).
 */
import { alertsForPoint, type NwsAlert, type NwsPeriod } from '@/lib/weather/nws'
import { buildWatch, needsFollowUp, shouldSendAlertEmail, weekRange, ALERT_EMAIL_MIN_GAP_MS } from '@/lib/weather/rules'
import { BANNED, followUpBlock, topLine, watchBlock } from '@/lib/weather/copy'

let pass = 0
let fail = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  [PASS] ${name}`) } else { fail++; console.log(`  [FAIL] ${name} ${detail}`) }
}

const TZ = 'America/New_York'
const NOW = new Date('2026-12-21T18:00:00Z')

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
  const w = buildWatch({ periods: MILD, issuedAt: '2026-12-21T17:57:19+00:00', alerts: [], timeZone: TZ, recentLowF: 20, now: NOW })
  check('quiet when lows already below freezing this month and nothing severe', w.quiet && w.items.length === 0)
  const b = watchBlock(w, 'Hancock', TZ, weekRange(MILD))
  check('quiet line carries the range', b.lines[0] === 'A quiet week of weather at the house. Lows near 24°F, highs near 40°F.', b.lines[0])
  check('quiet block asks nothing', !b.question)
  check('source names NWS and the issue time', /National Weather Service, issued Mon/.test(b.source), b.source)
}

console.log('\n=== first freeze ===')
{
  const w = buildWatch({ periods: MILD, issuedAt: null, alerts: [], timeZone: TZ, recentLowF: 38, now: NOW })
  check('first freeze when the last 30 days stayed above 32°F', w.items[0]?.kind === 'first_freeze')
  check('no first freeze without history? treated as first', buildWatch({ periods: MILD, issuedAt: null, alerts: [], timeZone: TZ, recentLowF: null, now: NOW }).items[0]?.kind === 'first_freeze')
  const b = watchBlock(w, 'Hancock', TZ, weekRange(MILD))
  check('first-freeze line uses the coldest night', b.lines[0] === 'First freeze of the season looks likely: down to 24°F on Monday.', b.lines[0])
  check('first-freeze buttons answer the question', b.question?.buttons.join('|') === 'Heat stays on|Water is shut off|Not yet|Not sure')
}

console.log('\n=== deep cold ===')
{
  const w = buildWatch({ periods: DEEP, issuedAt: null, alerts: [], timeZone: TZ, recentLowF: 10, now: NOW })
  check('deep cold at or below 10°F', w.items[0]?.kind === 'deep_cold' && w.items[0].facts.lowF === -4)
  check('deep cold alone is not severe (no alert email)', !w.severe)
  check('top line', topLine(w, 'Hancock', TZ, weekRange(DEEP)) === 'Very cold night ahead: down to -4°F on Thursday.', topLine(w, 'Hancock', TZ, weekRange(DEEP)))
}

console.log('\n=== warnings ===')
{
  const w = buildWatch({ periods: DEEP, issuedAt: null, alerts: [WSA, WSW], timeZone: TZ, recentLowF: 10, now: NOW })
  check('watch and warning merge into one winter item, severe', w.items.filter((i) => i.kind === 'winter_storm').length === 1 && w.severe)
  check('forecast cold is dropped when a winter alert covers it', !w.items.some((i) => i.kind === 'deep_cold'))
  const b = watchBlock(w, 'Hancock', TZ, weekRange(DEEP))
  check('warning line', b.lines[0] === 'Winter Storm Warning for Hancock from Thursday. Snow can block the drive and bring down lines.', b.lines[0])
  check('warning asks about someone nearby', b.question?.id === 'weather_contact')
  const watchOnly = buildWatch({ periods: MILD, issuedAt: null, alerts: [WSA], timeZone: TZ, recentLowF: 10, now: NOW })
  check('a winter storm watch alone is not severe', !watchOnly.severe)
  const expired = buildWatch({ periods: MILD, issuedAt: null, alerts: [EXPIRED], timeZone: TZ, recentLowF: 10, now: NOW })
  check('expired alerts are ignored', expired.items.length === 0)
  const hurricane = buildWatch({ periods: HOT, issuedAt: null, alerts: [alert('h', 'Hurricane Watch', ['FLZ065'], '2027-07-13T06:00:00-04:00', '2027-07-14T06:00:00-04:00')], timeZone: TZ, recentLowF: 70, now: new Date('2027-07-12T12:00:00Z') })
  check('hurricane watch counts as severe and ranks first', hurricane.severe && hurricane.items[0].kind === 'tropical')
}

console.log('\n=== heat ===')
{
  const w = buildWatch({ periods: HOT, issuedAt: null, alerts: [], timeZone: TZ, recentLowF: 70, now: new Date('2027-07-12T12:00:00Z') })
  check('hot stretch at 95°F or more', w.items[0]?.kind === 'hot_days' && w.items[0].facts.highF === 97)
  check('heat question allows "No AC"', watchBlock(w, 'Fort Myers', TZ, weekRange(HOT)).question?.buttons.includes('No AC') === true)
}

console.log('\n=== follow-up and alert email cap ===')
{
  check('follow-up when last week had a severe alert that ended', needsFollowUp(['a1'], []))
  check('no follow-up while it is still active', !needsFollowUp(['a1'], ['a1']))
  check('follow-up buttons', followUpBlock().question?.buttons.join('|') === 'Yes, all fine|Yes, something needs fixing|Not yet|Not sure')
  const sev = buildWatch({ periods: DEEP, issuedAt: null, alerts: [WSW], timeZone: TZ, recentLowF: 10, now: NOW })
  check('alert email needs opt-in', !shouldSendAlertEmail(sev, null, NOW, false))
  check('alert email when severe and opted in', shouldSendAlertEmail(sev, null, NOW, true))
  check('at most one per 48h', !shouldSendAlertEmail(sev, new Date(NOW.getTime() - ALERT_EMAIL_MIN_GAP_MS + 60_000), NOW, true))
}

console.log('\n=== banned words across every block ===')
{
  const blocks = [
    watchBlock(buildWatch({ periods: DEEP, issuedAt: null, alerts: [WSW], timeZone: TZ, recentLowF: 10, now: NOW }), 'Hancock', TZ, weekRange(DEEP)),
    watchBlock(buildWatch({ periods: MILD, issuedAt: null, alerts: [], timeZone: TZ, recentLowF: 40, now: NOW }), 'Hancock', TZ, weekRange(MILD)),
    watchBlock(buildWatch({ periods: HOT, issuedAt: null, alerts: [], timeZone: TZ, recentLowF: 70, now: NOW }), 'Fort Myers', TZ, weekRange(HOT)),
    followUpBlock(),
  ]
  const text = blocks.map((b) => [b.title, ...b.lines, b.question?.text, ...(b.question?.buttons || []), b.source].join(' ')).join(' ')
  const hits = BANNED.filter((r) => r.test(text))
  check('no banned words', hits.length === 0, hits.map(String).join())
}

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
