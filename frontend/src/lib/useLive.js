import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'

/**
 * Polls the herd's latest positions, alerts and fences. mode: 'live' | 'sim'.
 * tick: advance the simulation one step before each refresh.
 */
export function useLive(mode, { enabled = true, tick = false, interval = 3000, onAuthLost } = {}) {
  const [state, setState] = useState(() => ({ animals: [], alerts: [], fences: [], error: null, now: Date.now(), loaded: false }))
  const [nonce, setNonce] = useState(0)
  const authLost = useRef(onAuthLost)
  useEffect(() => { authLost.current = onAuthLost })

  useEffect(() => {
    if (!enabled) return
    let stop = false, timer
    const loop = async () => {
      try {
        if (tick) await api('sim/tick', { method: 'POST' })
        const q = '?mode=' + mode
        const [l, al, fe] = await Promise.all([api('latest' + q), api('alerts' + q + '&limit=100'), api('fences' + q)])
        if (!stop) setState({ animals: l.animals, alerts: al.alerts, fences: fe.fences, error: null, now: Date.now(), loaded: true })
      } catch (e) {
        if (e.status === 401) return authLost.current?.()
        if (!stop) setState(s => ({ ...s, error: e.message, now: Date.now() }))
      }
      if (!stop) timer = setTimeout(loop, interval)
    }
    loop()
    return () => { stop = true; clearTimeout(timer) }
  }, [mode, enabled, tick, interval, nonce])

  return { ...state, refresh: () => setNonce(n => n + 1) }
}
