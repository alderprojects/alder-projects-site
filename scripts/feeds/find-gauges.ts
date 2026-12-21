/**
 * v7.5.3 — list candidate USGS lake and stream gauges for a county, so a
 * person can pick the ones that really describe the owner's water and add
 * them to WaterGauge (with checkedBy and checkedAt). Read-only: writes
 * nothing, prints a table.
 *
 *   npx tsx scripts/feeds/find-gauges.ts 50 001        # Addison County, VT
 *   npx tsx scripts/feeds/find-gauges.ts 12 071 LK     # Lee County, FL, lakes only
 *
 * Query parameter names (state_code, county_code, site_type_code) are the
 * ones listed for the USGS OGC "daily" and "continuous" collections; confirm
 * them on monitoring-locations at the first run. If USGS returns an error,
 * the script prints it rather than guessing.
 */
import { getJson } from '@/lib/feeds/http'

async function main() {
  const [state, county, siteType] = process.argv.slice(2)
  if (!state || !county) {
    console.log('usage: find-gauges.ts <state FIPS> <county FIPS> [site type, e.g. LK or ST]')
    process.exit(2)
  }
  const q = new URLSearchParams({ f: 'json', state_code: state, county_code: county, limit: '200' })
  if (siteType) q.set('site_type_code', siteType)
  if (process.env.USGS_API_KEY) q.set('api_key', process.env.USGS_API_KEY)
  const url = `https://api.waterdata.usgs.gov/ogcapi/v0/collections/monitoring-locations/items?${q.toString()}`
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await getJson<{ features?: { id?: string; properties?: Record<string, any> }[] }>(url, 'application/geo+json, application/json')
    const rows = (r.features || []).map((f) => ({
      id: f.id || f.properties?.id,
      name: f.properties?.monitoring_location_name,
      type: f.properties?.site_type_code ?? f.properties?.site_type,
    }))
    console.table(rows)
    console.log(`${rows.length} locations. Next: check each on waterdata.usgs.gov, then add the right ones to WaterGauge.`)
  } catch (e) {
    console.log('USGS error:', (e as Error).message)
    process.exit(1)
  }
}
main()
