import { useEffect, useState } from 'react'

// Hash routes (#/fences?id=3) so Django only ever serves "/" and links survive reloads.
const parse = () => {
  const [path, query = ''] = window.location.hash.slice(1).split('?')
  return { path: path || '/live', params: Object.fromEntries(new URLSearchParams(query)) }
}

export function useRoute() {
  const [route, setRoute] = useState(parse)
  useEffect(() => {
    const on = () => setRoute(parse())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export const href = (path, params) => {
  const q = params && new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== ''))
  return '#' + path + (q && q.size ? '?' + q : '')
}
export const go = (path, params) => { window.location.hash = href(path, params).slice(1) }
