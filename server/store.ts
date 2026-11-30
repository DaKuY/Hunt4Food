import { counterStore } from './googleBudget.js'

/**
 * The free Upstash Redis store (added from Vercel → Storage), shared by the Google usage counter,
 * account sync and the no-results log. Throws 'setup' when it isn't connected.
 */
type Env = Record<string, string | undefined>
export type StoreDeps = { env?: Env; fetchImpl?: typeof fetch }

export async function redisPipeline(
  commands: Array<Array<string | number>>,
  deps: StoreDeps = {},
): Promise<Array<{ result?: unknown; error?: string }>> {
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

/** A stable, non-reversible key for a member: the store never holds the Base Camp id itself. */
export async function memberKey(id: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`hunt4food:${id}`))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40)
}
