/**
 * Hard monthly caps on Google usage so Hunt4Food never leaves Google's free allowance.
 *
 * Every Google call the app can make is counted here first, across all members and all
 * server instances, in a shared counter (Upstash Redis: free, added from Vercel → Storage).
 * Once a month's safe cap is reached, the app stops calling Google until the 1st and uses
 * Yelp, OpenStreetMap and the keyless Google map embed instead.
 *
 * Fail closed: if the counter isn't connected or doesn't answer, Google is not called at all,
 * because an uncounted call is the one that could cost money.
 *
 * Free monthly allowances (developers.google.com/maps/billing-and-pricing/pricing, 2026-11):
 *   Text Search Enterprise + Atmosphere (restaurant search with ratings + descriptions): 1,000
 *   Text Search Enterprise (single-place rating lookups):                               1,000
 *   Dynamic Maps (interactive map loads):                                              10,000
 * Caps leave a 10% margin for clock skew and in-flight requests.
 */

export type GoogleSku = 'textSearchAtmosphere' | 'textSearchEnterprise' | 'dynamicMaps'

export const GOOGLE_FREE_MONTHLY: Record<GoogleSku, number> = {
  textSearchAtmosphere: 1_000,
  textSearchEnterprise: 1_000,
  dynamicMaps: 10_000,
}

export const GOOGLE_SAFE_CAP: Record<GoogleSku, number> = {
  textSearchAtmosphere: 900,
  textSearchEnterprise: 900,
  dynamicMaps: 9_000,
}

export type BudgetDecision = {
  allowed: boolean
  used: number
  cap: number
  /** Why Google was not called: the month's cap, or the counter isn't set up / didn't answer. */
  reason?: 'limit' | 'setup' | 'unavailable'
}

type Env = Record<string, string | undefined>
type Deps = { env?: Env; fetchImpl?: typeof fetch; now?: Date }

/** Upstash REST credentials, under either name Vercel's integrations use. */
export function counterStore(env: Env = process.env): { url: string; token: string } | null {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || ''
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || ''
  return url && token ? { url: url.replace(/\/$/, ''), token } : null
}

/** Google's free usage resets with the calendar month in Pacific time. */
export function billingMonth(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).formatToParts(now)
  const year = parts.find((p) => p.type === 'year')?.value
  const month = parts.find((p) => p.type === 'month')?.value
  return `${year}-${month}`
}

const counterKey = (sku: GoogleSku, month: string) => `hunt4food:google:${sku}:${month}`
const FORTY_DAYS = 40 * 24 * 60 * 60

async function redis(commands: Array<Array<string | number>>, deps: Deps): Promise<Array<{ result?: unknown; error?: string }>> {
  const store = counterStore(deps.env)
  if (!store) throw new Error('setup')
  const response = await (deps.fetchImpl ?? fetch)(`${store.url}/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${store.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(2_500),
  })
  if (!response.ok) throw new Error('unavailable')
  return (await response.json()) as Array<{ result?: unknown; error?: string }>
}

/**
 * Counts `count` Google requests of this SKU and says whether they may be made.
 * The increment is atomic, so many members searching at once can't overshoot the cap.
 */
export async function takeGoogleBudget(sku: GoogleSku, count = 1, deps: Deps = {}): Promise<BudgetDecision> {
  const cap = GOOGLE_SAFE_CAP[sku]
  const key = counterKey(sku, billingMonth(deps.now))
  try {
    const [incr] = await redis([['INCRBY', key, count], ['EXPIRE', key, FORTY_DAYS]], deps)
    const used = Number(incr?.result)
    if (!Number.isFinite(used)) return { allowed: false, used: 0, cap, reason: 'unavailable' }
    return used <= cap ? { allowed: true, used, cap } : { allowed: false, used, cap, reason: 'limit' }
  } catch (error) {
    const reason = (error as Error).message === 'setup' ? 'setup' : 'unavailable'
    return { allowed: false, used: 0, cap, reason }
  }
}

/** This month's usage per SKU, for the Settings page. */
export async function googleBudgetStatus(deps: Deps = {}): Promise<{
  month: string
  connected: boolean
  usage: Record<GoogleSku, { used: number; cap: number; free: number }>
}> {
  const month = billingMonth(deps.now)
  const skus = Object.keys(GOOGLE_SAFE_CAP) as GoogleSku[]
  const usage = Object.fromEntries(skus.map((sku) => [sku, { used: 0, cap: GOOGLE_SAFE_CAP[sku], free: GOOGLE_FREE_MONTHLY[sku] }])) as Record<
    GoogleSku,
    { used: number; cap: number; free: number }
  >
  try {
    const [mget] = await redis([['MGET', ...skus.map((sku) => counterKey(sku, month))]], deps)
    const values = Array.isArray(mget?.result) ? (mget!.result as Array<string | null>) : []
    skus.forEach((sku, i) => (usage[sku].used = Number(values[i] ?? 0) || 0))
    return { month, connected: true, usage }
  } catch {
    return { month, connected: false, usage }
  }
}

/** Short reason shown in the app when Google was skipped. */
export function pausedMessage(reason: BudgetDecision['reason']): string {
  if (reason === 'limit') return 'Google paused until the 1st to stay within the free allowance'
  if (reason === 'setup') return 'Google paused: connect the free usage counter (Upstash) in Vercel'
  return 'Google paused: usage counter not answering'
}
