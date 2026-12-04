import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregateGenerationPower, isChargingTechnology } from './generationTimeline.js'

test('charging is excluded for either source sign while discharge remains generation', () => {
  for (const charging of [75, -75]) {
    const result = aggregateGenerationPower([
      row('10:00', 'TCON', '2192.70'), row('10:00', 'B98', '150'),
      row('10:00', 'B99', charging)
    ], hour)
    assert.equal(Object.values(result)[0], 2342.7)
  }
  assert.equal(isChargingTechnology({ psr_name: 'BESS Charging' }), true)
  assert.equal(isChargingTechnology({ psr_type: 'B98', psr_name: 'BESS Discharging' }), false)
  assert.equal(isChargingTechnology({ psr_type: ' b99 ' }), true)
})

const hour = timestamp => Math.floor(timestamp / 3600000) * 3600000
const row = (time, type, value, key = 'generation_mw') => ({
  datetime_utc: `2026-11-30T${time}:00Z`, psr_type: type, [key]: value
})

test('half-hour GB readings average per technology before summing the hourly total', () => {
  const result = aggregateGenerationPower([
    row('10:00', 'B16', 100), row('10:30', 'B16', 200),
    row('10:00', 'WIND', 1000), row('10:30', 'WIND', 1200),
    row('11:00', 'B16', 300), row('11:00', 'WIND', 1500)
  ], hour)
  assert.equal(result[Date.parse('2026-11-30T10:00:00Z')], 1250)
  assert.equal(result[Date.parse('2026-11-30T11:00:00Z')], 1800)
})

test('forecast technology totals retain zero solar and numeric string wind readings', () => {
  const result = aggregateGenerationPower([
    row('00:00', 'B16', '0', 'forecast_mw'),
    row('00:00', 'WIND', '23016.000', 'forecast_mw'),
    row('00:30', 'B16', '0', 'forecast_mw'),
    row('00:30', 'WIND', '23000.000', 'forecast_mw')
  ], hour, 'forecast_mw')
  assert.equal(result[Date.parse('2026-11-30T00:00:00Z')], 23008)
})

test('missing and invalid readings do not dilute valid power values', () => {
  const result = aggregateGenerationPower([
    row('10:00', 'B16', 100), row('10:30', 'B16', null),
    row('11:00', 'B16', 'invalid'), { datetime_utc: 'invalid', generation_mw: 9 }
  ], hour)
  assert.deepEqual(Object.values(result), [100])
})
