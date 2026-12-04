import { test } from 'node:test'
import assert from 'node:assert/strict'
import { totalInstalledCapacity, normalizeCountryCapacity, capacityGenerationValue, fetchCapacityData, generationLookupTotal, buildCapacityBarRows } from './capacityData.js'

test('capacity bars show both BESS directions without adding charging to capacity or generation totals', () => {
  const items = [{ psr_type: 'B25', installed_capacity_mw: 1200 }]
  for (const charging of [75, -75, 0]) {
    const generation = { 'psr:B98': 150, 'psr:B99': charging }
    const rows = buildCapacityBarRows(items, generation, 'BG')
    assert.deepEqual(rows.map(row => row.label), ['BESS Discharging', 'BESS Charging'])
    assert.equal(rows[0].generation, 150)
    assert.equal(rows[0].remaining, 1050)
    assert.equal(rows[1].generation, -Math.abs(charging))
    assert.equal(rows[1].remaining, 0)
    assert.equal(rows.reduce((sum, row) => sum + row.capacity, 0), 1200)
    assert.equal(generationLookupTotal(generation), 150)
  }
})

test('BESS activity remains visible without installed battery capacity', () => {
  const rows = buildCapacityBarRows([], { 'psr:B98': 120, 'psr:B99': -75 }, 'BG')
  assert.deepEqual(rows.map(row => [row.label, row.capacity, row.generation]), [
    ['BESS Discharging', 0, 120], ['BESS Charging', 0, -75]
  ])
  assert.deepEqual(buildCapacityBarRows([], {}, 'FR'), [])
})

test('BG thermal output reconciles at the combined level without inventing fuel splits', () => {
  const capacity = [
    { psr_type: 'B02', installed_capacity_mw: '4000' },
    { psr_type: 'B04', installed_capacity_mw: 1000 },
    { psr_type: 'B05', installed_capacity_mw: 500 },
    { psr_type: 'B25', installed_capacity_mw: 1200 },
    { psr_type: 'B14', installed_capacity_mw: 2000 }
  ]
  const normalized = normalizeCountryCapacity(capacity, 'BG')
  const thermal = normalized.find(item => item.psr_type === 'THRM')
  assert.equal(thermal.installed_capacity_mw, 5500)
  assert.equal(totalInstalledCapacity(normalized), totalInstalledCapacity(capacity))
  const generation = { 'psr:TCON': 2192.70, 'psr:TCHP': 400, 'psr:TIND': 171.06 }
  assert.ok(Math.abs(capacityGenerationValue(thermal, generation, 'BG') - 2763.76) < 1e-8)
  assert.equal(capacityGenerationValue({ psr_type: 'B02' }, generation, 'BG'), 0)
  assert.equal(capacity[0].psr_type, 'B02')
})

test('battery discharging matches installed batteries and charging stays consumption', () => {
  const generation = { 'psr:B98': 150, 'psr:B25': 150, 'psr:B99': -75 }
  assert.equal(capacityGenerationValue({ psr_type: 'B25' }, generation, 'BG'), 150)
  assert.equal(capacityGenerationValue({ psr_type: 'B99' }, generation, 'BG'), 0)
  assert.equal(capacityGenerationValue({ psr_type: 'B25' }, { 'psr:B98': 0, 'psr:B25': 150 }, 'BG'), 0)
  assert.equal(capacityGenerationValue({ psr_type: 'B25' }, { 'psr:B25': 150 }, 'FR'), 150)
})

test('actual generation total keeps unmatched output and ignores name aliases and charging', () => {
  for (const charging of [75, -75]) {
    assert.equal(generationLookupTotal({
      'psr:TCON': 2192.7, 'psr:B98': 150, 'psr:B99': charging,
      'Thermal Condensing': 2192.7, 'thermal condensing': 2192.7,
      'BESS Discharging': 150, 'BESS Charging': charging
    }), 2342.7)
  }
})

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
