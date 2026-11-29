import { afterEach, describe, expect, it, vi } from 'vitest'
import { billingMonth, GOOGLE_FREE_MONTHLY, GOOGLE_SAFE_CAP, googleBudgetStatus, takeGoogleBudget } from './googleBudget'

const env = { UPSTASH_REDIS_REST_URL: 'https://counter.example', UPSTASH_REDIS_REST_TOKEN: 't' }

/** A tiny in-memory Upstash: INCRBY / EXPIRE / MGET over /pipeline. */
function fakeUpstash(store = new Map<string, number>()) {
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const commands = JSON.parse(String(init.body)) as Array<Array<string | number>>
    const out = commands.map(([cmd, key, ...rest]) => {
      if (cmd === 'INCRBY') {
        const next = (store.get(String(key)) ?? 0) + Number(rest[0])
        store.set(String(key), next)
        return { result: next }
      }
      if (cmd === 'MGET') return { result: [key, ...rest].map((k) => (store.has(String(k)) ? String(store.get(String(k))) : null)) }
      return { result: 1 }
    })
    return new Response(JSON.stringify(out))
  }) as unknown as typeof fetch
  return { fetchImpl, store }
}

afterEach(() => vi.unstubAllEnvs())

describe('Google free-tier guard', () => {
  it('caps every Google SKU below its free monthly allowance', () => {
    for (const sku of Object.keys(GOOGLE_SAFE_CAP) as Array<keyof typeof GOOGLE_SAFE_CAP>) {
      expect(GOOGLE_SAFE_CAP[sku]).toBeLessThan(GOOGLE_FREE_MONTHLY[sku])
    }
  })

  it('allows calls up to the cap, then refuses for the rest of the month', async () => {
    const { fetchImpl } = fakeUpstash()
    const now = new Date('2026-12-10T18:00:00Z')
    const first = await takeGoogleBudget('textSearchAtmosphere', 3, { env, fetchImpl, now })
    expect(first).toEqual({ allowed: true, used: 3, cap: 900 })
    const bulk = await takeGoogleBudget('textSearchAtmosphere', 897, { env, fetchImpl, now })
    expect(bulk.allowed).toBe(true)
    const over = await takeGoogleBudget('textSearchAtmosphere', 1, { env, fetchImpl, now })
    expect(over).toMatchObject({ allowed: false, reason: 'limit', used: 901 })
    // A new month (Pacific time) starts fresh.
    const next = await takeGoogleBudget('textSearchAtmosphere', 1, { env, fetchImpl, now: new Date('2027-01-01T09:00:00Z') })
    expect(next.allowed).toBe(true)
  })

  it('fails closed: no counter connected, or it does not answer, means no Google call', async () => {
    expect(await takeGoogleBudget('dynamicMaps', 1, { env: {}, fetchImpl: fakeUpstash().fetchImpl })).toMatchObject({ allowed: false, reason: 'setup' })
    const broken = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch
    expect(await takeGoogleBudget('dynamicMaps', 1, { env, fetchImpl: broken })).toMatchObject({ allowed: false, reason: 'unavailable' })
    const throws = (async () => {
      throw new Error('network')
    }) as unknown as typeof fetch
    expect(await takeGoogleBudget('dynamicMaps', 1, { env, fetchImpl: throws })).toMatchObject({ allowed: false, reason: 'unavailable' })
  })

  it('reads Vercel KV style variable names too', async () => {
    const { fetchImpl } = fakeUpstash()
    const kv = { KV_REST_API_URL: 'https://kv.example', KV_REST_API_TOKEN: 't' }
    expect((await takeGoogleBudget('textSearchEnterprise', 1, { env: kv, fetchImpl })).allowed).toBe(true)
  })

  it('uses the Pacific-time calendar month, like Google billing', () => {
    expect(billingMonth(new Date('2026-12-01T05:00:00Z'))).toBe('2026-11')
    expect(billingMonth(new Date('2026-12-01T09:00:00Z'))).toBe('2026-12')
  })

  it('reports this month\'s usage per SKU for Settings', async () => {
    const { fetchImpl } = fakeUpstash()
    const now = new Date('2026-12-10T18:00:00Z')
    await takeGoogleBudget('textSearchEnterprise', 7, { env, fetchImpl, now })
    const status = await googleBudgetStatus({ env, fetchImpl, now })
    expect(status.connected).toBe(true)
    expect(status.usage.textSearchEnterprise).toEqual({ used: 7, cap: 900, free: 1000 })
    expect(status.usage.dynamicMaps.used).toBe(0)
    expect((await googleBudgetStatus({ env: {}, fetchImpl, now })).connected).toBe(false)
  })
})

describe('Google is skipped when the guard says no', () => {
  it('discover does not call Google without a counter, reports why, and is only cached briefly', async () => {
    vi.stubEnv('GOOGLE_PLACES_API_KEY', 'g')
    vi.stubEnv('YELP_API_KEY', '')
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
    vi.stubEnv('KV_REST_API_URL', '')
    const calls: string[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      calls.push(String(input))
      return new Response('{}')
    })
    const { default: discover } = await import('../api/discover')
    const res = await discover.fetch(new Request('https://hunt4food.andrewcamero.com/api/discover?lat=32.96&lon=-97.00&city=Coppell&terms=sushi|wild%20salmon'))
    const body = (await res.json()) as { sources: { google: boolean; googlePaused?: string } }
    expect(calls.some((u) => u.includes('places.googleapis.com'))).toBe(false)
    expect(body.sources.google).toBe(false)
    expect(body.sources.googlePaused).toMatch(/Google paused/)
    expect(res.headers.get('cache-control')).toMatch(/s-maxage=300/)
    vi.unstubAllGlobals()
  })

  it('map-load and status answers are never shared from the CDN', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '')
    vi.stubEnv('KV_REST_API_URL', '')
    const { default: proxy } = await import('../api/proxy')
    const res = await proxy.fetch(new Request('https://hunt4food.andrewcamero.com/api/proxy?source=mapsBudget'))
    expect(await res.json()).toEqual({ allowed: false, reason: 'setup' })
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})
