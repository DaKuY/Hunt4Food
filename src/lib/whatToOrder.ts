import type { Restaurant } from './types'

/**
 * One healthy dish to order at a place (2026-11-30: "what to order here").
 * First a dish named in the reviews or Google's description of the place; otherwise a typical
 * healthy order for that kind of kitchen. Never fried food or dessert.
 */
export type OrderTip = { dish: string; source: 'reviews' | 'typical' }

const FISH = '(?:salmon|halibut|branzino|sea bass|seabass|trout|cod|snapper|redfish|mahi(?:[- ]mahi)?|ahi tuna|ahi|tuna|swordfish|scallops?|shrimp|octopus)'
const COOKED = '(?:grilled|seared|pan[- ]seared|cedar[- ]plank(?:ed)?|blackened|roasted|broiled|wood[- ]fired|miso[- ]glazed|poached)'

/** Ordered: the most specific, healthiest wording first. */
const REVIEW_DISHES: RegExp[] = [
  new RegExp(`\\b(wild[- ]caught ${FISH}|${COOKED} ${FISH})\\b`, 'i'),
  /\b((?:grass[- ]fed |prime |dry[- ]aged )?(?:filet mignon|filet|ribeye|rib[- ]eye|new york strip|strip steak|sirloin|flank steak|hanger steak|bison))\b/i,
  /\b(sashimi(?: platter)?|chirashi(?: bowl)?|nigiri|omakase|salmon poke|tuna poke|poke bowl)\b/i,
  new RegExp(`\\b((?:ahi|salmon|chicken|steak|kale|quinoa|harvest|power|grain|buddha|ancient grains?) (?:bowl|salad))\\b`, 'i'),
  /\b((?:chicken|lamb|beef) (?:souvlaki|kebab|kabob|shawarma)(?: plate)?|greek salad|falafel plate|mezze platter)\b/i,
  /\b(pho|vermicelli bowl|summer rolls|fresh spring rolls|papaya salad|larb)\b/i,
  /\b(lettuce wraps|roast chicken|rotisserie chicken|grilled chicken|spaghetti squash|zucchini noodles|cauliflower (?:steak|rice))\b/i,
]

const NEVER = /\b(fried|fries|tempura|battered|breaded|crispy|cheesecake|cake|pie|cookie|brownie|donut|milkshake|shake|dessert|nachos|alfredo|loaded)\b/i

/** A typical healthy order when no dish is named anywhere, by the kind of kitchen. */
const TYPICAL: Array<{ match: RegExp; dish: string }> = [
  { match: /\b(steak|steak_house|steakhouse|chophouse)\b/, dish: 'Filet with grilled vegetables' },
  { match: /\b(sushi|sashimi|japanese|izakaya|omakase)\b/, dish: 'Sashimi or a salmon poke bowl' },
  { match: /\b(seafood|fish|oyster)\b/, dish: 'Grilled fish of the day' },
  { match: /\b(vietnamese|pho)\b/, dish: 'Pho with extra vegetables' },
  { match: /\b(thai)\b/, dish: 'Larb or papaya salad' },
  { match: /\b(korean)\b/, dish: 'Bibimbap' },
  { match: /\b(mediterranean|greek|lebanese|turkish|middle[_ ]eastern|persian|israeli)\b/, dish: 'Chicken kebab plate with salad' },
  { match: /\b(vegan|vegetarian|plant[-_ ]based)\b/, dish: 'A grain bowl with greens' },
  { match: /\b(salad|healthy|organic|farm[-_ ]to[-_ ]table|new[_ ]american|american)\b/, dish: 'A protein bowl or salad with grilled salmon' },
  { match: /\b(mexican|tex[-_ ]mex|latin|peruvian)\b/, dish: 'Grilled fish tacos or a fajita plate, no tortillas' },
  { match: /\b(indian|nepalese)\b/, dish: 'Tandoori chicken with vegetables' },
  { match: /\b(italian)\b/, dish: 'Grilled branzino or chicken with vegetables' },
]

function tidy(dish: string): string {
  const clean = dish.replace(/\s+/g, ' ').trim().toLowerCase()
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

export function whatToOrder(place: Restaurant & { evidenceText?: string }): OrderTip | null {
  const text = `${place.evidenceText ?? ''} ${place.description ?? ''}`
  if (text.trim()) {
    for (const pattern of REVIEW_DISHES) {
      for (const match of text.matchAll(new RegExp(pattern.source, `${pattern.flags.replace('g', '')}g`))) {
        // Skip "fried shrimp" and "crispy salmon": look at the words just before the dish too.
        const before = text.slice(Math.max(0, (match.index ?? 0) - 16), match.index ?? 0)
        if (NEVER.test(match[1]!) || NEVER.test(before)) continue
        return { dish: tidy(match[1]!), source: 'reviews' }
      }
    }
  }
  const kind = `${place.cuisines.join(' ')} ${place.cuisineRaw ?? ''} ${place.name}`.toLowerCase()
  const typical = TYPICAL.find((row) => row.match.test(kind))
  return typical ? { dish: typical.dish, source: 'typical' } : null
}
