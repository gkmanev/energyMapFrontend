export const FLOW_EIC_BY_ISO = Object.freeze({
  AL: '10YAL-KESH-----5',
  AT: '10YAT-APG------L',
  BA: '10YBA-JPCC-----D',
  BE: '10YBE----------2',
  BG: '10YCA-BULGARIA-R',
  BY: '10Y1001A1001A51S',
  CH: '10YCH-SWISSGRIDZ',
  CY: '10YCY-1001A0003J',
  CZ: '10YCZ-CEPS-----N',
  DE: [
    '10YDE-VE-------2',
    '10YDE-RWENET---I',
    '10YDE-EON------1',
    '10YDE-ENBW-----N',
  ],
  DK: ['10YDK-1--------W', '10YDK-2--------M'],
  EE: '10Y1001A1001A39I',
  ES: '10YES-REE------0',
  FI: '10YFI-1--------U',
  FR: '10YFR-RTE------C',
  GB: '10YGB----------A',
  GR: '10YGR-HTSO-----Y',
  HR: '10YHR-HEP------M',
  HU: '10YHU-MAVIR----U',
  IE: '10YIE-1001A00010',
  IT: [
    '10Y1001A1001A70O',
    '10Y1001A1001A71M',
    '10Y1001A1001A73I',
    '10Y1001A1001A74G',
    '10Y1001A1001A75E',
    '10Y1001A1001A788',
  ],
  LT: '10YLT-1001A0008Q',
  LU: '10YLU-CEGEDEL-NQ',
  LV: '10YLV-1001A00074',
  MD: '10Y1001A1001A990',
  ME: '10YCS-CG-TSO---S',
  MK: '10YMK-MEPSO----8',
  MT: '10Y1001A1001A93C',
  NL: '10YNL----------L',
  NO: [
    '10YNO-1--------2',
    '10YNO-2--------T',
    '10YNO-3--------J',
    '10YNO-4--------9',
    '10Y1001A1001A48H',
  ],
  PL: '10YPL-AREA-----S',
  PT: '10YPT-REN------W',
  RO: '10YRO-TEL------P',
  RS: '10YCS-SERBIATSOV',
  SE: [
    '10Y1001A1001A44P',
    '10Y1001A1001A45N',
    '10Y1001A1001A46L',
    '10Y1001A1001A47J',
  ],
  SI: '10YSI-ELES-----O',
  SK: '10YSK-SEPS-----K',
  TR: '10YTR-TEIAS----W',
  UA: '10Y1001C--00003F',
  XK: '10Y1001C--00100H',
  GE: '10Y1001A1001B012',
})

// Domains the API returns without a country label. They are only used to name the
// country at the other end of a border, never to query the API for a country.
// Deliberately left out because they repeat a border that is already reported:
// UA-IPS (10Y1001C--000182, same values as UA) and the GB interconnector domains
// IFA, IFA2 and ElecLink (they add up to the GB<->FR total).
const EXTRA_EIC_ISO = Object.freeze({
  '10Y1001A1001A82H': 'DE', // DE-LU bidding zone
  '10Y1001A1001A51S': 'BY',
  '10Y1001A1001A869': 'UA', // UA-DobTPP
  '10Y1001A1001B004': 'AM',
  '10Y1001A1001B05V': 'AZ',
  '10Y1001C--00096J': 'IT', // Italian virtual zones (internal transfers)
  '10Y1001A1001A885': 'IT',
  '10Y1001A1001A893': 'IT',
})

export const FLOW_ISO_BY_EIC = Object.freeze(
  Object.entries(FLOW_EIC_BY_ISO).reduce((acc, [iso, value]) => {
    const codes = Array.isArray(value) ? value : [value]
    codes.forEach((code) => {
      acc[code] = iso
    })
    return acc
  }, { ...EXTRA_EIC_ISO })
)

// Countries whose flows are never used anywhere in the app, whatever the API returns
export const EXCLUDED_FLOW_COUNTRIES = Object.freeze(new Set(['RU']))

export function isExcludedFlowCountry(iso) {
  return EXCLUDED_FLOW_COUNTRIES.has(iso)
}

export function aggregateCountryFlows(items, countryIso) {
  const normalizeIso = iso => iso === 'UK' ? 'GB' : iso
  const center = normalizeIso(countryIso)
  const result = {}
  for (const row of items) {
    const from = normalizeIso(row.country_from || FLOW_ISO_BY_EIC[row.out_domain_eic])
    const to = normalizeIso(row.country_to || FLOW_ISO_BY_EIC[row.in_domain_eic])
    const quantity = Number(row.quantity_mw)
    if (!from || !to || from === to || !Number.isFinite(quantity) || quantity <= 0) continue
    if (isExcludedFlowCountry(from) || isExcludedFlowCountry(to)) continue
    const neighbor = from === center ? to : to === center ? from : null
    if (!neighbor) continue
    const totals = result[neighbor] ||= { import: 0, export: 0 }
    totals[from === center ? 'export' : 'import'] += quantity
  }
  return result
}

export function latestCountryFlowSnapshot(items, countryIso) {
  const center = countryIso === 'UK' ? 'GB' : countryIso
  const snapshots = new Map()
  for (const row of items) {
    const from = row.country_from || FLOW_ISO_BY_EIC[row.out_domain_eic]
    const to = row.country_to || FLOW_ISO_BY_EIC[row.in_domain_eic]
    const timestamp = Date.parse(row.datetime_utc)
    if (!from || !to || from === to || (from !== center && to !== center) || !Number.isFinite(timestamp)) continue
    if (isExcludedFlowCountry(from) || isExcludedFlowCountry(to)) continue
    const snapshot = snapshots.get(timestamp) || { timestamp, directions: new Set(), items: [] }
    snapshot.directions.add(`${from}:${to}`)
    snapshot.items.push(row)
    snapshots.set(timestamp, snapshot)
  }
  const best = [...snapshots.values()].sort((a, b) =>
    b.directions.size - a.directions.size || b.timestamp - a.timestamp,
  )[0]
  return best?.items || []
}
