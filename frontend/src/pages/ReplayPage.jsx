import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { CircleMarker, Polyline, Tooltip } from 'react-leaflet'
import { api, statusOf } from '../api.js'
import { dur, hms } from '../lib/format.js'
import FieldMap from '../map/FieldMap.jsx'
import { EarTag, Icon, StatusPill } from '../ui.jsx'

const TICK_MS = 100
const SPEEDS = [1, 10, 60]
const GAP_MS = 60_000      // quiet stretches longer than this are skipped during playback and broken in charts
const TRAIL_POINTS = 2000  // ponytail: map trail capped so huge windows stay smooth
const C = { in: '#2f7d4f', out: '#d02f3e', ghost: '#1e2a22' } // ghost path sits on a white casing so it reads on imagery

// rows: [[epoch_ms, lat, lon, inside, distance_m, rssi, snr], ...] sorted by time.
// Returns how many rows are at or before t.
const upto = (rows, t, time = r => r[0]) => {
  let lo = 0, hi = rows.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (time(rows[m]) <= t) lo = m + 1; else hi = m }
  return lo
}
const nearest = (rows, t) => {
  const k = upto(rows, t)
  if (k === 0) return 0
  if (k === rows.length) return k - 1
  return t - rows[k - 1][0] < rows[k][0] - t ? k - 1 : k
}
// "YYYY-MM-DDTHH:mm:ss" in local time, for <input type="datetime-local" step="1">
const toInput = iso => {
  const d = new Date(iso)
  return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19)
}
const clock = t => new Date(t).toLocaleString()

// Consecutive readings on the same side of the fence, as map polylines.
function runs(rows) {
  const out = []
  for (const r of rows) {
    const p = [r[1], r[2]], last = out.at(-1)
    if (last && last.inside === r[3]) last.positions.push(p)
    else out.push({ inside: r[3], positions: last ? [last.positions.at(-1), p] : [p] })
  }
  return out
}

function summarize(rows) {
  let outMs = 0, maxD = 0, minRssi = Infinity, maxRssi = -Infinity
  rows.forEach((r, i) => {
    maxD = Math.max(maxD, r[4])
    if (r[5] != null) { minRssi = Math.min(minRssi, r[5]); maxRssi = Math.max(maxRssi, r[5]) }
    if (i && !rows[i - 1][3]) outMs += Math.min(r[0] - rows[i - 1][0], GAP_MS)
  })
  const span = rows.at(-1)[0] - rows[0][0]
  return { n: rows.length, span, outMs, maxD, rssi: minRssi <= maxRssi ? [minRssi, maxRssi] : null }
}

function toCsv(byTag) {
  const lines = ['time,tag,lat,lon,inside,distance_m,rssi_dbm,snr_db']
  for (const [tag, rows] of Object.entries(byTag))
    for (const r of rows) lines.push([new Date(r[0]).toISOString(), tag, r[1], r[2], r[3], r[4].toFixed(2), r[5] ?? '', r[6] ?? ''].join(','))
  return lines.join('\n')
}

function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(600)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

// One measure over time, sharing the playhead. Click or drag to seek.
function TimeChart({ title, rows, x0, x1, t, onSeek, y, unit, digits = 0, refLine, shadeOutside, baselineZero }) {
  const [box, W] = useWidth()
  const [hover, setHover] = useState(null)
  const H = 118, L = 46, R = 14, T = 8, B = 22
  const vals = rows.map(y).filter(v => v != null)
  if (!vals.length) return null
  let lo = Math.min(...vals), hi = Math.max(...vals, refLine ?? -Infinity)
  if (baselineZero) lo = 0
  const pad = (hi - lo || 1) * 0.1
  hi += pad; if (!baselineZero) lo -= pad
  const sx = x => L + ((x - x0) / (x1 - x0 || 1)) * (W - L - R)
  const sy = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)

  let d = ''
  rows.forEach((r, i) => {
    const v = y(r)
    if (v == null) return
    const brk = !i || r[0] - rows[i - 1][0] > GAP_MS || y(rows[i - 1]) == null
    d += `${brk ? 'M' : 'L'}${sx(r[0]).toFixed(1)},${sy(v).toFixed(1)}`
  })
  const outside = [] // [start, end] spans of consecutive outside readings
  if (shadeOutside) rows.forEach((r, i) => {
    if (r[3]) return
    const end = rows[i + 1] && rows[i + 1][0] - r[0] <= GAP_MS ? rows[i + 1][0] : r[0]
    const last = outside.at(-1)
    if (last && last[1] === r[0]) last[1] = end; else outside.push([r[0], end])
  })
  const ticksY = [lo, (lo + hi) / 2, hi].map(v => Math.round(v))
  const ticksX = [0, 1, 2, 3].map(i => x0 + ((x1 - x0) * i) / 3)

  const timeAt = e => {
    const rect = e.currentTarget.getBoundingClientRect()
    return x0 + ((e.clientX - rect.left - L) / (W - L - R)) * (x1 - x0)
  }
  const pick = e => setHover(nearest(rows, timeAt(e)))
  const h = hover != null ? rows[hover] : null

  return (
    <figure className="chart" ref={box}>
      <figcaption>
        <span>{title}</span>
        <span className="legend muted small">
          <span><i className="key line" />{unit}</span>
          {shadeOutside && <span><i className="key shade" />Outside fence</span>}
          {refLine != null && <span><i className="key dash" />Fence {refLine} m</span>}
        </span>
      </figcaption>
      <svg width={W} height={H} role="img" aria-label={`${title}, ${hms(x0)} to ${hms(x1)}`}
        onPointerMove={e => { pick(e); if (e.buttons) onSeek(timeAt(e)) }}
        onPointerDown={e => onSeek(rows[nearest(rows, timeAt(e))][0])}
        onPointerLeave={() => setHover(null)}>
        {ticksY.map(v => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} className="grid" />
            <text x={L - 6} y={sy(v)} className="tick" textAnchor="end" dominantBaseline="middle">{v}</text>
          </g>
        ))}
        {ticksX.map((v, i) => <text key={v} x={sx(v)} y={H - 6} className="tick"
          textAnchor={['start', 'middle', 'middle', 'end'][i]}>{hms(v)}</text>)}
        {outside.map(([a, b]) => (
          <rect key={a} x={sx(a)} width={Math.max(2, sx(b) - sx(a))} y={T} height={H - T - B} className="shade" />
        ))}
        {refLine != null && <line x1={L} x2={W - R} y1={sy(refLine)} y2={sy(refLine)} className="ref" />}
        <path d={d} className="series" />
        <line x1={sx(t)} x2={sx(t)} y1={T - 4} y2={H - B} className="playhead" />
        {h && <>
          <line x1={sx(h[0])} x2={sx(h[0])} y1={T} y2={H - B} className="crosshair" />
          <circle cx={sx(h[0])} cy={sy(y(h))} r={4} className="dot-hover" />
        </>}
      </svg>
      {h && (
        <div className="tip" style={{ left: Math.min(Math.max(sx(h[0]), 70), W - 70) }}>
          <strong>{y(h)?.toFixed(digits)} {unit}</strong>
          <span>{hms(h[0])} · {h[3] ? 'Inside' : 'Outside'}</span>
          <span className="muted">RSSI {h[5] ?? '?'} dBm · SNR {h[6] ?? '?'} dB</span>
        </div>
      )}
    </figure>
  )
}

export default function ReplayPage({ live, params = {} }) {
  const devices = live.animals
  const fences = live.fences
  const [picked, setPicked] = useState(() => (params.tags ? params.tags.split(',') : []))
  const [range, setRange] = useState(() => ({ from: params.from ? toInput(params.from) : '', to: params.to ? toInput(params.to) : '' }))
  const [data, setData] = useState(null)
  const [loads, setLoads] = useState(0)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(10)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const load = async (r = range, tags = picked, at = null) => {
    setBusy(true); setError(null); setPlaying(false)
    try {
      const q = new URLSearchParams()
      if (tags.length) q.set('tags', tags.join(','))
      if (r.from) q.set('from', new Date(r.from).toISOString())
      if (r.to) q.set('to', new Date(r.to).toISOString())
      const d = await api('replay?' + q)
      setData(d); setLoads(n => n + 1)
      if (d.from) setRange({ from: toInput(d.from), to: toInput(d.to) })
      const firsts = Object.values(d.devices).map(rows => rows[0][0])
      setT(at ?? (firsts.length ? Math.min(...firsts) : 0))
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  // Deep links (#/replay?tags=C1&from=…&to=…&t=…) load that window; otherwise the newest session.
  useEffect(() => {
    load(range, picked, params.t ? +new Date(params.t) : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const rowsByTag = data?.devices ?? {}
  const times = useMemo(() => Object.values(data?.devices ?? {}).flatMap(r => r.map(x => x[0])).sort((a, b) => a - b), [data])
  const start = times[0] ?? 0, end = times.at(-1) ?? 0

  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => setT(prev => {
      let n = prev + speed * TICK_MS
      const next = times[upto(times, prev, x => x)]
      if (next != null && next - n > GAP_MS) n = next - 1000
      if (n >= end) { setPlaying(false); return end }
      return n
    }), TICK_MS)
    return () => clearInterval(id)
  }, [playing, speed, times, end])

  const fenceById = Object.fromEntries(fences.map(f => [f.id, f]))
  const view = Object.entries(rowsByTag).map(([tag, rows]) => {
    const animal = devices.find(d => d.tag === tag)
    const fence = animal && fenceById[animal.fence.id]
    const k = upto(rows, t)
    const r = rows[k - 1]
    return {
      tag, rows, k, name: animal?.name ?? tag,
      radius: fence && !fence.polygon ? Math.round(fence.radius_m) : null,
      edge: !!fence?.polygon,
      summary: summarize(rows),
      breaches: live.alerts.filter(a => a.tag === tag && +new Date(a.started_at) >= rows[0][0] && +new Date(a.started_at) <= rows.at(-1)[0]),
      played: runs(rows.slice(Math.max(0, k - TRAIL_POINTS), k)),
      reading: r && { lat: r[1], lon: r[2], inside: r[3], distance_m: Math.round(r[4] * 10) / 10, rssi: r[5], snr: r[6], at: new Date(r[0]).toISOString() },
    }
  })

  const toggle = tag => setPicked(p => p.includes(tag) ? p.filter(x => x !== tag) : [...p, tag])
  const play = () => { if (t >= end) setT(start); setPlaying(!playing) }
  const seek = v => { setPlaying(false); setT(Math.min(end, Math.max(start, v))) }
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([toCsv(rowsByTag)], { type: 'text/csv' }))
    a.download = `herd-readings-${range.from.replace(/[:T]/g, '-')}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="split">
      <div className="split-map replay-main">
        <FieldMap fences={fences} animals={view} now={t} fitKey={'replay' + loads}>
          {view.map(v => (
            <Fragment key={v.tag}>
              <Polyline positions={v.rows.map(r => [r[1], r[2]])}
                pathOptions={{ color: '#fff', weight: 6, opacity: 0.85, interactive: false }} />
              <Polyline positions={v.rows.map(r => [r[1], r[2]])}
                pathOptions={{ color: C.ghost, weight: 3, opacity: 1, dashArray: '6 5', interactive: false }} />
              {v.played.map((s, i) => (
                <Polyline key={i} positions={s.positions} pathOptions={{ color: s.inside ? C.in : C.out, weight: 5, opacity: 1 }} />
              ))}
              <CircleMarker center={[v.rows[0][1], v.rows[0][2]]} radius={6}
                pathOptions={{ color: '#111', weight: 2, fillColor: '#fff', fillOpacity: 1 }}>
                <Tooltip>{v.name}: start {hms(v.rows[0][0])}</Tooltip>
              </CircleMarker>
              {v.breaches.map(b => (
                <CircleMarker key={b.id} center={[b.lat, b.lon]} radius={10}
                  pathOptions={{ color: C.out, weight: 2.5, fillColor: C.out, fillOpacity: 0.15, dashArray: '3 3' }}
                  eventHandlers={{ click: () => seek(+new Date(b.started_at)) }}>
                  <Tooltip>Breach alert {hms(+new Date(b.started_at))}. Click to jump there</Tooltip>
                </CircleMarker>
              ))}
            </Fragment>
          ))}
        </FieldMap>

        {times.length > 0 && (
          <section className="timeline" aria-label="Playback">
            <div className="transport">
              <button className="btn btn-primary" onClick={play}>
                <Icon name={playing ? 'pause' : 'play'} />{playing ? 'Pause' : t >= end ? 'Replay' : 'Play'}</button>
              <div className="seg" role="group" aria-label="Playback speed">
                {SPEEDS.map(s => <button key={s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s}×</button>)}
              </div>
              <input type="range" className="scrub" min={start} max={end} step={1000} value={t}
                aria-label="Playback position" aria-valuetext={clock(t)} onChange={e => seek(+e.target.value)} />
              <strong className="now mono">{hms(t)}</strong>
            </div>
            {view.map(v => (
              <div key={v.tag} className="charts">
                {view.length > 1 && <h4 className="cell-tag"><EarTag tag={v.tag} small />{v.name}</h4>}
                <TimeChart title={v.edge ? 'Distance to fence edge' : 'Distance from fence centre'} unit="m" digits={1}
                  rows={v.rows} x0={start} x1={end} t={t} onSeek={seek} y={r => r[4]}
                  refLine={v.radius} shadeOutside baselineZero />
                <TimeChart title="Signal strength (RSSI)" unit="dBm" rows={v.rows} x0={start} x1={end} t={t}
                  onSeek={seek} y={r => r[5]} />
              </div>
            ))}
          </section>
        )}
      </div>

      <aside className="panel-col">
        <section className="card">
          <h3>What to replay</h3>
          <fieldset className="devices">
            <legend className="muted small">Devices {picked.length ? '' : '(all)'}</legend>
            {devices.map(d => (
              <label key={d.tag} className="check">
                <input type="checkbox" checked={picked.includes(d.tag)} onChange={() => toggle(d.tag)} />
                <EarTag tag={d.tag} small /> {d.name}
              </label>
            ))}
            {!devices.length && <span className="muted small">No devices registered.</span>}
          </fieldset>
          <div className="stack">
            <label className="field">From<input type="datetime-local" step="1" value={range.from}
              onChange={e => setRange({ ...range, from: e.target.value })} /></label>
            <label className="field">To<input type="datetime-local" step="1" value={range.to}
              onChange={e => setRange({ ...range, to: e.target.value })} /></label>
          </div>
          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={() => load()}>{busy ? 'Loading…' : 'Load'}</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => load({ from: '', to: '' })}>Latest session</button>
            {times.length > 0 && <button className="btn btn-ghost" onClick={download}><Icon name="download" />CSV</button>}
          </div>
          {data?.extent?.first && <p className="muted small">Stored data: {clock(data.extent.first)} to {clock(data.extent.last)}</p>}
          {data?.truncated && <p className="error small">Window too large: only the first 50,000 readings loaded. Narrow it.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {data && !busy && !times.length && <p className="muted">No readings in this window. Try Latest session.</p>}
        </section>

        {view.map(v => {
          const s = statusOf(v, t), m = v.summary
          return (
            <section key={v.tag} className="card">
              <div className="card-head">
                <h3 className="cell-tag"><EarTag tag={v.tag} status={s} />{v.name}</h3>
                <StatusPill status={s} />
              </div>
              <p className="small">
                {v.reading
                  ? <>At <span className="mono">{hms(t)}</span>: <strong className="mono">{v.reading.distance_m} m</strong> from {v.edge ? 'edge' : 'centre'} ·
                      RSSI <span className="mono">{v.reading.rssi ?? '?'}</span> dBm · SNR <span className="mono">{v.reading.snr ?? '?'}</span> dB</>
                  : 'Not started yet'}
              </p>
              <dl className="stats">
                <div><dt>Session</dt><dd>{dur(m.span)}</dd></div>
                <div><dt>Readings</dt><dd>{v.k}<small> / {m.n}</small></dd></div>
                <div><dt>Time outside</dt><dd>{dur(m.outMs)} <small>{Math.round((100 * m.outMs) / (m.span || 1))}%</small></dd></div>
                <div><dt>Farthest</dt><dd>{m.maxD.toFixed(1)} <small>m</small></dd></div>
                {m.rssi && <div><dt>RSSI range</dt><dd>{m.rssi[0]} to {m.rssi[1]} <small>dBm</small></dd></div>}
                <div><dt>Breach alerts</dt><dd>{v.breaches.length}</dd></div>
              </dl>
              {v.breaches.length > 0 && (
                <ul className="alerts">
                  {v.breaches.map(b => (
                    <li key={b.id}>
                      <button className="alert-row" onClick={() => seek(+new Date(b.started_at))}>
                        <strong>Left the fence <span className="mono">{hms(+new Date(b.started_at))}</span></strong>
                        <span className="muted small block">
                          {b.ended_at ? `Back ${hms(+new Date(b.ended_at))}, outside ${dur(new Date(b.ended_at) - new Date(b.started_at))}` : 'Did not return in this data'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </aside>
    </div>
  )
}
