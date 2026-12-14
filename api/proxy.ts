/**
 * Ratings and review helper, served by Hunt4Food itself (replaces the Google Apps Script
 * "ratings proxy", which had to be redeployed by hand after every change).
 *
 * GET /api/proxy?source=yelp|tripadvisor|google|healthyDiscover|healthyReviews&…
 * Same parameters and answers as the old script, as plain JSON. Keys come from this Vercel
 * project's env (YELP_API_KEY, GOOGLE_PLACES_API_KEY); the lodge gate in middleware.ts
 * already requires a signed-in Base Camp member.
 *
 * Successful answers carry `s-maxage=86400`, so Vercel's CDN shares them with every member
 * for a day: the second phone to look up the same place or area costs no API call.
 */

import { googleBudgetStatus, takeGoogleBudget } from '../server/googleBudget.js'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const FETCH_TIMEOUT_MS = 6_000
export const SHARED_CACHE = 'public, max-age=300, s-maxage=86400, stale-while-revalidate=86400'

type Json = Record<string, unknown>

async function getText(url: string, init: RequestInit = {}): Promise<{ status: number; text: string }> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    return { status: response.status, text: await response.text() }
  } catch {
    return { status: 0, text: '' }
  }
}

async function getJson(url: string, init: RequestInit = {}): Promise<Json | null> {
  const { status, text } = await getText(url, init)
  if (status !== 200) return null
  try {
    return JSON.parse(text) as Json
  } catch {
    return null
  }
}

function plainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
}

function decodeLink(raw: string): string {
  const cleaned = raw.replace(/&amp;/g, '&')
  try {
    return decodeURIComponent(cleaned)
  } catch {
    return cleaned
  }
}

const ddgUrl = (query: string) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
const bingUrl = (query: string) => `https://www.bing.com/search?q=${encodeURIComponent(query)}`
const browser = { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' } }

/**
 * Web search page for a query: DuckDuckGo's HTML page first, Bing when DuckDuckGo answers with
 * its bot check (HTTP 202) or nothing, which it often does for data-centre IPs like Vercel's.
 */
async function searchHtml(query: string): Promise<string> {
  const ddg = await getText(ddgUrl(query), browser)
  if (ddg.status === 200 && /result__/.test(ddg.text)) return ddg.text
  const bing = await getText(bingUrl(query), browser)
  return bing.status === 200 ? bing.text : ''
}

// ---------- snippet parsers (kept identical in behaviour to the Apps Script) ----------

export function parseGoogleSnippet(html: string, fallbackUrl: string, nameHint = ''): Json | null {
  if (!html) return null
  const text = plainText(html)
  const hintToken = nameHint.toLowerCase().split(/\s+/).find((t) => t.length > 3)
  if (hintToken && !text.toLowerCase().includes(hintToken)) return null
  const ratingMatch =
    text.match(/(\d+\.?\d*)\s*(?:stars?|★)/i) ||
    text.match(/rated\s+(\d+\.?\d*)\s+out\s+of\s+5/i) ||
    text.match(/(\d+\.?\d*)\s+on\s+Google/i)
  if (!ratingMatch) return null
  const rating = Number(ratingMatch[1])
  if (rating < 1 || rating > 5) return null
  const countMatch = text.match(/(\d[\d,]*)\s+(?:Google\s+)?reviews/i)
  const link =
    html.match(/uddg=(https[^&"'\\]*google\.com\/maps[^&"'\\]*)/i) ||
    html.match(/href="(https:\/\/(?:www\.)?google\.com\/maps\/place[^"]+)"/i)
  return {
    rating,
    reviewCount: countMatch ? Number(countMatch[1]!.replace(/,/g, '')) : null,
    url: link ? decodeLink(link[1]!) : fallbackUrl,
    priceLevel: null,
  }
}

export function parseTripAdvisorSnippet(html: string, fallbackUrl: string): Json | null {
  if (!html) return null
  const text = plainText(html)
  const ratingMatch = text.match(/rated\s+(\d+(?:\.\d+)?)\s+of\s+5\s+on\s+Tripadvisor/i)
  if (!ratingMatch) return null
  const countMatch = text.match(/See\s+(\d[\d,]*)\s+unbiased reviews/i)
  const link =
    html.match(/uddg=(https[^&"'\\]*tripadvisor\.com[^&"'\\]*Restaurant_Review[^&"'\\]*)/i) ||
    html.match(/href="(https:\/\/www\.tripadvisor\.com\/Restaurant_Review[^"]+)"/i)
  return {
    rating: Number(ratingMatch[1]),
    reviewCount: countMatch ? Number(countMatch[1]!.replace(/,/g, '')) : null,
    url: link ? decodeLink(link[1]!) : fallbackUrl,
  }
}

export function parseYelpDishes(html: string): string[] {
  const dishes: string[] = []
  for (const pattern of [/"popularDishes":\s*\[([^\]]{10,2000})\]/, /"popularItems":\s*\[([^\]]{10,2000})\]/, /"recommendedDishes":\s*\[([^\]]{10,2000})\]/]) {
    const block = html.match(pattern)
    if (!block) continue
    for (const m of block[1]!.matchAll(/"(?:name|title|displayName)":"([^"]+)"/g)) {
      const name = m[1]!.replace(/\\u0026/g, '&')
      if (name.length > 2 && name.length < 60 && !dishes.includes(name)) dishes.push(name)
      if (dishes.length >= 3) break
    }
    if (dishes.length) return dishes.slice(0, 3)
  }
  for (const m of html.matchAll(/"menuItemName":"([^"]+)"/g)) {
    if (!dishes.includes(m[1]!)) dishes.push(m[1]!)
    if (dishes.length >= 3) break
  }
  return dishes
}

type Snippet = { text: string; url: string | null; source: string }

/** A snippet only counts as evidence if it mentions clean cooking or sourcing. */
const CLEAN_WORDS = /grass[-\s]?fed|pasture[-\s]?raised|beef tallow|\btallow\b|wild[-\s]?caught|wild salmon|avocado oil|seed[-\s]?oil|organic|farm[-\s]?to[-\s]?table/i
/** The search page repeating our own query (title, search box) is not evidence. */
const QUERY_ECHO = /site:|\bOR\b.*\bOR\b|&quot;|Skip to content/

function evidence(text: string): boolean {
  return text.length > 20 && CLEAN_WORDS.test(text) && !QUERY_ECHO.test(text)
}

export function parseKeywordSnippets(html: string, source: string): Snippet[] {
  if (!html) return []
  const out: Snippet[] = []
  for (const m of html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|td|span|div)>/gi)) {
    const text = m[1]!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    if (evidence(text)) out.push({ text: text.slice(0, 280), url: null, source })
    if (out.length >= 8) break
  }
  if (!out.length) {
    for (const m of html.matchAll(/<p class="b_(?:lineclamp\d|paractl|algoSlug)[^"]*"[^>]*>([\s\S]*?)<\/p>/gi)) {
      const text = m[1]!.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;|&#\d+;/g, ' ').replace(/\s+/g, ' ').trim()
      if (evidence(text)) out.push({ text: text.slice(0, 280), url: null, source })
      if (out.length >= 8) break
    }
  }
  for (const m of html.matchAll(/https?:\/\/(?:www\.)?opentable\.com\/[^\s"'&<>]+/gi)) {
    if (out.length >= 12) break
    out.push({ text: '', url: m[0].replace(/&amp;/g, '&'), source: 'opentable' })
  }
  if (source === 'tripadvisor') {
    for (const m of html.matchAll(/https?:\/\/(?:www\.)?tripadvisor\.com\/[^\s"'&<>]+/gi)) {
      if (out.length >= 12) break
      out.push({ text: '', url: m[0].replace(/&amp;/g, '&'), source: 'tripadvisor' })
    }
  }
  if (out.length) return out
  const plain = plainText(html)
  for (const key of ['grass-fed', 'grass fed', 'beef tallow', 'avocado oil', 'pasture', 'seed oil', 'wild salmon', 'salmon']) {
    const idx = plain.toLowerCase().indexOf(key)
    if (idx < 0) continue
    const text = plain.slice(Math.max(0, idx - 80), Math.min(plain.length, idx + 140)).trim()
    if (evidence(text)) out.push({ text, url: null, source })
  }
  return out.slice(0, 8)
}

// ---------- per-place ratings ----------

async function yelpRating(name: string, city: string, lat: number, lon: number, wantDishes: boolean): Promise<Json> {
  const key = process.env.YELP_API_KEY || ''
  const searchUrl = `https://www.yelp.com/search?find_desc=${encodeURIComponent(name)}&find_loc=${encodeURIComponent(city)}`
  if (key && Number.isFinite(lat) && Number.isFinite(lon)) {
    const data = await getJson(
      `https://api.yelp.com/v3/businesses/search?term=${encodeURIComponent(name)}&latitude=${lat}&longitude=${lon}&limit=1&sort_by=best_match`,
      { headers: { Authorization: `Bearer ${key}` } },
    )
    const biz = (data?.businesses as Json[] | undefined)?.[0]
    if (biz) {
      const out: Json = { rating: biz.rating ?? null, reviewCount: biz.review_count ?? null, url: biz.url ?? searchUrl, price: biz.price ?? null }
      if (wantDishes && typeof biz.url === 'string') out.dishes = parseYelpDishes((await getText(biz.url, browser)).text)
      return out
    }
  }
  // Page fallback (Yelp often blocks datacenter IPs; best effort).
  const html = (await getText(searchUrl, browser)).text
  const out: Json = {
    rating: html.match(/"rating":\s*(\d+(?:\.\d+)?)/) ? Number(html.match(/"rating":\s*(\d+(?:\.\d+)?)/)![1]) : null,
    reviewCount: html.match(/"reviewCount":\s*(\d+)/) ? Number(html.match(/"reviewCount":\s*(\d+)/)![1]) : null,
    url: html.match(/href="(\/biz\/[^"?]+)/) ? `https://www.yelp.com${html.match(/href="(\/biz\/[^"?]+)/)![1]}` : searchUrl,
    price: html.match(/"price":\s*"(\$+)"/)?.[1] ?? null,
  }
  if (wantDishes) out.dishes = parseYelpDishes(html)
  return out
}

async function tripadvisorRating(name: string, city: string): Promise<Json> {
  const fallback = `https://www.tripadvisor.com/Search?q=${encodeURIComponent(`${name} ${city} restaurant`)}`
  for (const query of [`${name} ${city} tripadvisor restaurant`, `"${name}" ${city} site:tripadvisor.com restaurant`]) {
    const parsed = parseTripAdvisorSnippet(await searchHtml(query), fallback)
    if (parsed) return parsed
  }
  return { rating: null, reviewCount: null, url: fallback }
}

async function googleRating(name: string, city: string, lat: number, lon: number): Promise<Json> {
  const fallback = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${city}`)}`
  const key = process.env.GOOGLE_PLACES_API_KEY || ''
  // Counted against the free monthly cap first; past it (or uncounted) only free search snippets are used.
  if (key && (await takeGoogleBudget('textSearchEnterprise')).allowed) {
    const body: Json = { textQuery: `${name} ${city}`.trim(), maxResultCount: 1 }
    if (Number.isFinite(lat) && Number.isFinite(lon)) body.locationBias = { circle: { center: { latitude: lat, longitude: lon }, radius: 500 } }
    const data = await getJson('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'places.displayName,places.rating,places.userRatingCount,places.googleMapsUri,places.priceLevel',
        referer: 'https://hunt4food.andrewcamero.com/',
      },
      body: JSON.stringify(body),
    })
    const hit = (data?.places as Json[] | undefined)?.[0]
    if (hit && hit.rating != null) {
      return {
        rating: hit.rating,
        reviewCount: hit.userRatingCount ?? null,
        url: hit.googleMapsUri ?? fallback,
        priceLevel: hit.priceLevel ?? null,
        matchedName: (hit.displayName as { text?: string } | undefined)?.text ?? null,
      }
    }
  }
  for (const query of [`${name} ${city} google maps restaurant`, `"${name}" ${city} site:google.com/maps restaurant`]) {
    const parsed = parseGoogleSnippet(await searchHtml(query), fallback, query)
    if (parsed) return parsed
  }
  return { rating: null, reviewCount: null, url: fallback, priceLevel: null }
}

// ---------- healthy discovery and reviews ----------

function yelpBiz(biz: Json, lane: string): Json {
  const coords = (biz.coordinates ?? {}) as Json
  const loc = (biz.location ?? {}) as Json
  return {
    id: biz.id ?? '',
    name: biz.name ?? '',
    lat: coords.latitude ?? null,
    lon: coords.longitude ?? null,
    address: ((loc.display_address as string[] | undefined) ?? []).join(', ') || loc.address1 || '',
    rating: biz.rating ?? null,
    reviewCount: biz.review_count ?? null,
    price: biz.price ?? null,
    url: biz.url ?? null,
    categories: ((biz.categories as Json[] | undefined) ?? []).map((c) => c.alias || c.title || '').filter(Boolean),
    phone: biz.display_phone || biz.phone || null,
    lane,
    source: 'yelp',
  }
}

async function healthyDiscover(city: string, lat: number, lon: number, radiusRaw: string): Promise<Json> {
  let radius = Number.parseInt(radiusRaw, 10)
  if (!Number.isFinite(radius) || radius < 500) radius = 8000
  radius = Math.min(radius, 40_000)
  const yelpKey = process.env.YELP_API_KEY || ''
  const yelp = (term: string, categories: string, lane: string) =>
    getJson(
      `https://api.yelp.com/v3/businesses/search?term=${encodeURIComponent(term)}&latitude=${lat}&longitude=${lon}&radius=${radius}&limit=10&categories=${encodeURIComponent(categories)}`,
      { headers: { Authorization: `Bearer ${yelpKey}` } },
    ).then((data) => ((data?.businesses as Json[] | undefined) ?? []).map((biz) => yelpBiz(biz, lane)))
  const ddg = (query: string, source: string) => searchHtml(query).then((html) => parseKeywordSnippets(html, source))

  const placeTasks: Array<Promise<Json[]>> = []
  if (yelpKey && Number.isFinite(lat) && Number.isFinite(lon)) {
    placeTasks.push(yelp('grass-fed avocado oil', 'salad,newamerican,healthmarkets', 'clean_cooking'))
    placeTasks.push(yelp('sushi sashimi poke', 'japanese,sushi,poke,vietnamese,thai,korean', 'protein'))
    placeTasks.push(yelp('wild salmon grass-fed steak beef tallow', 'seafood,steak,mediterranean,poke', 'protein'))
    // Clean juice bars (Pure Green, Clean Juice…) are part of the default healthy & clean list.
    placeTasks.push(yelp('organic cold pressed juice', 'juicebars,acaibowls', 'smoothie'))
  }
  // Google is searched by /api/discover already; no second Google call here (saves quota).
  const snippetTasks = [
    ddg(`"grass-fed" OR "beef tallow" OR "wild salmon" OR "avocado oil" restaurant ${city} site:opentable.com`, 'opentable'),
    ddg(`"grass-fed" OR "beef tallow" OR "avocado oil" OR "pasture-raised" restaurant ${city} site:tripadvisor.com`, 'tripadvisor'),
    ddg(`"${city}" restaurant "grass-fed" OR "pasture-raised" OR "beef tallow" OR "avocado oil" review`, 'google_snippet'),
  ]
  const [placeLists, snippetLists] = await Promise.all([Promise.all(placeTasks), Promise.all(snippetTasks)])
  const seen = new Set<string>()
  const places = placeLists.flat().filter((p) => {
    const key = p.id ? `${p.source}:${p.id}` : String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, '')
    if (!p.name || seen.has(key)) return false
    seen.add(key)
    return true
  })
  return { places, snippets: snippetLists.flat().slice(0, 16) }
}

async function healthyReviews(idsCsv: string, city: string, namesRaw: string): Promise<Json> {
  const ids = idsCsv.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12)
  const names = namesRaw.split('|')
  const key = process.env.YELP_API_KEY || ''
  const reviews: Record<string, Array<{ text: string; url: string | null; rating: number | null }>> = {}
  if (!key || !ids.length) return { reviews }
  const results = await Promise.all(
    ids.map((id) => getJson(`https://api.yelp.com/v3/businesses/${encodeURIComponent(id)}/reviews?limit=3`, { headers: { Authorization: `Bearer ${key}` } })),
  )
  const fallback: number[] = []
  results.forEach((data, i) => {
    if (!data) return void fallback.push(i)
    reviews[ids[i]!] = ((data.reviews as Json[] | undefined) ?? []).map((r) => ({
      text: String(r.text ?? ''),
      url: (r.url as string | undefined) ?? null,
      rating: (r.rating as number | undefined) ?? null,
    }))
  })
  await Promise.all(
    fallback.map(async (i) => {
      const name = names[i] || ids[i]!
      const html = await searchHtml(`"${name}" ${city} ("grass-fed" OR "beef tallow" OR "avocado oil" OR "pasture-raised") review`)
      reviews[ids[i]!] = parseKeywordSnippets(html, 'google_snippet').map((s) => ({ text: s.text, url: s.url, rating: null }))
    }),
  )
  return { reviews }
}

export async function proxyAnswer(params: URLSearchParams): Promise<Json> {
  const source = params.get('source') ?? ''
  const name = (params.get('name') ?? '').slice(0, 120)
  const city = (params.get('city') ?? '').slice(0, 100)
  const lat = Number.parseFloat(params.get('lat') ?? '')
  const lon = Number.parseFloat(params.get('lon') ?? '')
  switch (source) {
    case 'yelp':
      return yelpRating(name, city, lat, lon, params.get('dishes') === '1' || params.get('dishes') === 'true')
    case 'tripadvisor':
      return tripadvisorRating(name, city)
    case 'google':
      return googleRating(name, city, lat, lon)
    case 'healthyDiscover':
      return healthyDiscover(city, lat, lon, params.get('radius') ?? '')
    case 'healthyReviews':
      return healthyReviews(params.get('ids') ?? '', city, params.get('names') ?? '')
    case 'mapsBudget': {
      // One interactive Google map load; the app shows the free keyless embed when this says no.
      const decision = await takeGoogleBudget('dynamicMaps')
      return { allowed: decision.allowed, reason: decision.reason ?? null }
    }
    case 'budgetStatus':
      return googleBudgetStatus()
    default:
      return { error: 'Unknown source. Use yelp, tripadvisor, google, healthyDiscover, or healthyReviews.' }
  }
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'GET') return Response.json({ error: 'Method not allowed' }, { status: 405 })
    let body: Json
    try {
      body = await proxyAnswer(new URL(request.url).searchParams)
    } catch (error) {
      body = { error: error instanceof Error ? error.message : 'Lookup failed', rating: null, reviewCount: null, url: null }
    }
    // Budget answers are per call and must never be served from the shared cache.
    const source = new URL(request.url).searchParams.get('source') ?? ''
    const perCall = source === 'mapsBudget' || source === 'budgetStatus'
    return Response.json(body, { headers: { 'cache-control': body.error || perCall ? 'no-store' : SHARED_CACHE } })
  },
}
