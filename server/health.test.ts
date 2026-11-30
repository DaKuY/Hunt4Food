import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import healthApi, { runChecks } from '../api/health.js'
import insightsApi, { cleanSearchWords, monthKey } from '../api/insights.js'
import { isUngatedPath } from './gate.js'

const UPSTASH = 'https://store.example.upstash.io'

describe('daily self-check (2026-11-30)', () => {
  it('reports Google, the usage counter and Yelp; only the first two can fail the check', async () => {
    const fetchImpl = (async (url: string) => {
      if (url.includes('places.googleapis.com')) return new Response('{}', { status: 200 })
      if (url.startsWith(UPSTASH)) return Response.json([{ result: ['10', '0', '20'] }])
      if (url.includes('api.yelp.com')) return new Response('{}', { status: 401 })
      throw new Error(url)
    }) as typeof fetch
    const checks = await runChecks({ env: { GOOGLE_PLACES_API_KEY: 'k', UPSTASH_REDIS_REST_URL: UPSTASH, UPSTASH_REDIS_REST_TOKEN: 't', YELP_API_KEY: 'y' }, fetchImpl })
    expect(checks.map((c) => [c.name, c.ok, c.required])).toEqual([
      ['Google search', true, true],
      ['Usage counter', true, true],
      ['Yelp', false, false],
    ])
  })

  it('flags the "Google paused" problem: no usage counter connected', async () => {
    const checks = await runChecks({ env: { GOOGLE_PLACES_API_KEY: 'k' }, fetchImpl: (async () => new Response('{}')) as typeof fetch })
    const counter = checks.find((c) => c.name === 'Usage counter')!
    expect(counter.ok).toBe(false)
    expect(counter.detail).toMatch(/Upstash is not connected/)
  })

  it('needs its own secret, and skips the Base Camp sign-in', async () => {
    expect(isUngatedPath('/api/health')).toBe(true)
    expect(isUngatedPath('/api/healthz')).toBe(false)
    delete process.env.HEALTHCHECK_SECRET
    expect((await healthApi.fetch(new Request('https://x/api/health'))).status).toBe(503)
    process.env.HEALTHCHECK_SECRET = 's3cret'
    expect((await healthApi.fetch(new Request('https://x/api/health', { headers: { authorization: 'Bearer wrong' } }))).status).toBe(401)
    delete process.env.HEALTHCHECK_SECRET
  })
})

describe('searches that found nothing (2026-11-30)', () => {
  const zsets = new Map<string, Map<string, number>>()
  const session = (cookie: string) =>
    cookie.includes('ac_session=admin')
      ? { id: 'admin-id', email: 'a@x.com', name: 'A', admin: true, apps: [], tokenVersion: 1 }
      : cookie.includes('ac_session=member')
        ? { id: 'm-id', email: 'm@x.com', name: 'M', admin: false, apps: [], tokenVersion: 1 }
        : null
  beforeEach(() => {
    zsets.clear()
    process.env.UPSTASH_REDIS_REST_URL = UPSTASH
    process.env.UPSTASH_REDIS_REST_TOKEN = 't'
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/session')) {
        const user = session(String((init?.headers as Record<string, string>)?.cookie ?? ''))
        return new Response(JSON.stringify({ user }), { status: user ? 200 : 401 })
      }
      const commands = JSON.parse(String(init?.body)) as Array<Array<string | number>>
      return Response.json(
        commands.map(([cmd, key, a, b]) => {
          const set = zsets.get(String(key)) ?? new Map<string, number>()
          zsets.set(String(key), set)
          if (cmd === 'ZINCRBY') set.set(String(b), (set.get(String(b)) ?? 0) + Number(a))
          if (cmd === 'ZREVRANGE') return { result: [...set.entries()].sort((x, y) => y[1] - x[1]).flatMap(([w, c]) => [w, String(c)]) }
          return { result: 'OK' }
        }),
      )
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.UPSTASH_REDIS_REST_URL
    delete process.env.UPSTASH_REDIS_REST_TOKEN
  })
  const req = (method: string, cookie: string, body?: unknown) =>
    new Request('https://hunt4food.andrewcamero.com/api/insights', { method, headers: { cookie }, body: body ? JSON.stringify(body) : undefined })

  it('keeps only the words: no emails, links or numbers', () => {
    expect(cleanSearchWords('Zarzuela near 123 Main St me@x.com https://evil.example')).toBe('zarzuela near main st')
    expect(cleanSearchWords('1')).toBeNull()
  })

  it('members report empty searches; only admins can read the list', async () => {
    await insightsApi.fetch(req('POST', 'ac_session=member', { query: 'Zarzuela' }))
    await insightsApi.fetch(req('POST', 'ac_session=member', { query: 'zarzuela' }))
    expect([...zsets.get(monthKey())!.entries()]).toEqual([['zarzuela', 2]])
    expect((await insightsApi.fetch(req('GET', 'ac_session=member'))).status).toBe(403)
    const report = (await (await insightsApi.fetch(req('GET', 'ac_session=admin'))).json()) as { thisMonth: unknown }
    expect(report.thisMonth).toEqual([{ words: 'zarzuela', count: 2 }])
    expect((await insightsApi.fetch(req('POST', '', { query: 'x y' }))).status).toBe(401)
  })
})
