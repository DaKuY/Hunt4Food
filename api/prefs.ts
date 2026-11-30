import { lodgeEnvFrom } from '../server/env.js'
import { authorizeRequest } from '../server/session.js'
import { memberKey, redisPipeline } from '../server/store.js'

/**
 * GET / PUT /api/prefs: a member's "Loved it", "Not for me" and Shortlist, so they follow the
 * Base Camp account to any phone or computer (2026-11-30). Kept per member under a hashed key in
 * the free Upstash store; only that member's own signed-in requests can read or write it.
 * Without the store connected, answers { connected: false } and the app stays on-device.
 */

const MAX_BYTES = 64_000
const KEEP_SECONDS = 400 * 24 * 60 * 60

type Place = Record<string, unknown>
export type SyncedPrefs = {
  updatedAt: number
  taste: { loved: Place[]; skipped: Place[]; dietaryPrefs: string[] }
  shortlist: Place[]
}

const str = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined)
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)

/** Keep only the fields the app uses, with bounded sizes: never store arbitrary client JSON. */
function cleanPlace(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null
  const p = raw as Record<string, unknown>
  const id = str(p.id, 120)
  const name = str(p.name, 120)
  if (!id || !name) return null
  return {
    id,
    name,
    city: str(p.city, 80),
    cuisines: Array.isArray(p.cuisines) ? p.cuisines.flatMap((c) => (typeof c === 'string' ? [c.slice(0, 40)] : [])).slice(0, 8) : [],
    rating: num(p.rating),
    vibeTags: Array.isArray(p.vibeTags) ? p.vibeTags.flatMap((c) => (typeof c === 'string' ? [c.slice(0, 30)] : [])).slice(0, 6) : [],
    note: str(p.note, 200),
    savedAt: str(p.savedAt, 40),
    lat: num(p.lat),
    lon: num(p.lon),
  }
}

export function cleanPrefs(raw: unknown): SyncedPrefs | null {
  if (!raw || typeof raw !== 'object') return null
  const body = raw as Record<string, unknown>
  const taste = (body.taste ?? {}) as Record<string, unknown>
  const list = (value: unknown, max: number) =>
    Array.isArray(value) ? value.map(cleanPlace).filter((p): p is Place => Boolean(p)).slice(0, max) : []
  return {
    updatedAt: num(body.updatedAt) ?? Date.now(),
    taste: {
      loved: list(taste.loved, 80),
      skipped: list(taste.skipped, 80),
      dietaryPrefs: Array.isArray(taste.dietaryPrefs) ? taste.dietaryPrefs.flatMap((d) => (typeof d === 'string' ? [d.slice(0, 30)] : [])).slice(0, 10) : [],
    },
    shortlist: list(body.shortlist, 40),
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' } })

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'PUT') return json({ error: 'Method not allowed' }, 405)
    const env = lodgeEnvFrom((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {})
    const decision = await authorizeRequest(request.headers.get('cookie'), env.LODGE_ORIGIN)
    if (decision.type !== 'allow') return json({ error: 'Sign in' }, decision.type === 'unavailable' ? 503 : 401)
    const key = `hunt4food:prefs:${await memberKey(decision.session.id)}`

    try {
      if (request.method === 'GET') {
        const [got] = await redisPipeline([['GET', key]])
        const saved = typeof got?.result === 'string' ? cleanPrefs(JSON.parse(got.result)) : null
        return json({ connected: true, prefs: saved })
      }
      const text = await request.text()
      if (text.length > MAX_BYTES) return json({ error: 'Too large' }, 413)
      const prefs = cleanPrefs(JSON.parse(text))
      if (!prefs) return json({ error: 'Invalid body' }, 400)
      await redisPipeline([['SET', key, JSON.stringify(prefs), 'EX', KEEP_SECONDS]])
      return json({ connected: true, saved: true })
    } catch (error) {
      const reason = (error as Error).message
      if (reason === 'setup') return json({ connected: false })
      if (error instanceof SyntaxError) return json({ error: 'Invalid body' }, 400)
      return json({ connected: false, error: 'unavailable' }, 503)
    }
  },
}
