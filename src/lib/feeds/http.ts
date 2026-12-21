/**
 * v7.5.2 — one small fetch helper for the public data feeds (CPSC, EIA,
 * USGS, FEMA). Timeout, one retry, a User-Agent naming the site, JSON only.
 * Keys come from env and are never logged.
 */
const TIMEOUT_MS = 10_000

export function feedUserAgent(): string {
  return process.env.FEED_USER_AGENT || process.env.NWS_USER_AGENT || 'AlderProjects second-home calendar (alderprojects.com)'
}

/** Strip api_key from a URL before it reaches a log or an error message. */
export function redact(url: string): string {
  return url.replace(/([?&]api_key=)[^&]+/gi, '$1***')
}

export async function getJson<T>(url: string, accept = 'application/json'): Promise<T> {
  let lastErr: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': feedUserAgent(), Accept: accept },
        signal: ctrl.signal,
        cache: 'no-store',
      })
      if (res.status >= 400 && res.status < 500) throw new Error(`HTTP ${res.status} ${redact(url)}`)
      if (!res.ok) throw new Error(`HTTP ${res.status} ${redact(url)}`)
      return (await res.json()) as T
    } catch (e) {
      lastErr = e
      if (/HTTP 4\d\d/.test((e as Error).message)) break // client errors do not retry
    } finally {
      clearTimeout(timer)
    }
  }
  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr)
  throw new Error(redact(msg))
}

export const isoDay = (d: Date) => d.toISOString().slice(0, 10)
