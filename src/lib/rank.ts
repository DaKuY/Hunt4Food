import { cuisineById } from '../data/cuisines'
import { healthyInstantBoost, isIndulgentOnly, isJapaneseOrAsian, isPlantForward, isSmoothieShop, matchKnownChain, uniqueBrands } from './healthySignals'
import { dishSearchAllowsFastFood, keywordBoost } from './keyword'
import { seedOilGradeScore, type SeedOilInfo } from './seedOil'
import type {
  CuisineId,
  DietaryId,
  LatLng,
  RankedRestaurant,
  Restaurant,
  TasteProfile,
} from './types'

const GRASS_FED_KEYWORDS = [
  'grass fed',
  'grass-fed',
  'grassfed',
  'pasture',
  'pastured',
  'pasture-raised',
  'regenerative',
  '100% grass',
  'wagyu',
  'dry aged',
  'dry-aged',
]

const FAST_FOOD_CATEGORY_VALUES = new Set([
  'fast_food',
  'fastfood',
  'fast_food_restaurant',
  'quick_service_restaurant',
])

const FAST_FOOD_CHAIN_ALIASES = [
  'mcdonalds',
  'mcdonald s',
  'burger king',
  'wendys',
  'wendy s',
  'whataburger',
  'sonic drive in',
  'sonic drive-in',
  'jack in the box',
  'taco bell',
  'kfc',
  'kentucky fried chicken',
  'popeyes',
  'raising canes',
  'raising cane s',
  'chick fil a',
  'chick-fil-a',
  'arbys',
  'arby s',
  'dairy queen',
  'in n out',
  'in-n-out',
  'five guys',
  'panda express',
  'wingstop',
  'little caesars',
  'dominos',
  'domino s',
  'pizza hut',
  'papa johns',
  'papa john s',
  'subway',
  'jimmy johns',
  'jimmy john s',
  'jersey mikes',
  'jersey mike s',
  'firehouse subs',
  'churchs chicken',
  'church s chicken',
  'bojangles',
  'zaxbys',
  'zaxby s',
  'culvers',
  'culver s',
  'checkers',
  'rallys',
  'rally s',
  'white castle',
  'del taco',
  'long john silvers',
  'long john silver s',
  'captain ds',
  'captain d s',
  'a&w',
  'a and w',
]

function haversineKm(a: LatLng, b: LatLng): number {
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

const KM_TO_MI = 0.621371

/** Format distance for display; returns empty string when too far to show. */
export function formatDistanceMiles(distanceKm: number): string {
  if (distanceKm >= 50) return ''
  return `${(distanceKm * KM_TO_MI).toFixed(1)} mi`
}

function matchesCuisine(place: Restaurant, cuisineId: CuisineId): boolean {
  const opt = cuisineById(cuisineId)
  const blob = `${place.cuisineRaw ?? ''} ${place.cuisines.join(' ')} ${place.discoveryTerms?.join(' ') ?? ''} ${place.name} ${place.amenity ?? ''}`.toLowerCase()
  return (
    opt.osmTags.some((t) => place.cuisines.includes(t) || blob.includes(t.replace(/_/g, ' '))) ||
    opt.keywords.some((k) => blob.includes(k.toLowerCase()))
  )
}

function dietaryBoost(place: Restaurant, dietary: DietaryId[]): { points: number; reasons: string[] } {
  let points = 0
  const reasons: string[] = []
  for (const d of dietary) {
    if (d === 'vegetarian' && isYes(place.vegetarian)) {
      points += 8
      reasons.push('Serves vegetarian food')
    }
    if (d === 'vegan' && (isYes(place.vegan) || place.cuisines.includes('vegan'))) {
      points += 10
      reasons.push('Vegan-friendly listing')
    }
    if (d === 'gluten_free' && isYes(place.glutenFree)) {
      points += 8
      reasons.push('Gluten-free options noted')
    }
    if (d === 'halal' && isYes(place.halal)) {
      points += 10
      reasons.push('Halal-tagged on the map')
    }
    if (d === 'grass_fed') {
      const blob = `${place.name} ${place.cuisineRaw ?? ''} ${place.cuisines.join(' ')}`.toLowerCase()
      if (GRASS_FED_KEYWORDS.some((k) => blob.includes(k))) {
        points += 12
        reasons.push('Grass-fed or pasture-raised signals in the listing')
      }
    }
  }
  return { points, reasons }
}

function isYes(v?: string): boolean {
  if (!v) return false
  const s = v.toLowerCase()
  return s === 'yes' || s === 'only' || s === 'limited'
}

function normalizeRestaurantName(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizedCategory(value: string): string {
  return value.toLowerCase().trim().replace(/[\s-]+/g, '_')
}

function chainNameMatches(name: string, alias: string): boolean {
  const normalizedAlias = normalizeRestaurantName(alias)
  if (!normalizedAlias) return false
  return (
    name === normalizedAlias ||
    name.startsWith(`${normalizedAlias} `) ||
    name.endsWith(` ${normalizedAlias}`) ||
    name.includes(` ${normalizedAlias} `)
  )
}

/** Counter-service smoothie/juice/salad spots are the healthy lane, not fast food. */
const HEALTHY_COUNTER_CATEGORIES = new Set([
  'juice',
  'smoothie',
  'smoothies',
  'juice_bar',
  'juicebars',
  'juice_shop',
  'acai',
  'acaibowls',
  'salad',
  'salad_shop',
])

export function isFastFood(place: Restaurant): boolean {
  const name = normalizeRestaurantName(place.name)
  if (FAST_FOOD_CHAIN_ALIASES.some((alias) => chainNameMatches(name, alias))) return true
  // OSM and Google tag Tropical Smoothie Cafe, Pure Green, etc. as fast food.
  if (matchKnownChain(place)) return false

  const categories = [
    ...place.cuisines,
    ...(place.cuisineRaw ?? '').split(/[;,]/),
  ].map(normalizedCategory)
  if (categories.some((category) => HEALTHY_COUNTER_CATEGORIES.has(category))) return false

  if (normalizedCategory(place.amenity ?? '') === 'fast_food') return true
  return categories.some((category) => FAST_FOOD_CATEGORY_VALUES.has(category))
}

function tasteBoost(place: Restaurant, taste: TasteProfile): { points: number; reasons: string[] } {
  let points = 0
  const reasons: string[] = []

  for (const c of place.cuisines) {
    const w = taste.cuisineWeights[c] ?? 0
    if (w > 0) {
      points += Math.min(12, w * 3)
    } else if (w < 0) {
      points += Math.max(-6, w * 2)
    }
  }

  const lovedHit = taste.loved.find(
    (l) =>
      l.name.toLowerCase() === place.name.toLowerCase() ||
      l.cuisines.some((c) => place.cuisines.includes(c)),
  )
  if (lovedHit && lovedHit.name.toLowerCase() === place.name.toLowerCase()) {
    points += 25
    reasons.push('You already marked this place as a favorite')
  } else if (lovedHit) {
    points += 10
    reasons.push(`Similar to places you love (like ${lovedHit.name})`)
  }

  const skipped = taste.skipped.some((s) => s.name.toLowerCase() === place.name.toLowerCase())
  if (skipped) {
    points -= 40
    reasons.push('You previously skipped this place')
  }

  // Aggregate cuisine weight reason once
  const strong = place.cuisines.filter((c) => (taste.cuisineWeights[c] ?? 0) >= 2)
  if (strong.length) {
    reasons.push(`Matches cuisines you tend to enjoy (${strong.slice(0, 2).join(', ')})`)
  }
  const avoided = place.cuisines.filter((c) => (taste.cuisineWeights[c] ?? 0) <= -2)
  if (avoided.length) {
    reasons.push(`Lower match for cuisines you often skip (${avoided.slice(0, 2).join(', ')})`)
  }

  return { points, reasons }
}

/**
 * Every search leans healthy: within the cuisine you asked for, places with clean-food
 * evidence (grass-fed, organic, no seed oils, wild-caught — from the name, categories or
 * Google's description), known clean brands and plant-forward kitchens rise; dessert-only
 * and fried-indulgence spots sink. Capped so a strong cuisine match still matters most.
 */
export function healthyTilt(place: Restaurant): { points: number; reasons: string[] } {
  const instant = healthyInstantBoost(place)
  let points = Math.min(24, Math.round(instant.points * 0.4))
  const reasons: string[] = []
  if (instant.points >= 20 && instant.reasons[0]) reasons.push(`Healthier pick: ${instant.reasons[0].replace(/^Clean-food evidence: /, '')}`)
  if (isPlantForward(place)) {
    points += 6
    if (!reasons.length) reasons.push('Healthier pick: plant-forward menu')
  }
  if (place.vegetarian === 'yes' || place.vegan === 'yes') points += 2
  if (isJapaneseOrAsian(place)) points += 4
  // A smoothie counter is a drink, not a meal: it sinks unless it matched what was asked for.
  if (isSmoothieShop(place)) points -= 10
  if (isIndulgentOnly(place)) points -= 15
  return { points, reasons }
}

function providerQualityBoost(place: Restaurant): { points: number; reasons: string[] } {
  if (place.providerRating == null) return { points: 0, reasons: [] }

  const reviews = Math.max(1, place.providerReviewCount ?? 10)
  const priorRating = 4.0
  const priorReviews = 40
  const adjusted =
    (place.providerRating * reviews + priorRating * priorReviews) /
    (reviews + priorReviews)

  let points = Math.round((adjusted - priorRating) * 10)
  if (adjusted >= 4.35 && reviews >= 100) points += 1
  points = Math.max(-5, Math.min(8, points))

  const reasons: string[] = []
  if (points >= 3) reasons.push('Strong public ratings with meaningful review volume')
  else if (points <= -3) reasons.push('Mixed public ratings from provider data')

  return { points, reasons }
}

function completeness(place: Restaurant): { points: number; reasons: string[] } {
  let points = 0
  const reasons: string[] = []
  if (place.website) {
    points += 8
    reasons.push('Has a website listed')
  }
  if (place.phone) points += 3
  if (place.address) points += 3
  if (place.openingHours) {
    points += 4
    reasons.push('Opening hours are mapped')
  }
  if (place.cuisines.length) points += 4
  if (place.amenity === 'restaurant') points += 2
  return { points, reasons }
}

export function rankRestaurants(
  places: Restaurant[],
  opts: {
    center: LatLng
    selectedCuisines: CuisineId[]
    dietary: DietaryId[]
    keyword?: string
    taste: TasteProfile
    limit?: number
    excludeIds?: Iterable<string>
    excludeFastFood?: boolean
    seedOilByPlaceId?: Record<string, SeedOilInfo>
    /** Asked for "Mexican": when any place matches a picked cuisine, don't pad with pizza. */
    onlyMatchingCuisines?: boolean
  },
): RankedRestaurant[] {
  const limit = opts.limit ?? 10
  const exclude = opts.excludeIds ? new Set(opts.excludeIds) : null
  let pool = exclude ? places.filter((p) => !exclude.has(p.id)) : places

  const keywordOnly = opts.selectedCuisines.length === 0 && Boolean(opts.keyword?.trim())
  // Hunt4Food doesn't recommend fast food (excludeFastFood stays in the options type for
  // older callers). The exception is a dish search like "chicken strips", where most of
  // the places that serve it are counter service; only places matching the dish pass.
  const fastFoodDish = keywordOnly && dishSearchAllowsFastFood(opts.keyword!)
  pool = pool.filter((p) => !isFastFood(p) || (fastFoodDish && keywordBoost(p, opts.keyword!).points > 0))

  if (keywordOnly) {
    pool = pool.filter((p) => keywordBoost(p, opts.keyword!).points > 0)
  } else if (opts.onlyMatchingCuisines && opts.selectedCuisines.length) {
    const matching = pool.filter((p) => opts.selectedCuisines.some((c) => matchesCuisine(p, c)))
    if (matching.length) pool = matching
  }

  const ranked: RankedRestaurant[] = pool.map((place) => {
    const reasons: string[] = []
    let score = 0

    if (keywordOnly) {
      const kw = keywordBoost(place, opts.keyword!)
      score += kw.points
      if (kw.points > 0) score += 18
      reasons.push(...kw.reasons)
      if (fastFoodDish && isFastFood(place)) reasons.push('Counter service / fast food')
    } else {
      const matched = opts.selectedCuisines.filter((c) => matchesCuisine(place, c))
      if (matched.length) {
        score += 30 + matched.length * 8
        reasons.push(
          `Fits your pick${matched.length > 1 ? 's' : ''}: ${matched
            .map((id) => cuisineById(id).label)
            .join(', ')}`,
        )
      } else {
        score -= 5
      }

      if (opts.keyword?.trim()) {
        const kw = keywordBoost(place, opts.keyword)
        score += kw.points
        reasons.push(...kw.reasons)
      }
    }

    const diet = dietaryBoost(place, opts.dietary)
    score += diet.points
    reasons.push(...diet.reasons)

    const healthy = healthyTilt(place)
    score += healthy.points
    reasons.push(...healthy.reasons)

    if (opts.dietary.includes('no_seed_oils') && opts.seedOilByPlaceId) {
      const info = opts.seedOilByPlaceId[place.id]
      if (info?.grade) {
        const boost = seedOilGradeScore(info.grade)
        score += boost
        if (boost > 0) {
          reasons.push(`Seed Oil Tracker grade ${info.grade} — lower seed-oil risk`)
        } else if (boost < 0) {
          reasons.push(`Seed Oil Tracker grade ${info.grade} — higher seed-oil use`)
        }
      }
    }

    const taste = tasteBoost(place, opts.taste)
    score += taste.points
    reasons.push(...taste.reasons)

    const complete = completeness(place)
    score += complete.points
    reasons.push(...complete.reasons)

    const providerQuality = providerQualityBoost(place)
    score += providerQuality.points
    reasons.push(...providerQuality.reasons)

    const distanceKm = haversineKm(opts.center, { lat: place.lat, lon: place.lon })
    score += Math.max(0, 12 - distanceKm * 1.5)
    if (distanceKm < 1.5) reasons.push('Close to your selected area')

    // Unique-ish reasons, max 4
    const uniq = Array.from(new Set(reasons)).slice(0, 4)
    if (!uniq.length) uniq.push('Mapped local spot that matched your search area')

    return {
      ...place,
      score,
      ratingAdjustment: providerQuality.points,
      reasons: uniq,
      distanceKm,
    }
  })

  // One branch per restaurant brand; the best-ranked (usually nearest) one stays.
  return uniqueBrands(ranked.sort((a, b) => b.score - a.score)).slice(0, limit)
}

export function isProbablyOpenNow(openingHours?: string, now = new Date()): boolean | null {
  if (!openingHours) return null
  // Very light heuristic: "24/7"
  if (/24\/7/i.test(openingHours)) return true
  // Mo-Su 11:00-22:00 style — parse simple single range
  const m = openingHours.match(
    /(?:Mo|Tu|We|Th|Fr|Sa|Su)[-,]?(?:Mo|Tu|We|Th|Fr|Sa|Su)?\s+(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})/i,
  )
  if (!m) return null
  const open = Number(m[1]) * 60 + Number(m[2])
  const close = Number(m[3]) * 60 + Number(m[4])
  const mins = now.getHours() * 60 + now.getMinutes()
  if (close < open) return mins >= open || mins <= close
  return mins >= open && mins <= close
}
