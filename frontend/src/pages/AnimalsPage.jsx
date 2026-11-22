import { useCallback, useEffect, useState } from 'react'
import { api } from '../api.js'
import { ago } from '../lib/format.js'
import { href } from '../lib/route.js'
import { EarTag, Icon, StatusPill } from '../ui.jsx'

const statusOfRow = (a, now) => !a.last_at ? 'none' : now - new Date(a.last_at) > 60_000 ? 'stale' : a.inside ? 'in' : 'out'

function RegisterForm({ fences, onDone, notify }) {
  const [form, setForm] = useState({ tag: '', name: '', fence: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const fence = form.fence || fences[0]?.id || ''
  const submit = async e => {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      await api('animals', { method: 'POST', body: { ...form, tag: form.tag.trim(), fence: +fence } })
      notify(`${form.tag.trim()} registered`)
      setForm({ tag: '', name: '', fence: form.fence }); onDone()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <form className="card register" onSubmit={submit}>
      <h3>Register an animal</h3>
      <p className="muted small">The tag must match the ID its cattle unit sends over LoRa, e.g. <span className="mono">C1</span> in <span className="mono">C1,27.72,85.54</span>.</p>
      <div className="grid-3">
        <label className="field">Tag (device ID)
          <input className="mono" required maxLength={20} pattern="[A-Za-z0-9_\-]+" value={form.tag}
            onChange={e => setForm({ ...form, tag: e.target.value })} placeholder="C2" />
        </label>
        <label className="field">Name
          <input maxLength={100} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Kali" />
        </label>
        <label className="field">Fence
          <select value={fence} onChange={e => setForm({ ...form, fence: e.target.value })} required>
            {fences.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
      </div>
      {!fences.length && <p className="error">Create a fence first, on the <a href={href('/fences')}>Fences</a> page.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row"><button className="btn btn-primary" disabled={busy || !fences.length}><Icon name="plus" />{busy ? 'Registering…' : 'Register animal'}</button></div>
    </form>
  )
}

function Row({ a, fences, now, highlight, onChanged, notify }) {
  const [name, setName] = useState(a.name)
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState(null)
  const s = statusOfRow(a, now)

  const patch = async (body, msg) => {
    setError(null)
    try { await api(`animals/${encodeURIComponent(a.tag)}`, { method: 'PATCH', body }); notify(msg); onChanged() }
    catch (e) { setError(e.message) }
  }
  const remove = async () => {
    if (!confirm) return setConfirm(true)
    try { await api(`animals/${encodeURIComponent(a.tag)}`, { method: 'DELETE' }); notify(`${a.tag} deleted`); onChanged() }
    catch (e) { setError(e.message) }
  }

  return (
    <tr className={highlight ? 'is-highlight' : ''}>
      <td><EarTag tag={a.tag} status={s} /></td>
      <td>
        {editing ? (
          <form className="inline-form" onSubmit={e => { e.preventDefault(); setEditing(false); patch({ name }, `${a.tag} renamed`) }}>
            <input value={name} onChange={e => setName(e.target.value)} maxLength={100} autoFocus aria-label={`Name for ${a.tag}`} />
            <button className="btn btn-primary btn-sm">Save</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setEditing(false); setName(a.name) }}>Cancel</button>
          </form>
        ) : (
          <button className="name-btn" onClick={() => setEditing(true)} title="Rename">
            {a.name || <span className="muted">Unnamed</span>} <Icon name="edit" size={14} />
          </button>
        )}
        {error && <span className="error small block">{error}</span>}
      </td>
      <td>
        <select value={a.fence} aria-label={`Fence for ${a.tag}`}
          onChange={e => patch({ fence: +e.target.value }, `${a.tag} moved to ${fences.find(f => f.id === +e.target.value)?.name}`)}>
          {fences.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </td>
      <td><StatusPill status={s} />{a.open_alert && <span className="muted small block">Alert open</span>}</td>
      <td className="mono nowrap">{ago(a.last_at, now)}</td>
      <td className="mono num">{a.readings.toLocaleString()}</td>
      <td className="actions">
        <a className="btn btn-ghost btn-sm" href={href('/live', { tag: a.tag })} aria-disabled={!a.last_at}>Locate</a>
        <a className="btn btn-ghost btn-sm" href={href('/replay', { tags: a.tag })}>Replay</a>
        <button className={'btn btn-sm ' + (confirm ? 'btn-danger' : 'btn-ghost')} onClick={remove} onBlur={() => setConfirm(false)}
          title="Deletes the animal with all its stored readings and alerts">
          {confirm ? `Delete ${a.readings.toLocaleString()} readings too?` : 'Delete'}
        </button>
      </td>
    </tr>
  )
}

export default function AnimalsPage({ live, params = {}, notify }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')
  const load = useCallback(() => {
    api('animals').then(d => { setRows(d.animals); setError(null) }).catch(e => setError(e.message))
  }, [])
  useEffect(() => { load() }, [load, live.now])

  const changed = () => { load(); live.refresh() }
  const q = query.trim().toLowerCase()
  const shown = (rows ?? []).filter(a => !q || a.tag.toLowerCase().includes(q) || a.name.toLowerCase().includes(q))

  return (
    <div className="page">
      <RegisterForm fences={live.fences} onDone={changed} notify={notify} />
      <section className="card">
        <div className="card-head">
          <h3>Herd register <span className="count">{rows?.length ?? '…'}</span></h3>
          <input type="search" className="search" placeholder="Search tag or name" value={query}
            onChange={e => setQuery(e.target.value)} aria-label="Search animals" />
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {rows && !rows.length && <p className="muted">No animals yet. Register one above.</p>}
        {shown.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Tag</th><th>Name</th><th>Fence</th><th>Status</th><th>Last packet</th><th className="num">Readings</th><th /></tr></thead>
              <tbody>
                {shown.map(a => <Row key={a.tag} a={a} fences={live.fences} now={live.now} highlight={a.tag === params.tag}
                  onChanged={changed} notify={notify} />)}
              </tbody>
            </table>
          </div>
        )}
        {rows?.length > 0 && !shown.length && <p className="muted">No animal matches "{query}".</p>}
      </section>
    </div>
  )
}
