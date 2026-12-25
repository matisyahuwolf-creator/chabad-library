// The secret rooms behind the Rebbes' own cases. Each was modelled and lit beforehand
// (scripts/hall/rooms.py), and is fetched when somebody begins to look for its door.
//
// A room is drawn in a frame of its own: the middle of its stage is the origin, y is up, x goes
// to the right as one comes in, and the hall lies toward +z.
import { decode, halos, picture } from "./hall.js"
import { TURN, soften } from "./hallmaterials.js"
import { ROOM_LIGHT, fitting, probe } from "./roommaterials.js"
import { bound, readRow, sceneryOf } from "./stacks.js"
import * as THREE from "./three.js"
import { damp } from "./util.js"
import { AWAY } from "./walk.js"

const VIEW = 1.7 // the height from which a room is seen in what shines in it
const DESKS = [0.6, 1.1] // how brightly an open book shines, and the one the visitor stands at

/**
 * How each room looks. In `sees`, `light` is how it is exposed, `sky` how bright its sky is,
 * `well` how bright a place is that counts as well lit, `glow` how much its lamps shine in the
 * air, and `high` how high it is. `air` has a colour and is more or less thick (`haze`), and
 * `door` is what falls out of its open door: a colour, and how bright.
 *
 * The rest is for the letters over its stage (letters.js, forms.js). `ink` goes from 0, where
 * they glow in the dark, to 1, where they stand like ink before a bright wall; `mirror` is how
 * clearly the stage shows them, `flare` how strongly they light the room, and `tones` are the
 * colours they come in, with one of its own for his name where that would not stand out.
 */
const LOOKS = [
  {
    sees: { light: 6.4, sky: 0.9, well: 0.4, glow: 1.0, high: 5.2 },
    air: { colour: [0.05, 0.033, 0.02], haze: 0.012 },
    door: { spill: [1.0, 0.62, 0.34], bright: 1.5 },
    letters: { ink: 0, mirror: 0.34, flare: 0.16 },
    tones: {
      main: [1, 0.64, 0.2],
      second: [0.26, 0.5, 1],
      third: [1, 0.36, 0.08],
      pale: [1, 0.88, 0.66],
      deep: [0.3, 0.12, 0.04],
    },
  },
  {
    sees: { light: 4.4, sky: 0.9, well: 0.5, glow: 0.9, high: 5.6 },
    air: { colour: [0.016, 0.03, 0.034], haze: 0.02 },
    door: { spill: [0.62, 0.86, 0.9], bright: 1.2 },
    letters: { ink: 0, mirror: 0.4, flare: 0.26 },
    tones: {
      main: [0.14, 0.72, 0.82],
      second: [1, 0.68, 0.22],
      third: [0.07, 0.34, 0.66],
      pale: [0.76, 0.95, 1],
      deep: [0.02, 0.07, 0.11],
    },
  },
  {
    sees: { light: 1.0, sky: 1.0, well: 0.8, glow: 0.5, high: 4.6 },
    air: { colour: [0.5, 0.5, 0.48], haze: 0.006 },
    door: { spill: [1.0, 0.95, 0.88], bright: 3.2 },
    letters: { ink: 1, mirror: 0.42, flare: 0.3 },
    tones: {
      main: [0.022, 0.06, 0.22],
      second: [0.78, 0.25, 0.015],
      third: [1, 0.52, 0.1],
      pale: [0.2, 0.27, 0.42],
      deep: [0.1, 0.06, 0.035],
    },
  },
  {
    sees: { light: 0.5, sky: 1.0, well: 1.0, glow: 0.3, high: 9.0 },
    air: { colour: [0.8, 0.86, 0.95], haze: 0.004 },
    door: { spill: [1.0, 0.9, 0.74], bright: 3.6 },
    letters: { ink: 1, mirror: 0.42, flare: 0.36 },
    tones: {
      name: [0.045, 0.018, 0.008],
      main: [0.13, 0.052, 0.018],
      second: [1, 0.6, 0.1],
      third: [0.03, 0.18, 0.42],
      pale: [0.36, 0.25, 0.14],
      deep: [0.06, 0.025, 0.01],
    },
  },
  {
    sees: { light: 2.5, sky: 1.0, well: 0.5, glow: 1.1, high: 9.0 },
    air: { colour: [0.012, 0.018, 0.034], haze: 0.016 },
    door: { spill: [0.8, 0.82, 1.0], bright: 1.1 },
    letters: { ink: 0, mirror: 0.36, flare: 0.42 },
    tones: {
      main: [1, 0.66, 0.24],
      second: [0.42, 0.62, 1],
      third: [1, 0.32, 0.05],
      pale: [1, 0.93, 0.8],
      deep: [0.03, 0.04, 0.09],
    },
  },
  {
    sees: { light: 0.6, sky: 1.0, well: 1.0, glow: 0.3, high: 9.0 },
    air: { colour: [0.7, 0.68, 0.5], haze: 0.005 },
    door: { spill: [1.0, 0.92, 0.66], bright: 3.2 },
    letters: { ink: 1, mirror: 0.42, flare: 0.34 },
    tones: {
      name: [1, 0.82, 0.42],
      main: [0.045, 0.05, 0.24],
      second: [1, 0.58, 0.06],
      third: [0.66, 0.07, 0.16],
      pale: [0.6, 0.74, 0.96],
      deep: [0.09, 0.05, 0.025],
    },
  },
  {
    sees: { light: 1.2, sky: 1.0, well: 0.7, glow: 0.8, high: 6.0 },
    air: { colour: [0.3, 0.24, 0.18], haze: 0.008 },
    door: { spill: [1.0, 0.78, 0.52], bright: 2.4 },
    letters: { ink: 0.85, mirror: 0.42, flare: 0.32 },
    tones: {
      main: [0.03, 0.08, 0.27],
      second: [1, 0.6, 0.12],
      third: [0.7, 0.09, 0.09],
      pale: [0.28, 0.33, 0.44],
      deep: [0.07, 0.04, 0.025],
    },
  },
]

export class Room {
  constructor(hall, side, cloths) {
    this.hall = hall
    this.side = side
    this.number = side + 1
    this.look = LOOKS[side]
    this.cloths = cloths
    this.ready = false
    this.group = new THREE.Group()
    this.group.name = `room ${side + 1}`
    this.group.matrixAutoUpdate = false
    this.home = new THREE.Matrix4()
      .makeRotationY(side * TURN)
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, -AWAY))
    this.back = this.home.clone().invert()
    this.group.matrix.copy(this.home)
    this.group.updateMatrixWorld(true)
    const { shared } = hall
    const value = (v) => ({ value: v })
    const { sees, air, door } = this.look
    this.beside = -1 // the desk the visitor stands at, 0 to 3
    this.shared = {
      dayMap: value(null),
      dayBroad: value(null),
      lampMap: value(null),
      lampBroad: value(null),
      mapPeak: value(new THREE.Vector2(1, 1)),
      sun: value(new THREE.Vector4(0, 1, 0, 0)),
      dayLight: value(new THREE.Vector3().setScalar(sees.light)),
      lampLight: value(new THREE.Vector3()),
      dayRoom: value(null),
      lampRoom: value(null),
      roomLight: value(new THREE.Vector4(1, 1, sees.well, 0)),
      time: shared.time,
      stoneMap: shared.stoneMap,
      woodMap: shared.woodMap,
      clothMap: shared.clothMap,
      eyeAt: value(new THREE.Vector3()),
      roomSize: value(new THREE.Vector4(4.9, sees.high, air.haze, 0)),
      air: value(new THREE.Vector3(...air.colour).divideScalar(sees.light)),
      skyLight: value(new THREE.Vector3().setScalar(sees.sky)),
      realm: value(new THREE.Vector4()),
      desks: value(new THREE.Vector4().setScalar(DESKS[0])),
      deskLight: value(new THREE.Vector3(...door.spill).multiplyScalar(sees.well * 0.36)),
      door: { value: shared.doors.value[side] },
      glow: value(new THREE.Vector3().setScalar(sees.glow * 3)),
    }
  }

  /**
   * Fetch and build the room. `rest` is awaited after each small piece of work, so that the
   * picture of the hall goes on moving meanwhile.
   */
  async load(base, renderer, camera, rest) {
    const { number: n, shared, group } = this
    const maps = {
      dayMap: "own",
      dayBroad: "own-broad",
      lampMap: "heart",
      lampBroad: "heart-broad",
    }
    const [data] = await Promise.all([
      fetch(`${base}${n}.json`).then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`${n}.json: ${r.status}`)),
      ),
      ...Object.entries(maps).map(async ([name, file]) => {
        shared[name].value = await picture(`${base}${n}-${file}.webp`, name.endsWith("Map"))
      }),
    ])
    shared.mapPeak.value.set(data.light.own, data.light.heart)
    shared.roomSize.value.x = data.apothem
    for (const name of Object.keys(maps)) {
      renderer.initTexture(shared[name].value)
      await rest()
    }
    for (const part of data.materials) {
      group.add(this.piece(part))
      await rest()
    }
    if (data.rows.length) {
      const geometry = sceneryOf(data.rows.map(readRow), { from: 2000 + n * 100 })
      const light = `#define TURN 0.0\n${ROOM_LIGHT}`
      const books = new THREE.Mesh(geometry, bound(shared, 0, this.cloths, light, ""))
      books.name = "books"
      books.frustumCulled = false
      books.matrixAutoUpdate = false
      group.add(books)
      await rest()
    }
    await this.reflect(renderer, rest)
    const lamps = data.halos.map(([x, y, z, size, strength]) => [x, z, AWAY - y, size, strength])
    this.halos = halos(lamps, shared.glow)
    group.add(this.halos)
    for (const thing of group.children) {
      thing.updateMatrixWorld(true)
      await renderer.compileAsync?.(thing, camera)
      await rest()
    }
    this.ready = true
    return this
  }

  /** One kind of surface, as rooms.py packed it. */
  piece(part) {
    const geometry = new THREE.BufferGeometry()
    const raw = decode(part.position, part.near ? Int16Array : Float32Array)
    const lean = decode(part.normal, Int8Array)
    const placed = new Float32Array(raw.length)
    const facing = new Float32Array(raw.length)
    const unit = part.near ? 1 / 4000 : 1
    for (let i = 0; i < raw.length; i += 3) {
      placed[i] = raw[i] * unit
      placed[i + 1] = raw[i + 2] * unit
      placed[i + 2] = -raw[i + 1] * unit
      facing[i] = lean[i] / 127
      facing[i + 1] = lean[i + 2] / 127
      facing[i + 2] = -lean[i + 1] / 127
    }
    const put = (name, array, n, unit) =>
      geometry.setAttribute(name, new THREE.BufferAttribute(array, n, unit))
    put("position", placed, 3)
    put("normal", facing, 3)
    put("uv", decode(part.uv, Float32Array), 2)
    put("light", decode(part.light, Int16Array), 2, true)
    put("tint", decode(part.tint, Uint8Array), 4, true)
    if (part.leaf) put("leaf", decode(part.leaf, Uint8Array), 1)
    geometry.setIndex(new THREE.BufferAttribute(decode(part.index, Uint16Array), 1))
    const material = fitting(part.name, this.number, this.shared, Boolean(part.leaf))
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = part.name
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    return mesh
  }

  /** Take the picture that shines in brass, water and floors, once for each of the two lights. */
  async reflect(renderer, rest) {
    const { shared, look } = this
    const scene = new THREE.Scene()
    const plain = probe(this.number, shared)
    for (const mesh of this.group.children) {
      if (mesh.name === "books") continue
      const copy = new THREE.Mesh(mesh.geometry, plain.of(mesh.name))
      copy.frustumCulled = false
      scene.add(copy)
    }
    for (const light of ["dayRoom", "lampRoom"]) {
      const target = new THREE.WebGLCubeRenderTarget(256, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
      })
      const eye = new THREE.CubeCamera(0.1, 40, target)
      eye.position.set(0, VIEW, 0)
      const own = light === "dayRoom"
      plain.light.value.set(own ? look.sees.light : 0, own ? 0 : 1)
      eye.update(renderer, scene)
      await rest()
      shared[light].value = soften(renderer, target, 128).texture
      await rest()
    }
    plain.dispose()
  }

  /**
   * Light the room by what has gathered over its stage: in what `colour` and how strongly
   * (`level`). `dim` is how much of the room's own light is left. Over the small city two lights
   * contend: `realm` says where the line between them runs, in the shape's own `frame`.
   */
  shine({ colour, level, dim, realm, frame }, dt) {
    const { shared } = this
    const { sees, letters } = this.look
    shared.lampLight.value.set(...colour).multiplyScalar(sees.light * letters.flare * level)
    shared.dayLight.value.setScalar(sees.light * dim)
    shared.skyLight.value.setScalar(sees.sky * dim)
    shared.glow.value.setScalar(sees.glow * 3 * dim)
    shared.roomLight.value.x = dim
    const desks = shared.desks.value
    for (let k = 0; k < 4; k++) {
      const goal = DESKS[Number(k === this.beside)]
      desks.setComponent(k, damp(desks.getComponent(k), goal, 2, dt))
    }
    const line = shared.realm.value
    line.w = realm ? realm.power : damp(line.w, 0, 4, dt)
    if (realm) line.set(Math.cos(frame.turn), -Math.sin(frame.turn), realm.at, line.w)
  }

  /** The visitor's eye. */
  update(camera) {
    this.shared.eyeAt.value.copy(camera.position).applyMatrix4(this.back)
  }
}
