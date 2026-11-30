import { readJson, writeJson } from './storage'
import { loadShortlist, loadTaste, saveShortlist, saveTaste, type ShortlistItem } from './taste'
import type { TastePlace } from './types'

/**
 * "Loved it", "Not for me" and the Shortlist follow the Base Camp account (2026-11-30).
 * The phone keeps its own copy (instant, works offline); /api/prefs keeps the account's copy.
 * First sync on a device merges both; after that the newer copy wins, so removals stick.
 */
export const SAVED_EVENT = 'hunt4food:saved'
export const PREFS_PULLED = 'hunt4food:prefs-pulled'
const SYNCED_KEYS = new Set(['taste', 'shortlist'])
const META_KEY = 'prefsSync'

type Meta = { updatedAt: number; syncedAt: number | null; connected?: boolean }
export type Snapshot = {
  updatedAt: number
  taste: { loved: TastePlace[]; skipped: TastePlace[]; dietaryPrefs: string[] }
  shortlist: ShortlistItem[]
}

const readMeta = (): Meta => readJson<Meta>(META_KEY, { updatedAt: 0, syncedAt: null })
const writeMeta = (meta: Meta) => writeJson(META_KEY, meta)

function snapshot(): Snapshot {
  const taste = loadTaste()
  return {
    updatedAt: readMeta().updatedAt,
    taste: { loved: taste.loved, skipped: taste.skipped, dietaryPrefs: taste.dietaryPrefs },
    shortlist: loadShortlist(),
  }
}

/** Union by id; on a clash the newer entry (savedAt) wins. Newest first. */
function unionById<T extends { id: string; savedAt?: string }>(a: T[], b: T[]): T[] {
  const byId = new Map<string, T>()
  for (const item of [...a, ...b]) {
    const seen = byId.get(item.id)
    if (!seen || (item.savedAt ?? '') > (seen.savedAt ?? '')) byId.set(item.id, item)
  }
  return [...byId.values()].sort((x, y) => (y.savedAt ?? '').localeCompare(x.savedAt ?? ''))
}

export function mergeSnapshots(local: Snapshot, remote: Snapshot): Snapshot {
  return {
    updatedAt: Math.max(local.updatedAt, remote.updatedAt, Date.now()),
    taste: {
      loved: unionById(local.taste.loved, remote.taste.loved).slice(0, 80),
      skipped: unionById(local.taste.skipped, remote.taste.skipped).slice(0, 80),
      dietaryPrefs: [...new Set([...local.taste.dietaryPrefs, ...remote.taste.dietaryPrefs])],
    },
    shortlist: unionById(local.shortlist as Array<ShortlistItem & { savedAt?: string }>, remote.shortlist as Array<ShortlistItem & { savedAt?: string }>).slice(0, 40),
  }
}

let applying = false
let pushTimer = 0
let fetcher: typeof fetch = (...args) => fetch(...args)

function apply(next: Snapshot) {
  applying = true
  try {
    const taste = loadTaste()
    saveTaste({ ...taste, loved: next.taste.loved, skipped: next.taste.skipped, dietaryPrefs: next.taste.dietaryPrefs as typeof taste.dietaryPrefs })
    saveShortlist(next.shortlist)
  } finally {
    applying = false
  }
  window.dispatchEvent(new CustomEvent(PREFS_PULLED))
}

async function push(next: Snapshot): Promise<boolean> {
  const response = await fetcher('/api/prefs', {
    method: 'PUT',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(next),
  }).catch(() => null)
  const body = response?.ok ? ((await response.json().catch(() => null)) as { saved?: boolean } | null) : null
  if (body?.saved) writeMeta({ ...readMeta(), updatedAt: next.updatedAt, syncedAt: Date.now(), connected: true })
  return Boolean(body?.saved)
}

function onSaved(event: Event) {
  const key = (event as CustomEvent<{ key: string }>).detail?.key
  if (applying || !key || !SYNCED_KEYS.has(key)) return
  writeMeta({ ...readMeta(), updatedAt: Date.now() })
  if (readMeta().connected === false) return
  window.clearTimeout(pushTimer)
  pushTimer = window.setTimeout(() => void push(snapshot()), 1500)
}

/** Once per app start: bring this device and the account up to date, then keep pushing changes. */
export async function startAccountSync(fetchImpl?: typeof fetch): Promise<'on' | 'off'> {
  if (fetchImpl) fetcher = fetchImpl
  window.removeEventListener(SAVED_EVENT, onSaved)
  window.addEventListener(SAVED_EVENT, onSaved)
  const response = await fetcher('/api/prefs', { credentials: 'include' }).catch(() => null)
  const body = response?.ok ? ((await response.json().catch(() => null)) as { connected?: boolean; prefs?: Snapshot | null } | null) : null
  if (!body?.connected) {
    writeMeta({ ...readMeta(), connected: false })
    return 'off'
  }
  writeMeta({ ...readMeta(), connected: true })
  const meta = readMeta()
  const local = snapshot()
  const remote = body.prefs
  if (!remote) {
    await push({ ...local, updatedAt: local.updatedAt || Date.now() })
  } else if (meta.syncedAt == null) {
    const merged = mergeSnapshots(local, remote)
    apply(merged)
    await push(merged)
  } else if (remote.updatedAt > meta.updatedAt) {
    apply(remote)
    writeMeta({ ...readMeta(), updatedAt: remote.updatedAt, syncedAt: Date.now() })
  } else if (meta.updatedAt > remote.updatedAt) {
    await push(local)
  }
  return 'on'
}

/** For Settings: is sync working on this device? */
export function accountSyncConnected(): boolean | null {
  const meta = readMeta()
  return meta.connected ?? null
}
