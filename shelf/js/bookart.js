// Book artwork: sizes, bindings, and the painters that draw each spine and cover
// onto a canvas. Nothing here is a photograph or a scan: every binding is drawn
// from the catalog record (title, author, place and year of first printing).
//
// Each painter returns two canvases:
//   color: what the surface looks like
//   data:  red = height (stamping pressed in, bands raised), green = roughness,
//          blue = metalness (foil). The 3D scene reads it as bump, roughness and
//          metalness maps in one texture.

import {
  authorOf,
  clamp,
  hashString,
  hslToRgb,
  lerp,
  mixRgb,
  rgbCss,
  seededRandom,
} from "./util.js"

export const FONT_HEBREW = '"Frank Ruhl Libre", "David Libre", "Times New Roman", serif'
export const FONT_LATIN = '"Cormorant", "Cormorant Garamond", Georgia, serif'

// The labels of a set carry numbers, and need figures as tall as capitals.
const FONT_LABEL = '"EB Garamond", Georgia, serif'
const labelFont = (size) => `600 ${size}px ${FONT_LABEL}`

/** The font faces the painters need, for document.fonts.load(). */
export const ART_FONTS = [
  [`500 40px ${FONT_HEBREW}`, "אבגדהוזחטי"],
  [`700 40px ${FONT_HEBREW}`, "אבגדהוזחטי"],
  [`900 40px ${FONT_HEBREW}`, "אבגדהוזחטי"],
  [`500 40px ${FONT_LATIN}`, "Tanya"],
  [`600 40px ${FONT_LATIN}`, "Tanya"],
  [`italic 500 40px ${FONT_LATIN}`, "Tanya"],
  [labelFont(40), "VOL. 1"],
]

/* ------------------------------------------------------------------ sizes */

// Centimetres. h = height, w = cover width (spine to fore-edge), base = thickness
// of a single volume. A multi-volume work stands on the shelf as one thick book.
const FORMATS = {
  standard: { h: 24.0, w: 16.4, base: 3.0, grow: 0.58, cap: 6.2 },
  folio: { h: 28.4, w: 20.2, base: 4.1, grow: 0.5, cap: 6.6 },
  pocket: { h: 17.6, w: 11.8, base: 2.5, grow: 0.5, cap: 4.4 },
  kuntres: { h: 21.4, w: 14.4, base: 0.95, grow: 0.3, cap: 1.7 },
}

/**
 * The record of one volume of a translation: the work it belongs to, bound in the work's
 * own cloth, but opening from the left as an English book does. The volumes of a set are
 * all of one height, and each as thick as its text is long.
 * @param volume  { name, words, explained }, `name` empty when the set is a single book
 */
export const volumeRecord = (book, volume) => ({
  ...book,
  binding: "ltr",
  format: "standard",
  volume,
})

export function bookDimensions(book) {
  const format = FORMATS[book.format] ?? FORMATS.standard
  const rand = seededRandom(hashString(book.slug))
  const volumes = Math.max(1, book.volumes || 1)
  let thickness = format.base + format.grow * Math.log2(volumes)
  thickness = Math.min(thickness, format.cap) * (0.93 + rand() * 0.14)
  if (book.volume) thickness = clamp(1.3 + book.volume.words / 52000, 1.95, 5.6)
  const height = format.h * (0.975 + rand() * 0.05)
  const width = format.w * (0.98 + rand() * 0.04)
  return { t: thickness, h: height, w: width }
}

/* --------------------------------------------------------------- bindings */

const FOILS = {
  gold: { rgb: [224, 184, 104], text: [236, 211, 158], metal: true },
  palegold: { rgb: [230, 208, 150], text: [238, 226, 188], metal: true },
  rosegold: { rgb: [226, 166, 134], text: [240, 204, 184], metal: true },
  copper: { rgb: [206, 136, 88], text: [234, 186, 150], metal: true },
  silver: { rgb: [208, 212, 218], text: [226, 230, 236], metal: true },
}

// One family of bindings per Rebbe. Within a family the cloth changes with the
// genre, so a Rebbe's letters or discourses read as a matching set.
// Cloth colours are [hue, saturation, lightness]. `second` is the leather of the label on
// volumes that explain the text as well as translate it.
const FAMILIES = {
  1: {
    hue: 354,
    foil: "gold",
    cover: "shaar",
    spine: "banded",
    label: [24, 30, 9],
    second: [152, 36, 13],
    cloth: {
      chassidus: [354, 54, 24],
      maamarim: [8, 52, 22],
      halacha: [22, 38, 15],
      letters: [340, 40, 20],
      liturgy: [30, 48, 23],
      other: [0, 34, 18],
    },
  },
  2: {
    hue: 152,
    foil: "gold",
    cover: "shaar",
    spine: "ruled",
    label: [8, 58, 24],
    second: [40, 42, 14],
    cloth: {
      chassidus: [152, 40, 18],
      maamarim: [166, 38, 20],
      halacha: [96, 22, 17],
      letters: [138, 24, 23],
      liturgy: [176, 38, 17],
      other: [150, 22, 16],
    },
  },
  3: {
    hue: 32,
    foil: "palegold",
    cover: "shaar",
    spine: "label",
    label: [356, 56, 27],
    cloth: {
      halacha: [30, 14, 12],
      chassidus: [26, 18, 16],
      maamarim: [36, 12, 14],
      letters: [20, 20, 18],
      reference: [40, 10, 20],
      other: [30, 14, 13],
    },
  },
  4: {
    hue: 292,
    foil: "rosegold",
    cover: "panel",
    spine: "ruled",
    label: [40, 30, 12],
    cloth: {
      maamarim: [292, 32, 22],
      chassidus: [304, 30, 19],
      sichos: [322, 32, 23],
      letters: [272, 26, 25],
      history: [336, 30, 24],
      other: [290, 24, 18],
    },
  },
  5: {
    hue: 190,
    foil: "copper",
    cover: "panel",
    spine: "label",
    label: [18, 50, 20],
    second: [352, 54, 24],
    cloth: {
      maamarim: [192, 48, 16],
      chassidus: [184, 40, 19],
      sichos: [200, 32, 22],
      letters: [208, 24, 20],
      notes: [190, 14, 24],
      other: [190, 30, 15],
    },
  },
  6: {
    hue: 26,
    foil: "gold",
    cover: "modern",
    spine: "ruled",
    label: [150, 30, 14],
    cloth: {
      maamarim: [24, 54, 21],
      chassidus: [34, 56, 24],
      sichos: [16, 48, 19],
      letters: [40, 42, 22],
      history: [10, 50, 22],
      education: [44, 46, 25],
      liturgy: [28, 32, 16],
      other: [26, 40, 18],
    },
  },
  7: {
    hue: 220,
    foil: "silver",
    cover: "modern",
    spine: "modern",
    label: [352, 55, 28],
    cloth: {
      sichos: [219, 64, 25],
      maamarim: [228, 56, 20],
      halacha: [206, 58, 18],
      letters: [200, 50, 22],
      notes: [238, 32, 26],
      reference: [212, 22, 28],
      other: [220, 44, 18],
    },
  },
}

// Paper wrappers for tracts and pamphlets, and light buckram for English editions.
const PAPERS = [
  [40, 34, 74],
  [205, 16, 68],
  [96, 14, 66],
  [28, 30, 68],
  [48, 40, 80],
  [345, 14, 70],
]
const BUCKRAMS = [
  [42, 30, 72],
  [150, 14, 64],
  [210, 22, 68],
  [22, 38, 66],
]

/** Everything the painters and the page theme need to know about one binding. */
export function bookBinding(book) {
  const family = FAMILIES[book.rebbe] ?? FAMILIES[1]
  const rand = seededRandom(hashString(book.slug) ^ 0x9e3779b9)
  const pick = (list) => list[Math.floor(rand() * list.length) % list.length]

  let material = "cloth"
  let hsl = family.cloth[book.genre] ?? family.cloth.other
  let cover = family.cover
  let spine = family.spine
  let foil = FOILS[family.foil]
  let ink = null

  if (!book.volume && (book.binding === "ltr" || book.genre === "english")) {
    material = "buckram"
    hsl = pick(BUCKRAMS)
    cover = "english"
    spine = "latin"
  } else if (book.format === "kuntres") {
    material = "paper"
    hsl = pick(PAPERS)
    cover = "wrapper"
    spine = "wrapper"
  } else if (book.genre === "halacha" && cover === "shaar") {
    cover = "panel"
  }

  // A little drift so two volumes of the same cloth are not identical.
  hsl = [hsl[0] + (rand() - 0.5) * 5, hsl[1] + (rand() - 0.5) * 5, hsl[2] + (rand() - 0.5) * 2.4]
  const cloth = hslToRgb(hsl[0], hsl[1], hsl[2])
  const light = hsl[2] > 45

  if (light) {
    // Light bindings are printed or stamped in a dark ink of the Rebbe's own hue.
    const inkRgb = hslToRgb(family.hue, 38, 14)
    ink = { rgb: inkRgb, text: inkRgb, metal: false }
    foil = ink
  }

  const themeHue = light ? family.hue : hsl[0]
  const themeSat = light ? 34 : clamp(hsl[1] * 0.95, 10, 58)
  const themeLight = light ? 11 : clamp(hsl[2] * 0.52, 8.5, 13.5)
  const accent = light ? mixRgb(cloth, [255, 250, 240], 0.25) : foil.text
  const label = (book.volume?.explained && family.second) || family.label

  return {
    material,
    hsl,
    cloth,
    light,
    foil,
    cover,
    spine,
    label: hslToRgb(label[0], label[1], label[2]),
    labelled: spine === "label" && !light && !book.volume,
    ornament: Math.floor(rand() * 4),
    gilt: book.format === "pocket" && !light,
    paperTone: rand(),
    theme: {
      bg: hslToRgb(themeHue, themeSat, themeLight),
      glow: hslToRgb(themeHue, themeSat * 0.95, themeLight * 1.85),
      deep: hslToRgb(themeHue, themeSat * 0.9, themeLight * 0.55),
      fg: accent,
    },
  }
}

/* ------------------------------------------------------------ texture tiles */

const tiles = new Map()

function buildTile(size, seed, paint) {
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")
  const image = ctx.createImageData(size, size)
  paint(image.data, size, seededRandom(seed))
  ctx.putImageData(image, 0, 0)
  return canvas
}

function smoothNoise(size, cell, rand) {
  const grid = Math.ceil(size / cell)
  const values = new Float32Array(grid * grid)
  for (let i = 0; i < values.length; i++) values[i] = rand()
  const at = (gx, gy) => values[(gy % grid) * grid + (gx % grid)]
  const out = new Float32Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = x / cell
      const fy = y / cell
      const x0 = Math.floor(fx)
      const y0 = Math.floor(fy)
      const tx = fx - x0
      const ty = fy - y0
      const sx = tx * tx * (3 - 2 * tx)
      const sy = ty * ty * (3 - 2 * ty)
      const top = lerp(at(x0, y0), at(x0 + 1, y0), sx)
      const bottom = lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), sx)
      out[y * size + x] = lerp(top, bottom, sy)
    }
  }
  return out
}

/** Relief of the surface in 0..1, shared by the colour grain and the height map. */
function reliefField(material, size, rand) {
  const field = new Float32Array(size * size)
  if (material === "cloth" || material === "buckram") {
    // Woven: every thread is a little thicker or thinner along its whole length.
    const warp = new Float32Array(size)
    const weft = new Float32Array(size)
    for (let i = 0; i < size; i++) {
      warp[i] = rand()
      weft[i] = rand()
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const over = (x + y) % 2 === 0 ? 0.6 : 0.4
        field[y * size + x] = clamp(
          over * 0.52 + warp[x] * 0.07 + weft[y] * 0.07 + rand() * 0.34,
          0,
          1,
        )
      }
    }
  } else if (material === "leather") {
    const broad = smoothNoise(size, 32, rand)
    const fine = smoothNoise(size, 5, rand)
    for (let i = 0; i < field.length; i++) {
      field[i] = clamp(broad[i] * 0.45 + fine[i] * 0.4 + rand() * 0.15, 0, 1)
    }
  } else {
    // Paper: nearly flat, with fibres.
    const broad = smoothNoise(size, 48, rand)
    for (let i = 0; i < field.length; i++) {
      field[i] = clamp(0.5 + (broad[i] - 0.5) * 0.3 + (rand() - 0.5) * 0.28, 0, 1)
    }
  }
  return field
}

export function grainTile(material) {
  const key = `grain:${material}`
  if (!tiles.has(key)) {
    const strength = material === "paper" ? 46 : material === "leather" ? 70 : 62
    tiles.set(
      key,
      buildTile(256, hashString(key), (data, size, rand) => {
        const field = reliefField(material, size, rand)
        for (let i = 0; i < field.length; i++) {
          const v = 128 + (field[i] - 0.5) * strength
          data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v
          data[i * 4 + 3] = 255
        }
      }),
    )
  }
  return tiles.get(key)
}

// Added (not blended) onto the data canvas: red raises the height, green the roughness.
function reliefTile(material) {
  const key = `relief:${material}`
  if (!tiles.has(key)) {
    const depth = material === "paper" ? 18 : material === "leather" ? 46 : 64
    tiles.set(
      key,
      buildTile(256, hashString(`grain:${material}`), (data, size, rand) => {
        const field = reliefField(material, size, rand)
        for (let i = 0; i < field.length; i++) {
          data[i * 4] = field[i] * depth
          data[i * 4 + 1] = field[i] * 16
          data[i * 4 + 2] = 0
          data[i * 4 + 3] = 255
        }
      }),
    )
  }
  return tiles.get(key)
}

/** Page edges: fine lines across the thickness of the text block. */
export function pageEdgeCanvas(tone = 0.5, gilt = false) {
  const canvas = document.createElement("canvas")
  canvas.width = 256
  canvas.height = 8
  const ctx = canvas.getContext("2d")
  const rand = seededRandom(977 + Math.round(tone * 100))
  const base = gilt ? [214, 176, 98] : mixRgb([226, 214, 190], [240, 234, 220], clamp(tone, 0, 1))
  for (let x = 0; x < 256; x++) {
    const shade = 0.86 + rand() * 0.16 - (x % 23 === 0 ? 0.12 : 0)
    ctx.fillStyle = rgbCss([base[0] * shade, base[1] * shade, base[2] * shade])
    ctx.fillRect(x, 0, 1, 8)
  }
  return canvas
}

/* ----------------------------------------------------------- painting kit */

export function makeCanvas(width, height) {
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(2, Math.round(width))
  canvas.height = Math.max(2, Math.round(height))
  return canvas
}

/**
 * A surface being bound. Draw the base, then stamp artwork through `foil` (pressed
 * in, metallic or inked) or `blind` (pressed in, no colour), then call finish().
 */
class Surface {
  constructor(width, height, binding) {
    this.w = Math.max(2, Math.round(width))
    this.h = Math.max(2, Math.round(height))
    this.binding = binding
    this.color = makeCanvas(this.w, this.h)
    this.data = makeCanvas(this.w / 2, this.h / 2)
    this.foilMask = makeCanvas(this.w, this.h)
    this.blindMask = makeCanvas(this.w, this.h)
    this.c = this.color.getContext("2d")
    this.d = this.data.getContext("2d")
    this.foil = this.foilMask.getContext("2d")
    this.blind = this.blindMask.getContext("2d")
    this.d.scale(this.data.width / this.w, this.data.height / this.h)
    for (const ctx of [this.foil, this.blind]) {
      ctx.fillStyle = "#fff"
      ctx.strokeStyle = "#fff"
      ctx.lineCap = "butt"
      ctx.lineJoin = "miter"
    }
    this.paintBase()
  }

  paintBase() {
    const { c, d, w, h, binding } = this
    const material = binding.material
    const tileKind = material === "buckram" ? "cloth" : material

    c.fillStyle = rgbCss(binding.cloth)
    c.fillRect(0, 0, w, h)
    c.save()
    c.globalCompositeOperation = "soft-light"
    c.globalAlpha = material === "paper" ? 0.5 : 0.8
    c.fillStyle = c.createPattern(grainTile(tileKind), "repeat")
    c.fillRect(0, 0, w, h)
    c.restore()

    const roughness = material === "paper" ? 232 : material === "leather" ? 150 : 214
    d.save()
    d.setTransform(1, 0, 0, 1, 0, 0)
    d.fillStyle = `rgb(96, ${roughness}, 0)`
    d.fillRect(0, 0, this.data.width, this.data.height)
    d.globalCompositeOperation = "lighter"
    d.fillStyle = d.createPattern(reliefTile(tileKind), "repeat")
    d.fillRect(0, 0, this.data.width, this.data.height)
    d.restore()
  }

  /** A patch of another material under the stamping, e.g. a leather title label. */
  patch(x, y, width, height, rgb, { roughness = 120, raise = 26 } = {}) {
    const { c, d } = this
    c.save()
    c.fillStyle = rgbCss(rgb)
    c.fillRect(x, y, width, height)
    c.globalCompositeOperation = "soft-light"
    c.globalAlpha = 0.8
    c.fillStyle = c.createPattern(grainTile("leather"), "repeat")
    c.fillRect(x, y, width, height)
    c.restore()
    // A soft edge shadow so the label reads as laid on.
    c.save()
    c.strokeStyle = "rgba(0, 0, 0, 0.35)"
    c.lineWidth = Math.max(1, this.w * 0.006)
    c.strokeRect(x, y, width, height)
    c.restore()
    d.save()
    d.fillStyle = `rgb(${96 + raise}, ${roughness}, 0)`
    d.fillRect(x, y, width, height)
    d.globalCompositeOperation = "lighter"
    d.globalAlpha = 0.6
    d.fillStyle = d.createPattern(reliefTile("leather"), "repeat")
    d.fillRect(x, y, width, height)
    d.restore()
  }

  /** A raised band across a spine: a ridge in the height map, shaded in colour. */
  band(y, thickness) {
    const { c, d, w } = this
    const top = y - thickness / 2
    const ridge = d.createLinearGradient(0, top, 0, top + thickness)
    ridge.addColorStop(0, "rgba(120, 0, 0, 0)")
    ridge.addColorStop(0.5, "rgba(150, 0, 0, 1)")
    ridge.addColorStop(1, "rgba(120, 0, 0, 0)")
    d.save()
    d.globalCompositeOperation = "lighter"
    d.fillStyle = ridge
    d.fillRect(0, top, w, thickness)
    d.restore()
    const shade = c.createLinearGradient(0, top - thickness * 0.3, 0, top + thickness * 1.5)
    shade.addColorStop(0, "rgba(255, 255, 255, 0)")
    shade.addColorStop(0.3, "rgba(255, 255, 255, 0.13)")
    shade.addColorStop(0.55, "rgba(0, 0, 0, 0.05)")
    shade.addColorStop(0.8, "rgba(0, 0, 0, 0.3)")
    shade.addColorStop(1, "rgba(0, 0, 0, 0)")
    c.fillStyle = shade
    c.fillRect(0, top - thickness * 0.3, w, thickness * 1.8)
  }

  /** A groove pressed down the cover beside the spine, where the board hinges. */
  hinge(x, width) {
    const { c, d, h } = this
    const groove = c.createLinearGradient(x - width, 0, x + width, 0)
    groove.addColorStop(0, "rgba(0, 0, 0, 0)")
    groove.addColorStop(0.4, "rgba(0, 0, 0, 0.3)")
    groove.addColorStop(0.6, "rgba(0, 0, 0, 0.22)")
    groove.addColorStop(0.78, "rgba(255, 255, 255, 0.07)")
    groove.addColorStop(1, "rgba(255, 255, 255, 0)")
    c.fillStyle = groove
    c.fillRect(x - width, 0, width * 2, h)
    // Lower the height only; the cloth in the groove is as rough as anywhere else.
    const dip = d.createLinearGradient(x - width, 0, x + width, 0)
    dip.addColorStop(0, "rgba(30, 214, 0, 0)")
    dip.addColorStop(0.5, "rgba(30, 214, 0, 0.7)")
    dip.addColorStop(1, "rgba(30, 214, 0, 0)")
    d.fillStyle = dip
    d.fillRect(x - width, 0, width * 2, h)
  }

  /** Press the artwork into the binding. */
  finish({ wear = true } = {}) {
    const { c, d, w, h, binding } = this
    const foil = binding.foil
    const scratch = makeCanvas(w, h)
    const s = scratch.getContext("2d")

    // Blind stamping: only a darker, smoother impression.
    s.drawImage(this.blindMask, 0, 0)
    s.globalCompositeOperation = "source-in"
    s.fillStyle = "rgba(0, 0, 0, 0.24)"
    s.fillRect(0, 0, w, h)
    c.drawImage(scratch, 0, 0)
    s.globalCompositeOperation = "source-over"
    s.clearRect(0, 0, w, h)
    s.drawImage(this.blindMask, 0, 0)
    s.globalCompositeOperation = "source-in"
    s.fillStyle = "rgb(58, 150, 0)"
    s.fillRect(0, 0, w, h)
    d.drawImage(scratch, 0, 0)

    // The impression casts a hair of shadow on its lower right edge.
    const offset = Math.max(0.6, w * 0.0016)
    s.globalCompositeOperation = "source-over"
    s.clearRect(0, 0, w, h)
    s.drawImage(this.foilMask, 0, 0)
    s.globalCompositeOperation = "source-in"
    s.fillStyle = foil.metal ? "rgba(0, 0, 0, 0.5)" : "rgba(0, 0, 0, 0.12)"
    s.fillRect(0, 0, w, h)
    c.drawImage(scratch, offset, offset)

    // The foil (or ink) itself.
    s.globalCompositeOperation = "source-over"
    s.clearRect(0, 0, w, h)
    s.drawImage(this.foilMask, 0, 0)
    s.globalCompositeOperation = "source-in"
    if (foil.metal) {
      const sheen = s.createLinearGradient(0, 0, w * 0.35, h)
      sheen.addColorStop(0, rgbCss(mixRgb(foil.rgb, [255, 255, 255], 0.12)))
      sheen.addColorStop(0.45, rgbCss(foil.rgb))
      sheen.addColorStop(1, rgbCss(mixRgb(foil.rgb, [60, 40, 10], 0.14)))
      s.fillStyle = sheen
    } else {
      s.fillStyle = rgbCss(foil.rgb, 0.92)
    }
    s.fillRect(0, 0, w, h)
    c.drawImage(scratch, 0, 0)

    s.globalCompositeOperation = "source-over"
    s.clearRect(0, 0, w, h)
    s.drawImage(this.foilMask, 0, 0)
    s.globalCompositeOperation = "source-in"
    s.fillStyle = foil.metal ? "rgb(52, 74, 255)" : "rgb(84, 190, 0)"
    s.fillRect(0, 0, w, h)
    d.drawImage(scratch, 0, 0)

    if (wear) {
      // Handling darkens the head and tail a little.
      const shade = c.createLinearGradient(0, 0, 0, h)
      shade.addColorStop(0, "rgba(0, 0, 0, 0.2)")
      shade.addColorStop(0.07, "rgba(0, 0, 0, 0)")
      shade.addColorStop(0.93, "rgba(0, 0, 0, 0)")
      shade.addColorStop(1, "rgba(0, 0, 0, 0.26)")
      c.fillStyle = shade
      c.fillRect(0, 0, w, h)
    }
    // The masks are not needed again; give their memory back at once.
    for (const canvas of [scratch, this.foilMask, this.blindMask]) canvas.width = canvas.height = 0
    return { color: this.color, data: this.data }
  }
}

/* ---------------------------------------------------------------- lettering */

export const hebrewFont = (weight) => (size) => `${weight} ${size}px ${FONT_HEBREW}`
export const latinFont =
  (weight, italic = false) =>
  (size) =>
    `${italic ? "italic " : ""}${weight} ${size}px ${FONT_LATIN}`

function partitions(words, count) {
  if (count === 1) return [[words.join(" ")]]
  const result = []
  for (let cut = 1; cut <= words.length - (count - 1); cut++) {
    const head = words.slice(0, cut).join(" ")
    for (const rest of partitions(words.slice(cut), count - 1)) result.push([head, ...rest])
  }
  return result
}

/** The largest setting of `text` that fits the box, over every way of breaking it. */
/** At most `limit` pieces to break between, so the search stays small. No word is dropped. */
function pieces(text, limit = 12) {
  const words = String(text).trim().split(/\s+/)
  if (words.length <= limit) return words
  const out = []
  for (let i = 0; i < limit; i++) {
    const from = Math.round((i * words.length) / limit)
    const to = Math.round(((i + 1) * words.length) / limit)
    out.push(words.slice(from, to).join(" "))
  }
  return out
}

export function fitLines(ctx, text, font, box) {
  const words = pieces(text)
  const leading = box.leading ?? 1.12
  let best = null
  const maxLines = Math.min(words.length, box.maxLines ?? 4)
  for (let count = 1; count <= maxLines; count++) {
    for (const lines of partitions(words, count)) {
      ctx.font = font(100)
      const widest = Math.max(...lines.map((line) => ctx.measureText(line).width)) || 1
      const size = Math.min(box.maxSize, (box.width / widest) * 100, box.height / (count * leading))
      // Prefer fewer lines unless more lines are clearly larger; among breaks of the
      // same size, the most even one.
      const larger = !best || size > best.size * 1.04
      const evener =
        best &&
        count === best.lines.length &&
        size > best.size * 0.97 &&
        widest < best.widest * 0.98
      if (larger || evener) best = { lines, size, widest }
    }
  }
  return best
}

function drawLines(ctx, fit, font, cx, cy, { leading = 1.12, rtl = false } = {}) {
  ctx.save()
  ctx.font = font(fit.size)
  ctx.textAlign = "center"
  ctx.textBaseline = "alphabetic"
  ctx.direction = rtl ? "rtl" : "ltr"
  const step = fit.size * leading
  const blockHeight = step * fit.lines.length
  let y = cy - blockHeight / 2 + fit.size * 0.82
  for (const line of fit.lines) {
    ctx.fillText(line, cx, y)
    y += step
  }
  ctx.restore()
  return blockHeight
}

/** Letterspaced capitals, drawn glyph by glyph so the spacing works in every browser. */
function trackedWidth(ctx, text, tracking) {
  let width = 0
  for (const ch of text) width += ctx.measureText(ch).width + tracking
  return width - tracking
}

function drawTracked(ctx, text, x, y, tracking, align = "center") {
  const width = trackedWidth(ctx, text, tracking)
  let cursor = align === "center" ? x - width / 2 : align === "right" ? x - width : x
  ctx.save()
  ctx.textAlign = "left"
  ctx.direction = "ltr"
  for (const ch of text) {
    ctx.fillText(ch, cursor, y)
    cursor += ctx.measureText(ch).width + tracking
  }
  ctx.restore()
  return width
}

/** Tracked capitals shrunk until they fit the given width. Returns the size used. */
function fitTracked(ctx, text, font, maxWidth, maxSize, trackEm = 0.16) {
  let size = maxSize
  for (let i = 0; i < 24; i++) {
    ctx.font = font(size)
    if (trackedWidth(ctx, text, size * trackEm) <= maxWidth) break
    size *= 0.94
  }
  return size
}

/* ---------------------------------------------------------------- ornaments */

function rule(ctx, x0, x1, y, weight) {
  ctx.fillRect(x0, y - weight / 2, x1 - x0, weight)
}

function doubleRule(ctx, x0, x1, y, weight, gap) {
  rule(ctx, x0, x1, y - gap / 2, weight * 1.7)
  rule(ctx, x0, x1, y + gap / 2 + weight, weight * 0.7)
}

function diamond(ctx, cx, cy, r) {
  ctx.beginPath()
  ctx.moveTo(cx, cy - r)
  ctx.lineTo(cx + r * 0.72, cy)
  ctx.lineTo(cx, cy + r)
  ctx.lineTo(cx - r * 0.72, cy)
  ctx.closePath()
  ctx.fill()
}

function rosette(ctx, cx, cy, r, petals = 8, weight = 1) {
  ctx.save()
  ctx.lineWidth = weight
  for (let i = 0; i < petals; i++) {
    const angle = (i / petals) * Math.PI * 2
    ctx.beginPath()
    ctx.ellipse(
      cx + Math.cos(angle) * r * 0.5,
      cy + Math.sin(angle) * r * 0.5,
      r * 0.5,
      r * 0.2,
      angle,
      0,
      Math.PI * 2,
    )
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.13, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function fleuron(ctx, cx, cy, r) {
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4
    ctx.beginPath()
    ctx.ellipse(
      cx + Math.cos(angle) * r * 0.55,
      cy + Math.sin(angle) * r * 0.55,
      r * 0.46,
      r * 0.19,
      angle,
      0,
      Math.PI * 2,
    )
    ctx.fill()
  }
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2)
  ctx.fill()
}

export function ornament(ctx, kind, cx, cy, r, weight) {
  if (kind === 0) diamond(ctx, cx, cy, r * 0.8)
  else if (kind === 1) fleuron(ctx, cx, cy, r)
  else if (kind === 2) rosette(ctx, cx, cy, r, 6, weight)
  else {
    diamond(ctx, cx, cy, r * 0.5)
    diamond(ctx, cx - r * 0.9, cy, r * 0.28)
    diamond(ctx, cx + r * 0.9, cy, r * 0.28)
  }
}

/** A short rule broken by a diamond, the usual break under a title. */
function flourish(ctx, cx, y, halfWidth, weight) {
  const gap = weight * 4.5
  rule(ctx, cx - halfWidth, cx - gap, y, weight)
  rule(ctx, cx + gap, cx + halfWidth, y, weight)
  diamond(ctx, cx, y, weight * 2.6)
}

const ORDINALS = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז"]

/** The mark at the foot of every spine: the Rebbe's place in the dynasty, in a ring. */
export function generationMark(ctx, cx, cy, r, rebbe, weight) {
  ctx.save()
  ctx.lineWidth = weight
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()
  ctx.font = hebrewFont(700)(r * 1.3)
  ctx.textAlign = "center"
  ctx.textBaseline = "alphabetic"
  ctx.direction = "rtl"
  ctx.fillText(ORDINALS[rebbe] ?? "", cx, cy + r * 0.46)
  ctx.restore()
}

/* -------------------------------------------------------------------- spine */

/**
 * @param book     catalog record
 * @param rebbe    the author record (for the Hebrew short name)
 * @param dims     { t, h, w } in centimetres
 * @param binding  from bookBinding()
 * @param ppcm     canvas pixels per centimetre
 */
export function paintSpine(book, rebbe, dims, binding, ppcm) {
  const surface = new Surface(dims.t * ppcm, dims.h * ppcm, binding)
  const { w: W, h: H, foil, blind } = surface
  const u = ppcm
  const hair = Math.max(1.1, u * 0.032)
  const pad = Math.max(u * 0.16, W * 0.1)
  const cx = W / 2
  const style = binding.spine
  const thin = dims.t < 1.9
  const hebrew = book.hebrew
  const latin = (book.title || "").toUpperCase()

  if (style === "latin") {
    paintLatinSpine(surface, book, rebbe, dims, u)
    return surface.finish()
  }
  if (book.volume) {
    paintSetSpine(surface, book, binding, u)
    return surface.finish()
  }

  if (thin) {
    // A pamphlet: the title runs down the spine, tops of the letters to the left.
    const stampTop = H * 0.07
    const stampBottom = H * 0.93
    rule(foil, pad * 0.6, W - pad * 0.6, H * 0.045, hair)
    rule(foil, pad * 0.6, W - pad * 0.6, H * 0.955, hair)
    const letter = Math.min(W * 0.62, u * 0.62)
    if (hebrew && W > u * 0.42) {
      foil.save()
      foil.font = hebrewFont(700)(letter)
      const length = Math.min(foil.measureText(hebrew).width, (stampBottom - stampTop) * 0.5)
      const scale = Math.min(1, length / (foil.measureText(hebrew).width || 1))
      foil.translate(cx, stampTop + u * 0.5 + (foil.measureText(hebrew).width * scale) / 2)
      foil.rotate(-Math.PI / 2)
      foil.scale(scale, scale)
      foil.textAlign = "center"
      foil.textBaseline = "middle"
      foil.direction = "rtl"
      foil.fillText(hebrew, 0, letter * 0.04)
      foil.restore()
    }
    if (latin && W > u * 0.5) {
      const size = Math.min(W * 0.4, u * 0.3)
      foil.save()
      foil.font = latinFont(600)(size)
      const tracking = size * 0.18
      const room = (stampBottom - stampTop) * 0.4
      const width = trackedWidth(foil, latin, tracking)
      const scale = Math.min(1, room / width)
      foil.translate(cx, stampBottom - u * 0.45 - (width * scale) / 2)
      foil.rotate(Math.PI / 2)
      foil.scale(scale, scale)
      foil.textBaseline = "middle"
      drawTracked(foil, latin, 0, size * 0.06, tracking)
      foil.restore()
    }
    return surface.finish()
  }

  // A bound volume. From the head: rules, the title, the author, the title in
  // Latin letters running down, the generation mark, rules.
  const headRule = H * 0.062
  const footRule = H * 0.938
  const titleTop = H * 0.088
  const titleBottom = H * 0.365
  const authorBottom = H * 0.462
  const latinTop = H * 0.488
  const latinBottom = H * 0.842
  const markY = H * 0.893

  if (style === "banded") {
    for (const y of [headRule, H * 0.376, H * 0.474, H * 0.855, footRule]) {
      surface.band(y, u * 0.34)
    }
    doubleRule(foil, 0, W, headRule - u * 0.3, hair, hair * 2.2)
    doubleRule(foil, 0, W, footRule + u * 0.3, hair, hair * 2.2)
  } else if (style === "modern") {
    rule(foil, 0, W, headRule, hair * 1.2)
    rule(foil, 0, W, footRule, hair * 1.2)
  } else {
    doubleRule(foil, 0, W, headRule, hair, hair * 2.4)
    doubleRule(foil, 0, W, footRule, hair, hair * 2.4)
  }

  if (binding.labelled) {
    const inset = W * 0.07
    const y = titleTop + u * 0.05
    const height = titleBottom - titleTop - u * 0.1
    surface.patch(inset, y, W - inset * 2, height, binding.label)
    foil.save()
    foil.lineWidth = hair
    foil.strokeRect(
      inset + hair * 2.2,
      y + hair * 2.2,
      W - inset * 2 - hair * 4.4,
      height - hair * 4.4,
    )
    foil.restore()
  }

  if (hebrew) {
    const inset = binding.labelled ? W * 0.07 + hair * 5 : 0
    const fit = fitLines(foil, hebrew, hebrewFont(900), {
      width: W - pad * 2 - inset * 2,
      height: (titleBottom - titleTop) * (binding.labelled ? 0.74 : 0.86),
      maxSize: u * 1.36,
      maxLines: 4,
      leading: 1.08,
    })
    drawLines(foil, fit, hebrewFont(900), cx, (titleTop + titleBottom) / 2, {
      leading: 1.08,
      rtl: true,
    })
  }

  if (style !== "banded") {
    flourish(foil, cx, titleBottom + u * 0.12, Math.min(W * 0.3, u * 0.9), hair)
  }

  if (rebbe?.hebrewShort && authorOf(book, rebbe).hebrew) {
    const fit = fitLines(foil, rebbe.hebrewShort, hebrewFont(500), {
      width: W - pad * 2,
      height: (authorBottom - titleBottom) * 0.62,
      maxSize: u * 0.46,
      maxLines: 2,
      leading: 1.16,
    })
    drawLines(foil, fit, hebrewFont(500), cx, (titleBottom + authorBottom) / 2 + u * 0.1, {
      leading: 1.16,
      rtl: true,
    })
  }

  if (latin) {
    const size = Math.min(W * 0.3, u * 0.46)
    foil.save()
    foil.font = latinFont(600)(size)
    const tracking = size * 0.2
    const room = latinBottom - latinTop
    const width = trackedWidth(foil, latin, tracking)
    const scale = Math.min(1, room / width)
    foil.translate(cx, (latinTop + latinBottom) / 2)
    foil.rotate(Math.PI / 2)
    foil.scale(scale, scale)
    foil.textBaseline = "middle"
    drawTracked(foil, latin, 0, size * 0.06, tracking)
    foil.restore()
  }

  generationMark(foil, cx, markY, Math.min(W * 0.2, u * 0.44), book.rebbe, hair)

  // A faint pressed border between the rules on plainer bindings.
  if (style === "ruled") {
    blind.save()
    blind.lineWidth = hair * 1.4
    blind.strokeRect(W * 0.08, latinTop, W * 0.84, latinBottom - latinTop)
    blind.restore()
  }

  return surface.finish()
}

/** What a volume's label says, a line at a time: "5643, explained, part 1" in three. */
function labelParts(name) {
  return name
    .replace(/\s*\(([^)]*)\)/g, (_, inside) => (inside.length > 12 ? "" : `, ${inside}`))
    .split(/,\s*/)
    .map((part) =>
      part
        .replace(/^volume\b/i, "Vol.")
        .trim()
        .toUpperCase(),
    )
    .map((part) => part.replace(/ (?=(\d|[IVX]+$))/g, "\u00a0"))
    .filter(Boolean)
}

/** The largest setting of a label's lines that fits its box. The first part stands larger. */
function fitLabel(ctx, parts, width, height, maxSize) {
  const LEAD = 1.34
  const words = parts.map((part) => part.split(" "))
  const shortest = Math.max(...words.flat().map((word) => word.length))
  const longest = Math.max(...parts.map((part) => part.length))
  ctx.font = labelFont(100)
  let best = null
  for (let limit = shortest; limit <= longest; limit++) {
    const lines = words.flatMap((list, i) => {
      const rows = [""]
      for (const word of list) {
        const row = rows[rows.length - 1]
        if (row && row.length + 1 + word.length > limit) rows.push(word)
        else rows[rows.length - 1] = row ? `${row} ${word}` : word
      }
      return rows.map((text) => ({ text, scale: i === 0 && parts.length > 1 ? LEAD : 1 }))
    })
    const widest = Math.max(...lines.map((line) => trackedWidth(ctx, line.text, 8) * line.scale))
    const tall = lines.reduce((sum, line) => sum + line.scale * 1.14, 0)
    const size = Math.min(maxSize, (width / widest) * 100, height / tall)
    if (!best || size > best.size * 1.03) best = { lines, size, tall: tall * size }
  }
  return best
}

function drawLabel(ctx, fit, cx, cy) {
  ctx.textBaseline = "alphabetic"
  let y = cy - fit.tall / 2
  for (const { text, scale } of fit.lines) {
    const size = fit.size * scale
    ctx.font = labelFont(size)
    drawTracked(ctx, text, cx, y + size * 0.9, size * 0.08)
    y += size * 1.14
  }
}

/**
 * The spine of one volume of a set. From the head: the title, a leather label with the
 * name of the volume, the title in Latin letters running down, the generation mark.
 */
function paintSetSpine(surface, book, binding, u) {
  const { w: W, h: H, foil, blind } = surface
  const hair = Math.max(1.1, u * 0.032)
  const pad = Math.max(u * 0.13, W * 0.08)
  const cx = W / 2
  const style = binding.spine
  const { name } = book.volume
  const headRule = H * 0.062
  const footRule = H * 0.938
  const titleTop = H * 0.086
  const titleBottom = H * (name ? 0.312 : 0.4)
  const labelTop = H * 0.332
  const labelBottom = H * 0.478
  const latinTop = H * (name ? 0.505 : 0.45)
  const latinBottom = H * 0.842

  if (style === "banded") {
    const between = name ? [H * 0.322, H * 0.488] : [H * 0.424]
    for (const y of [headRule, ...between, H * 0.855, footRule]) surface.band(y, u * 0.34)
    doubleRule(foil, 0, W, headRule - u * 0.3, hair, hair * 2.2)
    doubleRule(foil, 0, W, footRule + u * 0.3, hair, hair * 2.2)
  } else if (style === "modern") {
    rule(foil, 0, W, headRule, hair * 1.2)
    rule(foil, 0, W, footRule, hair * 1.2)
  } else {
    doubleRule(foil, 0, W, headRule, hair, hair * 2.4)
    doubleRule(foil, 0, W, footRule, hair, hair * 2.4)
  }

  if (book.hebrew) {
    const fit = fitLines(foil, book.hebrew, hebrewFont(900), {
      width: W - pad * 2,
      height: (titleBottom - titleTop) * 0.92,
      maxSize: u * 1.3,
      maxLines: 4,
      leading: 1.06,
    })
    drawLines(foil, fit, hebrewFont(900), cx, (titleTop + titleBottom) / 2, {
      leading: 1.06,
      rtl: true,
    })
  }

  if (name) {
    const height = labelBottom - labelTop
    surface.patch(0, labelTop, W, height, binding.label)
    rule(foil, 0, W, labelTop + hair * 2.6, hair)
    rule(foil, 0, W, labelBottom - hair * 2.6, hair)
    const inside = height - hair * 9
    const fit = fitLabel(foil, labelParts(name), W - pad * 2, inside * 0.94, u * 0.62)
    drawLabel(foil, fit, cx, labelTop + height / 2)
  } else if (style !== "banded") {
    flourish(foil, cx, H * 0.424, Math.min(W * 0.3, u * 0.9), hair)
  }

  const latin = (book.title || "").toUpperCase()
  const size = Math.min(W * 0.36, u * 0.6)
  foil.save()
  foil.font = latinFont(600)(size)
  const tracking = size * 0.18
  const width = trackedWidth(foil, latin, tracking)
  const scale = Math.min(1, ((latinBottom - latinTop) * 0.94) / width)
  foil.translate(cx, (latinTop + latinBottom) / 2)
  foil.rotate(Math.PI / 2)
  foil.scale(scale, scale)
  foil.textBaseline = "middle"
  drawTracked(foil, latin, 0, size * 0.06, tracking)
  foil.restore()

  generationMark(foil, cx, H * 0.893, Math.min(W * 0.2, u * 0.44), book.rebbe, hair)
  if (style === "ruled") {
    blind.save()
    blind.lineWidth = hair * 1.4
    blind.strokeRect(W * 0.08, latinTop, W * 0.84, latinBottom - latinTop)
    blind.restore()
  }
}

function paintLatinSpine(surface, book, rebbe, dims, u) {
  const { w: W, h: H, foil } = surface
  const hair = Math.max(1.1, u * 0.032)
  const cx = W / 2
  rule(foil, 0, W, H * 0.055, hair * 1.3)
  rule(foil, 0, W, H * 0.945, hair * 1.3)

  const title = book.title || ""
  const size = Math.min(W * 0.5, u * 0.92)
  foil.save()
  foil.font = latinFont(600)(size)
  const room = H * 0.52
  const width = foil.measureText(title).width
  const scale = Math.min(1, room / width)
  foil.translate(cx, H * 0.09 + (width * scale) / 2)
  foil.rotate(Math.PI / 2)
  foil.scale(scale, scale)
  foil.textAlign = "center"
  foil.textBaseline = "middle"
  foil.fillText(title, 0, size * 0.04)
  foil.restore()

  const author = (rebbe?.name || "").toUpperCase()
  if (author && W > u * 0.6) {
    const small = Math.min(W * 0.26, u * 0.3)
    foil.save()
    foil.font = latinFont(600)(small)
    const tracking = small * 0.22
    const authorWidth = trackedWidth(foil, author, tracking)
    const authorScale = Math.min(1, (H * 0.2) / authorWidth)
    foil.translate(cx, H * 0.75)
    foil.rotate(Math.PI / 2)
    foil.scale(authorScale, authorScale)
    foil.textBaseline = "middle"
    drawTracked(foil, author, 0, small * 0.06, tracking)
    foil.restore()
  }
  if (W > u * 0.9) {
    generationMark(foil, cx, H * 0.9, Math.min(W * 0.22, u * 0.4), book.rebbe, hair)
  }
}

/* -------------------------------------------------------------------- cover */

/**
 * The front board. On a Hebrew binding the spine is at the right edge of the
 * canvas, on an English one at the left.
 */
export function paintFront(book, rebbe, dims, binding, ppcm) {
  const surface = new Surface(dims.w * ppcm, dims.h * ppcm, binding)
  const { w: W, h: H } = surface
  const u = ppcm
  const rtl = book.binding !== "ltr"
  const hingeX = rtl ? W - u * 0.78 : u * 0.78
  if (binding.material !== "paper") surface.hinge(hingeX, u * 0.26)

  // The printable field sits a little away from the hinge.
  const field = {
    left: rtl ? u * 1.15 : u * 1.75,
    right: rtl ? W - u * 1.75 : W - u * 1.15,
    top: u * 1.25,
    bottom: H - u * 1.25,
  }
  field.cx = (field.left + field.right) / 2
  field.width = field.right - field.left
  field.height = field.bottom - field.top

  const painter =
    {
      shaar: paintShaar,
      panel: paintPanel,
      modern: paintModern,
      wrapper: paintWrapper,
      english: paintEnglish,
    }[binding.cover] ?? paintPanel
  painter(surface, book, rebbe, field, u, binding)

  return surface.finish({ wear: binding.material !== "paper" })
}

/** The back board: the same cloth, a pressed frame, the generation mark. */
export function paintBack(book, dims, binding, ppcm) {
  const surface = new Surface(dims.w * ppcm, dims.h * ppcm, binding)
  const { w: W, h: H, blind } = surface
  const u = ppcm
  const rtl = book.binding !== "ltr"
  const hingeX = rtl ? u * 0.78 : W - u * 0.78
  if (binding.material !== "paper") surface.hinge(hingeX, u * 0.26)
  const hair = Math.max(1.2, u * 0.04)
  blind.lineWidth = hair
  blind.strokeRect(u * 1.3, u * 1.3, W - u * 2.6, H - u * 2.6)
  generationMark(blind, W / 2, H / 2, u * 0.7, book.rebbe, hair)
  return surface.finish({ wear: binding.material !== "paper" })
}

function imprint(book) {
  // A translation claims no printing of its own.
  if (book.volume) return book.volume.explained ? "TRANSLATED AND EXPLAINED" : "ENGLISH TRANSLATION"
  const parts = []
  if (book.place) parts.push(String(book.place).toUpperCase())
  if (book.year) parts.push(String(book.year))
  return parts.join("  ·  ")
}

function titleBlock(ctx, book, cx, top, width, height, u, { maxSize, weight = 900 } = {}) {
  const hair = Math.max(1.2, u * 0.036)
  const hebrew = book.hebrew
  const latin = (book.title || "").toUpperCase()
  let cursor = top
  if (hebrew) {
    const fit = fitLines(ctx, hebrew, hebrewFont(weight), {
      width,
      height: height * 0.66,
      maxSize: maxSize ?? u * 2.5,
      maxLines: 3,
      leading: 1.06,
    })
    const blockHeight = fit.size * 1.06 * fit.lines.length
    drawLines(ctx, fit, hebrewFont(weight), cx, cursor + blockHeight / 2, {
      leading: 1.06,
      rtl: true,
    })
    cursor += blockHeight + u * 0.42
    flourish(ctx, cx, cursor, Math.min(width * 0.2, u * 1.7), hair)
    cursor += u * 0.62
  }
  if (latin) {
    const size = fitTracked(ctx, latin, latinFont(600), width, u * 0.52, 0.2)
    ctx.font = latinFont(600)(size)
    ctx.textBaseline = "alphabetic"
    drawTracked(ctx, latin, cx, cursor + size * 0.36, size * 0.2)
    cursor += size * 1.1
  }
  if (book.gloss) {
    const fit = fitLines(ctx, book.gloss, latinFont(500, true), {
      width: width * 0.92,
      height: u * 1.3,
      maxSize: u * 0.5,
      maxLines: 2,
      leading: 1.12,
    })
    const blockHeight = fit.size * 1.12 * fit.lines.length
    drawLines(ctx, fit, latinFont(500, true), cx, cursor + u * 0.16 + blockHeight / 2, {
      leading: 1.12,
    })
    cursor += blockHeight + u * 0.3
  }
  return cursor
}

/** A line cut in two between words, as evenly as it goes. */
function halves(text) {
  const cuts = [...text.matchAll(/ /g)].map(({ index }) => index)
  if (!cuts.length) return [text]
  const off = (cut) => Math.abs(cut - text.length / 2)
  const at = cuts.reduce((best, cut) => (off(cut) < off(best) ? cut : best))
  return [text.slice(0, at), text.slice(at + 1)]
}

function authorBlock(ctx, book, rebbe, cx, bottom, width, u) {
  const author = authorOf(book, rebbe)
  let cursor = bottom
  if (author.latin) {
    // The words for a work by other hands are longer than a name: they take two lines.
    const latin = author.latin.toUpperCase()
    const lines = book.by ? halves(latin) : [latin]
    const sizes = lines.map((line) => fitTracked(ctx, line, latinFont(600), width, u * 0.3, 0.22))
    const size = Math.min(...sizes)
    ctx.font = latinFont(600)(size)
    ctx.textBaseline = "alphabetic"
    for (const line of lines.reverse()) {
      drawTracked(ctx, line, cx, cursor, size * 0.22)
      cursor -= size * 1.75
    }
  }
  if (author.hebrew) {
    const fit = fitLines(ctx, author.hebrew, hebrewFont(500), {
      width,
      height: u * 1.7,
      maxSize: u * 0.74,
      maxLines: 2,
      leading: 1.14,
    })
    const blockHeight = fit.size * 1.14 * fit.lines.length
    drawLines(ctx, fit, hebrewFont(500), cx, cursor - blockHeight / 2 + fit.size * 0.1, {
      leading: 1.14,
      rtl: true,
    })
    cursor -= blockHeight + u * 0.2
  }
  return cursor
}

/** On a volume of a set, its name, in the space a cover leaves between title and author. */
function volumeBlock(ctx, book, cx, top, bottom, width, u) {
  if (!book.volume?.name || bottom - top < u * 1.4) return false
  const room = Math.min(u * 3.4, (bottom - top) * 0.72)
  const fit = fitLabel(ctx, labelParts(book.volume.name), width * 0.94, room, u * 0.66)
  const middle = (top + bottom) / 2
  const hair = Math.max(1.2, u * 0.036)
  drawLabel(ctx, fit, cx, middle)
  if (bottom - top > fit.tall + u * 1.9) {
    for (const side of [-1, 1]) {
      const y = middle + side * (fit.tall / 2 + u * 0.44)
      rule(ctx, cx - u * 1.1, cx + u * 1.1, y, hair)
    }
  }
  return true
}

/** The gate: columns and an arch, as on the title pages of the early printings. */
function paintShaar(surface, book, rebbe, field, u, binding) {
  const { foil, blind } = surface
  const hair = Math.max(1.2, u * 0.036)
  const { left, right, top, bottom, cx } = field

  foil.save()
  foil.lineWidth = hair * 1.8
  foil.strokeRect(left, top, right - left, bottom - top)
  foil.lineWidth = hair * 0.8
  const inner = u * 0.24
  foil.strokeRect(left + inner, top + inner, right - left - inner * 2, bottom - top - inner * 2)

  // Columns.
  const columnWidth = u * 0.72
  const columnInset = u * 0.72
  const springY = top + field.height * 0.3
  const baseY = bottom - u * 2.9
  const colL = left + columnInset
  const colR = right - columnInset - columnWidth
  for (const x of [colL, colR]) {
    foil.lineWidth = hair
    foil.strokeRect(x, springY, columnWidth, baseY - springY)
    // Fluting.
    foil.lineWidth = hair * 0.6
    for (const fraction of [0.33, 0.67]) {
      foil.beginPath()
      foil.moveTo(x + columnWidth * fraction, springY + u * 0.3)
      foil.lineTo(x + columnWidth * fraction, baseY - u * 0.3)
      foil.stroke()
    }
    // Capital and base.
    foil.fillRect(x - u * 0.16, springY - u * 0.3, columnWidth + u * 0.32, u * 0.2)
    foil.fillRect(x - u * 0.08, springY - u * 0.52, columnWidth + u * 0.16, u * 0.12)
    foil.fillRect(x - u * 0.16, baseY + u * 0.1, columnWidth + u * 0.32, u * 0.2)
    foil.fillRect(x - u * 0.3, baseY + u * 0.4, columnWidth + u * 0.6, u * 0.16)
  }

  // Arch.
  const archLeft = colL + columnWidth / 2
  const archRight = colR + columnWidth / 2
  const radiusX = (archRight - archLeft) / 2
  const archY = springY - u * 0.52
  const radiusY = Math.min(radiusX * 0.74, archY - top - u * 0.7)
  for (const [grow, weight] of [
    [0, hair * 1.6],
    [-u * 0.26, hair * 0.7],
    [u * 0.3, hair * 0.7],
  ]) {
    foil.lineWidth = weight
    foil.beginPath()
    foil.ellipse(cx, archY, radiusX + grow, radiusY + grow, 0, Math.PI, Math.PI * 2)
    foil.stroke()
  }
  rosette(foil, cx, archY - radiusY - u * 0.02, u * 0.46, 8, hair * 0.8)
  foil.restore()

  // Under the arch: the title.
  const innerLeft = colL + columnWidth + u * 0.45
  const innerRight = colR - u * 0.45
  const innerWidth = innerRight - innerLeft
  const titleTop = archY - radiusY * 0.52
  const titleRoom = baseY - titleTop - u * 3.2
  const after = titleBlock(foil, book, cx, titleTop, innerWidth, titleRoom, u, {
    maxSize: u * 2.3,
  })
  const authorTop = authorBlock(foil, book, rebbe, cx, baseY - u * 0.35, innerWidth, u)
  volumeBlock(foil, book, cx, after, authorTop, innerWidth, u)

  // The foot of the page: where and when it was first printed.
  const line = imprint(book)
  const footY = baseY + u * 1.62
  if (line) {
    const size = fitTracked(foil, line, latinFont(600), field.width - u * 2.4, u * 0.36, 0.24)
    foil.font = latinFont(600)(size)
    foil.textBaseline = "alphabetic"
    drawTracked(foil, line, cx, footY + size * 0.34, size * 0.24)
  } else {
    ornament(foil, binding.ornament, cx, footY, u * 0.3, hair)
  }

  // A pressed field behind the gate.
  blind.save()
  blind.lineWidth = hair
  blind.strokeRect(
    left - u * 0.36,
    top - u * 0.36,
    right - left + u * 0.72,
    bottom - top + u * 0.72,
  )
  blind.restore()
}

/** Frames within frames with corner pieces: the law books and the later sets. */
function paintPanel(surface, book, rebbe, field, u, binding) {
  const { foil, blind } = surface
  const hair = Math.max(1.2, u * 0.036)
  const { left, right, top, bottom, cx } = field

  foil.save()
  foil.lineWidth = hair * 2
  foil.strokeRect(left, top, right - left, bottom - top)
  const inner = u * 0.34
  foil.lineWidth = hair * 0.8
  foil.strokeRect(left + inner, top + inner, right - left - inner * 2, bottom - top - inner * 2)
  const deep = u * 1.25
  foil.strokeRect(left + deep, top + deep, right - left - deep * 2, bottom - top - deep * 2)
  foil.restore()
  for (const [x, y] of [
    [left + deep / 2 + inner / 2, top + deep / 2 + inner / 2],
    [right - deep / 2 - inner / 2, top + deep / 2 + inner / 2],
    [left + deep / 2 + inner / 2, bottom - deep / 2 - inner / 2],
    [right - deep / 2 - inner / 2, bottom - deep / 2 - inner / 2],
  ]) {
    fleuron(foil, x, y, u * 0.3)
  }

  const innerWidth = field.width - deep * 2 - u * 1.1
  const innerTop = top + deep + u * 1.0
  const innerBottom = bottom - deep - u * 0.8
  const afterTitle = titleBlock(
    foil,
    book,
    cx,
    innerTop,
    innerWidth,
    (innerBottom - innerTop) * 0.52,
    u,
    {
      maxSize: u * 2.2,
    },
  )
  const authorTop = authorBlock(foil, book, rebbe, cx, innerBottom - u * 1.1, innerWidth, u)

  // The middle of the panel: a rosette if there is room for one.
  const room = authorTop - afterTitle
  if (volumeBlock(foil, book, cx, afterTitle, authorTop, innerWidth, u)) {
    // The volume's name stands there instead.
  } else if (room > u * 2.6) {
    const radius = Math.min(u * 1.5, room * 0.3)
    rosette(foil, cx, (afterTitle + authorTop) / 2, radius, 12, hair * 0.8)
    foil.save()
    foil.lineWidth = hair * 0.7
    foil.beginPath()
    foil.arc(cx, (afterTitle + authorTop) / 2, radius * 1.22, 0, Math.PI * 2)
    foil.stroke()
    foil.restore()
  }

  const line = imprint(book)
  if (line) {
    const size = fitTracked(foil, line, latinFont(600), innerWidth, u * 0.32, 0.24)
    foil.font = latinFont(600)(size)
    foil.textBaseline = "alphabetic"
    drawTracked(foil, line, cx, innerBottom + size * 0.2, size * 0.24)
  }

  blind.save()
  blind.lineWidth = hair
  blind.strokeRect(left - u * 0.4, top - u * 0.4, right - left + u * 0.8, bottom - top + u * 0.8)
  blind.restore()
}

/** The twentieth-century sets: one fine frame, a large title, the mark. */
function paintModern(surface, book, rebbe, field, u) {
  const { foil, blind } = surface
  const hair = Math.max(1.2, u * 0.036)
  const { left, right, top, bottom, cx } = field

  foil.save()
  foil.lineWidth = hair
  foil.strokeRect(left, top, right - left, bottom - top)
  foil.restore()

  const innerWidth = field.width - u * 2.4
  const titleTop = top + field.height * 0.16
  const after = titleBlock(foil, book, cx, titleTop, innerWidth, field.height * 0.46, u, {
    maxSize: u * 2.7,
  })

  const ruleY = top + field.height * 0.69
  volumeBlock(foil, book, cx, after, ruleY - u * 0.7, innerWidth, u)
  rule(foil, left + u * 1.2, right - u * 1.2, ruleY, hair)
  authorBlock(foil, book, rebbe, cx, bottom - u * 2.5, innerWidth, u)
  generationMark(foil, cx, bottom - u * 1.25, u * 0.52, book.rebbe, hair)

  const line = imprint(book)
  if (line) {
    const size = fitTracked(foil, line, latinFont(600), innerWidth, u * 0.3, 0.24)
    foil.font = latinFont(600)(size)
    foil.textBaseline = "alphabetic"
    drawTracked(foil, line, cx, ruleY - u * 0.32, size * 0.24)
  }

  blind.save()
  blind.lineWidth = hair * 1.4
  blind.strokeRect(
    left + u * 0.42,
    top + u * 0.42,
    right - left - u * 0.84,
    bottom - top - u * 0.84,
  )
  blind.restore()
}

/** A printed paper wrapper, as a tract leaves the press. */
function paintWrapper(surface, book, rebbe, field, u, binding) {
  const { foil } = surface
  const hair = Math.max(1.1, u * 0.034)
  const { left, right, top, bottom, cx } = field

  // A typographic border of small units.
  const unit = u * 0.34
  const across = Math.max(4, Math.round((right - left) / unit))
  const down = Math.max(4, Math.round((bottom - top) / unit))
  const stepX = (right - left) / across
  const stepY = (bottom - top) / down
  for (let i = 0; i <= across; i++) {
    diamond(foil, left + i * stepX, top, unit * 0.3)
    diamond(foil, left + i * stepX, bottom, unit * 0.3)
  }
  for (let j = 1; j < down; j++) {
    diamond(foil, left, top + j * stepY, unit * 0.3)
    diamond(foil, right, top + j * stepY, unit * 0.3)
  }
  foil.save()
  foil.lineWidth = hair
  const inset = u * 0.42
  foil.strokeRect(left + inset, top + inset, right - left - inset * 2, bottom - top - inset * 2)
  foil.restore()

  const innerWidth = field.width - u * 2.6
  const titleTop = top + field.height * 0.14
  const after = titleBlock(foil, book, cx, titleTop, innerWidth, field.height * 0.5, u, {
    maxSize: u * 2.1,
    weight: 700,
  })
  const authorTop = authorBlock(foil, book, rebbe, cx, bottom - u * 2.2, innerWidth, u)
  if (authorTop - after > u * 1.6) {
    ornament(foil, binding.ornament, cx, (after + authorTop) / 2, u * 0.42, hair)
  }
  const line = imprint(book)
  if (line) {
    const size = fitTracked(foil, line, latinFont(600), innerWidth, u * 0.3, 0.24)
    foil.font = latinFont(600)(size)
    foil.textBaseline = "alphabetic"
    drawTracked(foil, line, cx, bottom - u * 1.05, size * 0.24)
  }
}

/** An English edition: the title set left, large, in Latin type. */
function paintEnglish(surface, book, rebbe, field, u) {
  const { foil } = surface
  const hair = Math.max(1.2, u * 0.036)
  const { left, right, top, bottom } = field
  const x = left + u * 0.2
  const width = field.width - u * 0.4

  rule(foil, x, right - u * 0.2, top + u * 0.2, hair * 2.4)
  const fit = fitLines(foil, book.title || "", latinFont(600), {
    width,
    height: field.height * 0.4,
    maxSize: u * 2.5,
    maxLines: 4,
    leading: 1.0,
  })
  foil.save()
  foil.font = latinFont(600)(fit.size)
  foil.textAlign = "left"
  foil.textBaseline = "alphabetic"
  let y = top + u * 1.2 + fit.size * 0.8
  for (const line of fit.lines) {
    foil.fillText(line, x, y)
    y += fit.size * 1.0
  }
  foil.restore()

  if (book.hebrew) {
    foil.save()
    const size = Math.min(u * 0.95, width / 8)
    foil.font = hebrewFont(700)(size)
    foil.textAlign = "left"
    foil.direction = "rtl"
    foil.textBaseline = "alphabetic"
    foil.fillText(book.hebrew, x, y + size * 0.5)
    foil.restore()
    y += size * 1.5
  }
  if (book.gloss && book.gloss.toLowerCase() !== (book.title || "").toLowerCase()) {
    const glossFit = fitLines(foil, book.gloss, latinFont(500, true), {
      width: width * 0.9,
      height: u * 2,
      maxSize: u * 0.62,
      maxLines: 3,
      leading: 1.14,
    })
    foil.save()
    foil.font = latinFont(500, true)(glossFit.size)
    foil.textAlign = "left"
    foil.textBaseline = "alphabetic"
    let glossY = y + glossFit.size * 0.6
    for (const line of glossFit.lines) {
      foil.fillText(line, x, glossY)
      glossY += glossFit.size * 1.14
    }
    foil.restore()
  }

  rule(foil, x, right - u * 0.2, bottom - u * 2.3, hair)
  const author = authorOf(book, rebbe).latin.toUpperCase()
  if (author) {
    const size = fitTracked(foil, author, latinFont(600), width - u * 2, u * 0.34, 0.2)
    foil.font = latinFont(600)(size)
    foil.textBaseline = "alphabetic"
    drawTracked(foil, author, x, bottom - u * 1.5, size * 0.2, "left")
  }
  const line = imprint(book)
  if (line) {
    const size = fitTracked(foil, line, latinFont(600), width - u * 2, u * 0.28, 0.22)
    foil.font = latinFont(600)(size)
    foil.textBaseline = "alphabetic"
    drawTracked(foil, line, x, bottom - u * 0.8, size * 0.22, "left")
  }
  generationMark(foil, right - u * 0.95, bottom - u * 1.15, u * 0.62, book.rebbe, hair)
}
