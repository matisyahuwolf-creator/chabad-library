// The letters that gather over the stage of a secret room: some thousands of them, which fly
// together into one shape after another, or stand in lines as words.
//
// The shapes themselves are in forms.js. A shape says where every letter belongs at this moment,
// in a frame of its own: x to the right and y up as the visitor sees it, z toward them. Here
// each letter is carried from wherever it was to where it belongs now, and all are drawn at
// once, a second time upside down in the polished top of the stage.
import { FONT_HEBREW } from "./bookart.js"
import * as THREE from "./three.js"
import { clamp, damp, lerp, seededRandom } from "./util.js"
import { HEART } from "./walk.js"

const EACH = 12 // numbers for a letter: x y z size, r g b a, glyph turn solid stretch
const LARGE = [1.5, 1.95] // how much larger a shape's letters are than it asks for: light, ink
const CELL = 128 // pixels of a letter's place on the sheet
const TYPE = 88 // and the size of its type there
const ACROSS = 8
export const GLOW = 0 // three signs that are not letters: a soft round light,
export const BEAM = 1 // a soft line,
export const DOT = 2 // and a disc
const FIRST = 3
const PLAIN = "אבגדהוזחטיכלמנסעפצקרשתךםןףץ"
const MARKS = " ,.״׳…–—-:·!?()[]«»„“0123456789"
export const LAST = FIRST + PLAIN.length // past the last plain letter

const STAGE = 0.08 // the top of the stage, over the floor
const DISC = 1.375 // and half its width

/** Text as the signs it is written with: a letter and the points under it are one. */
const signs = (text) => text.match(/\P{M}\p{M}*/gu) ?? []

/** A sheet with every letter on it, and how wide each of them runs. */
class Sheet {
  constructor() {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = CELL * ACROSS
    this.canvas = canvas
    this.places = new Map()
    this.wide = [0, 0, 0]
    this.pen = canvas.getContext("2d")
    this.texture = new THREE.CanvasTexture(canvas)
    this.texture.format = THREE.RedFormat
    this.texture.generateMipmaps = true
    this.texture.minFilter = THREE.LinearMipmapLinearFilter
    this.texture.flipY = false
    this.texture.colorSpace = THREE.NoColorSpace
    this.texture.anisotropy = 4
    this.stamp([...PLAIN, ...MARKS])
  }

  /** The middle of a cell. */
  static at(n) {
    return [((n % ACROSS) + 0.5) * CELL, (Math.floor(n / ACROSS) + 0.5) * CELL]
  }

  /** Write the letters, all of them again: their typeface may only now have come. */
  stamp(list) {
    const { pen, canvas } = this
    pen.globalCompositeOperation = "source-over"
    pen.fillStyle = "#000"
    pen.fillRect(0, 0, canvas.width, canvas.height)
    pen.globalCompositeOperation = "lighter"
    const half = CELL / 2
    const [gx, gy] = Sheet.at(GLOW)
    const round = pen.createRadialGradient(gx, gy, 0, gx, gy, half - 4)
    for (let i = 0; i <= 12; i++) {
      const r = i / 12
      const v = Math.round(255 * (0.35 * (1 - r) ** 2 + 0.65 * (1 - r) ** 5))
      round.addColorStop(r, `rgb(${v}, ${v}, ${v})`)
    }
    pen.fillStyle = round
    pen.fillRect(gx - half, gy - half, CELL, CELL)
    const [bx, by] = Sheet.at(BEAM)
    for (let y = -40; y <= 40; y++) {
      const v = Math.round(255 * Math.exp(-((y / 15) ** 2)))
      const line = pen.createLinearGradient(bx - half + 4, 0, bx + half - 4, 0)
      line.addColorStop(0, "#000")
      line.addColorStop(0.2, `rgb(${v}, ${v}, ${v})`)
      line.addColorStop(0.8, `rgb(${v}, ${v}, ${v})`)
      line.addColorStop(1, "#000")
      pen.fillStyle = line
      pen.fillRect(bx - half, by + y, CELL, 1)
    }
    const [dx, dy] = Sheet.at(DOT)
    pen.fillStyle = "#fff"
    pen.beginPath()
    pen.arc(dx, dy, 44, 0, Math.PI * 2)
    pen.fill()
    pen.font = `500 ${TYPE}px ${FONT_HEBREW}`
    pen.textAlign = "center"
    pen.textBaseline = "alphabetic"
    pen.direction = "rtl"
    for (const sign of list) this.write(sign)
    this.texture.needsUpdate = true
  }

  write(sign) {
    const { pen, places, wide } = this
    if (!places.has(sign)) {
      if (places.size + FIRST >= ACROSS * ACROSS) return
      places.set(sign, places.size + FIRST)
    }
    const n = places.get(sign)
    const [x, y] = Sheet.at(n)
    pen.save()
    pen.beginPath()
    pen.rect(x - CELL / 2, y - CELL / 2, CELL, CELL)
    pen.clip()
    // The letters stand on a line a little over the foot of the cell, with room for tails.
    pen.fillText(sign, x, y + TYPE * 0.27)
    pen.restore()
    wide[n] = pen.measureText(sign).width / TYPE
  }

  /** Where a sign is on the sheet; one that is not there yet is written now. */
  of(sign) {
    if (!this.places.has(sign)) {
      this.pen.globalCompositeOperation = "lighter"
      this.write(sign)
      this.texture.needsUpdate = true
    }
    return this.places.get(sign) ?? GLOW
  }

  again() {
    this.stamp([...this.places.keys()])
  }
}

/** What a shape writes with: `put` says where a letter belongs and how it looks there. */
export class Pen {
  constructor(count) {
    this.count = count
    this.to = new Float32Array(count * EACH)
    const rand = seededRandom(0x1e77e5)
    this.dice = new Float32Array(count * 4) // four numbers from 0 to 1 that stay with a letter
    for (let i = 0; i < this.dice.length; i++) this.dice[i] = rand()
    this.words = Uint8Array.from({ length: 64 }, () => FIRST + Math.floor(rand() * PLAIN.length))
    this.solid = 0
    this.large = LARGE[0]
    this.time = 0
  }

  put(i, x, y, z, size, tone, alpha, glyph, turn = 0, solid = this.solid, stretch = 1) {
    const { to } = this
    const o = i * EACH
    to[o] = x
    to[o + 1] = y
    to[o + 2] = z
    to[o + 3] = glyph === undefined ? size * this.large : size
    to[o + 4] = tone[0]
    to[o + 5] = tone[1]
    to[o + 6] = tone[2]
    to[o + 7] = alpha
    to[o + 8] = glyph ?? this.words[i % this.words.length]
    to[o + 9] = turn
    to[o + 10] = solid
    to[o + 11] = stretch
  }

  /** The letters a shape has no use for: from `from` on they drift far apart, hardly seen. */
  dust(from, tone, alpha = 0.16) {
    const { dice, time, count } = this
    for (let i = from; i < count; i++) {
      const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
      const w = a * 6.283 + time * (0.02 + 0.03 * d)
      const r = 0.5 + 1.15 * Math.sqrt(b)
      const y = -1.35 + 2.9 * ((c + time * (0.004 + 0.008 * a)) % 1)
      const fade = Math.min(1, (y + 1.35) * 4, (1.55 - y) * 4)
      const x = Math.cos(w) * r
      this.put(i, x, y, Math.sin(w) * r, 0.022 + 0.014 * d, tone, alpha * fade, undefined, d * 6)
    }
  }
}

const VERTEX = /* glsl */ `
attribute vec4 iPlace;
attribute vec4 iTone;
attribute vec4 iForm;
uniform vec3 eyeAt;
uniform float time;
varying vec2 vAt;
varying vec4 vTone;
varying float vSolid;
varying vec2 vOn;
void main() {
  vec3 place = iPlace.xyz;
#ifdef MIRROR
  place.y = ${(2 * STAGE).toFixed(3)} - place.y;
#endif
  vec4 middle = modelViewMatrix * vec4(place, 1.0);
  float c = cos(iForm.y);
  float s = sin(iForm.y);
  vec2 q = position.xy * vec2(iForm.w, 1.0) * iPlace.w * ${((CELL / TYPE) * 0.5).toFixed(4)};
  q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
#ifdef MIRROR
  q.y = -q.y;
#endif
  vec4 seen = middle + vec4(q, 0.0, 0.0);
  vOn = vec2(0.0);
#ifdef MIRROR
  // Laid on the top of the stage where the look at it goes through, so that whatever stands
  // before the stage covers it.
  vec3 up = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  vec3 on = (modelViewMatrix * vec4(0.0, ${(STAGE + 0.004).toFixed(3)}, 0.0, 1.0)).xyz;
  float t = dot(on, up) / dot(seen.xyz, up);
  seen.xyz *= t;
  vOn = (transpose(mat3(modelViewMatrix)) * (seen.xyz - modelViewMatrix[3].xyz)).xz;
  if (place.y > ${STAGE.toFixed(2)} || t < 0.0) seen = vec4(2.0, 2.0, 2.0, 0.0);
#endif
  float n = floor(iForm.x + 0.5);
  vec2 cell = vec2(mod(n, ${ACROSS.toFixed(1)}), floor(n / ${ACROSS.toFixed(1)}));
  vAt = (cell + vec2(0.5) + position.xy * vec2(0.5, -0.5) * 0.985) / ${ACROSS.toFixed(1)};
  vTone = iTone;
  vSolid = iForm.z;
  gl_Position = projectionMatrix * seen;
}
`

const FRAGMENT = /* glsl */ `
uniform sampler2D sheet;
uniform float power;
varying vec2 vAt;
varying vec4 vTone;
varying float vSolid;
varying vec2 vOn;
void main() {
  if (vTone.a < 0.004) discard;
  float ink = texture2D(sheet, vAt).r;
  // The same letter out of focus, for the light round it.
  float glow = texture2D(sheet, vAt, 3.2).r;
  float a = clamp(ink + glow * 0.55 * (1.0 - vSolid), 0.0, 1.0) * vTone.a * power;
#ifdef MIRROR
  a *= 1.0 - smoothstep(${(DISC - 0.03).toFixed(3)}, ${DISC.toFixed(3)}, length(vOn));
#endif
  if (a < 0.003) discard;
  vec3 colour = vTone.rgb * (1.0 + 0.55 * (1.0 - vSolid) * ink);
  gl_FragColor = vec4(min(colour, 1.6), 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * mix(0.30, 1.0, vSolid));
}
`

/** How a letter gets under way and comes to rest. */
const glide = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (t * 6 - 15) + 10))

export class Letters {
  /** `count` is how many there are; the room they are in is given to `enter`. */
  constructor(count) {
    this.count = count
    this.sheet = new Sheet()
    this.pen = new Pen(count)
    this.now = new Float32Array(count * EACH) // as they are drawn
    this.was = new Float32Array(count * EACH) // as they were when they last set out
    this.start = new Float32Array(count) // when each sets out, and how long it takes
    this.lasts = new Float32Array(count)
    this.via = new Uint8Array(count) // 1 for a letter that comes out of a book on the way
    this.source = null
    this.time = 0
    this.settled = 0 // when the last of them has arrived
    this.form = null
    this.frame = { x: 0, y: HEART, z: 0, turn: 0 }
    this.level = 0 // how brightly they light the room, and in what colour
    this.colour = [1, 0.8, 0.5]
    this.dim = 1
    this.room = null

    const geometry = new THREE.InstancedBufferGeometry()
    const corners = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0])
    geometry.setAttribute("position", new THREE.BufferAttribute(corners, 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    this.buffer = new THREE.InstancedInterleavedBuffer(this.now, EACH, 1)
    this.buffer.setUsage(THREE.DynamicDrawUsage)
    const part = (name, at) =>
      geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, at))
    part("iPlace", 0)
    part("iTone", 4)
    part("iForm", 8)
    geometry.instanceCount = count
    this.group = new THREE.Group()
    this.group.name = "letters"
    this.group.matrixAutoUpdate = false
    const make = (mirror) => {
      const uniforms = { sheet: { value: this.sheet.texture }, power: { value: mirror ? 0.3 : 1 } }
      const material = new THREE.ShaderMaterial({
        name: mirror ? "letters in the stage" : "letters",
        uniforms,
        defines: mirror ? { MIRROR: 1 } : {},
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.frustumCulled = false
      mesh.matrixAutoUpdate = false
      mesh.renderOrder = mirror ? 7 : 8
      this.group.add(mesh)
      return mesh
    }
    this.mirror = make(true)
    this.mesh = make(false)
  }

  /** The letters a text is written with, spaces and marks left out. */
  lettersOf(text) {
    const list = signs(text)
      .map((sign) => sign[0])
      .filter((letter) => PLAIN.includes(letter))
      .map((letter) => this.sheet.of(letter))
    return list.length ? Uint8Array.from(list) : this.pen.words
  }

  /**
   * Set a text in lines no wider than `wide` ems, from right to left. Returns the signs with
   * their places, in ems from the middle of the block, and how wide and how high it is.
   */
  set(text, wide) {
    const { sheet } = this
    const width = (word) => signs(word).reduce((sum, s) => sum + (sheet.wide[sheet.of(s)] ?? 0), 0)
    const space = sheet.wide[sheet.of(" ")] || 0.25
    const lines = [[]]
    let long = 0
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const w = width(word)
      if (long && long + space + w > wide) {
        lines.push([])
        long = 0
      }
      lines[lines.length - 1].push(word)
      long += (long ? space : 0) + w
    }
    // A last line of one short word would hang alone: take one down to it.
    const [last, before] = [lines[lines.length - 1], lines[lines.length - 2]]
    if (before?.length > 2 && last.length === 1) last.unshift(before.pop())
    const placed = []
    const lead = 1.28
    let widest = 0
    lines.forEach((words, row) => {
      const line = words.join(" ")
      const w = width(line)
      widest = Math.max(widest, w)
      let x = w / 2
      for (const sign of signs(line)) {
        const n = sheet.of(sign)
        const own = sheet.wide[n] ?? 0
        if (sign !== " ") {
          placed.push({ glyph: n, x: x - own / 2, y: ((lines.length - 1) / 2 - row) * lead, row })
        }
        x -= own
      }
    })
    return { placed, wide: widest, high: lines.length * lead, rows: lines.length }
  }

  /** Belong to a room from now on, or to none. The letters begin scattered in its air. */
  enter(room) {
    if (this.room === room) return
    this.group.removeFromParent()
    this.room = room
    this.form = null
    if (!room) return
    room.group.add(this.group)
    this.group.matrix.identity()
    this.group.updateMatrixWorld(true)
    const { letters, tones } = room.look
    this.mirror.material.uniforms.power.value = letters.mirror
    this.pen.solid = letters.ink
    this.pen.large = lerp(...LARGE, letters.ink)
    this.frame = { x: 0, y: HEART, z: 0, turn: 0 }
    this.pen.dust(0, tones.main, 0)
    this.now.set(this.pen.to)
    for (let i = 0; i < this.count; i++) {
      this.now[i * EACH + 1] += HEART
      this.now[i * EACH + 7] = 0
    }
    this.level = 0
    this.dim = 1
  }

  /**
   * Gather into another shape. `frame` is where it stands and which way it faces; some of the
   * letters rise out of a book lying at `source`, [x, y, z] in the room.
   */
  show(form, { frame, source = null, words = null, hurry = 1 } = {}) {
    const { count, pen } = this
    this.form = form
    if (words) pen.words = words
    if (frame) this.frame = { x: 0, y: HEART, z: 0, turn: 0, ...frame }
    this.was.set(this.now)
    this.source = source
    let last = 0
    for (let i = 0; i < count; i++) {
      const [a, b, c] = [pen.dice[i * 4 + 1], pen.dice[i * 4 + 2], pen.dice[i * 4 + 3]]
      const via = source && a < 0.42 ? 1 : 0
      this.via[i] = via
      this.start[i] = this.time + (0.05 + b * 0.75 + via * a * 1.1) * hurry
      this.lasts[i] = (1.05 + c * 0.7 + via * 0.5) * hurry
      last = Math.max(last, this.start[i] + this.lasts[i])
    }
    this.settled = last
  }

  /** Be there at once, for whoever would rather not see things fly. */
  settle() {
    this.settled = this.time
    this.start.fill(-9)
    this.lasts.fill(0.001)
  }

  get gathering() {
    return this.time < this.settled
  }

  /** Go on by `dt` seconds. `hand` is what the visitor does (forms.js). */
  update(dt, hand) {
    if (!this.room || !this.form) return false
    this.time += dt
    const { form, pen, now, was, frame, time, start, lasts, via, source, count } = this
    pen.time = time
    form.update(dt, hand, time)
    form.place(pen)
    const { to, dice } = pen
    const c = Math.cos(frame.turn)
    const s = Math.sin(frame.turn)
    const moving = time < this.settled
    for (let i = 0; i < count; i++) {
      const o = i * EACH
      const [px, pz] = [to[o], to[o + 2]]
      let x = frame.x + px * c + pz * s
      let y = frame.y + to[o + 1]
      let z = frame.z - px * s + pz * c
      const t = moving ? (time - start[i]) / lasts[i] : 1
      if (t >= 1) {
        now[o] = x
        now[o + 1] = y
        now[o + 2] = z
        for (let k = 3; k < EACH; k++) now[o + k] = to[o + k]
        continue
      }
      let from = 0
      let p = glide(t)
      let [ax, ay, az] = [was[o], was[o + 1], was[o + 2]]
      if (via[i]) {
        // First it fades where it was, then it rises out of the book.
        from = 0.28
        if (t < from) {
          now[o + 7] = was[o + 7] * (1 - clamp(t / from, 0, 1))
          continue
        }
        p = glide((t - from) / (1 - from))
        ;[ax, ay, az] = source
        ax += (dice[i * 4] - 0.5) * 0.3
        az += (dice[i * 4 + 2] - 0.5) * 0.3
      } else if (t <= 0) continue
      // On the way it swings out and up a little, each by a way of its own.
      const swing = Math.sin(p * Math.PI)
      const turn = dice[i * 4] * 6.283
      const wide = 0.1 + 0.3 * dice[i * 4 + 3]
      x = ax + (x - ax) * p + Math.cos(turn) * wide * swing
      y = ay + (y - ay) * p + (0.12 + 0.3 * dice[i * 4 + 1]) * swing
      z = az + (z - az) * p + Math.sin(turn) * wide * swing
      now[o] = x
      now[o + 1] = y
      now[o + 2] = z
      const born = via[i] ? 0 : was[o + 7]
      const size = via[i] ? 0.02 : was[o + 3]
      now[o + 3] = size + (to[o + 3] - size) * p
      for (let k = 4; k < 7; k++) {
        now[o + k] = via[i] ? to[o + k] : was[o + k] + (to[o + k] - was[o + k]) * p
      }
      now[o + 7] = born + (to[o + 7] - born) * p
      now[o + 8] = p > 0.5 ? to[o + 8] : was[o + 8]
      now[o + 9] = was[o + 9] + (to[o + 9] - was[o + 9]) * p + swing * (dice[i * 4] - 0.5) * 3
      now[o + 10] = was[o + 10] + (to[o + 10] - was[o + 10]) * p
      now[o + 11] = was[o + 11] + (to[o + 11] - was[o + 11]) * p
    }
    this.buffer.needsUpdate = true
    // How the shape lights the room, softened, so that nothing jumps from one to the next.
    this.level = damp(this.level, form.level ?? 0.6, 5, dt)
    this.dim = damp(this.dim, form.dim ?? 1, 3.2, dt)
    const goal = form.colour ?? this.room.look.tones.main
    for (let k = 0; k < 3; k++) this.colour[k] = damp(this.colour[k], goal[k], 4, dt)
    const { colour, level, dim } = this
    this.room.shine({ colour, level, dim, realm: form.realm, frame }, dt)
    return true
  }
}
