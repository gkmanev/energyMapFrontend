import L from 'leaflet'

// Short two-headed arrows on country borders, one per interconnector. Each half points
// into one country and its thickness shows the capacity (NTC) in that direction, so an
// asymmetric border has one thick and one thin head. Values are shown as small tags by
// the heads once the map is zoomed in, and always in the tooltip.
//
// Look: a dark hub on the border, two tapered halves with swept-back heads, a gradient
// from the hub out to each tip, and light dashes running outward along each half
// (styled and animated in EnergyMap.vue; the animation stops for reduced motion).

const LABEL_MIN_ZOOM = 5
const HUB_COLOR = '#e0f2fe' // gradient start, at the hub
const TIP_COLOR = '#22d3ee' // gradient end, at each tip
const EDGE = 'rgba(8, 15, 35, 0.85)'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
export const zoomScale = zoom => clamp(0.7 + (zoom - 4) * 0.25, 0.55, 1.6)
const round1 = value => Math.round(value * 10) / 10

// Gradient ids must be unique on the page
let nextId = 0

export const formatGw = mw => {
  const gw = mw / 1000
  return gw >= 10 ? gw.toFixed(0) : gw >= 1 ? gw.toFixed(1) : gw.toFixed(2).replace(/0$/, '')
}

const formatMw = mw => `${Math.round(mw).toLocaleString('en-US')} MW`

const escapeHtml = value => String(value).replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]))

// Shaft width is proportional to the capacity in that direction: the largest capacity
// in the file gets MAX_SHAFT_PX. Very small links keep a hairline so they stay visible.
export const MAX_SHAFT_PX = 11
const MIN_SHAFT_PX = 1.2
export const shaftWidth = (mw, maxMw, scale = 1) =>
  mw > 0 ? Math.max(MIN_SHAFT_PX, (MAX_SHAFT_PX * Math.min(mw, maxMw)) / maxMw) * scale : 0

const headLengthFor = (length, width, scale) => Math.min(length * 0.42, width * 0.6 + 4.5 * scale)
// The head flares a fixed amount past the shaft, so the shaft width carries the capacity
const headHalfFor = (width, scale) => width / 2 + 3.2 * scale

// One half of the arrow, from the hub to the tip in direction (ux, uy): a shaft of the
// given width and a head whose barbs sweep back, joined to the tip by curves.
function halfArrow(c, ux, uy, length, width, scale) {
  const px = -uy
  const py = ux
  const headLength = headLengthFor(length, width, scale)
  const headHalf = headHalfFor(width, scale)
  const neck = length - headLength
  const sweep = headLength * 0.28
  const at = (along, side) => `${round1(c + ux * along + px * side)} ${round1(c + uy * along + py * side)}`
  return [
    `M ${at(0, width / 2)}`,
    `L ${at(neck, width / 2)}`,
    `L ${at(neck - sweep, headHalf)}`,
    `Q ${at(neck + headLength * 0.5, headHalf * 0.42)} ${at(length, 0)}`,
    `Q ${at(neck + headLength * 0.5, -headHalf * 0.42)} ${at(neck - sweep, -headHalf)}`,
    `L ${at(neck, -width / 2)}`,
    `L ${at(0, -width / 2)}`,
    'Z',
  ].join(' ')
}

const tagSize = (value, fontSize) => ({
  width: round1(formatGw(value).length * fontSize * 0.62 + fontSize * 0.9),
  height: round1(fontSize * 1.5),
})

function labelTag(x, y, value, fontSize) {
  const text = formatGw(value)
  const { width, height } = tagSize(value, fontSize)
  return `<g class="ntc-arrow__tag">`
    + `<rect x="${round1(x - width / 2)}" y="${round1(y - height / 2)}" width="${width}" height="${height}" rx="${round1(height / 2)}"/>`
    + `<text x="${round1(x)}" y="${round1(y)}" font-size="${fontSize}">${text}</text>`
    + '</g>'
}

function arrowSvg(border, { maxMw, scale, labels }) {
  const [ux, uy] = border.dir
  const length = 22 * scale
  const width = mw => shaftWidth(mw, maxMw, scale)
  const widthForward = width(border.forward)
  const widthBackward = width(border.backward)
  const widest = Math.max(widthForward, widthBackward)
  const fontSize = round1(clamp(9.5 * scale, 9, 12))
  const labelGap = 8 * scale + fontSize
  const size = Math.ceil(2 * (length + (labels ? labelGap + fontSize * 1.6 : 6)))
  const c = size / 2
  // Small hub: it must not hide the width step between two unequal halves
  const hubRadius = round1(Math.max(Math.min(widthForward || widest, widthBackward || widest) / 2 + 0.6 * scale, 2 * scale))

  const id = `ntc${nextId++}`
  const defs = []
  const shapes = []
  const flows = []
  const halves = [
    { mw: border.forward, w: widthForward, sx: ux, sy: uy },
    { mw: border.backward, w: widthBackward, sx: -ux, sy: -uy },
  ]
  halves.forEach(({ w, sx, sy }, index) => {
    if (!w) return
    const gradient = `${id}-${index}`
    defs.push(
      `<linearGradient id="${gradient}" gradientUnits="userSpaceOnUse" `
      + `x1="${round1(c)}" y1="${round1(c)}" x2="${round1(c + sx * length)}" y2="${round1(c + sy * length)}">`
      + `<stop offset="0" stop-color="${HUB_COLOR}"/><stop offset="1" stop-color="${TIP_COLOR}"/>`
      + '</linearGradient>',
    )
    shapes.push({ d: halfArrow(c, sx, sy, length, w, scale), gradient })
    // Dashes run from the hub to just short of the head
    const start = hubRadius + 0.5 * scale
    const end = length - headLengthFor(length, w, scale) * 0.6
    if (end - start > 3 * scale) {
      flows.push(
        `<line class="ntc-arrow__flow" x1="${round1(c + sx * start)}" y1="${round1(c + sy * start)}" `
        + `x2="${round1(c + sx * end)}" y2="${round1(c + sy * end)}" stroke-width="${round1(clamp(w * 0.38, 0.9, 2.2))}"/>`,
      )
    }
  })

  let tags = ''
  if (labels) {
    if (border.forward === border.backward) {
      // Same both ways: one tag beside the hub, clear of the heads whichever way the arrow points
      const { width: tagWidth, height: tagHeight } = tagSize(border.forward, fontSize)
      const headHalf = headHalfFor(widest, scale)
      const side = headHalf + 3 * scale + Math.abs(uy) * tagWidth / 2 + Math.abs(ux) * tagHeight / 2
      tags = labelTag(c - uy * side, c + ux * side, border.forward, fontSize)
    } else {
      const reach = length + labelGap * 0.75
      if (border.forward > 0) tags += labelTag(c + ux * reach, c + uy * reach, border.forward, fontSize)
      if (border.backward > 0) tags += labelTag(c - ux * reach, c - uy * reach, border.backward, fontSize)
    }
  }

  const hitHalf = Math.max(widest, 10) / 2 + 2
  const hit = `<polygon class="ntc-arrow__hit" points="${[
    [length, hitHalf], [length, -hitHalf], [-length, -hitHalf], [-length, hitHalf],
  ].map(([along, side]) => `${round1(c + ux * along - uy * side)},${round1(c + uy * along + ux * side)}`).join(' ')}"/>`

  const svg = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">`
    + `<defs>${defs.join('')}</defs>`
    + '<g class="ntc-arrow__body">'
    // Dark edge underneath, then the gradient fill, then the flowing dashes and the hub
    + shapes.map(({ d }) => `<path d="${d}" fill="${EDGE}" stroke="${EDGE}" stroke-width="${round1(2.2 * scale)}" stroke-linejoin="round"/>`).join('')
    + shapes.map(({ d, gradient }) => `<path d="${d}" fill="url(#${gradient})"/>`).join('')
    + flows.join('')
    + `<circle class="ntc-arrow__hub" cx="${round1(c)}" cy="${round1(c)}" r="${hubRadius}" stroke-width="${round1(clamp(1.3 * scale, 1, 2))}"/>`
    + '</g>'
    + tags
    + hit
    + '</svg>'
  return { svg, size }
}

function tooltipHtml(border, nameOf, year) {
  const from = nameOf(border.from)
  const to = nameOf(border.to)
  return `<div class="ntc-tooltip__title">${escapeHtml(from)} ⇄ ${escapeHtml(to)}</div>`
    + `<div>${escapeHtml(border.from)} → ${escapeHtml(border.to)}: <strong>${formatMw(border.forward)}</strong></div>`
    + `<div>${escapeHtml(border.to)} → ${escapeHtml(border.from)}: <strong>${formatMw(border.backward)}</strong></div>`
    + `<div class="ntc-tooltip__note">Interconnection capacity (NTC), ${escapeHtml(year)}</div>`
}

export const InterconnectorLayer = L.LayerGroup.extend({
  options: {
    pane: 'interconnectorPane',
    nameOf: iso => iso,
  },

  initialize(options) {
    L.LayerGroup.prototype.initialize.call(this, [], options)
    L.setOptions(this, options)
    this._borders = []
    this._maxMw = 1
    this._year = ''
  },

  onAdd(map) {
    L.LayerGroup.prototype.onAdd.call(this, map)
    map.on('zoomend', this._onZoom, this)
    this._redraw(true)
  },

  onRemove(map) {
    map.off('zoomend', this._onZoom, this)
    L.LayerGroup.prototype.onRemove.call(this, map)
  },

  // borders: [{ from, to, forward, backward, lat, lng, dir }]; maxMw sets the thickest arrow
  setData({ borders, maxMw, year }) {
    const changed = String(year ?? '') !== String(this._year)
    this._borders = borders || []
    this._maxMw = Math.max(1, Number(maxMw) || Math.max(1, ...this._borders.flatMap(b => [b.forward, b.backward])))
    this._year = year ?? ''
    this._redraw(changed)
    return this
  },

  _onZoom() {
    this._redraw(false)
  },

  // `enter`: arrows pop in (new year or first show); zoom redraws are instant
  _redraw(enter) {
    const map = this._map
    if (!map) return
    this.clearLayers()
    const zoom = map.getZoom()
    const scale = zoomScale(zoom)
    const labels = zoom >= LABEL_MIN_ZOOM
    // Biggest last, so it is drawn on top where arrows touch
    const borders = [...this._borders].sort((a, b) =>
      Math.max(a.forward, a.backward) - Math.max(b.forward, b.backward))
    borders.forEach((border, index) => {
      const { svg, size } = arrowSvg(border, { maxMw: this._maxMw, scale, labels })
      const marker = L.marker([border.lat, border.lng], {
        pane: this.options.pane,
        keyboard: false,
        icon: L.divIcon({
          // Smallest first, so the biggest arrows land last
          html: enter ? svg.replace('<svg ', `<svg style="animation-delay:${Math.min(index * 6, 450)}ms" `) : svg,
          className: enter ? 'ntc-arrow ntc-arrow--enter' : 'ntc-arrow',
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
      })
      marker.bindTooltip(tooltipHtml(border, this.options.nameOf, this._year), {
        direction: 'top',
        offset: [0, -10 * scale],
        className: 'ntc-tooltip',
      })
      this.addLayer(marker)
    })
  },
})
