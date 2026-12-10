import { FLOW_ISO_BY_EIC, isExcludedFlowCountry } from './flowDomains.js'

export const HOUR_MS = 3600000

export function flowRowIso(row, side) {
  const label = side === 'from' ? row?.country_from : row?.country_to
  const eic = side === 'from' ? row?.out_domain_eic : row?.in_domain_eic
  const iso = label || FLOW_ISO_BY_EIC[eic] || null
  return iso === 'UK' ? 'GB' : iso
}

// Directed country-to-country flows (MW) for one hour: { 'FR>ES': 1223, ... }.
// Each EIC border is averaged within the hour first, because some borders report
// quarter-hours next to (or instead of) hourly values. Borders that join the same
// pair of countries (bidding zones, parallel interconnectors) are then added up.
export function hourlyBorderFlows(rows, hourStart) {
  const perBorder = new Map()
  for (const row of rows || []) {
    const ts = Date.parse(row?.datetime_utc)
    const mw = Number(row?.quantity_mw)
    if (!Number.isFinite(ts) || !Number.isFinite(mw) || mw < 0) continue
    if (Math.floor(ts / HOUR_MS) * HOUR_MS !== hourStart) continue
    const from = flowRowIso(row, 'from')
    const to = flowRowIso(row, 'to')
    if (!from || !to || from === to) continue
    if (isExcludedFlowCountry(from) || isExcludedFlowCountry(to)) continue
    const key =`${from}>${to}|${row.out_domain_eic || from}|${row.in_domain_eic || to}`
    const stats = perBorder.get(key) || { sum: 0, count: 0 }
    stats.sum += mw
    stats.count++
    perBorder.set(key, stats)
  }
  const result = {}
  for (const [key, { sum, count }] of perBorder) {
    const pair = key.split('|')[0]
    result[pair] = (result[pair] || 0) + sum / count
  }
  return result
}

// Net flow per pair of countries, averaged over the hourly snapshots in which that
// border reported. Returns [{ from, to, mw, forward, reverse, samples }] where `from`
// is the net exporter and `forward`/`reverse` are the gross flows from -> to / to -> from.
export function netBorderFlows(snapshots) {
  const pairs = new Map()
  for (const snapshot of snapshots || []) {
    if (!snapshot) continue
    const seen = new Set()
    for (const key of Object.keys(snapshot)) {
      const [a, b] = key.split('>')
      const pairKey = a < b ? `${a}|${b}` : `${b}|${a}`
      if (seen.has(pairKey)) continue
      seen.add(pairKey)
      const [first, second] = pairKey.split('|')
      const stats = pairs.get(pairKey) || { first, second, ab: 0, ba: 0, samples: 0 }
      stats.ab += Number(snapshot[`${first}>${second}`]) || 0
      stats.ba += Number(snapshot[`${second}>${first}`]) || 0
      stats.samples++
      pairs.set(pairKey, stats)
    }
  }
  const flows = []
  for (const { first, second, ab, ba, samples } of pairs.values()) {
    const forwardAvg = ab / samples
    const reverseAvg = ba / samples
    const net = forwardAvg - reverseAvg
    const exporterFirst = net >= 0
    flows.push({
      from: exporterFirst ? first : second,
      to: exporterFirst ? second : first,
      mw: Math.abs(net),
      forward: exporterFirst ? forwardAvg : reverseAvg,
      reverse: exporterFirst ? reverseAvg : forwardAvg,
      samples,
    })
  }
  return flows.sort((x, y) => y.mw - x.mw)
}

// The newest hour is often only partly published, and a missing border would read as
// "no flow". From candidates ordered newest first, pick the newest one that reports at
// least `ratio` of the borders the best-covered candidate does.
export function pickCompleteSnapshot(candidates, ratio = 0.9) {
  const pairCount = snapshot => new Set(Object.keys(snapshot || {}).map(key => key.split('>').sort().join('|'))).size
  const counts = (candidates || []).map(candidate => pairCount(candidate.snapshot))
  const best = Math.max(0, ...counts)
  if (!best) return null
  return candidates[counts.findIndex(count => count >= best * ratio)]
}

// Hour starts sampled to describe one slider bucket. Fetching every hour of a day,
// month or year would mean megabytes per step, so longer buckets use a spread of
// hours across the bucket and are labelled as sampled averages. Hours that have not
// finished yet are dropped.
export function flowSampleHours(bucketStart, range, now = Date.now()) {
  const lastCompleteHour = Math.floor(now / HOUR_MS) * HOUR_MS - HOUR_MS
  const start = new Date(bucketStart)
  const year = start.getUTCFullYear()
  const month = start.getUTCMonth()
  let hours
  if (range === 'days') {
    const day = Date.UTC(year, month, start.getUTCDate())
    hours = [1, 5, 9, 13, 17, 21].map(hour => day + hour * HOUR_MS)
  } else if (range === 'months') {
    hours = [2, 9, 16, 23].flatMap(day => [3, 15].map(hour => Date.UTC(year, month, day, hour)))
  } else if (range === 'years') {
    hours = Array.from({ length: 12 }, (_, m) => Date.UTC(year, m, 15, m % 2 ? 3 : 15))
  } else {
    hours = [Math.floor(bucketStart / HOUR_MS) * HOUR_MS]
  }
  return hours.filter(hour => hour <= lastCompleteHour)
}

export function createLimiter(concurrency) {
  let active = 0
  const queue = []
  const next = () => {
    if (active >= concurrency || !queue.length) return
    const { task, resolve, reject } = queue.shift()
    active++
    Promise.resolve().then(task).then(resolve, reject).finally(() => {
      active--
      next()
    })
  }
  return task => new Promise((resolve, reject) => {
    queue.push({ task, resolve, reject })
    next()
  })
}

// Fixed reference so widths stay comparable while the time slider moves.
export const FLOW_REFERENCE_MW = 5000

// Stroke width in px for a flow; `scale` follows the map zoom.
export function flowStrokeWidth(mw, scale = 1) {
  const t = Math.min(Math.max(Number(mw) || 0, 0) / FLOW_REFERENCE_MW, 1)
  return Math.min(14, Math.max(1.1, (1.3 + 8.2 * Math.sqrt(t)) * scale))
}

