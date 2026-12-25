// The books that fill the hall's cases and galleries. They are scenery: bound sets with no
// titles, never offered to be opened. The books that can be taken down stand in the lit
// case of each bay and are made in volumes.js.
import * as THREE from "./three.js"
import { COMMON, FINISH, HAZE, SIDES } from "./hallmaterials.js"
import { clamp, seededRandom } from "./util.js"

const CLOTHS = 6 // how many colours of binding each side has

/** A row as the page uses it: y up, -z going out from the middle of the hall. */
export function readRow(row) {
  const [ox, oy, oz] = row.o
  const [ax, ay] = row.a
  return {
    at: [ox, oz, -oy],
    across: [ax, -ay],
    inward: [-ay, -ax],
    width: row.w,
    height: row.h,
    real: row.real,
    light: row.lm,
  }
}

/** Where on the light map a place in a row is: across it and up it, both from 0 to 1. */
export const rowLight = (row, s, t) => [
  row.light[0] + row.light[2] * s + row.light[4] * t,
  row.light[1] + row.light[3] * s + row.light[5] * t,
]

/** Fill a row from end to end with sets of books. */
function fill(row, number, high) {
  const rand = seededRandom(0x51ed + number * 7919)
  const books = []
  let x = 0.003
  while (x < row.width - 0.02) {
    const count = high ? 5 + Math.floor(rand() * 15) : 3 + Math.floor(rand() * 9)
    const tall = (row.height - 0.012) * (0.72 + rand() * 0.24)
    const thick = high ? 0.034 + rand() * 0.03 : 0.024 + rand() * 0.034
    const deep = clamp(tall * (0.68 + rand() * 0.1), 0.15, 0.255)
    const set = rand()
    const cloth = Math.floor(rand() * CLOTHS)
    const style = rand()
    for (let i = 0; i < count && x < row.width - 0.02; i++) {
      const t = thick * (0.88 + rand() * 0.24)
      if (x + t > row.width - 0.002) {
        x = row.width
        break
      }
      books.push({ x, t, h: tall, d: deep, set, cloth, style, lean: 0, one: rand() })
      x += t + 0.0008
    }
    // Now and then a book is out, and the next one leans into its place.
    if (rand() < 0.2 && x < row.width - 0.12) {
      const lean = 0.09 + rand() * 0.12
      const t = 0.018 + rand() * 0.016
      const h = (row.height - 0.02) * (0.66 + rand() * 0.18)
      const slip = Math.sin(lean) * h
      if (x + slip + t < row.width - 0.03) {
        books.push({
          x: x + slip,
          t,
          h,
          d: h * 0.7,
          set: rand(),
          cloth: Math.floor(rand() * CLOTHS),
          style: rand(),
          lean,
          one: rand(),
        })
        x += slip + t / Math.cos(lean) + 0.004 + rand() * 0.02
      }
    }
  }
  return books
}

/** A book as a box with its spine toward the reader; `cuts` rounds the spine. */
function shape(cuts) {
  const position = []
  const face = [] // across and up the spine, then which face this is
  const index = []
  const quad = (points, kind) => {
    const base = position.length / 3
    for (const [x, y, z, u, v] of points) {
      position.push(x, y, z)
      face.push(u, v, kind)
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  const bulge = (x) => (cuts > 1 ? 0.2 * (1 - Math.sin(Math.PI * clamp(x, 0, 1))) : 0)
  for (let i = 0; i < cuts; i++) {
    const a = i / cuts
    const b = (i + 1) / cuts
    quad(
      [
        [a, 0, -bulge(a), a, 0],
        [b, 0, -bulge(b), b, 0],
        [b, 1, -bulge(b), b, 1],
        [a, 1, -bulge(a), a, 1],
      ],
      0,
    )
  }
  const front = -bulge(0)
  quad(
    [
      [0, 0, 1, 1, 0],
      [0, 0, front, 0, 0],
      [0, 1, front, 0, 1],
      [0, 1, 1, 1, 1],
    ],
    1,
  )
  quad(
    [
      [1, 0, front, 0, 0],
      [1, 0, 1, 1, 0],
      [1, 1, 1, 1, 1],
      [1, 1, front, 0, 1],
    ],
    1,
  )
  quad(
    [
      [0, 1, front, 0, 0],
      [1, 1, front, 1, 0],
      [1, 1, 1, 1, 1],
      [0, 1, 1, 0, 1],
    ],
    2,
  )
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(position), 3))
  geometry.setAttribute("face", new THREE.BufferAttribute(new Float32Array(face), 3))
  geometry.setIndex(index)
  return geometry
}

const VERTEX = /* glsl */ `
attribute vec3 face;
attribute vec3 iAt;
attribute vec3 iSize;
attribute vec3 iWay; // across the shelf (x, z), and how far the book leans
attribute vec4 iLook;
attribute vec4 iLight;
uniform float side;
varying vec3 vWorld;
varying vec3 vNormal2;
varying vec3 vFace;
varying vec3 vSize;
varying vec4 vLook;
varying vec3 vLit;
void main() {
  vec3 across = vec3(iWay.x, 0.0, iWay.y);
  vec3 inward = vec3(iWay.y, 0.0, -iWay.x);
  vec3 up = vec3(0.0, 1.0, 0.0);
  if (iWay.z > 0.0) {
    vec3 a = across * cos(iWay.z) + up * sin(iWay.z);
    up = up * cos(iWay.z) - across * sin(iWay.z);
    across = a;
  }
  float depth = position.z < 0.5 ? position.z * iSize.x : iSize.z;
  if (position.z < 0.0) depth = -position.z * iSize.x;
  vec3 p = iAt + across * (position.x * iSize.x) + up * (position.y * iSize.y) + inward * depth;
  vec3 n = face.z < 0.5 ? normalize(-inward + across * (face.x - 0.5) * 1.5) : face.z < 1.5 ? across * (position.x * 2.0 - 1.0) : up;
  float c = cos(side * TURN);
  float s = sin(side * TURN);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vWorld = turn * p;
  vNormal2 = turn * n;
  vFace = face;
  vSize = iSize;
  vLook = iLook;
  vLit = lit(iLight.xy + iLight.zw * position.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vWorld, 1.0);
}
`

const FRAGMENT = /* glsl */ `
uniform vec3 cloths[${CLOTHS}];
uniform sampler2D clothMap;
varying vec3 vWorld;
varying vec3 vNormal2;
varying vec3 vFace;
varying vec3 vSize;
varying vec4 vLook; // the set, the cloth, the style, the one book
varying vec3 vLit;

float line(float d, float w, float soften) {
  return (1.0 - smoothstep(w - soften * 0.5, w + soften * 0.75, abs(d))) * min(1.0, 2.0 * w / max(soften, 1e-6));
}
float roll(float n) { return fract(sin(n * 91.7 + 1.3) * 43758.5453); }

void main() {
  vec3 n = normalize(vNormal2);
  vec3 eye = normalize(cameraPosition - vWorld);
  vec3 cloth = cloths[int(vLook.y + 0.5)] * (0.8 + 0.45 * roll(vLook.x * 17.0)) * (0.94 + 0.12 * vLook.w);
  vec3 colour;
  if (vFace.z < 0.5) {
    float x = (vFace.x - 0.5) * vSize.x;
    float y = vFace.y * vSize.y;
    float dx = fwidth(x);
    float dy = fwidth(y);
    vec4 t = texture2D(clothMap, vec2(x, y) * 3.0 + vLook.xw * 7.0);
    vec3 own = cloth * (0.82 + 0.3 * t.r) * (0.86 + 0.28 * t.b);
    float gilt = 0.0;
    float relief = 0.0;
    float style = vLook.z;
    float h = vSize.y;
    if (style < 0.62) {
      // Raised bands, ruled in gold, with one or two leather labels.
      float bands = 0.0;
      for (int k = 1; k <= 5; k++) {
        float at = h * (0.03 + 0.158 * float(k));
        float d = y - at;
        relief += (smoothstep(0.0032, 0.0, abs(d - 0.0022)) - smoothstep(0.0036, 0.0, abs(d + 0.0026))) * (1.0 - smoothstep(0.002, 0.006, dy));
        bands += line(d - 0.0062, 0.0006, dy) + line(d + 0.0062, 0.0006, dy);
      }
      gilt = bands * (style < 0.4 ? 0.9 : 0.35);
      float low = h * (0.03 + 0.158 * 4.0) + 0.0085;
      float high = h * (0.03 + 0.158 * 5.0) - 0.0085;
      float inside = step(low, y) * step(y, high) * step(abs(x), vSize.x * 0.46);
      vec3 leather = roll(vLook.x * 5.0) < 0.5 ? vec3(0.10, 0.012, 0.014) : roll(vLook.x * 5.0) < 0.75 ? vec3(0.012, 0.035, 0.022) : vec3(0.012, 0.010, 0.012);
      own = mix(own, leather * (0.8 + 0.4 * t.r), inside);
      float row = (y - low) / (high - low);
      float letters = step(0.42, roll(floor(x / 0.0021) + floor(row * 3.0) * 37.0 + vLook.x * 91.0)) * step(0.28, fract(row * 3.0)) * step(fract(row * 3.0), 0.80) * step(abs(x), vSize.x * 0.36);
      letters = mix(letters, 0.32 * step(abs(x), vSize.x * 0.36), smoothstep(0.0008, 0.0024, max(dx, dy)));
      gilt = max(gilt, inside * letters * 0.85);
      gilt = max(gilt, line(length(vec2(x, y - h * (0.03 + 0.158 * 2.5))) - 0.0042, 0.0007, max(dx, dy)) * 0.8);
    } else if (style < 0.88) {
      // Plain cloth, stamped at the head and the foot.
      gilt = line(y - h * 0.93, 0.0012, dy) + line(y - h * 0.915, 0.0004, dy) + line(y - h * 0.09, 0.0012, dy) + line(y - h * 0.105, 0.0004, dy);
      float row = (y - h * 0.66) / (h * 0.16);
      float inside = step(0.0, row) * step(row, 1.0) * step(abs(x), vSize.x * 0.34);
      float letters = step(0.4, roll(floor(x / 0.0026) + floor(row * 2.0) * 53.0 + vLook.x * 71.0)) * step(0.2, fract(row * 2.0)) * step(fract(row * 2.0), 0.78);
      letters = mix(letters, 0.34, smoothstep(0.0008, 0.0026, max(dx, dy)));
      gilt = max(gilt, inside * letters * 0.8);
      gilt = max(gilt, (1.0 - smoothstep(-dy, dy, abs(x) + abs(y - h * 0.24) - 0.0052)) * 0.8);
    } else {
      // Half bound: a paler spine with a dark label pasted on.
      own = mix(own, vec3(0.42, 0.33, 0.22) * (0.8 + 0.35 * t.b), 0.6);
      float inside = step(h * 0.70, y) * step(y, h * 0.86) * step(abs(x), vSize.x * 0.40);
      own = mix(own, vec3(0.045, 0.022, 0.018), inside);
      gilt = inside * (line(y - h * 0.80, 0.0014, dy) + line(y - h * 0.76, 0.0014, dy)) * 0.6 * step(abs(x), vSize.x * 0.28);
    }
    own *= 1.0 + relief * 0.8;
    // The spine is round: it turns from the light toward the joints, where it meets its neighbour.
    float round = 1.0 - pow(abs(vFace.x - 0.5) * 2.0, 3.0) * 0.72;
    float reach = open(vLit);
    vec3 ray = reflect(-eye, n);
    colour = own * vLit * round;
    vec3 seen = mirrored(ray, 3.5);
    colour += seen * fresnel(dot(n, eye), 0.025, 0.2) * reach * round;
    colour = mix(colour, GOLD * (vLit * 0.42 + seen * 0.5 * reach) * round, clamp(gilt, 0.0, 1.0));
  } else if (vFace.z < 1.5) {
    colour = cloth * vLit * mix(0.5, 0.12, smoothstep(0.0, 0.25, vFace.x));
  } else {
    // The top edge: paper between two boards.
    float edge = min(vFace.x, 1.0 - vFace.x) * vSize.x;
    vec3 leaves = vec3(0.50, 0.42, 0.30) * (0.8 + 0.3 * roll(floor(vFace.x * vSize.x * 1600.0)));
    colour = mix(cloth, leaves, step(0.0025, edge) * step(0.02, vFace.y)) * vLit * mix(0.8, 0.25, vFace.y);
  }
  ${FINISH}
}
`

/** The books of some rows, as one book drawn many times over. */
export function sceneryOf(rows, { high = false, cuts = 4, from = 0 } = {}) {
  const at = []
  const size = []
  const way = []
  const look = []
  const light = []
  rows.forEach((row, i) => {
    for (const b of fill(row, i + from, high)) {
      at.push(row.at[0] + row.across[0] * b.x, row.at[1], row.at[2] + row.across[1] * b.x)
      size.push(b.t, b.h, b.d)
      way.push(row.across[0], row.across[1], b.lean)
      look.push(b.set, b.cloth, b.style, b.one)
      const s = clamp((b.x + b.t / 2) / row.width, 0, 1)
      const foot = rowLight(row, s, 0.02)
      const head = rowLight(row, s, clamp(b.h / row.height, 0, 1))
      light.push(foot[0], foot[1], head[0] - foot[0], head[1] - foot[1])
    }
  })
  const geometry = shape(cuts)
  const put = (name, list, n) =>
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(list), n))
  put("iAt", at, 3)
  put("iSize", size, 3)
  put("iWay", way, 3)
  put("iLook", look, 4)
  put("iLight", light, 4)
  geometry.instanceCount = at.length / 3
  // One ball round them all, so that a case behind the visitor is not drawn.
  const box = new THREE.Box3()
  const p = new THREE.Vector3()
  for (let i = 0; i < at.length; i += 3) box.expandByPoint(p.set(at[i], at[i + 1], at[i + 2]))
  geometry.userData.ball = box.getBoundingSphere(new THREE.Sphere())
  return geometry
}

/**
 * What scenery books are bound in: `cloths` are six colours for the side `side`. `light` and
 * `haze` are how light is read where they stand (hallmaterials.js, roommaterials.js).
 */
export const bound = (shared, side, cloths, light = COMMON, haze = HAZE) =>
  new THREE.ShaderMaterial({
    name: "stacks",
    uniforms: { ...shared, side: { value: side }, cloths: { value: cloths } },
    vertexShader: `${light}\n${VERTEX}`,
    fragmentShader: `${light}\n${haze}\n${FRAGMENT}`,
  })

export class Stacks {
  constructor(hall) {
    this.group = new THREE.Group()
    this.group.matrixAutoUpdate = false
    this.palettes = Array.from({ length: SIDES }, () =>
      Array.from({ length: CLOTHS }, () => new THREE.Vector3(0.1, 0.05, 0.03)),
    )
    const rows = hall.data.rows.map(readRow)
    this.rows = rows
    const first = hall.data.floors[0]
    const parts = [
      sceneryOf(rows.filter((r) => !r.real && r.at[1] < first)),
      sceneryOf(
        rows.filter((r) => !r.real && r.at[1] >= first),
        { high: true, cuts: 1, from: 1000 },
      ),
    ]
    this.meshes = []
    this.count = 0
    for (const geometry of parts) {
      this.count += geometry.instanceCount * SIDES
      const { ball } = geometry.userData
      for (let side = 0; side < SIDES; side++) {
        const mesh = new THREE.Mesh(geometry, bound(hall.shared, side, this.palettes[side]))
        mesh.name = "stacks"
        mesh.matrixAutoUpdate = false
        mesh.frustumCulled = false
        mesh.userData.ball = ball.clone()
        const a = side * hall.turn
        const { x, z } = ball.center
        mesh.userData.ball.center.set(
          x * Math.cos(a) + z * Math.sin(a),
          ball.center.y,
          -x * Math.sin(a) + z * Math.cos(a),
        )
        this.meshes.push(mesh)
        this.group.add(mesh)
      }
    }
  }

  /** Six colours of cloth or leather for a side, each [r, g, b] from 0 to 255. */
  setCloths(side, list) {
    const c = new THREE.Color()
    this.palettes[side].forEach((v, i) => {
      const rgb = list[i % list.length]
      c.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace)
      v.set(c.r, c.g, c.b)
    })
  }

  /** Leave out the sides that are out of sight. */
  cull(frustum) {
    for (const mesh of this.meshes) mesh.visible = frustum.intersectsSphere(mesh.userData.ball)
  }
}
