// How the visitor moves about the hall: on foot, at eye level, and through nothing.
//
// Lengths are metres. A place on the floor is (x, z); a yaw of 0 looks to the first bay, toward
// -z, and grows as one turns to the left. "Out" is the distance from the middle of the hall
// toward the side one is on, and "across" how far to the right of that side's middle one is.
import { SIDES, TURN } from "./hallmaterials.js"
import { clamp, damp, lerp, smoothstep } from "./util.js"

const DEG = Math.PI / 180
const EYE = 1.65 // eye level
const EYE_CASE = 1.42 // and before a case, where one bends down a little
const ROWS_AT = 1.37 // the middle of the three rows of real books
const ROWS_HIGH = 1.1 // how much of the case one wants to see, with a little air round it
const ROWS_WIDE = 1.1
const PLATE = 0.46 // and the name plate over them, where there is room for it
const WATCHED = { wide: 1.9, high: 2.7 } // what one wants to see of a case that opens

// The room, as scripts/hall/model.py built it, less the width of a person.
export const HALL = 8.6 - 0.42 // how far out one can stand before a wall
const ARCH = 2.3 - 0.4 // how far across, in the archway
const BAY = 1.82 // and in the bay behind it, before the bookcases
const BAY_FROM = 9.2 // where the bay begins to be wider or narrower than its arch
const FACES = 11.405 // how far out the faces of the real books are
const NEAREST = 0.5 // how close one can come to them
const LADDER = { from: 9.9, across: 1.2 } // it stands in the right-hand corner of the bay
const TABLE = 2.3 // the table with its chairs, all round

// And a secret room behind a case, as scripts/hall/rooms.py built it. In its own frame the
// middle of its stage is the origin, x goes to the right as one comes in, and the hall lies
// toward +z.
export const AWAY = 17.6 // how far the middle of a room is from the middle of the hall
export const HEART = 1.55 // how high over its stage the letters gather
const BEYOND = FACES - NEAREST + 0.02 // from here on one is in the doorway
const DOOR = { half: 0.56, high: 2.235 }
const NARROW = 0.3 // how far aside one can go in the doorway and the passage
const MOUTH = 4 // where the passage has opened into the room
const RING = [2.6, 4.25] // how near to the stage, and to the walls, one can stand
const DESK = { wide: 1.12, near: 2.98 } // the table at its far end: half its width, its front
// The desks: how far each is turned from the way in, and how far they stand from the middle.
export const LECTERNS = [-50, -115, 115, 50].map((v) => (v * Math.PI) / 180)
export const LECTERN = 2.1
export const BESIDE = 0.3 // radians one stands to the right of one, to see past it
const FORM = 2.3 // metres of the air over the stage one wants to see
const WORDS = { x: 0, y: 1.5, z: -3.62 } // where words stand over the table
const AT_TABLE = -2.62 // and where one stands before it

const SPEED = 2.5 // metres a second, on foot
const PUSHED = 4.6 // and at most, when pushed on by the wheel
const TURNING = 2.6 // radians a second, at most, on the way somewhere
const PITCH_DOWN = -62 * DEG
const PITCH_UP = 74 * DEG

const wrap = (angle) => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2))

/** From a side's own frame to the floor of the hall, and back. */
export const outTo = (side, out, across = 0) => {
  const c = Math.cos(side * TURN)
  const s = Math.sin(side * TURN)
  return [across * c - out * s, -across * s - out * c]
}
const outFrom = (side, x, z) => {
  const c = Math.cos(side * TURN)
  const s = Math.sin(side * TURN)
  return [-x * s - z * c, x * c - z * s]
}

/** The side a place belongs to. */
export const sideOf = (x, z) => ((Math.round(Math.atan2(x, -z) / -TURN) % SIDES) + SIDES) % SIDES

/** From the floor of the hall to the frame of the room behind a side's case, and back. */
export const intoRoom = (side, x, z) => {
  const [out, across] = outFrom(side, x, z)
  return [across, AWAY - out]
}
export const outOfRoom = (side, x, z) => outTo(side, AWAY - z, x)

/** The nearest place to (x, z) where one can stand. `door` is the side whose door is open. */
export function standing(x, z, door = -1) {
  // Pushed off one side near a corner, one may be up against the next.
  for (let i = 0; i < 4; i++) {
    const [a, b] = moved(x, z, door)
    const far = Math.abs(a - x) + Math.abs(b - z)
    x = a
    z = b
    if (far < 1e-6) break
  }
  return [x, z]
}

function moved(x, z, door) {
  const middle = Math.hypot(x, z)
  if (middle < TABLE) {
    const k = middle > 1e-4 ? TABLE / middle : 0
    return k ? [x * k, z * k] : [0, TABLE]
  }
  const side = sideOf(x, z)
  let [out, across] = outFrom(side, x, z)
  if (out <= HALL) return [x, z]
  // Up against the case of an open door, one goes through or is held back beside it.
  if (side === door && out > BEYOND && Math.abs(across) - NARROW < out - BEYOND) {
    const [a, b] = inside(across, AWAY - out)
    return outOfRoom(side, a, b)
  }
  // Out of anything solid by the shorter way, so that one slides along it.
  const wide = lerp(ARCH, BAY, clamp((out - HALL) / (BAY_FROM - HALL), 0, 1))
  if (Math.abs(across) - wide > out - HALL) return outTo(side, HALL, across)
  across = clamp(across, -wide, wide)
  out = Math.min(out, FACES - NEAREST)
  const [before, beside] = [out - LADDER.from, across - LADDER.across]
  if (before > 0 && beside > 0) {
    if (beside <= before) across = LADDER.across
    else out = LADDER.from
  }
  return outTo(side, out, across)
}

/** The nearest place in a room where one can stand: in the passage, or round the stage. */
function inside(x, z) {
  const far = Math.hypot(x, z)
  const k = clamp(far, ...RING) / Math.max(far, 1e-4)
  let round = far > 1e-3 ? [x * k, z * k] : [0, RING[0]]
  if (round[1] < -DESK.near && Math.abs(round[0]) < DESK.wide) {
    const [before, beside] = [-round[1] - DESK.near, DESK.wide - Math.abs(round[0])]
    if (before < beside) round = [round[0], -DESK.near]
    else round = [Math.sign(round[0]) * DESK.wide, round[1]]
  }
  const passage = [clamp(x, -NARROW, NARROW), Math.max(z, MOUTH)]
  const off = ([a, b]) => Math.hypot(a - x, b - z)
  return off(passage) < off(round) ? passage : round
}

/* ------------------------------------------------------------------- what one looks at */

// The walls themselves, where a look ends that a body cannot reach.
const WALL_AT = 8.6
const ARCH_WIDE = 2.3 // half the width of an archway
const ARCH_SPRING = 2.62 // and how high its round part begins
const BAY_WIDE = 2.5
const CASES = 11.42

/**
 * What a look from (x, y, z) along (dx, dy, dz) meets first: `side` is the side it ends on,
 * `floor` the place [x, z] if it is the floor, and `deep` says whether it went through to the
 * cases at the back of the bay. `door` is the side whose door is open, if one is: a look that
 * goes through it has `door` set, and one inside its room `room`, and `spot` if it ends on one
 * of the desks (1 to 4) or on the table (5).
 */
export function sight(x, y, z, dx, dy, dz, door = -1) {
  const side = sideOf(x, z)
  const [out] = outFrom(side, x, z)
  if (side === door && out > BEYOND) return glance(side, x, y, z, dx, dy, dz)
  const seen = gaze(x, y, z, dx, dy, dz)
  if (seen.deep && seen.side === door) {
    const [from, across] = outFrom(door, x, z)
    const [to, next] = outFrom(door, x + dx, z + dz)
    const t = (CASES - from) / (to - from)
    if (Math.abs(across + (next - across) * t) < DOOR.half && y + dy * t < DOOR.high) {
      return { side: door, floor: null, deep: false, door: true }
    }
  }
  return seen
}

/** The same from inside a room. */
function glance(side, x, y, z, dx, dy, dz) {
  const [a, b] = intoRoom(side, x, z)
  const [toA, toB] = intoRoom(side, x + dx, z + dz)
  const [da, db] = [toA - a, toB - b]
  const at = (t) => [a + da * t, y + dy * t, b + db * t]
  const seen = { side, floor: null, deep: false, room: true, spot: 0, door: false }
  let first = Infinity
  LECTERNS.forEach((turn, i) => {
    const [ox, oz] = [a - Math.sin(turn) * LECTERN, b - Math.cos(turn) * LECTERN]
    const A = da * da + db * db
    const B = ox * da + oz * db
    const C = ox * ox + oz * oz - 0.36 * 0.36
    const inner = B * B - A * C
    if (inner < 0 || A < 1e-9) return
    const t = (-B - Math.sqrt(inner)) / A
    const [, high] = at(t)
    if (t > 0 && t < first && high > 0 && high < 1.42) {
      first = t
      seen.spot = i + 1
    }
  })
  // The table with its lamp, and the chair behind it, as one box.
  let [enter, leave] = [0, Infinity]
  for (const [from, by, low, high] of [
    [a, da, -0.86, 0.86],
    [y, dy, 0, 1.32],
    [b, db, -4.8, -3.2],
  ]) {
    if (Math.abs(by) < 1e-9) {
      if (from < low || from > high) enter = Infinity
      continue
    }
    const [one, two] = [(low - from) / by, (high - from) / by]
    enter = Math.max(enter, Math.min(one, two))
    leave = Math.min(leave, Math.max(one, two))
  }
  if (enter < leave && enter < first) {
    first = enter
    seen.spot = 5
  }
  const down = dy < -1e-4 ? -y / dy : Infinity
  if (down < first) {
    const [u, , w] = at(down)
    // Out through the doorway one sees the floor of the bay.
    if (w > AWAY - CASES) seen.door = true
    else if (Math.hypot(u, w) < 5.2 || Math.abs(u) < DOOR.half) {
      seen.spot = 0
      seen.floor = outOfRoom(side, u, w)
      return seen
    }
  }
  if (!seen.spot && db > 1e-6) {
    const [u, high] = at((4.85 - b) / db)
    if (b >= 4.85 || (Math.abs(u) < DOOR.half && high < DOOR.high)) seen.door = true
  }
  return seen
}

function gaze(x, y, z, dx, dy, dz) {
  const down = dy < -1e-4 ? -y / dy : Infinity
  const at = (t) => [x + dx * t, z + dz * t]
  const floor = () => {
    const place = at(down)
    return { side: sideOf(...place), floor: place, deep: false }
  }
  /** When the look crosses a line so far out on a side, going out (1) or coming in (-1). */
  const crosses = (side, out, way) => {
    const [from] = outFrom(side, x, z)
    const [to] = outFrom(side, x + dx, z + dz)
    const speed = to - from
    return speed * way > 1e-6 ? (out - from) / speed : Infinity
  }
  const through = (side, t) => {
    const [, across] = outFrom(side, ...at(t))
    const high = y + dy * t
    const a = Math.abs(across)
    return a < ARCH_WIDE && high < ARCH_SPRING + Math.sqrt(ARCH_WIDE ** 2 - a * a)
  }

  const here = sideOf(x, z)
  const [out, across] = outFrom(here, x, z)
  if (out > WALL_AT) {
    // From inside a bay: its floor, its cases, or out through the arch.
    const back = crosses(here, CASES, 1)
    const front = crosses(here, WALL_AT, -1)
    const [, next] = outFrom(here, x + dx, z + dz)
    const speed = next - across
    const wide = Math.abs(speed) > 1e-6 ? (Math.sign(speed) * BAY_WIDE - across) / speed : Infinity
    const first = Math.min(back, front, wide)
    if (down <= first) return floor()
    if (first !== front) return { side: here, floor: null, deep: first === back }
    if (!through(here, front)) return { side: here, floor: null, deep: false }
  }
  let side = here
  let wall = Infinity
  for (let k = 0; k < SIDES; k++) {
    const t = crosses(k, WALL_AT, 1)
    if (t > 1e-6 && t < wall) {
      wall = t
      side = k
    }
  }
  if (down <= wall) return floor()
  if (wall === Infinity || !through(side, wall)) return { side, floor: null, deep: false }
  const back = crosses(side, CASES, 1)
  if (down <= back) {
    const [, aside] = outFrom(side, ...at(down))
    if (Math.abs(aside) < BAY_WIDE) return floor()
  }
  const [, end] = outFrom(side, ...at(back))
  return { side, floor: null, deep: Math.abs(end) < BAY_WIDE }
}

/** One step of a spring that comes to rest without swinging past. Returns [value, speed]. */
function spring(value, speed, target, rate, dt) {
  const off = value - target
  const a = speed + rate * off
  const e = Math.exp(-rate * dt)
  return [target + (off + a * dt) * e, (speed - rate * a * dt) * e]
}

/** How far one has come along a way of 1 after `t` of its time: off gently, on, and to a stop. */
function pace(t, up, down) {
  const top = 1 / (1 - up / 2 - down / 2)
  const ramp = (u) => u * u * u - (u * u * u * u) / 2
  if (t < up) return top * up * ramp(t / up)
  if (t > 1 - down) return 1 - top * down * ramp((1 - t) / down)
  return top * (up / 2 + t - up)
}

/** A smooth way through a list of places: many points, and how far along each of them lies. */
function smoothWay(points, door) {
  const way = []
  const put = (x, z) => {
    const last = way[way.length - 1]
    const far = last ? Math.hypot(x - last[0], z - last[1]) : 0
    if (!last || far > 1e-4) way.push([x, z, last ? last[2] + far : 0])
  }
  const add = (x, z) => {
    const last = way[way.length - 1]
    const [sx, sz] = standing(x, z, door)
    if (last) {
      // Round the corner of a pier or the foot of the ladder, not through it.
      const [mx, mz] = [(last[0] + sx) / 2, (last[1] + sz) / 2]
      const [ax, az] = standing(mx, mz, door)
      if (Math.hypot(ax - mx, az - mz) > 0.01 && Math.hypot(mx, mz) > TABLE + 1) {
        const side = sideOf(mx, mz)
        const [out, across] = outFrom(side, mx, mz)
        if (out > BEYOND) put(ax, az)
        else if (out > (HALL + LADDER.from) / 2) put(...outTo(side, LADDER.from, LADDER.across))
        else put(...outTo(side, HALL, Math.sign(across) * ARCH))
      }
    }
    put(sx, sz)
  }
  const at = (i) => points[clamp(i, 0, points.length - 1)]
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    // A Catmull-Rom curve spaced by distance, which never loops or overshoots.
    const gap = (p, q) => Math.max(Math.sqrt(Math.hypot(p[0] - q[0], p[1] - q[1])), 1e-3)
    const [ab, bc, cd] = [gap(a, b), gap(b, c), gap(c, d)]
    const steps = Math.max(6, Math.ceil((bc * bc) / 0.2))
    for (let k = i ? 1 : 0; k <= steps; k++) {
      const u = k / steps
      const out = [0, 1].map((n) => {
        let m1 = c[n] - b[n]
        let m2 = c[n] - b[n]
        if (i > 0) m1 = bc * ((b[n] - a[n]) / ab - (c[n] - a[n]) / (ab + bc) + (c[n] - b[n]) / bc)
        if (i < points.length - 2) {
          m2 = bc * ((c[n] - b[n]) / bc - (d[n] - b[n]) / (bc + cd) + (d[n] - c[n]) / cd)
        }
        const u2 = u * u
        const u3 = u2 * u
        return (
          (2 * u3 - 3 * u2 + 1) * b[n] +
          (u3 - 2 * u2 + u) * m1 +
          (3 * u2 - 2 * u3) * c[n] +
          (u3 - u2) * m2
        )
      })
      add(out[0], out[1])
    }
  }
  // One may be there already, and only has to turn.
  if (way.length < 2) way.push([...way[0]])
  return way
}

/** The place `far` along a way. */
function along(way, far) {
  let i = 1
  while (i < way.length - 1 && way[i][2] < far) i++
  const a = way[i - 1]
  const b = way[i]
  const t = clamp((far - a[2]) / Math.max(b[2] - a[2], 1e-6), 0, 1)
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]
}

/** The way round the stage of a room, from one place in it to another, in its own frame. */
function roundStage([ax, az], [bx, bz]) {
  const from = Math.atan2(ax, az)
  const turn = wrap(Math.atan2(bx, bz) - from)
  const [ra, rb] = [Math.hypot(ax, az), Math.hypot(bx, bz)]
  const steps = Math.floor(Math.abs(turn) / 0.45)
  const points = []
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const a = from + turn * t
    // Between the stage and the table there is less room than elsewhere.
    const slim = smoothstep(0.75, 0.4, Math.PI - Math.abs(wrap(a)))
    const r = lerp(lerp(clamp(lerp(ra, rb, t), 2.9, 3.5), 3.2, 0.5), 2.78, slim)
    points.push([Math.sin(a) * r, Math.cos(a) * r])
  }
  return [...points, [bx, bz]]
}

export class Walk {
  constructor() {
    this.x = 0
    this.z = 7
    this.yaw = 0
    this.pitch = 0.05
    this.eye = EYE
    this.fov = 62
    this.speeds = { yaw: 0, pitch: 0, eye: 0, fov: 0 }
    this.wanted = { yaw: 0, pitch: 0.05 } // where the visitor has turned to look
    this.going = { ahead: 0, across: 0 } // how fast the feet go
    this.steering = { ahead: 0, across: 0, turn: 0 }
    this.coast = 0 // metres still to go from a push of the wheel
    this.trip = null
    this.at = -1 // the side before whose case the visitor has stopped, or is about to
    this.apart = false // and whether that is some steps off, to see it open
    this.level = EYE // how high the eye is there
    this.spot = -1 // the same in a room: its entrance (0), a desk (1 to 4), the table (5)
    this.door = -1 // the side whose secret door one can walk through
    this.placed = false
    this.resize(1.6)
  }

  /** The shape of the window decides how wide one sees. */
  resize(aspect) {
    this.aspect = aspect
    this.roomFov = clamp(lerp(80, 60, smoothstep(0.45, 1.35, aspect)), 56, 80)
    if (!this.trip) this.fov = this.roomFov
  }

  /* --------------------------------------------------------------- places to stand */

  /** Where the visitor comes in: across the hall from the first bay. */
  entrance() {
    return { x: 0, z: 6.5, yaw: 0, pitch: 0.07, eye: EYE, side: -1 }
  }

  /**
   * How to look at something so wide and high that all of it is seen in the part of the window
   * that is free for it: from `left` to `right` and from `top` to `bottom`, as shares of it.
   * Tells how `far` off to be, how far aside and up to look past its middle, and how much of the
   * window's height it takes. Off to one side one sees it at a slant, and must stand further back.
   */
  fit({ left = 0, right = 1, top = 0, bottom = 1 }, wide, high, least, most) {
    const half = Math.tan((this.roomFov * DEG) / 2)
    const across = half * this.aspect
    const aside = (share) => Math.atan((2 * share - 1) * across)
    const yaw = (aside(left) + aside(right)) / 2
    const pitch = Math.atan((top + bottom - 1) * half)
    const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)]
    let far = least
    let tall = 1
    for (; far < most; far *= 1.02) {
      let inside = true
      const [ups, downs] = [[], []]
      for (const x of [-wide / 2, wide / 2]) {
        for (const [y, list] of [
          [high / 2, ups],
          [-high / 2, downs],
        ]) {
          const ahead = far * cy - x * sy
          const deep = ahead * cp + y * sp
          const u = 0.5 + (x * cy + far * sy) / (2 * across * deep)
          const v = 0.5 - (y * cp - ahead * sp) / (2 * half * deep)
          inside &&= u > left - 0.004 && u < right + 0.004 && v > top - 0.004 && v < bottom + 0.004
          list.push(v)
        }
      }
      tall = Math.max(...downs) - Math.min(...ups)
      if (inside) break
    }
    return { far: Math.min(far, most), yaw, pitch, tall, half }
  }

  /** Before the real books of a side, with all three rows in the free part of the window. */
  before(side, room = {}) {
    const { far, yaw, tall, half } = this.fit(room, ROWS_WIDE, ROWS_HIGH, 0.92, 2.3)
    const { top = 0, bottom = 1 } = room
    const [x, z] = outTo(side, FACES - far)
    const free = bottom - top
    const above = clamp(free - tall, 0, PLATE / (2 * half * far))
    const lower = top + above + (free - above) / 2 - 0.5
    return {
      x,
      z,
      yaw: side * TURN + yaw,
      pitch: Math.atan2(ROWS_AT - EYE_CASE, far) + Math.atan(lower * 2 * half),
      eye: EYE_CASE,
      side,
    }
  }

  /** Before a case that is a door, so far off that one sees all of it move. */
  watching(side, { top = 0, bottom = 1 } = {}) {
    const half = Math.tan((this.roomFov * DEG) / 2)
    const free = clamp(bottom - top, 0.3, 1)
    const far = clamp(
      Math.max(WATCHED.high / (2 * half * free), WATCHED.wide / (2 * half * this.aspect)),
      2.1,
      FACES - HALL - 0.2,
    )
    const [x, z] = outTo(side, FACES - far)
    return {
      x,
      z,
      yaw: side * TURN,
      pitch: Math.atan2(WATCHED.high / 2 - 0.1 - EYE, far) + Math.atan((top + bottom - 1) * half),
      side,
      apart: true,
    }
  }

  /** In the hall, facing a side from a few steps off. */
  facing(side) {
    const [x, z] = outTo(side, 3.4)
    return { x, z, yaw: side * TURN, pitch: 0.1, eye: EYE, side: -1 }
  }

  /**
   * In a room: come in (0), beside one of its desks (1 to 4), or before the table (5). What is to
   * be seen lies in the middle of the part of the window that is free, from `left` to `right`
   * and from `top` to `bottom`, as shares of it.
   */
  inRoom(side, spot, room = {}) {
    const { left = 0, right = 1 } = room
    const { far, yaw, pitch, half } = this.fit(room, FORM, FORM, 2.75, 4.1)
    const table = spot === 5
    const turn = spot && !table ? LECTERNS[spot - 1] + BESIDE : 0
    // Words stand square to the visitor, so that no slant is to be reckoned with.
    const aside = table ? Math.atan((left + right - 1) * half * this.aspect) : yaw
    const at = table ? [0, AT_TABLE] : [Math.sin(turn) * far, Math.cos(turn) * far]
    if (!spot) at[1] = Math.max(at[1], 3.9)
    const goal = table ? [0, WORDS.z] : [0, 0]
    const long = Math.hypot(goal[0] - at[0], goal[1] - at[1])
    const [x, z] = outOfRoom(side, ...at)
    const [gx, gz] = outOfRoom(side, ...goal)
    return {
      x,
      z,
      yaw: Math.atan2(x - gx, z - gz) + aside,
      pitch: Math.atan2((table ? WORDS.y : HEART - 0.05) - EYE, long) + pitch,
      eye: EYE,
      side: -1,
      spot,
    }
  }

  /**
   * How words stand over the table, square to whoever is before it: their frame in the room, and
   * how much room there is for them in the free part of the window, in metres.
   */
  words({ left = 0, right = 1, top = 0, bottom = 1 } = {}) {
    const half = Math.tan((this.roomFov * DEG) / 2)
    const turn = Math.atan((left + right - 1) * half * this.aspect)
    const ahead = (AT_TABLE - WORDS.z) * Math.cos(turn)
    const pitch = Math.atan2(WORDS.y - EYE, AT_TABLE - WORDS.z)
    const looks = pitch + Math.atan((top + bottom - 1) * half)
    // The highest and the lowest place on them that is seen, from the level of the eye.
    const [high, low] = [top, bottom].map(
      (share) => ahead * Math.tan(looks + Math.atan((1 - 2 * share) * half)),
    )
    const deep = ahead * Math.cos(looks) + Math.min(high * Math.sin(looks), low * Math.sin(looks))
    return {
      frame: { ...WORDS, y: EYE + (high + low) / 2, turn },
      wide: 2 * half * this.aspect * (right - left) * deep,
      high: high - low,
    }
  }

  /* ---------------------------------------------------------------------- walking */

  /** Be somewhere at once. */
  place(station) {
    this.trip = null
    Object.assign(this, {
      x: station.x,
      z: station.z,
      yaw: station.yaw ?? this.yaw,
      pitch: station.pitch ?? this.pitch,
      eye: station.eye ?? EYE,
      fov: this.roomFov,
      at: station.side ?? -1,
      apart: Boolean(station.apart),
      level: station.eye ?? EYE,
      spot: station.spot ?? -1,
      coast: 0,
    })
    this.wanted.yaw = this.yaw
    this.wanted.pitch = this.pitch
    for (const key of Object.keys(this.speeds)) this.speeds[key] = 0
    this.going.ahead = this.going.across = 0
    this.placed = true
  }

  /** The way to a place: through the hall, or through its secret door. */
  route(x, z) {
    const { door } = this
    const here = [this.x, this.z]
    const beyond = (place) => {
      const side = sideOf(...place)
      return side === door && outFrom(side, ...place)[0] > BEYOND
    }
    const [from, to] = [beyond(here), beyond([x, z])]
    if (!from && !to) return smoothWay(this.across(here, [x, z]), door)
    // In and out by way of the doorway, and in the room round its stage.
    const way = (list) => list.map((place) => outOfRoom(door, ...place))
    const step = [
      [0, 7.3],
      [0, 5.6],
      [0, 4.1],
    ]
    const place = intoRoom(door, x, z)
    const own = intoRoom(door, ...here)
    let points
    if (from && to) {
      const passage = own[1] > MOUTH + 0.3 && place[1] < MOUTH ? [step[2]] : []
      points = [here, ...way([...passage, ...roundStage(passage[0] ?? own, place)])]
    } else if (to) {
      const goal = place[1] > MOUTH ? [place] : [step[2], ...roundStage(step[2], place)]
      const before = outOfRoom(door, ...step[0])
      points = [...this.across(here, before), ...way([step[1], ...goal])]
    } else {
      const start = own[1] > MOUTH ? [] : roundStage(own, step[2])
      const before = outOfRoom(door, ...step[0])
      points = [here, ...way([...start, step[1]]), ...this.across(before, [x, z])]
    }
    const spaced = points.filter(
      (p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.05,
    )
    return smoothWay(spaced.length > 1 ? spaced : [here, [x, z]], door)
  }

  /** The way from place to place in the hall, round the table and through the arches. */
  across([ax, az], [x, z]) {
    const from = sideOf(ax, az)
    const to = sideOf(x, z)
    const [outA, acrossA] = outFrom(from, ax, az)
    const [outB, acrossB] = outFrom(to, x, z)
    const points = [[ax, az]]
    const inside = (out) => out > HALL
    if (!(from === to && inside(outA) === inside(outB) && inside(outA))) {
      if (inside(outA)) {
        points.push(outTo(from, 8.8, clamp(acrossA * 0.5, -0.9, 0.9)))
        points.push(outTo(from, 7.3, clamp(acrossA * 0.3, -0.6, 0.6)))
      }
      if (inside(outB)) {
        points.push(outTo(to, 7.3, clamp(acrossB * 0.3, -0.6, 0.6)))
        points.push(outTo(to, 8.8, clamp(acrossB * 0.5, -0.9, 0.9)))
      }
    }
    points.push([x, z])
    // Points on top of one another would make the way hesitate.
    const spaced = points.filter((p, i) => {
      if (i === 0 || i === points.length - 1) return true
      const near = (q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.9
      return !near(points[i - 1]) && !near(points[points.length - 1])
    })
    const round = [spaced[0]]
    for (let i = 1; i < spaced.length; i++) {
      const [a, b] = [spaced[i - 1], spaced[i]]
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const long = dx * dx + dz * dz
      const t = long ? clamp(-(a[0] * dx + a[1] * dz) / long, 0, 1) : 0
      const px = a[0] + dx * t
      const pz = a[1] + dz * t
      const off = Math.hypot(px, pz)
      if (off < 2.75 && t > 0.02 && t < 0.98) {
        // Straight through the middle, either way round is as good: the one nearer to where
        // the visitor is looking.
        const seen = -Math.sin(this.yaw) * -dz + -Math.cos(this.yaw) * dx
        const [ux, uz] =
          off > 0.25
            ? [px / off, pz / off]
            : [
                (-dz / Math.sqrt(long)) * (seen >= 0 ? 1 : -1),
                (dx / Math.sqrt(long)) * (seen >= 0 ? 1 : -1),
              ]
        round.push([ux * 3.5, uz * 3.5])
      }
      round.push(b)
    }
    return round
  }

  /** Walk to a place and end up looking the way it says, or the way one was going. */
  goTo(station) {
    const [x, z] = standing(station.x, station.z, this.door)
    const way = this.route(x, z)
    const long = way[way.length - 1][2]
    this.at = station.side ?? -1
    this.apart = Boolean(station.apart)
    this.level = station.eye ?? EYE
    this.spot = station.spot ?? -1
    this.coast = 0
    const heading = long > 0.6 ? this.headingAt(way, Math.min(long, 1.4), long) : this.yaw
    const turn = Math.abs(wrap(heading - this.yaw)) / Math.PI
    const cruise = lerp(1.7, 5.4, smoothstep(1, 17, long))
    const up = lerp(0.45, 1.15, turn)
    const down = lerp(0.55, 1.25, smoothstep(0.5, 6, long))
    const time = clamp(long / cruise + (up + down) / 2, 0.7, 6)
    this.trip = {
      way,
      long,
      time,
      up: Math.min(0.5, up / time),
      down: Math.min(0.5, down / time),
      gone: 0,
      yaw: station.yaw ?? null,
      pitch: station.pitch ?? 0.02,
      eye: station.eye ?? EYE,
      free: false, // whether the visitor has taken over where to look
    }
    return time
  }

  headingAt(way, far, long) {
    const [ax, az] = along(way, Math.max(0, far - 0.9))
    const [bx, bz] = along(way, Math.min(long, far + 0.9))
    const dx = bx - ax
    const dz = bz - az
    return Math.hypot(dx, dz) < 1e-3 ? this.yaw : Math.atan2(-dx, -dz)
  }

  /** Turn the head, in radians. */
  look(yaw, pitch) {
    if (this.trip) this.trip.free = true
    this.wanted.yaw += yaw
    this.wanted.pitch = clamp(this.wanted.pitch + pitch, PITCH_DOWN, PITCH_UP)
  }

  /** Walk for as long as this is held: each from -1 to 1. */
  steer(ahead, across, turn = 0) {
    Object.assign(this.steering, { ahead, across, turn })
    if (ahead || across || turn) this.leave()
  }

  /** A push of so many metres, as from the wheel; it dies away. */
  push(metres) {
    this.leave()
    this.coast = clamp(this.coast + metres, -2.6, 2.6)
  }

  /** On one's own feet again, in the middle of a walk to somewhere. */
  leave() {
    const { trip } = this
    if (trip) {
      // What speed there was carries over.
      const [x0, z0] = along(trip.way, this.farAt(trip, trip.gone - 0.05))
      const [x1, z1] = along(trip.way, this.farAt(trip, trip.gone))
      const [vx, vz] = [(x1 - x0) / 0.05, (z1 - z0) / 0.05]
      const c = Math.cos(this.yaw)
      const s = Math.sin(this.yaw)
      this.going.ahead = clamp(-vx * s - vz * c, -SPEED, SPEED)
      this.going.across = clamp(vx * c - vz * s, -SPEED, SPEED)
      this.wanted.yaw = this.yaw
      this.wanted.pitch = this.pitch
      this.trip = null
    }
    this.at = this.spot = -1
  }

  farAt(trip, gone) {
    return trip.long * pace(clamp(gone / trip.time, 0, 1), trip.up, trip.down)
  }

  /** Whether the visitor is still on the way somewhere. The last glance about does not count. */
  get travelling() {
    return Boolean(this.trip) && this.trip.gone < this.trip.time - 0.1
  }

  /** Where the visitor is, and which side is before them. */
  where() {
    const side = sideOf(this.x, this.z)
    const [out, across] = outFrom(side, this.x, this.z)
    if (out > BEYOND) {
      return { side, inside: true, out, across, faced: side, far: Infinity, off: 0, room: true }
    }
    const inside = out > HALL
    // Out in the hall, it is the side that is looked at.
    let faced = side
    if (!inside) {
      const far = 9
      const dx = -Math.sin(this.yaw)
      const dz = -Math.cos(this.yaw)
      const b = this.x * dx + this.z * dz
      const c = this.x * this.x + this.z * this.z - far * far
      const t = -b + Math.sqrt(Math.max(0, b * b - c))
      faced = sideOf(this.x + dx * t, this.z + dz * t)
    }
    const [facedOut, facedAcross] = outFrom(faced, this.x, this.z)
    return {
      side,
      inside,
      out,
      across,
      faced,
      // How far the real books of the faced side are, and how far off its middle one is looking.
      far: Math.hypot(FACES - facedOut, facedAcross),
      off: Math.abs(wrap(this.yaw - faced * TURN)),
    }
  }

  /** Move on by `dt` seconds. True while anything moves, and once after being placed. */
  update(dt, still) {
    const { placed } = this
    this.placed = false
    const before = [this.x, this.z, this.yaw, this.pitch, this.eye, this.fov]
    const { trip, speeds, wanted } = this
    let eye = EYE
    if (trip && still) {
      this.place({
        x: trip.way[trip.way.length - 1][0],
        z: trip.way[trip.way.length - 1][1],
        yaw: trip.free ? this.yaw : (trip.yaw ?? this.yaw),
        pitch: trip.free ? this.pitch : trip.pitch,
        eye: trip.eye,
        side: this.at,
        apart: this.apart,
        spot: this.spot,
      })
      this.placed = false
      return true
    }
    if (trip) {
      trip.gone = Math.min(trip.time, trip.gone + dt)
      const far = this.farAt(trip, trip.gone)
      ;[this.x, this.z] = along(trip.way, far)
      const left = trip.long - far
      // One looks where one is going, and at the end at what one came for.
      const turned =
        trip.long < 2.2 ? smoothstep(0, 0.6, trip.gone / trip.time) : 1 - smoothstep(0.7, 3.4, left)
      if (!trip.free) {
        const heading =
          trip.long > 0.6
            ? this.headingAt(trip.way, Math.min(far + 1.4, trip.long), trip.long)
            : this.yaw
        const last = trip.yaw ?? heading
        const yaw = trip.long < 2.2 ? last : heading + wrap(last - heading) * turned
        const goal = this.yaw + wrap(yaw - this.yaw)
        const [turnedTo, turning] = spring(this.yaw, speeds.yaw, goal, 5.2, dt)
        // Nobody spins on the spot.
        this.yaw += clamp(turnedTo - this.yaw, -TURNING * dt, TURNING * dt)
        speeds.yaw = clamp(turning, -TURNING, TURNING)
        ;[this.pitch, speeds.pitch] = spring(
          this.pitch,
          speeds.pitch,
          lerp(0.02, trip.pitch, turned),
          4,
          dt,
        )
        wanted.yaw = this.yaw
        wanted.pitch = this.pitch
      }
      eye = lerp(EYE, trip.eye, trip.long < 2.2 ? 1 : turned)
      if (trip.gone >= trip.time) {
        const settled =
          trip.free ||
          trip.yaw === null ||
          (Math.abs(wrap(trip.yaw - this.yaw)) < 0.0008 && Math.abs(speeds.yaw) < 0.002)
        if (settled && Math.abs(this.eye - trip.eye) < 0.001) this.trip = null
      }
    } else {
      eye = this.at >= 0 ? this.level : this.eyeHere()
      const { steering, going } = this
      const moving = steering.ahead || steering.across
      const quick = moving ? 7 : 8.5
      going.ahead = damp(going.ahead, steering.ahead * SPEED, quick, dt)
      going.across = damp(going.across, steering.across * SPEED * 0.8, quick, dt)
      if (Math.abs(going.ahead) < 0.002 && !steering.ahead) going.ahead = 0
      if (Math.abs(going.across) < 0.002 && !steering.across) going.across = 0
      const rolled = clamp(this.coast * (1 - Math.exp(-7 * dt)), -PUSHED * dt, PUSHED * dt)
      this.coast = Math.abs(this.coast) < 0.002 ? 0 : this.coast - rolled
      wanted.yaw -= steering.turn * 1.75 * dt
      const c = Math.cos(this.yaw)
      const s = Math.sin(this.yaw)
      const ahead = going.ahead * dt + rolled
      const across = going.across * dt
      if (ahead || across) {
        const x = this.x - s * ahead + c * across
        const z = this.z - c * ahead - s * across
        ;[this.x, this.z] = standing(x, z, this.door)
      }
    }
    if (!trip || trip.free) {
      const rate = still ? 60 : 15
      this.yaw = damp(this.yaw, wanted.yaw, rate, dt)
      this.pitch = damp(this.pitch, wanted.pitch, rate, dt)
      if (Math.abs(this.yaw - wanted.yaw) < 1e-5) this.yaw = wanted.yaw
      if (Math.abs(this.pitch - wanted.pitch) < 1e-5) this.pitch = wanted.pitch
      speeds.yaw = speeds.pitch = 0
    }
    ;[this.eye, speeds.eye] = spring(this.eye, speeds.eye, eye, 3.6, dt)
    if (Math.abs(this.eye - eye) < 0.0004 && Math.abs(speeds.eye) < 0.001) this.eye = eye
    ;[this.fov, speeds.fov] = spring(this.fov, speeds.fov, this.roomFov, 5, dt)
    if (Math.abs(this.fov - this.roomFov) < 0.002) this.fov = this.roomFov
    const now = [this.x, this.z, this.yaw, this.pitch, this.eye, this.fov]
    return (
      placed || Boolean(this.trip) || now.some((value, i) => Math.abs(value - before[i]) > 1e-7)
    )
  }

  /** On one's own feet, one bends down a little as one comes up to a case. */
  eyeHere() {
    const side = sideOf(this.x, this.z)
    const [out, across] = outFrom(side, this.x, this.z)
    if (side === this.door) return EYE
    const near =
      (1 - smoothstep(1.2, 2.3, FACES - out)) * (1 - smoothstep(0.8, 1.4, Math.abs(across)))
    return lerp(EYE, EYE_CASE, near)
  }

  /** Set a camera where the visitor's eye is. */
  see(camera) {
    camera.position.set(this.x, this.eye, this.z)
    camera.rotation.set(this.pitch, this.yaw, 0, "YXZ")
    if (camera.fov !== this.fov || camera.aspect !== this.aspect) {
      camera.fov = this.fov
      camera.aspect = this.aspect
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
  }
}
