import { useEffect, useState } from 'react'
import { proxyGet } from '../lib/ratingsProxy'
import { loadSettings, saveSettings } from '../lib/settings'

export function SettingsPage() {
  const initial = loadSettings()
  const [googleKey, setGoogleKey] = useState(() => initial.googlePlacesApiKey)
  const [message, setMessage] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const budget = useGoogleBudget()

  function save() {
    saveSettings({
      googlePlacesApiKey: googleKey.trim(),
      ratingsProxyUrl: '',
    })
    setMessage('Saved.')
    setTestResult(null)
  }

  async function testProxy() {
    setTesting(true)
    setTestResult(null)
    try {
      const settings = loadSettings()
      const googleParams: Record<string, string> = {
        source: 'google',
        name: 'Pizzeria',
        city: 'San Francisco',
        lat: '37.7749',
        lon: '-122.4194',
      }
      if (settings.googlePlacesApiKey) googleParams.googleKey = settings.googlePlacesApiKey

      const [yelp, ta, google] = await Promise.all([
        proxyGet<{ rating?: number | null; reviewCount?: number | null; price?: string | null; error?: string }>({
          source: 'yelp',
          name: 'Pizzeria',
          city: 'San Francisco',
          lat: '37.7749',
          lon: '-122.4194',
        }),
        proxyGet<{ rating?: number | null; reviewCount?: number | null; error?: string }>({
          source: 'tripadvisor',
          name: 'Pizzeria',
          city: 'San Francisco',
        }),
        proxyGet<{ rating?: number | null; reviewCount?: number | null; priceLevel?: string | null; error?: string }>(
          googleParams,
        ),
      ])
      const yelpText =
        yelp.rating != null
          ? `Yelp ${yelp.rating}★${yelp.price ? ` ${yelp.price}` : ''}`
          : yelp.error || 'Yelp: no rating'
      const taText =
        ta.rating != null
          ? `TripAdvisor ${ta.rating}★ (${ta.reviewCount ?? '?'} reviews)`
          : ta.error || 'TripAdvisor: no rating'
      const googleText =
        google.rating != null
          ? `Google ${google.rating}★ (${google.reviewCount ?? '?'} reviews)`
          : google.error || 'Google: no rating'
      setTestResult(`${googleText} · ${yelpText} · ${taText}`)
    } catch (e) {
      setTestResult(`Ratings check failed: ${(e as Error).message}`)
    } finally {
      setTesting(false)
    }
  }

  return (
    <section className="step settings-page">
      <header className="step-header">
        <p className="eyebrow">Settings</p>
        <h2>Ratings &amp; API keys</h2>
        <p className="lede">
          Google, Yelp and TripAdvisor ratings come from Hunt4Food&apos;s own server, using the keys set in
          Vercel. Answers are shared between everyone for a day, so repeat lookups are free. Nothing to set
          up here.
        </p>
      </header>

      {message && <p className="banner">{message}</p>}

      <GoogleBudgetPanel budget={budget} />

      <h3 className="subhead">Google Places (optional)</h3>
      <label className="field">
        <span>Google Places API key (optional — price levels only)</span>
        <input
          type="password"
          value={googleKey}
          onChange={(e) => setGoogleKey(e.target.value)}
          placeholder="Leave blank — ratings use search snippets by default"
          autoComplete="off"
        />
      </label>
      <p className="muted small">
        Ratings work without this: the server uses <code>GOOGLE_PLACES_API_KEY</code> and{' '}
        <code>YELP_API_KEY</code> from Vercel.
      </p>

      <div className="btn-row">
        <button type="button" className="btn primary" onClick={save}>
          Save settings
        </button>
        <button type="button" className="btn ghost" onClick={() => void testProxy()} disabled={testing}>
          {testing ? 'Testing…' : 'Test ratings'}
        </button>
      </div>
      {testResult && <p className="muted small">{testResult}</p>}
    </section>
  )
}

type BudgetRow = { used: number; cap: number; free: number }
type BudgetStatus = { month: string; connected: boolean; usage: Record<string, BudgetRow> }
const BUDGET_LABELS: Record<string, string> = {
  textSearchAtmosphere: 'Restaurant searches',
  textSearchEnterprise: 'Rating lookups',
  dynamicMaps: 'Interactive map loads',
}

/** This month's Google usage from the server counter (shared by every member). */
function useGoogleBudget(): BudgetStatus | null | 'error' {
  const [status, setStatus] = useState<BudgetStatus | null | 'error'>(null)
  useEffect(() => {
    let cancelled = false
    proxyGet<BudgetStatus>({ source: 'budgetStatus' })
      .then((data) => !cancelled && setStatus(data))
      .catch(() => !cancelled && setStatus('error'))
    return () => {
      cancelled = true
    }
  }, [])
  return status
}

function GoogleBudgetPanel({ budget }: { budget: BudgetStatus | null | 'error' }) {
  if (budget === null) return <p className="muted small">Checking this month&apos;s Google usage…</p>
  if (budget === 'error' || !budget.connected) {
    return (
      <p className="banner warn">
        Google is paused: the free usage counter isn&apos;t connected, and Hunt4Food never calls Google uncounted.
        In Vercel → Hunt4Food → Storage, add <strong>Upstash for Redis</strong> (free) and redeploy.
      </p>
    )
  }
  return (
    <div className="banner">
      <p>
        <strong>Google this month ({budget.month})</strong>: Hunt4Food stops at the cap below, under Google&apos;s free
        allowance, so it never bills.
      </p>
      <ul className="muted small">
        {Object.entries(budget.usage).map(([sku, row]) => (
          <li key={sku}>
            {BUDGET_LABELS[sku] ?? sku}: {row.used.toLocaleString()} of {row.cap.toLocaleString()} (free up to{' '}
            {row.free.toLocaleString()})
          </li>
        ))}
      </ul>
    </div>
  )
}
