import { describe, expect, it } from 'vitest'
import { entreeEstimate, mergePrice } from './priceRange'
import { GOOGLE_FIELD_MASK, perPersonUsd } from '../../api/discover'

describe('average entrée price (2026-11-29: "so I know how expensive it is")', () => {
  it("uses Google's per-person range when it has one", () => {
    expect(entreeEstimate(2, { start: 20, end: 30 })).toEqual({ text: '~$25', basis: 'range', value: 25 })
    expect(entreeEstimate(null, { start: 100, end: null })).toEqual({ text: '$100+', basis: 'range', value: 100 })
    expect(entreeEstimate(1, { start: null, end: 10 })).toEqual({ text: 'under $10', basis: 'range', value: 10 })
  })

  it('falls back to a typical entrée for the price level', () => {
    expect(entreeEstimate(1)?.text).toBe('~$10')
    expect(entreeEstimate(2)?.text).toBe('~$20')
    expect(entreeEstimate(3)?.text).toBe('~$40')
    expect(entreeEstimate(4)?.text).toBe('$65+')
    expect(entreeEstimate(null)).toBeNull()
  })

  it('shows the price level and the entrée estimate together', () => {
    expect(mergePrice(3, null, { start: 30, end: 50 })).toMatchObject({ label: '$$$', entree: '~$40', entreeBasis: 'range' })
    expect(mergePrice(null, 2)).toMatchObject({ label: '$$', entree: '~$20', entreeBasis: 'level' })
    expect(mergePrice(null, null)).toMatchObject({ label: null, entree: null })
  })

  it("asks Google for its price range and reads it in whole dollars, USD only", () => {
    expect(GOOGLE_FIELD_MASK.split(',')).toContain('places.priceRange')
    expect(perPersonUsd({ startPrice: { currencyCode: 'USD', units: '20' }, endPrice: { currencyCode: 'USD', units: '30' } })).toEqual({ start: 20, end: 30 })
    expect(perPersonUsd({ startPrice: { currencyCode: 'USD', units: '100' } })).toEqual({ start: 100, end: null })
    expect(perPersonUsd({ startPrice: { currencyCode: 'EUR', units: '20' } })).toBeNull()
    expect(perPersonUsd(undefined)).toBeNull()
  })
})
