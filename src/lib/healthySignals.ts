import type {
  HealthyFocusId,
  HealthyLane,
  HealthySignal,
  HealthySignalId,
  HealthySignalSource,
  Restaurant,
} from './types'

export const HEALTHY_LANE_LABELS: Record<HealthyLane, string> = {
  clean_cooking: 'Clean cooking',
  smoothie: 'Smoothie shops',
  protein: 'Salmon, steak & chicken',
}

export const HEALTHY_SIGNAL_DEFS: Array<{
  id: HealthySignalId
  label: string
  patterns: RegExp[]
}> = [
  { id: 'grass_fed', label: 'Grass-fed', patterns: [/grass[-\s]?fed/i, /100%\s+grass[-\s]?fed/i] },
  {
    id: 'pasture_raised',
    label: 'Pasture-raised',
    patterns: [/pasture[-\s]?raised/i, /pastured\s+(chicken|eggs?|meat)/i, /regenerative\s+(beef|meat|farm)/i],
  },
  {
    id: 'no_seed_oils',
    label: 'No seed oils',
    patterns: [
      /no seed oils?/i,
      /seed[-\s]?oil[-\s]?free/i,
      /doesn'?t use seed oil/i,
      /without seed oils?/i,
      /zero seed oils?/i,
    ],
  },
  { id: 'avocado_oil', label: 'Avocado oil', patterns: [/avocado oil/i] },
  {
    id: 'tallow',
    label: 'Tallow or lard',
    // Traditional Mexican kitchens often cook with lard (manteca).
    patterns: [/beef tallow/i, /\btallow\b/i, /\blard\b/i, /\bmanteca\b/i, /duck fat/i],
  },
  {
    id: 'butter',
    label: 'Cooks with butter',
    patterns: [/cooked? in butter/i, /grass[-\s]?fed butter/i, /\bghee\b/i, /clarified butter/i],
  },
  {
    id: 'organic',
    label: 'Organic ingredients',
    patterns: [/\borganic\b/i, /certified organic/i, /organic ingredients?/i, /organic produce/i],
  },
  {
    id: 'wild_caught',
    label: 'Wild-caught seafood',
    patterns: [/wild[-\s]?caught/i, /wild salmon/i, /sustainably caught/i, /sustainable seafood/i],
  },
  {
    id: 'locally_sourced',
    label: 'Locally sourced',
    patterns: [/locally sourced/i, /local farms?/i, /farm[-\s]?to[-\s]?table/i, /seasonal ingredients?/i],
  },
  { id: 'salmon', label: 'Salmon', patterns: [/\bsalmon\b/i] },
  {
    id: 'steak',
    label: 'Steak',
    // Leading \b keeps "cheesesteak" out; steak_house is the OSM cuisine tag.
    patterns: [/\bsteak(?:s|house|_house)?\b/i, /\bfilet mignon\b/i, /\brib[-\s]?eye\b/i, /\bsirloin\b/i, /\bnew york strip\b/i],
  },
  { id: 'chicken_breast', label: 'Chicken breast', patterns: [/chicken breast/i, /grilled chicken/i] },
  {
    id: 'smoothie',
    label: 'Smoothies',
    patterns: [/smoothie/i, /açaí/i, /acai/i, /cold[-\s]?pressed/i],
  },
]

export type KnownHealthyChain = {
  name: string
  lane: HealthyLane
  aliases: string[]
  /**
   * Sugar-forward smoothie chains (fruit juice bases, sherbet, added sugar). Still healthy picks,
   * but ranked with ordinary smoothie shops, after clean juice bars like Pure Green.
   */
  sugary?: boolean
  /**
   * Order-at-the-counter (fast casual): CAVA, Sweetgreen, Salata… Left out of healthy results
   * (2026-11-29: "no cheap fast food like CAVA"). True Food Kitchen and Flower Child stay.
   */
  counter?: boolean
}

export const KNOWN_HEALTHY_CHAINS: KnownHealthyChain[] = [
  { name: 'True Food Kitchen', lane: 'clean_cooking', aliases: ['true food'] },
  { name: 'Flower Child', lane: 'clean_cooking', aliases: ['flower child'] },
  { name: 'Sweetgreen', lane: 'clean_cooking', aliases: ['sweetgreen', 'sweet green'], counter: true },
  { name: 'Cava', lane: 'clean_cooking', aliases: ['cava'], counter: true },
  { name: 'Chopt', lane: 'clean_cooking', aliases: ['chopt'], counter: true },
  { name: 'Tender Greens', lane: 'clean_cooking', aliases: ['tender greens'], counter: true },
  { name: 'Just Salad', lane: 'clean_cooking', aliases: ['just salad'], counter: true },
  { name: 'Honeygrow', lane: 'clean_cooking', aliases: ['honeygrow'], counter: true },
  { name: 'Freshii', lane: 'clean_cooking', aliases: ['freshii'], counter: true },
  { name: 'Dig Inn', lane: 'clean_cooking', aliases: ['dig inn'], counter: true },
  { name: 'Lyfe Kitchen', lane: 'clean_cooking', aliases: ['lyfe kitchen'], counter: true },
  { name: 'Snap Kitchen', lane: 'clean_cooking', aliases: ['snap kitchen'], counter: true },
  { name: 'Salata', lane: 'clean_cooking', aliases: ['salata'], counter: true },
  { name: 'Tropical Smoothie Cafe', lane: 'smoothie', aliases: ['tropical smoothie'], sugary: true },
  { name: 'Pure Green', lane: 'smoothie', aliases: ['pure green'] },
  { name: 'Smoothie King', lane: 'smoothie', aliases: ['smoothie king'], sugary: true },
  { name: 'Juice Press', lane: 'smoothie', aliases: ['juice press'] },
  { name: 'Clean Juice', lane: 'smoothie', aliases: ['clean juice'] },
  { name: 'Robeks', lane: 'smoothie', aliases: ['robeks'], sugary: true },
  { name: 'Jamba', lane: 'smoothie', aliases: ['jamba', 'jamba juice'], sugary: true },
  { name: 'Playa Bowls', lane: 'smoothie', aliases: ['playa bowls'], sugary: true },
  { name: 'Nekter Juice Bar', lane: 'smoothie', aliases: ['nekter'] },
  { name: 'Grabbagreen', lane: 'smoothie', aliases: ['grabbagreen'] },
]

const KNOWN_QUALITY_FALLBACKS = [
  'moxies',
  'sakuu',
  'seasons 52',
  'earls kitchen',
  'hillstone',
  'houstons',
  'houston s',
]

const PRIMARY_SIGNAL_IDS = new Set<HealthySignalId>([
  'grass_fed',
  'pasture_raised',
  'no_seed_oils',
  'avocado_oil',
  'tallow',
  'butter',
  'organic',
  'wild_caught',
  'locally_sourced',
])

// Real food first: grass-fed, beef tallow, wild salmon and steak carry the most weight.
// A smoothie mention earns nothing on its own (2026-11-29: smoothie shops kept crowding the list).
const HEALTHY_SIGNAL_WEIGHTS: Record<HealthySignalId, number> = {
  grass_fed: 44,
  pasture_raised: 36,
  no_seed_oils: 42,
  avocado_oil: 30,
  butter: 18,
  organic: 24,
  wild_caught: 30,
  locally_sourced: 18,
  salmon: 24,
  steak: 22,
  chicken_breast: 9,
  smoothie: 0,
  tallow: 40,
}

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/**
 * Whole-word alias match: "Cavatappi" is not Cava, and a place simply named
 * "Green" is not Pure Green.
 */
export function matchKnownChain(place: Restaurant): KnownHealthyChain | null {
  const name = ` ${normalizeName(place.name)} `
  if (!name.trim()) return null
  for (const chain of KNOWN_HEALTHY_CHAINS) {
    if (chain.aliases.some((alias) => name.includes(` ${normalizeName(alias)} `))) {
      return chain
    }
  }
  return null
}

export function listingBlob(place: Restaurant, extra = ''): string {
  return `${place.name} ${place.cuisineRaw ?? ''} ${place.cuisines.join(' ')} ${place.amenity ?? ''} ${place.address ?? ''} ${place.description ?? ''} ${extra}`
}

export function isKnownQualityFallback(place: Restaurant): boolean {
  const name = normalizeName(place.name)
  return KNOWN_QUALITY_FALLBACKS.some((alias) => name.includes(normalizeName(alias)))
}

export function hasPrimaryHealthyEvidence(signals: HealthySignal[]): boolean {
  return signals.some((signal) => PRIMARY_SIGNAL_IDS.has(signal.id))
}

export function healthySignalScore(signals: HealthySignal[]): number {
  return signals.reduce((total, signal) => {
    const sourceBonus = signal.source === 'listing' ? 0 : 6
    return total + HEALTHY_SIGNAL_WEIGHTS[signal.id] + sourceBonus
  }, 0)
}

/** Name and category tags only. The street address must not decide a category ("Fish Hatchery Rd"). */
function categoryBlob(place: Restaurant): string {
  return `${place.name} ${place.cuisineRaw ?? ''} ${place.cuisines.join(' ')} ${place.amenity ?? ''}`.toLowerCase()
}

const WHOLE_FOOD_PROTEIN = /\b(seafood|salmon|fish|sushi|sashimi|poke|steak|steaks|steakhouse|steak_house|chophouse|new american|modern american|bistro|mediterranean|greek)\b/
const PLANT_FORWARD = /\b(vegan|vegetarian|plant[-_ ]based|salad|salads|healthy|organic|farm[-_ ]to[-_ ]table|grain bowls?)\b/
const SMOOTHIE_JUICE = /\b(smoothies?|juice|juices|juice_bar|juice_shop|juicebars|acai|açaí|acai_shop|acaibowls)\b/
/** Japanese and other Asian kitchens: fish, rice, broths and vegetables. */
const JAPANESE_ASIAN = /\b(japanese|japanese_restaurant|sushi|sushi_restaurant|sashimi|izakaya|omakase|teppanyaki|yakitori|poke|hawaiian|vietnamese|vietnamese_restaurant|pho|thai|thai_restaurant|korean|korean_restaurant|asian|asian_restaurant|asianfusion|asian_fusion|pan[-_ ]asian)\b/

export function isJapaneseOrAsian(place: Restaurant): boolean {
  return JAPANESE_ASIAN.test(categoryBlob(place))
}

/** Mainly a smoothie / juice / açaí counter (a known smoothie chain, or categories that say so). */
export function isSmoothieShop(place: Restaurant): boolean {
  const chain = matchKnownChain(place)
  if (chain) return chain.lane === 'smoothie'
  return SMOOTHIE_JUICE.test(categoryBlob(place))
}
/**
 * Organic / cold-pressed juice bars (Pure Green, Clean Juice, Nekter, a local juicery). They are
 * part of the default "Healthy & clean" list (2026-12-14: "why isn't the search in Coppell
 * pulling up Pure Green"). Sugary smoothie chains (Smoothie King, Tropical Smoothie) are not.
 */
const CLEAN_JUICE = /\b(juice|juices|juice_bar|juice_shop|juicebars|juicery|cold[-_ ]?press(?:ed)?|organic)\b/
export function isCleanJuiceBar(place: Restaurant): boolean {
  if (!isSmoothieShop(place)) return false
  const chain = matchKnownChain(place)
  if (chain) return !chain.sugary
  return CLEAN_JUICE.test(categoryBlob(place))
}

/** Treats and drinks that are never a healthy pick on their own. */
const INDULGENT_ONLY = /\b(ice_cream|ice cream|frozen_yogurt|frozen yogurt|donut|donuts|doughnut|doughnuts|dessert|desserts|cake|cakes|cupcake|bakery|pastry|patisserie|candy|chocolate|bubble_tea|bubble tea|boba|coffee_shop|coffee|cookies?|creamery|gelato)\b/

/**
 * Pizza, burgers, wings, fried chicken, BBQ, hot dogs, pubs and donuts: never a healthy pick on
 * category alone (a vegetarian or "salad" tag on a pizzeria doesn't make it one). Real clean-food
 * evidence (a grass-fed burger place) still counts.
 */
const JUNK_FOOD = /\b(pizza|pizzeria|pizza_restaurant|italian_pizza|burgers?|hamburger|hamburger_restaurant|fried[_ ]chicken|chicken[_ ]wings?|wings|hot[_ ]?dogs?|barbecue|barbecue_restaurant|bbq|sports[_ ]bar|pub|tavern|brewery|beer|donuts?|doughnuts?|donut_shop)\b/

export function isJunkFood(place: Restaurant): boolean {
  return JUNK_FOOD.test(categoryBlob(place))
}

/**
 * One entry per restaurant brand: "Salata", "Salata - Coppell" and "CAVA (Legacy West)" are the
 * same brand as their other branches. Known healthy chains use the chain name.
 */
export function brandKey(place: Restaurant): string {
  const chain = matchKnownChain(place)
  if (chain) return `chain:${chain.name}`
  const base = place.name.split(/\s+[-–|@]\s+|\s+\(/)[0] ?? place.name
  return `name:${normalizeName(base)}`
}

/**
 * Keeps only one branch of each brand: the nearest when distances are known, otherwise the first
 * (best-ranked). Order is otherwise unchanged.
 */
export function uniqueBrands<T extends Restaurant & { distanceKm?: number }>(places: T[]): T[] {
  const best = new Map<string, T>()
  for (const place of places) {
    const key = brandKey(place)
    const current = best.get(key)
    if (!current) best.set(key, place)
    else if (place.distanceKm != null && current.distanceKm != null && place.distanceKm < current.distanceKm) best.set(key, place)
  }
  const keep = new Set(best.values())
  return places.filter((place) => keep.has(place))
}

export function isQualityWholeFoodFallback(place: Restaurant, signals: HealthySignal[]): boolean {
  if (isKnownQualityFallback(place)) return true
  const ids = new Set(signals.map((signal) => signal.id))
  if (ids.has('salmon') || ids.has('steak') || ids.has('wild_caught') || ids.has('chicken_breast') || ids.has('tallow')) return true
  // No bare "grill": it pulls in sports bars and burger joints.
  return WHOLE_FOOD_PROTEIN.test(categoryBlob(place)) || isJapaneseOrAsian(place)
}

export function isPlantForward(place: Restaurant): boolean {
  if (place.vegan === 'yes' || place.vegan === 'only' || place.vegetarian === 'only') return true
  return PLANT_FORWARD.test(categoryBlob(place))
}

export function isSmoothieOrJuice(place: Restaurant, signals: HealthySignal[]): boolean {
  return signals.some((signal) => signal.id === 'smoothie') || SMOOTHIE_JUICE.test(categoryBlob(place))
}

/** Dessert, coffee, donut and boba shops: excluded from healthy results unless there is real evidence. */
export function isIndulgentOnly(place: Restaurant): boolean {
  if (place.amenity === 'ice_cream') return true
  return INDULGENT_ONLY.test(categoryBlob(place))
}

/**
 * Lower is better; HEALTHY_EXCLUDED_TIER means "not a healthy pick".
 * 0: clean kitchens (True Food Kitchen, Flower Child…) or explicit clean-food evidence
 *    (grass-fed, beef tallow, no seed oils, wild-caught, organic…).
 * 1: whole-food restaurants (steak, salmon, seafood, Japanese, sushi, poke, Asian,
 *    Mediterranean) and plant-forward spots (vegan, vegetarian, salad).
 * 2: smoothie / juice / açaí shops, clean or sugary: a drink, not a meal, so they come last
 *    and fill a list only when nothing better is near.
 * Everything else, including dessert, coffee, donut and boba shops, is excluded:
 * healthy mode shows fewer places rather than padding with pizza or a bar & grill.
 */
export const HEALTHY_EXCLUDED_TIER = 3
export const SMOOTHIE_TIER = 2

export function healthyQualityTier(place: Restaurant, signals: HealthySignal[]): number {
  if (isSmoothieShop(place)) return SMOOTHIE_TIER
  if (matchKnownChain(place) || hasPrimaryHealthyEvidence(signals)) return 0
  if (isIndulgentOnly(place) || isJunkFood(place)) return HEALTHY_EXCLUDED_TIER
  if (isQualityWholeFoodFallback(place, signals) || isPlantForward(place)) return 1
  if (isSmoothieOrJuice(place, signals)) return SMOOTHIE_TIER
  return HEALTHY_EXCLUDED_TIER
}

export function isHealthyMatch(place: Restaurant, signals: HealthySignal[]): boolean {
  return healthyQualityTier(place, signals) < HEALTHY_EXCLUDED_TIER
}

/** Short, specific "why it's here" line for healthy places without stronger evidence. */
export function healthyCategoryReason(place: Restaurant, signals: HealthySignal[]): string | null {
  if (matchesHealthyFocus(place, signals, 'steak')) return 'Steakhouse — whole-food protein'
  if (matchesHealthyFocus(place, signals, 'seafood')) return 'Salmon, seafood, sushi or poke'
  if (isJapaneseOrAsian(place)) return 'Japanese / Asian — fish, rice and vegetables'
  if (isPlantForward(place)) return 'Plant-forward: vegan, vegetarian or salad'
  if (isQualityWholeFoodFallback(place, signals)) return 'Whole-food menu (Mediterranean, bistro, grilled proteins)'
  if (isSmoothieOrJuice(place, signals)) return 'Smoothie, juice or açaí bar'
  return null
}

export const HEALTHY_FOCUS_OPTIONS: Array<{ id: HealthyFocusId; label: string; hint: string }> = [
  { id: 'clean', label: 'Clean kitchens', hint: 'True Food Kitchen–style; grass-fed, beef tallow, organic, no seed oils' },
  { id: 'seafood', label: 'Salmon & seafood', hint: 'Wild salmon, seafood, sushi and poke' },
  { id: 'steak', label: 'Steak', hint: 'Steakhouses and grass-fed steak' },
  { id: 'asian', label: 'Japanese & Asian', hint: 'Sushi, sashimi, poke, Vietnamese, Thai, Korean' },
  { id: 'plant', label: 'Plant-forward', hint: 'Vegan, vegetarian and salad spots' },
  { id: 'smoothie', label: 'Smoothies & bowls', hint: 'Only when you ask: juice and açaí bars' },
]

export function isHealthyFocusId(value: string): value is HealthyFocusId {
  return HEALTHY_FOCUS_OPTIONS.some((option) => option.id === value)
}

export function matchesHealthyFocus(
  place: Restaurant,
  signals: HealthySignal[],
  focus: HealthyFocusId,
): boolean {
  const ids = new Set(signals.map((signal) => signal.id))
  const blob = categoryBlob(place)
  const chain = matchKnownChain(place)
  switch (focus) {
    case 'clean':
      // Clean kitchens (True Food Kitchen–style, grass-fed, tallow, organic); juice bars are their own focus.
      if (isSmoothieShop(place)) return false
      return chain?.lane === 'clean_cooking' || hasPrimaryHealthyEvidence(signals) || /\b(organic|farm[-_ ]to[-_ ]table)\b/.test(blob)
    case 'smoothie':
      return chain?.lane === 'smoothie' || isSmoothieOrJuice(place, signals)
    case 'steak':
      return ids.has('steak') || /\b(steak|steaks|steakhouse|steak_house|chophouse)\b/.test(blob)
    case 'seafood':
      return ids.has('salmon') || ids.has('wild_caught') || /\b(seafood|salmon|fish|sushi|sashimi|poke)\b/.test(blob)
    case 'asian':
      return isJapaneseOrAsian(place)
    case 'plant':
      return isPlantForward(place)
  }
}

/**
 * For "no smoothies" / "no steakhouses": is this place mainly that kind of spot?
 * Stricter than matchesHealthyFocus, so True Food Kitchen (which sells smoothies)
 * stays when smoothie shops are excluded.
 */
export function isPrimarilyFocus(place: Restaurant, focus: HealthyFocusId): boolean {
  const blob = categoryBlob(place)
  const chain = matchKnownChain(place)
  switch (focus) {
    case 'smoothie':
      return chain ? chain.lane === 'smoothie' : SMOOTHIE_JUICE.test(blob)
    case 'steak':
      return /\b(steakhouse|steak_house|chophouse)\b/.test(blob)
    case 'seafood':
      return /\b(seafood|fish|sushi|poke)\b/.test(blob)
    case 'plant':
      return place.vegan === 'only' || place.vegetarian === 'only' || /\b(vegan|vegetarian|salad|salads)\b/.test(blob)
    case 'asian':
      return JAPANESE_ASIAN.test(blob)
    case 'clean':
      return false
  }
}

/** Order-at-the-counter spots for "fast" / "quick" healthy: bowls, salads, smoothies, cafes. */
/** Fast-casual and fast-food chains that are not on the healthy list at all. */
const FAST_CASUAL_CHAINS =
  /\b(chipotle|qdoba|moe ?s southwest|panera|noodles (?:and )?company|zo ?e? ?s kitchen|garbanzo|roti modern|naf naf|pokeworks|poke bar|mendocino farms|modern market|protein bar|lemonade la|mixt|bibibop|piada|potbelly|jason ?s deli|jimmy johns?|jersey mike ?s|firehouse subs|subway|which wich|mcalister ?s|newk ?s|corner bakery|chick fil a|taco bell|torchy ?s|salad and go|crisp (?:and )?green|everbowl|clean eatz|eatzi ?s|chicken salad chick)\b/
/**
 * Order-at-the-counter or grab-and-go: fast food, food courts, sandwich shops and delis, juice,
 * smoothie and açaí bars. Poke counters too, but not a sushi restaurant that also serves poke.
 */
const FAST_SERVE =
  /\b(fast_food|fast_food_restaurant|fast[ _]casual|food_court|sandwich_shop|sandwiches|sandwich|deli|delis|hot_?dogs?|hot_dog_stand|bagel_shop|salad_shop|meal_takeaway_only|juice|juices|juice_bar|juice_shop|juicebars|smoothies?|acai|açaí|acai_shop|acaibowls)\b/
const POKE_COUNTER = /\bpoke\b/
const SIT_DOWN_JAPANESE = /\b(sushi|sushi_restaurant|japanese_restaurant|japanese|izakaya|omakase|seafood_restaurant)\b/

/**
 * Not a sit-down restaurant: fast food, fast-casual chains, counter-service and juice spots.
 * Healthy results leave these out unless "fast" / "quick" was asked (or Smoothies was picked,
 * for smoothie shops). 2026-11-29: "remove smoothies and fast food like CAVA… no cheap fast food".
 */
export function isFastServe(place: Restaurant): boolean {
  if (place.amenity === 'fast_food' || place.amenity === 'food_court') return true
  const chain = matchKnownChain(place)
  if (chain) return chain.counter === true || chain.lane === 'smoothie'
  const name = normalizeName(place.name)
  if (FAST_CASUAL_CHAINS.test(name)) return true
  const blob = categoryBlob(place)
  if (POKE_COUNTER.test(blob) && !SIT_DOWN_JAPANESE.test(blob)) return true
  return FAST_SERVE.test(blob)
}

const QUICK_SERVICE = /\b(fast_food|cafe|food_court|salad|salads|juice|juice_bar|smoothies?|acai|poke|bowls?|sandwich|deli|wraps?|fast casual|fast_casual)\b/

export function isQuickService(place: Restaurant): boolean {
  const chain = matchKnownChain(place)
  if (chain) return chain.name !== 'True Food Kitchen'
  return QUICK_SERVICE.test(categoryBlob(place))
}

function sourceFromHint(hint?: HealthySignalSource): HealthySignalSource {
  return hint ?? 'listing'
}

function isNegatedSignal(text: string, index: number, id: HealthySignalId): boolean {
  if (id === 'no_seed_oils') return false
  const prefix = text.slice(Math.max(0, index - 36), index)
  const clause = prefix.split(/[.,;:!?]/).pop()?.toLowerCase() ?? ''
  return /(?:\bnot\s+|\bno\s+|\bwithout\s+|\bnon[-\s]?|\bdoesn['’]?t\s+(?:use\s+)?|\bdon['’]?t\s+(?:use\s+)?)(?:\w+\s+){0,2}$/.test(
    clause,
  )
}

export function extractHealthySignals(
  text: string,
  source: HealthySignalSource = 'listing',
): HealthySignal[] {
  if (!text.trim()) return []
  const found: HealthySignal[] = []
  for (const def of HEALTHY_SIGNAL_DEFS) {
    const hit = def.patterns.find((p) => p.test(text))
    if (!hit) continue
    const match = text.match(hit)
    if (match?.index != null && isNegatedSignal(text, match.index, def.id)) continue
    let quote: string | undefined
    if (match?.index != null) {
      const start = Math.max(0, match.index - 50)
      const end = Math.min(text.length, match.index + match[0].length + 70)
      quote = text.slice(start, end).replace(/\s+/g, ' ').trim()
    }
    found.push({ id: def.id, label: def.label, source, quote })
  }
  return found
}

export function mergeSignals(existing: HealthySignal[], incoming: HealthySignal[]): HealthySignal[] {
  const out = [...existing]
  for (const sig of incoming) {
    const prev = out.find((s) => s.id === sig.id)
    if (!prev) {
      out.push(sig)
      continue
    }
    if (!prev.quote && sig.quote) prev.quote = sig.quote
    if (prev.source === 'listing' && sig.source !== 'listing') prev.source = sig.source
  }
  return out
}

export function assignHealthyLane(
  place: Restaurant,
  signals: HealthySignal[],
  hint?: HealthyLane | null,
): HealthyLane {
  if (hint) return hint
  const chain = matchKnownChain(place)
  if (chain) return chain.lane

  const ids = new Set(signals.map((s) => s.id))
  if (ids.has('smoothie') && !hasPrimaryHealthyEvidence(signals)) return 'smoothie'
  if (hasPrimaryHealthyEvidence(signals)) return 'clean_cooking'
  if (ids.has('salmon') || ids.has('steak') || ids.has('chicken_breast') || ids.has('wild_caught')) return 'protein'

  const blob = listingBlob(place).toLowerCase()
  if (/smoothie|juice|açaí|acai/.test(blob)) return 'smoothie'
  if (/salmon|steak|chicken|poke|seafood|sushi|fish/.test(blob)) return 'protein'
  return 'clean_cooking'
}

export function healthyInstantBoost(place: Restaurant): {
  points: number
  reasons: string[]
  lane: HealthyLane
  signals: HealthySignal[]
} {
  const chain = matchKnownChain(place)
  const signals = extractHealthySignals(listingBlob(place), sourceFromHint('listing'))
  const lane = assignHealthyLane(place, signals, chain?.lane)
  let points = healthySignalScore(signals)
  const reasons: string[] = []

  if (chain?.lane === 'clean_cooking') {
    points += chain.name === 'True Food Kitchen' ? 60 : 50
    reasons.push(`Known clean-food restaurant like ${chain.name}`)
  } else if (chain && !chain.sugary) {
    points += 6
    reasons.push(`Clean juice & smoothie bar like ${chain.name}`)
  } else if (chain) {
    reasons.push(`Smoothie chain (${chain.name}); ask for no added sugar`)
  }

  if (isKnownQualityFallback(place)) {
    points += 16
    reasons.push('Quality full-service fallback')
  }

  if (hasPrimaryHealthyEvidence(signals)) {
    reasons.push(`Clean-food evidence: ${signals.filter((s) => PRIMARY_SIGNAL_IDS.has(s.id)).map((s) => s.label.toLowerCase()).slice(0, 3).join(', ')}`)
  } else if (signals.length) {
    reasons.push(`Listing mentions ${signals.map((s) => s.label.toLowerCase()).slice(0, 3).join(', ')}`)
  }

  return { points, reasons, lane, signals }
}

export function signalSourceLabel(source: HealthySignalSource): string {
  switch (source) {
    case 'yelp_review':
      return 'Yelp review'
    case 'google_snippet':
      return 'Google snippet'
    case 'opentable':
      return 'OpenTable'
    case 'tripadvisor':
      return 'TripAdvisor'
    case 'seed_oil':
      return 'Seed Oil Tracker'
    default:
      return 'Listing'
  }
}

export function evidenceLine(signals: HealthySignal[]): string | undefined {
  const quoted = signals.find((s) => s.quote && s.source !== 'listing')
  if (quoted?.quote) {
    return `${signalSourceLabel(quoted.source)}: “${quoted.quote}”`
  }
  const mentioned = signals.filter((s) => s.source !== 'listing')
  if (mentioned.length) {
    const src = signalSourceLabel(mentioned[0]!.source)
    return `${src}s mention ${mentioned.map((s) => s.label.toLowerCase()).slice(0, 3).join(', ')}.`
  }
  if (signals.length) {
    return `Mentioned in listings: ${signals.map((s) => s.label.toLowerCase()).slice(0, 3).join(', ')}.`
  }
  return undefined
}
