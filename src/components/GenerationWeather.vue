<template>
  <div v-if="readings.length" class="generation-weather">
    <div class="weather-time">Weather forecast · {{ timeLabel }}</div>
    <div v-for="reading in readings" :key="reading.label" class="weather-reading">
      <span>{{ reading.label }}</span>
      <strong>{{ reading.value.toFixed(1) }} {{ reading.unit }}</strong>
    </div>
  </div>
</template>

<script>
import { buildApiUrl } from '@/config/api'
import axios from 'axios'

const HOUR_MS = 3600000
const SOURCES = [
  { endpoint: 'generation-irradiance', field: 'irradiance_wm2', label: 'Solar irradiance (30° tilt)', unit: 'W/m²' },
  { endpoint: 'generation-wind-speed', field: 'wind_speed_120m', label: 'Wind at 120 m', unit: 'm/s' }
]

export default {
  name: 'GenerationWeather',
  props: {
    country: { type: String, required: true },
    timestamp: { type: Number, required: true },
    rangeStart: { type: String, required: true },
    rangeEnd: { type: String, required: true }
  },
  data: () => ({ series: [], requestId: 0 }),
  computed: {
    requestKey() {
      return JSON.stringify([this.country, this.rangeStart, this.rangeEnd])
    },
    readings() {
      const bucket = Math.floor(this.timestamp / HOUR_MS)
      return this.series.flatMap(({ source, items }) => {
        const item = items.find(row => Math.floor(Date.parse(row.datetime_utc) / HOUR_MS) === bucket)
        const value = item?.[source.field]
        return value != null && Number.isFinite(Number(value)) ? [{ ...source, value: Number(value) }] : []
      })
    },
    timeLabel() {
      return new Date(Math.floor(this.timestamp / HOUR_MS) * HOUR_MS).toLocaleString('en-GB', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
        timeZone: 'Europe/Berlin', timeZoneName: 'short'
      })
    }
  },
  watch: {
    requestKey: { immediate: true, handler() { void this.fetchWeather() } }
  },
  beforeUnmount() { this.requestId++ },
  methods: {
    async fetchWeather() {
      const requestId = ++this.requestId
      this.series = []
      const results = await Promise.allSettled(SOURCES.map(async source => {
        const params = new URLSearchParams({ country: this.country, start: this.rangeStart, end: this.rangeEnd })
        if (source.endpoint === 'generation-irradiance') {
          params.set('tilt', '30')
          params.set('azimuth', '0')
        }
        const { data } = await axios.get(buildApiUrl(`${source.endpoint}/range/?${params}`), { timeout: 20000 })
        return { source, items: Array.isArray(data?.items) ? data.items : [] }
      }))
      if (requestId !== this.requestId) return
      this.series = results.filter(result => result.status === 'fulfilled').map(result => result.value)
    }
  }
}
</script>

<style scoped>
.generation-weather {
  padding: 8px 12px;
  color: #fff;
  font-size: 11px;
}
.weather-time { margin-bottom: 6px; color: #cbd5e1; }
.weather-reading { display: flex; justify-content: space-between; gap: 8px; margin-top: 4px; }
</style>
