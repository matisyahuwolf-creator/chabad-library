// Everything that is drawn: the hall, the books in it, the rooms behind its cases, and the book
// in the visitor's hands.
import * as THREE from "./three.js"
import { Marker, Motes } from "./air.js"
import { ART_FONTS, bookBinding } from "./bookart.js"
import { Doors } from "./doors.js"
import { Hall } from "./hall.js"
import { Hand } from "./hand.js"
import { Letters } from "./letters.js"
import { Names } from "./names.js"
import { Room } from "./room.js"
import { Stacks } from "./stacks.js"
import { COMPACT, clamp } from "./util.js"
import { Volumes } from "./volumes.js"
import { AWAY, intoRoom, outOfRoom, sideOf, sight } from "./walk.js"

const REACH = 4.6 // from how far a book can be pointed at, in metres
const FLOAT = 24 // seconds the dust goes on floating after the last movement
const LETTERS = [3600, 2600] // how many of them gather in a room, on a large screen and a small
const STEPS = [1, 0.8, 0.64, 0.5] // how much of the full sharpness, on the move
const FACES = [
  ...ART_FONTS,
  ['600 40px "EB Garamond"', "Alter"],
  ['500 40px "EB Garamond"', "1745"],
]

/** What a shape in a room is told when nobody touches it (forms.js). */
export const IDLE = {
  ...{ on: false, tap: false, over: false, held: 0 },
  ...{ x: 0, y: 0, dx: 0, dy: 0 },
}

/** The colour each bay is furnished in: rug, leather and the scenery's own bindings. */
const BAYS = [
  [96, 24, 30],
  [22, 40, 74],
  [30, 66, 48],
  [92, 58, 24],
  [20, 52, 66],
  [70, 26, 54],
  [24, 30, 70],
]

export class World {
  constructor(canvas) {
    this.canvas = canvas
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    })
    const { renderer } = this
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.setClearColor(0x0c0806, 1)
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.05, 70)
    this.hall = new Hall(renderer)
    this.ray = new THREE.Raycaster()
    this.frustum = new THREE.Frustum()
    this.scratch = {
      matrix: new THREE.Matrix4(),
      point: new THREE.Vector2(),
      ball: new THREE.Sphere(),
      spot: new THREE.Vector3(),
    }
    this.rooms = [] // the secret rooms, as they are asked for
    this.waiting = [] // work on them that goes on after the next picture
    this.hurry = false
    this.width = this.height = 1
    this.ratio = 1
    this.step = 0
    this.times = { list: [], quick: 0 }
    this.coarse = false // whether the last picture was drawn at less than full sharpness
    this.rested = 0
    this.stirred = 0
  }

  /** Fetch and build everything. `progress` is told how far along it is, from 0 to 1. */
  async load({ books, rebbes, copies, base }, progress = () => {}) {
    const { hall, renderer, camera } = this
    await hall.load(`${base}hall/`, (share) => progress(share * 0.7))
    this.base = base
    this.doors = new Doors(hall)
    hall.setSideColours(BAYS)
    this.stacks = new Stacks(hall)
    rebbes.forEach((rebbe, side) => {
      const cloths = books
        .filter((book) => book.rebbe === rebbe.n)
        .map(bookBinding)
        .filter((binding) => binding.material !== "paper" && !binding.light)
        .map((binding) => binding.cloth)
      const own = [...new Map(cloths.map((cloth) => [cloth.join(), cloth])).values()]
      if (own.length) this.stacks.setCloths(side, own)
    })
    hall.house.add(this.stacks.group)
    this.volumes = new Volumes(hall, copies)
    hall.house.add(this.volumes.mesh)
    this.names = new Names(hall, rebbes)
    this.marker = new Marker(hall)
    this.motes = new Motes(hall)
    this.hand = new Hand(renderer, { hall, volumes: this.volumes, camera })
    this.hand.resize(this.width, this.height, this.ratio)
    progress(0.8)
    // Where the browser can, the shaders are made ready without holding up the page.
    await renderer.compileAsync?.(hall.scene, camera)
    progress(0.95)
    this.motes.points.visible = false
    hall.takeReflections()
    this.motes.points.visible = true
  }

  /**
   * The room behind a side's case, fetched when it is first asked for. It is built a little at a
   * time between one picture and the next, or as fast as it can be if somebody is waiting.
   */
  async room(side, hurry = false) {
    if (hurry) {
      this.hurry = true
      for (const go of this.waiting.splice(0)) go()
    }
    const { hall, renderer, camera, rooms } = this
    const rest = () => (this.hurry ? null : new Promise((go) => this.waiting.push(go)))
    if (!this.letters) {
      this.letters = new Letters(LETTERS[Number(matchMedia(COMPACT).matches)])
      await renderer.compileAsync?.(this.letters.group, camera)
    }
    rooms[side] ??= new Room(hall, side, this.stacks.palettes[side])
    const room = rooms[side]
    room.coming ??= room.load(`${this.base}rooms/`, renderer, camera, rest).then(() => {
      room.group.visible = false
      hall.scene.add(room.group)
    })
    try {
      await room.coming
    } catch (error) {
      if (rooms[side] === room) rooms[side] = null
      throw error
    } finally {
      this.hurry = false
    }
    return room
  }

  /** The lettering, once its faces have come. Calls `late` if some came after all. */
  async letter(late) {
    const { fonts } = document
    let there = true
    if (fonts?.load) {
      const all = Promise.allSettled(FACES.map(([font, text]) => fonts.load(font, text)))
      const wait = new Promise((done) => setTimeout(() => done(null), 2500))
      if (!(await Promise.race([all, wait]))) {
        there = false
        all.then(() => {
          this.write()
          late?.()
        })
      }
    }
    this.write()
    return there
  }

  write() {
    this.names.carve()
    this.volumes.stamp()
    this.letters?.sheet.again()
    this.stale = true
  }

  resize(width, height, ratio) {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.ratio = clamp(ratio || 1, 1, 2)
    this.sharpness = 0
    this.sharpen(1)
    this.hand?.resize(this.width, this.height, this.ratio)
    this.stale = true
  }

  sharpen(share) {
    const ratio = Math.max(0.75, this.ratio * share)
    if (ratio === this.sharpness) return
    this.sharpness = ratio
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(this.width, this.height, false)
    this.motes?.resize(this.height * ratio)
  }

  /** Aim at a point of the window. */
  aim(x, y) {
    const { point } = this.scratch
    point.set((x / this.width) * 2 - 1, 1 - (y / this.height) * 2)
    this.ray.setFromCamera(point, this.camera)
    return this.ray.ray
  }

  /**
   * What lies under a point of the window: { side, floor, deep, copy }. `slack` makes every
   * book so many metres wider, for a finger.
   */
  under(x, y, slack = 0) {
    const ray = this.aim(x, y)
    const { origin: o, direction: d } = ray
    const seen = sight(o.x, o.y, o.z, d.x, d.y, d.z, this.doorway)
    // Of a case that has moved into the wall, nothing can be taken.
    if (seen.deep && !this.doors.how(seen.side)) {
      const hit = this.volumes.pick(ray, seen.side, slack)
      if (hit && hit.distance < REACH) seen.copy = this.volumes.copies[hit.index]
    }
    return seen
  }

  /**
   * Where a point of the window lies in the upright plane in which the letters stand: how far to
   * the right of their middle and how far above it, or null if one looks away from it.
   */
  onStage(x, y) {
    const { origin: o, direction: d } = this.aim(x, y)
    const { side } = this.letters.room
    const { frame } = this.letters
    const [c, s] = [Math.cos(frame.turn), Math.sin(frame.turn)]
    const into = (px, pz) => {
      const [a, b] = intoRoom(side, px, pz)
      return [(a - frame.x) * c - (b - frame.z) * s, (a - frame.x) * s + (b - frame.z) * c]
    }
    const [ax, az] = into(o.x, o.z)
    const [bx, bz] = into(o.x + d.x, o.z + d.z)
    const t = az / (az - bz)
    if (!(t > 0) || t > 40) return null
    return [ax + (bx - ax) * t, o.y + d.y * t - frame.y]
  }

  /** And back: where in the window a place in that plane is seen. */
  fromStage(x, y) {
    const { side } = this.letters.room
    const { frame } = this.letters
    const { spot } = this.scratch
    const [px, pz] = [frame.x + x * Math.cos(frame.turn), frame.z - x * Math.sin(frame.turn)]
    const [ox, oz] = outOfRoom(side, px, pz)
    spot.set(ox, frame.y + y, oz).project(this.camera)
    return [((spot.x + 1) / 2) * this.width, ((1 - spot.y) / 2) * this.height]
  }

  /** Whether books can be pointed at from here. */
  near(where) {
    return where.far < REACH
  }

  /**
   * Go on by `dt` seconds. `moving` is whether the visitor is, `view` is for the hand.
   * Returns whether there is something new to draw.
   */
  update(dt, { moving, view, still, touch }) {
    const { hall, volumes, hand, marker, motes, doors, letters } = this
    const day = hall.day
    hall.update(dt)
    this.waiting.shift()?.()
    let stirs = volumes.update(dt)
    stirs = doors.update(dt) || stirs
    stirs = marker.update(dt) || stirs
    stirs = hand.update(dt, view) || stirs
    this.leaveOut()
    if (letters) {
      const { open } = this
      letters.enter(open)
      // What is seen of a room is never still.
      if (open?.group.visible) stirs = letters.update(dt, touch ?? IDLE) || stirs
    }
    stirs = moving || stirs || day !== hall.day
    this.stirred = stirs ? 0 : this.stirred + dt
    // Behind an open book nothing of the hall is seen.
    const covered = hand.covering >= 1
    if (motes.update(dt, !still && !covered && this.stirred < FLOAT) && !covered) stirs = true
    if (this.stale) {
      this.stale = false
      stirs = true
    }
    return stirs
  }

  /**
   * Draw if there is anything new. The picture is as sharp as the screen when it is at rest,
   * and on the move as sharp as the machine can keep up with.
   */
  draw(stirs, elapsed) {
    const { renderer, hall, hand, camera } = this
    const covered = hand.covering >= 1
    if (stirs) this.rested = 0
    else {
      this.rested += elapsed
      if (!this.coarse || this.rested < 0.12) return false
    }
    this.keepUp(stirs && !covered ? elapsed : 0)
    this.sharpen(stirs && !covered ? STEPS[this.step] : 1)
    this.coarse = this.sharpness < this.ratio
    if (!covered) {
      this.stacks.cull(this.frustum)
      renderer.render(hall.scene, camera)
    }
    hand.draw()
    return true
  }

  /** The side whose secret door can be walked and looked through, or -1. */
  get doorway() {
    const { doors } = this
    const side = doors.current
    return side >= 0 && this.rooms[side]?.ready && doors.isOpen(side) ? side : -1
  }

  /** The room one is in, or whose open door one sees, or null. */
  get open() {
    const side = this.doors.current
    return (side >= 0 && this.rooms[side]?.ready && this.rooms[side]) || null
  }

  /** Leave out the hall where only a room is seen, and a room behind a door that is not. */
  leaveOut() {
    const { hall, camera, frustum } = this
    const { ball, matrix } = this.scratch
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(matrix)
    for (const room of this.rooms) if (room) room.group.visible = false
    const room = this.open
    hall.house.visible = true
    if (!room) return
    const { x, z } = camera.position
    const within = sideOf(x, z) === room.side && intoRoom(room.side, x, z)[1] < AWAY - 11.47
    const [bx, bz] = outOfRoom(room.side, 0, AWAY - 12)
    ball.center.set(bx, 1.12, bz)
    ball.radius = 1.45
    const framed = frustum.intersectsSphere(ball)
    room.group.visible = within || framed
    hall.house.visible = !within || framed
    if (room.group.visible) room.update(camera)
  }

  /** Watch how long the pictures take, and settle on a sharpness. */
  keepUp(elapsed) {
    if (!elapsed || elapsed > 0.5) return
    const { times } = this
    times.list.push(elapsed)
    if (times.list.length < 21) return
    // The middle one: a picture held up by something else says nothing.
    const usual = times.list.sort((a, b) => a - b)[10]
    times.list = []
    if (usual > 1 / 42 && this.step < STEPS.length - 1) {
      this.step++
      times.quick = -6
    } else if (usual < 1 / 57 && this.step > 0 && ++times.quick > 6) {
      this.step--
      times.quick = -12
    }
  }
}
