import { describe, expect, it } from 'vitest'
import { compactHours, GOOGLE_FIELD_MASK } from '../../api/discover'
import { hasFeature, mergeFeatures, openStatus, reserveUrl, type WeeklyHours } from './placeDetails'
import { whatToOrder } from './whatToOrder'
import type { Restaurant } from './types'

const place = (extra: Partial<Restaurant & { evidenceText?: string }> = {}): Restaurant & { evidenceText?: string } => ({
  id: 'p', name: 'Place', lat: 32.95, lon: -97.01, cuisines: [], ...extra,
})
// Mon–Sat 11 AM – 9 PM in Texas (UTC−6 in winter).
const weekdays: WeeklyHours = {
  periods: [1, 2, 3, 4, 5, 6].map((day) => ({ o: [day, 11, 0] as [number, number, number], c: [day, 21, 0] as [number, number, number] })),
  offset: -360,
}

describe('open now and closing time (2026-11-30)', () => {
  it("works out open / closed in the place's own time zone", () => {
    const p = place({ hours: weekdays })
    expect(openStatus(p, new Date('2026-11-30T18:00:00Z'))).toEqual({ open: true, label: 'Open · closes 9 PM' }) // Mon noon
    expect(openStatus(p, new Date('2026-12-01T02:30:00Z'))).toEqual({ open: true, label: 'Closes soon · 9 PM' }) // Mon 8:30 PM
    expect(openStatus(p, new Date('2026-11-30T16:30:00Z'))).toEqual({ open: false, label: 'Closed · opens 11 AM' }) // Mon 10:30 AM
    expect(openStatus(p, new Date('2026-12-01T04:00:00Z'))).toEqual({ open: false, label: 'Closed · opens Tue 11 AM' }) // Mon 10 PM
    expect(openStatus(p, new Date('2026-11-29T18:00:00Z'))).toEqual({ open: false, label: 'Closed · opens Mon 11 AM' }) // Sun noon
  })

  it('handles late nights past midnight and 24-hour places', () => {
    const late = place({ hours: { periods: [{ o: [5, 17, 0], c: [6, 2, 0] }], offset: -360 } })
    expect(openStatus(late, new Date('2026-12-05T07:00:00Z'))).toEqual({ open: true, label: 'Open · closes 2 AM' }) // Sat 1 AM
    expect(openStatus(place({ hours: { periods: [{ o: [0, 0, 0], c: null }], offset: -360 } })).label).toBe('Open 24 hours')
  })

  it('falls back to OpenStreetMap hours, and says nothing when hours are unknown', () => {
    expect(openStatus(place()).label).toBeNull()
  })

  it('reads Google periods compactly on the server', () => {
    expect(compactHours([{ open: { day: 1, hour: 11, minute: 0 }, close: { day: 1, hour: 21, minute: 30 } }], -360)).toEqual({
      periods: [{ o: [1, 11, 0], c: [1, 21, 30] }],
      offset: -360,
    })
    expect(compactHours(undefined, undefined)).toBeNull()
    for (const field of ['places.regularOpeningHours', 'places.utcOffsetMinutes', 'places.reservable', 'places.outdoorSeating', 'places.goodForChildren', 'places.servesBrunch', 'places.servesDinner']) {
      expect(GOOGLE_FIELD_MASK.split(',')).toContain(field)
    }
  })
})

describe('filters and Reserve', () => {
  it('a yes from any source wins; unknown is not a yes', () => {
    expect(mergeFeatures({ reservable: false }, { reservable: true, outdoorSeating: false })).toEqual({ reservable: true, outdoorSeating: false })
    expect(hasFeature(place({ features: { outdoorSeating: true } }), 'outdoorSeating')).toBe(true)
    expect(hasFeature(place(), 'outdoorSeating')).toBe(false)
  })

  it('Reserve only for places that take reservations, through the Google listing first', () => {
    expect(reserveUrl(place({ features: { reservable: true }, mapsUrl: 'https://maps.google.com/?cid=1', website: 'https://x.com' }))).toBe('https://maps.google.com/?cid=1')
    expect(reserveUrl(place({ features: { reservable: true }, website: 'https://x.com' }))).toBe('https://x.com')
    expect(reserveUrl(place({ features: { reservable: false }, website: 'https://x.com' }))).toBeNull()
  })
})

describe('what to order (2026-11-30)', () => {
  it('picks a healthy dish diners mention, never a fried one', () => {
    expect(whatToOrder(place({ evidenceText: 'Loved the cedar-plank salmon and the kale salad.' }))).toEqual({ dish: 'Cedar-plank salmon', source: 'reviews' })
    expect(whatToOrder(place({ cuisines: ['seafood'], evidenceText: 'Their fried shrimp is the best.' }))).toEqual({ dish: 'Grilled fish of the day', source: 'typical' })
    expect(whatToOrder(place({ description: 'Upscale spot for dry-aged ribeye and wine.' }))?.dish).toBe('Dry-aged ribeye')
  })

  it('suggests a typical healthy order by kind of kitchen', () => {
    expect(whatToOrder(place({ cuisines: ['steak_house'] }))?.dish).toBe('Filet with grilled vegetables')
    expect(whatToOrder(place({ cuisines: ['sushi', 'japanese'] }))?.dish).toBe('Sashimi or a salmon poke bowl')
    expect(whatToOrder(place({ cuisines: ['pizza'] }))).toBeNull()
  })
})
