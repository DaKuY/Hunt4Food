import { afterEach, describe, expect, it, vi } from 'vitest'
import proxy, { parseGoogleSnippet, parseKeywordSnippets, parseTripAdvisorSnippet, proxyAnswer, SHARED_CACHE } from '../api/proxy'
import { discoverCacheControl } from '../api/discover'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('api/proxy (replaces the Apps Script ratings proxy)', () => {
  it('parses TripAdvisor and Google search snippets like the old script', () => {
    const ta = parseTripAdvisorSnippet('<div>Verde Kitchen, rated 4.5 of 5 on Tripadvisor. See 312 unbiased reviews</div><a href="https://www.tripadvisor.com/Restaurant_Review-g1-d2">x</a>', 'fallback')
    expect(ta).toEqual({ rating: 4.5, reviewCount: 312, url: 'https://www.tripadvisor.com/Restaurant_Review-g1-d2' })
    const g = parseGoogleSnippet('<p>Verde Kitchen 4.6 stars 1,204 reviews</p>', 'fallback', 'Verde Kitchen')
    expect(g).toMatchObject({ rating: 4.6, reviewCount: 1204 })
    expect(parseGoogleSnippet('<p>Some other place 4.6 stars</p>', 'fallback', 'Verde Kitchen')).toBeNull()
  })

  it('pulls OpenTable links and clean-food mentions out of search results', () => {
    const html = '<a class="result__snippet" href="#">Grass-fed ribeye cooked in beef tallow, wild salmon too</a> https://www.opentable.com/r/verde-coppell'
    const snippets = parseKeywordSnippets(html, 'opentable')
    expect(snippets[0]).toMatchObject({ source: 'opentable', text: expect.stringMatching(/beef tallow/) })
    expect(snippets.some((s) => s.url === 'https://www.opentable.com/r/verde-coppell')).toBe(true)
  })

  it('healthy discovery searches Yelp (Japanese/Asian, clean, protein) plus OpenTable and TripAdvisor, and no second Google call', async () => {
    vi.stubEnv('YELP_API_KEY', 'yelp-test')
    vi.stubEnv('GOOGLE_PLACES_API_KEY', 'google-test')
    const urls: string[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      const url = String(input)
      urls.push(url)
      if (url.startsWith('https://api.yelp.com/')) {
        return new Response(JSON.stringify({ businesses: [{ id: 'kaze', name: 'Kaze Sushi', coordinates: { latitude: 33, longitude: -97 }, categories: [{ alias: 'sushi' }], rating: 4.6 }] }))
      }
      return new Response('<a class="result__snippet">Grass-fed burgers and beef tallow fries at Verde in Coppell</a>')
    })
    const out = (await proxyAnswer(new URLSearchParams({ source: 'healthyDiscover', city: 'Coppell, TX', lat: '32.96', lon: '-97.00' }))) as {
      places: Array<{ name: string }>
      snippets: Array<{ source: string }>
    }
    expect(out.places.map((p) => p.name)).toEqual(['Kaze Sushi'])
    expect(urls.filter((u) => u.includes('api.yelp.com')).length).toBe(4)
    // Clean juice bars (Pure Green) are part of the default healthy list (2026-12-14).
    expect(urls.some((u) => u.includes('categories=juicebars'))).toBe(true)
    expect(urls.some((u) => decodeURIComponent(u).includes('sushi sashimi poke'))).toBe(true)
    expect(urls.some((u) => decodeURIComponent(u).includes('site:opentable.com'))).toBe(true)
    expect(urls.some((u) => decodeURIComponent(u).includes('site:tripadvisor.com'))).toBe(true)
    expect(urls.some((u) => u.includes('places.googleapis.com'))).toBe(false)
    expect(out.snippets.length).toBeGreaterThan(0)
  })

  it('shares successful answers through the CDN for a day, never errors', async () => {
    vi.stubGlobal('fetch', async () => new Response('<p>Rated 4.5 of 5 on Tripadvisor</p>'))
    const ok = await proxy.fetch(new Request('https://hunt4food.andrewcamero.com/api/proxy?source=tripadvisor&name=Verde&city=Coppell'))
    expect(ok.headers.get('cache-control')).toBe(SHARED_CACHE)
    expect(SHARED_CACHE).toMatch(/s-maxage=86400/)
    const bad = await proxy.fetch(new Request('https://hunt4food.andrewcamero.com/api/proxy?source=nope'))
    expect(bad.headers.get('cache-control')).toBe('no-store')
    expect((await proxy.fetch(new Request('https://hunt4food.andrewcamero.com/api/proxy', { method: 'POST' }))).status).toBe(405)
  })

  it('discover answers are shared for a day, partial ones only briefly', () => {
    expect(discoverCacheControl({ places: [{} as never], sources: { google: true, yelp: true }, warnings: [] })).toMatch(/s-maxage=86400/)
    expect(discoverCacheControl({ places: [{} as never], sources: { google: true, yelp: true }, warnings: ['Google Places 500'] })).toMatch(/s-maxage=300/)
  })
})
