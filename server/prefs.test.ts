import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import prefsApi, { cleanPrefs } from '../api/prefs.js'
import { isUngatedPath } from './gate.js'
import { mergeSnapshots, type Snapshot } from '../src/lib/accountSync'

const UPSTASH = 'https://store.example.upstash.io'
const stored = new Map<string, string>()
const sessionFor = (cookie: string) =>
  cookie.includes('ac_session=alice')
    ? { user: { id: 'alice-id', email: 'a@example.com', name: 'A', admin: false, apps: [], tokenVersion: 1 } }
    : null

beforeEach(() => {
  stored.clear()
  process.env.UPSTASH_REDIS_REST_URL = UPSTASH
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/session')) {
      const body = sessionFor(String((init?.headers as Record<string, string>)?.cookie ?? ''))
      return new Response(JSON.stringify(body ?? { user: null }), { status: body ? 200 : 401 })
    }
    if (url === `${UPSTASH}/pipeline`) {
      const commands = JSON.parse(String(init?.body)) as string[][]
      return Response.json(
        commands.map(([cmd, key, value]) => {
          if (cmd === 'GET') return { result: stored.get(key!) ?? null }
          if (cmd === 'SET') stored.set(key!, value!)
          return { result: 'OK' }
        }),
      )
    }
    throw new Error(`unexpected fetch ${url}`)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.UPSTASH_REDIS_REST_URL
  delete process.env.UPSTASH_REDIS_REST_TOKEN
})

const req = (method: string, cookie: string, body?: unknown) =>
  new Request('https://hunt4food.andrewcamero.com/api/prefs', {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

describe('account sync: /api/prefs (2026-11-30)', () => {
  it('needs a Base Camp sign-in', async () => {
    expect((await prefsApi.fetch(req('GET', ''))).status).toBe(401)
  })

  it("saves and returns a member's own lists, under a hashed key", async () => {
    const prefs = { updatedAt: 5, taste: { loved: [{ id: 'g/1', name: 'True Food Kitchen', cuisines: ['american'], savedAt: '2026-11-30' }], skipped: [], dietaryPrefs: [] }, shortlist: [] }
    expect(await (await prefsApi.fetch(req('PUT', 'ac_session=alice', prefs))).json()).toEqual({ connected: true, saved: true })
    expect([...stored.keys()][0]).toMatch(/^hunt4food:prefs:[0-9a-f]{40}$/)
    expect([...stored.keys()][0]).not.toContain('alice')
    const got = (await (await prefsApi.fetch(req('GET', 'ac_session=alice'))).json()) as { prefs: { taste: { loved: Array<{ name: string }> } } }
    expect(got.prefs.taste.loved[0]!.name).toBe('True Food Kitchen')
  })

  it('keeps only known fields with bounded sizes, and rejects junk', async () => {
    const cleaned = cleanPrefs({ taste: { loved: [{ id: 'x', name: 'N', evil: '<script>', cuisines: Array(50).fill('a') }] }, shortlist: Array(90).fill({ id: 's', name: 'S' }) })!
    expect(cleaned.taste.loved[0]).not.toHaveProperty('evil')
    expect((cleaned.taste.loved[0]!.cuisines as string[]).length).toBe(8)
    expect(cleaned.shortlist).toHaveLength(40)
    expect((await prefsApi.fetch(req('PUT', 'ac_session=alice', 'not json'.repeat(10)))).status).toBe(400)
  })

  it('says "not connected" (and the app stays on-device) without the Upstash store', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL
    expect(await (await prefsApi.fetch(req('GET', 'ac_session=alice'))).json()).toEqual({ connected: false })
  })
})

describe('account sync: merging two devices', () => {
  it('first sync keeps everything from both, newest first, no duplicates', () => {
    const local: Snapshot = { updatedAt: 1, taste: { loved: [{ id: 'a', name: 'A', cuisines: [], rating: 5, vibeTags: [], savedAt: '2026-11-01' }], skipped: [], dietaryPrefs: ['gluten_free'] }, shortlist: [{ id: 's1', name: 'S1', lat: 0, lon: 0 }] }
    const remote: Snapshot = { updatedAt: 2, taste: { loved: [{ id: 'b', name: 'B', cuisines: [], rating: 5, vibeTags: [], savedAt: '2026-11-20' }, { id: 'a', name: 'A2', cuisines: [], rating: 5, vibeTags: [], savedAt: '2026-11-25' }], skipped: [], dietaryPrefs: ['vegan'] }, shortlist: [{ id: 's1', name: 'S1', lat: 0, lon: 0 }, { id: 's2', name: 'S2', lat: 0, lon: 0 }] }
    const merged = mergeSnapshots(local, remote)
    expect(merged.taste.loved.map((p) => p.name)).toEqual(['A2', 'B'])
    expect(merged.shortlist.map((p) => p.id).sort()).toEqual(['s1', 's2'])
    expect(merged.taste.dietaryPrefs.sort()).toEqual(['gluten_free', 'vegan'])
  })
})

describe('Add to Home Screen', () => {
  it('the manifest and icons load without a sign-in (no user data in them)', () => {
    expect(isUngatedPath('/manifest.webmanifest')).toBe(true)
    expect(isUngatedPath('/apple-touch-icon.png')).toBe(true)
    expect(isUngatedPath('/icon-512.png')).toBe(true)
    expect(isUngatedPath('/api/prefs')).toBe(false)
  })
})
