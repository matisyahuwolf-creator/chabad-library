// The book in the visitor's hands: drawn out of its row, turned to be looked at, opened and
// read, and put back.
//
// It has a scene of its own, drawn over the hall. There lengths are centimetres and light
// falls as in a reading room, so that a page is always good to read; the hall behind goes
// soft and dark. A book's own frame: thickness along X, height along Y (0 at the foot),
// cover width along Z with the spine facing +Z. A Hebrew binding has its front board on the
// -X side, so it turns +90 degrees to show its cover; an English one is the mirror image.

import * as THREE from "./three.js"
import { pageEdgeCanvas, paintBack, paintFront, paintSpine } from "./bookart.js"
import { OpenBook, bookParts } from "./openbook.js"
import { clamp, damp, lerp, smoothstep } from "./util.js"

const DEG = Math.PI / 180
const FOV = 22 // a long lens, so that a page lies square to the eye
const SHOWN = 62 * DEG // how far a book in the hand is turned to show its cover
const PITCH = 3.4 * DEG

// Taking a book is one movement: it is drawn out of the row, and once it stands clear of
// its neighbours it is lifted over to the visitor. Putting it back is the same, backward.
const DRAW = 0.74 // seconds to draw it out
const DRAWN = 1.36 // how far that carries it, when 1 just clears its neighbours
const LIFT_AT = 0.45 // when the hand takes over
const LIFT = 0.98 // seconds from the shelf to the hand

const READ_OPEN = 1.2 // seconds to lie down and fall open
const READ_CLOSE = 0.95
const READ_TILT = 25 * DEG // how far the open book leans back from upright
const READ_TILT_COMPACT = 17 * DEG
const READ_PITCH = 5 * DEG
const READ_AT = [0, 16, 2] // where the middle of the open spread is held
const READ_SINGLE = 380 // a page narrower than this many pixels is shown one at a time

const KEY_FROM = [-62, 140, 128] // the main light, measured from what it is aimed at
const LIGHTS = {
  key: { colour: 0xffecd6, strength: 3.5 },
  fill: { colour: 0xe9e6f2, strength: 0.7 },
  side: { colour: 0xffe2c8, strength: 1.2 },
}
const FACING = 1.05 // how much of that falls on a spine that faces the visitor
const EXPOSURE = 1.12

const FACE_NEG = 0 // the material slots of a shut book
const FACE_POS = 1
const SPINE = 2
const CLOTH = 3
const PAPER = 4

const ease = (t) => t * t * (3 - 2 * t)
/** Slower to start and to stop than `ease`: for a thing with some weight. */
const glide = (t) => t * t * t * (t * (t * 6 - 15) + 10)

/* ----------------------------------------------------------------- the shut book */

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
    for (const [y, up] of [
      [h, 1],
      [0, -1],
    ]) {
      b.quad(
        CLOTH,
        [
          [outer, y, -hw],
          [inner, y, -hw],
          [inner, y, back],
          [outer, y, back],
        ],
        [0, up, 0],
      )
    }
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
  const lines = [-px * k, 0, px * k, 0, px * k, 1, -px * k, 1]
  b.quad(
    PAPER,
    [
      [-px, top, back],
      [px, top, back],
      [px, top, fore],
      [-px, top, fore],
    ],
    [0, 1, 0],
    lines,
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
    lines,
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

/* ---------------------------------------------------------------- light and shade */

// Cloth and leather hardly shine. Drawn with the gloss the card gives everything that is not
// metal, a dark red cover would go grey in the light.
const MATT = THREE.ShaderChunk.lights_physical_fragment.replace("vec3( 0.04 )", "vec3( 0.012 )")

function matt(material) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_physical_fragment>",
      MATT,
    )
  }
  material.customProgramCacheKey = () => "matt"
  return material
}

// A plain room with a few soft lights. It is seen in the foil stamping, which is why a book
// glints as it turns, and it lends a little light to what the lamps do not reach.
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
      color: new THREE.Color(0.42 * ROOM, 0.41 * ROOM, 0.4 * ROOM),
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
  light(150, 200, [1, 0.97, 0.92], 3.6, [-230, 70, 150]) // front left
  light(110, 180, [0.9, 0.92, 1], 1.5, [236, 50, 80]) // right
  light(360, 26, [1, 1, 1], 7, [0, 96, 246]) // a strip behind the reader
  light(360, 60, [1, 0.97, 0.92], 1.4, [0, 10, 248])
  const pmrem = new THREE.PMREMGenerator(renderer)
  // The room is far larger than the generator's default reach of 100.
  const target = pmrem.fromScene(scene, 0.035, 1, 1200)
  pmrem.dispose()
  for (const item of made) item.dispose()
  return target.texture
}

/** The soft dark patch round a book lying open. */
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

/** The hall behind the book, out of focus: taken once, and then it stands still. */
class Backdrop {
  constructor(renderer) {
    this.renderer = renderer
    this.targets = null
    this.camera = new THREE.Camera()
    this.scene = new THREE.Scene()
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
    this.quad.frustumCulled = false
    this.scene.add(this.quad)
    const vertexShader = /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`
    this.blur = new THREE.ShaderMaterial({
      name: "backdrop blur",
      uniforms: { picture: { value: null }, step_: { value: new THREE.Vector2() } },
      vertexShader,
      fragmentShader: /* glsl */ `
        uniform sampler2D picture;
        uniform vec2 step_;
        varying vec2 vAt;
        void main() {
          vec3 sum = vec3(0.0);
          float whole = 0.0;
          for (int k = -6; k <= 6; k++) {
            float share = exp(-0.5 * float(k * k) / 9.0);
            // A lamp is far brighter than what it lights: held back, or it would flood the picture.
            sum += min(texture2D(picture, vAt + step_ * float(k)).rgb, vec3(6.0)) * share;
            whole += share;
          }
          gl_FragColor = vec4(sum / whole, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    })
    this.show = new THREE.ShaderMaterial({
      name: "backdrop",
      uniforms: {
        picture: { value: null },
        amount: { value: 0 },
        level: { value: 1 },
        shape: { value: 1 },
      },
      vertexShader,
      fragmentShader: /* glsl */ `
        uniform sampler2D picture;
        uniform float amount;
        uniform float level;
        uniform float shape;
        varying vec2 vAt;
        void main() {
          vec2 q = (vAt - 0.5) * vec2(min(shape, 1.6), 1.0);
          float edge = 1.0 - 0.4 * smoothstep(0.3, 1.0, length(q));
          gl_FragColor = vec4(texture2D(picture, vAt).rgb * level * edge, amount);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    })
  }

  /** Take the picture anew. */
  take(scene, camera, width, height) {
    const w = Math.max(64, Math.round(width / 5))
    const h = Math.max(64, Math.round(height / 5))
    if (!this.targets || this.targets[0].width !== w || this.targets[0].height !== h) {
      this.targets?.forEach((target) => target.dispose())
      this.targets = [true, false].map(
        (deep) =>
          new THREE.WebGLRenderTarget(w, h, {
            type: THREE.HalfFloatType,
            depthBuffer: deep,
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
          }),
      )
    }
    const { renderer, targets, blur } = this
    const before = renderer.getRenderTarget()
    const clears = renderer.autoClear
    renderer.autoClear = true
    renderer.setRenderTarget(targets[0])
    renderer.render(scene, camera)
    this.quad.material = blur
    for (const reach of [0.6, 1.3]) {
      for (const [from, to, x, y] of [
        [0, 1, 1, 0],
        [1, 0, 0, 1],
      ]) {
        blur.uniforms.picture.value = targets[from].texture
        blur.uniforms.step_.value.set((x * reach) / w, (y * reach) / h)
        renderer.setRenderTarget(targets[to])
        renderer.render(this.scene, this.camera)
      }
    }
    renderer.setRenderTarget(before)
    renderer.autoClear = clears
  }

  /** Lay it over the hall, from not at all (0) to altogether (1). */
  draw(amount, level) {
    if (!this.targets) return
    const { uniforms } = this.show
    uniforms.picture.value = this.targets[0].texture
    uniforms.amount.value = amount
    uniforms.level.value = level
    uniforms.shape.value = this.targets[0].width / this.targets[0].height
    this.quad.material = this.show
    this.renderer.render(this.scene, this.camera)
  }
}

/* ----------------------------------------------------------------------- the hand */

export class Hand {
  /**
   * @param renderer  the one that draws the hall
   * @param hall      the hall, whose picture stands behind the book
   * @param volumes   the books in their cases
   * @param camera    the visitor's eye in the hall
   */
  constructor(renderer, { hall, volumes, camera }) {
    this.renderer = renderer
    this.hall = hall
    this.volumes = volumes
    this.eye = camera
    this.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 8, 1600)
    this.backdrop = new Backdrop(renderer)

    const lamp = (name) => new THREE.DirectionalLight(LIGHTS[name].colour, LIGHTS[name].strength)
    const key = lamp("key")
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    key.shadow.radius = 3.2
    key.shadow.bias = -0.0006
    key.shadow.normalBias = 0.16
    key.shadow.camera.near = 60
    key.shadow.camera.far = 380
    this.scene.add(key, key.target)
    this.key = key
    const fill = lamp("fill")
    fill.position.set(120, 60, 140)
    // From the right, low: lifts the board that faces away from the main light.
    const side = lamp("side")
    side.position.set(170, 46, 24)
    this.scene.add(fill, side)
    this.lamps = { key, fill, side }

    this.papers = new Map()
    this.blob = blobTexture()
    // Drawn into the shadow map only: in the picture itself it writes nothing.
    this.casterMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })

    this.item = null // the book in hand
    this.wanted = false // whether it is to be in the hand, or back in its row
    this.time = 0 // how far along its way it is, in seconds
    this.hurry = 1
    this.reader = null // the same book, open
    this.wantRead = false
    this.composition = null // what is on its pages; null for the work's own overview
    this.reading = 0 // 0 shut … 1 lying open
    this.want = 0 // the spread to turn to
    this.side = 1 // of the two pages, the one shown when one is shown at a time
    this.single = false
    this.pan = 0
    this.shadowReach = -1
    this.covering = 0 // how far the hall is out of sight behind its own blurred picture
    this.taken = null // the state of the hall in which its picture was taken
    this.tilt = { x: 0, y: 0 }
    this.width = 1
    this.height = 1
    this.pixelRatio = 1
    this.compact = false
    this.low = false
    this.coverPpcm = 40
    this.scratch = {
      matrix: new THREE.Matrix4(),
      point: new THREE.Vector3(),
      scale: new THREE.Vector3(),
      euler: new THREE.Euler(),
      from: { at: new THREE.Vector3(), turn: new THREE.Quaternion() },
      to: { at: new THREE.Vector3(), turn: new THREE.Quaternion() },
      pose: { at: new THREE.Vector3(), turn: new THREE.Quaternion() },
      open: { at: new THREE.Vector3(), turn: new THREE.Quaternion() },
      quarter: new THREE.Quaternion(),
    }
  }

  /** The room the book is lit by. Made when it is first wanted, or after a lost context. */
  light() {
    this.scene.environment = buildEnvironment(this.renderer)
    this.shadowReach = -1
  }

  resize(width, height, pixelRatio) {
    this.width = Math.max(1, width)
    this.height = Math.max(1, height)
    this.pixelRatio = pixelRatio
    this.compact = width / height < 0.82 || (width < 760 && width <= height)
    this.low = height <= 480 && width >= height
    this.coverPpcm = Math.round(clamp((this.height * pixelRatio * 0.68) / 24, 24, 48))
    this.taken = null
  }

  /* ------------------------------------------------------------------- the book */

  paper(binding) {
    const tone = Math.round(binding.paperTone * 2) / 2
    const key = binding.gilt ? "gilt" : `tone${tone}`
    if (!this.papers.has(key)) {
      const texture = new THREE.CanvasTexture(pageEdgeCanvas(tone, binding.gilt))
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

  makeItem(copy) {
    const { record, dims, binding } = copy
    const cloth = matt(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color().setRGB(
          binding.cloth[0] / 255,
          binding.cloth[1] / 255,
          binding.cloth[2] / 255,
          THREE.SRGBColorSpace,
        ),
        roughness: binding.material === "paper" ? 0.92 : 0.84,
        metalness: 0,
        envMapIntensity: 0.8,
      }),
    )
    const mesh = new THREE.Mesh(buildBook(dims, record.format), [
      cloth,
      cloth,
      cloth,
      cloth,
      this.paper(binding),
    ])
    mesh.receiveShadow = true
    // A plain, unseen copy of the book throws its shadow. Left to the book itself, the
    // shadow pass would bind every painted cover as well, and can go on holding one after
    // it has been thrown away.
    const caster = new THREE.Mesh(mesh.geometry, this.casterMaterial)
    caster.castShadow = true
    mesh.add(caster)
    mesh.visible = false
    this.scene.add(mesh)
    return { copy, dims, binding, cloth, mesh, spine: null, front: null, back: null }
  }

  surfaceMaterial(art, binding) {
    const color = new THREE.CanvasTexture(art.color)
    color.colorSpace = THREE.SRGBColorSpace
    color.anisotropy = this.anisotropy
    const data = new THREE.CanvasTexture(art.data)
    data.colorSpace = THREE.NoColorSpace
    data.anisotropy = this.anisotropy
    return matt(
      new THREE.MeshStandardMaterial({
        map: color,
        bumpMap: data,
        bumpScale: binding.material === "paper" ? 0.03 : 0.085,
        roughnessMap: data,
        metalnessMap: data,
        roughness: 1,
        metalness: 0.86,
        envMapIntensity: 1,
      }),
    )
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

  /** Paint one face of the book in hand, the most wanted first. True if there was one. */
  paint() {
    const { item } = this
    if (!item) return false
    const { copy, dims, binding, mesh } = item
    const { record, rebbe, turn } = copy
    const ppcm = this.coverPpcm
    const front = copy.face ? !item.front : item.spine && !item.front
    if (front) {
      item.front = this.surfaceMaterial(paintFront(record, rebbe, dims, binding, ppcm), binding)
      mesh.material[turn > 0 ? FACE_NEG : FACE_POS] = item.front
    } else if (!item.spine) {
      const art = paintSpine(record, rebbe, dims, binding, Math.min(34, ppcm))
      item.spine = this.surfaceMaterial(art, binding)
      mesh.material[SPINE] = item.spine
    } else if (!item.back) {
      const art = paintBack(record, dims, binding, Math.round(ppcm * 0.7))
      item.back = this.surfaceMaterial(art, binding)
      mesh.material[turn > 0 ? FACE_POS : FACE_NEG] = item.back
    } else return false
    return true
  }

  /** A lettering face came late: stamp the book in hand again. */
  repaint() {
    const { item } = this
    if (!item) return
    const materials = item.mesh.material
    materials[FACE_NEG] = materials[FACE_POS] = materials[SPINE] = item.cloth
    for (const face of ["spine", "front", "back"]) {
      this.discard(item[face])
      item[face] = null
    }
    this.reader?.recompose()
  }

  /* ------------------------------------------------------------------ what it does */

  get copy() {
    return this.item?.copy ?? null
  }

  /** Whether a book is in the hand, or on its way there. */
  get holding() {
    return Boolean(this.item) && this.wanted
  }

  /** How far a book is on its way to the hand: 0 on the shelf … 1 held. */
  get lifted() {
    return clamp((this.time - LIFT_AT) / LIFT, 0, 1)
  }

  /**
   * Take a book from its case, or `from` somewhere else: { matrix, light }. Whatever is in the
   * hand must be back first.
   */
  take(copy, from = null) {
    if (this.item && this.item.copy !== copy) return false
    if (!this.item) {
      this.item = this.makeItem(copy)
      this.item.from = from
      this.item.light = from?.light ?? null
    }
    this.wanted = true
    this.hurry = 1
    return true
  }

  /** Put it back, a little faster if another is waiting. */
  putBack(hurry = 1) {
    this.wanted = false
    this.wantRead = false
    this.hurry = hurry
  }

  /** Open the book at a page. `composition` is what its pages hold. */
  open(composition, page = 0) {
    this.composition = composition
    this.wantRead = true
    this.turnTo(page)
  }

  /** The page to turn to. Of the two pages of a spread, the one read first has an odd number. */
  turnTo(page) {
    this.want = Math.floor((page + 1) / 2)
    this.side = page % 2 ? 1 : -1
  }

  /** The pages have changed under the reader, who is now at `page`. No leaf may be turning. */
  adopt(page) {
    this.turnTo(page)
    this.reader?.adopt(this.want)
  }

  shut() {
    this.wantRead = false
  }

  openReader() {
    const { item } = this
    const { copy, binding } = item
    const paper = this.paper(binding)
    const reader = new OpenBook({
      book: copy.record,
      rebbe: copy.rebbe,
      dims: item.dims,
      binding,
      dir: copy.turn,
      cloth: item.cloth,
      edge: { map: paper.map, gilt: binding.gilt },
      caster: this.casterMaterial,
      blob: this.blob,
      anisotropy: this.anisotropy,
      composition: this.composition,
    })
    reader.spread = clamp(this.want, 0, reader.leaves)
    this.scene.add(reader.group)
    this.reader = reader
    this.reading = 0
    this.pan = 0
  }

  closeReader() {
    if (!this.reader) return
    this.reader.dispose()
    this.reader = null
    this.reading = 0
  }

  /** The book is home: put away everything that was made for it. */
  release() {
    const { item } = this
    this.closeReader()
    if (!item.from) {
      this.volumes.setAway(item.copy.index, false)
      this.volumes.draw(item.copy.index, null)
    }
    this.scene.remove(item.mesh)
    item.mesh.geometry.dispose()
    this.discard(item.spine)
    this.discard(item.front)
    this.discard(item.back)
    item.cloth.dispose()
    this.item = null
    this.time = 0
    this.composition = null
    this.covering = 0
    this.taken = null
  }

  /* ------------------------------------------------------------------------ frames */

  /** The room an open book of this size needs, top to bottom, for the page to be read. */
  readingFrame(reader, view) {
    const top = view.readTop ?? 64
    const bottom = view.readBottom ?? 78
    const roomHigh = Math.max(160, this.height - top - bottom)
    const roomWide = Math.max(160, this.width - (this.compact ? 12 : 56))
    // In a low window the book has all of the height, and lies flat to the eye.
    const tilt = this.compact || this.low ? READ_TILT_COMPACT : READ_TILT
    const spare = this.low ? 0.7 : 2.2
    const parts = reader.parts
    const high = ((parts.h * Math.cos(tilt - READ_PITCH) + spare) * this.height) / roomHigh
    const both = ((reader.halfWidth() * 2 + 2.4) * this.height) / roomWide
    // On a phone the page is as wide as the window: what lies beside it is given up to the text.
    const beside = lerp(-parts.leaf.w * 0.035, parts.square + 1.3, smoothstep(480, 720, this.width))
    const one = ((parts.leaf.w + beside) * this.height) / Math.min(roomWide + 12, this.width)
    // One page at a time where two would be too small to read, and only where that makes the
    // page larger: in a low, wide window it is the height that holds the book small, and
    // both pages may as well be shown.
    const two = Math.max(high, both)
    const alone = Math.max(high, one)
    const single = (parts.leaf.w / two) * this.height < READ_SINGLE && alone < two * 0.92
    return {
      span: single ? alone : two,
      single,
      tilt,
      x: 0.5,
      y: (top + roomHigh / 2) / this.height,
    }
  }

  /** The room a shut book needs, held in the part of the window that is free for it. */
  heldFrame(view) {
    const { dims } = this.item
    const room = view.room ?? { left: 0, top: 0, right: this.width, bottom: this.height }
    const wide = Math.max(80, room.right - room.left)
    const high = Math.max(80, room.bottom - room.top)
    // A small book is held a little closer than a large one, but still looks small.
    const h = dims.h * 0.6 + 24 * 0.4
    const across = dims.t * Math.cos(SHOWN) + dims.w * Math.sin(SHOWN) * 0.6 + 16.4 * 0.36
    return {
      span: Math.max((h * 1.2 * this.height) / high, (across * 1.22 * this.height) / wide, 27),
      x: (room.left + room.right) / 2 / this.width,
      y: (room.top + room.bottom) / 2 / this.height,
    }
  }

  /** The pages of a book that holds only its overview, as pages.js made them. */
  get pages() {
    return this.reader?.composition.pages ?? null
  }

  /**
   * What the page needs to know about the book lying open; null when none is.
   * `open` runs 0 shut … 1 lying open.
   */
  readerState() {
    const { reader } = this
    if (!reader) return null
    return {
      count: reader.count,
      spread: reader.turn
        ? reader.turn.ahead
          ? reader.turn.far
          : reader.turn.base
        : reader.spread,
      single: this.single,
      open: this.reading,
      turning: Boolean(reader.turn),
      dir: reader.dir,
    }
  }

  /**
   * Which page of the open book lies under a point of the window: 1 the side still to be
   * read, -1 the side already read, 0 neither.
   */
  readerSide(x, y) {
    const { reader } = this
    if (!reader || this.reading < 1) return 0
    const { point } = this.scratch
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
   * Move on by `dt` seconds.
   * view: { room, readTop, readBottom, spin, pointerX, pointerY, still, budget }
   * Returns true while anything is still moving or waiting to be painted.
   */
  update(dt, view) {
    const { item } = this
    if (!item) return false
    let motion = 0
    const settle = (current, target, rate) => {
      let next = damp(current, target, rate, dt)
      if (Math.abs(next - target) < 0.0004) next = target
      motion += Math.abs(next - current)
      return next
    }

    // The way between the shelf and the hand. A book that lies open is shut first.
    const end = Math.max(DRAW, LIFT_AT + LIFT)
    const before = this.time
    if (view.still) this.time = this.wanted ? end : 0
    else if (this.wanted) this.time = Math.min(end, before + dt * this.hurry)
    else if (this.reading < 0.42) this.time = Math.max(0, before - dt * 1.12 * this.hurry)
    if (view.still && !this.wanted) this.reading = 0
    motion += Math.abs(this.time - before)
    if (!this.wanted && this.time === 0) {
      this.release()
      return true
    }
    const { volumes } = this
    const index = item.copy.index
    if (!item.from) volumes.draw(index, DRAWN * ease(clamp(this.time / DRAW, 0, 1)))
    const inHand = this.time > LIFT_AT
    if (inHand !== item.mesh.visible && !this.reader) item.mesh.visible = inHand
    if (!item.from) volumes.setAway(index, inHand)
    const e = glide(this.lifted)

    // Painting: what is about to be seen before it is seen, and the rest when it is quiet.
    let painted = false
    if (!item.spine || !item.front || (!item.back && (this.lifted === 1 || this.wantRead))) {
      painted = this.paint()
    }

    // Reading: the open copy is made when it is asked for and put away once it is shut.
    const mayRead = this.wantRead && this.wanted && this.lifted > 0.86
    if (this.reader && !mayRead && this.reading === 0) this.closeReader()
    if (mayRead && !this.reader) this.openReader()
    const { reader } = this
    if (reader) {
      const was = this.reading
      if (view.still) this.reading = mayRead ? 1 : 0
      else {
        const step = mayRead ? dt / READ_OPEN : (-dt * Math.max(1, this.hurry)) / READ_CLOSE
        this.reading = clamp(was + step, 0, 1)
      }
      motion += Math.abs(this.reading - was)
    }
    item.mesh.visible = inHand && !reader

    this.tilt.x = settle(this.tilt.x, view.still ? 0 : -(view.pointerX || 0) * 2.2 * DEG, 3.2)
    this.tilt.y = settle(this.tilt.y, view.still ? 0 : (view.pointerY || 0) * 1.2 * DEG, 3.2)

    // Where the camera stands: before the shut book, or over the pages of the open one.
    const r = this.reading
    const kR = reader ? ease(clamp(r / 0.9, 0, 1)) : 0
    const held = this.heldFrame(view)
    const frame = reader ? this.readingFrame(reader, view) : null
    this.single = Boolean(frame?.single)
    const span = frame ? lerp(held.span, frame.span, kR) : held.span
    const cx = frame ? lerp(held.x, frame.x, kR) : held.x
    const cy = frame ? lerp(held.y, frame.y, kR) : held.y
    if (reader) {
      const across = frame.single
        ? reader.gutter + reader.dir * this.side * reader.parts.leaf.w * 0.5
        : 0
      this.pan = view.still || r < 1 ? across : settle(this.pan, across, 7.5)
    }
    const pitch = lerp(PITCH + this.tilt.y, READ_PITCH, kR)
    const yaw = this.tilt.x * (1 - kR)
    const aim = [
      kR * (READ_AT[0] + this.pan),
      lerp(item.dims.h / 2, READ_AT[1], kR),
      kR * READ_AT[2],
    ]
    const lens = Math.tan((FOV * DEG) / 2)
    const distance = span / (2 * lens)
    const { camera } = this
    camera.position.set(
      aim[0] + distance * Math.sin(yaw) * Math.cos(pitch),
      aim[1] + distance * Math.sin(pitch),
      aim[2] + distance * Math.cos(yaw) * Math.cos(pitch),
    )
    camera.lookAt(...aim)
    camera.updateMatrixWorld()

    // Where the shut book is, between its place in the row and the hand.
    const pose = this.poseShut({ e, lens, cx, cy, spin: (view.spin || 0) * (1 - kR) })
    item.mesh.position.copy(pose.at)
    item.mesh.quaternion.copy(pose.turn)

    let readWork = false
    if (reader) {
      while (!item.spine || !item.front || !item.back) this.paint()
      reader.setArt(item.front, item.back, item.spine)
      reader.setSharpness((this.pixelRatio * this.height * 1.12) / frame.span)
      // Shut, the open copy stands exactly where the book itself stands.
      const { open, euler, quarter, point } = this.scratch
      const { dir } = reader
      point.set((dir * item.dims.t) / 2, 0, item.dims.w / 2 - reader.parts.round + item.dims.t / 2)
      point.applyQuaternion(pose.turn).add(pose.at)
      quarter.setFromEuler(euler.set(0, (-dir * Math.PI) / 2, 0)).premultiply(pose.turn)
      open.at.set(
        READ_AT[0],
        READ_AT[1] - (item.dims.h / 2) * Math.cos(frame.tilt),
        READ_AT[2] + (item.dims.h / 2) * Math.sin(frame.tilt),
      )
      open.turn.setFromEuler(euler.set(-frame.tilt, 0, 0))
      const lifted = ease(clamp(r / 0.72, 0, 1))
      reader.group.position.lerpVectors(point, open.at, lifted)
      reader.group.quaternion.slerpQuaternions(quarter, open.turn, lifted)
      const beta = Math.PI * (1 - ease(clamp((r - 0.16) / 0.66, 0, 1)))
      const alpha = (Math.PI / 2) * (1 - ease(clamp((r - 0.34) / 0.62, 0, 1)))
      // Leaves turn only once the book lies open; shutting it, one in the air lands.
      if (r === 1) motion += reader.advance(dt, this.want, view.still)
      else if (!mayRead) reader.land(this.want)
      readWork = reader.pose(alpha, beta)
      if (r === 1 && !reader.turn && !readWork) readWork = reader.prepare()
      reader.setGround(ease(clamp((r - 0.3) / 0.6, 0, 1)))
    }

    this.aimLight(kR, reader)
    this.covering = e
    this.shine(ease(clamp(this.lifted / 0.85, 0, 1)))
    this.moving = motion > 0.00001 || painted || readWork
    return this.moving
  }

  /** The place of the shut book: `e` is 0 in its row and 1 in the hand. */
  poseShut({ e, lens, cx, cy, spin }) {
    const { item, camera, eye } = this
    const { matrix, scale, euler, quarter, from, to, pose, point } = this.scratch
    const { copy, dims } = item
    const aspect = this.width / this.height
    const middle = dims.h / 2

    // In the hand, as this camera sees it: its middle, and how it is turned.
    to.turn.setFromEuler(euler.set(0, copy.turn * SHOWN + spin, 0))
    to.at.set(0, middle, 0).applyMatrix4(camera.matrixWorldInverse)
    to.turn.premultiply(quarter.copy(camera.quaternion).conjugate())
    const shiftX = (cx - 0.5) * 2 * aspect
    const shiftY = (0.5 - cy) * 2

    let lensNow = lens
    let shift = 1
    if (e >= 1) {
      pose.at.copy(to.at)
      pose.turn.copy(to.turn)
    } else {
      // In its row, as the eye in the hall sees it, in centimetres.
      if (item.from) matrix.copy(item.from.matrix)
      else this.volumes.matrixOf(copy.index, matrix)
      matrix.premultiply(eye.matrixWorldInverse)
      matrix.decompose(from.at, from.turn, scale)
      from.at.multiplyScalar(100)
      from.at.add(point.set(0, middle, 0).applyQuaternion(from.turn))
      // From one to the other by what is seen: where on the screen, and how large.
      const wide = Math.tan((eye.fov * DEG) / 2)
      lensNow = Math.exp(lerp(Math.log(wide), Math.log(lens), e))
      shift = e
      const size = (at, f) => 1 / Math.max(1, -at.z * f)
      const near = size(from.at, wide)
      const far = size(to.at, lens)
      const s = Math.exp(lerp(Math.log(near), Math.log(far), e))
      const x = lerp(from.at.x * near, to.at.x * far + shiftX, e) - shiftX * shift
      const y = lerp(from.at.y * near, to.at.y * far + shiftY, e) - shiftY * shift
      pose.at.set(x / s, y / s, -1 / (s * lensNow))
      pose.turn.slerpQuaternions(from.turn, to.turn, e)
    }
    camera.fov = (Math.atan(lensNow) * 2) / DEG
    camera.aspect = aspect
    camera.setViewOffset(
      this.width,
      this.height,
      -(cx - 0.5) * shift * this.width,
      -(cy - 0.5) * shift * this.height,
      this.width,
      this.height,
    )
    // Back into the room of the hand, and from its middle down to its foot.
    pose.at.applyMatrix4(camera.matrixWorld)
    pose.turn.premultiply(camera.quaternion)
    pose.at.sub(point.set(0, middle, 0).applyQuaternion(pose.turn))
    return pose
  }

  /** The main light follows, and its shadow closes in to stay sharp on the page. */
  aimLight(kR, reader) {
    if (kR === this.shadowReach) return
    this.shadowReach = kR
    const { key } = this
    key.target.position.set(kR * READ_AT[0], lerp(12, READ_AT[1], kR), kR * READ_AT[2])
    key.position.set(
      key.target.position.x + KEY_FROM[0],
      key.target.position.y + KEY_FROM[1],
      key.target.position.z + KEY_FROM[2],
    )
    const wide = reader ? reader.halfWidth() + 13 : 40
    const tall = reader ? reader.parts.h / 2 + 14 : 36
    const shadow = key.shadow.camera
    shadow.left = -lerp(60, wide, kR)
    shadow.right = lerp(60, wide, kR)
    shadow.top = lerp(48, tall, kR)
    shadow.bottom = -lerp(48, tall, kR)
    shadow.updateProjectionMatrix()
  }

  /** From the light of the case it stood in (0) over into the light of the hand (1). */
  shine(share) {
    const { item, lamps } = this
    if (share < 1) item.light ??= this.volumes.lightOf(item.copy.index)
    const light = share < 1 ? item.light : [1, 1, 1]
    const most = Math.max(...light, 1e-3)
    for (const name of Object.keys(LIGHTS)) {
      const color = lamps[name].color.set(LIGHTS[name].colour)
      color.r *= lerp(light[0] / most, 1, share)
      color.g *= lerp(light[1] / most, 1, share)
      color.b *= lerp(light[2] / most, 1, share)
    }
    const shelf = (this.renderer.toneMappingExposure * most) / FACING
    this.exposure =
      share < 1 ? Math.exp(lerp(Math.log(shelf), Math.log(EXPOSURE), share)) : EXPOSURE
  }

  /** Draw the book over the hall, which has been drawn already unless it is covered. */
  draw() {
    if (!this.item || this.time <= LIFT_AT) return
    const { renderer, hall, eye } = this
    const state = [hall.day.toFixed(3), eye.position.toArray(), eye.quaternion.toArray()].join()
    if (state !== this.taken) {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2())
      this.backdrop.take(hall.scene, eye, size.x, size.y)
      this.taken = state
    }
    const clears = renderer.autoClear
    const exposure = renderer.toneMappingExposure
    renderer.autoClear = false
    this.backdrop.draw(this.covering, lerp(1, 0.62, this.covering))
    renderer.clearDepth()
    renderer.toneMappingExposure = this.exposure
    renderer.render(this.scene, this.camera)
    renderer.toneMappingExposure = exposure
    renderer.autoClear = clears
  }

  /**
   * Get everything ready that takes time the first time: the light, and the shaders of a
   * shut book and an open one. Draws into a corner that the hall is then drawn over.
   */
  warm(copy) {
    if (this.item) return
    if (!this.scene.environment) this.light()
    this.item = this.makeItem(copy)
    this.item.mesh.visible = true
    this.paint()
    this.paint()
    this.openReader()
    this.reader.setArt(this.item.front, this.item.back, this.item.spine)
    this.reader.setSharpness(16)
    this.reader.pose(0.4, 0.6)
    const { renderer } = this
    renderer.setViewport(0, 0, 2, 2)
    renderer.render(this.scene, this.camera)
    renderer.setViewport(0, 0, this.width, this.height)
    this.release()
  }
}
