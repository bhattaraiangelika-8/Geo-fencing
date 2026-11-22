import { Fragment, useEffect, useRef, useState } from 'react'
import { Polyline } from 'react-leaflet'
import { api, statusOf } from '../api.js'
import { ago, coord, hms } from '../lib/format.js'
import { href } from '../lib/route.js'
import FieldMap from '../map/FieldMap.jsx'
import { EarTag, Icon, StatusPill } from '../ui.jsx'

const SPEEDS = [{ label: 'Slow', ms: 3000 }, { label: 'Normal', ms: 1500 }, { label: 'Fast', ms: 500 }]

function StationCard({ animals, now }) {
  const last = animals.map(a => a.reading?.at).filter(Boolean).sort().at(-1)
  const healthy = last && now - new Date(last) < 60_000
  return (
    <section className="card station">
      <span className={'beacon ' + (healthy ? 'on' : last ? 'warn' : '')} aria-hidden="true" />
      <div>
        <h3>{healthy ? 'Station receiving' : last ? 'Station silent' : 'No data yet'}</h3>
        <p className="muted small">
          {last ? `Last packet ${ago(last, now)}` : 'Waiting for the receiver to upload its first packet.'}
        </p>
      </div>
    </section>
  )
}

function SimCard({ sim, step }) {
  return (
    <section className="card sim-card">
      <div className="card-head">
        <h3>Simulation</h3>
        <span className={'pill ' + (sim.running ? 'pill-in' : 'pill-none')}>{sim.running ? 'Running' : 'Paused'}</span>
      </div>
      <p className="muted small">Three virtual cows around a 50 m test fence. They use the same fence and alert
        logic as real data but are stored separately and never appear in Live map.</p>
      <div className="row">
        <button className="btn btn-primary" onClick={() => sim.setRunning(!sim.running)}>
          <Icon name={sim.running ? 'pause' : 'play'} />{sim.running ? 'Pause' : 'Start'}</button>
        <div className="seg" role="group" aria-label="Simulation speed">
          {SPEEDS.map(s => <button key={s.ms} aria-pressed={sim.speed === s.ms} onClick={() => sim.setSpeed(s.ms)}>{s.label}</button>)}
        </div>
        <button className="btn btn-ghost" onClick={sim.reset}>Reset</button>
      </div>
      <p className="muted small mono">Step {step ?? '–'}</p>
    </section>
  )
}

export default function LivePage({ live, params = {}, sim }) {
  const { animals, alerts, fences, now } = live
  const [selected, setSelected] = useState(params.tag ?? null)
  const [map, setMap] = useState(null)
  const [track, setTrack] = useState([])
  const sel = animals.find(a => a.tag === selected)
  const fenceById = Object.fromEntries(fences.map(f => [f.id, f]))
  const outside = animals.filter(a => a.alert)
  const open = alerts.filter(a => !a.ended_at)

  // Deep link (#/live?tag=C1): fly there once the map and the animal's position are known.
  const flown = useRef(false)
  useEffect(() => {
    if (flown.current || !map || !params.tag) return
    const a = animals.find(x => x.tag === params.tag && x.reading)
    if (a) { map.flyTo([a.reading.lat, a.reading.lon], 19, { duration: 0.7 }); flown.current = true }
  }, [map, animals, params.tag])

  useEffect(() => {
    if (!selected || sim) return
    let stop = false
    api(`track/${encodeURIComponent(selected)}?hours=6`).then(d => { if (!stop) setTrack(d.points) }).catch(() => {})
    return () => { stop = true }
  }, [selected, now, sim])

  const select = tag => {
    const next = tag === selected ? null : tag
    setSelected(next)
    const a = animals.find(x => x.tag === next)
    if (a?.reading && map) map.flyTo([a.reading.lat, a.reading.lon], Math.max(map.getZoom(), 18), { duration: 0.6 })
  }

  return (
    <div className="split">
      <div className="split-map">
        <FieldMap fences={fences} animals={animals} now={now} selected={selected} onSelect={select}
          fitKey={sim ? 'sim' : 'live'} onMap={setMap}>
          {selected && !sim && track.length > 1 && <Fragment>
            <Polyline positions={track} pathOptions={{ color: '#fff', weight: 6, opacity: 0.8, interactive: false }} />
            <Polyline positions={track} pathOptions={{ color: '#2563a8', weight: 3, interactive: false }} />
          </Fragment>}
        </FieldMap>
        {outside.length > 0 && (
          <div className="breach" role="alert">
            {outside.map(a => (
              <div key={a.tag} className="breach-row">
                <EarTag tag={a.tag} status="out" small />
                <span className="grow"><strong>{a.name}</strong> is outside {fenceById[a.fence.id]?.name ?? 'its fence'}
                  {a.reading && <span className="mono"> · {a.reading.distance_m} m</span>}</span>
                <button className="btn btn-on-dark" onClick={() => select(a.tag)}>Locate</button>
              </div>
            ))}
          </div>
        )}
      </div>

      <aside className="panel-col">
        {sim ? <SimCard sim={sim} step={animals.find(a => a.reading)?.reading.seq} /> : <StationCard animals={animals} now={now} />}
        {live.error && <p className="error" role="alert">Can't reach the server: {live.error}. Retrying every few seconds.</p>}

        <section className="card">
          <div className="card-head">
            <h3>Herd <span className="count">{animals.length}</span></h3>
            {!sim && <a className="link small" href={href('/animals')}>Manage</a>}
          </div>
          {!animals.length && (
            <p className="muted">{sim ? 'Press Start to create the virtual herd.'
              : <>No animals registered. <a href={href('/animals')}>Register the first one</a> with the ID its cattle unit sends.</>}</p>
          )}
          <ul className="herd">
            {animals.map(a => {
              const s = statusOf(a, now), f = fenceById[a.fence.id]
              return (
                <li key={a.tag}>
                  <button className={'herd-row' + (a.tag === selected ? ' is-selected' : '')} aria-pressed={a.tag === selected}
                    onClick={() => select(a.tag)}>
                    <EarTag tag={a.tag} status={s} />
                    <span className="grow">
                      <strong>{a.name}</strong>
                      <span className="muted small block">
                        {a.reading ? `${a.reading.distance_m} m from ${f?.polygon ? 'edge' : 'centre'} · ${ago(a.reading.at, now)}` : 'No readings yet'}
                      </span>
                    </span>
                    <StatusPill status={s} />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        {sel && (
          <section className="card detail">
            <div className="card-head">
              <h3>{sel.name}</h3>
              <button className="icon-btn" onClick={() => setSelected(null)} aria-label="Close details"><Icon name="close" /></button>
            </div>
            {sel.reading ? (
              <dl className="facts">
                <div><dt>Position</dt><dd className="mono">{coord(sel.reading.lat, sel.reading.lon)}</dd></div>
                <div><dt>Fence</dt><dd>{fenceById[sel.fence.id]?.name}</dd></div>
                <div><dt>Distance</dt><dd className="mono">{sel.reading.distance_m} m</dd></div>
                <div><dt>Last packet</dt><dd className="mono">{hms(sel.reading.at)}</dd></div>
                <div><dt>Satellites</dt><dd className="mono">{sel.reading.sats ?? '–'}</dd></div>
                <div><dt>RSSI</dt><dd className="mono">{sel.reading.rssi ?? '–'} dBm</dd></div>
              </dl>
            ) : <p className="muted">No readings yet.</p>}
            {!sim && <p className="muted small">Blue line: last 6 hours.</p>}
            {!sim && <div className="row">
              <a className="btn btn-ghost" href={href('/replay', { tags: sel.tag })}><Icon name="replay" />Replay</a>
              <a className="btn btn-ghost" href={href('/alerts', { tag: sel.tag })}><Icon name="bell" />Alerts</a>
            </div>}
          </section>
        )}

        <section className="card">
          <div className="card-head">
            <h3>Alerts {open.length > 0 && <span className="count count-bad">{open.length} open</span>}</h3>
            {!sim && <a className="link small" href={href('/alerts')}>History</a>}
          </div>
          {!alerts.length && <p className="muted">No fence breaches recorded.</p>}
          <ul className="alerts">
            {alerts.slice(0, 6).map(x => (
              <li key={x.id}>
                <button className={'alert-row' + (x.ended_at ? '' : ' is-open')}
                  onClick={() => map?.flyTo([x.lat, x.lon], 19, { duration: 0.6 })}>
                  <strong>{x.name}</strong> {x.ended_at ? 'returned' : 'is outside'}
                  <span className="muted small block mono">left {hms(x.started_at)}{x.ended_at && ` · back ${hms(x.ended_at)}`}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  )
}
