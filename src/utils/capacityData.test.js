import { test } from 'node:test'
import assert from 'node:assert/strict'
import { totalInstalledCapacity, normalizeCountryCapacity, capacityGenerationValue, fetchCapacityData } from './capacityData.js'

test('GB capacity combines wind and preserves the installed total', () => {
  const items = [
    { psr_type: 'B18', installed_capacity_mw: '16500.0' },
    { psr_type: 'B19', installed_capacity_mw: 16500 },
    { psr_type: 'BESS', installed_capacity_mw: 7500 },
    { psr_type: 'B16', psr_name: 'Solar PV', installed_capacity_mw: 22000 }
  ]
  const result = normalizeCountryCapacity(items, 'GB')
  assert.equal(result.length, 3)
  assert.equal(result.find(item => item.psr_type === 'WIND').installed_capacity_mw, 33000)
  assert.equal(result.find(item => item.psr_type === 'B25').installed_capacity_mw, 7500)
  assert.equal(totalInstalledCapacity(result), totalInstalledCapacity(items))
  assert.equal(items[0].psr_type, 'B18')
  assert.equal(normalizeCountryCapacity(items, 'FR'), items)
})

test('different GB capacity and generation labels match by PSR code', () => {
  assert.equal(capacityGenerationValue({ psr_type: 'B16', psr_name: 'Solar PV' }, {
    Solar: 1000, 'psr:B16': 1000
  }, 'GB'), 1000)
  assert.equal(capacityGenerationValue({ psr_type: 'B04', psr_name: 'Gas (CCGT, OCGT, engines)' }, {
    'Fossil Gas': 7000, 'psr:B04': 7000
  }, 'GB'), 7000)
  assert.equal(capacityGenerationValue({ psr_type: 'WIND' }, { 'psr:WIND': 23000 }, 'GB'), 23000)
})

test('the GB grouped renewables category sums its technologies without pumped storage', () => {
  assert.equal(capacityGenerationValue({ psr_type: 'B20' }, {
    'psr:B01': 2000, 'psr:B11': 400, 'psr:B17': 100, 'psr:B20': 50,
    'psr:B10': 500, 'psr:WIND': 23000
  }, 'GB'), 2550)
})

test('capacity totals accept numeric API strings and ignore invalid values', () => {
  assert.equal(totalInstalledCapacity([
    { installed_capacity_mw: '31500.0' }, { installed_capacity_mw: 5900 },
    { installed_capacity_mw: null }, { installed_capacity_mw: 'invalid' }
  ]), 37400)
})

test('a cached empty GB response is retried at a fresh URL', async () => {
  const urls = []
  const payload = { country: 'GB', items: [{ psr_type: 'B16', installed_capacity_mw: 22000 }] }
  const result = await fetchCapacityData('GB', async url => {
    urls.push(url)
    return urls.length === 1 ? { country: 'GB', items: [] } : payload
  })
  assert.equal(result, payload)
  assert.equal(urls.length, 2)
  assert.equal(urls[0], 'capacity/latest/?country=GB')
  assert.match(urls[1], /country=GB&_refresh=\d+/)
})

test('an empty fresh response produces an error instead of artificial capacity', async () => {
  let calls = 0
  await assert.rejects(fetchCapacityData('GB', async () => {
    calls++
    return { items: [] }
  }), /No installed capacity data available for GB/)
  assert.equal(calls, 2)
})

test('available capacity uses the cache without an unnecessary retry', async () => {
  let calls = 0
  await fetchCapacityData('UK', async url => {
    calls++
    assert.equal(url, 'capacity/latest/?country=GB')
    return { items: [{ installed_capacity_mw: 112400 }] }
  })
  assert.equal(calls, 1)
})
