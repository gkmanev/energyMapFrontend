import { isChargingTechnology } from './generationTimeline.js'

const FOSSIL_THERMAL_CODES = ['B02', 'B03', 'B04', 'B05', 'B06', 'B07', 'B08']
const ESO_THERMAL_CODES = ['TCON', 'TCHP', 'TIND']

export function totalInstalledCapacity(items) {
  return (items || []).reduce((total, item) => {
    const value = Number(item.installed_capacity_mw)
    return total + (Number.isFinite(value) ? value : 0)
  }, 0)
}

export async function fetchCapacityData(country, request) {
  const params = new URLSearchParams({ country: country === 'UK' ? 'GB' : country })
  let data = await request(`capacity/latest/?${params}`)
  const hasCapacity = payload => Array.isArray(payload?.items) && totalInstalledCapacity(payload.items) > 0
  if (!hasCapacity(data)) {
    // The API caches responses for an hour. An empty response from before an
    // import must not keep newly available capacity hidden in the browser.
    params.set('_refresh', String(Date.now()))
    data = await request(`capacity/latest/?${params}`)
  }
  if (!hasCapacity(data)) throw new Error(`No installed capacity data available for ${country}.`)
  return data
}

export function normalizeCountryCapacity(items, country) {
  if (country === 'BG') {
    // ESO classifies thermal output by plant role. Only the combined thermal
    // capacity can be compared without guessing individual plants' fuels.
    const thermal = (items || []).filter(item => FOSSIL_THERMAL_CODES.includes(item.psr_type))
    return [
      ...(items || []).filter(item => !FOSSIL_THERMAL_CODES.includes(item.psr_type)),
      ...(thermal.length ? [{
        psr_type: 'THRM', psr_name: 'Thermal (all fuels)',
        installed_capacity_mw: totalInstalledCapacity(thermal)
      }] : [])
    ]
  }
  if (country !== 'GB') return items
  const normalized = []
  let wind = null
  for (const item of items || []) {
    if (['B18', 'B19'].includes(item.psr_type)) {
      // GB reports actual wind as one combined series, so compare it with
      // combined installed wind capacity rather than inventing a generation split.
      if (!wind) {
        wind = { ...item, psr_type: 'WIND', psr_name: 'Wind (onshore and offshore)', installed_capacity_mw: 0 }
        normalized.push(wind)
      }
      wind.installed_capacity_mw += totalInstalledCapacity([item])
    } else {
      normalized.push(item.psr_type === 'BESS' ? { ...item, psr_type: 'B25', psr_name: 'BESS' } : item)
    }
  }
  return normalized
}

export function capacityGenerationValue(item, generation, country) {
  const type = String(item.psr_type || '').toUpperCase()
  if (isChargingTechnology(item)) return 0
  if (country === 'BG' && type === 'THRM') {
    return [...ESO_THERMAL_CODES, ...FOSSIL_THERMAL_CODES]
      .reduce((total, code) => total + (Number(generation[`psr:${code}`]) || 0), 0)
  }
  if (['B25', 'BESS'].includes(type)) {
    // Discharge and installed storage use different source codes. Prefer the
    // explicit discharge series; aliases must never count the same output twice.
    for (const code of ['B98', 'B25', 'BESS']) {
      const value = generation[`psr:${code}`]
      if (Number.isFinite(value)) return value
    }
  }
  if (country === 'GB' && type === 'B20') {
    // This GB capacity category combines bioenergy, waste, conventional hydro,
    // and other renewables. Pumped storage has its own capacity row.
    return ['B01', 'B09', 'B11', 'B12', 'B13', 'B15', 'B17', 'B20']
      .reduce((total, code) => total + (Number(generation[`psr:${code}`]) || 0), 0)
  }
  const typed = generation[`psr:${type}`]
  if (Number.isFinite(typed)) return typed
  const name = item.psr_name || item.psr_type || 'Unknown'
  return Number(generation[name]) || Number(generation[name.trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ')]) || 0
}
export function generationLookupTotal(generation) {
  // The lookup also contains raw and normalized names for each PSR series.
  // Sum code keys only so those label aliases do not multiply generation.
  return Object.entries(generation || {}).reduce((total, [key, value]) =>
    key.startsWith('psr:') && !isChargingTechnology({ psr_type: key.slice(4) })
      ? total + (Number(value) || 0) : total, 0)
}
