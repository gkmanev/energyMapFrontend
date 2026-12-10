<template>
  <div class="pf-card">
    <div class="pf-header">
      <span class="pf-title">
        {{ countryIso }} cross-border flows
      </span>
      <span class="pf-unit">MW</span>
    </div>
    <div v-if="!loading && !error && selectedItems.length" class="pf-data-time">
      {{ dataTimeLabel }}
    </div>

    <div v-if="error" class="pf-status pf-error">
      {{ error }}
    </div>
    <div v-else-if="loading" class="pf-status pf-loading">
      Loading flows…
    </div>
    <div v-else-if="!selectedItems.length" class="pf-status">No flow data for the selected time.</div>
    <div v-else-if="!neighboursWithFlow.length" class="pf-status">No non-zero cross-border flows reported for this snapshot.</div>

    <!-- responsive square wrapper -->
    <div v-else class="pf-svg-wrapper">
      <svg
        class="pf-svg"
        :viewBox="`0 0 ${W} ${H}`"
        preserveAspectRatio="xMidYMid meet"
      >
        <defs>
          <marker
            id="pf-arrow-export"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="4"
            markerHeight="4"
            orient="auto"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" class="pf-arrow-export" />
          </marker>
          <marker
            id="pf-arrow-import"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="4"
            markerHeight="4"
            orient="auto"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" class="pf-arrow-import" />
          </marker>
        </defs>

        <!-- LINKS FIRST -->
        <g v-for="nb in neighboursWithFlow" :key="nb.iso + '-links'">
          <!-- EXPORT: center -> neighbour -->
          <path
            v-if="nb.export > 0"
            class="pf-link pf-link-export"
            :d="linkPath(cx, cy, centerRadius, nb.x, nb.y, neighbourRadius, 2)"
            marker-end="url(#pf-arrow-export)"
          />
          <!-- IMPORT: neighbour -> center -->
          <path
            v-if="nb.import > 0"
            class="pf-link pf-link-import"
            :d="linkPath(nb.x, nb.y, neighbourRadius, cx, cy, centerRadius, 2)"
            marker-end="url(#pf-arrow-import)"
          />

          <!-- labels pushed well to the side of the arrow -->
          <g v-if="nb.export > 0" :transform="labelTransform(nb, 'export')">
            <text class="pf-label-text">EX {{ fmt(nb.export) }}</text>
          </g>
          <g v-if="nb.import > 0" :transform="labelTransform(nb, 'import')">
            <text class="pf-label-text">IM {{ fmt(nb.import) }}</text>
          </g>
        </g>

        <!-- NEIGHBOURS -->
        <g
          v-for="nb in neighboursWithFlow"
          :key="nb.iso + '-node'"
          :transform="`translate(${nb.x},${nb.y})`"
        >
          <circle :r="neighbourRadius" class="pf-node-neighbour-bg" />
          <text class="pf-node-neighbour-iso">{{ nb.iso }}</text>
        </g>

        <!-- CENTER -->
        <g :transform="`translate(${cx},${cy})`">
          <circle :r="centerRadius" class="pf-node-center-bg" />
          <text class="pf-node-center-iso">{{ countryIso }}</text>
          <text class="pf-node-center-label">{{ centerName }}</text>
        </g>
      </svg>
    </div>
  </div>
</template>

<script>
import { FLOW_EIC_BY_ISO, FLOW_ISO_BY_EIC, aggregateCountryFlows, isExcludedFlowCountry, latestCountryFlowSnapshot } from '@/utils/flowDomains'
import { API_ROOT_URL } from '@/config/api'
import { flowBucket } from '@/utils/flowTimeline'

const COUNTRY_NEIGHBOURS = {
  AD: ['FR', 'ES'],
  AL: ['ME', 'XK', 'MK', 'GR'],
  AM: ['GE', 'AZ', 'TR', 'IR'],
  AT: ['DE', 'CZ', 'SK', 'HU', 'SI', 'IT', 'CH', 'LI'],
  AZ: ['RU', 'GE', 'AM', 'IR', 'TR'],
  BA: ['HR', 'RS', 'ME'],
  BE: ['FR', 'DE', 'NL', 'LU', 'GB'],
  BG: ['RO', 'GR', 'TR', 'RS', 'MK'],
  BY: ['PL', 'LT', 'LV', 'RU', 'UA'],
  CH: ['FR', 'DE', 'AT', 'IT', 'LI'],
  CY: [],
  CZ: ['DE', 'PL', 'SK', 'AT'],
  DE: ['DK', 'PL', 'CZ', 'AT', 'CH', 'FR', 'LU', 'BE', 'NL'],
  DK: ['DE', 'SE', 'NO', 'GB'],
  EE: ['LV', 'RU', 'FI'],
  ES: ['PT', 'FR', 'AD'],
  FI: ['SE', 'NO', 'RU', 'EE'],
  FR: ['BE', 'LU', 'DE', 'CH', 'IT', 'ES', 'AD', 'GB'],
  GB: ['IE', 'FR', 'NL', 'BE', 'NO', 'DK'],
  GE: ['RU', 'AM', 'AZ', 'TR'],
  GR: ['AL', 'MK', 'BG', 'TR', 'IT'],
  HR: ['SI', 'HU', 'RS', 'BA', 'ME'],
  HU: ['AT', 'SK', 'UA', 'RO', 'RS', 'HR', 'SI'],
  IE: ['GB'],
  IS: [],
  IT: ['FR', 'CH', 'AT', 'SI', 'GR', 'ME', 'MT'],
  LI: ['AT', 'CH'],
  LT: ['LV', 'PL', 'BY', 'RU'],
  LU: ['BE', 'FR', 'DE'],
  LV: ['EE', 'LT', 'RU', 'BY'],
  MC: ['FR'],
  MD: ['RO', 'UA'],
  ME: ['HR', 'BA', 'RS', 'XK', 'AL', 'IT'],
  MK: ['AL', 'GR', 'RS', 'BG', 'XK'],
  MT: ['IT'],
  NL: ['BE', 'DE', 'GB'],
  NO: ['SE', 'FI', 'RU', 'DK', 'GB'],
  PL: ['DE', 'CZ', 'SK', 'UA', 'BY', 'LT', 'SE'],
  PT: ['ES'],
  RO: ['UA', 'MD', 'BG', 'RS', 'HU'],
  RS: ['HU', 'RO', 'BG', 'MK', 'XK', 'BA', 'HR', 'ME'],
  SE: ['NO', 'FI', 'DK', 'PL', 'LT'],
  SI: ['IT', 'AT', 'HU', 'HR'],
  SK: ['CZ', 'PL', 'UA', 'HU', 'AT'],
  TR: ['BG', 'GR', 'GE', 'AM'],
  UA: ['PL', 'SK', 'HU', 'RO', 'MD', 'BY', 'RU'],
  UK: ['IE', 'FR', 'NL', 'BE', 'NO', 'DK'],
  XK: ['AL', 'ME', 'MK', 'RS'],
}

const NAME_BY_ISO = {
  AD: 'Andorra',
  AL: 'Albania',
  AM: 'Armenia',
  AT: 'Austria',
  AZ: 'Azerbaijan',
  BA: 'Bosnia and Herzegovina',
  BE: 'Belgium',
  BG: 'Bulgaria',
  BY: 'Belarus',
  CH: 'Switzerland',
  CY: 'Cyprus',
  CZ: 'Czechia',
  DE: 'Germany',
  DK: 'Denmark',
  EE: 'Estonia',
  ES: 'Spain',
  FI: 'Finland',
  FR: 'France',
  GB: 'Great Britain',
  GE: 'Georgia',
  GR: 'Greece',
  HR: 'Croatia',
  HU: 'Hungary',
  IE: 'Ireland',
  IS: 'Iceland',
  IT: 'Italy',
  LI: 'Liechtenstein',
  LT: 'Lithuania',
  LU: 'Luxembourg',
  LV: 'Latvia',
  MC: 'Monaco',
  MD: 'Moldova',
  ME: 'Montenegro',
  MK: 'North Macedonia',
  MT: 'Malta',
  NL: 'Netherlands',
  NO: 'Norway',
  PL: 'Poland',
  PT: 'Portugal',
  RO: 'Romania',
  RS: 'Serbia',
  SE: 'Sweden',
  SI: 'Slovenia',
  SK: 'Slovakia',
  TR: 'Türkiye',
  UA: 'Ukraine',
  UK: 'United Kingdom',
  XK: 'Kosovo',
}

export default {
  name: 'PowerFlow',
  props: {
    countryIso: { type: String, default: 'BG' },
    apiBaseUrl: { type: String, default: API_ROOT_URL },
    timestamp: { type: Number, default: null },
    latest: { type: Boolean, default: false },
    timeRange: { type: String, default: 'hours' },
    rangeStart: { type: String, default: '' },
    rangeEnd: { type: String, default: '' },
  },

  data() {
    return {
      loading: false,
      error: null,
      items: [],
      latestSnapshotFallback: false,
      requestId: 0,
      // square viewBox -> easier responsive layout
      W: 350,
      H: 350,
      cx: 175,
      cy: 140,
      centerRadius: 20,
      neighbourRadius: 14,
    }
  },

  computed: {
    requestKey() {
      return JSON.stringify([this.countryIso, this.apiBaseUrl, this.rangeStart, this.rangeEnd, this.timeRange, this.latest])
    },
    centerName() {
      return NAME_BY_ISO[this.countryIso] || this.countryIso
    },
    latestTimestamp() {
      let latest = null
      for (const row of this.latestItems) {
        if (!row.datetime_utc) continue
        const ts = new Date(row.datetime_utc).getTime()
        if (Number.isNaN(ts)) continue
        if (latest === null || ts > latest) latest = ts
      }
      return latest
    },
    latestItems() {
      return latestCountryFlowSnapshot(this.items, this.countryIso)
    },
    selectedItems() {
      if (this.latest || this.timestamp == null) return this.latestItems
      const bucket = flowBucket(this.timestamp, this.timeRange, true)
      const groups = new Map()
      for (const row of this.items) {
        if (flowBucket(Date.parse(row.datetime_utc), this.timeRange) !== bucket) continue
        const key = `${row.out_domain_eic}:${row.in_domain_eic}`
        const group = groups.get(key) || { ...row, total: 0, count: 0 }
        group.total += Number(row.quantity_mw) || 0
        group.count++
        groups.set(key, group)
      }
      return [...groups.values()].map(group => ({ ...group, quantity_mw: group.total / group.count }))
    },
    dataTimeLabel() {
      const isLatest = this.latest || this.timestamp == null
      const timestamp = isLatest ? this.latestTimestamp : flowBucket(this.timestamp, this.timeRange, true)
      if (!Number.isFinite(timestamp)) return ''
      const showTime = isLatest || this.timeRange === 'hours'
      const options = { year: 'numeric', month: 'short', timeZone: showTime ? 'Europe/Berlin' : 'UTC' }
      if (showTime || this.timeRange === 'days') options.day = '2-digit'
      if (this.timeRange === 'years' && !isLatest) delete options.month
      if (showTime) {
        options.hour = '2-digit'
        options.minute = '2-digit'
        options.timeZoneName = 'short'
      }
      const label = isLatest ? (this.latestSnapshotFallback ? 'Latest available border snapshot' : 'Latest data') : `${({ hours: 'Hourly', days: 'Daily', months: 'Monthly', years: 'Yearly' })[this.timeRange] || 'Hourly'} average`
      return `${label}: ${new Date(timestamp).toLocaleString('en-GB', options)}`
    },
    aggregated() {
      return aggregateCountryFlows(this.selectedItems, this.countryIso)
    },
    neighbours() {
      const r = 110
      const configured = (COUNTRY_NEIGHBOURS[this.countryIso] || []).filter(iso => !isExcludedFlowCountry(iso))
      const dynamic = Object.keys(this.aggregated).filter(
        (iso) => iso !== this.countryIso && !configured.includes(iso),
      )
      const isos = [...configured, ...dynamic]
      if (isos.length === 0) return []
      const step = (2 * Math.PI) / isos.length
      return isos.map((iso, i) => {
        const angle = i * step - Math.PI / 2
        const x = this.cx + Math.cos(angle) * r
        const y = this.cy + Math.sin(angle) * r
        const f = this.aggregated[iso] || { import: 0, export: 0 }
        return { iso, x, y, import: f.import, export: f.export }
      })
    },
    neighboursWithFlow() {
      return this.neighbours.filter((n) => n.import > 0 || n.export > 0)
    },
  },

  watch: {
    requestKey: {
      immediate: true,
      handler() {
        this.fetchFlows()
      },
    },
  },

  methods: {
    async fetchRangeFlows(start, end, resolution) {
      const neighbours = (COUNTRY_NEIGHBOURS[this.countryIso] || []).filter(iso => FLOW_EIC_BY_ISO[iso === 'UK' ? 'GB' : iso])
      const directions = neighbours.flatMap(iso => [[this.countryIso, iso], [iso, this.countryIso]])
      const responses = await Promise.all(directions.map(async ([from, to]) => {
        const params = new URLSearchParams({
          from: from === 'UK' ? 'GB' : from,
          to: to === 'UK' ? 'GB' : to,
          start,
          end,
          resolution,
        })
        const response = await fetch(`${this.apiBaseUrl}/api/flows/range/?${params}`)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const json = await response.json()
        return Array.isArray(json) ? json : (json.items || json.data || [])
      }))
      return responses.flat()
    },
    async fetchFlows() {
      const requestId = ++this.requestId
      this.loading = true
      this.error = null
      this.items = []
      this.latestSnapshotFallback = false
      try {
        if (!this.latest && this.rangeStart && this.rangeEnd) {
          const items = await this.fetchRangeFlows(this.rangeStart, this.rangeEnd, this.timeRange === 'hours' ? 'h' : 'd')
          if (requestId === this.requestId) this.items = items
          return
        }
        const params = new URLSearchParams({ country: this.countryIso === 'UK' ? 'GB' : this.countryIso, neighbors: '1' })
        const url = `${this.apiBaseUrl}/api/flows/latest/?${params.toString()}`
        const res = await fetch(url)
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = await res.json()
        const rawItems = Array.isArray(json.items)
          ? json.items
          : Array.isArray(json.data)
            ? json.data
            : []
        if (requestId !== this.requestId) return
        this.items = rawItems
        const center = this.countryIso === 'UK' ? 'GB' : this.countryIso
        const directions = new Set(rawItems.map(row => `${row.country_from || FLOW_ISO_BY_EIC[row.out_domain_eic]}:${row.country_to || FLOW_ISO_BY_EIC[row.in_domain_eic]}`))
        const neighbours = (COUNTRY_NEIGHBOURS[this.countryIso] || []).filter(iso => FLOW_EIC_BY_ISO[iso])
        const incomplete = neighbours.some(iso => !directions.has(`${center}:${iso}`) || !directions.has(`${iso}:${center}`))
        if (incomplete) {
          const end = new Date()
          const start = new Date(end.getTime() - 24 * 3600000)
          try {
            const history = await this.fetchRangeFlows(start.toISOString(), end.toISOString(), 'h')
            if (requestId === this.requestId && history.length) {
              // History includes the latest rows; prefer it to avoid counting duplicates.
              this.items = history
              this.latestSnapshotFallback = true
            }
          } catch {
            // Keep the latest endpoint's data available if history cannot be loaded.
          }
        }
      } catch (e) {
        if (requestId === this.requestId) this.error = e.message || 'Failed to load flows'
      } finally {
        if (requestId === this.requestId) this.loading = false
      }
    },

    fmt(v) {
      return v.toFixed(1)
    },

    // arrow from edge of circle A to edge of circle B, with small offset
    linkPath(x1, y1, r1, x2, y2, r2, offset = 0) {
      const dx = x2 - x1
      const dy = y2 - y1
      const len = Math.sqrt(dx * dx + dy * dy) || 1
      const ux = dx / len
      const uy = dy / len
      const offX = -uy * offset
      const offY = ux * offset
      const sx = x1 + ux * r1 + offX
      const sy = y1 + uy * r1 + offY
      const ex = x2 - ux * r2 + offX
      const ey = y2 - uy * r2 + offY
      return `M ${sx} ${sy} L ${ex} ${ey}`
    },

    /**
     * Label to the side of the arrow.
     * kind = 'export' | 'import'
     */
    labelTransform(nb, kind) {
      const dx = nb.x - this.cx
      const dy = nb.y - this.cy
      const len = Math.sqrt(dx * dx + dy * dy) || 1
      const ux = dx / len
      const uy = dy / len

      // keep labels hugging the neighbour nodes: export labels sit just
      // outside the circle, import labels tuck just inside
      const radialDir = kind === 'export' ? 1 : -1
      const radialOffset = this.neighbourRadius + 5
      let mx = nb.x + ux * radialOffset * radialDir
      let my = nb.y + uy * radialOffset * radialDir

      // perpendicular offset keeps import/export labels separated
      const nx = -uy
      const ny = ux
      const side = kind === 'export' ? 1 : -1
      const offsetSide = 26
      mx += nx * offsetSide * side
      my += ny * offsetSide * side

      return `translate(${mx},${my})`
    },

  },
}
</script>

<style scoped>
.pf-card {
  position: relative;
  border-radius: 16px;
  padding: 10px 12px 8px;
  background: linear-gradient(150deg, #0f172a, #0b1223);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.06),
    inset 0 -1px 0 rgba(15, 23, 42, 0.6),
    0 18px 40px rgba(8, 15, 32, 0.48);
  border: 1px solid rgba(148, 163, 184, 0.22);
  overflow: hidden;
  color: #e5e7eb;
}

.pf-card::before {
  content: "";
  position: absolute;
  /* inset: -40% -55% 45% -55%; */
  background: radial-gradient(circle at 30% 28%, rgba(148, 163, 184, 0.18), transparent 60%),
    radial-gradient(circle at 80% 65%, rgba(59, 130, 246, 0.18), transparent 62%),
    conic-gradient(from 220deg, rgba(148, 163, 184, 0.12), rgba(15, 23, 42, 0));
  opacity: 0.5;
  pointer-events: none;
}

/* header */
.pf-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: 13px;
  font-weight: 500;
  color: #cbd5f5;
  margin-bottom: 4px;
}

.pf-title {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pf-unit {
  font-size: 11px;
  color: #9ca3af;
}

.pf-data-time {
  margin-bottom: 6px;
  font-size: 11px;
  color: #fff;
}

.pf-status {
  font-size: 13px;
  padding: 4px 0 2px;
}

.pf-error {
  color: #fecaca;
}

.pf-loading {
  color: #a5b4fc;
}

/* responsive square area for the diagram */
.pf-svg-wrapper {
  width: 100%;
  aspect-ratio: 1 / 1; /* square → less vertical height, no scroll */
}

.pf-svg {
  width: 100%;
  height: 100%;
}

/* center node */
.pf-node-center-bg {
  fill: #020617;
  stroke: #6b7280;
  stroke-width: 1.4;
}

.pf-node-center-iso {
  font-size: 16px;
  font-weight: 600;
  text-anchor: middle;
  dominant-baseline: central;
  fill: #f9fafb;
}

.pf-node-center-label {
  font-size: 10px;
  text-anchor: middle;
  dominant-baseline: hanging;
  fill: #9ca3af;
  transform: translateY(9px);
}

/* neighbour node */
.pf-node-neighbour-bg {
  fill: #020617;
  stroke: #6b7280;
  stroke-width: 1.2;
}

.pf-node-neighbour-iso {
  font-size: 10px;
  text-anchor: middle;
  dominant-baseline: central;
  fill: #e5e7eb;
}

.pf-label-text {
  font-size: 11px;
  font-weight: 500;
  text-anchor: middle;
  dominant-baseline: middle;
  fill: #f1f5f9;
}

/* arrows */
.pf-link {
  fill: none;
  stroke-linecap: round;
  stroke-width: 1.6;
  opacity: 0.85;
}

.pf-link-export {
  stroke: #22c55e;
  stroke-dasharray: 6 6;
  animation: pf-flow-export 2.2s linear infinite;
}

.pf-link-import {
  stroke: #3b82f6;
  stroke-dasharray: 4 6;
  animation: pf-flow-import 2.2s linear infinite;
}

@keyframes pf-flow-export {
  from {
    stroke-dashoffset: 0;
  }
  to {
    stroke-dashoffset: -40;
  }
}

@keyframes pf-flow-import {
  from {
    stroke-dashoffset: 0;
  }
  to {
    stroke-dashoffset: -40;
  }
}

.pf-arrow-export {
  fill: #22c55e;
}

.pf-arrow-import {
  fill: #3b82f6;
}

/* labels */
.pf-label-text {
  font-size: 10.5px;
  text-anchor: middle;
  fill: #f9fafb;
}
</style>
