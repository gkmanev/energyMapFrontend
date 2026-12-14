import L from 'leaflet'
import * as echarts from 'echarts/core'
import { GraphChart, LinesChart } from 'echarts/charts'
import { GridComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { flowStrokeWidth } from './crossBorderFlows.js'

echarts.use([GraphChart, LinesChart, GridComponent, CanvasRenderer])

// Leaflet layer that draws cross-border flows with an ECharts graph series (as in the
// ECharts "geo-graph" example): one node per country at its centre and one arrow per
// border from the exporting to the importing country, thicker for bigger flows. A
// lines series runs particles along each arrow.
//
// Animation, as in the example: on first appearance each arrow draws itself from the
// exporter to the importer (biggest flows first, in a quick wave) and the particles
// start once the arrows are in. New time steps morph widths smoothly; pans and zooms
// redraw instantly.
//
// The chart lives in a Leaflet pane, so it pans with the map for free. It covers the
// viewport plus padding and is redrawn from layer points after every pan or zoom,
// using a pixel-for-pixel cartesian grid. While a zoom animates or a pinch/two-finger
// pan is in progress (touch moves the map that way, not by moving the pane), the
// canvas is moved and scaled with a CSS transform the same way Leaflet's own vector
// renderer does, then redrawn once the gesture ends.

const ARROW_COLOR = '#718adb'
const NODE_SIZE = 26 // invisible node circle: arrows stop at its edge, clear of the badge
const ENTER_MS = 900 // how long one arrow takes to draw in
const ENTER_STAGGER_MS = 12 // delay between consecutive arrows
const UPDATE_MS = 450 // width morph between time steps
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export const CrossBorderFlowLayer = L.Layer.extend({
  options: {
    pane: 'crossBorderFlowsPane',
    padding: 0.35,
  },

  initialize(options) {
    L.setOptions(this, options)
    this._flows = []
    this._stale = false
    this._reducedMotion = typeof window !== 'undefined'
      && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  },

  onAdd(map) {
    // leaflet-zoom-animated: Leaflet's CSS transitions the transform during zoom animations
    this._root = L.DomUtil.create('div', 'xb-flows leaflet-zoom-animated', this.getPane())
    // The canvas is 1.7x the viewport and the trail layer adds two more of that size;
    // at iPhone's 3x pixel ratio that can exceed Safari's canvas memory budget
    this._chart = echarts.init(this._root, null, {
      renderer: 'canvas',
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    })
    this._entered = false
    this._particlesHidden = false
    map.on('zoom', this._onZoom, this)
    map.on('zoomanim', this._onAnimZoom, this)
    map.on('zoomend moveend viewreset resize', this._onViewChange, this)
    this._render('static')
  },

  onRemove(map) {
    map.off('zoom', this._onZoom, this)
    map.off('zoomanim', this._onAnimZoom, this)
    map.off('zoomend moveend viewreset resize', this._onViewChange, this)
    clearTimeout(this._particleTimer)
    this._chart?.dispose()
    this._chart = null
    L.DomUtil.remove(this._root)
    this._root = null
  },

  // flows: [{ from, to, mw, fromLatLng, toLatLng }] with `from` the net exporter
  setData({ flows } = {}) {
    if (flows) this._flows = flows
    this._stale = false
    // The first arrows this layer shows draw in; later time steps morph
    const mode = this._entered || !this._flows.length ? 'update' : 'enter'
    if (this._flows.length) this._entered = true
    this._render(mode)
    return this
  },

  // Keeps the previous arrows on screen, dimmed, while the next time step loads
  setStale(stale) {
    this._stale = Boolean(stale)
    this._root?.classList.toggle('xb-flows--stale', this._stale)
    return this
  },

  // Pinch and two-finger pan fire `zoom` on every frame without moving the map pane
  _onZoom() {
    this._updateTransform(this._map.getCenter(), this._map.getZoom())
  },

  // Animated zooms (buttons, wheel, end of a pinch) announce their target up front
  _onAnimZoom(event) {
    this._updateTransform(event.center, event.zoom)
  },

  // Moves and scales the last drawing to where the map now shows it (as L.Renderer does)
  _updateTransform(center, zoom) {
    const map = this._map
    if (!map || !this._root || !this._renderedCenter) return
    const scale = map.getZoomScale(zoom, this._renderedZoom)
    const viewHalf = map.getSize().multiplyBy(0.5 + this.options.padding)
    const currentCenterPoint = map.project(this._renderedCenter, zoom)
    const topLeftOffset = viewHalf.multiplyBy(-scale)
      .add(currentCenterPoint)
      .subtract(map._getNewPixelOrigin(center, zoom))
    L.DomUtil.setTransform(this._root, topLeftOffset, scale)
  },

  _onViewChange() {
    // Layout refreshes fire moveend/resize without moving anything; redrawing then
    // would cut the draw-in animation short
    if (this._viewKey() === this._renderedViewKey) return
    this._render('static')
  },

  // Everything that decides where things land on screen. The pixel origin matters:
  // a two-finger pan changes it while the pane offset stays the same.
  _viewKey() {
    const map = this._map
    if (!map) return null
    const origin = map.containerPointToLayerPoint([0, 0]).round()
    const pixelOrigin = map.getPixelOrigin()
    const size = map.getSize()
    return `${map.getZoom()}|${origin.x},${origin.y}|${pixelOrigin.x},${pixelOrigin.y}|${size.x}x${size.y}`
  },

  // mode: 'enter' (draw-in animation), 'update' (morph to new data) or 'static' (instant)
  _render(mode = 'static') {
    const map = this._map
    const root = this._root
    const chart = this._chart
    if (!map || !root || !chart) return

    const size = map.getSize()
    const pad = size.multiplyBy(this.options.padding)
    const min = map.containerPointToLayerPoint(pad.multiplyBy(-1)).round()
    const dims = size.add(pad.multiplyBy(2)).round()
    L.DomUtil.setPosition(root, min) // also clears any gesture transform
    root.style.width = `${dims.x}px`
    root.style.height = `${dims.y}px`
    root.classList.toggle('xb-flows--stale', this._stale)
    chart.resize({ width: dims.x, height: dims.y })
    this._renderedViewKey = this._viewKey()
    this._renderedCenter = map.getCenter()
    this._renderedZoom = map.getZoom()

    const scale = clamp(0.6 + (map.getZoom() - 3.5) * 0.22, 0.55, 1.45)
    const toPixel = latlng => {
      const p = map.latLngToLayerPoint(latlng)
      return [p.x - min.x, p.y - min.y]
    }

    // One node per country with a flow; arrows end at the edge of its invisible circle
    const nodes = new Map()
    const addNode = (iso, latlng) => {
      if (!nodes.has(iso)) {
        nodes.set(iso, {
          name: iso,
          value: toPixel(latlng),
          symbolSize: NODE_SIZE,
          itemStyle: { color: 'rgba(0, 0, 0, 0)' },
        })
      }
      return nodes.get(iso)
    }

    const edges = []
    const particles = []
    for (const flow of this._flows) {
      const source = addNode(flow.from, flow.fromLatLng)
      const target = addNode(flow.to, flow.toLatLng)
      const [x1, y1] = source.value
      const [x2, y2] = target.value
      const dist = Math.hypot(x2 - x1, y2 - y1)
      if (dist < NODE_SIZE + 8) continue

      const width = flowStrokeWidth(flow.mw, scale)
      edges.push({
        source: flow.from,
        target: flow.to,
        value: flow.mw,
        symbolSize: [0, clamp(width * 2.2 + 6, 7, 22)],
        lineStyle: { width },
      })

      // Particles run between the node edges, the same span as the arrow
      const ux = (x2 - x1) / dist
      const uy = (y2 - y1) / dist
      const inset = NODE_SIZE / 2 + 4
      particles.push({
        coords: [[x1 + ux * inset, y1 + uy * inset], [x2 - ux * inset, y2 - uy * inset]],
        effect: { symbolSize: Math.max(2.5, width * 0.6) },
      })
    }

    const enter = mode === 'enter' && !this._reducedMotion
    if (enter) {
      // Hold the particles back until the arrows have finished drawing in
      clearTimeout(this._particleTimer)
      this._particlesHidden = true
      this._particleTimer = setTimeout(() => {
        this._particlesHidden = false
        this._render('static')
      }, ENTER_MS + edges.length * ENTER_STAGGER_MS)
    }

    chart.setOption({
      animation: mode !== 'static' && !this._reducedMotion,
      animationDuration: ENTER_MS,
      animationEasing: 'cubicOut',
      // Edges are sorted biggest flow first, so the largest arrows lead the wave
      animationDelay: index => index * ENTER_STAGGER_MS,
      animationDurationUpdate: UPDATE_MS,
      animationEasingUpdate: 'cubicInOut',
      grid: { left: 0, top: 0, right: 0, bottom: 0 },
      xAxis: { type: 'value', min: 0, max: dims.x, show: false },
      yAxis: { type: 'value', min: 0, max: dims.y, inverse: true, show: false },
      series: [
        {
          type: 'graph',
          coordinateSystem: 'cartesian2d',
          silent: true,
          z: 2,
          data: [...nodes.values()],
          edges,
          edgeSymbol: ['none', 'arrow'],
          lineStyle: {
            color: ARROW_COLOR,
            opacity: 0.95,
            curveness: 0,
            shadowColor: 'rgba(2, 6, 23, 0.65)',
            shadowBlur: 4,
          },
        },
        {
          type: 'lines',
          coordinateSystem: 'cartesian2d',
          silent: true,
          // Own canvas layer: the particle trails switch on motion blur for their whole
          // zlevel, which would otherwise smear the arrows too (iOS Safari never fades
          // the leftover alpha, so arrows and their shadows end up thick and blotchy)
          zlevel: 1,
          z: 3,
          data: this._particlesHidden ? [] : particles,
          lineStyle: { width: 0, opacity: 0 },
          effect: {
            show: !this._reducedMotion,
            symbol: 'circle',
            color: '#eef2ff',
            constantSpeed: 55 * scale,
            trailLength: 0.25,
            loop: true,
          },
        },
      ],
    }, { notMerge: enter })
  },
})
