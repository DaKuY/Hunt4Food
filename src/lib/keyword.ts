import type { Restaurant } from './types'

export const KEYWORD_SUGGESTIONS = [
  'wild caught fish',
  'grass fed steak',
  'organic fruit',
  'pasture raised',
  'wild salmon',
  'raw honey',
  'sourdough bread',
] as const

export function normalizeKeyword(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
}

export function placeSearchBlob(place: Restaurant): string {
  return `${place.name} ${place.cuisineRaw ?? ''} ${place.cuisines.join(' ')} ${place.discoveryTerms?.join(' ') ?? ''} ${place.amenity ?? ''}`.toLowerCase()
}

/**
 * Dishes people search by name that listings rarely spell out. "Chicken strips" is
 * what Raising Cane's, Guthrie's or a "chicken" place sells, though no listing says
 * "strips". Most such places are counter service, so these searches may show fast food.
 */
/**
 * kind: what the related places are, for the reason line ("Seafood spot: likely has clam chowder").
 * fastFood: the best places for this dish are mostly counter service (chicken strips, wings).
 */
type DishGroup = { match: RegExp; known: RegExp; related: RegExp; kind: string; fastFood?: boolean; search?: string }

const SEAFOOD_PLACES =
  /\b(seafood|seafood_restaurant|fish|fish_and_chips|oysters?|oyster_bar|raw bar|crab|crawfish|lobster|clams?|chowder|shrimp|cajun|creole|new england|po ?boys?|fish market|fishmonger)\b/

const DISH_GROUPS: DishGroup[] = [
  {
    match: /\bchicken (?:strips?|tenders?|fingers?|nuggets?)\b|^(?:tenders|strips|chicken fingers)$/,
    known:
      /\bchicken (?:strips?|tenders?|fingers?|nuggets?)\b|\btenders\b|raising cane|guthrie|huey magoo|slim chicken|golden chick|\bpdq\b|zaxby|chick fil a|layne s|\bcanes\b/,
    related: /\bchicken\b|popeyes|bojangles|\bkfc\b/,
    kind: 'Chicken spot',
    fastFood: true,
  },
  {
    match: /^(?:chicken |buffalo |hot )?wings?$/,
    known: /\bwings?\b|wingstop|wing stop|buffalo wild/,
    related: /\bchicken\b/,
    kind: 'Chicken spot',
    fastFood: true,
  },
  // Dishes a listing rarely names, but any seafood kitchen is likely to serve (2026-11-29:
  // "clam chowder" found nothing on OpenStreetMap, where places only list "seafood").
  {
    match: /\b(?:clam chowder|chowder|clams?|lobster(?: rolls?| bisque)?|crab ?cakes?|crab legs?|oysters?|scallops?|mussels|calamari|shrimp(?: and grits| cocktail)?|fish and chips|ceviche|crawfish|po ?boys?|bisque|seafood boil)\b/,
    known: /\b(?:clam chowder|chowder|lobster rolls?|oyster bar|raw bar|crab ?cakes?|fish and chips|crawfish|seafood boil)\b/,
    related: SEAFOOD_PLACES,
    kind: 'Seafood spot',
    search: 'seafood restaurant',
  },
  {
    match: /\b(?:pho|banh mi|bun bo hue|spring rolls?)\b/,
    known: /\b(?:pho|banh mi)\b/,
    related: /\b(vietnamese|vietnamese_restaurant|pho)\b/,
    kind: 'Vietnamese kitchen',
    search: 'vietnamese restaurant',
  },
  {
    match: /\b(?:gyros?|shawarma|falafel|hummus|kebabs?|kabobs?|souvlaki|baba ganoush|tabbouleh)\b/,
    known: /\b(?:gyros?|shawarma|falafel|kebabs?|kabobs?)\b/,
    related: /\b(mediterranean|greek|lebanese|turkish|middle[_ ]eastern|persian|israeli|kebab)\b/,
    kind: 'Mediterranean kitchen',
    search: 'mediterranean restaurant',
  },
  {
    match: /\b(?:dumplings?|dim sum|lo mein|fried rice|orange chicken|kung pao|peking duck|xiao long bao|soup dumplings?)\b/,
    known: /\b(?:dumplings?|dim sum|peking duck)\b/,
    related: /\b(chinese|chinese_restaurant|dim_sum|dumpling|cantonese|szechuan|sichuan)\b/,
    kind: 'Chinese kitchen',
    search: 'chinese restaurant',
  },
  {
    match: /\b(?:brisket|ribs|pulled pork|burnt ends|smoked sausage)\b/,
    known: /\b(?:brisket|smokehouse|burnt ends)\b/,
    related: /\b(bbq|barbecue|barbecue_restaurant|smokehouse)\b/,
    kind: 'BBQ spot',
    search: 'bbq restaurant',
  },
  {
    match: /\b(?:pasta|lasagna|carbonara|risotto|gnocchi|ravioli|fettuccine|spaghetti|bolognese)\b/,
    known: /\b(?:pasta|trattoria|osteria)\b/,
    related: /\b(italian|italian_restaurant|pasta|trattoria|osteria)\b/,
    kind: 'Italian kitchen',
    search: 'italian restaurant',
  },
  {
    match: /\b(?:enchiladas?|fajitas?|quesadillas?|tamales?|birria|carnitas|chile relleno|mole)\b/,
    known: /\b(?:enchiladas?|fajitas?|tamales?|birria)\b/,
    related: /\b(mexican|mexican_restaurant|tex[-_ ]mex|taqueria|tacos?)\b/,
    kind: 'Mexican kitchen',
    search: 'mexican restaurant',
  },
  {
    match: /\b(?:bibimbap|bulgogi|galbi|kimchi|korean bbq|japchae)\b/,
    known: /\b(?:korean bbq|bibimbap|bulgogi)\b/,
    related: /\b(korean|korean_restaurant|korean_barbecue)\b/,
    kind: 'Korean kitchen',
    search: 'korean restaurant',
  },
  {
    match: /\b(?:pancakes?|waffles?|eggs benedict|omelets?|omelettes?|french toast|biscuits and gravy)\b/,
    known: /\b(?:pancakes?|waffles?|breakfast|brunch)\b/,
    related: /\b(breakfast|brunch|breakfast_restaurant|brunch_restaurant|diner|cafe)\b/,
    kind: 'Breakfast spot',
    search: 'breakfast restaurant',
  },
]

/**
 * Words of the dishes above, for spelling fixes and so a dish is never read as a town
 * ("clam chowder" used to be looked up as a place called Clam Chowder).
 */
export const DISH_WORDS: string[] = [
  'clam', 'clams', 'chowder', 'lobster', 'bisque', 'crab', 'cakes', 'oyster', 'oysters', 'scallops', 'mussels',
  'calamari', 'shrimp', 'grits', 'cocktail', 'chips', 'ceviche', 'crawfish', 'pho', 'banh', 'rolls',
  'gyro', 'gyros', 'shawarma', 'falafel', 'hummus', 'kebab', 'kebabs', 'kabob', 'souvlaki', 'tabbouleh', 'dumplings',
  'dumpling', 'mein', 'fried', 'chicken', 'peking', 'brisket', 'ribs', 'pulled',
  'pork', 'sausage', 'pasta', 'lasagna', 'carbonara', 'risotto', 'gnocchi', 'ravioli', 'fettuccine', 'spaghetti',
  'bolognese', 'enchiladas', 'enchilada', 'fajitas', 'fajita', 'quesadilla', 'quesadillas', 'tamales', 'birria',
  'carnitas', 'relleno', 'bibimbap', 'bulgogi', 'galbi', 'kimchi', 'japchae', 'pancakes', 'waffles', 'benedict',
  'omelet', 'omelette', 'biscuits', 'gravy', 'wings', 'tenders', 'strips', 'nuggets', 'roll', 'soup',
  'noodles', 'curry', 'tacos', 'burrito', 'burritos', 'salmon', 'tuna', 'halibut', 'tilapia', 'steak',
  // Not here on purpose: words that are also towns (Spring, Orange, Rice, Duck TX/NC, Cape Cod).
]

function dishGroup(normalized: string): DishGroup | undefined {
  return DISH_GROUPS.find((group) => group.match.test(normalized))
}

/** Searches like "chicken strips", where the best places are mostly counter service. */
export function dishSearchAllowsFastFood(keyword: string): boolean {
  return Boolean(dishGroup(normalizeKeyword(keyword))?.fastFood)
}

/** The kind of restaurant to also ask Google / Yelp for: "clam chowder" → "seafood restaurant". */
export function dishPlaceSearch(keyword: string): string | null {
  return dishGroup(normalizeKeyword(keyword))?.search ?? null
}

/** A known dish search ("clam chowder", "pho", "brisket")? */
export function isDishSearch(keyword: string): boolean {
  return Boolean(dishGroup(normalizeKeyword(keyword)))
}

export function keywordBoost(
  place: Restaurant,
  keyword: string,
): { points: number; reasons: string[] } {
  const normalized = normalizeKeyword(keyword)
  if (!normalized) return { points: 0, reasons: [] }

  const blob = placeSearchBlob(place)
  const name = place.name.toLowerCase()
  const reasons: string[] = []
  let points = 0

  const dish = dishGroup(normalized)
  if (dish) {
    const text = blob.replace(/[-_'’]+/g, ' ')
    if (dish.known.test(text)) {
      return { points: 22, reasons: [`Known for ${keyword.trim()}`] }
    }
    if (dish.related.test(text)) {
      return { points: 14, reasons: [`${dish.kind} — likely has ${keyword.trim()}`] }
    }
  }

  if (blob.includes(normalized)) {
    points += name.includes(normalized) ? 22 : 16
    reasons.push(`Matches your keyword “${keyword.trim()}”`)
    return { points, reasons }
  }

  const tokens = normalized.split(' ').filter((t) => t.length >= 3)
  if (tokens.length >= 2) {
    const matched = tokens.filter((t) => blob.includes(t))
    if (matched.length === tokens.length) {
      points += 12
      reasons.push(`Listing mentions terms from “${keyword.trim()}”`)
    } else if (matched.length >= Math.ceil(tokens.length / 2)) {
      points += 6
      reasons.push(`Partial match for “${keyword.trim()}”`)
    }
  } else if (tokens.length === 1 && blob.includes(tokens[0]!)) {
    points += 10
    reasons.push(`Matches your keyword “${keyword.trim()}”`)
  }

  return { points, reasons }
}
