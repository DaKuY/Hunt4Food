/** Normalized 1–4 scale ($ to $$$$). */
export type PriceLevel = 1 | 2 | 3 | 4

export type PriceRange = {
  level: PriceLevel | null
  label: string | null
  source: 'google' | 'yelp' | null
  /** Estimated average entrée, e.g. "~$24" or "$65+" (2026-11-29: "how expensive is it"). */
  entree?: string | null
  /** The estimate as a number of dollars, for the entrée price filter. */
  entreeValue?: number | null
  /** Where the entrée estimate comes from: Google's per-person range, or the price level. */
  entreeBasis?: 'range' | 'level' | null
}

/**
 * Typical entrée at each level, from Yelp's per-person bands (one sign under 10 dollars, two 11–30,
 * three 31–60, four over 61). An estimate; Google's per-person range wins when known.
 */
const TYPICAL_ENTREE: Record<PriceLevel, number> = { 1: 10, 2: 20, 3: 40, 4: 65 }

/** "~$24" from Google's 20–28 per person; "~$20" from two signs; "$65+" from four signs or an open range. */
export function entreeEstimate(
  level: PriceLevel | null,
  perPerson?: { start: number | null; end: number | null } | null,
): { text: string; basis: 'range' | 'level'; value: number } | null {
  const start = perPerson?.start ?? null
  const end = perPerson?.end ?? null
  if (start != null && end != null && end >= start) return { text: `~$${Math.round((start + end) / 2)}`, basis: 'range', value: Math.round((start + end) / 2) }
  if (start != null) return { text: `$${start}+`, basis: 'range', value: start }
  if (end != null) return { text: `under $${end}`, basis: 'range', value: end }
  if (level == null) return null
  return { text: level === 4 ? `$${TYPICAL_ENTREE[4]}+` : `~$${TYPICAL_ENTREE[level]}`, basis: 'level', value: TYPICAL_ENTREE[level] }
}

const LABELS: Record<PriceLevel, string> = {
  1: '$',
  2: '$$',
  3: '$$$',
  4: '$$$$',
}

/** Google Places priceLevel enum → 1–4 */
export function googlePriceLevel(raw?: string | number | null): PriceLevel | null {
  if (raw == null) return null

  if (typeof raw === 'number') {
    // Google enum: 0=unspecified, 1=free, 2=inexpensive, 3=moderate, 4=expensive, 5=very expensive
    if (raw === 0 || raw === 1) return null
    if (raw >= 2 && raw <= 5) return (raw - 1) as PriceLevel
    return null
  }

  const s = String(raw).toUpperCase()
  if (s.includes('UNSPECIFIED')) return null
  if (s.includes('FREE')) return null
  if (s.includes('INEXPENSIVE')) return 1
  if (s.includes('MODERATE')) return 2
  if (s.includes('VERY_EXPENSIVE') || s.includes('VERY EXPENSIVE')) return 4
  if (s.includes('EXPENSIVE')) return 3
  return null
}

/** Yelp "$$" style → 1–4 */
export function yelpPriceLevel(raw?: string | null): PriceLevel | null {
  if (!raw) return null
  const n = raw.replace(/[^$]/g, '').length
  if (n >= 1 && n <= 4) return n as PriceLevel
  return null
}

export function priceLabel(level: PriceLevel | null): string | null {
  if (level == null) return null
  return LABELS[level]
}

export function mergePrice(
  google?: PriceLevel | null,
  yelp?: PriceLevel | null,
  perPerson?: { start: number | null; end: number | null } | null,
): PriceRange {
  const level = google ?? yelp ?? null
  const entree = entreeEstimate(level, perPerson)
  const base = { entree: entree?.text ?? null, entreeBasis: entree?.basis ?? null, entreeValue: entree?.value ?? null }
  if (google != null) return { level: google, label: priceLabel(google), source: 'google', ...base }
  if (yelp != null) return { level: yelp, label: priceLabel(yelp), source: 'yelp', ...base }
  return { level: null, label: null, source: entree ? 'google' : null, ...base }
}
