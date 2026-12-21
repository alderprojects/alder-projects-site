/**
 * v7.5.4 — NOAA CO-OPS tide predictions for coastal places. Free, no key;
 * NOAA asks for an application name on every call and attribution
 * ("may be used freely by the public"; "NOS requests that attribution be
 * given", tidesandcurrents.noaa.gov/disclaimers.html).
 *
 * Station list and predictions shapes verified live on 21 Dec 2026:
 *   stations.json?type=tidepredictions -> {stations:[{id,name,state,lat,lng,type,reference_id}]}
 *   datagetter?product=predictions&interval=hilo -> {predictions:[{t,v,type}]}
 *
 * v1 reports the week's highest predicted high tide at the nearest station.
 * Predictions are astronomical only: wind and storms can push water higher,
 * and the copy says so. The high-tide flooding outlook is a later build.
 */
import { getJson } from './http'

const API = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter'
const STATIONS = 'https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions'
const APP = 'alderprojects'

export interface TideStation {
  id: string
  name: string
  state: string
  lat: number
  lng: number
  type: string // R reference, S subordinate
}

export async function fetchTideStations(): Promise<TideStation[]> {
  const r = await getJson<{ stations?: TideStation[] }>(STATIONS)
  return (r.stations || []).map((s) => ({ ...s, id: String(s.id), lat: Number(s.lat), lng: Number(s.lng) }))
}

const R_MI = 3958.8
export function milesBetween(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(bLat - aLat)
  const dLon = rad(bLon - aLon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2
  return 2 * R_MI * Math.asin(Math.sqrt(h))
}

/** Nearest station; a reference station within 15 miles wins over a closer subordinate one. Max 30 miles. Pure. */
export function nearestStation(lat: number, lon: number, stations: TideStation[]): (TideStation & { miles: number }) | null {
  const withD = stations.map((s) => ({ ...s, miles: milesBetween(lat, lon, s.lat, s.lng) })).filter((s) => s.miles <= 30)
  if (!withD.length) return null
  withD.sort((a, b) => a.miles - b.miles)
  const ref = withD.find((s) => s.type === 'R' && s.miles <= 15)
  return ref || withD[0]
}

export interface TidePrediction {
  t: string // "YYYY-MM-DD HH:MM" station local time
  v: number // feet above MLLW
  type: 'H' | 'L'
}

export async function fetchHiLo(stationId: string, begin: Date, hours = 168): Promise<TidePrediction[]> {
  const d = begin.toISOString().slice(0, 10).replace(/-/g, '')
  const q = new URLSearchParams({
    product: 'predictions',
    station: stationId,
    begin_date: d,
    range: String(hours),
    datum: 'MLLW',
    interval: 'hilo',
    units: 'english',
    time_zone: 'lst_ldt',
    format: 'json',
    application: APP,
  })
  const r = await getJson<{ predictions?: { t: string; v: string; type: string }[]; error?: { message?: string } }>(`${API}?${q}`)
  if (r.error) throw new Error(`NOAA tides: ${r.error.message || 'error'}`)
  return (r.predictions || []).map((p) => ({ t: p.t, v: Number(p.v), type: p.type === 'H' ? 'H' : 'L' }))
}

/** The highest predicted high tide in the list. Pure. */
export function highestHigh(preds: TidePrediction[]): TidePrediction | null {
  return preds.filter((p) => p.type === 'H' && Number.isFinite(p.v)).sort((a, b) => b.v - a.v)[0] || null
}

export function tideLine(stationName: string, top: TidePrediction): string {
  const [day, hm] = top.t.split(' ')
  const dt = new Date(`${day}T${hm}:00Z`) // label only; the time is already station local
  const wd = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(dt)
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(dt)
  return `Highest tide this week at ${stationName}: ${top.v.toFixed(1)} ft on ${wd} at ${time}.`
}

export function tideBlock(stationName: string, preds: TidePrediction[]) {
  const top = highestHigh(preds)
  if (!top) return null
  return {
    title: 'Tides',
    lines: [tideLine(stationName, top)],
    source: 'Tide predictions: NOAA/NOS CO-OPS, in feet above mean lower low water. Wind and storms can push water higher than predicted.',
  }
}
