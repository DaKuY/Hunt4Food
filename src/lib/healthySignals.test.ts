import { describe, expect, it } from 'vitest'
import {
  extractHealthySignals,
  healthyQualityTier,
  healthySignalScore,
  matchesHealthyFocus,
} from './healthySignals'
import type { Restaurant } from './types'

function place(overrides: Partial<Restaurant> = {}): Restaurant {
  return {
    id: overrides.id ?? 'place-1',
    name: overrides.name ?? 'Neighborhood Kitchen',
    lat: overrides.lat ?? 32.95,
    lon: overrides.lon ?? -96.99,
    cuisines: overrides.cuisines ?? ['american'],
    ...overrides,
  }
}

describe('extractHealthySignals', () => {
  it('finds explicit sourcing and cooking-quality language', () => {
    const signals = extractHealthySignals(
      'Organic vegetables, 100% grass-fed beef, wild-caught salmon and no seed oils; cooked with avocado oil.',
      'google_snippet',
    )
    expect(signals.map((signal) => signal.id)).toEqual(
      expect.arrayContaining(['organic', 'grass_fed', 'wild_caught', 'no_seed_oils', 'avocado_oil', 'salmon']),
    )
  })

  it('weights clean-food evidence above a simple salmon mention', () => {
    const clean = extractHealthySignals('No seed oils and grass-fed beef', 'yelp_review')
    const salmon = extractHealthySignals('Grilled salmon', 'listing')
    expect(healthySignalScore(clean)).toBeGreaterThan(healthySignalScore(salmon))
  })

  it('does not treat negated sourcing language as positive evidence', () => {
    const signals = extractHealthySignals(
      'Not organic and not grass-fed, but cooked with avocado oil and no seed oils.',
      'yelp_review',
    )
    expect(signals.map((signal) => signal.id)).toEqual(
      expect.arrayContaining(['avocado_oil', 'no_seed_oils']),
    )
    expect(signals.map((signal) => signal.id)).not.toContain('organic')
    expect(signals.map((signal) => signal.id)).not.toContain('grass_fed')
  })
})

describe('healthyQualityTier', () => {
  it('puts explicit clean-food evidence and True Food Kitchen first', () => {
    const cleanSignals = extractHealthySignals('Grass-fed beef with avocado oil', 'listing')
    expect(healthyQualityTier(place({ name: 'Local Farm Kitchen' }), cleanSignals)).toBe(0)
    expect(healthyQualityTier(place({ name: 'True Food Kitchen' }), [])).toBe(0)
  })

  it('uses salmon and quality full-service examples as the next fallback tier', () => {
    const salmonSignals = extractHealthySignals('Grilled salmon', 'listing')
    expect(healthyQualityTier(place({ name: 'Local Seafood Grill', cuisines: ['seafood'] }), salmonSignals)).toBe(1)
    expect(healthyQualityTier(place({ name: 'Moxies' }), [])).toBe(1)
    expect(healthyQualityTier(place({ name: 'Sakuu' }), [])).toBe(1)
  })

  it('keeps smoothie-only and generic weak matches below clean-food and quality fallbacks', () => {
    const smoothieSignals = extractHealthySignals('Smoothies and acai bowls', 'listing')
    expect(healthyQualityTier(place({ name: 'Neighborhood Juice', cuisines: ['juice'] }), smoothieSignals)).toBe(2)
    expect(healthyQualityTier(place({ name: 'Generic Pizza', cuisines: ['pizza'] }), [])).toBe(3)
  })
})

describe('Clean kitchens (the default kind of healthy)', () => {
  it('includes clean kitchens; juice bars are their own focus', () => {
    expect(matchesHealthyFocus(place({ name: 'True Food Kitchen' }), [], 'clean')).toBe(true)
    expect(matchesHealthyFocus(place({ name: 'Pure Green', cuisines: ['juice'] }), [], 'clean')).toBe(false)
    expect(matchesHealthyFocus(place({ name: 'Clean Juice', cuisines: ['juice'] }), [], 'clean')).toBe(false)
    expect(matchesHealthyFocus(place({ name: 'Pure Green', cuisines: ['juice'] }), [], 'smoothie')).toBe(true)
    expect(matchesHealthyFocus(place({ name: 'Sushi Zen', cuisines: ['sushi'] }), [], 'asian')).toBe(true)
  })

  it('leaves out sugary smoothie chains and plain restaurants', () => {
    expect(matchesHealthyFocus(place({ name: 'Smoothie King', cuisines: ['smoothie'] }), [], 'clean')).toBe(false)
    expect(matchesHealthyFocus(place({ name: 'Tropical Smoothie Cafe', cuisines: ['smoothie'] }), [], 'clean')).toBe(false)
    expect(matchesHealthyFocus(place({ name: 'Neighborhood Grill' }), [], 'clean')).toBe(false)
  })
})
