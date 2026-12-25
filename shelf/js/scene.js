// The shelf itself: every work as a bound book standing in a row, drawn with WebGL.
//
// Lengths are centimetres. A book's own frame: thickness along X, height along Y
// (0 at the foot), cover width along Z with the spine facing +Z, toward the reader.
// A Hebrew binding has its front board on the -X side, so it turns +90 degrees to
// show its cover; an English one is the mirror image.
//
// The row is a ring: past the last book stands the first again, so the reader is
// never looking at the end of a shelf. Positions are plain numbers that keep
// counting (position 0 and position `count` are the same book).

import * as THREE from "./three.js"
import {
  ART_FONTS,
  bookBinding,
  bookDimensions,
  pageEdgeCanvas,
  paintBack,
  paintFront,
  paintSpine,
} from "./bookart.js"
import { OpenBook, bookParts } from "./openbook.js"
import { clamp, damp, lerp, smoothstep } from "./util.js"

const DEG = Math.PI / 180
const FOV = 22 // a long lens, so the row stays square to the eye
const OPEN_ANGLE = 81 * DEG // how far the chosen book turns to face the room
const HERO_ANGLE = 63 * DEG // its pose on its own page
const GAP = 0.1 // air between shelved books
const SECTION_GAP = 3.4 // between one Rebbe's works and the next
const SEAM_GAP = 7 // where the last book meets the first
const OPEN_MARGIN = 1.7 // air each side of the open book
const OPEN_PULL = 3.4 // how far the open book steps out of the row
const HOVER_PULL = 1.5
const AWAY = 170 // how far the row parts when one book takes the page

// A book taken down to be read lies open on a slope facing the reader.
const READ_OPEN = 1.2 // seconds to come off the shelf and fall open
const READ_CLOSE = 0.95
const READ_TILT = 25 * DEG // how far the open book leans back from upright
const READ_TILT_COMPACT = 17 * DEG
const READ_PITCH = 5 * DEG
const READ_AT = [0, 16, 2] // where the middle of the open spread is held
const READ_SINGLE = 380 // a page narrower than this many pixels is shown one at a time
const KEY_FROM = [-62, 140, 128] // the key light, measured from what it is aimed at

const FACE_NEG = 0 // material slots of a book
const FACE_POS = 1
const SPINE = 2
const CLOTH = 3
const PAPER = 4

const ease = (t) => t * t * (3 - 2 * t)
const mod = (value, n) => ((value % n) + n) % n
/** The signed shortest way round a ring of length n, in [-n/2, n/2). */
const around = (value, n) => mod(value + n / 2, n) - n / 2

/* ----------------------------------------------------------------- geometry */

class Builder {
  constructor() {
    this.groups = [[], [], [], [], []]
  }

  /** Four corners going round a flat face. Turns itself to face along `normal`. */
  quad(group, corners, normal, uvs = [0, 0, 1, 0, 1, 1, 0, 1]) {
    let [p0, p1, p2, p3] = corners
    let t = [uvs.slice(0, 2), uvs.slice(2, 4), uvs.slice(4, 6), uvs.slice(6, 8)]
    const ux = p1[0] - p0[0]
    const uy = p1[1] - p0[1]
    const uz = p1[2] - p0[2]
    const vx = p2[0] - p0[0]
    const vy = p2[1] - p0[1]
    const vz = p2[2] - p0[2]
    const facing =
      (uy * vz - uz * vy) * normal[0] +
      (uz * vx - ux * vz) * normal[1] +
      (ux * vy - uy * vx) * normal[2]
    if (facing < 0) {
      ;[p1, p3] = [p3, p1]
      t = [t[0], t[3], t[2], t[1]]
    }
    const out = this.groups[group]
    const v = (p, uv) => out.push(p[0], p[1], p[2], normal[0], normal[1], normal[2], uv[0], uv[1])
    v(p0, t[0])
    v(p1, t[1])
    v(p2, t[2])
    v(p0, t[0])
    v(p2, t[2])
    v(p3, t[3])
  }

  /** A triangle with its own normal at each corner, already wound to face out. */
  tri(group, a, b, c) {
    this.groups[group].push(...a, ...b, ...c)
  }

  build() {
    const total = this.groups.reduce((sum, g) => sum + g.length, 0) / 8
    const position = new Float32Array(total * 3)
    const normal = new Float32Array(total * 3)
    const uv = new Float32Array(total * 2)
    const geometry = new THREE.BufferGeometry()
    let vertex = 0
    this.groups.forEach((data, index) => {
      const count = data.length / 8
      if (!count) return
      geometry.addGroup(vertex, count, index)
      for (let i = 0; i < count; i++, vertex++) {
        position.set(data.slice(i * 8, i * 8 + 3), vertex * 3)
        normal.set(data.slice(i * 8 + 3, i * 8 + 6), vertex * 3)
        uv.set(data.slice(i * 8 + 6, i * 8 + 8), vertex * 2)
      }
    })
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3))
    geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3))
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2))
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
  }
}

/** Two boards, a rounded spine, and the block of pages set back between them. */
function buildBook(dims, format) {
  const { t, h, w } = dims
  const { wrapper, board, square, round } = bookParts(dims, format)
  const ht = t / 2
  const hw = w / 2
  const back = hw - round // where the boards end and the spine begins
  const b = new Builder()

  // The two boards, outside faces. u runs across the board as the reader sees it.
  b.quad(
    FACE_NEG,
    [
      [-ht, 0, -hw],
      [-ht, 0, back],
      [-ht, h, back],
      [-ht, h, -hw],
    ],
    [-1, 0, 0],
    [0, 0, 1, 0, 1, 1, 0, 1],
  )
  b.quad(
    FACE_POS,
    [
      [ht, 0, back],
      [ht, 0, -hw],
      [ht, h, -hw],
      [ht, h, back],
    ],
    [1, 0, 0],
    [0, 0, 1, 0, 1, 1, 0, 1],
  )

  // The edges and insides of the boards, in plain cloth.
  for (const side of [-1, 1]) {
    const outer = side * ht
    const inner = side * (ht - board)
    b.quad(
      CLOTH,
      [
        [outer, 0, -hw],
        [inner, 0, -hw],
        [inner, h, -hw],
        [outer, h, -hw],
      ],
      [0, 0, -1],
    )
    b.quad(
      CLOTH,
      [
        [outer, h, -hw],
        [inner, h, -hw],
        [inner, h, back],
        [outer, h, back],
      ],
      [0, 1, 0],
    )
    b.quad(
      CLOTH,
      [
        [outer, 0, -hw],
        [inner, 0, -hw],
        [inner, 0, back],
        [outer, 0, back],
      ],
      [0, -1, 0],
    )
    b.quad(
      CLOTH,
      [
        [inner, 0, -hw],
        [inner, 0, back],
        [inner, h, back],
        [inner, h, -hw],
      ],
      [-side, 0, 0],
    )
  }

  // The spine: an arc from board to board.
  const radius = (ht * ht + round * round) / (2 * round)
  const centre = hw - radius
  const half = Math.asin(Math.min(1, ht / radius))
  const segments = wrapper ? 2 : 10
  const arc = []
  for (let i = 0; i <= segments; i++) {
    const phi = -half + (i / segments) * half * 2
    arc.push({
      x: radius * Math.sin(phi),
      z: centre + radius * Math.cos(phi),
      nx: Math.sin(phi),
      nz: Math.cos(phi),
      u: i / segments,
    })
  }
  for (let i = 0; i < segments; i++) {
    const a = arc[i]
    const c = arc[i + 1]
    const a0 = [a.x, 0, a.z, a.nx, 0, a.nz, a.u, 0]
    const a1 = [a.x, h, a.z, a.nx, 0, a.nz, a.u, 1]
    const c0 = [c.x, 0, c.z, c.nx, 0, c.nz, c.u, 0]
    const c1 = [c.x, h, c.z, c.nx, 0, c.nz, c.u, 1]
    b.tri(SPINE, a0, c0, c1)
    b.tri(SPINE, a0, c1, a1)
    // Head and tail caps of the spine.
    if (i > 0) {
      const first = arc[0]
      b.tri(
        CLOTH,
        [first.x, h, first.z, 0, 1, 0, 0, 0],
        [a.x, h, a.z, 0, 1, 0, 0, 0],
        [c.x, h, c.z, 0, 1, 0, 0, 0],
      )
      b.tri(
        CLOTH,
        [first.x, 0, first.z, 0, -1, 0, 0, 0],
        [c.x, 0, c.z, 0, -1, 0, 0, 0],
        [a.x, 0, a.z, 0, -1, 0, 0, 0],
      )
    }
  }

  // The pages. The texture is fine lines across the thickness, in real centimetres.
  const px = ht - board
  const fore = -hw + square
  const top = h - square
  const foot = square
  const k = 0.17
  b.quad(
    PAPER,
    [
      [-px, top, back],
      [px, top, back],
      [px, top, fore],
      [-px, top, fore],
    ],
    [0, 1, 0],
    [-px * k, 0, px * k, 0, px * k, 1, -px * k, 1],
  )
  b.quad(
    PAPER,
    [
      [-px, foot, fore],
      [px, foot, fore],
      [px, foot, back],
      [-px, foot, back],
    ],
    [0, -1, 0],
    [-px * k, 0, px * k, 0, px * k, 1, -px * k, 1],
  )
  b.quad(
    PAPER,
    [
      [px, foot, fore],
      [-px, foot, fore],
      [-px, top, fore],
      [px, top, fore],
    ],
    [0, 0, -1],
    [px * k, 0, -px * k, 0, -px * k, 1, px * k, 1],
  )
  return b.build()
}

/* -------------------------------------------------------------- environment */

// A plain studio: a grey room and a few soft lights. It is seen in the foil
// stamping, which is why the books glint as they turn, and it lends a little light
// to whatever the lamps do not reach. The lamps do the real work, so it is kept dim.
const ROOM = 0.24
function buildEnvironment(renderer) {
  const scene = new THREE.Scene()
  const made = []
  const add = (geometry, material, place) => {
    const mesh = new THREE.Mesh(geometry, material)
    place?.(mesh)
    scene.add(mesh)
    made.push(geometry, material)
  }
  add(
    new THREE.BoxGeometry(500, 360, 500),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.42 * ROOM, 0.42 * ROOM, 0.44 * ROOM),
      side: THREE.BackSide,
    }),
  )
  const light = (width, height, rgb, strength, position) =>
    add(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(...rgb.map((value) => value * strength * ROOM)),
        side: THREE.DoubleSide,
      }),
      (mesh) => {
        mesh.position.set(...position)
        mesh.lookAt(0, 20, 0)
      },
    )
  light(320, 200, [1, 0.95, 0.88], 5.2, [0, 176, 30]) // overhead
  light(150, 200, [1, 0.98, 0.94], 3.6, [-230, 70, 150]) // key, front left
  light(110, 180, [0.86, 0.91, 1], 1.5, [236, 50, 80]) // fill, right
  light(360, 26, [1, 1, 1], 7, [0, 96, 246]) // a strip behind the reader
  light(360, 60, [1, 0.97, 0.92], 1.4, [0, 10, 248])
  const pmrem = new THREE.PMREMGenerator(renderer)
  // The room is far larger than the generator's default reach of 100.
  const target = pmrem.fromScene(scene, 0.035, 1, 1200)
  pmrem.dispose()
  for (const item of made) item.dispose()
  return target.texture
}

// The soft dark patch a standing book leaves on the floor around its foot.
function blobTexture() {
  const size = 96
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const ctx = canvas.getContext("2d")
  const image = ctx.createImageData(size, size)
  const half = size / 2
  const core = half * 0.42
  const fade = half - core - 1
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(0, Math.abs(x + 0.5 - half) - core)
      const dy = Math.max(0, Math.abs(y + 0.5 - half) - core)
      const v = 1 - smoothstep(0, 1, Math.hypot(dx, dy) / fade)
      const i = (y * size + x) * 4
      image.data[i] = image.data[i + 1] = image.data[i + 2] = v * v * 255
      image.data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.NoColorSpace
  return texture
}

/* -------------------------------------------------------------------- shelf */

export class Shelf {
  /**
   * @param canvas  the <canvas> to draw on
   * @param books   catalog records, in shelf order
   * @param rebbes  author records
   */
  constructor(canvas, books, rebbes) {
    this.canvas = canvas
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    })
    this.renderer = renderer
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.2
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap

    this.scene = new THREE.Scene()
    this.scene.environment = buildEnvironment(renderer)
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 12, 1600)
    this.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

    const key = new THREE.DirectionalLight(0xfff3e4, 3.3)
    key.position.set(KEY_FROM[0], 10 + KEY_FROM[1], KEY_FROM[2])
    key.target.position.set(0, 10, 0)
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.radius = 3.2
    key.shadow.bias = -0.0006
    key.shadow.normalBias = 0.16
    const shadowCamera = key.shadow.camera
    shadowCamera.left = -82
    shadowCamera.right = 82
    shadowCamera.top = 60
    shadowCamera.bottom = -50
    shadowCamera.near = 60
    shadowCamera.far = 380
    shadowCamera.updateProjectionMatrix()
    this.scene.add(key, key.target)
    this.key = key
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.9)
    fill.position.set(120, 60, 140)
    // From the right, low: lifts the boards that face away from the key light.
    const side = new THREE.DirectionalLight(0xffe9d6, 1.25)
    side.position.set(170, 46, 24)
    this.scene.add(fill, side)

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 420),
      new THREE.ShadowMaterial({ opacity: 0.3 }),
    )
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this.scene.add(floor)
    this.floor = floor

    this.papers = new Map()
    this.blobGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    this.blobMaterial = new THREE.MeshBasicMaterial({
      color: 0x000000,
      alphaMap: blobTexture(),
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    })
    // The chosen book's own patch, so it can fade as the book is lifted to be read.
    this.heroBlob = this.blobMaterial.clone()
    // Drawn into the shadow map only: in the picture itself it writes nothing.
    this.casterMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })

    const byNumber = new Map(rebbes.map((rebbe) => [rebbe.n, rebbe]))
    this.items = books.map((book, index) => this.makeItem(book, byNumber.get(book.rebbe), index))
    this.meshes = this.items.map((item) => item.mesh)
    this.tallest = Math.max(...this.items.map((item) => item.dims.h))

    // Where each book stands when every book is shut: the ruler for dragging.
    this.rest = []
    let cursor = 0
    this.items.forEach((item, index) => {
      if (index > 0 && item.book.rebbe !== this.items[index - 1].book.rebbe) cursor += SECTION_GAP
      this.rest.push(cursor + item.dims.t / 2)
      cursor += item.dims.t + GAP
    })
    this.restLength = cursor + SEAM_GAP

    // If the graphics context is lost and returned, the studio has to be relit.
    canvas.addEventListener("webglcontextlost", (event) => event.preventDefault())
    canvas.addEventListener("webglcontextrestored", () => {
      this.scene.environment = buildEnvironment(renderer)
      this.lastSignature = ""
    })

    this.raycaster = new THREE.Raycaster()
    this.pointer = new THREE.Vector2()
    this.width = 1
    this.height = 1
    this.clearTop = 0
    this.compact = false
    this.detail = 0
    this.hero = 0
    this.tilt = { x: 0, y: 0 }
    this.intro = 1
    this.introFrom = 0
    this.cmPerPx = 0.05
    this.covers = [] // books that currently hold painted boards, oldest first
    this.painted = false
    this.lastSignature = ""
    this.spinePpcm = 28
    this.coverPpcm = 40
    this.pixelRatio = 1

    this.reader = null // the open copy of the chosen book, while it is being read
    this.reading = 0 // 0 on the shelf … 1 lying open
    this.single = false // one page at a time, where two would be too small to read
    this.pan = 0 // how far the camera has moved across to the page being read
    this.shadowReach = -1
    this.scratch = {
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      turnFrom: new THREE.Quaternion(),
      turnTo: new THREE.Quaternion(),
      euler: new THREE.Euler(),
      point: new THREE.Vector3(),
    }
  }

  makeItem(book, rebbe, index) {
    const dims = bookDimensions(book)
    const binding = bookBinding(book)
    const cloth = new THREE.MeshStandardMaterial({
      color: new THREE.Color().setRGB(
        binding.cloth[0] / 255,
        binding.cloth[1] / 255,
        binding.cloth[2] / 255,
        THREE.SRGBColorSpace,
      ),
      roughness: binding.material === "paper" ? 0.92 : 0.84,
      metalness: 0,
      envMapIntensity: 0.9,
    })
    const mesh = new THREE.Mesh(buildBook(dims, book.format), [
      cloth,
      cloth,
      cloth,
      cloth,
      this.paper(binding),
    ])
    mesh.receiveShadow = true
    mesh.userData.index = index

    // A plain, unseen copy of the book throws its shadow. Left to the book itself,
    // the shadow pass would bind every painted cover as well, and can go on holding
    // one after it has been thrown away.
    const caster = new THREE.Mesh(mesh.geometry, this.casterMaterial)
    caster.castShadow = true
    caster.raycast = () => {}
    mesh.add(caster)

    const blob = new THREE.Mesh(this.blobGeometry, this.blobMaterial)
    blob.scale.set(dims.t + 6, 1, dims.w + 9)
    blob.position.set(0, 0.03, 1.6)
    blob.renderOrder = 2

    const group = new THREE.Group()
    group.add(mesh, blob)
    this.scene.add(group)
    return {
      book,
      rebbe,
      index,
      dims,
      binding,
      mesh,
      blob,
      group,
      cloth,
      turn: book.binding === "ltr" ? -1 : 1,
      open: 0,
      hover: 0,
      away: 0,
      centre: 0,
      spine: null,
      front: null,
      back: null,
    }
  }

  paper(binding) {
    const key = binding.gilt ? "gilt" : `tone${Math.round(binding.paperTone * 2)}`
    if (!this.papers.has(key)) {
      const texture = new THREE.CanvasTexture(
        pageEdgeCanvas(Math.round(binding.paperTone * 2) / 2, binding.gilt),
      )
      texture.colorSpace = THREE.SRGBColorSpace
      texture.wrapS = THREE.RepeatWrapping
      texture.anisotropy = this.anisotropy
      this.papers.set(
        key,
        new THREE.MeshStandardMaterial({
          map: texture,
          roughness: binding.gilt ? 0.36 : 0.9,
          metalness: binding.gilt ? 0.9 : 0,
          envMapIntensity: binding.gilt ? 1.1 : 0.8,
        }),
      )
    }
    return this.papers.get(key)
  }

  /* ------------------------------------------------------------- textures */

  /**
   * Wait for the lettering faces, so nothing is stamped in a fallback font. On a
   * slow connection the shelf does not wait for ever: it starts with what it has
   * and stamps every book again once the faces arrive.
   */
  async loadFonts(timeout = 2500) {
    if (!document.fonts?.load) return
    const all = Promise.all(
      ART_FONTS.map(([font, sample]) => document.fonts.load(font, sample)),
    ).then(
      () => true,
      () => true,
    )
    const late = new Promise((done) => setTimeout(() => done(false), timeout))
    if (!(await Promise.race([all, late]))) all.then(() => this.repaint())
  }

  /** Take every painted surface off, so each is painted afresh as it is needed. */
  repaint() {
    for (const item of this.items) {
      const materials = item.mesh.material
      materials[FACE_NEG] = materials[FACE_POS] = materials[SPINE] = item.cloth
      this.discard(item.spine)
      this.discard(item.front)
      this.discard(item.back)
      item.spine = item.front = item.back = null
    }
    this.covers = []
    this.lastSignature = ""
  }

  surfaceMaterial(art, binding) {
    const color = new THREE.CanvasTexture(art.color)
    color.colorSpace = THREE.SRGBColorSpace
    color.anisotropy = this.anisotropy
    const data = new THREE.CanvasTexture(art.data)
    data.colorSpace = THREE.NoColorSpace
    data.anisotropy = this.anisotropy
    return new THREE.MeshStandardMaterial({
      map: color,
      bumpMap: data,
      bumpScale: binding.material === "paper" ? 0.03 : 0.085,
      roughnessMap: data,
      metalnessMap: data,
      roughness: 1,
      metalness: 0.86,
      envMapIntensity: 1,
    })
  }

  discard(material) {
    if (!material) return
    for (const texture of [material.map, material.bumpMap]) {
      if (!texture) continue
      const canvas = texture.image
      texture.dispose()
      if (canvas) canvas.width = canvas.height = 0
    }
    material.dispose()
  }

  paintSpineFor(item) {
    const art = paintSpine(item.book, item.rebbe, item.dims, item.binding, this.spinePpcm)
    item.spine = this.surfaceMaterial(art, item.binding)
    item.mesh.material[SPINE] = item.spine
  }

  paintFrontFor(item) {
    const art = paintFront(item.book, item.rebbe, item.dims, item.binding, this.coverPpcm)
    item.front = this.surfaceMaterial(art, item.binding)
    item.mesh.material[item.turn > 0 ? FACE_NEG : FACE_POS] = item.front
    this.covers = this.covers.filter((other) => other !== item)
    this.covers.push(item)
  }

  paintBackFor(item) {
    const art = paintBack(item.book, item.dims, item.binding, Math.round(this.coverPpcm * 0.7))
    item.back = this.surfaceMaterial(art, item.binding)
    item.mesh.material[item.turn > 0 ? FACE_POS : FACE_NEG] = item.back
  }

  /** Put plain cloth back on boards that are far from the reader. */
  trimCovers(centre) {
    const keep = this.compact ? 6 : 9
    const count = this.items.length
    const distance = (item) => Math.abs(around(item.index - centre, count))
    while (this.covers.length > keep) {
      let farthest = 0
      for (let i = 1; i < this.covers.length; i++) {
        if (distance(this.covers[i]) > distance(this.covers[farthest])) farthest = i
      }
      const item = this.covers[farthest]
      if (distance(item) <= 2) break
      this.covers.splice(farthest, 1)
      item.mesh.material[FACE_NEG] = item.cloth
      item.mesh.material[FACE_POS] = item.cloth
      this.discard(item.front)
      this.discard(item.back)
      item.front = item.back = null
    }
  }

  /** The most useful thing still to paint, nearest the reader first. */
  nextJob(centre, boards, detail) {
    const items = this.items
    const count = items.length
    const far = Math.ceil(count / 2)
    const at = (offset) => items[mod(centre + offset, count)]
    const active = at(0)
    if (active && !active.spine) return () => this.paintSpineFor(active)
    if (active && boards && !active.front) return () => this.paintFrontFor(active)
    for (let reach = 1; reach <= Math.min(14, far); reach++) {
      for (const offset of [reach, -reach]) {
        const item = at(offset)
        if (item && !item.spine) return () => this.paintSpineFor(item)
      }
    }
    if (active && boards && detail && !active.back) return () => this.paintBackFor(active)
    for (const offset of boards ? [1, -1, 2, -2] : []) {
      const item = at(offset)
      if (item && !item.front) return () => this.paintFrontFor(item)
    }
    for (let reach = 15; reach <= far; reach++) {
      for (const offset of [reach, -reach]) {
        const item = at(offset)
        if (item && !item.spine) return () => this.paintSpineFor(item)
      }
    }
    return null
  }

  /** Paint for at most `budget` milliseconds. Returns true if anything was painted. */
  pump(centre, boards, detail, budget) {
    const start = performance.now()
    let worked = false
    while (true) {
      const job = this.nextJob(centre, boards, detail)
      if (!job) break
      job()
      worked = true
      if (performance.now() - start >= budget) break
    }
    if (worked) this.trimCovers(centre)
    return worked
  }

  /* --------------------------------------------------------------- layout */

  /** `clearTop`: how far down the page the titles reach, in pixels. The row stays below. */
  resize(width, height, pixelRatio, clearTop = 0) {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.clearTop = clearTop
    this.compact = width < 760 || width / height < 0.82
    const ratio = Math.min(pixelRatio || 1, 2)
    this.pixelRatio = ratio
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(this.width, this.height, false)
    // Sharp enough for the size a book reaches on this screen, and no more.
    const tall = this.height * ratio
    this.spinePpcm = Math.round(clamp((tall * 0.56) / 24, 18, 32))
    this.coverPpcm = Math.round(clamp((tall * 0.66) / 24, 24, 46))
    this.lastSignature = ""
  }

  /** How much of the room the camera takes in, top to bottom, at the row. */
  shelfSpan() {
    // Wide enough for an open folio on a narrow screen, and, on a short one, small
    // enough that the tallest book still stands clear of the titles above it.
    const room = this.floorLine() - this.clearTop / this.height
    const clear = room > 0.25 ? (this.tallest + 1.6) / room : 0
    return Math.max(47, 25 / (this.width / this.height), clear)
  }

  /** Where the floor line sits on the page, as a fraction from the top. */
  floorLine() {
    return this.compact ? 0.815 : 0.855
  }

  /** How far along the shut row a shelf position lies, in centimetres. */
  restFocus(position) {
    const rest = this.rest
    const count = rest.length
    if (!count) return 0
    const whole = Math.floor(position)
    const i = mod(whole, count)
    const lap = ((whole - i) / count) * this.restLength
    const here = rest[i] + lap
    const there = i + 1 < count ? rest[i + 1] + lap : rest[0] + lap + this.restLength
    return lerp(here, there, position - whole)
  }

  /** The inverse of restFocus: the shelf position that lies `x` centimetres along. */
  restPosition(x) {
    const rest = this.rest
    const count = rest.length
    if (!count) return 0
    const laps = Math.floor((x - rest[0]) / this.restLength)
    const within = x - laps * this.restLength
    let lo = 0
    let hi = count - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (rest[mid] <= within) lo = mid
      else hi = mid - 1
    }
    const next = lo + 1 < count ? rest[lo + 1] : rest[0] + this.restLength
    return laps * count + lo + (within - rest[lo]) / (next - rest[lo])
  }

  startIntro(from) {
    this.intro = 0
    this.introFrom = from
  }

  /* -------------------------------------------------------------- reading */

  /** Make the open copy of a book. It takes the book's place while it is read. */
  openReader(item, spread) {
    const paper = this.paper(item.binding)
    const reader = new OpenBook({
      book: item.book,
      rebbe: item.rebbe,
      dims: item.dims,
      binding: item.binding,
      dir: item.turn,
      cloth: item.cloth,
      edge: { map: paper.map, gilt: item.binding.gilt },
      caster: this.casterMaterial,
      blob: this.blobMaterial.alphaMap,
      anisotropy: this.anisotropy,
    })
    reader.item = item
    reader.spread = clamp(spread, 0, reader.leaves)
    this.scene.add(reader.group)
    item.mesh.visible = false
    item.blob.material = this.heroBlob
    this.reader = reader
    this.reading = 0
    this.pan = 0
  }

  closeReader() {
    const reader = this.reader
    if (!reader) return
    reader.item.mesh.visible = true
    reader.item.blob.material = this.blobMaterial
    reader.dispose()
    this.reader = null
    this.reading = 0
    this.lastSignature = ""
  }

  /** A typeface for the pages arrived late: set the open book's pages again. */
  refreshPages() {
    this.reader?.recompose()
    this.lastSignature = ""
  }

  /** The room an open book of this size needs, top to bottom, for the page to be read. */
  readingFrame(reader, view) {
    const top = view.readTop ?? 64
    const bottom = view.readBottom ?? 78
    const roomHigh = Math.max(160, this.height - top - bottom)
    const roomWide = Math.max(160, this.width - (this.compact ? 12 : 56))
    const tilt = this.compact ? READ_TILT_COMPACT : READ_TILT
    const parts = reader.parts
    const high = ((parts.h * Math.cos(tilt - READ_PITCH) + 2.2) * this.height) / roomHigh
    const both = ((reader.halfWidth() * 2 + 2.4) * this.height) / roomWide
    const one = ((parts.leaf.w + parts.square + 1.3) * this.height) / roomWide
    // One page at a time where two would be too small to read, and only where that
    // makes the page larger: in a low, wide window it is the height that holds the
    // book small, and both pages may as well be shown.
    const two = Math.max(high, both)
    const alone = Math.max(high, one)
    const single = (parts.leaf.w / two) * this.height < READ_SINGLE && alone < two * 0.92
    const span = single ? alone : two
    return { span, single, tilt, centre: (top + roomHigh / 2) / this.height }
  }

  /**
   * What the page needs to know about the book lying open; null when none is.
   * `open` runs 0 on the shelf … 1 lying open.
   */
  readerState() {
    const reader = this.reader
    if (!reader) return null
    return {
      index: reader.item.index,
      count: reader.count,
      pages: reader.composition.pages,
      single: this.single,
      open: this.reading,
      turning: Boolean(reader.turn),
    }
  }

  /**
   * Which page of the open book lies under a point of the canvas (CSS pixels):
   * 1 the side still to be read, -1 the side already read, 0 neither.
   */
  readerSide(x, y) {
    const reader = this.reader
    if (!reader || this.reading < 1) return 0
    const point = this.scratch.point
    const across = (at, up) => {
      point.set(at, up, 0)
      reader.group.localToWorld(point).project(this.camera)
      return [(point.x * 0.5 + 0.5) * this.width, (0.5 - point.y * 0.5) * this.height]
    }
    const h = reader.parts.h
    const [, top] = across(0, h)
    const [, bottom] = across(0, 0)
    if (y < top - 8 || y > bottom + 8) return 0
    const up = clamp((bottom - y) / Math.max(1, bottom - top), 0, 1) * h
    const [gutter] = across(reader.gutter, up)
    const reach = reader.halfWidth()
    const [a] = across(-reach, up)
    const [b] = across(reach, up)
    if (x < Math.min(a, b) - 8 || x > Math.max(a, b) + 8) return 0
    // The unread pages lie to the left of a Hebrew binding and to the right of an English one.
    const left = x < gutter
    return left === reader.dir > 0 ? 1 : -1
  }

  /**
   * Advance and draw one frame.
   * view: { position, active, hover, detail (bool), spin, pointerX, pointerY, still }
   * Returns true while anything is still moving or waiting to be painted.
   */
  update(dt, view) {
    const items = this.items
    const count = items.length
    if (!count) return false
    let motion = 0
    const settle = (current, target, rate) => {
      let next = damp(current, target, rate, dt)
      if (Math.abs(next - target) < 0.0004) next = target
      motion += Math.abs(next - current)
      return next
    }

    const detailOn = view.detail ? 1 : 0
    this.detail = settle(this.detail, detailOn, 6.2)
    // The book in front stays the one whose open copy is out until that copy is
    // shut: if another book is chosen meanwhile, the copy is shut quickly, not
    // dropped. (Far along the shelf it is out of sight, and is simply put away.)
    let hurry = 1
    if (view.active >= 0 && view.active < count) {
      const out = this.reader && this.reader.item.index !== view.active ? this.reader.item : null
      const near = out && Math.abs(around(view.position - out.index, count)) < 3
      if (near && this.reading > 0 && !view.still) hurry = 3.4
      else this.hero = view.active
    }

    // The book being read: its open copy is made when asked for, and put away once
    // it is back on the shelf.
    const wantRead = Boolean(view.reading) && view.active === this.hero
    const wantSpread = Math.floor(((view.page || 0) + 1) / 2)
    if (this.reader && this.reader.item !== items[this.hero]) this.closeReader()
    if (this.reader && !wantRead && this.reading === 0) this.closeReader()
    if (wantRead && !this.reader) this.openReader(items[this.hero], wantSpread)
    const reader = this.reader
    if (reader) {
      const before = this.reading
      if (view.still) this.reading = wantRead ? 1 : 0
      else {
        const step = wantRead ? dt / READ_OPEN : (-dt * hurry) / READ_CLOSE
        this.reading = clamp(before + step, 0, 1)
      }
      motion += Math.abs(this.reading - before)
    }
    const apart = view.detail || wantRead
    this.intro = view.still ? 1 : settle(this.intro, 1, 2.6)
    this.tilt.x = settle(this.tilt.x, view.still ? 0 : -(view.pointerX || 0) * 1.5 * DEG, 3.2)
    this.tilt.y = settle(this.tilt.y, view.still ? 0 : (view.pointerY || 0) * 0.7 * DEG, 3.2)

    const position = view.position
    for (let i = 0; i < count; i++) {
      const item = items[i]
      const chosen = i === view.active
      let open = 0
      if (chosen) {
        open = view.detail ? 1 : 1 - smoothstep(0.3, 1.1, Math.abs(around(position - i, count)))
      }
      item.open = settle(item.open, open, 8.5)
      item.hover = settle(item.hover, i === view.hover && !chosen && !view.detail ? 1 : 0, 13)
      item.away = settle(item.away, apart && i !== this.hero ? 1 : 0, apart ? 4.6 : 6.4)
    }

    // Stand the books in their row. An open book needs its cover's width.
    let cursor = 0
    for (let i = 0; i < count; i++) {
      const item = items[i]
      if (i > 0 && item.book.rebbe !== items[i - 1].book.rebbe) cursor += SECTION_GAP
      const e = ease(item.open)
      const angle = e * OPEN_ANGLE
      const foot = item.dims.t * Math.cos(angle) + item.dims.w * Math.sin(angle)
      const margin = e * OPEN_MARGIN
      item.centre = cursor + margin + foot / 2
      cursor += foot + margin * 2 + GAP
    }
    const length = cursor + SEAM_GAP
    const whole = Math.floor(position)
    const base = mod(whole, count)
    const next = (base + 1) % count
    const focus = lerp(
      items[base].centre,
      items[next].centre + (next <= base ? length : 0),
      position - whole,
    )

    const k = ease(this.detail)
    const spin = (view.spin || 0) * k
    const introEase = 1 - Math.pow(1 - clamp(this.intro, 0, 1), 3)
    for (let i = 0; i < count; i++) {
      const item = items[i]
      const e = ease(item.open)
      const isHero = i === this.hero
      const heroK = isHero ? k : 0
      const angle = lerp(e * OPEN_ANGLE, HERO_ANGLE, heroK)
      const arrive = Math.abs(around(i - this.introFrom, count))
      const late = clamp(introEase * 1.9 - Math.min(arrive, 16) * 0.055, 0, 1)
      const entering = (1 - ease(late)) * 46
      // When one book takes the page the row parts, each book leaving by its own
      // side of the reader. The side is measured along the shelf, not by counting
      // books, so the far side of the ring is never carried across the page.
      const along = around(item.centre - focus, length)
      const side = Math.sign(along) || Math.sign(around(i - this.hero, count)) || 1
      const x = along + ease(item.away) * side * AWAY
      const z = lerp(-item.dims.w / 2, OPEN_PULL, e) + item.hover * HOVER_PULL
      item.group.position.set(x + entering, 0, lerp(z, 0, heroK))
      item.group.rotation.y = item.turn * angle + (isHero ? spin : 0)
      item.group.visible = Math.abs(x) < 190
    }

    // The camera frames the row, or pushes in on the one book.
    const hero = items[this.hero]
    const aspect = this.width / this.height
    const span = this.shelfSpan()
    const heroHeight = hero.dims.h
    const detailSpan = this.compact ? heroHeight / 0.36 : (heroHeight * 0.55 + 24 * 0.45) / 0.6
    const visible = lerp(span, detailSpan, k)
    const targetY = lerp(12, heroHeight / 2, k)
    const cx = lerp(0.5, this.compact ? 0.5 : 0.265, k)
    const cy = lerp(this.floorLine() - 12 / span, this.compact ? 0.255 : 0.5, k)

    // The book being read comes off the shelf, leans back and falls open, while the
    // camera closes in on its pages.
    let kR = 0
    let frame = null
    let readWork = false
    if (reader) {
      const item = reader.item
      const r = this.reading
      kR = ease(clamp(r / 0.9, 0, 1))
      frame = this.readingFrame(reader, view)
      this.single = frame.single
      if (!item.spine) this.paintSpineFor(item)
      if (!item.front) this.paintFrontFor(item)
      if (!item.back) this.paintBackFor(item)
      reader.setArt(item.front, item.back, item.spine)
      reader.setSharpness((this.pixelRatio * this.height * 1.12) / frame.span)

      // Shut, the open copy stands exactly where the book itself stands.
      const { from, to, turnFrom, turnTo, euler } = this.scratch
      const dir = item.turn
      const facing = item.group.rotation.y
      const sideways = (dir * item.dims.t) / 2
      const forward = item.dims.w / 2 - reader.parts.round + item.dims.t / 2
      from.set(
        item.group.position.x + sideways * Math.cos(facing) + forward * Math.sin(facing),
        0,
        item.group.position.z - sideways * Math.sin(facing) + forward * Math.cos(facing),
      )
      turnFrom.setFromEuler(euler.set(0, facing - (dir * Math.PI) / 2, 0))
      to.set(
        READ_AT[0],
        READ_AT[1] - (item.dims.h / 2) * Math.cos(frame.tilt),
        READ_AT[2] + (item.dims.h / 2) * Math.sin(frame.tilt),
      )
      turnTo.setFromEuler(euler.set(-frame.tilt, 0, 0))
      const lifted = ease(clamp(r / 0.72, 0, 1))
      reader.group.position.lerpVectors(from, to, lifted)
      reader.group.quaternion.slerpQuaternions(turnFrom, turnTo, lifted)
      const beta = Math.PI * (1 - ease(clamp((r - 0.16) / 0.66, 0, 1)))
      const alpha = (Math.PI / 2) * (1 - ease(clamp((r - 0.34) / 0.62, 0, 1)))

      // Leaves turn only once the book lies open; shutting it, a leaf in the air lands.
      if (r === 1) motion += reader.advance(dt, wantSpread, view.still)
      else if (!wantRead)
        motion += reader.advance(dt * 2.6, reader.turn ? wantSpread : reader.spread, view.still)
      readWork = reader.pose(alpha, beta)
      if (r === 1 && !reader.turn && !readWork) readWork = reader.prepare()
      reader.setGround(ease(clamp((r - 0.3) / 0.6, 0, 1)))
      this.heroBlob.opacity = this.blobMaterial.opacity * (1 - lifted)

      // One page at a time: the camera moves across to the page being read.
      const side = (view.page || 0) % 2 ? 1 : -1
      const across = frame.single ? reader.gutter + dir * side * reader.parts.leaf.w * 0.5 : 0
      this.pan = view.still || r < 1 ? across : settle(this.pan, across, 7.5)
    }
    this.floor.material.opacity = 0.3 * (1 - kR)

    const spanNow = frame ? lerp(visible, frame.span, kR) : visible
    const distance = spanNow / (2 * Math.tan((FOV * DEG) / 2))
    const pitch = lerp(lerp(5.2, 3.4, k) * DEG + this.tilt.y, READ_PITCH, kR)
    const yaw = this.tilt.x * (1 - kR)
    const aimX = kR * (READ_AT[0] + this.pan)
    const aimY = lerp(targetY, READ_AT[1], kR)
    const aimZ = kR * READ_AT[2]
    const camera = this.camera
    camera.position.set(
      aimX + distance * Math.sin(yaw) * Math.cos(pitch),
      aimY + distance * Math.sin(pitch),
      aimZ + distance * Math.cos(yaw) * Math.cos(pitch),
    )
    camera.lookAt(aimX, aimY, aimZ)
    camera.aspect = aspect
    const offsetX = lerp(cx, 0.5, kR)
    const offsetY = frame ? lerp(cy, frame.centre, kR) : cy
    camera.setViewOffset(
      this.width,
      this.height,
      -(offsetX - 0.5) * this.width,
      -(offsetY - 0.5) * this.height,
      this.width,
      this.height,
    )
    this.cmPerPx = spanNow / this.height

    // The key light follows, and its shadow map closes in to stay sharp on the page.
    if (kR !== this.shadowReach) {
      this.shadowReach = kR
      const key = this.key
      key.target.position.set(kR * READ_AT[0], lerp(10, READ_AT[1], kR), kR * READ_AT[2])
      key.position.set(
        key.target.position.x + KEY_FROM[0],
        key.target.position.y + KEY_FROM[1],
        key.target.position.z + KEY_FROM[2],
      )
      const wide = reader ? reader.halfWidth() + 13 : 82
      const tall = reader ? reader.parts.h / 2 + 14 : 60
      const shadow = key.shadow.camera
      shadow.left = -lerp(82, wide, kR)
      shadow.right = lerp(82, wide, kR)
      shadow.top = lerp(60, tall, kR)
      shadow.bottom = -lerp(50, tall, kR)
      shadow.updateProjectionMatrix()
    }

    const centre = view.active >= 0 ? view.active : mod(Math.round(position), count)
    // Boards are only painted for a book that has been chosen, never mid-drag.
    const worked =
      this.pump(centre, view.active >= 0, view.detail, this.painted ? 7 : 240) || readWork
    this.painted = true

    const signature = [
      position.toFixed(4),
      view.active,
      view.hover,
      detailOn,
      (view.spin || 0).toFixed(4),
      this.width,
      this.height,
      view.reading ? view.page || 0 : -1,
      view.readTop ?? 0,
      view.readBottom ?? 0,
    ].join("|")
    const changed = signature !== this.lastSignature
    this.lastSignature = signature
    if (changed || worked || motion > 0.00001) {
      this.renderer.render(this.scene, camera)
      return true
    }
    return false
  }

  /** Which book is under a point of the canvas (CSS pixels from its top left). */
  pick(x, y) {
    this.pointer.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const visible = this.meshes.filter((mesh) => mesh.parent.visible)
    const hit = this.raycaster.intersectObjects(visible, false)[0]
    return hit ? hit.object.userData.index : -1
  }

  dispose() {
    this.closeReader()
    this.heroBlob.dispose()
    for (const item of this.items) {
      this.discard(item.spine)
      this.discard(item.front)
      this.discard(item.back)
      item.cloth.dispose()
      item.mesh.geometry.dispose()
    }
    this.casterMaterial.dispose()
    this.renderer.dispose()
  }
}
