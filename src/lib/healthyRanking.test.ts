import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractHealthySignals, healthyInstantBoost, healthyQualityTier, isCleanJuiceBar, isFastServe, matchKnownChain } from './healthySignals'
import { pickHealthyLanes } from './healthySearch'
import { buildAreaQuery } from './overpass'
import { discoverHealthyCandidates, HEALTHY_DISCOVERY_TERM_GROUPS } from './providerDiscovery'
import { isFastFood } from './rank'
import type { CitySelection, RankedRestaurant, Restaurant } from './types'

const place = (overrides: Partial<Restaurant>): Restaurant => ({
  id: overrides.name ?? 'x',
  name: 'x',
  lat: 30.27,
  lon: -97.74,
  cuisines: [],
  ...overrides,
})

function ranked(overrides: Partial<Restaurant>, score = 50): RankedRestaurant {
  const base = place(overrides)
  const boost = healthyInstantBoost(base)
  return { ...base, score, reasons: [], distanceKm: 1, lane: boost.lane, signals: boost.signals }
}

describe('healthy brands are not treated as fast food', () => {
  it('keeps Tropical Smoothie Cafe and Pure Green even when tagged fast food', () => {
    expect(isFastFood(place({ name: 'Tropical Smoothie Cafe', amenity: 'fast_food' }))).toBe(false)
    expect(isFastFood(place({ name: 'Tropical Smoothie Cafe', cuisines: ['fast_food_restaurant'] }))).toBe(false)
    expect(isFastFood(place({ name: 'Pure Green', amenity: 'fast_food' }))).toBe(false)
  })

  it('keeps local juice bars tagged fast food but still excludes real fast food', () => {
    expect(isFastFood(place({ name: 'Juice Land', amenity: 'fast_food', cuisines: ['juice'] }))).toBe(false)
    expect(isFastFood(place({ name: 'Burger Barn', amenity: 'fast_food' }))).toBe(true)
    expect(isFastFood(place({ name: 'Taco Bell', cuisines: ['juice'] }))).toBe(true)
  })
})

describe('healthy ranking', () => {
  it('puts clean kitchens in the top tier and every smoothie / juice shop in the last tier', () => {
    for (const name of ['True Food Kitchen', 'Flower Child', 'Sweetgreen']) {
      expect(healthyQualityTier(place({ name }), [])).toBe(0)
    }
    // A drink, not a meal (2026-11-29): clean juice bars rank with the sugary chains.
    for (const name of ['Pure Green', 'Clean Juice', 'Nekter Juice Bar', 'Tropical Smoothie Cafe', 'Smoothie King', 'Jamba']) {
      expect(healthyQualityTier(place({ name }), [])).toBe(2)
    }
    expect(healthyQualityTier(place({ name: 'Organic Juice Co', cuisines: ['juice'] }), [{ id: 'organic', label: 'Organic', source: 'listing' }])).toBe(2)
  })

  it('counts Japanese and Asian kitchens and beef tallow as whole food', () => {
    for (const cuisines of [['japanese'], ['sushi'], ['vietnamese'], ['thai'], ['asian']]) {
      expect(healthyQualityTier(place({ name: 'Kitchen', cuisines }), [])).toBe(1)
    }
    expect(healthyQualityTier(place({ name: 'Tallow & Co' }), [{ id: 'tallow', label: 'Tallow or lard', source: 'listing' }])).toBe(0)
  })

  it('treats steak as a whole-food protein, but not cheesesteak', () => {
    expect(extractHealthySignals('Grass-fed ribeye').map((s) => s.id)).toContain('steak')
    expect(extractHealthySignals('', 'listing')).toEqual([])
    expect(extractHealthySignals('Philly cheesesteak').map((s) => s.id)).not.toContain('steak')
    const steakhouse = place({ name: 'Local Chophouse', cuisines: ['steak_house'] })
    expect(healthyQualityTier(steakhouse, extractHealthySignals('steak_house'))).toBe(1)
    expect(healthyInstantBoost(steakhouse).lane).toBe('protein')
  })

  it('does not rank a bar & grill as a whole-food restaurant', () => {
    expect(healthyQualityTier(place({ name: "Buffalo Joe's Bar & Grill", cuisines: ['burger'] }), [])).toBe(3)
  })

  it('matches chain names on whole words only', () => {
    expect(matchKnownChain(place({ name: 'Cavatappi Italian' }))).toBeNull()
    expect(matchKnownChain(place({ name: 'Green' }))).toBeNull()
    expect(matchKnownChain(place({ name: 'Tropical Smoothie Cafe - Lamar' }))?.name).toBe('Tropical Smoothie Cafe')
  })

  it('shows one location per chain and a mix of lanes', () => {
    const pool = [
      ranked({ id: 'ts1', name: 'Tropical Smoothie Cafe' }, 90),
      ranked({ id: 'ts2', name: 'Tropical Smoothie Cafe' }, 89),
      ranked({ id: 'ts3', name: 'Tropical Smoothie Cafe' }, 88),
      ranked({ id: 'sk', name: 'Smoothie King' }, 87),
      ranked({ id: 'pg', name: 'Pure Green' }, 86),
      ranked({ id: 'nk', name: 'Nekter Juice Bar' }, 85),
      ranked({ id: 'tf', name: 'True Food Kitchen' }, 70),
      ranked({ id: 'st', name: 'Local Chophouse', cuisines: ['steak_house'] }, 60),
      ranked({ id: 'sal', name: 'Salmon Shack', cuisines: ['seafood'] }, 55),
      ranked({ id: 'bar', name: 'Sports Bar & Grill', cuisines: ['burger'] }, 99),
    ]
    const top = pickHealthyLanes(pool, 6).map((p) => p.id)
    expect(top.filter((id) => id.startsWith('ts')).length).toBeLessThanOrEqual(1)
    // Real meals lead even when smoothie shops score higher on ratings.
    expect(top.slice(0, 3)).toEqual(expect.arrayContaining(['tf', 'st', 'sal']))
    expect(top).not.toContain('bar')
    // At most one smoothie shop before the list runs out of food.
    const smoothieIds = ['ts1', 'ts2', 'ts3', 'sk', 'pg', 'nk']
    expect(top.slice(0, 4).filter((id) => smoothieIds.includes(id)).length).toBeLessThanOrEqual(1)
  })

  it('never shows two branches of one restaurant, even for the full list (2026-11-29 recording)', () => {
    const near = (place: ReturnType<typeof ranked>, km: number) => ({ ...place, distanceKm: km })
    const pool = [
      near(ranked({ id: 'tfk-far', name: 'True Food Kitchen', cuisines: ['american'] }, 95), 6.4),
      near(ranked({ id: 'olive-near', name: 'Olive Grill', cuisines: ['mediterranean'] }, 90), 2.1),
      near(ranked({ id: 'tfk-near', name: 'True Food Kitchen - Legacy West', cuisines: ['american'] }, 80), 2.1),
      near(ranked({ id: 'olive-far', name: 'Olive Grill (Plano)', cuisines: ['mediterranean'] }, 70), 7.4),
    ]
    const ids = pickHealthyLanes(pool, pool.length).map((p) => p.id)
    expect(ids).toEqual(expect.arrayContaining(['tfk-near', 'olive-near']))
    for (const id of ['tfk-far', 'olive-far']) expect(ids).not.toContain(id)
  })

  it('leaves out CAVA-style counters, fast food and smoothie shops; sit-down kitchens stay (2026-11-29)', () => {
    for (const name of ['CAVA', 'Sweetgreen', 'Salata - Coppell', 'Chipotle Mexican Grill', 'Panera Bread', "Jason's Deli", 'Smoothie King', 'Pure Green']) {
      expect(isFastServe(place({ name })), name).toBe(true)
    }
    expect(isFastServe(place({ name: 'Local Juice Co', cuisines: ['juice'] }))).toBe(true)
    expect(isFastServe(place({ name: 'Mama Fu', amenity: 'fast_food' }))).toBe(true)
    expect(isFastServe(place({ name: 'Poke Paradise', cuisines: ['poke', 'hawaiian'] }))).toBe(true)
    for (const name of ['True Food Kitchen', 'Flower Child', 'Seasons 52', 'Local Chophouse']) {
      expect(isFastServe(place({ name, amenity: 'restaurant' })), name).toBe(false)
    }
    // A sushi restaurant that also serves poke is a sit-down place.
    expect(isFastServe(place({ name: 'Ohana Sushi & Poke', cuisines: ['sushi', 'poke'] }))).toBe(false)
    const pool = [
      ranked({ id: 'cava', name: 'CAVA', cuisines: ['mediterranean'] }, 99),
      ranked({ id: 'sk', name: 'Smoothie King' }, 98),
      ranked({ id: 'tfk', name: 'True Food Kitchen' }, 70),
      ranked({ id: 'sea', name: 'Salt Water Seafood', cuisines: ['seafood'] }, 60),
    ]
    expect(pickHealthyLanes(pool, 10).map((p) => p.id)).toEqual(['tfk', 'sea'])
    // "Fast" / "quick" brings counter service back; Smoothies brings smoothie shops back.
    expect(pickHealthyLanes(pool, 10, undefined, [], { quick: true }).map((p) => p.id)).toContain('cava')
    expect(pickHealthyLanes(pool, 10, undefined, ['smoothie']).map((p) => p.id)).toContain('sk')
  })

  it('keeps clean juice bars like Pure Green in the default healthy & clean list (2026-12-14, Coppell)', () => {
    for (const name of ['Pure Green', 'Clean Juice', 'Nekter Juice Bar', 'Juice Press']) {
      expect(isCleanJuiceBar(place({ name })), name).toBe(true)
    }
    expect(isCleanJuiceBar(place({ name: 'Local Juicery', cuisines: ['juice_bar'] }))).toBe(true)
    for (const name of ['Smoothie King', 'Tropical Smoothie Cafe', 'True Food Kitchen', 'Salata']) {
      expect(isCleanJuiceBar(place({ name })), name).toBe(false)
    }
    // Ten sit-down healthy restaurants, plus a juice bar, sugary smoothie chains and counters.
    const restaurants = Array.from({ length: 10 }, (_, i) =>
      ranked({ id: `r${i}`, name: `Kitchen ${i}`, cuisines: [i % 2 ? 'seafood' : 'steak_house'] }, 90 - i),
    )
    const pool = [
      ...restaurants,
      ranked({ id: 'tfk', name: 'True Food Kitchen' }, 95),
      ranked({ id: 'pg', name: 'Pure Green - Coppell' }, 40),
      ranked({ id: 'sk', name: 'Smoothie King' }, 99),
      ranked({ id: 'ts', name: 'Tropical Smoothie Cafe' }, 98),
      ranked({ id: 'salata', name: 'Salata - Coppell' }, 97),
      ranked({ id: 'cava', name: 'CAVA' }, 96),
    ]
    const ids = pickHealthyLanes(pool, 10).map((p) => p.id)
    expect(ids).toHaveLength(10)
    // Food leads; Pure Green holds the 4th place instead of being pushed off the list.
    expect(ids[0]).toBe('tfk')
    expect(ids[3]).toBe('pg')
    for (const id of ['sk', 'ts', 'salata', 'cava']) expect(ids).not.toContain(id)
    // Two clean juice bars: 4th and 8th, one per brand.
    const two = pickHealthyLanes([...pool, ranked({ id: 'cj', name: 'Clean Juice' }, 30), ranked({ id: 'pg2', name: 'Pure Green' }, 20)], 10).map((p) => p.id)
    expect([two[3], two[7]]).toEqual(['pg', 'cj'])
    expect(two).not.toContain('pg2')
    // A chosen kind of healthy, or "no smoothies", leaves juice bars out.
    expect(pickHealthyLanes(pool, 10, undefined, ['seafood']).map((p) => p.id)).not.toContain('pg')
    expect(pickHealthyLanes(pool, 10, undefined, [], { avoid: ['smoothie'] }).map((p) => p.id)).not.toContain('pg')
    // A short list still shows the juice bar.
    expect(pickHealthyLanes([restaurants[0]!, pool[11]!], 10).map((p) => p.id)).toEqual(['r0', 'pg'])
  })

  it('never counts a pizzeria or burger joint as healthy on a vegetarian tag alone', () => {
    const pizza = place({ name: 'iFratelli Pizza', cuisines: ['pizza', 'italian_pizza', 'american'], vegan: 'yes', vegetarian: 'yes' })
    expect(healthyQualityTier(pizza, [])).toBe(3)
    expect(pickHealthyLanes([ranked({ ...pizza, id: 'pz' }, 99)], 5).map((p) => p.id)).not.toContain('pz')
    // Real clean-food evidence still counts.
    expect(healthyQualityTier(place({ name: 'Burger Barn', cuisines: ['burger'] }), [{ id: 'grass_fed', label: 'Grass-fed', source: 'listing' }])).toBe(0)
  })
})

describe('healthy discovery', () => {
  it('asks OSM for healthy shops filed under fast_food', () => {
    const query = buildAreaQuery({ south: 30.2, west: -97.8, north: 30.3, east: -97.7 }, true)
    expect(query).toMatch(/\["amenity"="fast_food"\]\["name"~"[^"]*tropical smoothie[^"]*pure green[^"]*",i\]/)
    expect(query).toContain('["amenity"="fast_food"]["cuisine"~"juice|smoothie|salad|acai",i]')
    // The plain query only adds chicken-finger and wing counters, for "chicken strips" searches.
    const plain = buildAreaQuery({ south: 30.2, west: -97.8, north: 30.3, east: -97.7 })
    expect(plain.match(/fast_food/g)).toHaveLength(2)
    expect(plain).toContain('["amenity"="fast_food"]["cuisine"~"chicken|wings",i]')
    expect(plain).not.toContain('smoothie')
  })

  afterEach(() => vi.unstubAllGlobals())

  it('searches providers for the named healthy brands and dishes', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(new URL(url, 'https://x').searchParams.get('terms') ?? '')
      return new Response(JSON.stringify({ places: [] }), { status: 200 })
    })
    const city: CitySelection = {
      label: 'Austin',
      center: { lat: 30.27, lon: -97.74 },
      bounds: { south: 30.2, west: -97.8, north: 30.3, east: -97.7 },
      source: 'search',
    }
    await discoverHealthyCandidates(city)
    expect(calls).toEqual(HEALTHY_DISCOVERY_TERM_GROUPS.map((group) => group.join('|')))
    expect(calls.join('|')).toContain('True Food Kitchen')
    expect(calls.join('|')).toContain('grass fed steak')
  })
})
