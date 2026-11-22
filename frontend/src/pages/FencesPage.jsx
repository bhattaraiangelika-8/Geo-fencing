import L from 'leaflet'
import { useEffect, useRef, useState } from 'react'
import { useMap } from 'react-leaflet'
import { api } from '../api.js'
import { area, coord } from '../lib/format.js'
import { centroid, circlePoints, metres, perimeter, shapeArea } from '../lib/geo.js'
import { href } from '../lib/route.js'
import FieldMap from '../map/FieldMap.jsx'
import { EarTag, Icon } from '../ui.jsx'

const EDIT_STYLE = { color: '#38bdf8', weight: 3, fillColor: '#38bdf8', fillOpacity: 0.18, dashArray: null }
const PAD = { paddingTopLeft: [60, 115], paddingBottomRight: [60, 50], maxZoom: 19 } // room for the toolbar and fence labels
const toPts = layer => layer.getLatLngs()[0].map(p => [+p.lat.toFixed(7), +p.lng.toFixed(7)])

/**
 * Leaflet-Geoman editing for one session. session.start = existing shape to reshape, or null to draw.
 * Every change is reported as a draft: { kind: 'polygon', points } | { kind: 'circle', center, radius }.
 */
function ShapeEditor({ session, draft, onDraft }) {
  const map = useMap()
  const layerRef = useRef(null)

  useEffect(() => {
    if (!session) return
    let layer
    const report = l => onDraft(l instanceof L.Circle
      ? { kind: 'circle', center: [+l.getLatLng().lat.toFixed(7), +l.getLatLng().lng.toFixed(7)], radius: Math.round(l.getRadius()) }
      : { kind: 'polygon', points: toPts(l) })
    const watch = l => {
      layer = layerRef.current = l
      l.setStyle(EDIT_STYLE)
      l.pm.enable({ allowSelfIntersection: false })
      l.on('pm:edit', () => report(l))
      report(l)
    }
    const s = session.start
    if (s) {
      watch((s.kind === 'circle' ? L.circle(s.center, { radius: s.radius }) : L.polygon(s.points)).addTo(map))
      map.flyToBounds(layer.getBounds(), { ...PAD, duration: 0.5 })
    } else {
      const opts = { allowSelfIntersection: false, pathOptions: EDIT_STYLE, templineStyle: EDIT_STYLE, hintlineStyle: EDIT_STYLE }
      map.pm.enableDraw(session.kind === 'circle' ? 'Circle' : 'Polygon', opts)
      map.once('pm:create', e => { map.pm.disableDraw(); watch(e.layer) })
    }
    return () => { map.pm.disableDraw(); map.off('pm:create'); layer?.remove(); layerRef.current = null }
  }, [session, map, onDraft])

  // Typed radius/centre values move the circle on the map.
  useEffect(() => {
    const l = layerRef.current
    if (!(l instanceof L.Circle) || draft?.kind !== 'circle') return
    const c = l.getLatLng()
    if (l.getRadius() === draft.radius && c.lat === draft.center[0] && c.lng === draft.center[1]) return
    l.pm.disable(); l.setLatLng(draft.center); l.setRadius(draft.radius); l.pm.enable()
  }, [draft])
  return null
}

const asFence = d => d.kind === 'circle'
  ? { lat: d.center[0], lon: d.center[1], radius_m: d.radius, polygon: null }
  : { lat: d.points[0][0], lon: d.points[0][1], polygon: d.points }
const startOf = f => f.polygon ? { kind: 'polygon', points: f.polygon } : { kind: 'circle', center: [f.lat, f.lon], radius: Math.round(f.radius_m) }

function Measures({ f }) {
  return (
    <dl className="facts facts-3">
      <div><dt>Area</dt><dd className="mono">{area(shapeArea(f))}</dd></div>
      <div><dt>Perimeter</dt><dd className="mono">{Math.round(perimeter(f))} m</dd></div>
      <div><dt>Shape</dt><dd>{f.polygon ? `${f.polygon.length} corners` : `${Math.round(f.radius_m)} m circle`}</dd></div>
    </dl>
  )
}

function Editor({ session, setSession, draft, onSaved, notify }) {
  const [name, setName] = useState(session.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [radiusText, setRadiusText] = useState(null) // what's typed while the radius box has focus
  const isNew = !session.id

  const save = async () => {
    setBusy(true); setError(null)
    const body = { name: name.trim(), ...(draft.kind === 'circle'
      ? { center_lat: draft.center[0], center_lon: draft.center[1], radius_m: draft.radius }
      : { polygon: draft.points }) }
    try {
      await (isNew ? api('fences', { method: 'POST', body }) : api(`fences/${session.id}`, { method: 'PATCH', body }))
      notify(isNew ? `Fence "${body.name}" created` : `Fence "${body.name}" saved`)
      setSession(null); onSaved()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const switchTo = kind => setSession({
    ...session, kind, key: Date.now(),
    start: kind === 'polygon'
      ? { kind, points: circlePoints(draft.center, draft.radius, 24) }
      : (c => ({ kind, center: c, radius: Math.round(Math.max(...draft.points.map(p => metres(c, p)))) }))(centroid(draft.points)),
  })
  const setCircle = patch => {
    const next = { ...draft, ...patch }
    if (next.radius >= 5 && next.radius <= 5000 && next.center.every(Number.isFinite)) setSession(s => ({ ...s, draft: next }))
  }

  const ready = draft && name.trim() && (draft.kind === 'circle' || draft.points.length >= 3)
  return (
    <section className="card editor">
      <div className="card-head">
        <h3>{isNew ? 'New fence' : `Edit ${session.name}`}</h3>
        <button className="icon-btn" onClick={() => setSession(null)} aria-label="Cancel editing"><Icon name="close" /></button>
      </div>
      <label className="field">Name
        <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. North pasture" autoFocus />
      </label>

      {!draft && (
        <p className="hint">{session.kind === 'circle'
          ? 'Click the centre of the pasture on the map, then click again where its edge should be.'
          : 'Click on the map to place each corner of the pasture. Click the first corner again to close it.'}</p>
      )}

      {draft?.kind === 'circle' && <>
        <div className="grid-2">
          <label className="field">Radius (m)
            <input type="number" min="5" max="5000" step="1" value={radiusText ?? draft.radius}
              onFocus={() => setRadiusText(String(draft.radius))} onBlur={() => setRadiusText(null)}
              onChange={e => { setRadiusText(e.target.value); setCircle({ radius: Math.round(+e.target.value) }) }} />
          </label>
          <label className="field">Centre
            <input className="mono" readOnly value={coord(...draft.center)} aria-describedby="centre-hint" />
          </label>
        </div>
        <p className="hint" id="centre-hint">Drag the centre marker to move the circle, or the edge marker to resize it.</p>
      </>}
      {draft?.kind === 'polygon' && (
        <p className="hint">Drag corners to reshape. Drag a midpoint to add a corner; right-click a corner to remove it.</p>
      )}
      {draft && <Measures f={asFence(draft)} />}

      {draft && (
        <button className="link small" onClick={() => switchTo(draft.kind === 'circle' ? 'polygon' : 'circle')}>
          {draft.kind === 'circle' ? 'Switch to a drawn boundary (keeps this outline)' : 'Switch to a circle around this boundary'}
        </button>
      )}
      {!isNew && <p className="muted small">Stored readings keep the inside/outside they had. The new shape applies from the next packet.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button className="btn btn-primary" disabled={!ready || busy} onClick={save}>{busy ? 'Saving…' : isNew ? 'Create fence' : 'Save fence'}</button>
        <button className="btn btn-ghost" onClick={() => setSession(null)}>Cancel</button>
      </div>
    </section>
  )
}

export default function FencesPage({ live, notify }) {
  const { fences, animals } = live
  const [session, setSession] = useState(null) // { id?, name?, kind, start, key, draft? }
  const [draft, setDraft] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [map, setMap] = useState(null)
  const [error, setError] = useState(null)

  // A typed circle value travels through session.draft so the editor and inputs stay in sync.
  useEffect(() => { if (session?.draft) setDraft(session.draft) }, [session?.draft])
  useEffect(() => { if (!session) setDraft(null) }, [session])

  const begin = (kind, f) => {
    setConfirm(null); setError(null); setDraft(null)
    setSession(f ? { id: f.id, name: f.name, kind: f.polygon ? 'polygon' : 'circle', start: startOf(f), key: Date.now() }
      : { kind, start: null, key: Date.now() })
  }
  const remove = async f => {
    if (confirm !== f.id) return setConfirm(f.id)
    try { await api(`fences/${f.id}`, { method: 'DELETE' }); notify(`Fence "${f.name}" deleted`); live.refresh() }
    catch (e) { setError(e.message) }
    setConfirm(null)
  }
  const herdOf = f => animals.filter(a => a.fence.id === f.id)
  // Stable session identity for the map editor: only a new key restarts drawing.
  const [editSession, setEditSession] = useState(null)
  useEffect(() => { setEditSession(session && { kind: session.kind, start: session.start, key: session.key }) },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session?.key])

  return (
    <div className="split split-left">
      <aside className="panel-col">
        {session ? (
          <Editor key={session.id ?? 'new'} session={session} setSession={setSession} draft={draft}
            onSaved={live.refresh} notify={notify} />
        ) : (
          <section className="card">
            <h3>Add a fence</h3>
            <p className="muted small">Mark the pasture boundary the cattle should stay inside.</p>
            <div className="choice">
              <button className="choice-btn" onClick={() => begin('polygon')}>
                <Icon name="polygon" size={22} /><strong>Draw boundary</strong>
                <span className="muted small">Click each corner. Best for real field edges.</span>
              </button>
              <button className="choice-btn" onClick={() => begin('circle')}>
                <Icon name="circle" size={22} /><strong>Place circle</strong>
                <span className="muted small">Centre and radius. Matches the cattle unit's own check.</span>
              </button>
            </div>
          </section>
        )}

        {error && <p className="error" role="alert">{error}</p>}
        {!fences.length && !session && <p className="muted pad">No fences yet. Add one above.</p>}
        <ul className="fence-list">
          {fences.map(f => {
            const herd = herdOf(f)
            const editing = session?.id === f.id
            return (
              <li key={f.id} className={'card fence-card' + (editing ? ' is-editing' : '')}>
                <div className="card-head">
                  <button className="fence-name" onClick={() => map?.flyToBounds(L.polygon(f.polygon ?? circlePoints([f.lat, f.lon], f.radius_m)).getBounds(), { ...PAD, duration: 0.6 })}>
                    <span className="swatch" aria-hidden="true" />{f.name}
                  </button>
                  <span className="muted small">{f.polygon ? 'Boundary' : 'Circle'}</span>
                </div>
                <Measures f={f} />
                <div className="tags">
                  {herd.length ? herd.map(a => <a key={a.tag} href={href('/animals', { tag: a.tag })} title={a.name}><EarTag tag={a.tag} small /></a>)
                    : <span className="muted small">No animals assigned</span>}
                </div>
                <div className="row">
                  <button className="btn btn-ghost" disabled={editing} onClick={() => begin(null, f)}><Icon name="edit" />Edit shape</button>
                  <button className={'btn ' + (confirm === f.id ? 'btn-danger' : 'btn-ghost')} disabled={herd.length > 0}
                    title={herd.length ? `Move its ${herd.length} animal${herd.length > 1 ? 's' : ''} to another fence first` : undefined}
                    onClick={() => remove(f)} onBlur={() => setConfirm(null)}>
                    <Icon name="trash" />{confirm === f.id ? 'Confirm delete' : 'Delete'}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </aside>
      <div className="split-map">
        <FieldMap fences={fences} animals={animals} now={live.now} fitKey="fences" hideFence={session?.id} onMap={setMap}>
          <ShapeEditor session={editSession} draft={draft} onDraft={setDraft} />
        </FieldMap>
        {session && !draft && <div className="map-hint" role="status">{session.kind === 'circle' ? 'Click the centre, then click the edge' : 'Click to place corners'}</div>}
      </div>
    </div>
  )
}
