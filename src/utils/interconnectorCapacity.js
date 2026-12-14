import { isExcludedFlowCountry } from './flowDomains.js'

// Reference interconnector capacities (NTC) per border, and where on the map each
// border's arrow goes.
//
// REF_NTC.csv columns: Border, From, To, Year, NTC_F (From -> To MW), NTC_B (To -> From MW).

// Zones in the NTC file that are not countries (offshore wind hubs in the North Sea and
// the Baltic). They have no shape on the map, and BW / CW would otherwise be mistaken for
// Botswana and Curaçao.
const HUB_ZONES = new Set(['NW', 'BW', 'CW'])

const normalizeZone = code => {
  const zone = String(code || '').trim().toUpperCase()
  return zone === 'UK' ? 'GB' : zone
}

export function parseNtcCsv(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(line => line.trim())
  if (!lines.length) return []
  const header = lines[0].split(',').map(name => name.trim())
  const column = name => header.indexOf(name)
  const index = { from: column('From'), to: column('To'), year: column('Year'), forward: column('NTC_F'), backward: column('NTC_B') }
  if (Object.values(index).some(i => i < 0)) {
    throw new Error('NTC file needs the columns From, To, Year, NTC_F and NTC_B')
  }

  const byKey = new Map()
  for (const line of lines.slice(1)) {
    const cells = line.split(',')
    const from = normalizeZone(cells[index.from])
    const to = normalizeZone(cells[index.to])
    const year = Number(cells[index.year])
    const mw = value => Math.max(0, Number(value) || 0)
    const forward = mw(cells[index.forward])
    const backward = mw(cells[index.backward])
    if (!from || !to || from === to || !Number.isFinite(year)) continue
    if (HUB_ZONES.has(from) || HUB_ZONES.has(to)) continue
    if (isExcludedFlowCountry(from) || isExcludedFlowCountry(to)) continue
    if (forward <= 0 && backward <= 0) continue
    // One entry per border and year; a later row for the same border replaces an earlier one
    const [a, b] = from < to ? [from, to] : [to, from]
    byKey.set(`${year}|${a}|${b}`, { from, to, year, forward, backward })
  }
  return [...byKey.values()]
}

export function ntcYears(rows) {
  return [...new Set(rows.map(row => row.year))].sort((a, b) => a - b)
}

// ---- Border geometry ------------------------------------------------------------
//
// Everything is worked out in Web Mercator ("mercator degrees": x = longitude, y = the
// projected latitude in degrees), so the arrow angles match what the map shows.

const DEG = Math.PI / 180
const projectY = lat => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * DEG) / 2)) / DEG
const unprojectY = y => (2 * Math.atan(Math.exp(y * DEG)) - Math.PI / 2) / DEG

const SIGNIFICANT_SHARE = 0.05 // polygons smaller than 5% of a country's largest are ignored
const SHARED_TOLERANCE = 0.01 // vertices this close count as one shared border point
const GRID_CELL = 0.1
const TANGENT_RADIUS = 0.5 // shared vertices this close to the anchor set the border direction
const MAX_SEA_SAMPLES = 1500

function ringArea(ring) {
  let area = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1])
  }
  return Math.abs(area / 2)
}

function pointInRing([x, y], ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const defaultIsoOf = feature => {
  const props = feature?.properties || {}
  const raw = String(props.ISO_A2_EH || props.ISO_A2 || '').toUpperCase()
  if (raw === 'UK') return 'GB'
  if (raw === 'FX') return 'FR'
  return raw.length === 2 ? raw : null
}

// iso -> {
//   rings / points: outer rings of all the country's polygons, projected, and their vertices
//   seaPoints: vertices of its significant polygons only, so a sea link is not placed
//              off a small island (Shetland, Gotland, ...)
// }
export function buildCountryShapes(geojson, isoOf = defaultIsoOf) {
  const polygonsByIso = new Map()
  for (const feature of geojson?.features || []) {
    const iso = isoOf(feature)
    const geometry = feature?.geometry
    if (!iso || !geometry) continue
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon' ? geometry.coordinates : []
    const list = polygonsByIso.get(iso) || []
    for (const polygon of polygons) {
      const outer = polygon?.[0]
      if (!outer?.length) continue
      const ring = outer.map(([lng, lat]) => [lng, projectY(lat)])
      list.push({ ring, area: ringArea(ring) })
    }
    polygonsByIso.set(iso, list)
  }

  const shapes = new Map()
  for (const [iso, list] of polygonsByIso) {
    const largest = Math.max(0, ...list.map(polygon => polygon.area))
    if (!list.length) continue
    const rings = list.map(polygon => polygon.ring)
    const seaPoints = list.filter(polygon => polygon.area >= largest * SIGNIFICANT_SHARE).flatMap(polygon => polygon.ring)
    shapes.set(iso, { rings, points: rings.flat(), seaPoints })
  }
  return shapes
}

const inShape = (point, shape) => shape.rings.some(ring => pointInRing(point, ring))

function mean(points) {
  const sum = points.reduce((acc, [x, y]) => [acc[0] + x, acc[1] + y], [0, 0])
  return [sum[0] / points.length, sum[1] / points.length]
}

function sample(points, max) {
  if (points.length <= max) return points
  const step = points.length / max
  return Array.from({ length: max }, (_, i) => points[Math.floor(i * step)])
}

function sharedBorderPoints(shapeA, shapeB) {
  const grid = new Map()
  const cellOf = value => Math.floor(value / GRID_CELL)
  for (const point of shapeB.points) {
    const key = `${cellOf(point[0])},${cellOf(point[1])}`
    if (!grid.has(key)) grid.set(key, [])
    grid.get(key).push(point)
  }
  const shared = []
  for (const point of shapeA.points) {
    const cx = cellOf(point[0])
    const cy = cellOf(point[1])
    let found = false
    for (let dx = -1; dx <= 1 && !found; dx++) {
      for (let dy = -1; dy <= 1 && !found; dy++) {
        for (const other of grid.get(`${cx + dx},${cy + dy}`) || []) {
          if (Math.hypot(other[0] - point[0], other[1] - point[1]) <= SHARED_TOLERANCE) {
            found = true
            break
          }
        }
      }
    }
    if (found) shared.push(point)
  }
  return shared
}

// Where an arrow between countries a and b goes. On a land border it sits on the
// middle of the shared border, at right angles to it; for a sea link it sits halfway
// between the closest coasts. `dir` is the unit direction from a to b in screen
// coordinates (y down).
export function borderAnchor(shapes, a, b) {
  const shapeA = shapes.get(a)
  const shapeB = shapes.get(b)
  if (!shapeA || !shapeB) return null

  const fallback = () => {
    const ca = mean(shapeA.points)
    const cb = mean(shapeB.points)
    return [cb[0] - ca[0], cb[1] - ca[1]]
  }

  let point
  let direction
  let kind
  const shared = sharedBorderPoints(shapeA, shapeB)
  if (shared.length >= 2) {
    kind = 'land'
    const centre = mean(shared)
    point = shared.reduce((best, p) =>
      Math.hypot(p[0] - centre[0], p[1] - centre[1]) < Math.hypot(best[0] - centre[0], best[1] - centre[1]) ? p : best)

    // Border direction from the shared vertices around the anchor (principal axis)
    let near = shared.filter(p => Math.hypot(p[0] - point[0], p[1] - point[1]) <= TANGENT_RADIUS)
    if (near.length < 3) {
      near = [...shared].sort((p, q) =>
        Math.hypot(p[0] - point[0], p[1] - point[1]) - Math.hypot(q[0] - point[0], q[1] - point[1])).slice(0, 5)
    }
    const m = mean(near)
    let cxx = 0, cyy = 0, cxy = 0
    for (const [x, y] of near) {
      cxx += (x - m[0]) ** 2
      cyy += (y - m[1]) ** 2
      cxy += (x - m[0]) * (y - m[1])
    }
    if (near.length >= 2 && cxx + cyy > 0) {
      const tangent = 0.5 * Math.atan2(2 * cxy, cxx - cyy)
      direction = [-Math.sin(tangent), Math.cos(tangent)]
      // Point the normal into b
      const step = 0.05
      const probe = sign => [point[0] + sign * direction[0] * step, point[1] + sign * direction[1] * step]
      const forwardInB = inShape(probe(1), shapeB)
      const backwardInB = inShape(probe(-1), shapeB)
      if (backwardInB && !forwardInB) {
        direction = [-direction[0], -direction[1]]
      } else if (forwardInB === backwardInB) {
        const [fx, fy] = fallback()
        if (direction[0] * fx + direction[1] * fy < 0) direction = [-direction[0], -direction[1]]
      }
    } else {
      direction = fallback()
    }
  } else {
    kind = 'sea'
    const pointsA = sample(shapeA.seaPoints, MAX_SEA_SAMPLES)
    const pointsB = sample(shapeB.seaPoints, MAX_SEA_SAMPLES)
    let best = Infinity
    let pa = null
    let pb = null
    for (const p of pointsA) {
      for (const q of pointsB) {
        const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2
        if (d < best) {
          best = d
          pa = p
          pb = q
        }
      }
    }
    point = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]
    direction = best > 0 ? [pb[0] - pa[0], pb[1] - pa[1]] : fallback()
  }

  const length = Math.hypot(direction[0], direction[1]) || 1
  return {
    kind,
    x: point[0],
    y: point[1],
    dir: [direction[0] / length, -direction[1] / length],
  }
}

// Sea-link arrows can land on top of each other (GB-FR and GB-BE both cross the Strait
// of Dover). Slide them sideways, across their own direction, so each stays over the
// same stretch of sea; land-border arrows stay on their border.
export function separateAnchors(anchors, minDistance = 1.3, iterations = 40) {
  const placed = anchors.map(anchor => ({ ...anchor }))
  // Sideways unit vector in projected coordinates (dir is in screen coordinates, y down)
  const sideways = anchor => [anchor.dir[1], anchor.dir[0]]
  for (let round = 0; round < iterations; round++) {
    let moved = false
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const p = placed[i]
        const q = placed[j]
        if (p.kind !== 'sea' || q.kind !== 'sea') continue
        const gap = Math.hypot(q.x - p.x, q.y - p.y)
        if (gap >= minDistance) continue
        const push = (minDistance - gap) / 2
        for (const [self, other, fallbackSign] of [[p, q, -1], [q, p, 1]]) {
          const [sx, sy] = sideways(self)
          const along = (other.x - self.x) * sx + (other.y - self.y) * sy
          const sign = Math.abs(along) > 1e-6 ? -Math.sign(along) : fallbackSign
          self.x += sign * sx * push
          self.y += sign * sy * push
        }
        moved = true
      }
    }
    if (!moved) break
  }
  return placed
}

export const anchorLatLng = anchor => [unprojectY(anchor.y), anchor.x]

// All border arrows for the given NTC rows: [{ from, to, forward, backward, lat, lng, dir }]
// with `dir` pointing from `from` to `to`. Anchors are cached in `cache` per border.
export function placeBorderArrows(rows, shapes, cache = new Map()) {
  const entries = []
  for (const row of rows) {
    const [a, b] = row.from < row.to ? [row.from, row.to] : [row.to, row.from]
    const key = `${a}|${b}`
    if (!cache.has(key)) cache.set(key, borderAnchor(shapes, a, b))
    const anchor = cache.get(key)
    if (anchor) entries.push({ row, a, anchor })
  }
  const placed = separateAnchors(entries.map(entry => entry.anchor))
  return entries.map(({ row, a }, index) => {
    const anchor = placed[index]
    const [lat, lng] = anchorLatLng(anchor)
    // The anchor's direction runs a -> b; flip it when the row is listed b -> a
    const dir = row.from === a ? anchor.dir : [-anchor.dir[0], -anchor.dir[1]]
    return { ...row, lat, lng, dir, kind: anchor.kind }
  })
}
