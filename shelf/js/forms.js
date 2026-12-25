// The shapes the letters take over the stage of a secret room (letters.js): one for each of the
// ideas a Rebbe's room is about, and his name for whoever only looks round.
//
// A shape is made from a kit: the pen it writes with, the colours of its room (`main`, `second`,
// `third`, `pale`, `deep`), `ink` (0 where letters glow, 1 where they stand like ink before a
// bright wall) and `feel`, which taps the visitor's finger. It gives back
//
//   update(dt, hand, time)   go on by so many seconds
//   place(pen)               say where every letter belongs just now
//   level, colour, dim       how it lights the room, and how much of the room's own light is left
//
// Its frame has x to the right, y up and z toward the visitor, in metres; the origin is the
// heart of the room, about eye level. `hand` is what the visitor does in the plane z = 0: whether
// a finger is `on` and for how long (`held`), where (`x`, `y`), how far it has just moved (`dx`,
// `dy`), and `tap` for the one moment of a tap.
import { FONT_HEBREW } from "./bookart.js"
import { DOT, GLOW } from "./letters.js"
import { clamp, damp, lerp, seededRandom, smoothstep } from "./util.js"

const TAU = Math.PI * 2
const FLOOR = -1.45 // the top of the stage
const WHITE = [1, 0.97, 0.88]
const FIRE = {
  core: [1, 0.9, 0.62],
  body: [1, 0.6, 0.16],
  edge: [0.95, 0.26, 0.05],
  foot: [0.2, 0.36, 1],
}

/** Share the letters out: 0.3 and 0.5 of a thousand end at 300 and at 800. */
function share(n, ...parts) {
  let sum = 0
  return parts.map((part) => Math.round((sum += part) * n))
}
const spare = [0, 0, 0]
/** A colour between two; the result is only good until the next one is asked for. */
function blend(a, b, t) {
  const k = clamp(t, 0, 1)
  for (let i = 0; i < 3; i++) spare[i] = a[i] + (b[i] - a[i]) * k
  return spare
}
const soft = (t) => smoothstep(0, 1, t)
const fract = (v) => v - Math.floor(v)

/** Points spread evenly over a ball. */
function ball(n) {
  const out = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n
    const r = Math.sqrt(1 - y * y)
    const a = i * 2.399963
    out.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3)
  }
  return out
}

/**
 * The places of `n` letters that together make a large word or letter: x and y each, the
 * middle at 0 and the height of a letter about 1. `wide` is how wide it came out.
 */
function drawn(text, n, weight = 600) {
  const size = 150
  const canvas = document.createElement("canvas")
  const pen = canvas.getContext("2d", { willReadFrequently: true })
  const font = `${weight} ${size}px ${FONT_HEBREW}`
  pen.font = font
  const long = Math.ceil(pen.measureText(text).width) + 40
  canvas.width = long
  canvas.height = size * 1.7
  pen.font = font
  pen.direction = "rtl"
  pen.textAlign = "center"
  pen.textBaseline = "alphabetic"
  pen.fillStyle = "#fff"
  pen.fillText(text, long / 2, size * 1.12)
  const { data } = pen.getImageData(0, 0, long, canvas.height)
  const rand = seededRandom(text.length * 131 + n)
  // Every so many of the inked places one: evenly, but not in rows.
  const inked = []
  for (let y = 0; y < canvas.height; y += 2) {
    for (let x = 0; x < long; x += 2) if (data[(y * long + x) * 4 + 3] > 120) inked.push(x, y)
  }
  const count = inked.length / 2
  const out = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    const k = Math.min(count - 1, Math.floor(((i + rand()) / n) * count))
    out[i * 2] = (inked[k * 2] - long / 2 + rand() * 2) / size
    out[i * 2 + 1] = (size * 0.8 - inked[k * 2 + 1] + rand() * 2) / size
  }
  // So that any part of the letters is spread over the whole word.
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    for (const k of [0, 1]) {
      const held = out[i * 2 + k]
      out[i * 2 + k] = out[j * 2 + k]
      out[j * 2 + k] = held
    }
  }
  return { at: out, wide: (long - 40) / size }
}

/**
 * One letter of a flame that stands on (x, y): written with the pen. `lean` bends it to a side;
 * `high` and `wide` are its size, and `power` how strongly it burns.
 */
function burn(pen, i, { x, y, z = 0, high, wide, lean = 0, power = 1, pace = 1, size = 0.03 }) {
  const { dice, time } = pen
  const o = i * 4
  const h = fract(dice[o] + time * pace * (0.32 + 0.3 * dice[o + 1]))
  const q = Math.sqrt(dice[o + 2])
  const a = dice[o + 3] * TAU + h * 2
  const swell = Math.sin(Math.PI * h ** 0.58) * (1 - 0.3 * h) + 0.06
  const flick = Math.sin(time * 6.3 + h * 5 + x * 9) * 0.05 + Math.sin(time * 10.1 + h * 9) * 0.03
  const px = x + wide * swell * q * Math.cos(a) + lean * h ** 1.4 + flick * h * wide * 2
  const pz = z + wide * swell * q * Math.sin(a)
  const py = y + high * h - Math.abs(lean) * h * h * 0.3
  let tone = q < 0.5 ? blend(FIRE.core, FIRE.body, q * 2) : blend(FIRE.body, FIRE.edge, q * 2 - 1)
  if (h > 0.55) tone = blend([...tone], FIRE.edge, (h - 0.55) * 1.6)
  if (h < 0.14) tone = blend(FIRE.foot, [...tone], h / 0.14)
  const alpha = Math.min(1, h * 9) * (1 - h) ** 0.55 * power
  pen.put(i, px, py, pz, size * (1.15 - 0.55 * h), tone, alpha * 0.85, undefined, a * 0.3, 0)
}

/** A soft light, larger than a letter. */
const shine = (pen, i, x, y, z, size, tone, alpha) =>
  pen.put(i, x, y, z, size, tone, alpha, GLOW, 0, 0)

const near = (hand, x, y, r) => Math.hypot(hand.x - x, hand.y - y) < r

/* ------------------------------------------------------------------------ all rooms */

/** His name, large, out of the letters of what he taught. */
function name({ pen, tones, ink, text }) {
  const { count, dice } = pen
  const [body] = share(count, 0.86)
  const word = drawn(text, body)
  const scale = Math.min(0.62, 2.3 / word.wide)
  return {
    level: 0.75,
    colour: tones.main,
    update() {},
    place() {
      const t = pen.time
      for (let i = 0; i < body; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const x = word.at[i * 2] * scale
        const y = word.at[i * 2 + 1] * scale + 0.2
        // It breathes, as something written on moving air.
        const wave = Math.sin(x * 2.1 - t * 0.7) * 0.05 + Math.sin(x * 5 + t * 1.1 + a * 6) * 0.008
        const stray = b > 0.94 ? (b - 0.94) * 3 : 0
        pen.put(
          i,
          x + stray * Math.sin(t * 0.4 + a * 9),
          y + wave + stray * Math.cos(t * 0.5 + c * 9),
          (c - 0.5) * 0.07 + Math.sin(x * 1.7 + t * 0.5) * 0.06,
          0.02 + 0.012 * c,
          c > (ink ? 0.96 : 0.9) ? tones.second : (tones.name ?? tones.main),
          (ink ? 0.9 : 0.62) + 0.2 * Math.sin(t * 1.3 + a * 20),
          undefined,
          (a - 0.5) * 0.7,
        )
      }
      pen.dust(body, tones.main, ink ? 0.22 : 0.3)
    },
  }
}

/* --------------------------------------------------------------- 1: the Alter Rebbe */

/** Two lights contend for the town that stands on the stage. */
function city({ pen, tones }) {
  const { count, dice } = pen
  const [gold, ember, veil] = share(count, 0.4, 0.38, 0.14)
  const realm = { at: 0, power: 0 }
  const form = { level: 0.5, colour: [1, 0.72, 0.4], dim: 0.62, realm }
  /** One king's side: from the line between them (`front`) out to his own edge. */
  const side = (from, to, way, tone, front) => {
    const wide = way > 0 ? 1.28 - front : front + 1.28
    const middle = way > 0 ? (front + 1.28) / 2 : (front - 1.28) / 2
    const grown = clamp(0.55 + wide * 0.36, 0.6, 1.4)
    const crown = Math.min(from + 330, to)
    const t = pen.time
    for (let i = from; i < to; i++) {
      const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
      if (i < crown) {
        // A crown over his part of the town.
        const w = ((i - from) / (crown - from)) * TAU * 3 + t * 0.25 * way
        const band = (i - from) % 3
        const point = Math.abs(fract((w / TAU) * 7) - 0.5) * 2
        const y = band < 2 ? band * 0.035 : 0.05 + 0.13 * point
        const r = 0.2 * grown * (1 + (band === 2 ? point * 0.12 : 0))
        const high = 0.02 + 0.03 * Math.sin(t * 1.1 + way)
        pen.put(i, middle + Math.cos(w) * r, high + y * grown, Math.sin(w) * r, 0.03, tone, 0.95)
        continue
      }
      const u = fract(a + t * 0.02 * (1 + d))
      const x = front + way * wide * (0.02 + 0.98 * u ** 0.85)
      const reach = Math.sqrt(Math.max(0.02, 1.62 - x * x))
      const y = -0.92 + 0.34 * c * c + 0.06 * Math.sin(t * 0.9 + b * 9) + 0.05 * Math.sin(x * 4 + t)
      const fade = Math.min(1, u * 9, (1 - u) * 5)
      pen.put(i, x, y, (b - 0.5) * 2 * reach, 0.03 + 0.014 * d, tone, 0.72 * fade, undefined, d * 6)
    }
  }
  return Object.assign(form, {
    update(dt, hand, t) {
      const goal = hand.on
        ? clamp(hand.x, -1.12, 1.12)
        : 0.4 * Math.sin(t * 0.43) + 0.17 * Math.sin(t * 1.13)
      realm.at = damp(realm.at, goal, hand.on ? 8 : 0.8, dt)
      realm.power = damp(realm.power, 1, 1.4, dt)
      const won = clamp((1.2 - realm.at) / 2.4, 0, 1)
      form.colour = [lerp(0.55, 1, won), lerp(0.4, 0.72, won), lerp(0.85, 0.38, won)]
      form.level = 0.3 + 0.75 * won
    },
    place() {
      const t = pen.time
      const front = realm.at
      side(0, gold, 1, tones.main, front)
      side(gold, ember, -1, [0.62, 0.3, 1], front)
      const reach = Math.sqrt(1.65 - front * front)
      for (let i = ember; i < veil; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const y = FLOOR + 0.05 + 1.15 * fract(a + t * (0.05 + 0.08 * c))
        const x = front + 0.04 * Math.sin(y * 7 + t * 3 + b * 5) + (d - 0.5) * 0.05
        const spark = 0.35 + 0.65 * Math.max(0, Math.sin(t * 5 + d * 40))
        const tone = d > 0.5 ? tones.main : [0.62, 0.3, 1]
        pen.put(i, x, y, (b - 0.5) * 2 * reach, 0.03, tone, 0.75 * spark, undefined, c * 6)
      }
      pen.dust(veil, tones.pale, 0.2)
    },
  })
}

/** A flame that can be pushed aside and always rises again. */
function flame({ pen, tones }) {
  const { count, dice } = pen
  const [fire, wick, wax, source] = share(count, 0.62, 0.02, 0.2, 0.1)
  let lean = 0
  let speed = 0
  const form = { level: 1, colour: [1, 0.62, 0.26], dim: 0.7 }
  return Object.assign(form, {
    update(dt, hand, t) {
      const goal = hand.on ? clamp(hand.x, -0.85, 0.85) : 0
      // On its own it swings back past the middle, and comes to rest pointing up.
      speed += ((goal - lean) * (hand.on ? 90 : 34) - speed * (hand.on ? 16 : 3.1)) * dt
      lean += speed * dt
      form.level = 1 + 0.12 * Math.sin(t * 9) + 0.08 * Math.sin(t * 14.3) - Math.abs(lean) * 0.25
    },
    place() {
      const t = pen.time
      for (let i = 0; i < fire; i++) {
        burn(pen, i, { x: 0, y: -0.62, high: 1.38, wide: 0.33, lean, size: 0.034 })
      }
      for (let i = fire; i < wick; i++) {
        const h = dice[i * 4]
        pen.put(i, lean * 0.03 * h, -0.78 + 0.22 * h, 0, 0.026, [0.5, 0.2, 0.08], 0.9)
      }
      for (let i = wick; i < wax; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const y = lerp(FLOOR, -0.76, b)
        const w = a * TAU
        const lit = blend([0.32, 0.2, 0.1], tones.pale, 0.15 + 0.85 * b ** 2.5)
        pen.put(i, Math.cos(w) * 0.125, y, Math.sin(w) * 0.125, 0.036, lit, 0.62 + 0.2 * c)
      }
      // The source it reaches for: a quiet light far above, and sparks that go up to it.
      shine(pen, wax, 0, 1.32, 0, 1.15, [1, 0.8, 0.5], 0.13 + 0.02 * Math.sin(t))
      shine(pen, wax + 1, lean * 0.4, -0.2, 0, 1.0, [1, 0.5, 0.16], 0.24)
      for (let i = wax + 2; i < source; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const h = fract(a + t * (0.05 + 0.07 * b))
        const x = lean * (1 - h) * 0.8 + Math.sin(t * 0.8 + c * 20 + h * 4) * 0.12 * (1 - h * 0.6)
        const y = lerp(0.55, 1.42, h)
        const z = Math.cos(t * 0.6 + a * 30) * 0.12 * (1 - h)
        pen.put(i, x, y, z, 0.022, tones.main, 0.8 * Math.min(1, h * 6) * (1 - h) ** 0.5)
      }
      pen.dust(source, tones.main, 0.22)
    },
  })
}

const LANDS = [
  [0.2, 0.55, 0.8, 0.62],
  [0.75, 0.2, 0.55, 0.42],
  [0.5, -0.45, 0.62, 0.46],
  [-0.62, 0.42, 0.62, 0.44],
  [-0.4, -0.3, 0.78, 0.42],
  [-0.9, 0.1, -0.3, 0.5],
  [0.1, 0.5, -0.85, 0.7],
  [0.85, -0.25, -0.42, 0.45],
  [-0.2, -0.95, 0.1, 0.34],
]
const land = (x, y, z) => {
  let most = -1
  for (const [a, b, c, r] of LANDS) {
    const long = Math.hypot(a, b, c)
    const edge = 0.09 * Math.sin(x * 9 + a * 7) * Math.sin(y * 8 + b * 5) + 0.05 * Math.sin(z * 17)
    const far = Math.acos(clamp((x * a + y * b + z * c) / long, -1, 1))
    most = Math.max(most, r + edge - far)
  }
  return most > 0
}

/** The world as a globe of letters. Held, they withdraw to where they came from. */
function world({ pen, tones }) {
  const { count, dice } = pen
  const [skin] = share(count, 0.9)
  const at = ball(skin)
  const lands = Uint8Array.from({ length: skin }, (_, i) => land(...at.subarray(i * 3, i * 3 + 3)))
  let gone = 0
  let spun = 0
  const form = { level: 0.8, colour: [0.72, 0.8, 1], dim: 1 }
  return Object.assign(form, {
    update(dt, hand) {
      gone = clamp(gone + (hand.on ? dt / 2.4 : -dt / 2.6), 0, 1)
      spun += dt * 0.16 * (1 - gone)
      form.level = 0.85 * (1 - soft(gone * 1.15))
      form.dim = 1 - 0.97 * soft((gone - 0.35) / 0.6)
    },
    place() {
      const t = pen.time
      const [c, s] = [Math.cos(spun), Math.sin(spun)]
      for (let i = 0; i < skin; i++) {
        const [ax, ay, az] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]
        const x = ax * c + az * s
        const z = -ax * s + az * c
        const [a, b, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 3]]
        const k = soft(clamp(gone * 1.75 - a * 0.75, 0, 1))
        const r = 0.8 * (1 + (lands[i] ? 0.015 : 0))
        const up = k * k * (1.9 - ay * 0.6)
        const pull = 1 - 0.8 * k
        const tone = lands[i] ? tones.main : tones.second
        const facing = 0.34 + 0.66 * smoothstep(-0.35, 0.55, z)
        const glint = 0.85 + 0.15 * Math.sin(t * 2 + d * 30)
        pen.put(
          i,
          x * r * pull + 0.05 * k * Math.sin(t * 3 + b * 20),
          ay * r + 0.1 + up,
          z * r * pull,
          lands[i] ? 0.046 : 0.034,
          k > 0.02 ? blend(tone, WHITE, k) : tone,
          (lands[i] ? 0.95 : 0.6) * facing * glint * (1 - smoothstep(0.55, 1, k)),
          undefined,
          (d - 0.5) * 0.6,
        )
      }
      pen.dust(skin, tones.second, 0.22 * (1 - gone))
    },
  })
}

/** The sun and its ray, which can be drawn back into it. */
function sun({ pen, tones }) {
  const { count, dice } = pen
  const [body, ray] = share(count, 0.46, 0.44)
  const at = ball(body)
  const from = [-0.42, 0.34]
  const rest = [1.12, -1.0]
  const end = [...rest]
  const R = 0.46
  let quiet = 0
  const form = { level: 1, colour: [1, 0.8, 0.46], dim: 0.75 }
  return Object.assign(form, {
    update(dt, hand, t) {
      quiet = hand.on ? 0 : quiet + dt
      const inside = Math.hypot(end[0] - from[0], end[1] - from[1]) < R * 0.9
      const wait = inside ? 3.2 : 1
      const goal = hand.on ? [hand.x, hand.y] : quiet > wait ? rest : end
      const rate = hand.on ? 9 : 1.5
      end[0] = damp(end[0], clamp(goal[0], -1.25, 1.25), rate, dt)
      end[1] = damp(end[1], clamp(goal[1], FLOOR, 1.15), rate, dt)
      form.level = 1 + 0.05 * Math.sin(t * 1.7)
    },
    place() {
      const t = pen.time
      const [c, s] = [Math.cos(t * 0.12), Math.sin(t * 0.12)]
      for (let i = 0; i < 3; i++) {
        const size = [2.5, 1.25, 0.8][i]
        shine(pen, i, from[0], from[1], 0, size, i ? FIRE.core : tones.main, [0.26, 0.3, 0.4][i])
      }
      for (let i = 3; i < body; i++) {
        const [ax, ay, az] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]
        const x = ax * c + az * s
        const z = -ax * s + az * c
        const r = R * (1 + 0.03 * Math.sin(t * 2.3 + dice[i * 4] * 40))
        const tone = blend(FIRE.core, tones.main, dice[i * 4 + 1])
        const alpha = 0.16 + 0.62 * smoothstep(-0.2, 0.8, z)
        pen.put(i, from[0] + x * r, from[1] + ay * r, z * r, 0.042, tone, alpha, undefined, ax)
      }
      const [dx, dy] = [end[0] - from[0], end[1] - from[1]]
      const long = Math.hypot(dx, dy)
      const [ux, uy] = long > 1e-3 ? [dx / long, dy / long] : [0.7, -0.7]
      for (let i = body; i < ray; i++) {
        const [a, b, d, e] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        // Out of the sun it is seen as a thing of its own; within it, nothing is to be told apart.
        const u = fract(a + t * (0.05 + 0.05 * e))
        const far = u * long
        const w = b * TAU
        const wide = (0.1 + 0.16 * far) * Math.sqrt(d)
        const off = Math.cos(w) * wide
        const out = smoothstep(R * 0.86, R * 1.12, far)
        const alpha = out * 0.8 * Math.min(1, (1 - u) * 5)
        const tone = blend(FIRE.core, tones.main, far)
        const x = from[0] + ux * far - uy * off
        const y = from[1] + uy * far + ux * off
        pen.put(i, x, y, Math.sin(w) * wide, 0.034, tone, alpha, undefined, e * 6)
      }
      pen.dust(ray, tones.main, 0.25)
    },
  })
}

/* ----------------------------------------------------------- 2: the Mitteler Rebbe */

/** Veils of a river, one behind the other, that open to whoever goes on looking. */
function river({ pen, tones, feel }) {
  const { count, dice } = pen
  const VEILS = 5
  const each = Math.floor((count * 0.94) / VEILS)
  let deep = 0
  let last = 0
  const spot = [0, 0]
  const form = { level: 0.5, colour: tones.main, dim: 0.85 }
  const hues = [tones.main, [0.3, 0.72, 0.95], tones.third, [0.3, 0.3, 0.9], tones.second]
  return Object.assign(form, {
    update(dt, hand) {
      deep = clamp(deep + (hand.on ? dt / 5.2 : -dt / 7), 0, 1)
      if (hand.on) {
        spot[0] = damp(spot[0], clamp(hand.x, -0.7, 0.7), 2.6, dt)
        spot[1] = damp(spot[1], clamp(hand.y, -0.6, 0.6), 2.6, dt)
      }
      const veil = Math.floor(deep * (VEILS - 1) + 0.02)
      if (veil > last) feel("light")
      last = veil
      form.level = 0.45 + 1.0 * soft((deep - 0.6) / 0.4)
      form.colour = [...blend(tones.main, tones.second, (deep - 0.5) * 2)]
    },
    place() {
      const t = pen.time
      for (let k = 0; k < VEILS; k++) {
        const open = k < VEILS - 1 ? soft(clamp(deep * (VEILS - 1) - k, 0, 1)) : 0
        const z0 = 0.52 - k * 0.3
        const seen = soft(clamp(deep * (VEILS - 1) - k + 1.35, 0, 1))
        const bottom = k === VEILS - 1
        // Looked at from before the stage, what lies deeper is seen nearer the middle.
        const [hx, hy] = [spot[0] * (1 + k * 0.05), spot[1] * (1 + k * 0.05)]
        for (let m = 0; m < each; m++) {
          const i = k * each + m
          const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
          const row = Math.floor(b * 15)
          const pace = (bottom ? 0.11 : 0.035 + 0.012 * k) * (1 + 0.3 * Math.sin(row * 2.7))
          let x = (fract(a + t * pace) - 0.5) * 2.7
          const fade = Math.min(1, (1.35 - Math.abs(x)) * 4)
          const wave = Math.sin(x * 2.3 + row * 0.5 - t * 0.8 + k * 1.3)
          let y = (row / 14 - 0.5) * 1.5 + 0.07 * wave + (c - 0.5) * 0.03
          // An eye opens in the veil: what was there moves aside and stays round its rim.
          const [ox, oy] = [x - hx, (y - hy) * 1.15]
          const r = Math.hypot(ox, oy)
          const hole = (0.66 - k * 0.07) * open
          const to = Math.sqrt(r * r + hole * hole)
          const push = r > 1e-3 ? to / r : 1
          x = hx + ox * push
          y = hy + (oy * push) / 1.15
          const rim = hole > 0.05 ? Math.exp(-(((to - hole) / 0.09) ** 2)) * open : 0
          const alpha = (bottom ? 0.95 : 0.62) * fade * (0.16 + 0.84 * seen) * (1 - 0.2 * open)
          const tone = rim > 0.05 ? blend(hues[k], hues[k + 1] ?? WHITE, rim) : hues[k]
          const size = bottom ? 0.052 : 0.04 - k * 0.002
          pen.put(i, x, y, z0 + 0.05 * wave, size, tone, alpha + rim * 0.3, undefined, wave * 0.2)
          if (bottom && d > 0.99)
            shine(pen, i, x, y, z0 - 0.1, 0.5, tones.second, 0.35 * seen * fade)
        }
      }
      pen.dust(VEILS * each, tones.main, 0.3)
    },
  })
}

/** What lives in the sea, hidden until the water is drawn back. */
function sea({ pen, tones }) {
  const { count, dice } = pen
  const [water, fish, weed, sand] = share(count, 0.52, 0.17, 0.15, 0.13)
  const FISH = 5
  let back = 0
  let quiet = 9
  const form = { level: 0.5, colour: tones.main, dim: 0.9 }
  const coral = [1, 0.42, 0.26]
  return Object.assign(form, {
    update(dt, hand) {
      quiet = hand.on ? 0 : quiet + dt
      if (hand.on) back = clamp(back + Math.hypot(hand.dx, hand.dy) * 0.95, 0, 1)
      else if (quiet > 5) back = Math.max(0, back - dt / 4)
      form.level = 0.45 + 0.6 * back
      form.colour = [...blend(tones.main, tones.second, back)]
    },
    place() {
      const t = pen.time
      const open = soft(back)
      for (let i = 0; i < water; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const way = a < 0.5 ? -1 : 1
        const u = Math.abs(a - 0.5) * 2
        // Half of it is the surface, and half the depth under it.
        const top = b < 0.5
        const swell =
          0.05 * Math.sin(u * way * 5 + t * 1.2 + d * 2) + 0.03 * Math.sin(d * 9 - t * 1.7)
        let x = way * u * 1.3
        let y = top ? -0.28 + swell : lerp(FLOOR, -0.32, c)
        const z = (d - 0.5) * 1.5
        // Drawn back, it stands as a wall to the right and to the left.
        x = lerp(x, way * (0.84 + 0.46 * u + 0.05 * Math.sin(y * 6 + t * 1.4 + d * 5)), open)
        y = lerp(y, top ? 0.5 + swell * 1.6 : lerp(FLOOR, 0.48, c), open)
        const foam = top && d > 0.7 ? 0.5 + 0.5 * Math.sin(t * 2 + a * 40) : 0
        const tone = foam ? blend(tones.main, tones.pale, foam) : top ? tones.main : tones.third
        pen.put(i, x, y, z, 0.04, tone, (top ? 0.72 : 0.42) * (0.85 + foam * 0.3), undefined, b * 6)
      }
      const shown = 0.07 + 0.93 * open
      const per = Math.floor((fish - water) / FISH)
      for (let i = water; i < fish; i++) {
        const k = Math.min(FISH - 1, Math.floor((i - water) / per))
        const m = ((i - water) % per) / per
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const size = [0.3, 0.22, 0.26, 0.18, 0.2][k]
        const w = t * (0.3 + k * 0.05) + k * 2.1
        const [cx, cy] = [Math.sin(w) * 0.42, -0.55 - 0.13 * k + 0.05 * Math.sin(w * 2.3)]
        const heading = Math.sign(Math.cos(w)) || 1
        let u
        let v
        if (m < 0.76) {
          u = (a - 0.5) * 2
          v = (b - 0.5) * 0.92 * Math.sqrt(Math.max(0, 1 - u * u)) * (1 - 0.25 * u)
        } else {
          u = -1 - 0.42 * a
          v = (b - 0.5) * 1.15 * (-u - 0.92)
        }
        const sway = Math.sin(t * 5 + k - u * 2) * 0.05 * (1 - u)
        const eye = m < 0.76 && Math.hypot(u - 0.62, v - 0.08) < 0.09
        const tone = eye ? tones.deep : k % 2 ? coral : tones.second
        const z = Math.cos(w) * 0.3 + sway * size + (c - 0.5) * 0.05
        pen.put(i, cx + u * size * heading, cy + v * size, z, 0.026, tone, 0.95 * shown)
      }
      for (let i = fish; i < weed; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const stem = Math.floor(a * 11)
        const x0 = -0.66 + stem * 0.132
        const high = 0.3 + 0.32 * fract(stem * 0.618)
        const bend = Math.sin(t * 1.1 + stem + b * 3) * 0.09 * b
        const leaf = Math.sin(b * 34 + stem) * 0.05 * (1 - b)
        const tone = blend([0.1, 0.72, 0.42], [0.7, 0.95, 0.35], c)
        const z = -0.25 + 0.5 * fract(stem * 0.37)
        pen.put(i, x0 + bend + leaf, FLOOR + b * high, z, 0.028, tone, 0.85 * shown)
      }
      for (let i = weed; i < sand; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const r = 1.2 * Math.sqrt(a)
        const x = Math.cos(b * TAU) * r
        const alpha = 0.55 * shown * (1 - 0.6 * smoothstep(0.7, 1.1, Math.abs(x)))
        pen.put(
          i,
          x,
          FLOOR + 0.015,
          Math.sin(b * TAU) * r,
          0.034,
          [0.95, 0.8, 0.5],
          alpha,
          undefined,
          c * 6,
        )
      }
      pen.dust(sand, tones.main, 0.3)
    },
  })
}

/** Two flames alike to look at. One goes on growing; the other shrinks to nothing. */
function twoflames({ pen, tones, feel }) {
  const { count, dice } = pen
  const [real, false_, words, stems] = share(count, 0.52, 0.32, 0.02, 0.06)
  const OFF = 0.62
  let grown = 0
  let growing = false
  let shown = 0.5 // how large the other one is
  let since = -1 // seconds since it was touched
  // Where one thing comes out of another: small flames about the first.
  const twigs = [
    [0.34, 0.22, 0.42],
    [-0.36, 0.3, 0.4],
    [0.2, 0.62, 0.36],
    [-0.2, 0.68, 0.34],
    [0.56, 0.62, 0.28],
    [-0.52, 0.72, 0.26],
    [0.02, 0.98, 0.3],
  ]
  const form = { level: 0.7, colour: [1, 0.62, 0.26], dim: 0.6 }
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.tap || (hand.on && hand.held > 0.25)) {
        if (hand.x < 0 && !growing) {
          growing = true
          feel("choice")
        } else if (hand.x > 0 && since < 0) {
          since = 0
          feel("choice")
        }
      }
      if (growing) grown = Math.min(1, grown + dt / 9)
      if (since >= 0) {
        since += dt
        shown =
          since < 0.7 ? lerp(0.5, 1.2, soft(since / 0.7)) : 1.2 * Math.exp(-(since - 0.7) * 0.62)
        if (since > 13) since = -1
      } else shown = damp(shown, 0.5, 1.2, dt)
      form.level = 0.55 + 0.7 * grown + 0.15 * shown
    },
    place() {
      const t = pen.time
      const main = Math.floor(real * lerp(1, 0.4, soft(grown * 2)))
      const each = Math.max(1, Math.floor((real - main) / twigs.length))
      for (let i = 0; i < real; i++) {
        if (i < main) {
          const high = 0.72 + 0.5 * grown
          burn(pen, i, { x: -OFF, y: -0.62, high, wide: 0.17 + 0.08 * grown, size: 0.03 })
          continue
        }
        const k = Math.min(twigs.length - 1, Math.floor((i - main) / each))
        const [x, y, high] = twigs[k]
        const born = soft((grown - 0.12 - k * 0.1) / 0.18)
        const at = { x: -OFF + x * born, y: -0.32 + y * born, high: high * born + 0.02 }
        burn(pen, i, { ...at, wide: 0.075 * born, power: born, size: 0.024 })
      }
      const bare = smoothstep(0.34, 0.16, shown)
      for (let i = real; i < false_; i++) {
        const high = 1.44 * shown
        const at = { x: OFF, y: -0.62, high, wide: 0.34 * shown }
        burn(pen, i, { ...at, power: (1 - bare) * Math.min(1, shown * 3), size: 0.03 })
      }
      // What is left of it: the bare words, and then not even those.
      const left = bare * smoothstep(0.012, 0.09, shown)
      for (let i = false_; i < words; i++) {
        const m = i - false_
        const n = words - false_
        const x = OFF + (0.5 - (m + 0.5) / n) * Math.min(1.1, n * 0.05)
        pen.put(i, x, -0.6, 0, 0.052, [0.42, 0.44, 0.48], 0.95 * left)
      }
      for (let i = words; i < stems; i++) {
        const [a, b] = [dice[i * 4], dice[i * 4 + 1]]
        const x = a < 0.5 ? -OFF : OFF
        const alpha = a < 0.5 ? 0.8 : 0.8 * smoothstep(0, 0.2, shown)
        const y = lerp(FLOOR, -0.62, b)
        pen.put(
          i,
          x + Math.sin(a * 80) * 0.035,
          y,
          Math.cos(a * 80) * 0.035,
          0.028,
          tones.pale,
          alpha,
        )
      }
      shine(
        pen,
        stems,
        -OFF,
        -0.15 + 0.3 * grown,
        0,
        1.0 + 0.9 * grown,
        FIRE.body,
        0.22 + 0.14 * grown,
      )
      shine(pen, stems + 1, OFF, -0.3, 0, 1.4 * shown, FIRE.body, 0.3 * Math.min(1, shown * 2))
      for (let i = stems + 2; i < stems + 4; i++) shine(pen, i, 0, 0, 0, 0.01, FIRE.body, 0)
      pen.dust(stems + 4, tones.main, 0.2 + 0.02 * Math.sin(t))
    },
  })
}

/** A wheel: its lowest letter, turned, becomes the highest. */
function wheel({ pen, tones, feel }) {
  const { count, dice } = pen
  const TEETH = 22
  const [large, rim, spokes, trail] = [TEETH, ...share(count, 0.46, 0.26, 0.14)]
  const R = 0.92
  let turned = 0
  let speed = 0
  let top = false
  const form = { level: 0.6, colour: tones.main, dim: 0.85 }
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.on) {
        const r = Math.max(0.25, Math.hypot(hand.x, hand.y))
        const by = clamp((hand.x * hand.dy - hand.y * hand.dx) / (r * r), -0.6, 0.6)
        turned += by
        speed = damp(speed, by / Math.max(dt, 1e-3), 10, dt)
      } else {
        turned += speed * dt
        // It comes to rest slowly, the golden one wherever it happens to be.
        speed = damp(speed, 0, 0.55, dt)
      }
      const high = 0.5 - 0.5 * Math.cos(turned)
      if (high > 0.97 && !top) feel("firm")
      top = high > (top ? 0.9 : 0.97)
      form.level = 0.5 + 0.9 * high ** 3
      form.colour = [...blend(tones.main, tones.second, high ** 2)]
    },
    place() {
      const t = pen.time
      for (let i = 0; i < large; i++) {
        const w = -Math.PI / 2 + turned + (i / TEETH) * TAU
        const gold = i === 0
        const size = gold ? 0.25 : 0.17
        const tone = gold ? tones.second : tones.main
        const turn = w + Math.PI / 2 + Math.PI
        const x = Math.cos(w) * R
        pen.put(i, x, Math.sin(w) * R, 0, size, tone, 1, 3 + ((i + 12) % 22), turn, gold ? 0 : 0.1)
      }
      const w0 = -Math.PI / 2 + turned
      shine(pen, large, Math.cos(w0) * R, Math.sin(w0) * R, 0.02, 0.85, tones.second, 0.6)
      for (let i = large + 1; i < rim; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const w = a * TAU + turned
        const r = R + (b < 0.5 ? -0.145 : 0.145) + (c - 0.5) * 0.018
        const z = (dice[i * 4 + 3] - 0.5) * 0.09
        pen.put(i, Math.cos(w) * r, Math.sin(w) * r, z, 0.028, tones.main, 0.7, undefined, w)
      }
      for (let i = rim; i < spokes; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const w = (Math.floor(a * 11) / 11) * TAU + turned
        const r = b < 0.2 ? 0.1 * Math.sqrt(b * 5) : lerp(0.1, R - 0.15, (b - 0.2) / 0.8)
        const side = (c - 0.5) * 0.02
        const x = Math.cos(w) * r - Math.sin(w) * side
        pen.put(i, x, Math.sin(w) * r + Math.cos(w) * side, 0, 0.024, tones.third, 0.62)
      }
      // Sparks that the golden one leaves behind as it moves.
      const pace = clamp(Math.abs(speed) / 2.4, 0, 1)
      for (let i = spokes; i < trail; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const w = w0 - Math.sign(speed || 1) * a * 1.5
        const r = R + (b - 0.5) * 0.2 * (0.4 + a)
        const alpha = pace * (1 - a) * (0.5 + 0.5 * Math.sin(t * 9 + c * 40))
        pen.put(i, Math.cos(w) * r, Math.sin(w) * r, (c - 0.5) * 0.12, 0.026, tones.second, alpha)
      }
      pen.dust(trail, tones.main, 0.28)
    },
  })
}

/* ------------------------------------------------------------ 3: the Tzemach Tzedek */

/** Many points and one body: what touches one is felt by all. */
function body({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  // An outline of points, no more: head, arms, legs, and between them the veins.
  const dots = [
    [0, 0.82, 1.5],
    [0, 0.56, 0.7],
    [-0.27, 0.47, 0.9],
    [0.27, 0.47, 0.9],
    [-0.47, 0.13, 0.8],
    [0.47, 0.13, 0.8],
    [-0.62, -0.2, 0.9],
    [0.62, -0.2, 0.9],
    [0, 0.28, 1.2],
    [0, -0.08, 1],
    [-0.15, -0.3, 0.9],
    [0.15, -0.3, 0.9],
    [-0.2, -0.78, 0.8],
    [0.2, -0.78, 0.8],
    [-0.25, -1.26, 0.9],
    [0.25, -1.26, 0.9],
    [-0.14, 0.7, 0.4],
    [0.14, 0.7, 0.4],
  ]
  const ties = [
    [0, 1],
    [1, 2],
    [1, 3],
    [2, 4],
    [3, 5],
    [4, 6],
    [5, 7],
    [1, 8],
    [8, 9],
    [9, 10],
    [9, 11],
    [10, 12],
    [11, 13],
    [12, 14],
    [13, 15],
    [0, 16],
    [0, 17],
    [16, 1],
    [17, 1],
    [2, 8],
    [3, 8],
    [8, 10],
    [8, 11],
  ]
  const long = ties.map(([a, b]) => Math.hypot(dots[a][0] - dots[b][0], dots[a][1] - dots[b][1]))
  const whole = long.reduce((a, b) => a + b)
  /** How far every point is from one, along the veins. */
  const farFrom = (start) => {
    const far = dots.map(() => Infinity)
    far[start] = 0
    for (let k = 0; k < dots.length; k++) {
      ties.forEach(([a, b], n) => {
        far[a] = Math.min(far[a], far[b] + long[n])
        far[b] = Math.min(far[b], far[a] + long[n])
      })
    }
    return far
  }
  const [points, veins] = share(count, 0.34, 0.6)
  const own = new Uint8Array(veins - points)
  const along = new Float32Array(veins - points)
  let [k, sum] = [0, 0]
  for (let i = 0; i < own.length; i++) {
    const at = (i / own.length) * whole
    while (k < ties.length - 1 && sum + long[k] < at) sum += long[k++]
    own[i] = k
    along[i] = clamp((at - sum) / long[k], 0, 1)
  }
  const halos = dots.length
  let far = null
  let since = 99
  const form = { level: 0.5, colour: tones.second, dim: 1 }
  const lit = (d) => {
    if (!far) return 0
    const front = since * 0.75 - d
    if (front < 0) return 0
    return Math.min(1, front * 6) * smoothstep(8, 4.5, since) * (0.72 + 0.5 * Math.exp(-front * 3))
  }
  return Object.assign(form, {
    update(dt, hand) {
      since += dt
      if (hand.tap || (hand.on && hand.held < dt * 1.5)) {
        let best = 0
        dots.forEach(([x, y], n) => {
          const [bx, by] = dots[best]
          if (Math.hypot(hand.x - x, hand.y - y) < Math.hypot(hand.x - bx, hand.y - by)) best = n
        })
        if (Math.hypot(hand.x - dots[best][0], hand.y - dots[best][1]) < 0.4 && since > 0.6) {
          far = farFrom(best)
          since = 0
          feel("choice")
        }
      }
      form.level = 0.4 + 0.5 * smoothstep(0, 1.5, since) * smoothstep(8, 4.5, since)
      form.dim = 1 - 0.38 * smoothstep(0, 0.8, since) * smoothstep(8, 5, since)
    },
    place() {
      const t = pen.time
      const sway = Math.sin(t * 0.35) * 0.3
      const [c, s] = [Math.cos(sway), Math.sin(sway)]
      const breath = 1 + 0.012 * Math.sin(t * 1.4)
      const put = (i, x, y, z, size, tone, alpha, solid) =>
        pen.put(
          i,
          (x * c + z * s) * breath,
          y * breath,
          z * c - x * s,
          size,
          tone,
          alpha,
          undefined,
          0,
          solid,
        )
      dots.forEach(([x, y, size], n) => {
        const on = far ? lit(far[n]) : 0
        shine(
          pen,
          n,
          x * c,
          y * breath,
          -x * s,
          0.34 * size + 0.5 * on,
          tones.third,
          0.12 + 0.75 * on,
        )
      })
      for (let i = halos; i < points; i++) {
        const n = i % dots.length
        const [x, y, size] = dots[n]
        const [a, b, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const r = 0.062 * size * Math.cbrt(d)
        const w = a * TAU + t * 0.5
        const v = Math.acos(2 * b - 1)
        const on = far ? lit(far[n]) : 0
        const tone = blend(tones.main, tones.second, on)
        const [dx, dy, dz] = [Math.sin(v) * Math.cos(w), Math.cos(v), Math.sin(v) * Math.sin(w)]
        put(i, x + dx * r, y + dy * r, dz * r, 0.026 + 0.012 * on, tone, 0.9, ink * (1 - 0.6 * on))
      }
      for (let i = points; i < veins; i++) {
        const n = own[i - points]
        const [a, b] = ties[n]
        const u = along[i - points]
        const [d, e] = [dice[i * 4], dice[i * 4 + 1]]
        const [p, q] = [dots[a], dots[b]]
        const w = d * TAU + u * 9
        const r = 0.012 + 0.03 * e * Math.sin(Math.PI * clamp(u, 0.1, 0.9))
        const on = far ? lit(Math.min(far[a] + u * long[n], far[b] + (1 - u) * long[n])) : 0
        const tone = blend(tones.pale, tones.second, on)
        const x = lerp(p[0], q[0], u) + Math.cos(w) * r
        const y = lerp(p[1], q[1], u) + Math.sin(w * 1.3) * r
        put(
          i,
          x,
          y,
          Math.sin(w) * r,
          0.02 + 0.013 * on,
          tone,
          0.62 + 0.36 * on,
          ink * (1 - 0.6 * on),
        )
      }
      pen.dust(veins, tones.pale, 0.3)
    },
  })
}

/** A stream held back by a board, and what it does when it breaks through. */
function dam({ pen, tones, feel }) {
  const { count, dice } = pen
  const [stream, board, bank] = share(count, 0.76, 0.09, 0.1)
  const EDGE = 1.32
  const GATE = 0.06
  const at = new Float32Array(stream) // how far along each letter of the water is
  for (let i = 0; i < stream; i++) at[i] = -EDGE + dice[i * 4] * 2 * EDGE
  let shut = 0
  let lift = 1 // how far the board stands over the stream
  let pressure = 0
  let burst = 0
  const form = { level: 0.4, colour: tones.pale, dim: 1 }
  const blue = [0.03, 0.17, 0.5]
  return Object.assign(form, {
    update(dt, hand) {
      const held = hand.on
      if (!held && shut > 0.5 && pressure > 0.12) {
        burst = pressure
        feel("firm")
      }
      shut = held ? 1 : 0
      lift = damp(lift, held ? 0 : 1, held ? 14 : 9, dt)
      pressure = held ? Math.min(1, pressure + dt / 3.2) : Math.max(0, pressure - dt * 0.7)
      burst = Math.max(0, burst - dt * 0.34)
      for (let i = 0; i < stream; i++) {
        const x = at[i]
        let pace = 0.36 + 0.14 * dice[i * 4 + 1]
        if (x < GATE) {
          // Behind the board it slows, and presses on.
          if (held) pace *= clamp((GATE - 0.02 - x) / 0.8, 0.02, 1) * (1 - 0.6 * pressure)
          else pace *= 1 + burst * 5 * smoothstep(-1.1, 0, x)
        } else pace *= 1 + burst * 6.5
        at[i] = x + pace * dt
        if (held && x < GATE && at[i] > GATE - 0.015) at[i] = GATE - 0.015 - 0.02 * dice[i * 4 + 2]
        if (at[i] > EDGE) at[i] = -EDGE + (at[i] - EDGE) * 0.3
      }
      form.level = 0.35 + 0.5 * burst
    },
    place() {
      const t = pen.time
      const rush = soft(burst * 1.6)
      for (let i = 0; i < stream; i++) {
        const [a, b, c] = [dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const x = at[i]
        const bed = -0.5 - 0.1 * x
        let deep = 0.2
        let y
        if (x < GATE) deep += (0.95 * pressure + 0.3 * rush) * smoothstep(-1.3, -0.1, x)
        else deep += 0.55 * rush * Math.exp(-(x - GATE) * 0.8)
        const wave = 0.025 * Math.sin(x * 9 - t * 5 + c * 4) * (1 + 3 * rush)
        const shake = pressure > 0.5 && x < GATE ? Math.sin(t * 31 + i) * 0.008 * pressure : 0
        y = bed + b * deep + wave * b + shake
        if (x > GATE) y += rush * 0.35 * Math.sin(clamp((x - GATE) * 2, 0, Math.PI)) * a
        const fade = Math.min(1, (EDGE - Math.abs(x)) * 6)
        const foam =
          (x > GATE ? rush : pressure * 0.4 * smoothstep(-0.4, 0, x)) * (b > 0.72 ? 1 : 0.2)
        const tone = blend(c > 0.5 ? blue : tones.main, [0.42, 0.62, 0.86], foam)
        pen.put(i, x, y, (a - 0.5) * 0.62, 0.036, tone, 0.85 * fade, undefined, c * 6)
      }
      for (let i = stream; i < board; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        // It comes down when it is held, and flies up when the water has its way.
        const y = -0.52 + 1.14 * lift + a * 1.25
        const tone = blend([0.3, 0.13, 0.04], [0.45, 0.22, 0.07], c)
        pen.put(
          i,
          GATE + (c - 0.5) * 0.045,
          y,
          (b - 0.5) * 0.74,
          0.04,
          tone,
          0.95 - 0.5 * lift,
          undefined,
          Math.PI / 2,
        )
      }
      for (let i = board; i < bank; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const x = (a - 0.5) * 2 * EDGE
        const tone = blend(tones.third, tones.deep, c)
        const fade = Math.min(1, (EDGE - Math.abs(x)) * 6)
        pen.put(i, x, -0.54 - 0.1 * x - 0.07 * c, (b - 0.5) * 0.74, 0.034, tone, 0.8 * fade)
      }
      pen.dust(bank, tones.pale, 0.3)
    },
  })
}

/** Clear water, and glasses that give it their colour. */
function glass({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  // Half the width of each vessel at so many heights, from its foot to its lip.
  const kinds = [
    {
      tone: [0.72, 0.03, 0.03],
      x: -0.93,
      high: 0.95,
      out: [0.15, 0.22, 0.25, 0.24, 0.17, 0.09, 0.075, 0.1],
    },
    {
      tone: [0.03, 0.13, 0.66],
      x: -0.31,
      high: 0.8,
      out: [0.17, 0.045, 0.035, 0.12, 0.23, 0.27, 0.27, 0.25],
    },
    {
      tone: [0.02, 0.4, 0.13],
      x: 0.31,
      high: 0.72,
      out: [0.12, 0.25, 0.31, 0.32, 0.29, 0.22, 0.17, 0.2],
    },
    {
      tone: [0.8, 0.4, 0.01],
      x: 0.93,
      high: 1.02,
      out: [0.13, 0.15, 0.16, 0.17, 0.18, 0.19, 0.2, 0.22],
    },
  ]
  const from = [0, 0.35, 0, 0] // the stem of a goblet holds nothing
  const width = (k, h) => {
    const { out } = kinds[k]
    const at = clamp(h, 0, 1) * (out.length - 1)
    const n = Math.min(out.length - 2, Math.floor(at))
    return lerp(out[n], out[n + 1], soft(at - n))
  }
  const [walls, water] = share(count, 0.42, 0.52)
  const full = [0, 0, 0, 0]
  const goal = [0, 0, 0, 0]
  const FOOT = -1.02
  const form = { level: 0.35, colour: tones.pale, dim: 1 }
  const clear = [0.34, 0.42, 0.52]
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.tap) {
        const k = clamp(Math.floor((hand.x + 1.24) / 0.62), 0, 3)
        goal[k] = goal[k] ? 0 : 1
        feel("choice")
      }
      for (let k = 0; k < 4; k++) {
        full[k] = clamp(full[k] + Math.sign(goal[k] - full[k]) * (dt / 2.6), 0, 1)
      }
    },
    place() {
      const t = pen.time
      for (let i = 0; i < walls; i++) {
        const k = i % 4
        const { tone, x, high } = kinds[k]
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const h = c < 0.12 ? 1 : c < 0.2 ? 0 : b
        const w = a * TAU + t * 0.06
        const r = width(k, h)
        const z = Math.sin(w) * r
        const rim = Math.abs(Math.cos(w)) ** 3
        const alpha = (0.2 + 0.72 * rim + (h === 1 || h === 0 ? 0.35 : 0)) * (z > 0 ? 1 : 0.7)
        pen.put(i, x + Math.cos(w) * r, FOOT + h * high, z, 0.032, tone, alpha, undefined, 0, ink)
      }
      for (let i = walls; i < water; i++) {
        const k = i % 4
        const { tone, x, high } = kinds[k]
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        // What will lie lowest falls first.
        const p = soft(clamp(full[k] * 1.9 - b * 0.9, 0, 1))
        // Over the glasses it waits, clear, like a small cloud.
        const cloud = a * TAU + t * (0.12 + 0.1 * d)
        const cx = Math.cos(cloud) * 0.9 * Math.sqrt(c)
        const cy = 0.72 + Math.sin(a * 40 + t * 0.7) * 0.06 + (d - 0.5) * 0.24
        const cz = Math.sin(cloud) * 0.3 * Math.sqrt(c)
        const h = lerp(from[k] + 0.03, 0.78, b)
        const w = a * TAU + t * 0.3
        const r = width(k, h) * 0.9 * Math.sqrt(c)
        const fx = x + Math.cos(w) * r
        const fy = FOOT + h * high + 0.008 * Math.sin(t * 2 + fx * 12)
        // It gathers over the mouth of the glass, and falls in.
        const slip = clamp(p * 1.8, 0, 1)
        const fall = clamp(p * 1.8 - 0.8, 0, 1)
        const mouth = x + (cx - x) * 0.1
        const px = fall ? lerp(mouth, fx, soft(fall)) : lerp(cx, mouth, soft(slip))
        const py = fall ? lerp(0.55, fy, fall * fall) : lerp(cy, 0.55, soft(slip))
        const pz = lerp(cz, Math.sin(w) * r, p)
        const hue = blend(clear, tone, smoothstep(0.86, 1, p))
        pen.put(i, px, py, pz, 0.034, hue, 0.62 + 0.2 * p, undefined, d * 6)
      }
      pen.dust(water, tones.pale, 0.3)
    },
  })
}

/** Speech without end, and in it one letter. */
function speech({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const ALEF = 3
  const home = [0.4, 0.2]
  let found = -1 // seconds since it was found
  let waited = 0
  let turn = 0
  const form = { level: 0.4, colour: tones.third, dim: 1 }
  const elsewhere = () => {
    turn++
    const w = turn * 2.4
    home[0] = Math.cos(w) * (0.35 + 0.35 * fract(turn * 0.37))
    home[1] = Math.sin(w) * 0.5 + 0.05
  }
  return Object.assign(form, {
    update(dt, hand, t) {
      waited += dt
      const [x, y] = this.at(t)
      if (found < 0 && (hand.tap || hand.on) && near(hand, x, y, 0.17)) {
        found = 0
        feel("firm")
      }
      if (found >= 0) {
        found += dt
        if (found > 6.5) {
          found = -1
          waited = 0
          elsewhere()
        }
      }
      const on = found >= 0 ? soft(found / 0.8) * soft((6.5 - found) / 1.2) : 0
      form.on = on
      form.level = 0.3 + 0.7 * on
      form.dim = 1 - 0.45 * on
    },
    at: (t) => [home[0] + 0.1 * Math.sin(t * 0.5), home[1] + 0.08 * Math.sin(t * 0.63)],
    place() {
      const t = pen.time
      const { on } = form
      const [hx, hy] = this.at(t)
      const [x, y] = [lerp(hx, 0, on), lerp(hy, 0.05, on)]
      // It grows easier to see the longer one looks for it.
      const hint = clamp((waited - 5) / 14, 0, 1) * (0.5 + 0.5 * Math.sin(t * 2.6))
      const size = lerp(0.1, 0.95, on)
      shine(pen, 0, x, y, 0.3, 0.3 + 1.7 * on, tones.third, 0.12 + 0.35 * hint + 0.5 * on)
      pen.put(1, x, y, 0.32, size, tones.second, 1, ALEF, 0, Math.max(ink, 0.4))
      for (let i = 2; i < count; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        // They come from far behind, stream by, and are gone.
        const u = fract(a + t * (0.025 + 0.02 * d))
        const w = b * TAU + u * 1.3 + t * 0.03
        const r = 1.3 * Math.sqrt(c) * (0.55 + 0.6 * u)
        const z = lerp(-1.1, 0.75, u)
        const fade = Math.min(1, u * 5, (1 - u) * 6)
        const px = Math.cos(w) * r
        const py = Math.sin(w) * r * 0.86 + 0.02
        const alpha = 0.8 * fade * (1 - 0.88 * on)
        pen.put(
          i,
          px,
          py,
          z,
          0.03 + 0.022 * d,
          d > 0.75 ? tones.pale : tones.main,
          alpha,
          undefined,
          (d - 0.5) * 0.8,
        )
      }
    },
  })
}

/* --------------------------------------------------------------- 4: the Rebbe Maharash */

/** A wall, and a light that does not try to get under it. */
function over({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const [wall, light, trail] = share(count, 0.62, 0.12, 0.2)
  const HIGH = 0.34
  const SLANT = [Math.cos(0.72), Math.sin(0.72)] // which way it runs, so that its face is seen
  let side = -1
  let leap = -1
  const was = []
  const form = { level: 0.5, colour: [1, 0.76, 0.4], dim: 0.9 }
  const place = () => {
    const x0 = 0.94 * side
    if (leap < 0) return [x0, -1.12 + 0.03 * Math.sin(pen.time * 2)]
    const p = soft(leap)
    return [lerp(x0, -x0, p), -1.12 + 2.05 * Math.sin(Math.PI * p) ** 0.86]
  }
  return Object.assign(form, {
    update(dt, hand) {
      if (
        leap < 0 &&
        (hand.tap || (hand.on && hand.held > 0.12 && Math.hypot(hand.dx, hand.dy) > 0.012))
      ) {
        leap = 0
        feel("choice")
      }
      if (leap >= 0) {
        leap += dt / 1.7
        if (leap >= 1) {
          leap = -1
          side = -side
          feel("light")
        }
      }
      was.unshift(place())
      if (was.length > 40) was.pop()
      form.level = 0.5 + (leap >= 0 ? 0.6 * Math.sin(Math.PI * leap) : 0)
    },
    place() {
      const t = pen.time
      const [lx, ly] = place()
      for (let i = 0; i < wall; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        // Courses of letters, one on another, with a few loose ones along the top.
        const row = Math.floor(b * 26)
        const y = FLOOR + 0.03 + (row / 26) * (HIGH - FLOOR)
        const run = (Math.floor(a * 24) / 24 - 0.5) * 1.7 + (row % 2) * 0.03
        const off = (c < 0.62 ? 1 : -1) * (0.09 + 0.012 * d) * (b > 0.96 ? d : 1)
        const [x, z] = [run * SLANT[1] + off * SLANT[0], run * SLANT[0] - off * SLANT[1]]
        const lit = Math.exp(-(((x - lx) ** 2 + (y - ly) ** 2 + z * z) * 2.2))
        const tone = blend(d > 0.6 ? tones.main : tones.deep, tones.second, lit * 0.9)
        pen.put(i, x, y, z, 0.062, tone, 0.95, undefined, 0, ink)
      }
      shine(pen, wall, lx, ly, 0, 1.15, tones.second, 0.55)
      shine(pen, wall + 1, lx, ly, 0, 0.5, FIRE.core, 0.85)
      for (let i = wall + 2; i < light; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const r = 0.14 * Math.cbrt(c)
        const [w, v] = [a * TAU + t * 1.5, Math.acos(2 * b - 1)]
        const x = lx + Math.sin(v) * Math.cos(w) * r
        const y = ly + Math.cos(v) * r
        pen.put(
          i,
          x,
          y,
          Math.sin(v) * Math.sin(w) * r,
          0.036,
          tones.second,
          0.95,
          undefined,
          a * 6,
          ink * 0.5,
        )
      }
      const flying = leap >= 0 ? 1 : 0.25
      for (let i = light; i < trail; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const [x, y] = was[Math.min(was.length - 1, Math.floor(a * was.length))] ?? [lx, ly]
        const wide = 0.03 + 0.12 * a
        const alpha = 0.85 * (1 - a) * flying
        pen.put(
          i,
          x + (b - 0.5) * wide,
          y + (c - 0.5) * wide,
          (b - c) * wide,
          0.03,
          tones.second,
          alpha,
          undefined,
          a * 6,
          ink * 0.5,
        )
      }
      pen.dust(trail, tones.pale, 0.35)
    },
  })
}

/** The waters that cover everything are what lifts the ark. */
function ark({ pen, tones, ink }) {
  const { count, dice } = pen
  const [hull, water] = share(count, 0.36, 0.58)
  let rise = 0
  let bob = 0
  const form = { level: 0.4, colour: [1, 0.78, 0.46], dim: 1 }
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.on) rise = clamp(rise + dt / 3 + Math.max(0, hand.dy) * 0.8, 0, 1)
      else rise = Math.max(0, rise - dt / 14)
      bob += dt * (0.8 + 1.4 * rise)
      form.level = 0.35 + 0.65 * rise
      form.dim = 1 - 0.3 * rise
    },
    place() {
      const t = pen.time
      const level = lerp(-1.32, -0.28, soft(rise))
      const afloat = smoothstep(0.02, 0.16, rise)
      const tilt = 0.07 * Math.sin(bob) * (0.3 + rise) * afloat
      const base = Math.max(FLOOR + 0.02, level - 0.12 + 0.03 * Math.sin(bob * 0.7) * afloat)
      const [c, s] = [Math.cos(tilt), Math.sin(tilt)]
      const [wide, high, deep, roof] = [0.56, 0.44, 0.3, 0.26]
      for (let i = 0; i < hull; i++) {
        const [a, b, d, e] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        let x
        let y
        let z
        if (a < 0.3) {
          ;[x, y, z] = [(b - 0.5) * 2 * wide, d * high, e < 0.75 ? deep : -deep]
        } else if (a < 0.46) {
          ;[x, y, z] = [e < 0.5 ? -wide : wide, d * high, (b - 0.5) * 2 * deep]
        } else if (a < 0.86) {
          // The roof, and its eaves.
          const up = Math.sqrt(d)
          ;[x, y, z] = [
            (b - 0.5) * 2.24 * wide,
            high + (1 - up) * roof,
            (e < 0.7 ? 1 : -1) * up * deep * 1.2,
          ]
        } else {
          // The beams that outline it.
          const n = Math.floor(b * 6)
          if (n < 2) [x, y, z] = [(d - 0.5) * 2 * wide, n * high, deep + 0.01]
          else if (n < 4) [x, y, z] = [(n === 2 ? -1 : 1) * wide, d * high, deep + 0.01]
          else if (n === 4) [x, y, z] = [(d - 0.5) * 2.24 * wide, high + roof, 0]
          else [x, y, z] = [(d - 0.5) * 2 * 0.1, 0.12 + e * 0.17, deep + 0.015]
        }
        const window = a >= 0.86 && Math.floor(b * 6) === 5
        const row = Math.floor(y * 14) / 14
        const plank = fract(row * 7.3) > 0.5 ? tones.main : tones.deep
        const tone = window ? tones.second : blend(plank, tones.second, rise * (0.02 + 0.09 * e))
        const [px, py] = [x * c - (y - 0.1) * s, (y - 0.1) * c + x * s + 0.1]
        pen.put(
          i,
          px,
          base + py,
          z,
          0.05,
          tone,
          0.97,
          undefined,
          tilt,
          window ? 0.2 : ink * (1 - 0.35 * rise),
        )
      }
      for (let i = hull; i < water; i++) {
        const [a, b, d, e] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const r = 1.32 * Math.sqrt(a)
        const w = b * TAU + t * 0.03
        const [x, z] = [Math.cos(w) * r, Math.sin(w) * r]
        const swell =
          (0.025 + 0.05 * rise) * (Math.sin(x * 5 + t * 1.6) + Math.sin(z * 4 - t * 1.2 + x * 2))
        const top = d < 0.62
        const y = top ? level + swell : lerp(FLOOR, level, e)
        const crest = top ? smoothstep(0.03, 0.13, swell) : 0
        const tone = blend(e > 0.5 ? tones.third : [0.05, 0.27, 0.5], [0.5, 0.66, 0.8], crest)
        pen.put(
          i,
          x,
          y,
          z,
          0.044,
          tone,
          (top ? 0.8 : 0.4) * (rise > 0.01 || top ? 1 : 0.4),
          undefined,
          e * 6,
        )
      }
      pen.dust(water, tones.pale, 0.3)
    },
  })
}

/** A piece of wood, and what is left when each of its elements has been drawn out. */
function wood({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const [plank, power] = share(count, 0.86, 0.07)
  const parts = [
    { tone: [0.3, 0.14, 0.04], x: -0.92, y: -0.78 }, // earth
    { tone: [0.03, 0.22, 0.6], x: 0.92, y: -0.78 }, // water
    { tone: [0.4, 0.5, 0.6], x: -0.92, y: 0.72 }, // air
    { tone: [0.8, 0.17, 0.02], x: 0.92, y: 0.72 }, // fire
  ]
  const out = [0, 0, 0, 0]
  let drawn_ = 0
  const form = { level: 0.3, colour: [1, 0.76, 0.42], dim: 1 }
  return Object.assign(form, {
    update(dt, hand) {
      if (
        hand.tap ||
        (hand.on && hand.held > 0.1 && Math.hypot(hand.dx, hand.dy) > 0.02 && this.ready)
      ) {
        this.ready = false
        drawn_ = (drawn_ + 1) % 5
        feel(drawn_ === 4 ? "firm" : "choice")
      }
      if (!hand.on) this.ready = true
      for (let k = 0; k < 4; k++) out[k] = damp(out[k], k < drawn_ ? 1 : 0, 2.3, dt)
      const bare = out[0] * out[1] * out[2] * out[3]
      form.level = 0.3 + 0.9 * bare
      form.dim = 1 - 0.55 * bare
      form.bare = bare
    },
    place() {
      const t = pen.time
      const { bare } = form
      const [long, high, deep] = [0.98, 0.21, 0.17]
      for (let i = 0; i < plank; i++) {
        const k = i % 4
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const { tone, x, y } = parts[k]
        // In the wood they lie together, and together they look like its grain.
        const grain = Math.floor(b * 11) / 11
        const gx = (a - 0.5) * 2 * long
        const bend = 0.02 * Math.sin(gx * 4 + grain * 9)
        const gy = (grain - 0.45) * 2 * high + bend
        const gz =
          (c < 0.55 ? 1 : c < 0.75 ? -1 : 0) * deep + (c >= 0.75 ? (d - 0.5) * 2 * deep : 0)
        const dark = 0.75 + 0.5 * fract(grain * 6.1 + 0.2)
        const wooden = [0.2 * dark, 0.085 * dark, 0.028 * dark]
        const p = soft(clamp(out[k] * 1.5 - d * 0.5, 0, 1))
        const r = 0.24 * Math.cbrt(c)
        const [w, v] = [a * TAU + t * (0.4 + 0.2 * k), Math.acos(2 * b - 1)]
        const bx = x + Math.sin(v) * Math.cos(w) * r
        const by = y + Math.cos(v) * r + 0.03 * Math.sin(t + k)
        const bz = Math.sin(v) * Math.sin(w) * r
        const arc = Math.sin(p * Math.PI) * 0.2
        const hue = blend(wooden, tone, 0.12 + 0.88 * p)
        pen.put(
          i,
          lerp(gx, bx, p),
          lerp(gy, by, p),
          lerp(gz, bz, p) + arc,
          0.044,
          hue,
          0.95,
          undefined,
          p * a * 6,
        )
      }
      // The power that joined them has no other body.
      shine(pen, plank, 0, 0, 0, 0.6 + 1.7 * bare, tones.second, 0.75 * bare)
      for (let i = plank + 1; i < power; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const u = fract(a + t * 0.07)
        const x = (u - 0.5) * 1.7 * long
        const y = 0.05 * Math.sin(x * 6 + t * 2) + (b - 0.5) * 0.07
        const alpha = bare * Math.min(1, u * 8, (1 - u) * 8)
        pen.put(i, x, y, (c - 0.5) * 0.08, 0.05, tones.second, alpha, undefined, 0, ink * 0.2)
      }
      pen.dust(power, tones.pale, 0.3)
    },
  })
}

/** A wall of iron, and windows struck in it. */
function windows({ pen, tones, feel }) {
  const { count, dice } = pen
  const [wall, rays] = share(count, 0.84, 0.13)
  const MOST = 9
  const holes = []
  const form = { level: 0.1, colour: [1, 0.82, 0.52], dim: 0.42 }
  const iron = [0.045, 0.05, 0.065]
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.tap && Math.abs(hand.x) < 1.15 && Math.abs(hand.y - 0.05) < 0.95) {
        holes.push({
          x: clamp(hand.x, -0.98, 0.98),
          y: clamp(hand.y, -0.66, 0.76),
          at: 0,
          shut: false,
        })
        const open = holes.filter((hole) => !hole.shut)
        if (open.length > MOST) open[0].shut = true
        feel("firm")
      }
      for (const hole of holes) hole.at = clamp(hole.at + (hole.shut ? -dt / 2 : dt / 0.45), 0, 1)
      for (let k = holes.length - 1; k >= 0; k--) {
        if (holes[k].shut && holes[k].at <= 0) holes.splice(k, 1)
      }
      const through = holes.reduce((sum, hole) => sum + hole.at, 0)
      form.level = 0.08 + 0.15 * through
      form.dim = 0.42 + 0.03 * through
    },
    place() {
      const t = pen.time
      const rows = 30
      for (let i = 0; i < wall; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const row = Math.floor(b * rows)
        let x = (fract(a + (row % 2) * 0.01) - 0.5) * 2.36
        let y = (row / (rows - 1) - 0.5) * 1.86 + 0.05
        let z = (c - 0.5) * 0.08
        let glint = 0
        for (const hole of holes) {
          const [ox, oy] = [x - hole.x, y - hole.y]
          const r = Math.hypot(ox, oy)
          const wide = 0.17 * soft(hole.at)
          if (r < 0.42) {
            const to = Math.sqrt(r * r + wide * wide)
            const push = to / Math.max(r, 1e-3)
            x = hole.x + ox * push
            y = hole.y + oy * push
            z += 0.1 * Math.exp(-(((to - wide) / 0.05) ** 2)) * hole.at
            glint = Math.max(glint, Math.exp(-(((to - wide) / 0.045) ** 2)) * hole.at)
          }
        }
        const tone = blend(iron, tones.second, glint * 0.9)
        const shade = 0.97 - 0.1 * d
        pen.put(i, x, y, z, 0.068, tone, shade, undefined, 0, 1 - 0.6 * glint)
      }
      const each = Math.floor((rays - wall) / MOST)
      for (let i = wall; i < rays; i++) {
        const k = Math.floor((i - wall) / each)
        const hole = holes[k]
        if (!hole) {
          pen.put(i, 0, 0, -0.1, 0.01, tones.second, 0)
          continue
        }
        const m = (i - wall) % each
        const on = soft(hole.at)
        if (m < 2) {
          shine(
            pen,
            i,
            hole.x,
            hole.y,
            m ? 0.03 : -0.05,
            m ? 0.95 : 0.42,
            m ? tones.second : WHITE,
            (m ? 0.4 : 1) * on,
          )
          continue
        }
        // Beams that come through toward the visitor, and letters that ride on them.
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const u = fract(a + t * (0.12 + 0.1 * b))
        const w = c * TAU
        const spread = 0.09 + 0.38 * u
        const x = hole.x + Math.cos(w) * spread * b + 0.16 * u * hole.x
        const y = hole.y + Math.sin(w) * spread * b - 0.34 * u
        const alpha = on * 0.9 * Math.min(1, u * 8) * (1 - u)
        pen.put(i, x, y, u * 1.25, 0.03, tones.second, alpha, undefined, a * 6, 0)
      }
      pen.dust(rays, tones.pale, 0.14)
    },
  })
}

/* ---------------------------------------------------------------- 5: the Rebbe Rashab */

/** The lamplighter's round. */
function lamps({ pen, tones, feel }) {
  const { count, dice } = pen
  const LAMPS = 7
  const [posts, heads, torch, snow] = share(count, 0.4, 0.3, 0.1, 0.16)
  const at = Array.from({ length: LAMPS }, (_, k) => {
    const w = (k / (LAMPS - 1) - 0.5) * 2
    return { x: w * 1.12, y: 0.42 + 0.3 * (1 - w * w), z: -0.35 * (1 - w * w), lit: 0, on: false }
  })
  const flameAt = [-1.0, -0.55]
  const form = { level: 0.3, colour: tones.main, dim: 0.5 }
  let rest = 0
  return Object.assign(form, {
    update(dt, hand, t) {
      if (hand.on || hand.tap) {
        flameAt[0] = damp(flameAt[0], clamp(hand.x, -1.25, 1.25), 11, dt)
        flameAt[1] = damp(flameAt[1], clamp(hand.y, -1.1, 1.05), 11, dt)
      } else {
        const wait = [-0.95 + 0.04 * Math.sin(t), -0.5 + 0.03 * Math.sin(t * 1.7)]
        flameAt[0] = damp(flameAt[0], wait[0], 1.1, dt)
        flameAt[1] = damp(flameAt[1], wait[1], 1.1, dt)
      }
      for (const lamp of at) {
        const close = Math.hypot(flameAt[0] - lamp.x, flameAt[1] - lamp.y) < 0.17
        if (!lamp.on && (close || (hand.tap && near(hand, lamp.x, lamp.y, 0.2)))) {
          lamp.on = true
          feel("choice")
        }
        lamp.lit = damp(lamp.lit, lamp.on ? 1 : 0, lamp.on ? 3.2 : 1, dt)
      }
      // When the whole street has shone for a while, evening comes again.
      rest = at.every((lamp) => lamp.on) ? rest + dt : 0
      if (rest > 14) for (const lamp of at) lamp.on = false
      form.level = 0.22 + 0.16 * at.reduce((sum, lamp) => sum + lamp.lit, 0)
      form.dim = 0.5 + 0.06 * at.reduce((sum, lamp) => sum + lamp.lit, 0)
    },
    place() {
      const t = pen.time
      const iron = [0.3, 0.34, 0.44]
      for (let i = 0; i < posts; i++) {
        const lamp = at[i % LAMPS]
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const y = lerp(FLOOR, lamp.y - 0.12, a)
        const foot = 0.05 * Math.exp(-(y - FLOOR) * 9)
        const r = 0.014 + foot
        const w = b * TAU
        const shone = lamp.lit * Math.exp(-(lamp.y - y) * 1.9)
        const tone = blend(iron, tones.main, shone)
        pen.put(
          i,
          lamp.x + Math.cos(w) * r,
          y,
          lamp.z + Math.sin(w) * r,
          0.026,
          tone,
          0.6 + 0.35 * shone + c * 0.05,
        )
      }
      for (let i = posts; i < heads; i++) {
        const lamp = at[i % LAMPS]
        const m = Math.floor((i - posts) / LAMPS)
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        if (m === 0) {
          shine(pen, i, lamp.x, lamp.y, lamp.z, 0.95 * lamp.lit + 0.01, tones.main, 0.6 * lamp.lit)
          continue
        }
        if (d < 0.45) {
          // The lantern: four panes under a small roof.
          const h = c * 0.2 - 0.1
          const wide = b < 0.25 ? (1 - c) * 0.09 : 0.055 + 0.18 * (h + 0.1)
          const y = b < 0.25 ? lamp.y + 0.1 + c * 0.08 : lamp.y + h
          const w = (Math.floor(a * 4) / 4) * TAU + 0.78
          const tone = blend(iron, tones.main, lamp.lit * 0.7)
          const x = lamp.x + Math.cos(w) * wide
          pen.put(i, x, y, lamp.z + Math.sin(w) * wide, 0.024, tone, 0.85)
        } else {
          burn(pen, i, {
            x: lamp.x,
            y: lamp.y - 0.08,
            z: lamp.z,
            high: 0.19,
            wide: 0.04,
            power: lamp.lit,
            size: 0.024,
          })
        }
      }
      const [fx, fy] = flameAt
      shine(pen, heads, fx, fy + 0.03, 0.05, 0.42, tones.third, 0.55)
      for (let i = heads + 1; i < torch; i++) {
        if (i % 3) {
          burn(pen, i, { x: fx, y: fy - 0.02, z: 0.05, high: 0.17, wide: 0.034, size: 0.024 })
        } else {
          // The long pole it is carried on.
          const u = dice[i * 4]
          const x = lerp(fx, fx * 0.5, u)
          pen.put(
            i,
            x,
            lerp(fy - 0.02, FLOOR + 0.1, u),
            lerp(0.05, 0.55, u),
            0.02,
            [0.55, 0.4, 0.26],
            0.7,
          )
        }
      }
      for (let i = torch; i < snow; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const u = fract(a + t * (0.025 + 0.02 * d))
        const x = (b - 0.5) * 2.7 + 0.08 * Math.sin(t * 0.7 + c * 20)
        const y = lerp(1.35, FLOOR, u)
        let warm = 0
        for (const lamp of at)
          warm += lamp.lit * Math.exp(-((x - lamp.x) ** 2 + (y - lamp.y) ** 2) * 9)
        const tone = blend(tones.second, tones.main, warm)
        pen.put(
          i,
          x,
          y,
          (c - 0.5) * 1.6,
          0.02,
          tone,
          (0.28 + 0.6 * Math.min(1, warm)) * Math.min(1, u * 6, (1 - u) * 6),
        )
      }
      pen.dust(snow, tones.second, 0.2)
    },
  })
}

/** A river that is wide and can run dry, and a spring that only drips. */
function spring({ pen, tones, feel }) {
  const { count, dice } = pen
  const [rock, drip, flow, bed] = share(count, 0.2, 0.12, 0.42, 0.2)
  const FLOWS = [1, 0.52, 0.14, 0]
  let season = 0
  let now = 1
  const form = { level: 0.45, colour: tones.second, dim: 0.75 }
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.tap) {
        season = (season + 1) % FLOWS.length
        feel("choice")
      }
      now = damp(now, FLOWS[season], 1.1, dt)
    },
    place() {
      const t = pen.time
      for (let i = 0; i < rock; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const w = a * TAU
        const h = b
        const r = (0.33 - 0.17 * h + 0.05 * Math.sin(w * 3 + h * 7)) * (0.75 + 0.25 * d)
        const tone = blend([0.3, 0.33, 0.42], tones.pale, c * 0.35)
        pen.put(i, -0.86 + Math.cos(w) * r, FLOOR + h * 1.25, Math.sin(w) * r, 0.04, tone, 0.72)
      }
      for (let i = rock; i < drip; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        if (i < rock + 2) {
          shine(pen, i, -0.6, i === rock ? -0.32 : FLOOR + 0.06, 0.12, 0.5, tones.main, 0.5)
          continue
        }
        // Drop after drop, always at the same pace.
        const n = Math.floor(a * 5)
        const u = fract(t * 0.42 + n / 5)
        const y = lerp(-0.32, FLOOR + 0.05, u * u)
        if (d < 0.6) {
          const r = 0.024 * Math.cbrt(c)
          const w = b * TAU
          pen.put(
            i,
            -0.58 + Math.cos(w) * r,
            y + Math.sin(w) * r * 1.5,
            0.14 + (c - 0.5) * 0.03,
            0.024,
            tones.main,
            1,
          )
        } else {
          // And rings on the small pool it keeps.
          const r = 0.05 + 0.2 * fract(u + c * 0.2)
          const w = b * TAU
          const alpha = 0.85 * (1 - r / 0.26)
          pen.put(
            i,
            -0.56 + Math.cos(w) * r,
            FLOOR + 0.03,
            0.16 + Math.sin(w) * r * 0.8,
            0.026,
            tones.main,
            alpha,
          )
        }
      }
      /** Where the river runs: from far behind, in a wide bend, toward the visitor. */
      const course = (u) => [0.38 + 0.34 * Math.sin(u * 3.1 + 0.4), lerp(-1.15, 1.1, u)]
      for (let i = drip; i < flow; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const u = fract(a + t * (0.05 + 0.05 * d))
        const [x, z] = course(u)
        const wide = 0.44 * (0.25 + 0.75 * now)
        const side = (b - 0.5) * 2
        const y =
          FLOOR +
          0.02 +
          (0.12 + 0.2 * now) * c * now +
          0.03 * now * Math.sin(u * 30 - t * 4 + b * 5)
        const alive = smoothstep(0, 0.06, now * 1.05 - d * (1 - now) * 1.02)
        const fade = Math.min(1, u * 8, (1 - u) * 8)
        const tone = c > 0.8 ? tones.pale : tones.second
        pen.put(i, x + side * wide, y, z, 0.04, tone, 0.85 * fade * alive, undefined, d * 6)
      }
      for (let i = flow; i < bed; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const [x, z] = course(a)
        const fade = Math.min(1, a * 8, (1 - a) * 8)
        const cracked = Math.sin(a * 70 + b * 30) > 0.2 ? 1 : 0.4
        const tone = blend([0.26, 0.17, 0.1], [0.5, 0.35, 0.2], c)
        pen.put(
          i,
          x + (b - 0.5) * 0.98,
          FLOOR + 0.012,
          z,
          0.036,
          tone,
          0.75 * fade * cracked * (1 - 0.75 * now),
        )
      }
      pen.dust(bed, tones.second, 0.24)
    },
  })
}

/** A coal, which a breath makes glow and which is used up; a flint, which has to be struck. */
function flint({ pen, tones, feel }) {
  const { count, dice } = pen
  const [coal, ash, stone, sparks] = share(count, 0.26, 0.06, 0.26, 0.3)
  const OFF = 0.6
  let glow = 0.25
  let left = 1 // how much of the coal there still is
  let out = 0
  const strikes = [] // seconds since each of the last few
  const form = { level: 0.3, colour: tones.third, dim: 0.55 }
  return Object.assign(form, {
    update(dt, hand) {
      const breath = hand.on && hand.x < 0
      if (hand.tap || (hand.on && hand.held < dt * 1.5)) {
        if (hand.x > 0 && (!strikes.length || strikes[0] > 0.25)) {
          strikes.unshift(0)
          if (strikes.length > 4) strikes.pop()
          feel("firm")
        } else if (hand.tap && hand.x < 0) glow = Math.min(1, glow + 0.45)
      }
      if (left > 0.02) {
        glow = damp(glow, breath ? 1 : 0.22, breath ? 2.4 : 0.8, dt)
        left = Math.max(0, left - dt * 0.13 * Math.max(0, glow - 0.24))
      } else {
        glow = damp(glow, 0, 1.4, dt)
        out += dt
        // After a while somebody lays a new one.
        if (out > 9) {
          left = 1
          out = 0
          glow = 0.25
        }
      }
      strikes.forEach((_, k) => (strikes[k] += dt))
      const flash = strikes.length ? Math.exp(-strikes[0] * 2.2) : 0
      form.level = 0.15 + 0.55 * glow * left + 1.5 * flash
      form.colour = [...blend(tones.third, tones.pale, flash)]
    },
    place() {
      const t = pen.time
      const size = 0.31 * Math.cbrt(Math.max(left, 0.001))
      for (let i = 0; i < coal; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        if (i === 0) {
          shine(pen, i, -OFF, -0.85, 0, 0.6 + 0.9 * glow * left, tones.third, 0.75 * glow * left)
          continue
        }
        const [w, v] = [a * TAU, Math.acos(2 * b - 1)]
        const lump = 1 + 0.14 * Math.sin(w * 3) * Math.sin(v * 4)
        const r = size * lump * (0.7 + 0.3 * Math.cbrt(c))
        const heat = clamp(
          glow * (0.7 + 0.6 * Math.sin(t * 2.2 + w * 4 + v * 5)) + (d - 0.6) * 0.3,
          0,
          1,
        )
        const tone =
          heat < 0.5
            ? blend([0.1, 0.07, 0.08], FIRE.edge, heat * 2)
            : blend(FIRE.edge, FIRE.core, heat * 2 - 1)
        const x = -OFF + Math.sin(v) * Math.cos(w) * r
        pen.put(
          i,
          x,
          -0.95 + Math.cos(v) * r * 0.75,
          Math.sin(v) * Math.sin(w) * r,
          0.036,
          tone,
          left > 0.02 ? 0.92 : 0,
        )
      }
      for (let i = coal; i < ash; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const r = 0.34 * Math.sqrt(b)
        pen.put(
          i,
          -OFF + Math.cos(a * TAU) * r,
          FLOOR + 0.02 + 0.05 * c * (1 - r * 2),
          Math.sin(a * TAU) * r,
          0.03,
          [0.42, 0.42, 0.46],
          0.7 * (1 - left),
        )
      }
      for (let i = ash; i < stone; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const [w, v] = [a * TAU, Math.acos(2 * b - 1)]
        // Hard, with flat faces where it was broken.
        const face =
          0.82 + 0.18 * Math.abs(Math.sin(w * 2.5 + 0.6)) + 0.1 * Math.abs(Math.cos(v * 3))
        const r = 0.33 * face * (0.88 + 0.12 * c)
        const tone = blend(
          [0.24, 0.29, 0.4],
          tones.second,
          0.5 * Math.max(0, Math.sin(w * 2.5 + v * 2)) + 0.15 * d,
        )
        const x = OFF + Math.sin(v) * Math.cos(w) * r
        pen.put(
          i,
          x,
          -0.92 + Math.cos(v) * r,
          Math.sin(v) * Math.sin(w) * r * 0.8,
          0.036,
          tone,
          0.85,
        )
      }
      const flash = strikes.length ? Math.exp(-strikes[0] * 3) : 0
      shine(pen, stone, OFF - 0.1, -0.62, 0.15, 1.7 * flash + 0.01, tones.pale, 0.9 * flash)
      const each = Math.floor((sparks - stone) / 4)
      for (let i = stone + 1; i < sparks; i++) {
        const since = strikes[Math.min(3, Math.floor((i - stone) / each))] ?? 9
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const life = 0.7 + 1.1 * d
        const k = since / life
        // Off upward and outward, and down again in an arc.
        const w = a * TAU
        const fast = 0.35 + 1.0 * b
        const x = OFF - 0.1 + Math.cos(w) * fast * since * 0.75
        const y = Math.max(FLOOR + 0.02, -0.62 + (0.6 + 1.5 * c) * since - 1.5 * since * since)
        const tone = blend(tones.pale, tones.third, k)
        pen.put(
          i,
          x,
          y,
          0.15 + Math.sin(w) * fast * since * 0.6,
          0.032,
          tone,
          k < 1 ? (1 - k) ** 0.7 : 0,
          undefined,
          w + since * 6,
        )
      }
      pen.dust(sparks, tones.second, 0.18)
    },
  })
}

/** A rope of many strands: one parts, and is tied again. */
function rope({ pen, tones, feel }) {
  const { count, dice } = pen
  const STRANDS = 13
  const [strands] = share(count, 0.94)
  const [TOP, FOOT] = [1.22, FLOOR]
  const state = Array.from({ length: STRANDS }, () => ({ parted: 0, goal: 0, tied: 0, at: 0 }))
  let next = 0
  let open = -1
  const form = { level: 0.7, colour: tones.main, dim: 0.8 }
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.tap) {
        if (open < 0) {
          open = (next * 5 + 2) % STRANDS
          next++
          const one = state[open]
          one.at = clamp(hand.y, -0.75, 0.75)
          one.goal = 1
          one.tied = 0
          feel("light")
        } else {
          state[open].goal = 0
          state[open].tieing = true
          open = -1
          feel("firm")
        }
      }
      let whole = 0
      for (const one of state) {
        one.parted = damp(one.parted, one.goal, one.goal ? 2.6 : 3.4, dt)
        if (one.tieing) one.tied = damp(one.tied, 1, 2.4, dt)
        whole += 1 - one.parted
      }
      form.level = 0.72 * (whole / STRANDS) ** 4 + 0.02 * Math.sin(pen.time * 2)
    },
    place() {
      const t = pen.time
      const each = Math.floor(strands / STRANDS)
      const parted = state.reduce((sum, one) => sum + one.parted, 0)
      const alive = 1 - 0.7 * Math.min(1, parted)
      for (let i = 0; i < strands; i++) {
        const k = Math.min(STRANDS - 1, Math.floor(i / each))
        const one = state[k]
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const y = lerp(FOOT, TOP, a)
        // Wound round its fellows; a few run in the middle.
        const inner = k < 3
        const w = (k / (inner ? 3 : 10)) * TAU + y * 4.4 + t * 0.12
        let r = inner ? 0.045 : 0.125
        const far = y - one.at
        // Where it has parted, the two ends spring away from the rope.
        const loose = one.parted * Math.exp(-Math.abs(far) * 2.6)
        r += loose * (0.42 + 0.16 * Math.sin(Math.abs(far) * 9 + t * 2))
        const gap = one.parted * 0.16 * Math.exp(-Math.abs(far) * 3) * Math.sign(far)
        // Where it was tied again it is doubled over, and thicker.
        const knot = one.tied * Math.exp(-((far / 0.055) ** 2))
        const own = 0.022 * Math.sqrt(b) * (1 + 1.7 * knot)
        const v = c * TAU + knot * y * 60
        const x = Math.cos(w) * (r + own * Math.cos(v) + knot * 0.035)
        const z = Math.sin(w) * (r + own * Math.cos(v) + knot * 0.035)
        const cut = one.parted > 0.5 && Math.abs(far) < 0.06 * one.parted ? 0 : 1
        const run = Math.exp(-(((fract(a - t * 0.13 + 0.02 * k) - 0.5) / 0.09) ** 2))
        const tone = blend(
          knot > 0.2 ? tones.pale : d > 0.6 ? tones.main : [0.78, 0.5, 0.22],
          WHITE,
          0.75 * run * alive,
        )
        const front = z > -0.03 ? 1 : 0.55
        const alpha =
          (0.3 + 0.32 * alive + 0.36 * run * alive + 0.3 * knot + 0.5 * loose) * front * cut
        pen.put(
          i,
          x,
          y + gap + own * Math.sin(v),
          z,
          0.026 + 0.012 * knot,
          tone,
          alpha,
          undefined,
          0.6 + (d - 0.5),
        )
      }
      shine(pen, strands, 0, TOP + 0.05, 0, 0.9, tones.main, 0.35 * alive)
      pen.dust(strands + 1, tones.main, 0.26)
    },
  })
}

/* --------------------------------------------------------- 6: the Frierdiker Rebbe */

/** Seven heavens, and a light that is brought down through them to the garden. */
function heavens({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const HEAVENS = 7
  const [rings, light, garden] = share(count, 0.46, 0.09, 0.4)
  const [TOP, LOW] = [1.1, -1.16]
  const high = (k) => lerp(TOP, LOW, k / HEAVENS)
  let at = 0 // 0 in the seventh heaven, 7 on the earth
  let goal = 0 // and where it is going
  let step = 0
  let bloom = 0
  const form = { level: 0.5, colour: tones.second, dim: 0.9 }
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.on && hand.held > 0.15) {
        goal = clamp(((TOP - hand.y) / (TOP - LOW)) * HEAVENS, 0, HEAVENS)
      } else if (hand.tap) goal = goal >= HEAVENS ? 0 : Math.min(HEAVENS, Math.round(goal) + 1)
      else if (!hand.on) goal = Math.round(goal)
      // It cannot be snatched down: one heaven after the other.
      at += clamp((goal - at) * 6, -4, 3.2) * dt
      const now = Math.round(at)
      if (now !== step) {
        feel(now === HEAVENS ? "firm" : "light")
        step = now
      }
      bloom = damp(bloom, at > 6.7 ? 1 : 0, at > 6.7 ? 1.1 : 0.7, dt)
      form.level = 0.45 + 0.65 * bloom
    },
    place() {
      const t = pen.time
      for (let i = 0; i < rings; i++) {
        const k = i % HEAVENS
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const r = 0.42 + 0.1 * k + (b - 0.5) * 0.05
        const w = a * TAU + t * 0.09 * (k % 2 ? -1 : 1)
        const passed = soft(clamp(at - k + 0.5, 0, 1))
        const here = Math.exp(-((at - k) ** 2) * 3)
        const tone = blend(
          k % 2 ? tones.pale : [0.94, 0.95, 1],
          tones.second,
          Math.max(here, passed * 0.8),
        )
        const y = high(k) + 0.02 * Math.sin(w * 3 + t)
        const alpha = (0.72 + 0.28 * Math.max(here, passed * 0.7)) * (Math.sin(w) < 0 ? 0.7 : 1)
        pen.put(
          i,
          Math.cos(w) * r,
          y,
          Math.sin(w) * r,
          0.034 + 0.01 * here,
          tone,
          alpha,
          undefined,
          0,
          ink * (1 - 0.6 * here),
        )
      }
      const y = lerp(TOP, LOW, at / HEAVENS)
      shine(pen, rings, 0, y, 0, 1.3 + 0.8 * bloom, tones.second, 0.6)
      shine(pen, rings + 1, 0, y, 0, 0.5, FIRE.core, 0.95)
      for (let i = rings + 2; i < light; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const r = 0.12 * Math.cbrt(c)
        const [w, v] = [a * TAU + t, Math.acos(2 * b - 1)]
        pen.put(
          i,
          Math.sin(v) * Math.cos(w) * r,
          y + Math.cos(v) * r,
          Math.sin(v) * Math.sin(w) * r,
          0.034,
          tones.second,
          0.95,
          undefined,
          0,
          ink * 0.4,
        )
      }
      const FLOWERS = 19
      const hues = [
        tones.third,
        tones.second,
        [0.42, 0.16, 0.5],
        [0.75, 0.2, 0.08],
        [0.6, 0.6, 0.7],
      ]
      for (let i = light; i < garden; i++) {
        const k = i % FLOWERS
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const place = Math.sqrt((k + 0.6) / FLOWERS) * 1.2
        const w = k * 2.4
        const [fx, fz] = [Math.cos(w) * place, Math.sin(w) * place]
        const grown = soft(clamp(bloom * 1.7 - (place / 1.2) * 0.7, 0, 1))
        const tall = (0.16 + 0.24 * fract(k * 0.618)) * grown
        const sway = 0.03 * Math.sin(t * 1.1 + k) * grown
        if (b < 0.35) {
          const u = c
          pen.put(
            i,
            fx + sway * u,
            FLOOR + 0.02 + tall * u,
            fz,
            0.026,
            [0.06, 0.24, 0.04],
            0.9 * grown + 0.12,
          )
          continue
        }
        const p = a * TAU
        const petals = 0.5 + 0.5 * Math.abs(Math.cos(p * 2.5))
        const r = 0.1 * grown * petals * Math.sqrt(c)
        const heart = c < 0.12
        const tone = heart ? [0.85, 0.55, 0.04] : hues[k % hues.length]
        pen.put(
          i,
          fx + sway + Math.cos(p) * r,
          FLOOR + 0.03 + tall + r * 0.35,
          fz + Math.sin(p) * r,
          0.03,
          tone,
          0.95 * grown,
        )
      }
      pen.dust(garden, tones.pale, 0.35)
    },
  })
}

/** The same three letters, turned from a lie to a bond, and to the boards of a dwelling. */
function boards({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const [large, planks] = share(count, 0.74, 0.2)
  const each = Math.floor(large / 3)
  const letters = ["ש", "ק", "ר"].map((letter) => drawn(letter, each, 700))
  // Where each of the three stands in the three words, from the right (0) to the left (2).
  const WORDS = [
    [0, 1, 2], // sheker
    [1, 0, 2], // kesher
    [2, 0, 1], // keresh
  ]
  const at = [0, 1, 2]
  let word = 0
  let since = 9
  let gold = 0
  const form = { level: 0.3, colour: tones.second, dim: 1 }
  const lead = [0.13, 0.13, 0.15]
  return Object.assign(form, {
    update(dt, hand) {
      since += dt
      if (since > 0.9 && (hand.tap || (hand.on && Math.abs(hand.dx) > 0.02))) {
        word = (word + 1) % 3
        since = 0
        feel(word ? "firm" : "choice")
      }
      for (let k = 0; k < 3; k++) at[k] = damp(at[k], WORDS[word][k], 3.6, dt)
      gold = damp(gold, word / 2, 2, dt)
      form.level = 0.2 + 0.75 * gold
      form.dim = 1 - 0.18 * gold
    },
    place() {
      const t = pen.time
      const scale = 1.02
      for (let i = 0; i < each * 3; i++) {
        const k = Math.floor(i / each)
        const m = i % each
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const { at: shape } = letters[k]
        const goal = WORDS[word][k]
        // On the way to its new place a letter turns about itself, and passes before or behind.
        const off = at[k] - goal
        const turn = off * Math.PI
        const x0 = shape[m * 2] * scale
        const z0 = (c - 0.5) * 0.12
        const x = (1 - at[k]) * 0.78 + x0 * Math.cos(turn) + z0 * Math.sin(turn)
        const z =
          z0 * Math.cos(turn) -
          x0 * Math.sin(turn) +
          Math.sin(off * Math.PI) * 0.35 * (k - 1 || 0.5)
        const y = shape[m * 2 + 1] * scale - 0.33 + 0.015 * Math.sin(t * 1.2 + k)
        const tone = blend(lead, tones.second, gold * 1.15 - 0.1 * a)
        pen.put(i, x, y, z, 0.034, tone, 0.95, undefined, (b - 0.5) * 0.7, ink * (1 - 0.35 * gold))
      }
      for (let i = each * 3; i < large; i++) pen.put(i, 0, 0, 0, 0.01, lead, 0)
      // Behind the last of the words stand the boards themselves, side by side.
      const up = soft(clamp(gold * 2 - 1, 0, 1))
      const BOARDS = 10
      for (let i = large; i < planks; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const k = Math.floor(a * BOARDS)
        const edge = d < 0.5 ? (b < 0.5 ? -0.5 : 0.5) : b - 0.5
        const x = ((k + 0.5) / BOARDS - 0.5) * 2.4 + edge * 0.2
        const tall = 1.75 * soft(clamp(up * 1.8 - (k / BOARDS) * 0.8, 0, 1))
        const y = FLOOR + 0.02 + tall * (d >= 0.5 && d < 0.6 ? 1 : c)
        pen.put(i, x, y, -0.42, 0.034, tones.second, 0.8 * up, undefined, 0, ink)
      }
      pen.dust(planks, tones.pale, 0.35)
    },
  })
}

/** The treasury a king opens for one thing only. */
function treasury({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const [doors, frame, gold] = share(count, 0.38, 0.12, 0.46)
  const [HALF, FOOT, HIGH] = [0.62, FLOOR + 0.03, 1.95]
  let open = 0
  let goal = 0
  const form = { level: 0.25, colour: tones.second, dim: 1 }
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.tap || (hand.on && hand.held > 0.1 && Math.abs(hand.dx) > 0.02 && this.ready)) {
        this.ready = false
        goal = goal ? 0 : 1
        feel("firm")
      }
      if (!hand.on) this.ready = true
      open = clamp(open + Math.sign(goal - open) * (dt / 1.8), 0, 1)
      form.level = 0.2 + 1.1 * soft(open)
      form.dim = 1 - 0.32 * soft(open)
    },
    place() {
      const t = pen.time
      const swing = soft(open) * 1.95
      const paint = [0.02, 0.06, 0.3]
      for (let i = 0; i < doors; i++) {
        const way = i % 2 ? 1 : -1
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        const u = a * HALF
        const y = FOOT + b * HIGH
        // Boards, with bands and studs of brass, and a ring to pull.
        const band = Math.abs(fract(b * 4 + 0.5) - 0.5) < 0.05
        const ring = Math.abs(Math.hypot(u - HALF + 0.13, y + 0.42) - 0.06) < 0.014
        const depth = (c - 0.5) * 0.05
        const x = way * (HALF - u * Math.cos(swing) + depth * Math.sin(swing))
        const z = u * Math.sin(swing) + depth * Math.cos(swing) + 0.05
        const tone = band || ring ? tones.second : blend(paint, tones.deep, 0.5 * d)
        pen.put(i, x, y, z, 0.05, tone, 0.96, undefined, 0, ink)
      }
      for (let i = doors; i < frame; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const [x, y] =
          a < 0.42
            ? [-HALF - 0.07, FOOT + b * (HIGH + 0.08)]
            : a < 0.84
              ? [HALF + 0.07, FOOT + b * (HIGH + 0.08)]
              : [(b - 0.5) * 2 * (HALF + 0.12), FOOT + HIGH + 0.08]
        pen.put(
          i,
          x + (c - 0.5) * 0.07,
          y,
          ((a * 50) % 1) * 0.1 - 0.05,
          0.044,
          blend(tones.deep, tones.second, c * 0.5),
          0.95,
          undefined,
          0,
          ink,
        )
      }
      const pour = soft((open - 0.25) / 0.6)
      shine(pen, frame, 0, -0.45, -0.1, 2.0 * pour + 0.01, tones.second, 0.75 * pour)
      shine(pen, frame + 1, 0, -0.45, -0.1, 1.0 * pour + 0.01, FIRE.core, 0.8 * pour)
      for (let i = frame + 2; i < gold; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        // It pours out over the threshold, and is not counted.
        const u = fract(a + t * (0.13 + 0.09 * d))
        const x = (b - 0.5) * lerp(0.9, 2.3, u)
        const from = lerp(-1.2, 0.35, c)
        const y = Math.max(FLOOR + 0.02 + 0.05 * d, from + 0.75 * u - 2.6 * u * u)
        const z = lerp(-0.2, 1.05, u)
        const alpha = pour * Math.min(1, u * 9, (1 - u) * 5)
        const tone = d > 0.7 ? FIRE.core : tones.second
        pen.put(
          i,
          x,
          y,
          z,
          0.034 + 0.016 * d,
          tone,
          0.95 * alpha,
          undefined,
          t * (d - 0.5) * 5 + a * 6,
          ink * 0.45,
        )
      }
      pen.dust(gold, tones.pale, 0.35)
    },
  })
}

/** Bars, which hold a body and not a soul. */
function cage({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const BARS = 12
  const [bars, bands, soul, out] = share(count, 0.4, 0.1, 0.2, 0.27)
  const R = 0.6
  let flare = 0.12
  const form = { level: 0.4, colour: tones.second, dim: 0.8 }
  return Object.assign(form, {
    update(dt, hand, t) {
      if (hand.on || hand.tap) {
        if (flare < 0.3) feel("choice")
        flare = damp(flare, 1, 3.2, dt * (hand.tap ? 6 : 1))
      } else flare = damp(flare, 0.12 + 0.03 * Math.sin(t * 1.3), 0.5, dt)
      form.level = 0.25 + 1.0 * flare
      form.dim = 0.86 - 0.3 * flare
    },
    place() {
      const t = pen.time
      const iron = [0.05, 0.05, 0.06]
      const heart = [0, -0.12]
      for (let i = 0; i < bars; i++) {
        const k = i % BARS
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const w = ((k + 0.5) / BARS) * TAU
        const y = lerp(FLOOR + 0.03, 0.95, a)
        const v = b * TAU
        const hum = flare * 0.006 * Math.sin(t * 40 + k * 2 + a * 9)
        const x = Math.cos(w) * R + Math.cos(v) * 0.014 + hum
        const lit = flare * Math.exp(-((y - heart[1]) ** 2) * 2)
        const tone = blend(iron, tones.second, lit * 0.55)
        pen.put(
          i,
          x,
          y,
          Math.sin(w) * R + Math.sin(v) * 0.014,
          0.04,
          tone,
          0.92 + 0.08 * c,
          undefined,
          Math.PI / 2,
          ink,
        )
      }
      for (let i = bars; i < bands; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const w = a * TAU
        const y = [FLOOR + 0.05, -0.25, 0.95][Math.floor(b * 3)]
        pen.put(
          i,
          Math.cos(w) * R,
          y + (c - 0.5) * 0.03,
          Math.sin(w) * R,
          0.032,
          iron,
          0.92,
          undefined,
          0,
          ink,
        )
      }
      shine(pen, bands, heart[0], heart[1], 0, 0.7 + 1.9 * flare, tones.second, 0.42 + 0.4 * flare)
      shine(pen, bands + 1, heart[0], heart[1], 0, 0.3 + 0.35 * flare, FIRE.core, 0.95)
      for (let i = bands + 2; i < soul; i++) {
        burn(pen, i, {
          x: 0,
          y: -0.42,
          high: 0.62 + 0.3 * flare,
          wide: 0.13 + 0.05 * flare,
          size: 0.032,
        })
      }
      for (let i = soul; i < out; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        // The light goes out between the bars, to every side.
        const u = fract(a + t * (0.1 + 0.14 * d))
        const [w, v] = [b * TAU, Math.acos(1 - 2 * c)]
        const r = 0.12 + (0.32 + 0.95 * flare) * u
        const alpha = Math.min(1, u * 7) * (1 - u) * (0.35 + 0.65 * flare)
        pen.put(
          i,
          Math.sin(v) * Math.cos(w) * r,
          heart[1] + Math.cos(v) * r * 0.85,
          Math.sin(v) * Math.sin(w) * r,
          0.034,
          tones.second,
          alpha,
          undefined,
          d * 6,
          ink * 0.35,
        )
      }
      pen.dust(out, tones.pale, 0.3)
    },
  })
}

/* ---------------------------------------------------------------------- 7: the Rebbe */

/** Three lights that cannot be taken apart. */
function three({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const [balls, ties] = share(count, 0.62, 0.26)
  const hues = [tones.second, tones.main, tones.third]
  const middle = [0, 0]
  let spun = 0
  let pace = 0.4
  let one = 0 // how far they have come together
  let held = false
  const form = { level: 0.6, colour: tones.second, dim: 0.85 }
  const at = (k) => {
    const w = spun + (k / 3) * TAU
    const r = 0.58 * (1 - 0.86 * soft(one))
    return [
      middle[0] + Math.cos(w) * r,
      middle[1] + Math.sin(w) * r * 0.82,
      Math.sin(w + 1) * r * 0.4,
    ]
  }
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.on) {
        if (!held) feel("choice")
        held = true
        // Whichever is taken hold of, all of them come.
        middle[0] = damp(middle[0], clamp(hand.x, -0.62, 0.62), 5, dt)
        middle[1] = damp(middle[1], clamp(hand.y, -0.62, 0.55), 5, dt)
        one = Math.min(1, one + (hand.held > 0.8 ? dt / 2.2 : 0))
        pace = damp(pace, 1.5, 1.4, dt)
      } else {
        held = false
        middle[0] = damp(middle[0], 0, 1.3, dt)
        middle[1] = damp(middle[1], 0, 1.3, dt)
        one = Math.max(0, one - dt / 2.6)
        pace = damp(pace, 0.4, 1, dt)
      }
      spun += pace * dt
      form.level = 0.55 + 0.7 * one
      form.dim = 0.85 - 0.25 * one
    },
    place() {
      const t = pen.time
      const spots = [at(0), at(1), at(2)]
      for (let i = 0; i < balls; i++) {
        const k = i % 3
        const [x, y, z] = spots[k]
        if (i < 3) {
          shine(
            pen,
            i,
            x,
            y,
            z,
            0.95 + 0.6 * one,
            i === 1 ? [0.3, 0.45, 1] : hues[k],
            0.42 + 0.2 * one,
          )
          continue
        }
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const r = (0.17 + 0.07 * one) * (0.45 + 0.55 * Math.cbrt(c))
        const [w, v] = [a * TAU + t * 0.6 * (k - 1.5), Math.acos(2 * b - 1)]
        const tone = blend(hues[k], tones.second, one)
        const [dx, dy, dz] = [Math.sin(v) * Math.cos(w), Math.cos(v), Math.sin(v) * Math.sin(w)]
        pen.put(
          i,
          x + dx * r,
          y + dy * r,
          z + dz * r,
          0.036,
          tone,
          0.9,
          undefined,
          (a - 0.5) * 0.8,
          ink * (1 - 0.4 * one),
        )
      }
      for (let i = balls; i < ties; i++) {
        const k = i % 3
        const [p, q] = [spots[k], spots[(k + 1) % 3]]
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        const u = fract(a + t * 0.09)
        const w = u * 14 + b * TAU
        const r = 0.035 * Math.sin(Math.PI * u) + 0.008
        const tone = blend(hues[k], hues[(k + 1) % 3], u)
        const x = lerp(p[0], q[0], u) + Math.cos(w) * r
        const y = lerp(p[1], q[1], u) + Math.sin(w) * r
        pen.put(i, x, y, lerp(p[2], q[2], u) + (c - 0.5) * 0.04, 0.026, tone, 0.8 * (1 - 0.6 * one))
      }
      pen.dust(ties, tones.pale, 0.35)
    },
  })
}

/** A dark room, wired to a great light; somewhere in it is the switch. */
function switch_({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const [bulb, wire, torch] = share(count, 0.44, 0.16, 0.12)
  const at = ball(bulb)
  const PLACES = [
    [0.86, -0.52],
    [-0.78, 0.36],
    [0.62, 0.72],
    [-0.9, -0.66],
    [0.95, 0.2],
  ]
  let place = 0
  let on = 0
  let goal = 0
  let hand_ = [0.2, -0.1]
  let searching = 0
  const form = { level: 0.02, colour: [1, 0.86, 0.6], dim: 0.05 }
  return Object.assign(form, {
    at: () => PLACES[place],
    update(dt, hand, t) {
      searching += goal ? 0 : dt
      if (hand.on || hand.over || hand.tap) hand_ = [hand.x, hand.y]
      const [x, y] = PLACES[place]
      if ((hand.tap || hand.on) && this.ready) {
        this.ready = false
        if (!goal && near(hand, x, y, 0.19)) {
          goal = 1
          searching = 0
          feel("firm")
        } else if (goal && hand.tap) {
          goal = 0
          place = (place + 1) % PLACES.length
          feel("choice")
        }
      }
      if (!goal && hand.on && near(hand, x, y, 0.13)) {
        goal = 1
        searching = 0
        this.ready = false
        feel("firm")
      }
      if (!hand.on) this.ready = true
      // A lamp comes on quickly and goes out quickly, with a flicker as it catches.
      on = damp(on, goal, goal ? 7 : 5, dt)
      const catching = goal && on < 0.9 ? 0.6 + 0.4 * Math.sin(t * 50) : 1
      form.level = 0.015 + 1.35 * on * catching
      form.dim = 0.045 + 1.0 * on * catching
    },
    place() {
      const t = pen.time
      const lamp = [0, 0.32]
      const R = 0.42
      for (let i = 0; i < bulb; i++) {
        if (i < 2) {
          shine(
            pen,
            i,
            lamp[0],
            lamp[1],
            0,
            i ? 0.8 : 2.4,
            i ? FIRE.core : tones.second,
            (i ? 0.95 : 0.5) * on,
          )
          continue
        }
        const [ax, ay, az] = at.subarray(i * 3, i * 3 + 3)
        const [a, b] = [dice[i * 4], dice[i * 4 + 1]]
        if (i % 9 === 0) {
          // The thread inside, which is what shines.
          const u = (a - 0.5) * 2
          pen.put(
            i,
            u * 0.16,
            lamp[1] + 0.05 * Math.sin(u * 14),
            0,
            0.03,
            blend([0.3, 0.2, 0.12], WHITE, on),
            0.4 + 0.6 * on,
            undefined,
            0,
            0,
          )
          continue
        }
        // Glass: round above, and drawn in to its neck below.
        const neck = ay < -0.55 ? lerp(1, 0.52, clamp((-0.55 - ay) / 0.45, 0, 1)) : 1
        const y = lamp[1] + ay * R * (ay < 0 ? 1.18 : 1)
        const base = ay < -0.86
        const tone = base ? [0.35, 0.3, 0.2] : blend([0.25, 0.3, 0.42], FIRE.core, on)
        const alpha = (base ? 0.5 : 0.2) + 0.5 * on * (0.6 + 0.4 * Math.sin(b * 40 + t))
        pen.put(
          i,
          ax * R * neck,
          y,
          az * R * neck,
          0.034,
          tone,
          alpha,
          undefined,
          (a - 0.5) * 0.6,
          0,
        )
      }
      const [sx, sy] = PLACES[place]
      for (let i = bulb; i < wire; i++) {
        const [a, b, c] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        // From the lamp to the switch, and from the switch far away to the station.
        const u = a
        let x
        let y
        if (b < 0.5) {
          x = lerp(0, sx, soft(u))
          y = lerp(lamp[1] - R * 1.15, sy, u) - 0.25 * Math.sin(Math.PI * u)
        } else {
          x = lerp(sx, 1.5 * Math.sign(sx), u)
          y = sy - 0.12 * Math.sin(Math.PI * u)
        }
        // Even in the dark something runs in the second of them.
        const run = Math.exp(-(((fract(u - t * 0.4) - 0.5) / 0.08) ** 2))
        const power = b < 0.5 ? on : 0.16 + on
        pen.put(
          i,
          x,
          y,
          (c - 0.5) * 0.02 - 0.05,
          0.02,
          blend([0.2, 0.18, 0.2], tones.second, power * (0.3 + run)),
          0.1 + 0.8 * Math.min(1, power) * (0.35 + 0.65 * run),
          undefined,
          0,
          0,
        )
      }
      const [hx, hy] = hand_
      const dark = 1 - on
      shine(pen, wire, hx, hy, 0.25, 0.75, tones.second, 0.15 * dark)
      for (let i = wire + 1; i < torch; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        if (i % 4 === 0) {
          // The switch: a small plate with a lever. It is seen when the light comes near it.
          const close = Math.exp(-(((hx - sx) ** 2 + (hy - sy) ** 2) * 9))
          const hint = clamp((searching - 7) / 16, 0, 1) * (0.5 + 0.5 * Math.sin(t * 2.4))
          const lever = d < 0.3
          const x =
            sx +
            (lever ? (a - 0.5) * 0.03 : b < 0.5 ? (a - 0.5) * 0.17 : (c < 0.5 ? -1 : 1) * 0.085)
          const y =
            sy +
            (lever
              ? (goal ? 0.02 : -0.05) + b * 0.05
              : b < 0.5
                ? (c < 0.5 ? -1 : 1) * 0.11
                : (a - 0.5) * 0.22)
          pen.put(
            i,
            x,
            y,
            0.02,
            0.024,
            tones.second,
            Math.max(0.95 * close, 0.6 * hint, on),
            undefined,
            0,
            0,
          )
          continue
        }
        // Letters that go with the hand and give a little light to feel one's way by.
        const w = a * TAU + t * (0.8 + b)
        const r = 0.05 + 0.24 * c
        const alpha = dark * 0.75 * (1 - c) * (0.6 + 0.4 * Math.sin(t * 3 + d * 20))
        pen.put(
          i,
          hx + Math.cos(w) * r,
          hy + Math.sin(w) * r,
          0.25 + (d - 0.5) * 0.1,
          0.024,
          tones.second,
          alpha,
          undefined,
          d * 6,
          0,
        )
      }
      for (let i = torch; i < count; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        // When it is on, the light goes through the whole room.
        const u = fract(a + t * (0.06 + 0.05 * d))
        const [w, v] = [b * TAU, Math.acos(1 - 2 * c)]
        const r = 0.45 + 0.95 * u
        const alpha = on * 0.75 * Math.min(1, u * 5) * (1 - u)
        pen.put(
          i,
          Math.sin(v) * Math.cos(w) * r,
          lamp[1] + Math.cos(v) * r,
          Math.sin(v) * Math.sin(w) * r,
          0.03,
          d > 0.5 ? tones.second : tones.main,
          alpha,
          undefined,
          d * 6,
          ink * 0.5 * on,
        )
      }
    },
  })
}

/** A drop of oil: it stays what it is, and goes through everything. */
function oil({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const [NX, NY, NZ] = [17, 13, count > 3000 ? 9 : 6]
  const cells = Math.min(NX * NY * NZ, Math.floor(count * 0.82))
  const [drops] = [Math.min(count - 20, cells + Math.floor(count * 0.1))]
  const falls = [] // { x, y, since }
  let steeped = 0
  const wet = new Float32Array(cells)
  const form = { level: 0.3, colour: tones.second, dim: 1 }
  const cell = (i) => {
    const x = i % NX
    const y = Math.floor(i / NX) % NY
    const z = Math.floor(i / (NX * NY))
    return [
      (x / (NX - 1) - 0.5) * 1.7,
      (y / (NY - 1) - 0.5) * 1.25 - 0.3,
      (z / (NZ - 1) - 0.5) * 0.85,
    ]
  }
  const places = new Float32Array(cells * 3)
  for (let i = 0; i < cells; i++) places.set(cell(i), i * 3)
  const TOP = 0.325
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.tap && (!falls.length || falls[0].since > 0.35)) {
        if (steeped > 0.985) {
          // All of it is steeped: begin again with another cloth.
          wet.fill(0)
          falls.length = 0
        }
        falls.unshift({ x: clamp(hand.x, -0.8, 0.8), z: (falls.length % 3) * 0.2 - 0.2, since: 0 })
        if (falls.length > 5) falls.pop()
        feel("light")
      }
      for (const fall of falls) fall.since += dt
      let sum = 0
      for (let i = 0; i < cells; i++) {
        const [x, y, z] = [places[i * 3], places[i * 3 + 1], places[i * 3 + 2]]
        let most = wet[i]
        for (const { x: fx, z: fz, since } of falls) {
          const reach = (since - 0.62) * 0.36
          if (reach <= 0) continue
          // Down and to the sides, faster where the weave lets it.
          const far = Math.hypot((x - fx) * 0.95, (y - TOP) * 0.85, (z - fz) * 0.9)
          const edge = 0.12 * Math.sin(x * 11 + z * 7) * Math.sin(y * 9 + 2)
          most = Math.max(most, clamp((reach - far - edge) * 5, 0, 1))
        }
        wet[i] = most
        sum += most
      }
      steeped = sum / cells
      form.level = 0.3 + 0.7 * steeped
      form.dim = 1 - 0.2 * steeped
    },
    place() {
      const t = pen.time
      const sway = 0.35 + 0.25 * Math.sin(t * 0.24)
      const [c, s] = [Math.cos(sway), Math.sin(sway)]
      for (let i = 0; i < cells; i++) {
        const [x, y, z] = [places[i * 3], places[i * 3 + 1], places[i * 3 + 2]]
        const w = wet[i]
        const d = dice[i * 4 + 3]
        const tone = blend(tones.main, tones.second, w)
        const shimmer = w * 0.1 * Math.sin(t * 2 + d * 20)
        pen.put(
          i,
          x * c + z * s,
          y,
          z * c - x * s,
          0.044 + 0.012 * w,
          tone,
          0.6 + 0.35 * w + shimmer,
          undefined,
          0,
          ink * (1 - 0.45 * w),
        )
      }
      const each = Math.max(1, Math.floor((drops - cells) / 5))
      for (let i = cells; i < drops; i++) {
        const k = Math.floor((i - cells) / each)
        const fall = falls[k]
        const [a, b, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2]]
        if (!fall || fall.since > 6) {
          pen.put(i, 0, 1.2, 0, 0.01, tones.second, 0)
          continue
        }
        const { x, z, since } = fall
        const u = clamp(since / 0.62, 0, 1)
        const wide = u < 1 ? 0.045 : 0.045 + 0.5 * Math.min(1, (since - 0.62) * 0.5)
        const y = u < 1 ? lerp(1.2, TOP, u * u) : TOP + 0.03
        const r = wide * Math.cbrt(d)
        const [w, v] = [a * TAU, Math.acos(2 * b - 1)]
        const flat = u < 1 ? 1.35 : 0.08
        const fade = u < 1 ? 1 : 1 - soft((since - 0.62) / 3)
        const [px, pz] = [x + Math.sin(v) * Math.cos(w) * r, z + Math.sin(v) * Math.sin(w) * r]
        pen.put(
          i,
          px * c + pz * s,
          y + Math.cos(v) * r * flat,
          pz * c - px * s,
          0.032,
          tones.second,
          0.95 * fade,
          undefined,
          0,
          ink * 0.3,
        )
      }
      shine(pen, drops, 0, -0.3, 0, 2.2, tones.second, 0.28 * steeped)
      pen.dust(drops + 1, tones.pale, 0.35)
    },
  })
}

/** The lowest world of all, and lamps in it that light one another. */
function globe({ pen, tones, ink, feel }) {
  const { count, dice } = pen
  const LAMPS = 130
  const [skin] = share(count, 0.84)
  const at = ball(skin)
  const lands = Uint8Array.from({ length: skin }, (_, i) => land(...at.subarray(i * 3, i * 3 + 3)))
  const homes = ball(LAMPS)
  const lit = new Float32Array(LAMPS)
  const since = new Float32Array(LAMPS).fill(-1)
  const [R, Y] = [0.88, -0.02]
  let spun = 0
  let speed = 0.14
  let moved = 0
  const form = { level: 0.3, colour: tones.second, dim: 0.62 }
  /** Where a place on the globe is just now. */
  const turned = (x, z) => {
    const [c, s] = [Math.cos(spun), Math.sin(spun)]
    return [x * c + z * s, z * c - x * s]
  }
  const kindle = (k) => {
    if (since[k] < 0) since[k] = 0
  }
  return Object.assign(form, {
    update(dt, hand) {
      if (hand.on) {
        spun += hand.dx / R
        moved += Math.abs(hand.dx)
        speed = damp(speed, hand.dx / R / Math.max(dt, 1e-3), 8, dt)
      } else {
        speed = damp(speed, 0.14, 1.2, dt)
        spun += clamp(speed, -4, 4) * dt
      }
      if (hand.tap) {
        const [hx, hy] = [hand.x / R, (hand.y - Y) / R]
        const r = Math.hypot(hx, hy)
        if (r < 1.08) {
          let [best, least] = [0, 9]
          for (let k = 0; k < LAMPS; k++) {
            const [x, z] = turned(homes[k * 3], homes[k * 3 + 2])
            const far = Math.hypot(x - hx, homes[k * 3 + 1] - hy) + (z < 0 ? 2 : 0)
            if (far < least) [best, least] = [k, far]
          }
          kindle(best)
          feel("choice")
        }
      }
      let sum = 0
      for (let k = 0; k < LAMPS; k++) {
        if (since[k] >= 0) {
          const before = since[k]
          since[k] += dt
          // After a while it lights its neighbours.
          if (before < 1.5 && since[k] >= 1.5) {
            for (let j = 0; j < LAMPS; j++) {
              const dot =
                homes[k * 3] * homes[j * 3] +
                homes[k * 3 + 1] * homes[j * 3 + 1] +
                homes[k * 3 + 2] * homes[j * 3 + 2]
              if (j !== k && dot > 0.947 && dice[(j * 7 + k) % count] > 0.3) kindle(j)
            }
          }
        }
        lit[k] = damp(lit[k], since[k] >= 0 ? 1 : 0, 3, dt)
        sum += lit[k]
      }
      const share_ = sum / LAMPS
      form.level = 0.2 + 1.0 * share_
      form.dim = 0.6 + 0.4 * share_
    },
    place() {
      const t = pen.time
      for (let k = 0; k < LAMPS; k++) {
        const [x, z] = turned(homes[k * 3], homes[k * 3 + 2])
        const front = smoothstep(-0.25, 0.25, z)
        const y = homes[k * 3 + 1]
        const flick = 0.92 + 0.08 * Math.sin(t * 5 + k * 3)
        shine(
          pen,
          k,
          x * R * 1.02,
          Y + y * R * 1.02,
          z * R * 1.02,
          0.3,
          tones.second,
          0.95 * lit[k] * front * flick,
        )
        const o = LAMPS + k
        pen.put(
          o,
          x * R * 1.02,
          Y + y * R * 1.02,
          z * R * 1.02,
          0.026,
          lit[k] > 0.3 ? FIRE.core : tones.pale,
          (0.35 + 0.65 * lit[k]) * front,
          DOT,
          0,
          0,
        )
      }
      for (let i = LAMPS * 2; i < skin; i++) {
        const [ax, ay, az] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]
        const [x, z] = turned(ax, az)
        const front = 0.16 + 0.84 * smoothstep(-0.3, 0.4, z)
        // The nearest lamp warms what stands round it. The two balls are wound the same way.
        const k = clamp(Math.round(((1 - ay) / 2) * LAMPS - 0.5), 0, LAMPS - 1)
        let warm = 0
        for (let j = Math.max(0, k - 11); j <= Math.min(LAMPS - 1, k + 11); j++) {
          if (lit[j] < 0.02) continue
          const dot = ax * homes[j * 3] + ay * homes[j * 3 + 1] + az * homes[j * 3 + 2]
          if (dot > 0.93) warm = Math.max(warm, lit[j] * smoothstep(0.93, 0.995, dot))
        }
        const tone = blend(lands[i] ? tones.main : tones.pale, tones.second, warm)
        pen.put(
          i,
          x * R,
          Y + ay * R,
          z * R,
          lands[i] ? 0.046 : 0.03,
          tone,
          (lands[i] ? 0.92 : 0.5) * front + 0.2 * warm * front,
          undefined,
          (dice[i * 4 + 3] - 0.5) * 0.6,
          ink * (1 - 0.5 * warm),
        )
      }
      pen.dust(skin, tones.pale, 0.35)
    },
  })
}

const FORMS = {
  name,
  city,
  flame,
  world,
  sun,
  river,
  sea,
  twoflames,
  wheel,
  body,
  dam,
  glass,
  speech,
  over,
  ark,
  wood,
  windows,
  lamps,
  spring,
  flint,
  rope,
  heavens,
  boards,
  treasury,
  cage,
  three,
  switch: switch_,
  oil,
  globe,
}

/** The shape for an idea, or his name for whoever only looks round. */
export const shapeOf = (id, kit) => (FORMS[id] ?? name)(kit)

/**
 * Words that rise from the book on the table and stand over it: `lines` is what `Letters.set`
 * made of them, and `scale` how large an em is. The letters that are left over drift up from
 * the pages.
 */
export function words({ pen, tones, ink }, lines, scale) {
  const { count, dice } = pen
  const { placed, high } = lines
  const many = Math.min(placed.length, count - 1)
  const wide = (lines.wide * scale) / 2
  // What is behind his table is neither light nor dark in any of the rooms. Where the shapes
  // stand like ink the room is dimmed for the words, and they are written in white.
  return {
    level: 0.75,
    colour: ink ? tones.second : tones.main,
    dim: ink ? 0.5 : 0.8,
    update() {},
    place() {
      const t = pen.time
      for (let i = 0; i < many; i++) {
        const { glyph, x, y, row } = placed[i]
        const lift = 0.004 * Math.sin(t * 0.9 + row * 0.8 + x * 0.25)
        pen.put(
          i,
          x * scale,
          y * scale + lift,
          0,
          scale,
          ink ? WHITE : tones.pale,
          1,
          glyph,
          0,
          ink ? 1 : 0.45,
        )
      }
      const foot = -(high * scale) / 2 - 0.5
      for (let i = many; i < count; i++) {
        const [a, b, c, d] = [dice[i * 4], dice[i * 4 + 1], dice[i * 4 + 2], dice[i * 4 + 3]]
        // Up from the pages in a loose column, and away behind the words.
        const u = fract(a + t * (0.02 + 0.03 * d))
        const x = (b - 0.5) * lerp(0.3, 2.4 * wide + 0.3, soft(u))
        const y = lerp(foot, (high * scale) / 2 + 0.35, u)
        const alpha = (ink ? 0.2 : 0.3) * Math.min(1, u * 8, (1 - u) * 4)
        pen.put(i, x, y, -0.12 - 0.35 * c, 0.016 + 0.012 * d, tones.second, alpha, undefined, d * 6)
      }
    },
  }
}
