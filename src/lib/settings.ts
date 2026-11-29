import { readJson, writeJson } from './storage'

export type AppSettings = {
  googlePlacesApiKey: string
  ratingsProxyUrl: string
}

const KEY = 'settings'

export function loadSettings(): AppSettings {
  const fromStorage = readJson<Partial<AppSettings>>(KEY, {})
  const googleFromEnv = import.meta.env.VITE_GOOGLE_PLACES_API_KEY as string | undefined
  return {
    googlePlacesApiKey: fromStorage.googlePlacesApiKey || googleFromEnv || '',
    // Retired: ratings use the app's own /api/proxy. Kept so older saved settings still load.
    ratingsProxyUrl: '',
  }
}

export function saveSettings(settings: AppSettings): void {
  writeJson(KEY, settings)
}
