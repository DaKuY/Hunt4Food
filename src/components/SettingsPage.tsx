import { useEffect, useState } from 'react'
import { proxyGet } from '../lib/ratingsProxy'
import { accountSyncConnected } from '../lib/accountSync'
import { loadNoResults, type NoResultsReport } from '../lib/insights'
import { loadSettings, saveSettings } from '../lib/settings'

export function SettingsPage() {
  const initial = loadSettings()
  const [googleKey, setGoogleKey] = useState(() => initial.googlePlacesApiKey)
  const [message, setMessage] = useState<string | null>(null)
  const budget = useGoogleBudget()

  function save() {
    saveSettings({
      googlePlacesApiKey: googleKey.trim(),
      ratingsProxyUrl: '',
    })
    setMessage('Saved.')
  }


  return (
    <section className="step settings-page">
      <header className="step-header">
        <p className="eyebrow">Settings</p>
        <h2>Usage &amp; API keys</h2>
        <p className="lede">
          Searches run on Hunt4Food&apos;s own server, using the Google and Yelp keys set in Vercel. Answers
          are shared between everyone for a day, so repeat searches are free. Nothing to set up here.
        </p>
      </header>

      {message && <p className="banner">{message}</p>}

      <GoogleBudgetPanel budget={budget} />

      <h3 className="subhead">Your lists on every device</h3>
      <p className="muted small">
        {accountSyncConnected()
          ? 'On: “Loved it”, “Not for me” and your Shortlist follow your Base Camp account to any phone or computer.'
          : 'Off for now: your lists stay on this device. They sync automatically once the free Upstash store is connected in Vercel (the same one the Google usage counter uses).'}
      </p>
      <p className="muted small">
        Tip: in Safari tap Share → Add to Home Screen (Chrome: ⋮ → Install app) to open Hunt4Food like an app.
      </p>

      <NoResultsPanel />

      <h3 className="subhead">Google Places (optional)</h3>
      <label className="field">
        <span>Google Places API key (optional — price levels only)</span>
        <input
          type="password"
          value={googleKey}
          onChange={(e) => setGoogleKey(e.target.value)}
          placeholder="Leave blank to use the server key"
          autoComplete="off"
        />
      </label>
      <p className="muted small">
        Search works without this: the server uses <code>GOOGLE_PLACES_API_KEY</code> and{' '}
        <code>YELP_API_KEY</code> from Vercel.
      </p>

      <div className="btn-row">
        <button type="button" className="btn primary" onClick={save}>
          Save settings
        </button>
      </div>
    </section>
  )
}

type BudgetRow = { used: number; cap: number; free: number }
type BudgetStatus = { month: string; connected: boolean; usage: Record<string, BudgetRow> }
const BUDGET_LABELS: Record<string, string> = {
  textSearchAtmosphere: 'Restaurant searches',
  textSearchEnterprise: 'Single-place lookups',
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

/** Admins only: searches that found nothing, so the dish dictionary and spelling fixes can grow. */
function NoResultsPanel() {
  const [report, setReport] = useState<NoResultsReport | null | 'loading'>('loading')
  useEffect(() => {
    let cancelled = false
    void loadNoResults().then((r) => {
      if (!cancelled) setReport(r)
    })
    return () => {
      cancelled = true
    }
  }, [])
  if (report === 'loading' || report === null) return null
  return (
    <section className="no-results-panel">
      <h3 className="subhead">Searches that found nothing (admin)</h3>
      {!report.connected ? (
        <p className="muted small">Connect the free Upstash store in Vercel to start this list.</p>
      ) : (
        <>
          {[
            ['This month', report.thisMonth ?? []],
            ['Last month', report.lastMonth ?? []],
          ].map(([label, rows]) => (
            <div key={label as string}>
              <p className="muted small"><strong>{label as string}</strong></p>
              {(rows as Array<{ words: string; count: number }>).length ? (
                <ul className="small">
                  {(rows as Array<{ words: string; count: number }>).slice(0, 25).map((row) => (
                    <li key={row.words}>
                      “{row.words}” · {row.count}×
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">None yet.</p>
              )}
            </div>
          ))}
          <p className="muted small">Only the words are kept: no names, accounts or locations.</p>
        </>
      )}
    </section>
  )
}
