import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { clock, coord, dur } from '../lib/format.js'
import { go, href } from '../lib/route.js'
import { EarTag } from '../ui.jsx'

const MARGIN_MS = 5 * 60_000 // replay window around a breach

export default function AlertsPage({ live, params = {} }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [state, setState] = useState('all')
  const tag = params.tag ?? ''

  useEffect(() => {
    const q = new URLSearchParams({ mode: 'live', limit: '500' })
    if (tag) q.set('tag', tag)
    api('alerts?' + q).then(d => { setRows(d.alerts); setError(null) }).catch(e => setError(e.message))
  }, [tag, live.now])

  const shown = (rows ?? []).filter(a => state === 'all' || (state === 'open') === !a.ended_at)
  const replayOf = a => href('/replay', {
    tags: a.tag,
    from: new Date(+new Date(a.started_at) - MARGIN_MS).toISOString(),
    to: new Date(+new Date(a.ended_at ?? live.now) + MARGIN_MS).toISOString(),
    t: a.started_at,
  })

  return (
    <div className="page">
      <div className="filters" role="group" aria-label="Filter alerts">
        <label className="field field-inline">Animal
          <select value={tag} onChange={e => go('/alerts', { tag: e.target.value })}>
            <option value="">All animals</option>
            {live.animals.map(a => <option key={a.tag} value={a.tag}>{a.tag} · {a.name}</option>)}
          </select>
        </label>
        <div className="seg" role="group" aria-label="Alert state">
          {[['all', 'All'], ['open', 'Still outside'], ['closed', 'Returned']].map(([k, label]) =>
            <button key={k} aria-pressed={state === k} onClick={() => setState(k)}>{label}</button>)}
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <h3>Fence breaches <span className="count">{shown.length}</span></h3>
        </div>
        <p className="muted small">An alert opens after several readings in a row outside the fence, and closes after
          several back inside, so GPS jitter at the edge doesn't raise false alarms.</p>
        {error && <p className="error" role="alert">{error}</p>}
        {rows && !shown.length && <p className="muted">No breaches {state === 'open' ? 'open right now' : 'recorded'}{tag && ` for ${tag}`}.</p>}
        {shown.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Animal</th><th>Left the fence</th><th>Returned</th><th>Time outside</th><th>Where it left</th><th /></tr></thead>
              <tbody>
                {shown.map(a => (
                  <tr key={a.id} className={a.ended_at ? '' : 'is-open'}>
                    <td><span className="cell-tag"><EarTag tag={a.tag} status={a.ended_at ? 'in' : 'out'} small />{a.name}</span></td>
                    <td className="mono nowrap">{clock(a.started_at)}</td>
                    <td className="mono nowrap">{a.ended_at ? clock(a.ended_at) : <strong className="bad">Still outside</strong>}</td>
                    <td className="mono nowrap">{dur((a.ended_at ? new Date(a.ended_at) : live.now) - new Date(a.started_at))}</td>
                    <td className="mono small">{coord(a.lat, a.lon)}</td>
                    <td className="actions"><a className="btn btn-ghost btn-sm" href={replayOf(a)}>Replay</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
