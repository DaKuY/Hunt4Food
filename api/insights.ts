import { lodgeEnvFrom } from '../server/env.js'
import { authorizeRequest } from '../server/session.js'
import { redisPipeline } from '../server/store.js'

/**
 * Searches that found nothing (2026-11-30), so the dish dictionary and spelling fixes can keep
 * growing. POST: any signed-in member's app reports the words of a search that came back empty.
 * GET: admins see this month's and last month's list in Settings.
 *
 * Privacy: only the search words are kept (lowercased, digits, emails and links removed, at most
 * 60 characters). No member id, no location, no time of day. Kept for about 13 months.
 */

const KEEP_SECONDS = 400 * 24 * 60 * 60

export function cleanSearchWords(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw
    .toLowerCase()
    .replace(/\S+@\S+/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[0-9]+/g, ' ')
    .replace(/[^a-z\s'&-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
    .trim()
  return text.length >= 2 ? text : null
}

export function monthKey(date = new Date()): string {
  return `hunt4food:noresults:${date.toISOString().slice(0, 7)}`
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' } })

export default {
  async fetch(request: Request): Promise<Response> {
    const env = lodgeEnvFrom((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {})
    const decision = await authorizeRequest(request.headers.get('cookie'), env.LODGE_ORIGIN)
    if (decision.type !== 'allow') return json({ error: 'Sign in' }, decision.type === 'unavailable' ? 503 : 401)
    try {
      if (request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as { query?: unknown } | null
        const words = cleanSearchWords(body?.query)
        if (!words) return json({ logged: false })
        const key = monthKey()
        await redisPipeline([['ZINCRBY', key, 1, words], ['EXPIRE', key, KEEP_SECONDS]])
        return json({ logged: true })
      }
      if (request.method === 'GET') {
        if (!decision.session.admin && decision.session.role !== 'admin') return json({ error: 'Admins only' }, 403)
        const now = new Date()
        const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
        const [thisMonth, lastMonth] = await redisPipeline([
          ['ZREVRANGE', monthKey(now), 0, 49, 'WITHSCORES'],
          ['ZREVRANGE', monthKey(last), 0, 49, 'WITHSCORES'],
        ])
        const pairs = (result: unknown) => {
          const flat = Array.isArray(result) ? (result as string[]) : []
          const out: Array<{ words: string; count: number }> = []
          for (let i = 0; i + 1 < flat.length; i += 2) out.push({ words: flat[i]!, count: Number(flat[i + 1]) || 0 })
          return out
        }
        return json({ connected: true, thisMonth: pairs(thisMonth?.result), lastMonth: pairs(lastMonth?.result) })
      }
      return json({ error: 'Method not allowed' }, 405)
    } catch (error) {
      if ((error as Error).message === 'setup') return json({ connected: false })
      return json({ connected: false, error: 'unavailable' }, 503)
    }
  },
}
