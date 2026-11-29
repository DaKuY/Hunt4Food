/**
 * Ratings and review lookups go to Hunt4Food's own server function (api/proxy.ts), so they
 * deploy with the app. (They used to go to a Google Apps Script that had to be redeployed by
 * hand after every change; that script is retired.)
 */
export const SERVER_PROXY_URL = '/api/proxy'

/** Only the app's own endpoint is ever called. */
export function isAllowedProxyUrl(value: string): boolean {
  return value.trim() === SERVER_PROXY_URL
}

/**
 * When the helper keeps failing, stop calling it for a while instead of failing once per
 * place in every list.
 */
const PROXY_COOLDOWN_MS = 10 * 60 * 1000
let proxyDownUntil = 0

export function proxyUnavailable(): boolean {
  return proxyDownUntil > Date.now()
}

/**
 * GET the server helper with the given parameters. Answers are shared through Vercel's CDN
 * for a day, so repeats from any phone are free and fast.
 */
export async function proxyGet<T>(params: Record<string, string>, timeoutMs = 10000): Promise<T> {
  if (proxyUnavailable()) throw new Error('Proxy unavailable')
  const query = new URLSearchParams(params)
  let response: Response
  try {
    response = await fetch(`${SERVER_PROXY_URL}?${query}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    if ((error as Error).name === 'TimeoutError') throw new Error('Proxy timeout')
    proxyDownUntil = Date.now() + PROXY_COOLDOWN_MS
    throw new Error('Proxy request failed')
  }
  if (response.status >= 500) proxyDownUntil = Date.now() + PROXY_COOLDOWN_MS
  if (!response.ok) throw new Error(`Proxy HTTP ${response.status}`)
  return (await response.json()) as T
}

export function ratingsProxyUrl(): string {
  return SERVER_PROXY_URL
}

export function ratingsProxyConfigured(): boolean {
  return true
}

/** Area coordinates rounded to ~2 km so nearby phones share one cached answer. */
export function shareableCoordinate(value: number): string {
  return (Math.round(value * 50) / 50).toFixed(2)
}
