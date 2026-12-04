export function ago(iso, now) {
  if (!iso) return 'never'
  const s = Math.max(0, Math.round((now - new Date(iso)) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
}
export const clock = t => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })
export const hms = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
export function dur(ms) {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
}
export const coord = (lat, lon) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`
export function area(m2) {
  return m2 < 10_000 ? `${Math.round(m2).toLocaleString()} m²` : `${(m2 / 10_000).toFixed(2)} ha`
}
