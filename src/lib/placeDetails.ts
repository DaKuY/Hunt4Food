import { isProbablyOpenNow } from './rank'
import type { Restaurant } from './types'

/**
 * A place's weekly hours from Google: open/close as [day, hour, minute] (day 0 = Sunday), plus
 * the place's UTC offset in minutes. Stored as hours, not "open now", because search answers are
 * cached for up to a day: open/closed is worked out on the phone at the moment it is shown.
 */
export type WeeklyHours = {
  periods: Array<{ o: [number, number, number]; c: [number, number, number] | null }>
  offset: number | null
}

/** What Google (and Yelp, for reservations) says a place offers. Unknown stays undefined. */
export type PlaceFeatures = {
  reservable?: boolean
  outdoorSeating?: boolean
  goodForChildren?: boolean
  servesBreakfast?: boolean
  servesBrunch?: boolean
  servesLunch?: boolean
  servesDinner?: boolean
}

export type FeatureId = 'outdoorSeating' | 'reservable' | 'goodForChildren' | 'servesBrunch' | 'servesDinner'

export const FEATURE_FILTERS: Array<{ id: FeatureId; label: string }> = [
  { id: 'outdoorSeating', label: 'Outdoor seating' },
  { id: 'reservable', label: 'Takes reservations' },
  { id: 'goodForChildren', label: 'Good for kids' },
  { id: 'servesBrunch', label: 'Brunch' },
  { id: 'servesDinner', label: 'Dinner' },
]

/** Yes only when a source said yes; places with no information are left out by the filter. */
export function hasFeature(place: Restaurant, id: FeatureId): boolean {
  return place.features?.[id] === true
}

/** Combine two sources: a "yes" from either wins; a "no" only fills in what is unknown. */
export function mergeFeatures(a?: PlaceFeatures, b?: PlaceFeatures): PlaceFeatures | undefined {
  if (!a) return b
  if (!b) return a
  const out: PlaceFeatures = { ...a }
  for (const [key, value] of Object.entries(b) as Array<[keyof PlaceFeatures, boolean | undefined]>) {
    if (value === true) out[key] = true
    else if (value === false && out[key] === undefined) out[key] = false
  }
  return out
}

const WEEK = 7 * 24 * 60
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function clockLabel(minuteOfDay: number): string {
  const h24 = Math.floor(minuteOfDay / 60) % 24
  const m = minuteOfDay % 60
  const suffix = h24 < 12 ? 'AM' : 'PM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return m ? `${h12}:${String(m).padStart(2, '0')} ${suffix}` : `${h12} ${suffix}`
}

const minuteOfWeek = ([day, hour, minute]: [number, number, number]) => day * 1440 + hour * 60 + minute

export type OpenStatus = { open: boolean | null; label: string | null }

/**
 * "Open · closes 9 PM", "Closes soon · 9:30 PM", "Closed · opens 11 AM", "Closed · opens Tue 11 AM".
 * Google hours first (in the place's own time zone); OpenStreetMap opening_hours as a fallback.
 */
export function openStatus(place: Restaurant, now: Date = new Date()): OpenStatus {
  const hours = place.hours
  if (hours?.periods.length) {
    // Always open: one period starting Sunday 00:00 with no close.
    if (hours.periods.some((p) => p.c == null)) return { open: true, label: 'Open 24 hours' }
    const offset = hours.offset ?? -now.getTimezoneOffset()
    const local = new Date(now.getTime() + offset * 60_000)
    const nowMin = local.getUTCDay() * 1440 + local.getUTCHours() * 60 + local.getUTCMinutes()
    let nextOpen: number | null = null
    for (const period of hours.periods) {
      const start = minuteOfWeek(period.o)
      let end = minuteOfWeek(period.c!)
      if (end <= start) end += WEEK
      for (const t of [nowMin, nowMin + WEEK]) {
        if (t >= start && t < end) {
          const left = end - t
          const closesAt = clockLabel(end % 1440)
          return { open: true, label: left <= 45 ? `Closes soon · ${closesAt}` : `Open · closes ${closesAt}` }
        }
      }
      const until = (start - nowMin + WEEK) % WEEK
      if (nextOpen == null || until < (nextOpen - nowMin + WEEK) % WEEK) nextOpen = start
    }
    if (nextOpen == null) return { open: false, label: 'Closed' }
    const sameDay = Math.floor(nextOpen / 1440) === Math.floor(nowMin / 1440) && nextOpen > nowMin
    const when = sameDay ? clockLabel(nextOpen % 1440) : `${DAY_NAMES[Math.floor(nextOpen / 1440)]} ${clockLabel(nextOpen % 1440)}`
    return { open: false, label: `Closed · opens ${when}` }
  }
  const guess = isProbablyOpenNow(place.openingHours, now)
  if (guess === true) return { open: true, label: 'Open now' }
  if (guess === false) return { open: false, label: 'Closed now' }
  return { open: null, label: null }
}

/** Where "Reserve" goes: the Google Maps listing (it books through Google's partners), else the website. */
export function reserveUrl(place: Restaurant): string | null {
  if (!hasFeature(place, 'reservable')) return null
  return place.mapsUrl || place.website || null
}
