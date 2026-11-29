import { describe, expect, it } from 'vitest'
import { correctFoodSpelling, parseSearchQuery, withoutPlaceGuess } from './queryParser'
import { dishSearchAllowsFastFood, keywordBoost } from './keyword'
import { buildDiscoveryTerms } from './providerDiscovery'
import { rankRestaurants } from './rank'
import { emptyTaste } from './taste'
import type { Restaurant } from './types'

const place = (name: string, extra: Partial<Restaurant> = {}): Restaurant => ({ id: name, name, lat: 30.27, lon: -97.74, cuisines: [], amenity: 'restaurant', ...extra })

describe('dish searches (2026-11-29: "clam cowder" found nothing)', () => {
  it('fixes the spelling of food words, never of towns', () => {
    expect(correctFoodSpelling('clam cowder').text).toBe('clam chowder')
    expect(correctFoodSpelling('lobstr roll').text).toBe('lobster roll')
    expect(correctFoodSpelling('oystrs').text).toBe('oysters')
    for (const town of ['plano', 'waco', 'frisco', 'denton', 'irving', 'austin', 'dallas', 'keller', 'allen']) {
      expect(correctFoodSpelling(town).text).toBe(town)
    }
  })

  it('reads a dish as food, not as a town to look up', () => {
    for (const q of ['clam cowder', 'clam chowder']) {
      const parsed = parseSearchQuery(q)
      expect(parsed.placeGuess).toBeNull()
      expect(parsed.keyword).toBe('clam chowder')
    }
    expect(parseSearchQuery('healthy food waco').placeGuess).toBe('waco')
    expect(parseSearchQuery('healthy food plano').placeGuess).toBe('plano')
    expect(parseSearchQuery('healthy food Spring TX').location).toBe('spring tx')
    expect(parseSearchQuery('pho near plano')).toMatchObject({ keyword: 'pho', location: 'plano' })
  })

  it('finds seafood kitchens for clam chowder even when no listing says "clam chowder"', () => {
    const pool = [
      place('Salt Water Grill', { cuisines: ['seafood'] }),
      place('Pappadeaux', { cuisines: ['cajun', 'seafood'] }),
      place('Bella Italia', { cuisines: ['italian'] }),
      place("Long John Silver's", { amenity: 'fast_food', cuisines: ['seafood', 'fish_and_chips'] }),
    ]
    const ranked = rankRestaurants(pool, { onlyMatchingCuisines: true, center: { lat: 30.27, lon: -97.74 }, selectedCuisines: [], dietary: [], keyword: 'clam chowder', taste: emptyTaste(), limit: 10 })
    expect(ranked.map((p) => p.name).sort()).toEqual(['Pappadeaux', 'Salt Water Grill'])
    expect(ranked[0]!.reasons.join(' ')).toMatch(/Seafood spot — likely has clam chowder/)
    expect(dishSearchAllowsFastFood('clam chowder')).toBe(false)
    expect(dishSearchAllowsFastFood('chicken strips')).toBe(true)
    expect(keywordBoost(place('Joe’s Chowder House'), 'clam chowder').points).toBeGreaterThan(14)
  })

  it('asks Google and Yelp for the dish and for the kind of kitchen that serves it', () => {
    expect(buildDiscoveryTerms([], 'clam chowder')).toEqual(['clam chowder', 'seafood restaurant'])
    expect(buildDiscoveryTerms([], 'pho')).toEqual(['pho', 'vietnamese restaurant'])
  })
})

describe('spell correction (2026-11-29: "add spell correct")', () => {
  it('fixes everyday search words as well as foods, and says what it searched for', () => {
    const helthy = parseSearchQuery('helthy resturant near me')
    expect(helthy.healthy).toBe(true)
    expect(helthy.spelling).toEqual({ typed: 'helthy resturant near me', fixed: 'healthy restaurant near me' })
    expect(parseSearchQuery('clam cowder').spelling).toEqual({ typed: 'clam cowder', fixed: 'clam chowder' })
    expect(parseSearchQuery('grass fed stake brekfast').spelling?.fixed).toContain('breakfast')
  })

  it('leaves correct words, everyday words and towns alone', () => {
    for (const q of ['dinner near me', 'healthy lunch', 'clam chowder', 'healthy food plano', 'healthy food allen', 'healthy food waco', 'sushi in frisco']) {
      expect(parseSearchQuery(q).spelling, q).toBeNull()
    }
    expect(parseSearchQuery('healthy food plano').placeGuess).toBe('plano')
    expect(parseSearchQuery('healthy food waco').placeGuess).toBe('waco')
  })

  it('respells a short last word only once it is clearly not a town', () => {
    const pizaa = parseSearchQuery('pizaa')
    expect(pizaa.placeGuess).toBe('pizaa')
    const resolved = withoutPlaceGuess(pizaa)
    expect(resolved.cuisines).toContain('pizza')
    expect(resolved.spelling).toEqual({ typed: 'pizaa', fixed: 'pizza' })
    expect(withoutPlaceGuess(parseSearchQuery('suhi')).cuisines).toContain('sushi')
  })

  it('"Search for what I typed instead" turns spelling fixes off', () => {
    const exact = parseSearchQuery('clam cowder', { exact: true })
    expect(exact.spelling).toBeNull()
    expect(withoutPlaceGuess(exact, { exact: true }).keyword).toContain('cowder')
  })
})
