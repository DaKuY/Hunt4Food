const PREFIX = 'openplate:'

/** Bump to wipe all cached API responses on next app load. */
export const CACHE_GENERATION = 4

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Quota or private mode — ignore
  }
  // Account sync listens for taste / shortlist saves (accountSync.ts).
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hunt4food:saved', { detail: { key } }))
  }
}

type CacheEntry<T> = {
  savedAt: number
  ttlMs: number
  value: T
}

export function readCache<T>(key: string): T | null {
  const entry = readJson<CacheEntry<T> | null>(`cache:${key}`, null)
  if (!entry) return null
  if (Date.now() - entry.savedAt > entry.ttlMs) return null
  return entry.value
}

/** Return cached data even after TTL, up to maxAgeMs since it was saved. */
export function readStaleCache<T>(key: string, maxAgeMs: number): T | null {
  const entry = readJson<CacheEntry<T> | null>(`cache:${key}`, null)
  if (!entry) return null
  if (Date.now() - entry.savedAt > maxAgeMs) return null
  return entry.value
}

export function writeCache<T>(key: string, value: T, ttlMs: number): void {
  writeJson(`cache:${key}`, {
    savedAt: Date.now(),
    ttlMs,
    value,
  } satisfies CacheEntry<T>)
}

/** UTC calendar date YYYY-MM-DD — used to bucket daily caches. */
export function utcDayKey(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Milliseconds until end of current UTC day (minimum 1 minute). */
export function cacheTtlUntilEndOfUtcDay(): number {
  const now = new Date()
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)
  return Math.max(60_000, end - now.getTime())
}

/**
 * How long a phone keeps search results: 3 hours (never past midnight UTC). The shared server
 * cache holds the same answers for a day, so a fresh phone lookup is still free and fast;
 * this only keeps lists from feeling stuck all day.
 */
export function phoneCacheTtl(): number {
  return Math.min(3 * 60 * 60 * 1000, cacheTtlUntilEndOfUtcDay())
}

/** Clear every cached API response when CACHE_GENERATION increases. */
export function ensureCacheGeneration(): void {
  const current = readJson<number>('cacheGeneration', 0)
  if (current >= CACHE_GENERATION) return
  try {
    const toRemove: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const full = localStorage.key(i)
      if (!full?.startsWith(PREFIX + 'cache:')) continue
      toRemove.push(full)
    }
    toRemove.forEach((k) => localStorage.removeItem(k))
    writeJson('cacheGeneration', CACHE_GENERATION)
  } catch {
    // private mode — ignore
  }
}

/** Drop expired cache keys to keep localStorage lean. */
export function pruneExpiredCache(): void {
  try {
    const toRemove: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const full = localStorage.key(i)
      if (!full?.startsWith(PREFIX + 'cache:')) continue
      const raw = localStorage.getItem(full)
      if (!raw) continue
      try {
        const entry = JSON.parse(raw) as CacheEntry<unknown>
        if (Date.now() - entry.savedAt > entry.ttlMs) toRemove.push(full)
      } catch {
        toRemove.push(full)
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k))
  } catch {
    // ignore
  }
}
