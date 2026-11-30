export function flowBucket(timestamp, range, local = false) {
  const date = new Date(timestamp)
  const year = local ? date.getFullYear() : date.getUTCFullYear()
  const month = local ? date.getMonth() : date.getUTCMonth()
  const day = local ? date.getDate() : date.getUTCDate()
  if (range === 'years') return Date.UTC(year, 0, 1)
  if (range === 'months') return Date.UTC(year, month, 1)
  if (range === 'days') return Date.UTC(year, month, day)
  return Math.floor(Number(timestamp) / 3600000) * 3600000
}

export function averageFlowSeries(series, range) {
  const buckets = new Map()
  for (const point of series) {
    const ts = flowBucket(point.ts, range)
    if (!Number.isFinite(ts)) continue
    const bucket = buckets.get(ts) || { ts, imports: 0, exports: 0, net: 0, count: 0 }
    for (const key of ['imports', 'exports', 'net']) bucket[key] += Number(point[key]) || 0
    bucket.count++
    buckets.set(ts, bucket)
  }
  return [...buckets.values()].sort((a, b) => a.ts - b.ts).map(bucket => ({
    ts: bucket.ts,
    imports: bucket.imports / bucket.count,
    exports: bucket.exports / bucket.count,
    net: bucket.net / bucket.count,
  }))
}
