import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { pickHealthyLanes, runHealthyHunt, type HealthyPrefs } from './healthySearch'
import { emptyTaste } from './taste'
import type { CitySelection, HealthyFocusId, Restaurant } from './types'

// Realistic mix around a city centre, tagged the way OSM / Google / Yelp tag them.
const C = { lat: 30.27, lon: -97.74 }
let n = 0
const p = (name: string, extra: Partial<Restaurant> = {}, km = 1): Restaurant => ({
  id: `node/${++n}`, name, lat: C.lat + km / 111, lon: C.lon, cuisines: [], amenity: 'restaurant', ...extra,
})
const POOL: Restaurant[] = [
  p('True Food Kitchen', { cuisines: ['american', 'healthy'], cuisineRaw: 'american;healthy' }, 3),
  p('Tropical Smoothie Cafe', { amenity: 'fast_food', cuisines: ['juice', 'sandwich'] }, 2),
  p('Pure Green', { amenity: 'shop' as never, cuisines: ['juice'] }, 4),
  p('Local Chophouse', { cuisines: ['steak_house'], cuisineRaw: 'steak_house' }, 2),
  p('Salt Water Seafood', { cuisines: ['seafood'] }, 3),
  p('Starbucks', { amenity: 'cafe', cuisines: ['coffee_shop'] }, 0.3),
  p("Dunkin'", { amenity: 'cafe', cuisines: ['coffee_shop', 'donut'] }, 0.4),
  p('Baskin-Robbins', { amenity: 'ice_cream', cuisines: ['ice_cream'] }, 0.5),
  p('Shipley Do-Nuts', { amenity: 'cafe', cuisines: ['donut'] }, 0.6),
  p('Krispy Kreme', { amenity: 'cafe', cuisines: ['donut', 'coffee_shop'] }, 0.7),
  p('Nothing Bundt Cakes', { amenity: 'cafe', cuisines: ['cake'] }, 0.5),
  p('Cheesecake Factory', { cuisines: ['american'] }, 1),
  p("Buffalo Joe's Bar & Grill", { cuisines: ['american', 'burger', 'wings'] }, 0.4),
  p('Pizza Palace', { cuisines: ['pizza'] }, 0.3),
  p('Chipotle Mexican Grill', { amenity: 'fast_food', cuisines: ['mexican'] }, 0.6),
  p('CAVA', { amenity: 'fast_food', cuisines: ['mediterranean'] }, 2),
  p('Sweetgreen', { amenity: 'fast_food', cuisines: ['salad'] }, 2.5),
  p('Sushi Zen', { cuisines: ['sushi', 'japanese'] }, 1.5),
  p('Olive Mediterranean Grill', { cuisines: ['mediterranean'] }, 1.2),
  p('Green Leaf Vegan Cafe', { amenity: 'cafe', cuisines: ['vegan', 'vegetarian'] }, 2),
  p('Juice Land', { amenity: 'fast_food', cuisines: ['juice'] }, 1.8),
  p('Smoothie King', { amenity: 'fast_food', cuisines: ['juice'] }, 1),
  p('Panera Bread', { amenity: 'fast_food', cuisines: ['sandwich', 'bakery'] }, 0.8),
  p('Texas BBQ Pit', { cuisines: ['bbq'] }, 0.9),
  p('Bella Italia', { cuisines: ['italian'] }, 0.7),
  p('Thai Orchid', { cuisines: ['thai'] }, 0.8),
  p('Poke Paradise', { cuisines: ['poke', 'hawaiian'] }, 1.4),
  p('Organic Harvest Kitchen', { cuisines: ['american', 'organic'], cuisineRaw: 'organic;farm_to_table' }, 3.5),
  p('Wingstop', { amenity: 'fast_food', cuisines: ['chicken', 'wings'] }, 0.5),
  p('Bubble Tea Station', { amenity: 'cafe', cuisines: ['bubble_tea'] }, 0.4),
]
const city: CitySelection = { label: 'Austin', center: C, bounds: { south: 30.2, west: -97.8, north: 30.35, east: -97.7 }, source: 'search' }

beforeAll(() => vi.stubGlobal('fetch', async () => new Response('{"places":[]}', { status: 200 })))
afterAll(() => vi.unstubAllGlobals())

const hunt = (osmPlaces: Restaurant[], label: string, focus: HealthyFocusId[] = [], prefs: HealthyPrefs = {}) =>
  runHealthyHunt({ city: { ...city, label }, selectedCuisines: ['healthy'], dietary: [], taste: emptyTaste(), osmPlaces, focus, prefs })
const names = (rows: Array<{ name: string }>) => rows.map((r) => r.name)

const NOT_HEALTHY = [
  'Starbucks', "Dunkin'", 'Baskin-Robbins', 'Shipley Do-Nuts', 'Krispy Kreme', 'Nothing Bundt Cakes',
  'Bubble Tea Station', 'Pizza Palace', "Buffalo Joe's Bar & Grill", 'Texas BBQ Pit', 'Cheesecake Factory',
  'Bella Italia', 'Wingstop',
]
const SMOOTHIE_SHOPS = ['Tropical Smoothie Cafe', 'Pure Green', 'Smoothie King', 'Juice Land']
/** Organic / cold-pressed juice bars: in the default healthy & clean list (2026-12-14: Pure Green). */
const CLEAN_JUICE_BARS = ['Pure Green', 'Juice Land']
const SUGARY_SMOOTHIE = ['Tropical Smoothie Cafe', 'Smoothie King']
// 2026-11-29: "remove smoothies and fast food like CAVA… no cheap fast food"; clean juice bars came
// back on 2026-12-14, sugary smoothie chains and CAVA-style counters stay out.
const FAST_SERVE = ['CAVA', 'Sweetgreen', 'Chipotle Mexican Grill', 'Panera Bread', 'Poke Paradise', ...SUGARY_SMOOTHIE]

describe('healthy search on a realistic neighborhood', () => {
  it('leads with the brands and whole-food spots people mean by healthy', async () => {
    const { displayed } = await hunt(POOL, 'Realistic')
    const top = names(displayed)
    expect(top[0]).toBe('True Food Kitchen')
    // Sit-down restaurants plus clean juice bars: no sugary smoothie chains, CAVA-style counters or fast food.
    for (const name of FAST_SERVE) expect(top).not.toContain(name)
    expect(top).toEqual(expect.arrayContaining(CLEAN_JUICE_BARS))
    for (const name of CLEAN_JUICE_BARS) expect(top.indexOf(name)).toBeGreaterThanOrEqual(3)
    expect(top).toEqual(expect.arrayContaining(['Local Chophouse', 'Salt Water Seafood', 'Sushi Zen', 'Green Leaf Vegan Cafe']))
    for (const name of NOT_HEALTHY) expect(top).not.toContain(name)
  })

  it('fills a short healthy list with labeled next-best picks, never pizza, bars, desserts or coffee', async () => {
    const drop = new Set(['True Food Kitchen', 'Tropical Smoothie Cafe', 'Pure Green', 'CAVA', 'Sweetgreen', 'Smoothie King', 'Organic Harvest Kitchen', 'Local Chophouse', 'Salt Water Seafood', 'Juice Land'])
    const sparse = POOL.filter((r) => !drop.has(r.name)).map((r) => ({ ...r, id: `${r.id}-sparse` }))
    const { displayed } = await hunt(sparse, 'Sparse')
    const strict = displayed.filter((r) => !r.nextBest)
    const nextBest = displayed.filter((r) => r.nextBest)
    // Thai counts as a healthy pick now (Japanese & Asian), not a next-best fallback.
    expect(names(strict).sort()).toEqual(['Green Leaf Vegan Cafe', 'Olive Mediterranean Grill', 'Sushi Zen', 'Thai Orchid'])
    for (const name of FAST_SERVE) expect(names(displayed)).not.toContain(name)
    // Healthy picks always come first; the next best follow, each with a "Next best" reason.
    expect(displayed.slice(0, strict.length).every((r) => !r.nextBest)).toBe(true)
    expect(nextBest.length).toBeGreaterThan(0)
    expect(names(nextBest)).toEqual(expect.arrayContaining(['Bella Italia']))
    for (const row of nextBest) expect(row.reasons[0]).toMatch(/^Next best/)
    const neverNextBest = ['Starbucks', "Dunkin'", 'Baskin-Robbins', 'Shipley Do-Nuts', 'Krispy Kreme', 'Nothing Bundt Cakes', 'Bubble Tea Station', 'Pizza Palace', "Buffalo Joe's Bar & Grill", 'Texas BBQ Pit', 'Wingstop']
    for (const name of neverNextBest) expect(names(displayed)).not.toContain(name)
  })

  it('narrows to the chosen kind of healthy, then offers other healthy spots as next best', async () => {
    const steak = (await hunt(POOL, 'Steak', ['steak'])).displayed
    expect(names(steak.filter((r) => !r.nextBest))).toEqual(['Local Chophouse'])
    expect(steak[0]!.name).toBe('Local Chophouse')
    // Next best for a steak search are other healthy places (True Food Kitchen…), not pizza.
    expect(names(steak.filter((r) => r.nextBest))).toEqual(expect.arrayContaining(['True Food Kitchen']))
    for (const name of NOT_HEALTHY.filter((n) => !['Bella Italia', 'Thai Orchid', 'Cheesecake Factory'].includes(n))) {
      expect(names(steak)).not.toContain(name)
    }
    // Re-ranking the shown list (ratings and seed-oil grades arrive later) keeps next best last.
    const reranked = pickHealthyLanes([...steak].reverse(), steak.length, undefined, ['steak'])
    expect(reranked[0]!.name).toBe('Local Chophouse')
    expect(reranked[0]!.nextBest).toBeUndefined()
    expect(reranked.slice(1).every((r) => r.nextBest)).toBe(true)
    const smoothies = (await hunt(POOL, 'Smoothies', ['smoothie'])).displayed
    expect(names(smoothies)).toEqual(expect.arrayContaining(['Tropical Smoothie Cafe', 'Pure Green', 'Smoothie King', 'Juice Land']))
    expect(names(smoothies.filter((r) => !r.nextBest))).not.toContain('Local Chophouse')
    const seafoodOrPlant = (await hunt(POOL, 'Mix', ['seafood', 'plant'])).displayed
    expect(names(seafoodOrPlant)).toEqual(expect.arrayContaining(['Salt Water Seafood', 'Sushi Zen', 'Green Leaf Vegan Cafe']))
    expect(names(seafoodOrPlant)).not.toContain('Poke Paradise')
    expect(names(seafoodOrPlant.filter((r) => !r.nextBest))).not.toContain('Tropical Smoothie Cafe')
  })

  it('explains each pick with a specific reason', async () => {
    const { displayed } = await hunt(POOL, 'Reasons')
    const reasonFor = (name: string) => displayed.find((r) => r.name === name)?.reasons[0]
    expect(reasonFor('True Food Kitchen')).toMatch(/Known clean-food restaurant/)
    expect(reasonFor('Local Chophouse')).toMatch(/Steakhouse/)
    expect(reasonFor('Salt Water Seafood')).toMatch(/seafood/i)
    for (const row of displayed) expect(row.reasons[0]).not.toMatch(/fallback/i)
  })

  it('"healthy restaurants no smoothies" drops smoothie shops but keeps True Food Kitchen', async () => {
    const top = names((await hunt(POOL, 'NoSmoothies', [], { avoid: ['smoothie'] })).displayed)
    console.log('no smoothies:', top.join(', '))
    for (const name of ['Tropical Smoothie Cafe', 'Pure Green', 'Smoothie King', 'Juice Land']) expect(top).not.toContain(name)
    expect(top).toEqual(expect.arrayContaining(['True Food Kitchen', 'Local Chophouse', 'Sushi Zen']))
    for (const name of NOT_HEALTHY) expect(top).not.toContain(name)
  })

  it('"healthy fast lunch" puts counter-service spots first', async () => {
    const { displayed } = await hunt(POOL, 'Quick', [], { quick: true })
    const top = names(displayed)
    console.log('quick:', top.join(', '))
    expect(top.slice(0, 5)).toEqual(expect.arrayContaining(['Sweetgreen', 'CAVA', 'Poke Paradise']))
    for (const name of SMOOTHIE_SHOPS) expect(top.slice(0, 5)).not.toContain(name)
    expect(top.indexOf('Sweetgreen')).toBe(0)
    if (top.includes('Local Chophouse')) expect(top.indexOf('Local Chophouse')).toBeGreaterThan(top.indexOf('CAVA'))
    for (const name of NOT_HEALTHY) expect(top).not.toContain(name)
  })

  it('plain healthy is real food first, with at most two clean juice bars (4th and 8th)', async () => {
    const { displayed } = await hunt(POOL, 'Default')
    console.log('default:', displayed.map((r) => `${r.name} [${r.lane}]`).join(', '))
    const lanes = new Set(displayed.map((r) => r.lane))
    expect(lanes).toEqual(new Set(['clean_cooking', 'protein', 'smoothie']))
    const juice = displayed.flatMap((r, i) => (r.lane === 'smoothie' ? [i] : []))
    expect(juice).toEqual([3, 7])
    expect(names(displayed.filter((r) => r.lane === 'smoothie')).sort()).toEqual([...CLEAN_JUICE_BARS].sort())
    expect(names(displayed)[0]).toBe('True Food Kitchen')
    expect(names(displayed)).toEqual(expect.arrayContaining(['Thai Orchid', 'Sushi Zen', 'Local Chophouse']))
  })

  it('never fills a short list with sugary smoothie chains or fast food (2026-11-29, 2026-12-14)', async () => {
    const tiny = POOL.filter((r) => ['Sushi Zen', 'Pure Green', 'Smoothie King', 'Starbucks', 'CAVA'].includes(r.name)).map((r) => ({ ...r, id: `${r.id}-tiny` }))
    const shown = names((await hunt(tiny, 'Tiny')).displayed)
    expect(shown).toEqual(['Sushi Zen', 'Pure Green'])
  })
})
