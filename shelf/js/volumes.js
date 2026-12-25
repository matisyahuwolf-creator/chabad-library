// The real books: those in the lit case of each bay, which can be taken down and read.
//
// All of them are drawn at once, one shape many times over. What is stamped on a spine or a
// cover is painted by bookart.js and laid on two sheets: one that holds every book in the
// hall, for a look from afar, and a finer one for the bay the visitor is in.
//
// A book's own frame is that of the rest of the page: its thickness lies along x, its height
// along y from the foot, and its spine faces +z, toward the reader. Here lengths are metres.
import * as THREE from "./three.js"
import { paintFront, paintSpine } from "./bookart.js"
import { ROWS } from "./copies.js"
import { COMMON, DOORS, FINISH, HAZE, TURN } from "./hallmaterials.js"
import { bookParts } from "./openbook.js"
import { readRow, rowLight } from "./stacks.js"
import { clamp, damp } from "./util.js"

const CM = 0.01
const LEAN = 0.105 // how far a book that shows its cover leans back
const HOVER = 0.032 // how far a book comes forward when it is pointed at
const PULL = { out: 0.03, tip: 0.21, tries: 0.42 } // and tips toward one when it is pulled
const PAD = 4 // texels round each picture, so that none runs into the next
const FADE = 5.5 // how fast a picture comes in once it is painted

/* -------------------------------------------------------------------- shape */

/**
 * One bound book: two boards, a rounded spine, and the block of pages set back between them.
 * Corners are given as shares of the book's size, and `grow` as so many times the thickness
 * of a board, the overhang of the boards, and the rounding of the spine.
 */
function shape() {
  const position = []
  const normal = []
  const grow = []
  const face = []
  const index = []
  const add = (p, n, g, f) => {
    position.push(...p)
    normal.push(...n)
    grow.push(...g)
    face.push(...f)
  }
  // Each corner: [x, y, z, boards, squares up, rounds, squares out, u, v]
  const quad = (corners, n, kind) => {
    const base = position.length / 3
    for (const [x, y, z, gx, gy, gr, gs, u, v] of corners) {
      add([x, y, z], n, [gx, gy, gr, gs], [u, v, kind])
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  for (const side of [-1, 1]) {
    const kind = side < 0 ? 1 : 2
    const o = [side, side < 0 ? 0 : 0]
    const outer = [
      [o[0], 0, side < 0 ? -1 : 1, 0, 0, side < 0 ? 0 : -1, 0, 0, 0],
      [o[0], 0, side < 0 ? 1 : -1, 0, 0, side < 0 ? -1 : 0, 0, 1, 0],
      [o[0], 1, side < 0 ? 1 : -1, 0, 0, side < 0 ? -1 : 0, 0, 1, 1],
      [o[0], 1, side < 0 ? -1 : 1, 0, 0, side < 0 ? 0 : -1, 0, 0, 1],
    ]
    quad(outer, [side, 0, 0], kind)
    // The edges of the board: at the head, at the foot and at the fore-edge, and its inside.
    const ring = (y) => [
      [side, y, 1, 0, 0, -1, 0, 0, 0],
      [side, y, -1, 0, 0, 0, 0, 0, 1],
      [side, y, -1, -side, 0, 0, 0, 1, 1],
      [side, y, 1, -side, 0, -1, 0, 1, 0],
    ]
    quad(side < 0 ? ring(1).reverse() : ring(1), [0, 1, 0], 3)
    quad(side < 0 ? ring(0) : ring(0).reverse(), [0, -1, 0], 3)
    const fore = [
      [side, 0, -1, 0, 0, 0, 0, 0, 0],
      [side, 0, -1, -side, 0, 0, 0, 1, 0],
      [side, 1, -1, -side, 0, 0, 0, 1, 1],
      [side, 1, -1, 0, 0, 0, 0, 0, 1],
    ]
    quad(side < 0 ? fore.reverse() : fore, [0, 0, -1], 3)
    const inner = [
      [side, 0, -1, -side, 0, 0, 0, 0, 0],
      [side, 0, 1, -side, 0, -1, 0, 1, 0],
      [side, 1, 1, -side, 0, -1, 0, 1, 1],
      [side, 1, -1, -side, 0, 0, 0, 0, 1],
    ]
    quad(side < 0 ? inner : inner.reverse(), [-side, 0, 0], 3)
  }
  // The spine, and its head and tail.
  const cuts = 8
  const arc = (i) => {
    const x = -1 + (2 * i) / cuts
    return [x, 1 - x * x, (x + 1) / 2]
  }
  const slope = (x) => {
    const n = [x * 0.62, 0, 1]
    const l = Math.hypot(...n)
    return n.map((v) => v / l)
  }
  for (let i = 0; i < cuts; i++) {
    const [xa, ra, ua] = arc(i)
    const [xb, rb, ub] = arc(i + 1)
    const base = position.length / 3
    add([xa, 0, 1], slope(xa), [0, 0, ra - 1, 0], [ua, 0, 0])
    add([xb, 0, 1], slope(xb), [0, 0, rb - 1, 0], [ub, 0, 0])
    add([xb, 1, 1], slope(xb), [0, 0, rb - 1, 0], [ub, 1, 0])
    add([xa, 1, 1], slope(xa), [0, 0, ra - 1, 0], [ua, 1, 0])
    index.push(base, base + 1, base + 2, base, base + 2, base + 3)
    for (const y of [1, 0]) {
      const cap = position.length / 3
      const n = [0, y ? 1 : -1, 0]
      add([0, y, 1], n, [0, 0, -1, 0], [0.5, 0, 3])
      add([y ? xa : xb, y, 1], n, [0, 0, (y ? ra : rb) - 1, 0], [0, 0, 3])
      add([y ? xb : xa, y, 1], n, [0, 0, (y ? rb : ra) - 1, 0], [1, 0, 3])
      index.push(cap, cap + 1, cap + 2)
    }
  }
  // The pages: their head, their foot, and the fore-edge.
  const leaf = (y, up) => [
    [-1, y, 1, 1, up, -1, 0, 0, 0],
    [1, y, 1, -1, up, -1, 0, 1, 0],
    [1, y, -1, -1, up, 0, 1, 1, 1],
    [-1, y, -1, 1, up, 0, 1, 0, 1],
  ]
  quad(leaf(1, -1), [0, 1, 0], 4)
  quad(leaf(0, 1).reverse(), [0, -1, 0], 4)
  quad(
    [
      [1, 0, -1, -1, 1, 0, 1, 1, 0],
      [-1, 0, -1, 1, 1, 0, 1, 0, 0],
      [-1, 1, -1, 1, -1, 0, 1, 0, 1],
      [1, 1, -1, -1, -1, 0, 1, 1, 1],
    ],
    [0, 0, -1],
    4,
  )
  const geometry = new THREE.InstancedBufferGeometry()
  const put = (name, list, n) =>
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(list), n))
  put("position", position, 3)
  put("normal", normal, 3)
  put("grow", grow, 4)
  put("face", face, 3)
  geometry.setIndex(index)
  return geometry
}

const VERTEX = /* glsl */ `
attribute vec4 grow;
attribute vec3 face;
attribute vec3 iAt; // the middle of its foot, in the frame of its side
attribute vec3 iSize;
attribute vec4 iForm; // a board, its overhang, the rounding of the spine, the face with a picture
attribute vec4 iPose; // the side, how it is turned, how it leans, how far it is out
attribute vec4 iCloth;
attribute vec4 iLight;
attribute vec4 iFar;
attribute vec4 iNear;
attribute vec3 iShow; // how far each picture has come in, and whether the book is away
varying vec3 vWorld;
varying vec3 vNormal2;
varying vec3 vFace;
varying vec3 vPlace; // across it, up it, and how far it stands out of the row, in metres
varying vec4 vCloth;
varying vec3 vLit;
varying vec4 vAt;
varying vec4 vShow; // the two pictures, whether it shows its cover, how thick it is
void main() {
  vec3 p = vec3(
    position.x * iSize.x * 0.5 + grow.x * iForm.x,
    position.y * iSize.y + grow.y * iForm.y,
    position.z * iSize.z * 0.5 + grow.z * iForm.z + grow.w * iForm.y);
  vec3 n = normal;
  float c = cos(iPose.y);
  float s = sin(iPose.y);
  p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
  n = vec3(n.x * c + n.z * s, n.y, n.z * c - n.x * s);
  float deep = abs(s) * iSize.x + abs(c) * iSize.z;
  if (iPose.z != 0.0) {
    // It leans back on the lower edge farther from the reader, or tips over the nearer one.
    float cl = cos(iPose.z);
    float sl = sin(iPose.z);
    float edge = deep * (iPose.z > 0.0 ? -0.5 : 0.5);
    float z = p.z - edge;
    p = vec3(p.x, p.y * cl + z * sl, z * cl - p.y * sl + edge);
    n = vec3(n.x, n.y * cl + n.z * sl, n.z * cl - n.y * sl);
  }
  p.z += iPose.w;
  vPlace = vec3(p.x, p.y, p.z - deep * 0.5);
  p = withDoor(p + iAt, iPose.x);
  c = cos(iPose.x * TURN);
  s = sin(iPose.x * TURN);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vWorld = turn * p;
  vNormal2 = turn * n;
  vFace = face;
  vCloth = iCloth;
  float pictured = step(abs(face.z - iForm.w), 0.25);
  vShow = vec4(iShow.xy * pictured, step(0.5, iForm.w), iSize.x);
  vAt = vec4(iFar.xy + iFar.zw * face.xy, iNear.xy + iNear.zw * face.xy);
  vLit = lit(iLight.xy + iLight.zw * position.y) * sunk(iPose.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  if (iShow.z > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform sampler2D clothMap;
uniform sampler2D farSheet;
uniform sampler2D nearSheet;
uniform float gain;
varying vec3 vWorld;
varying vec3 vNormal2;
varying vec3 vFace;
varying vec3 vPlace;
varying vec4 vCloth;
varying vec3 vLit;
varying vec4 vAt;
varying vec4 vShow;
void main() {
  vec3 n = normalize(vNormal2);
  vec3 eye = normalize(cameraPosition - vWorld);
  vec3 light = vLit * gain;
  float reach = open(vLit);
  vec3 colour;
  // Between its neighbours a book is in the dark; what stands out of the row is not.
  float clear = smoothstep(-0.05, 0.006, vPlace.z);
  if (vFace.z < 3.5) {
    vec4 t = texture2D(clothMap, vPlace.xy * 3.0 + vCloth.rg * 7.0);
    vec3 own = vCloth.rgb * (0.90 + 0.2 * t.b);
    float gilt = 0.0;
    if (vShow.x > 0.0) {
      vec4 far = texture2D(farSheet, vAt.xy);
      own = mix(own, far.rgb, vShow.x);
      gilt = far.a * vShow.x;
    }
    if (vShow.y > 0.0) {
      vec4 near = texture2D(nearSheet, vAt.zw);
      own = mix(own, near.rgb, vShow.y);
      gilt = mix(gilt, near.a, vShow.y);
    }
    float shade = 1.0;
    if (vFace.z < 0.5 && vShow.z < 0.5) {
      // The spine turns from the light toward the joints, where it meets its neighbour.
      float turn = pow(abs(vFace.x - 0.5) * 2.0, 3.0);
      shade = 1.0 - turn * mix(0.62, 0.3, smoothstep(0.0, 0.03, vPlace.z));
    } else if (vShow.z > 0.5 && vShow.x + vShow.y > 0.0) {
      shade = 1.0;
    } else {
      shade = mix(0.1, 0.72, clear);
    }
    // And toward its foot, where it stands on the board.
    shade *= mix(0.5, 1.0, smoothstep(-0.002, 0.016, vPlace.y + max(vPlace.z, 0.0)));
    vec3 ray = reflect(-eye, n);
    vec3 seen = mirrored(ray, 3.2);
    colour = own * light * shade;
    colour += seen * fresnel(dot(n, eye), 0.02, 0.16) * reach * shade;
    if (gilt > 0.0) {
      vec3 leaf = own * 1.32;
      colour = mix(colour, leaf * (light * 0.62 + mirrored(ray, 2.4) * 0.62 * reach) * shade, clamp(gilt, 0.0, 1.0));
    }
  } else {
    float lines = fract(sin(floor(vFace.x * vShow.w * 1500.0) * 91.7) * 43758.5453);
    float fine = 1.0 - smoothstep(0.0003, 0.0012, fwidth(vFace.x) * vShow.w);
    vec3 leaves = mix(vec3(0.52, 0.42, 0.28), vec3(0.74, 0.66, 0.52), vCloth.a) * (0.9 + 0.2 * (lines - 0.5) * fine);
    float deep = smoothstep(-0.2, 0.0, vPlace.z);
    colour = leaves * light * mix(0.18, 0.7, deep) * mix(0.55, 1.0, smoothstep(0.0, 0.004, min(vFace.x, 1.0 - vFace.x) * vShow.w));
  }
  ${FINISH}
}
`

/* ------------------------------------------------------------------- sheets */

const LAY = {
  vertexShader: /* glsl */ `
    uniform vec4 place; // left, foot, width and height on the sheet, from -1 to 1
    uniform vec2 over; // how far the picture runs over its edges, as a share of its size
    varying vec2 vAt;
    void main() {
      vAt = uv + (uv - 0.5) * 2.0 * over;
      gl_Position = vec4(place.xy + (vAt * place.zw), 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D colour;
    uniform sampler2D relief;
    uniform vec2 texel;
    varying vec2 vAt;
    void main() {
      vec3 c = texture2D(colour, vAt).rgb;
      vec4 d = texture2D(relief, vAt);
      // Light falls on it from above: what rises toward the head catches it.
      float up = texture2D(relief, vAt + vec2(0.0, texel.y)).r - texture2D(relief, vAt - vec2(0.0, texel.y)).r;
      c *= clamp(1.0 - up * 1.5, 0.55, 1.6);
      gl_FragColor = vec4(c, d.b * 1.16);
    }`,
}

/** A large picture on which the pictures of many books are laid side by side. */
class Sheet {
  constructor(renderer, width, height) {
    this.renderer = renderer
    this.width = width
    this.height = height
    this.scale = 1
    this.places = new Map()
    this.target = new THREE.WebGLRenderTarget(width, height, {
      colorSpace: THREE.SRGBColorSpace,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
      depthBuffer: false,
    })
    this.scene = new THREE.Scene()
    this.camera = new THREE.Camera()
    this.plane = new THREE.PlaneGeometry(1, 1)
    this.quads = []
  }

  /** Find each picture its place, at the largest scale at which they all fit. */
  arrange(copies) {
    const list = copies
      .map((copy) => ({ copy, w: copy.face ? copy.dims.w : copy.dims.t, h: copy.dims.h }))
      .sort((a, b) => b.h - a.h || a.copy.index - b.copy.index)
    const area = list.reduce((sum, r) => sum + r.w * r.h, 0)
    let scale = Math.min(26, Math.sqrt((this.width * this.height) / area))
    for (; scale > 1; scale *= 0.985) {
      let x = 0
      let y = 0
      let high = 0
      let fits = true
      this.places.clear()
      for (const r of list) {
        const w = Math.ceil(r.w * scale) + PAD * 2
        const h = Math.ceil(r.h * scale) + PAD * 2
        if (x + w > this.width) {
          x = 0
          y += high
          high = 0
        }
        if (y + h > this.height) {
          fits = false
          break
        }
        this.places.set(r.copy.index, [x + PAD, y + PAD, w - PAD * 2, h - PAD * 2])
        x += w
        high = Math.max(high, h)
      }
      if (fits) break
    }
    this.scale = scale
  }

  /** Where a book's picture lies, as shares of the sheet: left, foot, width, height. */
  place(index) {
    const [x, y, w, h] = this.places.get(index)
    return [x / this.width, y / this.height, w / this.width, h / this.height]
  }

  /** Lay freshly painted pictures down. Their canvases are thrown away. */
  lay(list) {
    const { renderer, scene } = this
    const used = []
    list.forEach(({ index, art }, i) => {
      this.quads[i] ??= new THREE.Mesh(
        this.plane,
        new THREE.ShaderMaterial({
          name: "sheet",
          uniforms: {
            place: { value: new THREE.Vector4() },
            over: { value: new THREE.Vector2() },
            texel: { value: new THREE.Vector2() },
            colour: { value: null },
            relief: { value: null },
          },
          ...LAY,
          depthTest: false,
          depthWrite: false,
          blending: THREE.NoBlending,
        }),
      )
      const quad = this.quads[i]
      quad.frustumCulled = false
      const { uniforms } = quad.material
      const [x, y, w, h] = this.places.get(index)
      uniforms.place.value.set(
        (x / this.width) * 2 - 1,
        (y / this.height) * 2 - 1,
        (w / this.width) * 2,
        (h / this.height) * 2,
      )
      uniforms.over.value.set(PAD / w, PAD / h)
      uniforms.texel.value.set(1 / art.data.width, 1 / art.data.height)
      const colour = new THREE.CanvasTexture(art.color)
      colour.colorSpace = THREE.SRGBColorSpace
      const relief = new THREE.CanvasTexture(art.data)
      relief.colorSpace = THREE.NoColorSpace
      uniforms.colour.value = colour
      uniforms.relief.value = relief
      used.push(colour, relief)
      scene.add(quad)
    })
    const before = renderer.getRenderTarget()
    const clears = renderer.autoClear
    renderer.autoClear = false
    renderer.setRenderTarget(this.target)
    renderer.render(scene, this.camera)
    renderer.setRenderTarget(before)
    renderer.autoClear = clears
    scene.clear()
    for (const texture of used) {
      const canvas = texture.image
      texture.dispose()
      canvas.width = canvas.height = 0
    }
  }
}

/* ------------------------------------------------------------------ volumes */

export class Volumes {
  /**
   * @param hall    the hall they stand in
   * @param copies  what stands there (copies.js)
   * @param fine    how large the finer sheet is
   */
  constructor(hall, copies, { fine = 2048 } = {}) {
    this.hall = hall
    this.copies = copies
    this.sides = []
    for (const copy of copies) (this.sides[copy.side] ??= []).push(copy)
    const rows = hall.data.rows
      .map(readRow)
      .filter((row) => row.real)
      .sort((a, b) => b.at[1] - a.at[1])
    if (rows.length !== ROWS) throw new Error("The case and its books do not match")
    this.rows = rows

    const { renderer } = hall
    this.far = new Sheet(renderer, 2048, 2048)
    this.far.arrange(copies)
    this.near = new Sheet(renderer, fine, 2048)
    this.nearSide = -1
    this.stamped = false // whether the lettering faces are here
    this.toPaint = copies.map(() => ({ far: true, near: false }))
    this.facing = 0

    const count = copies.length
    const list = {
      iAt: 3,
      iSize: 3,
      iForm: 4,
      iPose: 4,
      iCloth: 4,
      iLight: 4,
      iFar: 4,
      iNear: 4,
      iShow: 3,
    }
    const geometry = shape()
    this.attributes = {}
    for (const [name, size] of Object.entries(list)) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size)
      if (name === "iPose" || name === "iShow" || name === "iNear") {
        attribute.setUsage(THREE.DynamicDrawUsage)
      }
      geometry.setAttribute(name, attribute)
      this.attributes[name] = attribute
    }
    geometry.instanceCount = count
    this.state = copies.map((copy) => ({
      out: 0,
      goal: 0,
      lean: copy.face ? LEAN : 0,
      rest: copy.face ? LEAN : 0, // how it leans when it is not pulled
      pull: 0, // how far it is pulled, as the handle of a door, and how far it is to be
      pulled: 0,
      stay: 0, // seconds until one that opens nothing goes back
      far: 0,
      near: 0,
      hasFar: false,
      hasNear: false,
      away: false,
      held: false,
    }))
    const colour = new THREE.Color()
    for (const copy of copies) {
      const { index: i, dims, binding, record } = copy
      const row = rows[copy.row]
      const parts = bookParts(dims, record.format)
      const across = (copy.face ? dims.w : dims.t) * CM
      const deep = (copy.face ? dims.t : dims.w) * CM
      const x = copy.x * CM
      const at = this.attributes
      at.iAt.setXYZ(i, row.at[0] + x + across / 2, row.at[1], row.at[2] - deep / 2)
      at.iSize.setXYZ(i, dims.t * CM, dims.h * CM, dims.w * CM)
      const pictured = copy.face ? (copy.turn > 0 ? 1 : 2) : 0
      at.iForm.setXYZW(i, parts.board * CM, parts.square * CM, parts.round * CM, pictured)
      const [r, g, b] = binding.cloth
      colour.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace)
      at.iCloth.setXYZW(i, colour.r, colour.g, colour.b, clamp(binding.paperTone, 0, 1))
      const s = clamp((x + across / 2) / row.width, 0, 1)
      const low = rowLight(row, s, 0.04)
      const high = rowLight(row, s, clamp((dims.h * CM) / row.height, 0, 0.96))
      at.iLight.setXYZW(i, low[0], low[1], high[0] - low[0], high[1] - low[1])
      at.iFar.setXYZW(i, ...this.far.place(i))
      this.write(i)
    }
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        name: "volumes",
        uniforms: {
          ...hall.shared,
          farSheet: { value: this.far.target.texture },
          nearSheet: { value: this.near.target.texture },
          gain: { value: 1 },
        },
        vertexShader: `${COMMON}\n${DOORS}\n${VERTEX}`,
        fragmentShader: `${COMMON}\n${HAZE}\n${FRAGMENT}`,
      }),
    )
    this.mesh.name = "volumes"
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
    this.scratch = {
      matrix: new THREE.Matrix4(),
      turned: new THREE.Matrix4(),
      ray: new THREE.Ray(),
      box: new THREE.Box3(),
      point: new THREE.Vector3(),
    }
  }

  /** Send one book's place and look to the graphics card. */
  write(i) {
    const { iPose, iShow } = this.attributes
    const copy = this.copies[i]
    const state = this.state[i]
    iPose.setXYZW(i, copy.side, copy.face ? (copy.turn * Math.PI) / 2 : 0, state.lean, state.out)
    iShow.setXYZ(i, state.far, state.near, state.away ? 1 : 0)
    iPose.needsUpdate = true
    iShow.needsUpdate = true
  }

  /* ------------------------------------------------------------- pictures */

  /** The lettering faces have come (or have come late): stamp the books, or stamp them again. */
  stamp() {
    this.stamped = true
    for (const job of this.toPaint) job.far = true
    if (this.nearSide >= 0)
      for (const copy of this.sides[this.nearSide]) this.toPaint[copy.index].near = true
  }

  /** The bay the visitor is in or is walking to: its books are painted finely. -1 for none. */
  setNear(side) {
    if (side === this.nearSide || side < 0 || !this.sides[side]) return
    if (this.nearSide >= 0) {
      for (const copy of this.sides[this.nearSide]) {
        const state = this.state[copy.index]
        state.near = 0
        state.hasNear = false
        this.toPaint[copy.index].near = false
        this.write(copy.index)
      }
    }
    this.nearSide = side
    this.near.arrange(this.sides[side])
    for (const copy of this.sides[side]) {
      this.attributes.iNear.setXYZW(copy.index, ...this.near.place(copy.index))
      this.toPaint[copy.index].near = true
    }
    this.attributes.iNear.needsUpdate = true
  }

  /** The most useful picture still to paint: what is faced first, and far before near. */
  next() {
    const turns = (copy) => {
      const d = Math.abs(copy.side - this.facing)
      return Math.min(d, 7 - d)
    }
    let best = null
    let least = Infinity
    for (const copy of this.copies) {
      const job = this.toPaint[copy.index]
      if (!job.far && !job.near) continue
      const near = !job.far
      const order = near ? 0.5 : turns(copy) + (this.nearSide >= 0 && turns(copy) > 1 ? 2 : 0)
      if (order < least) {
        least = order
        best = { copy, near }
        if (order === 0) break
      }
    }
    return best
  }

  /** Paint for about `budget` milliseconds. True while there is more to paint. */
  work(budget) {
    if (!this.stamped) return false
    const start = performance.now()
    const far = []
    const near = []
    let job = this.next()
    while (job) {
      const { copy, near: fine } = job
      const sheet = fine ? this.near : this.far
      const ppcm = fine ? sheet.scale : Math.max(15, sheet.scale * 1.8)
      const paint = copy.face ? paintFront : paintSpine
      const art = paint(copy.record, copy.rebbe, copy.dims, copy.binding, ppcm)
      ;(fine ? near : far).push({ index: copy.index, art })
      this.toPaint[copy.index][fine ? "near" : "far"] = false
      this.state[copy.index][fine ? "hasNear" : "hasFar"] = true
      if (performance.now() - start > budget || far.length + near.length >= 8) break
      job = this.next()
    }
    if (far.length) this.far.lay(far)
    if (near.length) this.near.lay(near)
    return Boolean(this.next())
  }

  /* ------------------------------------------------------------- movement */

  /** Let one book stand forward, as under a finger; -1 for none. */
  point(index) {
    this.state.forEach((state, i) => {
      state.goal = i === index ? HOVER : 0
    })
  }

  /**
   * Pull a book by its head, as one tries what may be the handle of a door. One that is right
   * stays as it is; any other comes a little way, and goes back.
   */
  pull(index, right) {
    const state = this.state[index]
    state.pulled = right ? 1 : PULL.tries
    state.stay = right ? Infinity : 0.24
  }
  /** Let the books that were pulled go back, on one side or everywhere. */
  settle(side = -1) {
    this.state.forEach((state, i) => {
      if (side < 0 || this.copies[i].side === side) state.pulled = 0
    })
  }

  /**
   * A book on its way out of the row or back: 0 in its place, 1 clear of its neighbours.
   * It keeps to this until it is let go of with null.
   */
  draw(index, share) {
    const state = this.state[index]
    const copy = this.copies[index]
    state.held = share !== null
    if (share === null) return
    const clear = (copy.face ? copy.dims.t + 4 : copy.dims.w + 1.2) * CM
    state.out = clear * share
    state.pulled = 0
    state.rest = copy.face ? LEAN * Math.max(0, 1 - share) : 0
    state.lean = state.rest - (PULL.tip + state.rest) * state.pull
    this.write(index)
  }

  /** Whether a book is away from the shelf, in the visitor's hands. */
  setAway(index, away) {
    this.state[index].away = away
    this.write(index)
  }

  /** Move what is moving. True if anything did. */
  update(dt) {
    let moved = false
    this.state.forEach((state, i) => {
      const { out, far, near, pull } = state
      if (state.pulled && (state.stay -= dt) < 0) state.pulled = 0
      if (pull !== state.pulled) {
        state.pull = damp(pull, state.pulled, state.pulled ? 11 : 6, dt)
        if (Math.abs(state.pull - state.pulled) < 0.002) state.pull = state.pulled
      }
      if (!state.held) {
        const goal = Math.max(state.goal, PULL.out * state.pulled)
        state.out = damp(out, goal, 13, dt)
        if (Math.abs(state.out - goal) < 0.0001) state.out = goal
        if (state.pull !== pull) state.lean = state.rest - (PULL.tip + state.rest) * state.pull
      }
      if (state.hasFar && far < 1) state.far = far > 0.985 ? 1 : damp(far, 1, FADE, dt)
      if (state.hasNear && near < 1) state.near = near > 0.985 ? 1 : damp(near, 1, FADE, dt)
      if (state.out !== out || state.far !== far || state.near !== near || state.pull !== pull) {
        this.write(i)
        moved = true
      }
    })
    return moved
  }

  /* --------------------------------------------------------------- places */

  /** Where a book stands now, in the room: its own frame, in metres. */
  matrixOf(index, out = new THREE.Matrix4()) {
    const { turned } = this.scratch
    const copy = this.copies[index]
    const state = this.state[index]
    const at = this.attributes.iAt
    const deep = (copy.face ? copy.dims.t : copy.dims.w) * CM
    const edge = state.lean < 0 ? deep / 2 : -deep / 2
    const door = this.hall.shared.doors.value[copy.side]
    out.makeRotationY(copy.side * TURN)
    turned.makeTranslation(
      at.getX(index) - door.y,
      at.getY(index),
      at.getZ(index) + state.out + edge - door.x,
    )
    out.multiply(turned)
    out.multiply(turned.makeRotationX(-state.lean))
    out.multiply(turned.makeTranslation(0, 0, -edge))
    return out.multiply(turned.makeRotationY(copy.face ? (copy.turn * Math.PI) / 2 : 0))
  }

  /** The light that falls on a book in its row: red, green and blue. */
  lightOf(index) {
    const at = this.attributes.iLight
    const up = 0.6
    return this.hall.lightAt(
      at.getX(index) + at.getZ(index) * up,
      at.getY(index) + at.getW(index) * up,
    )
  }

  /**
   * The book of one side that a ray meets first: { index, distance }, or null. `slack` makes
   * every book so much wider, for a finger.
   */
  pick(ray, side, slack = 0) {
    const { matrix, box, point, ray: own } = this.scratch
    let best = null
    for (const copy of this.sides[side] ?? []) {
      if (this.state[copy.index].away) continue
      const { t, h, w } = copy.dims
      this.matrixOf(copy.index, matrix)
      own.copy(ray).applyMatrix4(matrix.invert())
      box.min.set((-t * CM) / 2 - slack, -slack, (-w * CM) / 2 - (copy.face ? slack : 0))
      box.max.set((t * CM) / 2 + slack, h * CM + slack, (w * CM) / 2)
      if (!own.intersectBox(box, point)) continue
      const distance = point.distanceTo(own.origin)
      if (!best || distance < best.distance) best = { index: copy.index, distance }
    }
    return best
  }
}
