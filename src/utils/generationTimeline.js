// Average repeated power readings within each technology before adding technologies.
// Summing half-hour MW readings would otherwise double the hourly generation.
export function aggregateGenerationPower(items, bucketTimestamp, valueKey = 'generation_mw') {
  const buckets = new Map()
  for (const item of items || []) {
    if (isChargingTechnology(item)) continue
    if (item[valueKey] == null) continue
    const timestamp = Date.parse(item.datetime_utc)
    const value = Number(item[valueKey])
    if (!Number.isFinite(timestamp) || !Number.isFinite(value)) continue
    const bucket = bucketTimestamp(timestamp)
    if (!Number.isFinite(bucket)) continue
    if (!buckets.has(bucket)) buckets.set(bucket, new Map())
    const technologies = buckets.get(bucket)
    const key = item.psr_type || item.psr_name || 'total'
    const stats = technologies.get(key) || { sum: 0, count: 0 }
    stats.sum += value
    stats.count++
    technologies.set(key, stats)
  }
  return Object.fromEntries([...buckets].map(([timestamp, technologies]) => [
    timestamp,
    [...technologies.values()].reduce((total, stats) => total + stats.sum / stats.count, 0)
  ]))
}

export function isChargingTechnology(item) {
  return String(item?.psr_type || '').trim().toUpperCase() === 'B99'
    || /(?:bess|battery).*\bcharging\b/i.test(item?.psr_name || '')
}
