import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import { ago } from './lib/format.js'
import { href, useRoute } from './lib/route.js'
import { useLive } from './lib/useLive.js'
import AlertsPage from './pages/AlertsPage.jsx'
import AnimalsPage from './pages/AnimalsPage.jsx'
import FencesPage from './pages/FencesPage.jsx'
import LivePage from './pages/LivePage.jsx'
import ReplayPage from './pages/ReplayPage.jsx'
import { Icon } from './ui.jsx'

const PAGES = {
  '/live': { label: 'Live map', icon: 'map', sub: 'Where the herd is right now' },
  '/replay': { label: 'Replay', icon: 'replay', sub: 'Play back what the station recorded' },
  '/fences': { label: 'Fences', icon: 'fence', sub: 'Pasture boundaries the cattle must stay inside' },
  '/animals': { label: 'Animals', icon: 'cow', sub: 'Cattle units and the animals wearing them' },
  '/alerts': { label: 'Alerts', icon: 'bell', sub: 'Every time an animal left its fence' },
  '/simulation': { label: 'Simulation', icon: 'flask', sub: 'Virtual cows for testing without hardware' },
}
const MAIN_NAV = ['/live', '/replay', '/fences', '/animals', '/alerts']

function Login({ onLogin }) {
  const [form, setForm] = useState({ username: '', password: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const submit = async e => {
    e.preventDefault()
    setBusy(true); setError(null)
    try { onLogin((await api('login', { method: 'POST', body: form })).user) }
    catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return (
    <main className="login">
      <div className="login-art" aria-hidden="true">
        <svg viewBox="0 0 400 400"><path d="M60 300 90 90l190-30 70 170-120 120Z" /></svg>
      </div>
      <form onSubmit={submit} className="login-card">
        <p className="brand-mark"><span className="brand-dot" />Herd Watch</p>
        <h1>Keep the herd inside the fence.</h1>
        <p className="muted">GPS + LoRa geo-fencing for livestock. Sign in to see the field.</p>
        <label className="field">Username<input autoFocus autoComplete="username" value={form.username}
          onChange={e => setForm({ ...form, username: e.target.value })} required /></label>
        <label className="field">Password<input type="password" autoComplete="current-password" value={form.password}
          onChange={e => setForm({ ...form, password: e.target.value })} required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </main>
  )
}

function SimulationPage({ notify }) {
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(1500)
  const sim = useLive('sim', { tick: running, interval: running ? speed : 3000 })
  const reset = async () => {
    setRunning(false)
    try { await api('sim/reset', { method: 'POST' }); notify('Simulation reset') } catch (e) { notify(e.message) }
    sim.refresh()
  }
  return <LivePage live={sim} sim={{ running, setRunning, speed, setSpeed, reset }} />
}

function Toasts({ items }) {
  return (
    <div className="toasts" aria-live="polite">
      {items.map(t => <div key={t.id} className="toast">{t.msg}</div>)}
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(undefined) // undefined = checking session
  const route = useRoute()
  const live = useLive('live', { enabled: !!user, onAuthLost: () => setUser(null) })
  const [toasts, setToasts] = useState([])
  const nextId = useRef(0)

  useEffect(() => { api('me').then(d => setUser(d.user)).catch(() => setUser(null)) }, [])

  const notify = useCallback(msg => {
    const id = ++nextId.current
    setToasts(t => [...t, { id, msg }])
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3500)
  }, [])

  const logout = async () => { await api('logout', { method: 'POST' }).catch(() => {}); setUser(null) }

  if (user === undefined) return <main className="login"><p className="muted">Loading…</p></main>
  if (!user) return <Login onLogin={setUser} />

  const path = PAGES[route.path] ? route.path : '/live'
  const page = PAGES[path]
  const openAlerts = live.animals.filter(a => a.alert).length
  const last = live.animals.map(a => a.reading?.at).filter(Boolean).sort().at(-1)
  const receiving = last && live.now - new Date(last) < 60_000
  const pageKey = path + JSON.stringify(route.params)
  const props = { live, params: route.params, notify }

  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <a className="rail-brand" href={href('/live')} aria-label="Herd Watch home"><span className="brand-dot" /><span>Herd<br />Watch</span></a>
        <ul>
          {MAIN_NAV.map(p => (
            <li key={p}>
              <a href={href(p)} className="rail-link" aria-current={p === path ? 'page' : undefined}>
                <Icon name={PAGES[p].icon} size={20} /><span>{PAGES[p].label}</span>
                {p === '/alerts' && openAlerts > 0 && <b className="badge" aria-label={`${openAlerts} open`}>{openAlerts}</b>}
              </a>
            </li>
          ))}
        </ul>
        <ul className="rail-foot">
          <li>
            <a href={href('/simulation')} className="rail-link" aria-current={path === '/simulation' ? 'page' : undefined}>
              <Icon name="flask" size={20} /><span>Simulation</span>
            </a>
          </li>
        </ul>
      </nav>

      <header className="topbar">
        <div className="title">
          <h1>{page.label}</h1>
          <p>{page.sub}</p>
        </div>
        <div className="topbar-right">
          {openAlerts > 0 && (
            <a className="chip chip-bad" href={href('/live')}>▲ {openAlerts} outside</a>
          )}
          <span className={'chip ' + (receiving ? 'chip-ok' : '')} title={last ? `Last packet ${ago(last, live.now)}` : 'No packets yet'}>
            <span className={'beacon ' + (receiving ? 'on' : last ? 'warn' : '')} aria-hidden="true" />
            {receiving ? 'Receiving' : last ? `Silent · ${ago(last, live.now)}` : 'No data'}
          </span>
          <details className="menu">
            <summary aria-label="Account">{user[0]?.toUpperCase()}</summary>
            <div className="menu-pop">
              <p className="muted small">Signed in as <strong>{user}</strong></p>
              <a href="/admin/" target="_blank" rel="noreferrer">Django admin</a>
              <button className="link" onClick={logout}><Icon name="out" size={16} />Sign out</button>
            </div>
          </details>
        </div>
      </header>

      <main className="content" key={pageKey}>
        {path === '/live' && <LivePage {...props} />}
        {path === '/replay' && <ReplayPage {...props} />}
        {path === '/fences' && <FencesPage {...props} />}
        {path === '/animals' && <AnimalsPage {...props} />}
        {path === '/alerts' && <AlertsPage {...props} />}
        {path === '/simulation' && <SimulationPage notify={notify} />}
      </main>
      <Toasts items={toasts} />
    </div>
  )
}
