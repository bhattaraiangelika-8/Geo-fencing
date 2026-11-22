// Run: node src/lib/geo.check.mjs
import assert from 'node:assert/strict'
import { circlePoints, metres, perimeter, shapeArea } from './geo.js'

const sq = { lat: 27.72, lon: 85.54, polygon: [[27.72, 85.54], [27.72 + 100 / 111_195, 85.54], [27.72 + 100 / 111_195, 85.54 + 100 / (111_195 * Math.cos(27.72 * Math.PI / 180))], [27.72, 85.54 + 100 / (111_195 * Math.cos(27.72 * Math.PI / 180))]] }
assert(Math.abs(shapeArea(sq) - 10_000) < 50, '100 m square = 1 ha')
assert(Math.abs(perimeter(sq) - 400) < 2)
assert(Math.abs(shapeArea({ radius_m: 50 }) - Math.PI * 2500) < 1)
for (const p of circlePoints([27.72, 85.54], 50)) assert(Math.abs(metres([27.72, 85.54], p) - 50) < 0.5)
console.log('geo ok')
