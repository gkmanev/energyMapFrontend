import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseNtcCsv, ntcYears, buildCountryShapes, borderAnchor, placeBorderArrows, separateAnchors } from './interconnectorCapacity.js'

test('NTC rows map UK to GB and drop hubs, Russia and empty borders', () => {
  const rows = parseNtcCsv([
    'Border,From,To,Year,NTC_F,NTC_B',
    'AT-IT,AT,IT,2024,625,145',
    'FR-UK,FR,UK,2030,4000,4000',
    'BW-DE,BW,DE,2040,500,500',
    'NW-UK,NW,UK,2040,3800,3800',
    'NO-RU,NO,RU,2024,50,50',
    'AL-MK,AL,MK,2024,0,0',
  ].join('\r\n'))
  assert.deepEqual(rows, [
    { from: 'AT', to: 'IT', year: 2024, forward: 625, backward: 145 },
    { from: 'FR', to: 'GB', year: 2030, forward: 4000, backward: 4000 },
  ])
  assert.deepEqual(ntcYears(rows), [2024, 2030])
})

test('NTC file without the needed columns is rejected', () => {
  assert.throws(() => parseNtcCsv('Border,Year\nAT-DE,2024'))
})

const square = (iso, x0, y0, x1, y1) => ({
  type: 'Feature',
  properties: { ISO_A2_EH: iso },
  geometry: { type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] },
})

// A | B side by side sharing the line x = 10, C across the sea to the east of B
const geojson = {
  type: 'FeatureCollection',
  features: [
    {
      ...square('AA', 0, 40, 10, 50),
      geometry: { type: 'Polygon', coordinates: [[[0, 40], [10, 40], [10, 42], [10, 44], [10, 46], [10, 48], [10, 50], [0, 50], [0, 40]]] },
    },
    {
      ...square('BB', 10, 40, 20, 50),
      geometry: { type: 'Polygon', coordinates: [[[10, 40], [20, 40], [20, 50], [10, 50], [10, 48], [10, 46], [10, 44], [10, 42], [10, 40]]] },
    },
    square('CC', 24, 40, 30, 50),
  ],
}

test('land border arrow sits on the shared border and points across it', () => {
  const shapes = buildCountryShapes(geojson)
  const anchor = borderAnchor(shapes, 'AA', 'BB')
  assert.equal(anchor.kind, 'land')
  assert.equal(anchor.x, 10)
  assert.ok(Math.abs(anchor.dir[0] - 1) < 1e-9, 'points east, into BB')
  assert.ok(Math.abs(anchor.dir[1]) < 1e-9)
})

test('sea link arrow sits halfway between the closest coasts', () => {
  const shapes = buildCountryShapes(geojson)
  const anchor = borderAnchor(shapes, 'BB', 'CC')
  assert.equal(anchor.kind, 'sea')
  assert.equal(anchor.x, 22)
  assert.ok(anchor.dir[0] > 0.99)
})

test('arrows follow the direction of each row', () => {
  const shapes = buildCountryShapes(geojson)
  const [arrow] = placeBorderArrows([{ from: 'BB', to: 'AA', year: 2024, forward: 100, backward: 50 }], shapes)
  assert.ok(arrow.dir[0] < -0.99, 'BB -> AA points west')
  assert.ok(Math.abs(arrow.lng - 10) < 1e-9)
  assert.ok(arrow.lat > 40 && arrow.lat < 50)
})

test('unknown countries get no arrow', () => {
  const shapes = buildCountryShapes(geojson)
  assert.equal(borderAnchor(shapes, 'AA', 'ZZ'), null)
})

test('overlapping sea arrows are moved apart sideways; land arrows stay', () => {
  const placed = separateAnchors([
    { kind: 'sea', x: 0, y: 0, dir: [1, 0] },
    { kind: 'sea', x: 0.2, y: 0, dir: [1, 0] },
    { kind: 'land', x: 0, y: 0.1, dir: [1, 0] },
  ], 1)
  const [a, b, land] = placed
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 0.999)
  assert.equal(a.x, 0, 'moved across the arrow, not along it')
  assert.equal(b.x, 0.2)
  assert.deepEqual([land.x, land.y], [0, 0.1])
})
