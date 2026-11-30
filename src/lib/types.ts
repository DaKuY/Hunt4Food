export type LatLng = {
  lat: number
  lon: number
}

export type MapBounds = {
  south: number
  west: number
  north: number
  east: number
}

export type CitySelection = {
  label: string
  center: LatLng
  bounds: MapBounds
  source: 'search' | 'map'
}

export type CuisineId =
  | 'salmon'
  | 'steak'
  | 'salad'
  | 'smoothie'
  | 'burger'
  | 'tacos'
  | 'ramen'
  | 'bowl'
  | 'coffee'
  | 'seafood'
  | 'indian'
  | 'chinese'
  | 'japanese'
  | 'italian'
  | 'healthy'
  | 'mexican'
  | 'thai'
  | 'korean'
  | 'mediterranean'
  | 'american'
  | 'pizza'
  | 'sushi'
  | 'vegan'
  | 'bbq'

export type DietaryId =
  | 'vegetarian'
  | 'vegan'
  | 'gluten_free'
  | 'halal'
  | 'grass_fed'
  | 'no_seed_oils'

export type Restaurant = {
  id: string
  name: string
  lat: number
  lon: number
  cuisines: string[]
  address?: string
  phone?: string
  website?: string
  openingHours?: string
  vegetarian?: string
  vegan?: string
  glutenFree?: string
  halal?: string
  amenity?: string
  cuisineRaw?: string
  yelpId?: string
  discoveryTerms?: string[]
  providerRating?: number
  providerReviewCount?: number
  /** Google's editorial summary of the place; read for healthy evidence. */
  description?: string
  /** Google weekly hours: open / closed is worked out when shown (see placeDetails.openStatus). */
  hours?: import('./placeDetails').WeeklyHours
  /** Reservations, outdoor seating, kids, brunch / dinner, when a source says so. */
  features?: import('./placeDetails').PlaceFeatures
  /** The place's Google Maps listing (directions, booking through Google's partners). */
  mapsUrl?: string
}

export type HealthyLane = 'clean_cooking' | 'smoothie' | 'protein'

/** What kind of healthy the user wants. None selected means all of them. */
export type HealthyFocusId = 'clean' | 'smoothie' | 'steak' | 'seafood' | 'asian' | 'plant'

export type HealthySignalId =
  | 'grass_fed'
  | 'pasture_raised'
  | 'no_seed_oils'
  | 'avocado_oil'
  | 'tallow'
  | 'butter'
  | 'organic'
  | 'wild_caught'
  | 'locally_sourced'
  | 'salmon'
  | 'steak'
  | 'chicken_breast'
  | 'smoothie'

export type HealthySignalSource =
  | 'yelp_review'
  | 'google_snippet'
  | 'opentable'
  | 'tripadvisor'
  | 'seed_oil'
  | 'listing'

export type HealthySignal = {
  id: HealthySignalId
  label: string
  source: HealthySignalSource
  quote?: string
}

export type RankedRestaurant = Restaurant & {
  score: number
  baseScore?: number
  seedOilAdjustment?: number
  ratingAdjustment?: number
  reasons: string[]
  distanceKm: number
  lane?: HealthyLane
  signals?: HealthySignal[]
  evidenceQuote?: string
  /** Raw review text kept (truncated) so a seed-oil check can spot "fried in canola oil". */
  evidenceText?: string
  yelpId?: string
  sourceKind?: 'osm' | 'yelp' | 'google'
  /**
   * Shown because the healthy list came up short: a healthy pick outside the chosen focus,
   * or a solid whole-food-friendly restaurant without clean-food evidence. Never pizza,
   * burgers, fried chicken, fast food, bars or dessert.
   */
  nextBest?: boolean
}

export type TastePlace = {
  id: string
  name: string
  city?: string
  cuisines: string[]
  rating: number
  vibeTags: string[]
  note?: string
  savedAt: string
}

export type TasteProfile = {
  version: 1
  loved: TastePlace[]
  skipped: TastePlace[]
  cuisineWeights: Record<string, number>
  dietaryPrefs: DietaryId[]
  vibeWeights: Record<string, number>
}

export type SearchParams = {
  cityLabel: string
  lat: number
  lon: number
  south: number
  west: number
  north: number
  east: number
  cuisines: CuisineId[]
  dietary: DietaryId[]
  keyword?: string
}
