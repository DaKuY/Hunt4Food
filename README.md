# Hunt4Food — Restaurant Finder

Hunt what’s good to eat nearby. Pick a place on the map, choose up to three cuisines, get ten ranked recommendations that taste great (including healthier picks), and open Google / Yelp / TripAdvisor for live reviews.

**Live app:** https://hunt4food.andrewcamero.com (lodge-gated; sign in at https://andrewcamero.com)

## Search (iPhone first)

The big search box is the main way in. Type what you want in plain words, or tap a quick pick:

- **"True Food Kitchen"**, **"smoothie bowl"**, **"salmon"**, **"grass fed burger no seed oils"** → the healthy hunt, with that focus
- **"healthy food Coppell"** or just **"Coppell"** → a town typed without "in"/"near" is recognized (it must match a real town name, so "birria" stays a food)
- **"Mexican near Coppell TX without seed oils"** → a regular cuisine search with the seed-oil filter
- No food named → healthy picks where you are

**Healthy first, then the next best.** Real food leads: True Food Kitchen–style clean kitchens and clean-food evidence (grass-fed, beef tallow, no seed oils, wild-caught, organic), then salmon, steak, seafood, Japanese/sushi/poke and other Asian kitchens, Mediterranean and plant-forward spots. **Clean juice bars** (Pure Green, Clean Juice, Nekter, local cold-pressed juiceries) hold up to two places in the default *Healthy & clean* list, 4th and 8th, one per brand, so a full list of restaurants never pushes them out. Sugary smoothie chains (Smoothie King, Tropical Smoothie) and order-at-the-counter spots (CAVA, Sweetgreen, Salata) stay out unless you pick *Smoothies & bowls* or ask for a *fast lunch*; choosing a kind of healthy (seafood, steak…) or typing "no smoothies" leaves juice bars out too. When fewer than ten turn up, the list is filled with clearly labeled **Next best** picks (whole-food-friendly kitchens). Pizza, burgers, wings, fried chicken, fast food, bars and dessert never appear.

**Sources.** Google Places is the main source (`/api/discover`, server key `GOOGLE_PLACES_API_KEY`), with Yelp alongside; the review helper (`/api/proxy`) adds Yelp searches plus OpenTable and TripAdvisor mentions (grass-fed, beef tallow, wild salmon) and reads reviews for evidence. Each Google query asks for 20 results (billed per request) with Google's editorial summary. Default healthy searches: "healthy restaurant", grass-fed steak, wild salmon, True Food Kitchen, sushi, beef tallow. **Find more** widens the search when the good options run out: about 15, then 20, then 25 miles, each round with fresh searches (Flower Child, steakhouse, poke; farm to table, Japanese, Mediterranean; Vietnamese, seafood, grass-fed burger) on Google, Yelp and the review helper. OpenStreetMap is used only when Google isn't connected or finds fewer than five places. Every card links to Google Maps, Yelp, OpenTable and TripAdvisor.

**Maps.** Always Google. With `VITE_GOOGLE_MAPS_API_KEY` (or a browser Places key with Maps JavaScript API enabled): the interactive map with numbered pins, brass pins for next-best picks, tap a pin for directions. Free up to 10,000 map loads a month ([pricing](https://developers.google.com/maps/billing-and-pricing/pricing)). Without a key, or if Google refuses it, a keyless Google Maps embed shows the area (picker) or the #1 pick (results).

### Google Maps setup (one-time)

1. Google Cloud Console → the project with your Places key → **APIs & Services → Library → Maps JavaScript API → Enable**
2. **Credentials → Create credentials → API key**. Restrict it: *Application restrictions* → Websites → `https://hunt4food.andrewcamero.com/*`; *API restrictions* → Maps JavaScript API
3. **Map Management → Create map ID** (JavaScript, Vector). Copy the ID
4. Vercel → Hunt4Food → Settings → Environment Variables: `VITE_GOOGLE_MAPS_API_KEY` and `VITE_GOOGLE_MAPS_MAP_ID` (Production + Preview), then redeploy
5. Optional: Billing → Budgets & alerts → a $1 budget alert, so you hear about it long before any charge

Google Places discovery with ratings and editorial summaries is the Text Search Enterprise + Atmosphere SKU: 1,000 free requests a month. Results are cached per city per day in the browser, so personal use stays within it.

## What it does

1. **City** — type a name or zoom the map to a neighborhood
2. **Food** — pick **Healthy** (green) for a live review hunt, up to 3 food types, and/or a keyword
3. **Results** — top 10 from OpenStreetMap, with “why recommended,” **Google / Yelp / TripAdvisor ratings**, website/menu links. Healthy mode also mines Yelp, Google, TripAdvisor, and OpenTable snippets for grass-fed, avocado oil, smoothie shops, and healthy salmon/chicken.
4. **My Taste** — mark Loved it / Not for me; profile stays in your browser (export/import JSON to move devices)
5. **Settings** — optional Google Places key override and a ratings check

Access is through the andrewcamero.com lodge: you must be logged in (`ac_session`). Data from OpenStreetMap via Photon + Overpass.

### Google ratings setup (one-time)

1. **Enable Places API (New)** on your Google Cloud project
2. Restrict the key to HTTP referrer `https://hunt4food.andrewcamero.com/*`
3. Add **`VITE_GOOGLE_PLACES_API_KEY`** on Vercel (and never prefix lodge secrets with `VITE_`)
4. The app caps Google rating lookups at **40/day** and **400/month** automatically

### Ratings note

- **Google**: Places Text Search via build-time secret or Settings override; hard daily/monthly caps; **cached until midnight UTC** (no repeat API calls same day)
- **Yelp & TripAdvisor**: from Hunt4Food's own server function `api/proxy.ts` (uses `YELP_API_KEY` and `GOOGLE_PLACES_API_KEY` from Vercel). It replaced the Google Apps Script proxy on 2026-11-29, so it deploys with every merge; nothing to redeploy by hand.

### Never billed by Google (hard caps)

Every Google call goes through `server/googleBudget.ts`, which counts it in a shared monthly counter (Upstash Redis, free) before the call is made. Caps sit 10% under Google's free monthly allowance: **900** restaurant searches (Text Search Enterprise + Atmosphere, free 1,000), **900** rating lookups (Text Search Enterprise, free 1,000) and **9,000** interactive map loads (Dynamic Maps, free 10,000). At a cap, Hunt4Food stops calling Google until the 1st (Pacific time) and uses Yelp, OpenStreetMap and the keyless Google embed; the results line says so. **Fail closed:** if the counter isn't connected or doesn't answer, Google isn't called at all. Settings shows this month's usage.

Setup (once): Vercel → Hunt4Food → **Storage** → Create → **Upstash for Redis** (free) → connect to the project (adds `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`, or `KV_REST_API_URL` / `KV_REST_API_TOKEN`) → redeploy. Belt and braces: set a Google Cloud budget alert and a daily quota on the Places API too.

### Account sync, the no-results list and the daily self-check (2026-11-30)

- **Your lists on every device**: "Loved it", "Not for me" and the Shortlist sync to the Base Camp account through `api/prefs.ts`, stored in the same Upstash store under a hashed per-member key. Without Upstash they stay on the device.
- **Searches that found nothing**: `api/insights.ts` keeps only the words of empty searches (no account, location or time), so the dish dictionary and spelling fixes can grow. Admins see the list in Settings.
- **Daily self-check**: `.github/workflows/health-check.yml` calls `api/health.ts` once a day (Google search via the free IDs-only call, the usage counter, Yelp). A failed run emails the repository owner. Setup (once): make up a long random string and save it as `HEALTHCHECK_SECRET` in Vercel (Hunt4Food → Settings → Environment Variables) **and** in GitHub (repo → Settings → Secrets and variables → Actions). Until both are set the job skips quietly.
- **Add to Home Screen**: `public/manifest.webmanifest` plus icons; Safari → Share → Add to Home Screen.

### Caching (what costs API calls)

- `/api/discover` and `/api/proxy` answers are **shared through Vercel's CDN for 24 hours** (`s-maxage=86400`). Coordinates are rounded to ~2 km, so every member searching the same area and phrases gets the cached answer without a new Google or Yelp call. Partial answers (a provider failed) are shared for 5 minutes only.
- Each phone keeps results for **3 hours** (never past midnight UTC), then asks again and gets the shared answer, so lists don't feel stuck all day.
- Google bills Text Search per request at the highest field tier asked for. Hunt4Food's field mask (ratings + editorial summary) is the Enterprise + Atmosphere SKU: 1,000 free requests a month, then $40 per 1,000. A fresh healthy search of a new area costs about 6 requests; repeats that day cost nothing.

## Lodge

Hunt4Food is a product behind the andrewcamero.com lodge (Base Camp). It does **not** host login, signup, or its own user database, and it follows the lodge's [product auth contract](https://github.com/DaKuY/andrewcamero.com-orchestrator/blob/main/docs/PRODUCT-AUTH-CONTRACT.md): Base Camp is the only verifier of `ac_session`.

| | |
| --- | --- |
| Origin | https://hunt4food.andrewcamero.com |
| Login | https://andrewcamero.com/login?next=https://hunt4food.andrewcamero.com |
| Cookie | `ac_session` (HttpOnly, set by Base Camp on `.andrewcamero.com`; never read in the browser) |
| Session check | `server/session.ts` forwards the cookie to `GET https://andrewcamero.com/api/session` (answers cached 15 s; outages never cached) |
| Access | Any logged-in lodge user (no Hunt4Food grant required) |
| Base Camp down | `503` with `Retry-After: 5`; never a login redirect |
| Catalog slug | `Hunt4Food` (not `food`) |
| Vercel | **this** Vite project only — not the lodge project |

The lodge catalog already has `Hunt4Food` (`live: true`, repo `DaKuY/Hunt4Food`). Do not add a second `apps.ts` row.

### Required env

Copy `.env.example` to `.env` (never commit `.env`). All values are non-secret:

```
COOKIE_DOMAIN=.andrewcamero.com
LODGE_ORIGIN=https://andrewcamero.com
APP_SLUG=Hunt4Food
```

**Do not add `AUTH_SECRET` to this Vercel project.** This app never verifies the cookie itself; if an older deployment still has the variable, delete it.

### Run against a local lodge

Run Base Camp on port 3000, then set `LODGE_ORIGIN=http://localhost:3000` and `COOKIE_DOMAIN=` (empty). `localhost` cookies are host-only and shared across ports, so a lodge session on `http://localhost:3000` is sent to `http://localhost:5173`.

```bash
npm install
npm run dev
npm test
npm run build
npm run preview   # also gated
```

Visiting this app without `ac_session` redirects to the lodge login. Node 22 LTS.

## Local development

```bash
npm install
npm run dev
```

Requires a running lodge (see above). Without a valid lodge session the UI never loads.

## Limits (honest)

- OpenStreetMap coverage varies by city; thin areas show a Google/Yelp fallback
- Yelp scores need `YELP_API_KEY` in Vercel; TripAdvisor scores come from public search snippets (best effort)
- Taste profiles are per-browser unless you export/import JSON
- Be polite to public Overpass/Photon services — the app caches and throttles

## Attribution

Place data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
