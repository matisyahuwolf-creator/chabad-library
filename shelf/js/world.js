// Everything that is drawn: the hall, the books in it, and the one in the visitor's hands.
import * as THREE from "./three.js"
import { Marker, Motes } from "./air.js"
import { ART_FONTS, bookBinding } from "./bookart.js"
import { Hall } from "./hall.js"
import { Hand } from "./hand.js"
import { Names } from "./names.js"
import { Stacks } from "./stacks.js"
import { clamp } from "./util.js"
import { Volumes } from "./volumes.js"
import { sight } from "./walk.js"

const REACH = 4.6 // from how far a book can be pointed at, in metres
const FLOAT = 24 // seconds the dust goes on floating after the last movement
const STEPS = [1, 0.8, 0.64, 0.5] // how much of the full sharpness, on the move
const FACES = [
  ...ART_FONTS,
  ['600 40px "EB Garamond"', "Alter"],
  ['500 40px "EB Garamond"', "1745"],
]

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
    this.scratch = { matrix: new THREE.Matrix4(), point: new THREE.Vector2() }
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
    await hall.load(base, (share) => progress(share * 0.7))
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
    hall.scene.add(this.stacks.group)
    this.volumes = new Volumes(hall, copies)
    hall.scene.add(this.volumes.mesh)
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
    const seen = sight(o.x, o.y, o.z, d.x, d.y, d.z)
    if (seen.deep) {
      const hit = this.volumes.pick(ray, seen.side, slack)
      if (hit && hit.distance < REACH) seen.copy = this.volumes.copies[hit.index]
    }
    return seen
  }

  /** Whether books can be pointed at from here. */
  near(where) {
    return where.far < REACH
  }

  /**
   * Go on by `dt` seconds. `moving` is whether the visitor is, `view` is for the hand.
   * Returns whether there is something new to draw.
   */
  update(dt, { moving, view, still }) {
    const { hall, volumes, hand, marker, motes } = this
    const day = hall.day
    hall.update(dt)
    let stirs = volumes.update(dt)
    stirs = marker.update(dt) || stirs
    stirs = hand.update(dt, view) || stirs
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
      const { matrix } = this.scratch
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      this.stacks.cull(this.frustum.setFromProjectionMatrix(matrix))
      renderer.render(hall.scene, camera)
    }
    hand.draw()
    return true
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
