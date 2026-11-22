const M_PER_DEG = 111_195

// Local flat projection in metres around a reference latitude (fine at pasture scale).
const proj = lat0 => ([lat, lon]) => [lon * M_PER_DEG * Math.cos((lat0 * Math.PI) / 180), lat * M_PER_DEG]

export function circlePoints([lat, lon], radius, n = 48) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI
    return [lat + (radius * Math.cos(a)) / M_PER_DEG,
      lon + (radius * Math.sin(a)) / (M_PER_DEG * Math.cos((lat * Math.PI) / 180))]
  })
}

// Boundary ring of any fence: drawn polygon, or the circle approximated.
export const fenceRing = f => f.polygon ?? circlePoints([f.lat, f.lon], f.radius_m)

export function shapeArea(f) {
  if (!f.polygon) return Math.PI * f.radius_m ** 2
  const p = f.polygon.map(proj(f.lat))
  let s = 0
  p.forEach(([x1, y1], i) => { const [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1 })
  return Math.abs(s) / 2
}

export function perimeter(f) {
  if (!f.polygon) return 2 * Math.PI * f.radius_m
  const p = f.polygon.map(proj(f.lat))
  return p.reduce((s, [x1, y1], i) => { const [x2, y2] = p[(i + 1) % p.length]; return s + Math.hypot(x2 - x1, y2 - y1) }, 0)
}

export function centroid(points) {
  return [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length]
}

export function metres([lat1, lon1], [lat2, lon2]) {
  const [x1, y1] = proj(lat1)([lat1, lon1]), [x2, y2] = proj(lat1)([lat2, lon2])
  return Math.hypot(x2 - x1, y2 - y1)
}
