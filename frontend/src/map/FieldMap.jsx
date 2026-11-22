import L from 'leaflet'
import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, Marker, Polygon, TileLayer, Tooltip, ZoomControl, useMap } from 'react-leaflet'
import { statusOf } from '../api.js'
import { fenceRing } from '../lib/geo.js'
import { Icon } from '../ui.jsx'

const BASES = {
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics',
    maxNativeZoom: 18,
  },
  map: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxNativeZoom: 19,
  },
}
const WORLD = [[-89, -179.9], [-89, 179.9], [89, 179.9], [89, -179.9]]
const PAD = { paddingTopLeft: [60, 115], paddingBottomRight: [60, 50], maxZoom: 19 } // room for the toolbar and fence labels
const DEFAULT_CENTER = [27.724076, 85.544278]

const load = (k, d) => { try { return localStorage.getItem(k) ?? d } catch { return d } }
const save = (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } }

// Ear-tag marker. One cached icon per look so frequent re-renders (replay) don't rebuild the DOM.
const icons = new Map()
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
function tagIcon(tag, status, selected) {
  const key = `${tag}|${status}|${selected}`
  if (!icons.has(key)) icons.set(key, L.divIcon({
    className: 'tag-marker', iconSize: [0, 0], iconAnchor: [0, 0],
    html: `<div class="eartag-pin${selected ? ' is-selected' : ''}"><span class="eartag s-${status}"><i></i><b>${esc(tag)}</b></span></div>`,
  }))
  return icons.get(key)
}

function labelIcon(name) {
  const key = 'label|' + name
  if (!icons.has(key)) icons.set(key, L.divIcon({
    className: 'tag-marker', iconSize: [0, 0], iconAnchor: [0, 0],
    html: `<span class="fence-label">${esc(name)}</span>`,
  }))
  return icons.get(key)
}

function points(fences, animals) {
  return {
    field: fences.flatMap(fenceRing),
    cattle: animals.filter(a => a.reading).map(a => [a.reading.lat, a.reading.lon]),
  }
}

// Fit once per fitKey when data first arrives; after that the user owns the camera.
function AutoFit({ pts, fitKey }) {
  const map = useMap()
  const done = useRef(null)
  useEffect(() => {
    const all = [...pts.field, ...pts.cattle]
    if (done.current === fitKey || !all.length) return
    map.invalidateSize() // the container may have changed size in the same render
    map.fitBounds(all, PAD)
    done.current = fitKey
  }, [pts, fitKey, map])
  return null
}

// Keep Leaflet's idea of the container size in step with CSS layout changes.
function SizeWatch() {
  const map = useMap()
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize())
    ro.observe(map.getContainer())
    return () => ro.disconnect()
  }, [map])
  return null
}

/**
 * Satellite/street map with the pasture spotlit: everything outside the fences is dimmed and each
 * fence is drawn as high-visibility survey tape. Cattle are ear-tag markers coloured by status.
 */
export default function FieldMap({
  fences, animals = [], now, selected, onSelect, fitKey = 'map', hideFence, children, className = '',
  onMap,
}) {
  const [map, setMap] = useState(null)
  const [base, setBase] = useState(() => load('base', 'satellite'))
  const [spot, setSpot] = useState(() => load('spot', '1') === '1')
  const pts = useMemo(() => points(fences, animals), [fences, animals])
  const shown = fences.filter(f => f.id !== hideFence)
  const rings = shown.map(fenceRing)

  useEffect(() => { if (map && onMap) onMap(map) }, [map, onMap])

  const pickBase = b => { setBase(b); save('base', b) }
  const toggleSpot = () => { setSpot(!spot); save('spot', spot ? '0' : '1') }
  const locate = () => {
    const sel = animals.find(a => a.tag === selected && a.reading)
    if (sel) return map.flyTo([sel.reading.lat, sel.reading.lon], 19, { duration: 0.7 })
    if (pts.cattle.length === 1) return map.flyTo(pts.cattle[0], 19, { duration: 0.7 })
    map.flyToBounds(pts.cattle, { ...PAD, duration: 0.7 })
  }
  const field = () => map.flyToBounds(pts.field, { ...PAD, duration: 0.7 })

  return (
    <div className={'fieldmap ' + className}>
      <MapContainer center={DEFAULT_CENTER} zoom={17} maxZoom={20} zoomControl={false} ref={setMap} className="fieldmap-canvas">
        <TileLayer key={base} {...BASES[base]} maxZoom={20} />
        <ZoomControl position="bottomright" />
        {spot && rings.length > 0 && (
          // ponytail: overlapping fences cancel out under even-odd fill; merge rings if pastures ever overlap.
          <Polygon positions={[WORLD, ...rings]} interactive={false}
            pathOptions={{ stroke: false, fillColor: '#07100a', fillOpacity: base === 'satellite' ? 0.55 : 0.4 }} />
        )}
        {shown.map((f, i) => (
          <Polygon key={'c' + f.id} positions={rings[i]} interactive={false}
            pathOptions={{ color: '#111', weight: 8, opacity: 0.45, fill: false }} />
        ))}
        {shown.map((f, i) => (
          <Polygon key={f.id} positions={rings[i]} interactive={false}
            pathOptions={{ color: '#f5b800', weight: 3.5, dashArray: '14 8', fillColor: '#f5b800', fillOpacity: spot ? 0.04 : 0.12 }} />
        ))}
        {/* Name tag pinned to the fence's northern edge, clear of the cattle inside it */}
        {shown.map((f, i) => {
          const top = rings[i].reduce((a, p) => (p[0] > a[0] ? p : a))
          return <Marker key={'l' + f.id} position={top} icon={labelIcon(f.name)} interactive={false} keyboard={false} />
        })}
        {children}
        {animals.filter(a => a.reading).map(a => {
          const s = statusOf(a, now)
          return (
            <Marker key={a.tag} position={[a.reading.lat, a.reading.lon]} icon={tagIcon(a.tag, s, a.tag === selected)}
              zIndexOffset={s === 'out' ? 1000 : a.tag === selected ? 500 : 0}
              eventHandlers={{ click: () => onSelect?.(a.tag) }} keyboard title={`${a.name}: ${s}`}>
              <Tooltip direction="top" offset={[0, -44]}>{a.name} · {a.reading.distance_m} m</Tooltip>
            </Marker>
          )
        })}
        <AutoFit pts={pts} fitKey={fitKey} />
        <SizeWatch />
      </MapContainer>

      <div className="maptools" role="toolbar" aria-label="Map view">
        <button className="tool" onClick={locate} disabled={!map || !pts.cattle.length}
          title={pts.cattle.length ? 'Zoom to the cattle' : 'No positions received yet'}>
          <Icon name="locate" /><span>Locate cattle</span>
        </button>
        <button className="tool" onClick={field} disabled={!map || !pts.field.length}
          title={pts.field.length ? 'Zoom out to every fence' : 'No fences yet'}>
          <Icon name="frame" /><span>Whole field</span>
        </button>
        <div className="tool-seg" role="group" aria-label="Base map">
          <button aria-pressed={base === 'satellite'} onClick={() => pickBase('satellite')}>Satellite</button>
          <button aria-pressed={base === 'map'} onClick={() => pickBase('map')}>Map</button>
        </div>
        <button className="tool" aria-pressed={spot} onClick={toggleSpot} title="Dim everything outside the fences">
          <Icon name="spot" /><span>Highlight field</span>
        </button>
      </div>
    </div>
  )
}
