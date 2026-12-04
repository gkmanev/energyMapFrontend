const COLORS_BY_PSR = Object.freeze({
  B01: '#6ba292', // Biomass
  B02: '#7f6a4d', // Lignite
  B03: '#bf8040', // Coal-derived gas
  B04: '#ff7f0e', // Gas
  B05: '#4d4d4d', // Hard coal
  B06: '#a16207', // Oil
  B07: '#9a7b4f', // Oil shale
  B08: '#806043', // Peat
  B09: '#d6604d', // Geothermal
  B10: '#7fb3d5', // Pumped hydro
  B11: '#1f77b4', // Run-of-river hydro
  B12: '#4aa3d2', // Reservoir hydro
  B13: '#17becf', // Marine
  B14: '#8e44ad', // Nuclear
  B15: '#86a873', // Other renewables
  B16: '#f5b000', // Solar
  B17: '#b56576', // Waste
  B18: '#2ca02c', // Offshore wind
  B19: '#2ca02c', // Onshore wind
  B20: '#8c8c73', // Other / grouped sources
  B25: '#64748b', // Battery storage
  B98: '#64748b', // Battery discharging
  TCON: '#7f6a4d',
  TCHP: '#bf8040',
  TIND: '#a16207',
  THRM: '#7f6a4d',
  B99: '#64748b', // Battery charging
  BESS: '#64748b',
  WIND: '#2ca02c'
})

const NAME_RULES = [
  [/solar|photovoltaic/, 'B16'],
  [/wind/, 'WIND'],
  [/nuclear/, 'B14'],
  [/battery|bess/, 'B25'],
  [/pumped/, 'B10'],
  [/run.of.river|pondage/, 'B11'],
  [/reservoir/, 'B12'],
  [/lignite|brown coal/, 'B02'],
  [/coal.derived gas/, 'B03'],
  [/hard coal/, 'B05'],
  [/gas|ccgt|ocgt/, 'B04'],
  [/oil shale/, 'B07'],
  [/oil/, 'B06'],
  [/peat/, 'B08'],
  [/geothermal/, 'B09'],
  [/marine|tidal|wave/, 'B13'],
  [/biomass/, 'B01'],
  [/waste/, 'B17'],
  [/other renewable/, 'B15']
]

export function getTechnologyPalette(item) {
  const type = String(item?.psr_type || '').trim().toUpperCase()
  const name = String(typeof item === 'string' ? item : item?.psr_name || '').toLowerCase()
  const code = COLORS_BY_PSR[type] ? type : NAME_RULES.find(([pattern]) => pattern.test(name))?.[1]
  const border = COLORS_BY_PSR[code] || '#64748b'
  const rgb = [1, 3, 5].map(offset => parseInt(border.slice(offset, offset + 2), 16))
  return { border, fill: `rgba(${rgb.join(',')},0.45)` }
}
