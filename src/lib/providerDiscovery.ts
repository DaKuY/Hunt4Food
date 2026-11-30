import { mergeFeatures, type PlaceFeatures, type WeeklyHours } from './placeDetails'
import { dishPlaceSearch } from './keyword'
import { cuisineById } from '../data/cuisines'
import { googlePriceLevel, yelpPriceLevel } from './priceRange'
import { seedSourceRating } from './ratings'
import { phoneCacheTtl, readCache, utcDayKey, writeCache } from './storage'
import { shareableCoordinate } from './ratingsProxy'
import type { CitySelection, CuisineId, DietaryId, HealthyFocusId, Restaurant } from './types'

export type ProviderCandidate = {
  source: 'google' | 'yelp'
  id: string
  name: string
  lat: number
  lon: number
  address?: string
  website?: string
  phone?: string
  categories: string[]
  rating?: number | null
  reviewCount?: number | null
  price?: string | null
  priceLevel?: string | number | null
  url?: string | null
  summary?: string
  servesVegetarianFood?: boolean
  perPerson?: { start: number | null; end: number | null } | null
  hours?: WeeklyHours | null
  features?: PlaceFeatures
  matchedTerm: string
}

export type ProviderSources = { google: boolean; yelp: boolean; googlePaused?: string }

let lastSources: ProviderSources | null = null

/** Which providers /api/discover searched on the latest call (null until one answers). */
export function lastProviderSources(): ProviderSources | null {
  return lastSources
}

type ProviderDiscoveryResponse = {
  places?: ProviderCandidate[]
  sources?: { google?: boolean; yelp?: boolean; googlePaused?: string }
  warnings?: string[]
  error?: string
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function haversineKm(a: Restaurant, b: { lat: number; lon: number }): number {
  const R = 6371
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLon = ((b.lon - a.lon) * Math.PI) / 180
  const lat1 = (a.lat * Math.PI) / 180
  const lat2 = (b.lat * Math.PI) / 180
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function namesSimilar(a: string, b: string): boolean {
  const left = normalizeName(a)
  const right = normalizeName(b)
  if (!left || !right) return false
  if (left === right) return true
  if (left.length >= 6 && right.length >= 6 && (left.includes(right) || right.includes(left))) return true

  const leftTokens = left.split(' ').filter((token) => token.length > 2)
  const rightTokens = right.split(' ').filter((token) => token.length > 2)
  const overlap = leftTokens.filter((token) => rightTokens.includes(token))
  return overlap.length >= Math.min(2, leftTokens.length, rightTokens.length)
}

function normalizedCategories(candidate: ProviderCandidate): string[] {
  const matched = candidate.matchedTerm
    .toLowerCase()
    .replace(/\brestaurants?\b/g, '')
    .trim()
  const raw = [...candidate.categories, matched]
    .map((value) => value.toLowerCase().trim().replace(/\s+/g, '_'))
    .filter(Boolean)
  return Array.from(new Set(raw))
}

function seedCandidateRating(place: Restaurant, cityLabel: string, candidate: ProviderCandidate): void {
  if (candidate.source === 'google') {
    seedSourceRating(place, cityLabel, 'google', {
      rating: candidate.rating ?? null,
      reviewCount: candidate.reviewCount ?? null,
      ...(candidate.url ? { url: candidate.url } : {}),
      priceLevel: googlePriceLevel(candidate.priceLevel),
      perPerson: candidate.perPerson ?? null,
    })
  } else {
    seedSourceRating(place, cityLabel, 'yelp', {
      rating: candidate.rating ?? null,
      reviewCount: candidate.reviewCount ?? null,
      ...(candidate.url ? { url: candidate.url } : {}),
      priceLevel: yelpPriceLevel(candidate.price ?? null),
    })
  }
}

export function buildDiscoveryTerms(
  selectedCuisines: CuisineId[],
  keyword?: string,
): string[] {
  const terms: string[] = []
  const trimmedKeyword = keyword?.trim()
  if (trimmedKeyword) terms.push(trimmedKeyword)
  // A dish menus rarely spell out: also ask for the kind of kitchen that serves it.
  const dishPlace = trimmedKeyword ? dishPlaceSearch(trimmedKeyword) : null
  if (dishPlace) terms.push(dishPlace)

  const cuisines = selectedCuisines.filter((id) => id !== 'healthy')
  for (const id of cuisines) terms.push(cuisineById(id).label)
  // Healthy first, then the next best: also ask Google for the healthy version of the
  // first cuisine ("healthy Mexican"), so clean kitchens are in the pool to rank.
  if (cuisines.length) terms.push(`healthy ${cuisineById(cuisines[0]!).label.toLowerCase()}`)

  return terms
    .map((term) => term.trim())
    .filter(Boolean)
    .filter((term, index, all) => all.findIndex((other) => other.toLowerCase() === term.toLowerCase()) === index)
    .slice(0, 3)
}

export async function discoverProviderCandidates(
  city: CitySelection,
  selectedCuisines: CuisineId[],
  keyword?: string,
  signal?: AbortSignal,
  extraTerms: string[] = [],
): Promise<ProviderCandidate[]> {
  const [main, extra] = await Promise.all([
    fetchProviderCandidates(city, buildDiscoveryTerms(selectedCuisines, keyword), signal),
    extraTerms.length ? fetchExtraCandidates(city, extraTerms, signal) : Promise.resolve([]),
  ])
  return [...main, ...extra]
}

/**
 * Searches like "Mexican lunch special" widen the candidate list, but the phrase
 * says nothing reliable about a result, so it is not kept as a category or as evidence.
 */
async function fetchExtraCandidates(
  city: CitySelection,
  terms: string[],
  signal?: AbortSignal,
): Promise<ProviderCandidate[]> {
  const places = await fetchProviderCandidates(city, terms.slice(0, 3), signal).catch(() => [] as ProviderCandidate[])
  return places.map((place) => ({ ...place, matchedTerm: '' }))
}

/** Extra discovery phrases for a lunch-special search: "Mexican lunch special", "healthy lunch special". */
export function lunchSpecialTerms(selectedCuisines: CuisineId[]): string[] {
  const labels = selectedCuisines.map((id) => (id === 'healthy' ? 'healthy' : cuisineById(id).label)).slice(0, 2)
  return (labels.length ? labels : ['restaurant']).map((label) => `${label} lunch special`)
}

/**
 * Healthy mode searches Google/Yelp by name for the brands and dishes people
 * actually mean by "healthy", since OSM often lacks them. /api/discover takes
 * at most 3 terms per call.
 */
export const HEALTHY_DISCOVERY_TERM_GROUPS: string[][] = [
  // Google Places is the whole pool now, so one broad healthy net plus the clean dishes,
  // then the clean brands people mean (True Food Kitchen, Pure Green, Flower Child).
  ['healthy restaurant', 'grass fed steak', 'wild salmon'],
  // The brand people mean most, Japanese, and the cleanest cooking fat. No smoothie shops.
  ['True Food Kitchen', 'sushi', 'beef tallow'],
]

/** What each kind of healthy means as a Google / Yelp search phrase. */
export const FOCUS_DISCOVERY_TERMS: Record<HealthyFocusId, string[]> = {
  smoothie: ['smoothie bowl', 'acai bowl', 'juice bar'],
  asian: ['sushi', 'japanese restaurant', 'vietnamese restaurant'],
  seafood: ['grilled salmon', 'seafood restaurant', 'wild caught salmon'],
  steak: ['grass fed steak', 'grass fed burger', 'steakhouse'],
  plant: ['vegan restaurant', 'vegetarian restaurant', 'farm to table restaurant'],
  clean: ['farm to table', 'seed oil free restaurant', 'beef tallow'],
}

/**
 * Two /api/discover calls per healthy hunt (each is up to 3 Google + 3 Yelp searches), so the
 * Google Places free tier lasts: the searcher's own words first (a brand, "acai bowl",
 * "grass fed", "no seed oils"), then the healthy brands people mean. With nothing specific,
 * the default brand + dish groups.
 */
export function healthyDiscoveryGroups(
  opts: { focus?: HealthyFocusId[]; keyword?: string; dietary?: DietaryId[] } = {},
): string[][] {
  const specific: string[] = []
  const keyword = opts.keyword?.trim()
  if (keyword) specific.push(keyword)
  if (opts.dietary?.includes('no_seed_oils')) specific.push('seed oil free restaurant')
  if (opts.dietary?.includes('grass_fed')) specific.push('grass fed')
  for (const focus of opts.focus ?? []) specific.push(...FOCUS_DISCOVERY_TERMS[focus])
  const unique = specific.filter(
    (term, index, all) => all.findIndex((other) => other.toLowerCase() === term.toLowerCase()) === index,
  )
  if (!unique.length) return HEALTHY_DISCOVERY_TERM_GROUPS
  return [unique.slice(0, 3), HEALTHY_DISCOVERY_TERM_GROUPS[1]!]
}

export async function discoverHealthyCandidates(
  city: CitySelection,
  signal?: AbortSignal,
  extraTerms: string[] = [],
  opts: { focus?: HealthyFocusId[]; keyword?: string; dietary?: DietaryId[] } = {},
): Promise<ProviderCandidate[]> {
  const batches = await Promise.all([
    ...healthyDiscoveryGroups(opts).map((terms) =>
      fetchProviderCandidates(city, terms, signal).catch(() => [] as ProviderCandidate[]),
    ),
    extraTerms.length ? fetchExtraCandidates(city, extraTerms, signal) : Promise.resolve([] as ProviderCandidate[]),
  ])
  return batches.flat()
}

async function fetchProviderCandidates(
  city: CitySelection,
  terms: string[],
  signal?: AbortSignal,
  radiusMeters?: number,
): Promise<ProviderCandidate[]> {
  if (!terms.length) return []

  // About a 1 km grid: the default search runs on every open, and a phone's fix wobbles
  // a little each time, so nearby opens on the same day reuse one set of Google / Yelp lookups.
  const cacheKey = [
    'providerDiscovery:v4',
    utcDayKey(),
    shareableCoordinate(city.center.lat),
    shareableCoordinate(city.center.lon),
    terms.map((term) => term.toLowerCase()).sort().join('|'),
    radiusMeters ? `r${radiusMeters}` : '',
  ].join(':')
  const cached = readCache<{ places: ProviderCandidate[]; sources: ProviderSources }>(cacheKey)
  if (cached?.places?.length) {
    lastSources = cached.sources
    return cached.places
  }

  const params = new URLSearchParams({
    // Rounded to ~2 km: every phone in the area asks the same URL, so Vercel's shared cache answers.
    lat: shareableCoordinate(city.center.lat),
    lon: shareableCoordinate(city.center.lon),
    city: city.label,
    terms: terms.join('|'),
  })
  if (radiusMeters) params.set('radius', String(radiusMeters))
  const response = await fetch(`/api/discover?${params}`, {
    headers: { accept: 'application/json' },
    signal,
  })
  if (!response.ok) return []

  const data = (await response.json()) as ProviderDiscoveryResponse
  const places = data.places ?? []
  const sources: ProviderSources = {
    google: Boolean(data.sources?.google),
    yelp: Boolean(data.sources?.yelp),
    ...(data.sources?.googlePaused ? { googlePaused: String(data.sources.googlePaused) } : {}),
  }
  lastSources = sources
  if (places.length) writeCache(cacheKey, { places, sources }, phoneCacheTtl())
  return places
}

/** "Find more": each round searches a little wider (≈15, 20, 25 miles). */
export const EXPAND_RADII_METERS = [24_000, 32_000, 40_000]

/** Fresh healthy searches for each widening round, after the defaults were used up. */
export const HEALTHY_EXPAND_GROUPS: string[][] = [
  ['Flower Child', 'steakhouse', 'poke bowl'],
  ['farm to table', 'japanese restaurant', 'mediterranean grill'],
  ['vietnamese restaurant', 'seafood restaurant', 'grass fed burger'],
]

/** Google + Yelp again, wider, with the given phrases (a Find-more round). */
export async function discoverWider(
  city: CitySelection,
  groups: string[][],
  radiusMeters: number,
  signal?: AbortSignal,
): Promise<ProviderCandidate[]> {
  const batches = await Promise.all(
    groups.filter((terms) => terms.length).map((terms) =>
      fetchProviderCandidates(city, terms.slice(0, 3), signal, radiusMeters).catch(() => [] as ProviderCandidate[]),
    ),
  )
  return batches.flat()
}

export function mergeProviderCandidates(
  basePlaces: Restaurant[],
  candidates: ProviderCandidate[],
  cityLabel: string,
): Restaurant[] {
  const pool = basePlaces.map((place) => ({ ...place, cuisines: [...place.cuisines] }))

  for (const candidate of candidates) {
    const categories = normalizedCategories(candidate)
    const existing = pool.find(
      (place) =>
        namesSimilar(place.name, candidate.name) &&
        haversineKm(place, candidate) <= 0.65,
    )

    if (existing) {
      existing.cuisines = Array.from(new Set([...existing.cuisines, ...categories]))
      existing.discoveryTerms = Array.from(
        new Set([...(existing.discoveryTerms ?? []), candidate.matchedTerm].filter(Boolean)),
      )
      existing.cuisineRaw = Array.from(
        new Set([existing.cuisineRaw, ...candidate.categories].filter(Boolean)),
      ).join(', ')
      const candidateReviews = candidate.reviewCount ?? 0
      if (
        candidate.rating != null &&
        (existing.providerRating == null || candidateReviews >= (existing.providerReviewCount ?? 0))
      ) {
        existing.providerRating = candidate.rating
        existing.providerReviewCount = candidate.reviewCount ?? undefined
      }
      existing.address ||= candidate.address
      existing.description ||= candidate.summary
      if (candidate.servesVegetarianFood) existing.vegetarian ||= 'yes'
      existing.website ||= candidate.website
      existing.phone ||= candidate.phone
      existing.hours ||= candidate.hours ?? undefined
      existing.features = mergeFeatures(existing.features, candidate.features)
      if (candidate.source === 'google' && candidate.url) existing.mapsUrl ||= candidate.url
      if (candidate.source === 'yelp') existing.yelpId ||= candidate.id
      seedCandidateRating(existing, cityLabel, candidate)
      continue
    }

    const place: Restaurant = {
      id: `${candidate.source}/${candidate.id}`,
      name: candidate.name,
      lat: candidate.lat,
      lon: candidate.lon,
      cuisines: categories,
      cuisineRaw: candidate.categories.filter(Boolean).join(', '),
      discoveryTerms: [candidate.matchedTerm],
      providerRating: candidate.rating ?? undefined,
      providerReviewCount: candidate.reviewCount ?? undefined,
      amenity: 'restaurant',
      address: candidate.address,
      website: candidate.website,
      phone: candidate.phone,
      yelpId: candidate.source === 'yelp' ? candidate.id : undefined,
      description: candidate.summary,
      vegetarian: candidate.servesVegetarianFood ? 'yes' : undefined,
      hours: candidate.hours ?? undefined,
      features: candidate.features,
      mapsUrl: candidate.source === 'google' ? candidate.url ?? undefined : undefined,
    }
    seedCandidateRating(place, cityLabel, candidate)
    pool.push(place)
  }

  return pool
}
