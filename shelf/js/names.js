// The names in the hall: whose bay it is, cut into the stone over each arch and engraved on
// the two brass plates of its case.
//
// The letters are drawn once on a sheet and laid over what the hall already shows there,
// darkening it, with a line of light along their lower edges as carving has.
import * as THREE from "./three.js"
import { FONT_HEBREW } from "./bookart.js"
import { DOORS, TURN } from "./hallmaterials.js"

const LATIN = '"EB Garamond", Georgia, serif'
const WIDE = 2048

// Where each inscription lies on a side, in metres: half its width, its foot and its head, and
// how far out; then how many dots of the sheet go to a metre.
const PLACES = {
  stone: { half: 2.86, foot: 5.35, head: 5.93, out: 8.564, dots: WIDE / 5.72 },
  gable: { half: 0.5, foot: 2.935, head: 3.125, out: 11.334, dots: 640 },
  plate: { half: 0.45, foot: 2.005, head: 2.195, out: 11.354, dots: 1100 },
}

/** Write one line round a point, spaced out, no wider than `room`. Returns the size used. */
function line(ctx, text, x, y, { size, font, spacing = 0, room = Infinity }) {
  const set = (s) => {
    ctx.font = font(s)
    ctx.letterSpacing = `${(spacing * s).toFixed(2)}px`
    return ctx.measureText(text).width - spacing * s
  }
  const wide = set(size)
  if (wide > room) set((size *= room / wide))
  // The space after the last letter would push the line off its middle.
  ctx.fillText(text, x + (spacing * size) / 2, y)
  return size
}

const latin = (weight) => (size) => `${weight} ${size}px ${LATIN}`
const hebrew = (weight) => (size) => `${weight} ${size}px ${FONT_HEBREW}`

/** One size for all the names over the arches: the largest at which the longest still fits. */
function commonSize(ctx, words, size, spacing, room) {
  ctx.font = latin(600)(size)
  ctx.letterSpacing = `${spacing * size}px`
  const widest = Math.max(...words.map((word) => ctx.measureText(word).width - spacing * size))
  return size * Math.min(1, room / widest)
}

/** Draw every name on one sheet. Returns the canvas and where on it each one lies. */
function draw(rebbes) {
  const canvas = document.createElement("canvas")
  const size = (kind) => {
    const p = PLACES[kind]
    return [Math.floor(p.half * 2 * p.dots), Math.ceil((p.head - p.foot) * p.dots)]
  }
  const places = []
  let x = 0
  let y = 0
  let high = 0
  for (const kind of Object.keys(PLACES)) {
    const [w, h] = size(kind)
    rebbes.forEach((rebbe, side) => {
      if (x + w > WIDE) {
        x = 0
        y += high + 4
        high = 0
      }
      places.push({ kind, side, x, y, w, h })
      x += w + 4
      high = Math.max(high, h)
    })
  }
  canvas.width = WIDE
  canvas.height = y + high
  const ctx = canvas.getContext("2d", { alpha: false })
  ctx.fillStyle = "#000"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = "#fff"
  ctx.textAlign = "center"
  ctx.textBaseline = "alphabetic"
  const names = rebbes.map((rebbe) => rebbe.name.toUpperCase())
  const stone = commonSize(ctx, names, 158, 0.12, WIDE * 0.93)
  for (const { kind, side, x: left, y: top, w, h } of places) {
    const rebbe = rebbes[side]
    const middle = left + w / 2
    if (kind === "stone") {
      ctx.direction = "ltr"
      line(ctx, names[side], middle, top + h / 2 + stone * 0.325, {
        size: stone,
        font: latin(600),
        spacing: 0.12,
      })
    } else if (kind === "gable") {
      ctx.direction = "rtl"
      line(ctx, rebbe.hebrewShort, middle, top + h * 0.71, {
        size: h * 0.78,
        font: hebrew(500),
        spacing: 0.02,
        room: w * 0.86,
      })
      ctx.direction = "ltr"
    } else {
      line(ctx, rebbe.fullName, middle, top + h * 0.47, {
        size: h * 0.31,
        font: latin(600),
        spacing: 0.015,
        room: w * 0.92,
      })
      line(ctx, rebbe.life, middle, top + h * 0.8, {
        size: h * 0.235,
        font: latin(500),
        spacing: 0.08,
      })
    }
  }
  return { canvas, places }
}

export class Names {
  constructor(hall, rebbes) {
    this.hall = hall
    this.rebbes = rebbes
    this.mesh = null
  }

  /** Cut the letters, once their faces are here; and again if one came late. */
  carve() {
    const { canvas, places } = draw(this.rebbes)
    const position = []
    const uv = []
    const look = [] // the side it is on, whether it is on brass, and whether it is on the door
    const index = []
    for (const { kind, side, x, y, w, h } of places) {
      const { half, foot, head, out } = PLACES[kind]
      const base = position.length / 3
      for (const [px, py] of [
        [-half, foot],
        [half, foot],
        [half, head],
        [-half, head],
      ]) {
        position.push(px, py, -out)
      }
      const [u0, u1] = [x / canvas.width, (x + w) / canvas.width]
      const [v0, v1] = [1 - (y + h) / canvas.height, 1 - y / canvas.height]
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
      for (let i = 0; i < 4; i++)
        look.push(side, kind === "stone" ? 0 : 1, kind === "plate" ? 1 : 0)
      index.push(base, base + 1, base + 2, base, base + 2, base + 3)
    }
    if (this.mesh) {
      this.mesh.material.uniforms.letters.value.dispose()
      this.mesh.geometry.dispose()
      this.mesh.material.dispose()
      this.mesh.removeFromParent()
    }
    const texture = new THREE.CanvasTexture(canvas)
    texture.format = THREE.RedFormat
    texture.colorSpace = THREE.NoColorSpace
    texture.anisotropy = Math.min(8, this.hall.renderer.capabilities.getMaxAnisotropy())
    const geometry = new THREE.BufferGeometry()
    const put = (name, list, size) =>
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(list), size))
    put("position", position, 3)
    put("uv", uv, 2)
    put("look", look, 3)
    geometry.setIndex(index)
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        name: "names",
        uniforms: {
          letters: { value: texture },
          texel: { value: 1 / canvas.height },
          doors: this.hall.shared.doors,
        },
        vertexShader: /* glsl */ `
          ${DOORS}
          attribute vec3 look;
          varying vec2 vAt;
          varying float vTone;
          void main() {
            vAt = uv;
            vTone = look.y;
            vec3 p = look.z > 0.5 ? withDoor(position, look.x) : position;
            float c = cos(look.x * ${TURN.toFixed(9)});
            float s = sin(look.x * ${TURN.toFixed(9)});
            p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        // What is behind is multiplied by twice this: a half leaves it as it is.
        fragmentShader: /* glsl */ `
          uniform sampler2D letters;
          uniform float texel;
          varying vec2 vAt;
          varying float vTone;
          void main() {
            float ink = texture2D(letters, vAt).r;
            float step_ = max(texel * 1.6, fwidth(vAt.y) * 0.8);
            float above = texture2D(letters, vAt + vec2(0.0, step_)).r;
            float lit = clamp(above - ink, 0.0, 1.0);
            vec3 tint = mix(vec3(0.46, 0.33, 0.16), vec3(0.20, 0.13, 0.07), vTone);
            vec3 colour = mix(vec3(1.0), tint, ink) * (1.0 + lit * mix(0.32, 0.5, vTone));
            gl_FragColor = vec4(colour * 0.5, 1.0);
          }`,
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.SrcColorFactor,
        depthWrite: false,
        transparent: true,
        toneMapped: false,
      }),
    )
    this.mesh.name = "names"
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.mesh.renderOrder = 5
    this.hall.house.add(this.mesh)
    // Once it is on the graphics card, the drawing itself is not needed.
    texture.onUpdate = () => {
      texture.onUpdate = null
      canvas.width = canvas.height = 0
    }
  }
}
