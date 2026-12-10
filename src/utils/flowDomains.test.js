import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregateCountryFlows, FLOW_ISO_BY_EIC, latestCountryFlowSnapshot } from './flowDomains.js'

test('Italy zonal flows produce external connections and exclude internal transfers', () => {
  const rows = [
    { out_domain_eic: '10Y1001A1001A73I', in_domain_eic: '10YFR-RTE------C', quantity_mw: 1356.34 },
    { out_domain_eic: '10Y1001A1001A788', in_domain_eic: '10YGR-HTSO-----Y', quantity_mw: 503.25 },
    { out_domain_eic: '10Y1001A1001A71M', in_domain_eic: '10Y1001A1001A70O', quantity_mw: 2338.52 },
    { out_domain_eic: '10YCH-SWISSGRIDZ', in_domain_eic: '10Y1001A1001A73I', quantity_mw: 120 },
  ]
  assert.equal(FLOW_ISO_BY_EIC['10Y1001A1001A73I'], 'IT')
  assert.deepEqual(aggregateCountryFlows(rows, 'IT'), {
    FR: { import: 0, export: 1356.34 },
    GR: { import: 0, export: 503.25 },
    CH: { import: 120, export: 0 },
  })
})

test('API country labels handle new domains without treating unknown or internal areas as neighbors', () => {
  const rows = [
    { country_from: 'IT', country_to: 'MT', quantity_mw: '106.5' },
    { country_from: 'IT', country_to: 'IT', quantity_mw: 6882.49 },
    { country_from: null, country_to: 'IT', out_domain_eic: 'unknown', quantity_mw: 1201.97 },
    { country_from: 'FR', country_to: 'DE', quantity_mw: 99 },
    { country_from: 'IT', country_to: 'GR', quantity_mw: 'invalid' },
  ]
  assert.deepEqual(aggregateCountryFlows(rows, 'IT'), { MT: { import: 0, export: 106.5 } })
})

test('UK aliases and countries with multiple bidding zones preserve flow directions', () => {
  assert.deepEqual(aggregateCountryFlows([
    { country_from: 'FR', country_to: 'GB', quantity_mw: 200 },
    { out_domain_eic: '10YNO-1--------2', in_domain_eic: '10YGB----------A', quantity_mw: 100 },
  ], 'UK'), { FR: { import: 200, export: 0 }, NO: { import: 100, export: 0 } })
})

test('Spain retains its France connection when a newer snapshot contains only Portugal', () => {
  const rows = [
    { datetime_utc: '2026-12-08T06:00:00Z', country_from: 'ES', country_to: 'FR', quantity_mw: 2091.66 },
    { datetime_utc: '2026-12-08T06:00:00Z', country_from: 'FR', country_to: 'ES', quantity_mw: 0 },
    { datetime_utc: '2026-12-08T06:00:00Z', country_from: 'PT', country_to: 'ES', quantity_mw: 0 },
    { datetime_utc: '2026-12-08T06:00:00Z', country_from: 'ES', country_to: 'PT', quantity_mw: 100 },
    { datetime_utc: '2026-12-08T07:00:00Z', country_from: 'PT', country_to: 'ES', quantity_mw: 0 },
  ]
  const snapshot = latestCountryFlowSnapshot(rows, 'ES')
  assert.equal(snapshot.length, 4)
  assert.ok(snapshot.every(row => row.datetime_utc === '2026-12-08T06:00:00Z'))
  assert.deepEqual(aggregateCountryFlows(snapshot, 'ES'), {
    FR: { import: 0, export: 2091.66 }, PT: { import: 0, export: 100 },
  })
})

test('equally covered snapshots use the newest timestamp even when all flows are zero', () => {
  const rows = ['06', '07'].flatMap(hour => [
    { datetime_utc: `2026-12-08T${hour}:00:00Z`, country_from: 'ES', country_to: 'FR', quantity_mw: hour === '06' ? 100 : 0 },
    { datetime_utc: `2026-12-08T${hour}:00:00Z`, country_from: 'FR', country_to: 'ES', quantity_mw: 0 },
  ])
  const snapshot = latestCountryFlowSnapshot(rows, 'ES')
  assert.equal(snapshot.length, 2)
  assert.ok(snapshot.every(row => row.datetime_utc === '2026-12-08T07:00:00Z'))
  assert.deepEqual(aggregateCountryFlows(snapshot, 'ES'), {})
})

test('internal and unmapped transfers do not outweigh external border coverage', () => {
  const external = { datetime_utc: '2026-12-08T06:00:00Z', country_from: 'IT', country_to: 'FR', quantity_mw: 1356.34 }
  assert.deepEqual(latestCountryFlowSnapshot([
    external,
    { datetime_utc: '2026-12-08T07:00:00Z', country_from: 'IT', country_to: 'IT', quantity_mw: 6882.49 },
    { datetime_utc: '2026-12-08T07:00:00Z', country_from: null, country_to: 'IT', quantity_mw: 500 },
  ], 'IT'), [external])
})
