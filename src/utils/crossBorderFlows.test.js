import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregateCountryFlows, latestCountryFlowSnapshot } from './flowDomains.js'
import {
  HOUR_MS,
  createLimiter,
  flowSampleHours,
  hourlyBorderFlows,
  netBorderFlows,
  pickCompleteSnapshot,
} from './crossBorderFlows.js'

const H = Date.parse('2026-12-09T12:00:00Z')

test('quarter-hour rows are averaged per border and parallel borders are summed', () => {
  const rows = [
    // Four quarter-hours of DK2 -> SE4: average 100 MW
    ...[0, 15, 30, 45].map((min, i) => ({
      datetime_utc: new Date(H + min * 60000).toISOString(),
      country_from: 'DK', country_to: 'SE',
      out_domain_eic: '10YDK-2--------M', in_domain_eic: '10Y1001A1001A47J',
      quantity_mw: [80, 100, 120, 100][i],
    })),
    // DK1 -> SE3 reported hourly, twice (the API can repeat rows)
    ...[1, 2].map(() => ({ datetime_utc: '2026-12-09T12:00:00Z', country_from: 'DK', country_to: 'SE', out_domain_eic: '10YDK-1--------W', in_domain_eic: '10Y1001A1001A46L', quantity_mw: 900 })),
    // The GB<->FR total plus an interconnector breakdown that must not be added again
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: 'GB', country_to: 'FR', out_domain_eic: '10YGB----------A', in_domain_eic: '10YFR-RTE------C', quantity_mw: 1700 },
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: null, country_to: 'FR', out_domain_eic: '11Y0-0000-0265-K', in_domain_eic: '10YFR-RTE------C', quantity_mw: 700 },
    // Germany only appears as the DE-LU EIC
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: null, country_to: 'PL', out_domain_eic: '10Y1001A1001A82H', in_domain_eic: '10YPL-AREA-----S', quantity_mw: 450 },
    // Internal, next-hour, invalid and negative rows are ignored
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: 'IT', country_to: 'IT', quantity_mw: 500 },
    { datetime_utc: '2026-12-09T13:00:00Z', country_from: 'FR', country_to: 'ES', quantity_mw: 700 },
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: 'FR', country_to: 'ES', quantity_mw: 'n/a' },
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: 'ES', country_to: 'FR', quantity_mw: -5 },
  ]
  assert.deepEqual(hourlyBorderFlows(rows, H), { 'DK>SE': 1000, 'GB>FR': 1700, 'DE>PL': 450 })
})

test('net flows average over samples where the border reported and keep gross flows', () => {
  const flows = netBorderFlows([
    { 'FR>ES': 1000, 'ES>FR': 200, 'BG>RO': 300 },
    { 'FR>ES': 600, 'ES>FR': 0 },
    { 'RO>BG': 500 },
  ])
  assert.deepEqual(flows, [
    { from: 'FR', to: 'ES', mw: 700, forward: 800, reverse: 100, samples: 2 },
    { from: 'RO', to: 'BG', mw: 100, forward: 250, reverse: 150, samples: 2 },
  ])
})

test('Russia flows are never used, whether labelled or only given as an EIC', () => {
  const rows = [
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: 'RU', country_to: 'FI', quantity_mw: 900 },
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: 'FI', country_to: 'RU', quantity_mw: 50 },
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: null, country_to: 'GE', out_domain_eic: '10Y1001A1001A49F', in_domain_eic: '10Y1001A1001B012', quantity_mw: 300 },
    { datetime_utc: '2026-12-09T12:00:00Z', country_from: 'FI', country_to: 'EE', quantity_mw: 400 },
  ]
  assert.deepEqual(hourlyBorderFlows(rows, H), { 'FI>EE': 400 })
  assert.deepEqual(aggregateCountryFlows(rows, 'FI'), { EE: { import: 0, export: 400 } })
  assert.deepEqual(latestCountryFlowSnapshot(rows, 'FI').map(row => row.country_to), ['EE'])
})

test('latest snapshot skips a partly published newest hour', () => {
  const full = { 'FR>ES': 1, 'ES>FR': 0, 'BG>RO': 2, 'DE>PL': 3, 'NL>BE': 4 }
  const partial = { 'FR>ES': 1 }
  const candidates = [
    { hour: 3, snapshot: partial },
    { hour: 2, snapshot: full },
    { hour: 1, snapshot: full },
  ]
  assert.equal(pickCompleteSnapshot(candidates).hour, 2)
  assert.equal(pickCompleteSnapshot([{ hour: 5, snapshot: full }, { hour: 4, snapshot: full }]).hour, 5)
  assert.equal(pickCompleteSnapshot([]), null)
})

test('sample hours cover the bucket and skip hours that have not finished', () => {
  const now = Date.parse('2026-12-10T10:20:00Z')
  assert.deepEqual(flowSampleHours(Date.parse('2026-12-10T08:00:00Z'), 'hours', now), [Date.parse('2026-12-10T08:00:00Z')])
  assert.deepEqual(flowSampleHours(Date.parse('2026-12-10T10:15:00Z'), 'hours', now), [])
  assert.deepEqual(
    flowSampleHours(Date.parse('2026-12-10T00:00:00Z'), 'days', now).map(h => new Date(h).getUTCHours()),
    [1, 5, 9],
  )
  assert.equal(flowSampleHours(Date.parse('2026-11-01T00:00:00Z'), 'months', now).length, 8)
  const yearly = flowSampleHours(Date.parse('2025-01-01T00:00:00Z'), 'years', now)
  assert.equal(yearly.length, 12)
  assert.ok(yearly.every(h => new Date(h).getUTCDate() === 15 && h % HOUR_MS === 0))
})

test('limiter never runs more tasks than allowed', async () => {
  const limit = createLimiter(2)
  let active = 0
  let peak = 0
  const results = await Promise.all([1, 2, 3, 4, 5].map(n => limit(async () => {
    active++
    peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, 5))
    active--
    return n * 2
  })))
  assert.deepEqual(results, [2, 4, 6, 8, 10])
  assert.equal(peak, 2)
})
