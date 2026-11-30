import { googleBudgetStatus } from '../server/googleBudget.js'

/**
 * GET /api/health: the daily self-check (2026-11-30). Answers whether Google search, the free
 * usage counter and Yelp are working, so a GitHub Action can email the owner when one breaks.
 *
 * No Base Camp session: protected by its own secret (HEALTHCHECK_SECRET, sent as a Bearer token)
 * and it returns no member data, only service status.
 */

export type Check = { name: string; ok: boolean; detail: string; required: boolean }

type Env = Record<string, string | undefined>
type Deps = { env?: Env; fetchImpl?: typeof fetch }

export async function runChecks(deps: Deps = {}): Promise<Check[]> {
  const env = deps.env ?? process.env
  const fetchImpl = deps.fetchImpl ?? fetch
  const checks: Check[] = []

  const googleKey = env.GOOGLE_PLACES_API_KEY || env.VITE_GOOGLE_PLACES_API_KEY || ''
  if (!googleKey) {
    checks.push({ name: 'Google key', ok: false, detail: 'GOOGLE_PLACES_API_KEY is not set in Vercel', required: true })
  } else {
    // "IDs only" Text Search (places.id) is free and unlimited: proves the key works at no cost.
    const ok = await fetchImpl('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': googleKey, 'X-Goog-FieldMask': 'places.id', referer: 'https://hunt4food.andrewcamero.com/' },
      body: JSON.stringify({ textQuery: 'restaurant in Dallas, TX', maxResultCount: 1 }),
      signal: AbortSignal.timeout(6000),
    })
      .then((r) => r.ok)
      .catch(() => false)
    checks.push({ name: 'Google search', ok, detail: ok ? 'answering' : 'the key was refused or Google did not answer', required: true })
  }

  const budget = await googleBudgetStatus({ env, fetchImpl })
  if (!budget.connected) {
    checks.push({ name: 'Usage counter', ok: false, detail: 'Upstash is not connected, so Google stays paused (Vercel → Storage → Upstash for Redis)', required: true })
  } else {
    const near = Object.entries(budget.usage).filter(([, u]) => u.used >= u.cap * 0.9)
    checks.push({
      name: 'Usage counter',
      ok: true,
      detail: near.length ? `connected; near the free cap: ${near.map(([sku]) => sku).join(', ')}` : 'connected',
      required: true,
    })
  }

  const yelpKey = env.YELP_API_KEY || ''
  if (!yelpKey) {
    checks.push({ name: 'Yelp', ok: false, detail: 'YELP_API_KEY is not set (optional, a second source)', required: false })
  } else {
    const ok = await fetchImpl('https://api.yelp.com/v3/businesses/search?term=restaurant&location=Dallas%2C%20TX&limit=1', {
      headers: { authorization: `Bearer ${yelpKey}` },
      signal: AbortSignal.timeout(6000),
    })
      .then((r) => r.ok)
      .catch(() => false)
    checks.push({ name: 'Yelp', ok, detail: ok ? 'answering' : 'the key was refused or Yelp did not answer', required: false })
  }
  return checks
}

export default {
  async fetch(request: Request): Promise<Response> {
    const secret = process.env.HEALTHCHECK_SECRET || ''
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' }
    if (!secret) return new Response(JSON.stringify({ error: 'HEALTHCHECK_SECRET is not set' }), { status: 503, headers })
    if (request.headers.get('authorization') !== `Bearer ${secret}`) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers })
    }
    const checks = await runChecks()
    const ok = checks.every((check) => check.ok || !check.required)
    return new Response(JSON.stringify({ ok, checks, at: new Date().toISOString() }), { status: ok ? 200 : 503, headers })
  },
}
