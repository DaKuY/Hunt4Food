/**
 * Report a search that found nothing (just its words) so Hunt4Food's dish dictionary and
 * spelling fixes can grow. Fire-and-forget; never blocks or bothers the member.
 */
export function reportNoResults(query: string): void {
  const text = query.trim()
  if (text.length < 2) return
  void fetch('/api/insights', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: text.slice(0, 120) }),
    keepalive: true,
  }).catch(() => {})
}

export type NoResultRow = { words: string; count: number }
export type NoResultsReport = { connected: boolean; thisMonth?: NoResultRow[]; lastMonth?: NoResultRow[] }

/** Admins only (others get null): this month's and last month's empty searches. */
export async function loadNoResults(): Promise<NoResultsReport | null> {
  const response = await fetch('/api/insights', { credentials: 'include' }).catch(() => null)
  if (!response?.ok) return null
  return (await response.json().catch(() => null)) as NoResultsReport | null
}
