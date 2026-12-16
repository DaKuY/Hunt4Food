import { proxyGet, shareableCoordinate } from './ratingsProxy'
import { phoneCacheTtl, readCache, utcDayKey, writeCache } from './storage'
import { seedSourceRating } from './ratings'
import { googlePriceLevel, yelpPriceLevel } from './priceRange'
import {
  discoverHealthyCandidates,
  discoverWider,
  EXPAND_RADII_METERS,
  FOCUS_DISCOVERY_TERMS,
  HEALTHY_EXPAND_GROUPS,
  mergeProviderCandidates,
  type ProviderCandidate,
} from './providerDiscovery'
import { rankRestaurants } from './rank'
import {
  assignHealthyLane,
  evidenceLine,
  extractHealthySignals,
  hasPrimaryHealthyEvidence,
  healthyInstantBoost,
  healthyQualityTier,
  healthySignalScore,
  healthyCategoryReason,
  isHealthyMatch,
  isIndulgentOnly,
  isPrimarilyFocus,
  isFastServe,
  isQuickService,
  matchesHealthyFocus,
  matchKnownChain,
  mergeSignals,
  isJapaneseOrAsian,
  isSmoothieShop,
  isCleanJuiceBar,
  uniqueBrands,
} from './healthySignals'
import type {
  CitySelection,
  CuisineId,
  DietaryId,
  HealthyFocusId,
  HealthyLane,
  LatLng,
  RankedRestaurant,
  Restaurant,
  TasteProfile,
} from './types'

export type HealthyDiscoverPlace = {
  id: string
  name: string
  lat: number | null
  lon: number | null
  address?: string
  rating?: number | null
  reviewCount?: number | null
  price?: string | null
  priceLevel?: string | null
  url?: string | null
  categories?: string[]
  phone?: string | null
  editorialSummary?: string
  lane?: HealthyLane | null
  source?: 'yelp' | 'google'
}

export type HealthySnippet = {
  text?: string
  url?: string | null
  source?: 'opentable' | 'google_snippet' | 'yelp_review' | 'tripadvisor'
}

export type HealthyDiscoverResponse = {
  places?: HealthyDiscoverPlace[]
  snippets?: HealthySnippet[]
  error?: string
}

export type HealthyReviewsResponse = {
  reviews?: Record<string, Array<{ text?: string; url?: string | null; rating?: number | null }>>
  error?: string
}

export type HealthySearchProgress = {
  status: string
  places?: RankedRestaurant[]
}

const SEARCH_BUDGET_MS = 25_000
const DISCOVER_TIMEOUT_MS = 20_000
const REVIEWS_TIMEOUT_MS = 20_000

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

function stableHash(input: string): string {
  let hash = 2166136261
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

export function healthySearchCacheKey(
  city: CitySelection,
  selectedCuisines: CuisineId[],
  dietary: DietaryId[],
  keyword: string | undefined,
  taste: TasteProfile,
): string {
  const b = [city.bounds.south, city.bounds.west, city.bounds.north, city.bounds.east]
    .map((n) => n.toFixed(3))
    .join(',')
  const criteria = JSON.stringify({
    cuisines: [...selectedCuisines].sort(),
    dietary: [...dietary].sort(),
    keyword: keyword?.trim().toLowerCase() ?? '',
    loved: taste.loved.map((place) => place.id || place.name.toLowerCase()).sort(),
    skipped: taste.skipped.map((place) => place.id || place.name.toLowerCase()).sort(),
    cuisineWeights: Object.entries(taste.cuisineWeights).sort(([a], [b]) => a.localeCompare(b)),
  })
  return `healthySearch:v6:${utcDayKey()}:${b}:${stableHash(criteria)}`
}

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

function namesSimilar(a: string, b: string): boolean {
  const x = normalizeName(a)
  const y = normalizeName(b)
  if (!x || !y) return false
  if (x === y) return true
  if (x.length >= 5 && y.length >= 5 && (x.includes(y) || y.includes(x))) return true
  return x.slice(0, 8) === y.slice(0, 8)
}

function nearby(a: Restaurant, lat: number | null, lon: number | null): boolean {
  if (lat == null || lon == null) return true
  return haversineKm({ lat: a.lat, lon: a.lon }, { lat, lon }) < 0.35
}

function discoveredToRestaurant(hit: HealthyDiscoverPlace): Restaurant | null {
  if (!hit.name || hit.lat == null || hit.lon == null) return null
  const source = hit.source === 'google' ? 'google' : 'yelp'
  const id = hit.id ? `${source}/${hit.id}` : `${source}/${normalizeName(hit.name)}`
  return {
    id,
    name: hit.name,
    lat: hit.lat,
    lon: hit.lon,
    cuisines: (hit.categories ?? []).map((c) => c.toLowerCase()),
    address: hit.address || undefined,
    phone: hit.phone || undefined,
    website: hit.url || undefined,
    cuisineRaw: hit.categories?.join(', '),
    yelpId: source === 'yelp' ? hit.id : undefined,
  }
}

function seedRatingsFromDiscover(place: Restaurant, cityLabel: string, hit: HealthyDiscoverPlace) {
  if (hit.source === 'google' && (hit.rating != null || hit.url)) {
    seedSourceRating(place, cityLabel, 'google', {
      rating: hit.rating ?? null,
      reviewCount: hit.reviewCount ?? null,
      ...(hit.url ? { url: hit.url } : {}),
      priceLevel: googlePriceLevel(hit.priceLevel),
    })
  }
  if (hit.source === 'yelp' && (hit.rating != null || hit.url)) {
    seedSourceRating(place, cityLabel, 'yelp', {
      rating: hit.rating ?? null,
      reviewCount: hit.reviewCount ?? null,
      ...(hit.url ? { url: hit.url } : {}),
      priceLevel: yelpPriceLevel(hit.price ?? null),
    })
  }
}

function applySnippets(
  places: RankedRestaurant[],
  snippets: HealthySnippet[],
): RankedRestaurant[] {
  if (!snippets.length) return places
  return places.map((place) => {
    const name = place.name.toLowerCase()
    const hits = snippets.filter((s) => {
      const text = `${s.text ?? ''} ${s.url ?? ''}`.toLowerCase()
      return text.includes(name.slice(0, Math.min(name.length, 12))) || text.includes(normalizeName(place.name).slice(0, 8))
    })
    if (!hits.length) return place

    let signals = place.signals ?? []
    for (const snip of hits) {
      const source =
        snip.source === 'opentable'
          ? 'opentable'
          : snip.source === 'tripadvisor'
            ? 'tripadvisor'
            : 'google_snippet'
      signals = mergeSignals(signals, extractHealthySignals(snip.text ?? '', source))
    }
    return {
      ...place,
      signals,
      evidenceQuote: evidenceLine(signals) ?? place.evidenceQuote,
      evidenceText: appendEvidence(place.evidenceText, hits.map((snip) => snip.text ?? '').join(' \n ')),
    }
  })
}

/** Keep listing, snippet and review text (capped) for evidence checks like seed oils or lunch specials. */
function appendEvidence(existing: string | undefined, more: string | undefined): string | undefined {
  if (!more?.trim()) return existing
  return [existing, more].filter(Boolean).join(' \n ').slice(0, 6000)
}

function scoreHealthyPlace(
  place: RankedRestaurant,
  opts: { selectedCuisines: CuisineId[]; keyword?: string },
): RankedRestaurant {
  const boost = healthyInstantBoost(place)
  const signals = mergeSignals(place.signals ?? [], boost.signals)
  const identityBoost = Math.max(0, boost.points - healthySignalScore(boost.signals))
  const baseScore = place.baseScore ?? place.score
  let score = baseScore + healthySignalScore(signals) + identityBoost
  const reasons = [...place.reasons, ...boost.reasons]

  if (hasPrimaryHealthyEvidence(signals)) {
    score += 10
    reasons.unshift(
      `Prioritized for clean-food evidence: ${signals
        .filter((signal) => ['grass_fed', 'pasture_raised', 'no_seed_oils', 'avocado_oil', 'organic', 'wild_caught', 'locally_sourced'].includes(signal.id))
        .map((signal) => signal.label.toLowerCase())
        .slice(0, 3)
        .join(', ')}`,
    )
  } else if (!matchKnownChain(place)) {
    // Known chains already lead with "Known clean-food restaurant like …".
    const categoryReason = healthyCategoryReason(place, signals)
    if (categoryReason) {
      score += 6
      reasons.unshift(categoryReason)
    }
  }

  if (isJapaneseOrAsian(place) && !isSmoothieShop(place)) {
    score += 10
  }
  // Smoothie and juice counters sink below every real meal unless Smoothies was asked for.
  if (isSmoothieShop(place) && !opts.selectedCuisines.includes('smoothie')) {
    score -= 30
  }

  if (opts.selectedCuisines.includes('salmon') && signals.some((s) => s.id === 'salmon')) {
    score += 12
    reasons.push('Matches your Salmon pick')
  }
  if (opts.selectedCuisines.includes('smoothie') && (boost.lane === 'smoothie' || signals.some((s) => s.id === 'smoothie'))) {
    score += 8
    reasons.push('Matches your Smoothie pick')
  }
  if (opts.keyword?.trim()) {
    const kw = opts.keyword.trim().toLowerCase()
    if (`${place.name} ${place.cuisines.join(' ')}`.toLowerCase().includes(kw)) score += 10
  }

  const lane = place.lane ?? assignHealthyLane(place, signals, boost.lane)
  const uniq = Array.from(new Set(reasons)).slice(0, 4)
  return {
    ...place,
    baseScore,
    score,
    reasons: uniq.length ? uniq : ['Healthy match for this area'],
    lane,
    signals,
    evidenceQuote: evidenceLine(signals) ?? place.evidenceQuote,
  }
}

/**
 * Only real healthy matches (see healthyQualityTier), narrowed to the chosen
 * focus when there is one. Best-first by quality tier, then score, while keeping the list varied:
 * one location per healthy chain, at most half the list from one lane
 * (clean cooking / smoothies / salmon-steak-chicken) and about a third from smoothies. Anything deferred by
 * those rules still fills remaining slots, in order.
 */
const NEXT_BEST_BELOW = 5
const NEXT_BEST_FILL_TO = 6
/**
 * "Healthy & clean" (no focus picked) keeps up to two clean juice bars, one per brand, at the 4th
 * and 8th places, so a full list of restaurants never pushes Pure Green out (2026-12-14).
 */
const CLEAN_JUICE_SLOTS = 2
const CLEAN_JUICE_POSITIONS = [3, 7]

export function pickHealthyLanes(
  ranked: RankedRestaurant[],
  limit = 10,
  excludeIds?: Iterable<string>,
  focus: HealthyFocusId[] = [],
  prefs: HealthyPrefs = {},
): RankedRestaurant[] {
  const exclude = excludeIds ? new Set(excludeIds) : new Set<string>()
  const avoid = prefs.avoid ?? []
  // Re-ranking an already shown list: earlier next-best labels are decided again here.
  ranked = ranked.map((place) =>
    place.nextBest ? { ...place, nextBest: undefined, reasons: place.reasons.filter((r) => !r.startsWith('Next best')) } : place,
  )
  // Never two branches of one restaurant (2026-11-29: Salata and CAVA each showed twice):
  // keep the nearest branch; the others are never used, not even to fill the list.
  ranked = uniqueBrands(ranked)
  const ordered = ranked
    .filter((place) => !exclude.has(place.id))
    .filter((place) => isHealthyMatch(place, place.signals ?? []))
    .filter((place) => !focus.length || focus.some((f) => matchesHealthyFocus(place, place.signals ?? [], f)))
    .filter((place) => !avoid.some((f) => isPrimarilyFocus(place, f)))
    // Sit-down restaurants only: no fast food, CAVA-style counters or smoothie shops, unless
    // "fast" / "quick" was asked, or Smoothies was picked (smoothie shops only).
    .filter((place) => allowsFastServe(place, focus, prefs) || !isFastServe(place))
    .sort((a, b) => {
      // "Fast" / "quick": counter-service spots first, sit-down places after.
      // A smoothie-only shop is a drink, not lunch: after counter-service food spots.
      if (prefs.quick) {
        const quickDiff = quickRank(a) - quickRank(b)
        if (quickDiff !== 0) return quickDiff
      }
      const tierDiff = healthyQualityTier(a, a.signals ?? []) - healthyQualityTier(b, b.signals ?? [])
      if (tierDiff !== 0) return tierDiff
      return b.score - a.score
    })

  // Clean juice bars get places of their own in the default mix; real food fills the rest.
  // Not for "fast lunch": a juice is a drink, not lunch (counter-service food leads there).
  const reserved = focus.length || prefs.quick
    ? []
    : ordered.filter((place) => isCleanJuiceBar(place)).slice(0, Math.min(CLEAN_JUICE_SLOTS, Math.floor(limit / 4)))
  const reservedIds = new Set(reserved.map((place) => place.id))
  const total = limit
  limit -= reserved.length

  const laneCap = Math.max(1, Math.ceil(total / 2))
  // Plain "healthy" is food: True Food Kitchen–style, salmon, grass-fed, steak, Japanese.
  // Smoothie shops never take a slot from real food: they wait until every food option
  // (and the next-best kitchens) is used, unless Smoothies was picked.
  const smoothieCap = focus.includes('smoothie') ? laneCap : 0
  const capFor = (lane: string) => (lane === 'smoothie' ? smoothieCap : laneCap)
  const picked: RankedRestaurant[] = []
  const deferred: RankedRestaurant[] = []
  const repeats: RankedRestaurant[] = []
  const chainsUsed = new Set<string>()
  const laneCounts = new Map<string, number>()
  for (const place of ordered) {
    if (picked.length >= limit) break
    if (reservedIds.has(place.id)) continue
    const chain = matchKnownChain(place)?.name
    const lane = place.lane ?? 'clean_cooking'
    if (chain && chainsUsed.has(chain)) {
      repeats.push(place)
      continue
    }
    if ((laneCounts.get(lane) ?? 0) >= capFor(lane)) {
      deferred.push(place)
      continue
    }
    if (chain) chainsUsed.add(chain)
    laneCounts.set(lane, (laneCounts.get(lane) ?? 0) + 1)
    picked.push(place)
  }
  // Leftover slots: real food past its lane's cap first, then more locations of a chain,
  // then next-best whole-food kitchens; extra smoothie shops only if the list is still short.
  const isExtraSmoothie = (place: RankedRestaurant) => (place.lane ?? '') === 'smoothie' && !focus.includes('smoothie')
  const extraSmoothies = [...deferred, ...repeats].filter(isExtraSmoothie)
  const extraFood = [...deferred.filter((place) => !isExtraSmoothie(place)), ...repeats.filter((place) => !isExtraSmoothie(place))]
  for (const place of extraFood) {
    if (picked.length >= limit) break
    picked.push(place)
  }
  // Next-best kitchens only when the healthy list is really short (under five), and only up
  // to six places: a full list stays all healthy restaurants (2026-11-29).
  if (picked.length < limit && picked.length + reserved.length < NEXT_BEST_BELOW) {
    const nextBest = nextBestPicks(
      ranked,
      Math.min(limit, NEXT_BEST_FILL_TO - reserved.length) - picked.length,
      new Set([...exclude, ...picked.map((p) => p.id), ...extraSmoothies.map((p) => p.id), ...reservedIds]),
      focus,
      prefs,
    )
    picked.push(...nextBest)
  }
  // Last resort: one location per smoothie chain, clean juice bars before sugary chains.
  const sugary = (place: RankedRestaurant) => (matchKnownChain(place)?.sugary ? 1 : 0)
  const smoothieChains = new Set<string>()
  const smoothieRepeats: RankedRestaurant[] = []
  for (const place of [...extraSmoothies].sort((a, b) => sugary(a) - sugary(b) || b.score - a.score)) {
    if (picked.length >= limit) break
    const chain = matchKnownChain(place)?.name
    if (chain && (smoothieChains.has(chain) || chainsUsed.has(chain))) {
      smoothieRepeats.push(place)
      continue
    }
    if (chain) smoothieChains.add(chain)
    picked.push(place)
  }
  for (const place of smoothieRepeats) {
    if (picked.length >= limit) break
    picked.push(place)
  }
  reserved.forEach((place, i) => picked.splice(Math.min(CLEAN_JUICE_POSITIONS[i] ?? picked.length, picked.length), 0, place))
  return picked
}

/**
 * Pizza, burgers, wings, fried chicken, hot dogs, buffets, bars and dessert never fill a
 * healthy list, even as a next-best pick.
 */
const NEVER_NEXT_BEST =
  /\b(pizza|pizzeria|burgers?|hamburger|fried[_ ]chicken|chicken[_ ]wings?|wings|hot[_ ]?dogs?|buffet|sports[_ ]bar|pub|bar|tavern|brewery|beer|donuts?|doughnuts?|fries|cajun|barbecue|bbq|chicken[_ ]tenders?|chicken[_ ]fingers?|cheesecake|chili ?s|applebee ?s|tgi friday ?s|olive garden|ihop|denny ?s|cracker barrel|golden corral|hooters|twin peaks|buffalo wild|waffle house|red robin|outback)\b/
/** Menus that usually have a grilled protein, fish, vegetables or rice to order around. */
const WHOLE_FOOD_FRIENDLY =
  /\b(mediterranean|greek|lebanese|persian|turkish|middle[_ ]eastern|israeli|kebab|falafel|poke|sushi|japanese|vietnamese|pho|thai|korean|peruvian|indian|nepalese|ethiopian|seafood|fish|new[_ ]american|bistro|brunch|breakfast|mexican|latin|spanish|tapas|italian|french|hawaiian|asian|fusion|rotisserie|grill)\b/

function nextBestReason(place: RankedRestaurant, healthyOutsideFocus: boolean): string {
  if (healthyOutsideFocus) return 'Next best: a healthy pick, just not your exact choice'
  const blob = `${place.cuisines.join(' ')} ${place.cuisineRaw ?? ''}`.toLowerCase()
  const kind = WHOLE_FOOD_FRIENDLY.exec(blob)?.[1]?.replace(/_/g, ' ')
  return kind
    ? `Next best: ${kind} — order grilled protein and vegetables; ask what they cook with`
    : 'Next best nearby — ask for grilled options and what oil they cook with'
}

/**
 * When the healthy list comes up short, fill it with the next best options instead of
 * leaving it nearly empty: healthy places outside the chosen focus first, then whole-food
 * friendly restaurants, best rated first. Each is marked nextBest.
 */
function allowsFastServe(place: RankedRestaurant, focus: HealthyFocusId[], prefs: HealthyPrefs): boolean {
  return (
    Boolean(prefs.quick) ||
    (focus.includes('smoothie') && isSmoothieShop(place)) ||
    // "Healthy & clean": clean juice bars like Pure Green are in; CAVA-style counters stay out.
    (!focus.length && isCleanJuiceBar(place))
  )
}

function nextBestPicks(
  ranked: RankedRestaurant[],
  slots: number,
  exclude: Set<string>,
  focus: HealthyFocusId[],
  prefs: HealthyPrefs,
): RankedRestaurant[] {
  if (slots <= 0) return []
  const avoid = prefs.avoid ?? []
  const candidates = ranked.filter(
    (place) =>
      !exclude.has(place.id) &&
      !avoid.some((f) => isPrimarilyFocus(place, f)) &&
      !isIndulgentOnly(place) &&
      (allowsFastServe(place, focus, prefs) || !isFastServe(place)),
  )
  const outsideFocus = focus.length ? candidates.filter((place) => isHealthyMatch(place, place.signals ?? [])) : []
  const outsideIds = new Set(outsideFocus.map((place) => place.id))
  const friendly = candidates
    .filter((place) => !outsideIds.has(place.id) && !isHealthyMatch(place, place.signals ?? []))
    .filter((place) => place.amenity !== 'fast_food' && place.amenity !== 'ice_cream')
    .filter((place) => !NEVER_NEXT_BEST.test(`${place.name} ${place.cuisines.join(' ')} ${place.cuisineRaw ?? ''}`.toLowerCase()))
    .sort((a, b) => {
      const blobA = `${a.cuisines.join(' ')} ${a.cuisineRaw ?? ''}`.toLowerCase()
      const blobB = `${b.cuisines.join(' ')} ${b.cuisineRaw ?? ''}`.toLowerCase()
      const friendlyDiff = Number(WHOLE_FOOD_FRIENDLY.test(blobB)) - Number(WHOLE_FOOD_FRIENDLY.test(blobA))
      return friendlyDiff || b.score - a.score
    })
  const chainsUsed = new Set<string>()
  const out: RankedRestaurant[] = []
  for (const place of [...outsideFocus, ...friendly]) {
    if (out.length >= slots) break
    const chain = matchKnownChain(place)?.name
    if (chain && chainsUsed.has(chain)) continue
    if (chain) chainsUsed.add(chain)
    const reason = nextBestReason(place, outsideIds.has(place.id))
    out.push({
      ...place,
      nextBest: true,
      reasons: [reason, ...place.reasons.filter((r) => !r.startsWith('Next best'))].slice(0, 4),
    })
  }
  return out
}

/** 0: counter-service food, 1: smoothie/juice-only counter, 2: sit-down. */
function quickRank(place: RankedRestaurant): number {
  if (!isQuickService(place)) return 2
  const drinksOnly = isPrimarilyFocus(place, 'smoothie') && !/\b(sandwich|wraps?|bowls?|salad|cafe)\b/.test(`${place.name} ${place.cuisines.join(' ')} ${place.cuisineRaw ?? ''}`.toLowerCase())
  return drinksOnly ? 1 : 0
}

/** From a typed search: "no smoothies" (avoid) and "fast lunch" (quick). */
export type HealthyPrefs = { avoid?: HealthyFocusId[]; quick?: boolean }

async function fetchHealthyDiscover(
  city: CitySelection,
  radiusMeters?: number,
): Promise<HealthyDiscoverResponse> {
  return proxyGet<HealthyDiscoverResponse>(
    {
      source: 'healthyDiscover',
      // v2 (2026-12-14) adds the clean juice bar search; a new URL skips day-old shared answers.
      v: '2',
      city: city.label,
      lat: shareableCoordinate(city.center.lat),
      lon: shareableCoordinate(city.center.lon),
      ...(radiusMeters ? { radius: String(radiusMeters) } : {}),
    },
    DISCOVER_TIMEOUT_MS,
  )
}

async function fetchHealthyReviews(
  places: RankedRestaurant[],
  cityLabel: string,
): Promise<HealthyReviewsResponse> {
  const withYelp = places.filter((p) => p.yelpId).slice(0, 12)
  if (!withYelp.length) return { reviews: {} }
  return proxyGet<HealthyReviewsResponse>(
    {
      source: 'healthyReviews',
      city: cityLabel,
      ids: withYelp.map((p) => p.yelpId).join(','),
      names: withYelp.map((p) => p.name.replace(/\|/g, ' ')).join('|'),
    },
    REVIEWS_TIMEOUT_MS,
  )
}

function mergeDiscoverIntoPool(
  osm: Restaurant[],
  discovered: HealthyDiscoverPlace[],
  cityLabel: string,
): Restaurant[] {
  const pool = [...osm]
  for (const hit of discovered) {
    const match = pool.find((p) => namesSimilar(p.name, hit.name) && nearby(p, hit.lat, hit.lon))
    if (match) {
      if (hit.source === 'yelp' && hit.id) match.yelpId = hit.id
      if (!match.address && hit.address) match.address = hit.address
      if (!match.phone && hit.phone) match.phone = hit.phone
      if (!match.website && hit.url) match.website = hit.url
      seedRatingsFromDiscover(match, cityLabel, hit)
      continue
    }
    const created = discoveredToRestaurant(hit)
    if (!created) continue
    seedRatingsFromDiscover(created, cityLabel, hit)
    pool.push(created)
  }
  return pool
}

function attachDiscoverMeta(
  ranked: RankedRestaurant[],
  discovered: HealthyDiscoverPlace[],
): RankedRestaurant[] {
  return ranked.map((place) => {
    const hit = discovered.find((d) => namesSimilar(d.name, place.name))
    const extraText = [hit?.editorialSummary, hit?.categories?.join(' ')].filter(Boolean).join(' ')
    let signals = place.signals ?? []
    if (extraText) signals = mergeSignals(signals, extractHealthySignals(extraText, 'listing'))
    const evidenceText = appendEvidence(place.evidenceText, hit?.editorialSummary)
    const hint = hit?.lane ?? place.lane
    const lane = assignHealthyLane(place, signals, hint)
    if (hit?.source === 'yelp' && hit.id && !place.yelpId) {
      return { ...place, yelpId: hit.id, lane, signals, evidenceText, sourceKind: place.id.startsWith('yelp/') ? 'yelp' : place.sourceKind }
    }
    return { ...place, lane, signals, evidenceText }
  })
}

function applyReviews(
  places: RankedRestaurant[],
  reviews: HealthyReviewsResponse['reviews'],
): RankedRestaurant[] {
  if (!reviews) return places
  return places.map((place) => {
    const key = place.yelpId
    const list = key ? reviews[key] : undefined
    if (!list?.length) return place
    let signals = place.signals ?? []
    for (const rev of list) {
      signals = mergeSignals(signals, extractHealthySignals(rev.text ?? '', 'yelp_review'))
    }
    return {
      ...place,
      signals,
      evidenceQuote: evidenceLine(signals) ?? place.evidenceQuote,
      evidenceText: appendEvidence(place.evidenceText, list.map((rev) => rev.text ?? '').join(' \n ')),
      reasons: Array.from(
        new Set([
          ...(signals.length
            ? [`Review mentions ${signals.map((s) => s.label.toLowerCase()).slice(0, 3).join(', ')}`]
            : []),
          ...place.reasons,
        ]),
      ).slice(0, 4),
    }
  })
}

/**
 * Read recent Yelp reviews for these places (through the ratings proxy) and
 * attach what they say about cooking fats. Used for "no seed oils" searches
 * outside healthy mode, which otherwise never read reviews. Best-effort: on any
 * failure the places come back unchanged.
 */
export async function mineReviewEvidence(
  places: RankedRestaurant[],
  cityLabel: string,
): Promise<RankedRestaurant[]> {
  if (!places.some((p) => p.yelpId)) return places
  try {
    const data = await fetchHealthyReviews(places, cityLabel)
    return applyReviews(places, data.reviews)
  } catch {
    return places
  }
}

export function attachSeedOilSignals(
  places: RankedRestaurant[],
  seedOilByPlaceId: Record<string, { grade?: string | null; cookingOil?: string | null }>,
): RankedRestaurant[] {
  return places.map((place) => {
    const info = seedOilByPlaceId[place.id]
    if (!info) return place
    const incoming = extractHealthySignals(info.cookingOil ?? '', 'seed_oil')
    if (!incoming.length) return place
    const signals = mergeSignals(place.signals ?? [], incoming)
    return { ...place, signals, evidenceQuote: evidenceLine(signals) ?? place.evidenceQuote }
  })
}

function rankHealthyPool(
  pool: Restaurant[],
  opts: {
    center: LatLng
    selectedCuisines: CuisineId[]
    dietary: DietaryId[]
    keyword?: string
    taste: TasteProfile
  },
  discovered: HealthyDiscoverPlace[] = [],
  snippets: HealthySnippet[] = [],
): RankedRestaurant[] {
  const base = rankRestaurants(pool, {
    center: opts.center,
    selectedCuisines: opts.selectedCuisines,
    dietary: opts.dietary,
    keyword: opts.keyword,
    taste: opts.taste,
    limit: pool.length,
  }).map((p) => {
    const instant = healthyInstantBoost(p)
    return {
      ...p,
      baseScore: p.score,
      reasons: Array.from(new Set([...instant.reasons, ...p.reasons])).slice(0, 4),
      lane: instant.lane,
      signals: instant.signals,
      evidenceQuote: evidenceLine(instant.signals),
      yelpId: p.yelpId,
      sourceKind: p.id.startsWith('yelp/') ? 'yelp' : p.id.startsWith('google/') ? 'google' : 'osm',
    } satisfies RankedRestaurant
  })
  const withMeta = attachDiscoverMeta(base, discovered)
  const withSnips = applySnippets(withMeta, snippets)
  return withSnips.map((p) => scoreHealthyPlace(p, opts))
}

/**
 * The search phrase ("Tropical Smoothie Cafe", "grass fed steak") is not
 * evidence about the place, so keep it out of the categories that signals read.
 */
function mergeHealthyProviders(
  pool: Restaurant[],
  providers: ProviderCandidate[],
  cityLabel: string,
): Restaurant[] {
  if (!providers.length) return pool
  return mergeProviderCandidates(
    pool,
    providers.map((candidate) => ({ ...candidate, matchedTerm: '' })),
    cityLabel,
  )
}

export async function runHealthyHunt(opts: {
  city: CitySelection
  selectedCuisines: CuisineId[]
  dietary: DietaryId[]
  keyword?: string
  taste: TasteProfile
  osmPlaces: Restaurant[]
  /** Separate cache entry for a fallback run (e.g. 'osm' when OpenStreetMap was added). */
  variant?: string
  /** Narrow the shown list; the cached pool stays complete so focus can change without a new hunt. */
  focus?: HealthyFocusId[]
  /** "no smoothies", "fast lunch": applied to the shown list like focus. */
  prefs?: HealthyPrefs
  /** Extra provider searches, e.g. "healthy lunch special". */
  extraDiscoveryTerms?: string[]
  signal?: AbortSignal
  onProgress?: (update: HealthySearchProgress) => void
}): Promise<{ displayed: RankedRestaurant[]; pool: RankedRestaurant[] }> {
  const focus = opts.focus ?? []
  const prefs = opts.prefs ?? {}
  const key = healthySearchCacheKey(
    opts.city,
    opts.selectedCuisines,
    opts.dietary,
    // Focus changes which Google / Yelp searches run, so it is part of the cached hunt.
    [opts.keyword, ...(opts.extraDiscoveryTerms ?? []), ...focus.map((f) => `focus:${f}`), opts.variant && `variant:${opts.variant}`]
      .filter(Boolean)
      .join(' | '),
    opts.taste,
  )
  const cached = readCache<{ displayed: RankedRestaurant[]; pool: RankedRestaurant[] }>(key)
  if (cached?.pool?.length) {
    const displayed = pickHealthyLanes(cached.pool, 10, undefined, focus, prefs)
    opts.onProgress?.({ status: 'Loaded saved healthy search for today.', places: displayed })
    return { displayed, pool: cached.pool }
  }

  const deadline = Date.now() + SEARCH_BUDGET_MS
  const remaining = () => deadline - Date.now()
  const dietary: DietaryId[] = Array.from(new Set([...opts.dietary, 'grass_fed', 'no_seed_oils']))
  const rankOpts = {
    center: opts.city.center,
    selectedCuisines: opts.selectedCuisines,
    dietary,
    keyword: opts.keyword,
    taste: opts.taste,
  }

  let pool = opts.osmPlaces
  let ranked = rankHealthyPool(pool, rankOpts)
  let displayed = pickHealthyLanes(ranked, 10, undefined, focus, prefs)
  opts.onProgress?.({
    status: 'Looking first for clean-food evidence such as grass-fed, pasture-raised, organic, and clean oils…',
    places: displayed,
  })

  let discovered: HealthyDiscoverPlace[] = []
  let snippets: HealthySnippet[] = []

  if (remaining() > 1500 && !opts.signal?.aborted) {
    // Name searches (True Food Kitchen, Tropical Smoothie Cafe, grass-fed steak…)
    // run alongside the review-mining proxy; either can fail independently.
    const providerPromise = discoverHealthyCandidates(opts.city, opts.signal, opts.extraDiscoveryTerms, {
      focus,
      keyword: opts.keyword,
      dietary: opts.dietary,
    }).catch(
      () => [] as ProviderCandidate[],
    )
    try {
      const [data, providers] = await Promise.all([fetchHealthyDiscover(opts.city), providerPromise])
      if (!opts.signal?.aborted) {
        discovered = data.places ?? []
        snippets = data.snippets ?? []
        pool = mergeHealthyProviders(pool, providers, opts.city.label)
        pool = mergeDiscoverIntoPool(pool, discovered, opts.city.label)
        ranked = rankHealthyPool(pool, rankOpts, discovered, snippets)
        displayed = pickHealthyLanes(ranked, 10, undefined, focus, prefs)
        opts.onProgress?.({
          status:
            'Checking True Food Kitchen–style spots, smoothie cafés, and reviews for grass-fed, no seed oils, avocado oil, then salmon and steak…',
          places: displayed,
        })
      }
    } catch {
      const providers = await providerPromise
      if (!opts.signal?.aborted && providers.length) {
        pool = mergeHealthyProviders(pool, providers, opts.city.label)
        ranked = rankHealthyPool(pool, rankOpts)
        displayed = pickHealthyLanes(ranked, 10, undefined, focus, prefs)
      }
      opts.onProgress?.({
        status: 'Review search is limited right now — showing the best non-fast-food healthy matches.',
        places: displayed,
      })
    }
  }

  if (remaining() > 2000 && !opts.signal?.aborted && displayed.some((p) => p.yelpId)) {
    try {
      const data = await fetchHealthyReviews(displayed, opts.city.label)
      if (!opts.signal?.aborted) {
        ranked = applyReviews(ranked, data.reviews)
        ranked = ranked.map((p) => scoreHealthyPlace(p, rankOpts))
        displayed = pickHealthyLanes(ranked, 10, undefined, focus, prefs)
      }
    } catch {
      // keep discover-only evidence
    }
  }

  const result = { displayed, pool: ranked }
  writeCache(key, result, phoneCacheTtl())
  opts.onProgress?.({
    status:
      'Clean-food signals come from public listings and reviews; when none are found, Hunt4Food falls back to quality whole-food restaurants.',
    places: displayed,
  })
  return result
}

/**
 * "Find more" when the healthy list has run thin: search again a little wider (about 15, then
 * 20, then 25 miles) with fresh phrases on Google and Yelp, plus the review proxy's Yelp,
 * OpenTable and TripAdvisor discovery at that radius. Places already ranked keep their
 * review evidence; only new ones are scored. Returns the grown pool.
 */
export async function expandHealthyHunt(opts: {
  city: CitySelection
  pool: RankedRestaurant[]
  round: number
  selectedCuisines: CuisineId[]
  dietary: DietaryId[]
  keyword?: string
  taste: TasteProfile
  focus?: HealthyFocusId[]
  signal?: AbortSignal
}): Promise<{ pool: RankedRestaurant[]; added: number; radiusMeters: number }> {
  const index = Math.max(0, Math.min(opts.round - 1, EXPAND_RADII_METERS.length - 1))
  const radiusMeters = EXPAND_RADII_METERS[index]!
  const focusTerms = (opts.focus ?? []).flatMap((focus) => FOCUS_DISCOVERY_TERMS[focus])
  const groups = [
    ...(focusTerms.length ? [focusTerms.slice(0, 3)] : []),
    HEALTHY_EXPAND_GROUPS[index % HEALTHY_EXPAND_GROUPS.length]!,
  ]
  const [providers, discovered] = await Promise.all([
    discoverWider(opts.city, groups, radiusMeters, opts.signal),
    fetchHealthyDiscover(opts.city, radiusMeters).catch(() => ({ places: [], snippets: [] }) as HealthyDiscoverResponse),
  ])
  const known = new Set(opts.pool.map((place) => place.id))
  let grown = mergeHealthyProviders(opts.pool, providers, opts.city.label)
  grown = mergeDiscoverIntoPool(grown, discovered.places ?? [], opts.city.label)
  const fresh = grown.filter((place) => !known.has(place.id))
  if (!fresh.length) return { pool: opts.pool, added: 0, radiusMeters }
  const dietary: DietaryId[] = Array.from(new Set([...opts.dietary, 'grass_fed', 'no_seed_oils']))
  const ranked = rankHealthyPool(
    fresh,
    { center: opts.city.center, selectedCuisines: opts.selectedCuisines, dietary, keyword: opts.keyword, taste: opts.taste },
    discovered.places ?? [],
    discovered.snippets ?? [],
  )
  return { pool: [...opts.pool, ...ranked], added: ranked.length, radiusMeters }
}
