/**
 * v7.5.1 — words for the weekly email's "Watch" part.
 *
 * Voice: a helpful neighbour. Short sentences, plain words. No "safe", no
 * promise, no advice beyond "this may be a good week to have someone look".
 * Buttons answer the question asked. Every block ends with the source line.
 */
import type { WatchItem, WatchResult } from './rules'

export interface WatchBlock {
  title: string
  lines: string[]
  question?: { id: string; text: string; buttons: string[] }
  source: string
}

const deg = (n?: number) => (n === undefined ? '' : `${n}°F`)
const when = (d?: string) => (d ? ` on ${d}` : '')
const from = (d?: string) => (d ? ` from ${d}` : '')

function line(i: WatchItem, place: string): string {
  const f = i.facts
  switch (i.kind) {
    case 'tropical':
      return `${f.event} for ${place}${from(f.startsLocal)}.`
    case 'winter_storm':
      return `${f.event} for ${place}${from(f.startsLocal)}. Snow can block the drive and bring down lines.`
    case 'ice':
      return `${f.event} for ${place}${from(f.startsLocal)}. Ice can bring down trees and power lines.`
    case 'extreme_cold':
      return `${f.event} for ${place}${from(f.startsLocal)}.`
    case 'freeze':
      return `${f.event} for ${place}${from(f.startsLocal)}.`
    case 'flood':
      return `${f.event} for ${place}${from(f.startsLocal)}.`
    case 'wind':
      return `${f.event} for ${place}${from(f.startsLocal)}. Strong wind can bring down limbs and lines.`
    case 'heat':
      return `${f.event} for ${place}${from(f.startsLocal)}.`
    case 'deep_cold':
      return `Very cold night ahead: down to ${deg(f.lowF)}${when(f.lowDay)}.`
    case 'first_freeze':
      return `First freeze of the season looks likely: down to ${deg(f.lowF)}${when(f.lowDay)}.`
    case 'hot_days':
      return `Hot stretch ahead: up to ${deg(f.highF)}${when(f.highDay)}.`
    case 'other_alert':
      return `${f.event} for ${place}${from(f.startsLocal)}.`
  }
}

// One question per block, matched to the most important item.
function question(i: WatchItem): WatchBlock['question'] {
  switch (i.kind) {
    case 'tropical':
    case 'winter_storm':
    case 'ice':
    case 'flood':
    case 'wind':
    case 'other_alert':
      return {
        id: 'weather_contact',
        text: 'Is there someone nearby who could look at the house after it passes?',
        buttons: ['Yes', 'Not yet', 'Not sure'],
      }
    case 'extreme_cold':
    case 'freeze':
    case 'deep_cold':
      return {
        id: 'weather_heat_check',
        text: 'Has anyone checked the heat at the house lately?',
        buttons: ['Yes', 'Not yet', 'Not sure'],
      }
    case 'first_freeze':
      return {
        id: 'weather_water_ready',
        text: 'Is the house ready for freezing nights?',
        buttons: ['Heat stays on', 'Water is shut off', 'Not yet', 'Not sure'],
      }
    case 'heat':
    case 'hot_days':
      return {
        id: 'weather_ac_check',
        text: 'Is the air conditioning set for the empty house?',
        buttons: ['Yes', 'Not yet', 'Not sure', 'No AC'],
      }
  }
}

export function sourceLine(issuedAt: string | null, timeZone: string): string {
  if (!issuedAt) return 'From the National Weather Service. Check weather.gov for the latest.'
  let t: string
  try {
    t = new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: timeZone || 'America/New_York' }).format(new Date(issuedAt))
  } catch {
    return 'From the National Weather Service. Check weather.gov for the latest.'
  }
  return `From the National Weather Service, issued ${t}. Forecasts change; weather.gov has the latest.`
}

export function watchBlock(
  w: WatchResult,
  place: string,
  timeZone: string,
  range: { lowF?: number; highF?: number }
): WatchBlock {
  const source = sourceLine(w.issuedAt, timeZone)
  if (!w.quiet && w.items.length === 0) {
    // No forecast came back: say so rather than calling the week quiet.
    return { title: 'Weather at the house', lines: ['The forecast for the house was not available this morning. weather.gov has it.'], source }
  }
  if (w.quiet) {
    const r =
      range.lowF !== undefined && range.highF !== undefined
        ? ` Lows near ${deg(range.lowF)}, highs near ${deg(range.highF)}.`
        : ''
    return { title: 'Weather at the house', lines: [`A quiet week of weather at the house.${r}`], source }
  }
  return {
    title: 'Weather at the house',
    lines: w.items.map((i) => line(i, place)),
    question: question(w.items[0]),
    source,
  }
}

export function followUpBlock(): WatchBlock {
  return {
    title: 'After the storm',
    lines: ['The storm warning for the house has ended.'],
    question: {
      id: 'weather_after_storm',
      text: 'Has anyone looked at the house since?',
      buttons: ['Yes, all fine', 'Yes, something needs fixing', 'Not yet', 'Not sure'],
    },
    source: 'From National Weather Service alerts, checked each morning.',
  }
}

/** One-line top sentence for the email. */
export function topLine(w: WatchResult, place: string, timeZone: string, range: { lowF?: number; highF?: number }): string {
  if (w.items.length) return line(w.items[0], place)
  return watchBlock(w, place, timeZone, range).lines[0]
}

/** Words the copy must never contain. Checked in tests. */
export const BANNED = [/\bsafe\b/i, /guarantee/i, /real[- ]time/i, /\blive\b/i, /!/, /\bcamp\b/i, /you should/i]
