import { afterEach, describe, expect, it, vi } from 'vitest'
import { searchRadius } from '../../api/discover'
import { expandHealthyHunt, pickHealthyLanes } from './healthySearch'
import { EXPAND_RADII_METERS } from './providerDiscovery'
import { emptyTaste } from './taste'
import type { CitySelection, RankedRestaurant } from './types'

const city: CitySelection = { label: 'Coppell, TX', center: { lat: 32.95, lon: -96.99 }, bounds: { south: 32.9, west: -97.05, north: 33, east: -96.93 }, source: 'search' }
const ranked = (id: string, name: string, cuisines: string[], score: number): RankedRestaurant => ({
  id, name, lat: 32.95, lon: -96.99, cuisines, amenity: 'restaurant', score, reasons: [], distanceKm: 1, lane: 'clean_cooking', signals: [],
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Find more widens the search', () => {
  it('server radius is clamped between 2 km and Yelp\'s 40 km limit, default about 10 miles', () => {
    expect(searchRadius(null)).toBe(16_000)
    expect(searchRadius('24000')).toBe(24_000)
    expect(searchRadius('999999')).toBe(40_000)
    expect(searchRadius('50')).toBe(2_000)
    expect(searchRadius('nonsense')).toBe(16_000)
  })

  it('each round searches wider with fresh phrases and adds only new places, keeping the old ones as they were', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      urls.push(String(input))
      return new Response(JSON.stringify({
        places: [
          { source: 'google', id: 'far-steak', name: 'Prairie Chophouse', lat: 33.1, lon: -96.9, categories: ['steak_house'], rating: 4.7, reviewCount: 800, matchedTerm: 'steakhouse' },
          { source: 'google', id: 'far-sushi', name: 'Kaze Sushi', lat: 33.05, lon: -96.95, categories: ['japanese_restaurant', 'sushi_restaurant'], rating: 4.6, reviewCount: 300, matchedTerm: 'poke bowl' },
        ],
        sources: { google: true, yelp: false },
      }), { status: 200 })
    })
    const original = ranked('google/tfk', 'True Food Kitchen', ['american'], 120)
    const result = await expandHealthyHunt({ city, pool: [original], round: 1, selectedCuisines: ['healthy'], dietary: [], taste: emptyTaste() })
    expect(result.radiusMeters).toBe(EXPAND_RADII_METERS[0])
    expect(urls.some((url) => url.includes('radius=24000'))).toBe(true)
    expect(urls.some((url) => decodeURIComponent(url.replace(/\+/g, ' ')).includes('Flower Child'))).toBe(true)
    expect(result.added).toBe(2)
    expect(result.pool[0]).toBe(original)
    const shown = pickHealthyLanes(result.pool, 10).map((p) => p.name)
    expect(shown).toEqual(expect.arrayContaining(['True Food Kitchen', 'Prairie Chophouse', 'Kaze Sushi']))
  })

  it('later rounds go wider still, up to about 25 miles', () => {
    expect(EXPAND_RADII_METERS).toEqual([24_000, 32_000, 40_000])
  })
})
