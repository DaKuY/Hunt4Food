import { useEffect, useRef } from 'react'
import { directionsUrl, googleMapId, loadGoogleMaps, onGoogleMapsAuthFailure } from '../lib/googleMapsLoader'
import type { MapBounds, RankedRestaurant } from '../lib/types'

// Result pins are styled in App.css (.price-pin); the area rectangle uses brass.
const BRASS = '#85632A'

type PinDetail = { entree: string | null; open: string | null; order: string | null; reserve: string | null }

/** Built with DOM nodes, never HTML strings: place names come from third-party listings. */
function infoContent(place: RankedRestaurant, rank: number, detail?: PinDetail): HTMLElement {
  const box = document.createElement('div')
  box.className = 'gmap-info'
  const title = document.createElement('strong')
  title.textContent = `${rank}. ${place.name}`
  box.append(title)
  for (const line of [detail?.entree ? `Avg entrée ${detail.entree}` : null, detail?.open, detail?.order ? `Order: ${detail.order}` : null]) {
    if (!line) continue
    const row = document.createElement('span')
    row.className = 'gmap-info-line'
    row.textContent = line
    box.append(row)
  }
  if (detail?.reserve && /^https:\/\//.test(detail.reserve)) {
    const reserve = document.createElement('a')
    reserve.href = detail.reserve
    reserve.target = '_blank'
    reserve.rel = 'noreferrer'
    reserve.textContent = 'Reserve'
    box.append(reserve)
  }
  if (place.nextBest) {
    const tag = document.createElement('span')
    tag.className = 'gmap-info-tag'
    tag.textContent = 'Next best'
    box.append(tag)
  }
  const link = document.createElement('a')
  link.href = directionsUrl(place)
  link.target = '_blank'
  link.rel = 'noreferrer'
  link.textContent = 'Directions'
  box.append(link)
  return box
}

type ResultsProps = {
  places: RankedRestaurant[]
  center: { lat: number; lon: number }
  details?: Record<string, PinDetail>
  onFail: () => void
}

/** A pin that reads "1 · ~$25": the rank and the average entrée. */
function pricePin(rank: number, entree: string | null, nextBest: boolean): HTMLElement {
  const pin = document.createElement('div')
  pin.className = `price-pin${nextBest ? ' price-pin--next' : ''}`
  pin.textContent = entree ? `${rank} · ${entree}` : String(rank)
  return pin
}

/** Numbered pins in result order; next-best picks in brass. Tap a pin for directions. */
export function GoogleResultsMap({ places, center, details = {}, onFail }: ResultsProps) {
  const ref = useRef<HTMLDivElement>(null)
  const onFailRef = useRef(onFail)
  onFailRef.current = onFail
  const placesKey = places.map((p) => `${p.id}:${p.nextBest ? 1 : 0}:${details[p.id]?.entree ?? ''}`).join(',')
  const detailsRef = useRef(details)
  detailsRef.current = details

  useEffect(() => onGoogleMapsAuthFailure(() => onFailRef.current()), [])

  useEffect(() => {
    let cancelled = false
    const markers: google.maps.marker.AdvancedMarkerElement[] = []
    loadGoogleMaps()
      .then(({ maps, marker }) => {
        if (cancelled || !ref.current) return
        const map = new maps.Map(ref.current, {
          center: { lat: center.lat, lng: center.lon },
          zoom: 13,
          mapId: googleMapId(),
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          // One finger scrolls the page on iPhone; two fingers move the map.
          gestureHandling: 'cooperative',
        })
        const info = new maps.InfoWindow()
        const bounds = new google.maps.LatLngBounds()
        places.forEach((place, index) => {
          const position = { lat: place.lat, lng: place.lon }
          const detail = detailsRef.current[place.id]
          const pinMarker = new marker.AdvancedMarkerElement({
            map,
            position,
            content: pricePin(index + 1, detail?.entree ?? null, Boolean(place.nextBest)),
            title: `${index + 1}. ${place.name}${detail?.entree ? `, average entrée ${detail.entree}` : ''}`,
          })
          pinMarker.addListener('click', () => {
            info.setContent(infoContent(place, index + 1, detailsRef.current[place.id]))
            info.open({ map, anchor: pinMarker })
          })
          markers.push(pinMarker)
          bounds.extend(position)
        })
        if (places.length > 1) map.fitBounds(bounds, 40)
      })
      .catch(() => {
        if (!cancelled) onFailRef.current()
      })
    return () => {
      cancelled = true
      for (const pinMarker of markers) pinMarker.map = null
    }
    // placesKey stands in for places: same ids and labels, same pins.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placesKey, center.lat, center.lon])

  return (
    <div className="map-shell results-map-shell">
      <div ref={ref} className="city-map results-map google-map" role="region" aria-label="Map of the results" />
    </div>
  )
}

type AreaProps = {
  center: [number, number]
  zoom: number
  rect: MapBounds | null
  onBounds: (bounds: MapBounds, center: { lat: number; lon: number }) => void
  onFail: () => void
}

/** The area picker: pan and zoom, and the visible area becomes the search box. */
export function GoogleAreaMap({ center, zoom, rect, onBounds, onFail }: AreaProps) {
  const ref = useRef<HTMLDivElement>(null)
  const mapRef = useRef<google.maps.Map | null>(null)
  const rectRef = useRef<google.maps.Rectangle | null>(null)
  const onBoundsRef = useRef(onBounds)
  onBoundsRef.current = onBounds
  const onFailRef = useRef(onFail)
  onFailRef.current = onFail

  const [lat, lon] = center
  useEffect(() => onGoogleMapsAuthFailure(() => onFailRef.current()), [])

  useEffect(() => {
    let cancelled = false
    let listener: google.maps.MapsEventListener | null = null
    loadGoogleMaps()
      .then(({ maps }) => {
        if (cancelled || !ref.current) return
        const map = new maps.Map(ref.current, {
          center: { lat, lng: lon },
          zoom,
          mapId: googleMapId(),
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          gestureHandling: 'greedy',
        })
        mapRef.current = map
        // Like the old map: report the area after the person moves it, not on first paint.
        let first = true
        listener = map.addListener('idle', () => {
          if (first) {
            first = false
            return
          }
          const b = map.getBounds()
          const c = map.getCenter()
          if (!b || !c) return
          const ne = b.getNorthEast()
          const sw = b.getSouthWest()
          onBoundsRef.current(
            { south: sw.lat(), west: sw.lng(), north: ne.lat(), east: ne.lng() },
            { lat: c.lat(), lon: c.lng() },
          )
        })
      })
      .catch(() => {
        if (!cancelled) onFailRef.current()
      })
    return () => {
      cancelled = true
      listener?.remove()
      rectRef.current?.setMap(null)
      rectRef.current = null
      mapRef.current = null
    }
    // A new center or zoom (search, location, recent city) rebuilds the map, like the old one.
  }, [lat, lon, zoom])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (!rect) {
      rectRef.current?.setMap(null)
      return
    }
    const bounds = { south: rect.south, west: rect.west, north: rect.north, east: rect.east }
    if (!rectRef.current) {
      rectRef.current = new google.maps.Rectangle({
        map,
        bounds,
        strokeColor: BRASS,
        strokeWeight: 2,
        fillColor: BRASS,
        fillOpacity: 0.08,
        clickable: false,
      })
    } else {
      rectRef.current.setBounds(bounds)
      rectRef.current.setMap(map)
    }
  })

  return <div ref={ref} className="city-map google-map" role="region" aria-label="Map: move it to choose an area" />
}
