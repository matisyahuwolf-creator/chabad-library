// A book lying open: two boards and a spine piece, a pile of pages on each board,
// and a leaf in the air while a page turns, or a flight of them on the way to a page
// far off.
//
// What is printed on the pages comes from a composition: { count, page(index),
// paint(index, ppcm) } and, for a long text that is still being set, key(index), which
// tells one drawn page from another when the pages move.
//
// Its own frame, in centimetres: X across the spread, Y up the page (0 at the foot of
// the boards), Z out of the page toward the reader. The spine piece runs along Y at
// the middle. Everything is worked out for a Hebrew binding, whose front board opens
// to the right and whose unread pages lie on the left; an English binding is the
// mirror image, made by turning X about (`dir` is +1 or -1).
//
// The same model also stands shut: with the spine piece upright and the front board
// folded over, it is the book as it stands on the shelf, so the shelf's own book can
// be swapped for it unseen and then opened.

import * as THREE from "./three.js"
import { composeBook, paintEndpaper, paintLeaf } from "./pages.js"
import { clamp, lerp } from "./util.js"

const SAMPLES = 34 // points along a page, gutter to fore-edge
const ROWS = 8 // strips of the turning leaf, foot to head
const EDGE_K = 0.17 // page-edge texture: repeats per centimetre of thickness, as on the shelf
const HINGE_GAP = 0.09 // the joint: cloth alone between a board and the spine piece
const STRIP = 0.07 // thickness of the spine piece
const TURN_IN = 0.25 // how far under the pages the turned-in cloth of a board runs
const LIFT = 0.02 // how far the sewn backs of the pages stand off the spine piece
const THIN = 0.035 // a single leaf lying on a board
const TURN_TIME = 0.82 // seconds for one leaf to cross
const LAG_ALONG = 0.34 // how far the root of a turning leaf trails its free edge
const LAG_UP = 0.2 // how far the head of the leaf trails the foot: a corner leads
const FLIGHT = 6 // leaves in the air at most
const FLIGHT_TIME = 1.35 // seconds for a whole flight of them
const FLIGHT_LAG = 1.15 // how long after the first leaf the last one rises, in turns

const ease = (t) => t * t * (3 - 2 * t)

/**
 * The measurements shared by the book on the shelf and the book lying open.
 * `closed` is the thickness of the block of pages as bound; `open` is the block as
 * it is drawn lying open, where a very thick book is eased so that its pages do not
 * fall away too steeply into the gutter.
 */
export function bookParts(dims, format) {
  const wrapper = format === "kuntres"
  const board = wrapper ? 0.05 : Math.min(0.3, dims.t * 0.12)
  const square = wrapper ? 0 : 0.3 // how far the boards stand proud of the pages
  const round = wrapper ? 0.03 : Math.min(0.44, dims.t * 0.11) // how far the spine rounds out
  const boardWidth = dims.w - round
  const closed = dims.t - board * 2
  const open = closed <= 1.6 ? closed : 1.6 + (closed - 1.6) * 0.32
  return {
    wrapper,
    board,
    square,
    round,
    boardWidth,
    h: dims.h,
    t: dims.t,
    closed,
    open,
    // A wrapper's pages stop just short of its fore-edge: standing shut they are
    // rooted a little back from the fold, and must not show past the wrapper.
    leaf: { w: boardWidth - square - (wrapper ? 0.1 : 0), h: dims.h - square * 2 },
  }
}

/* ----------------------------------------------------------------- geometry */

/** Four corners going round a flat face, turned to face along `normal`. */
function quad(out, corners, normal, uvs = [0, 0, 1, 0, 1, 1, 0, 1]) {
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
  const v = (p, uv) => out.push(p[0], p[1], p[2], normal[0], normal[1], normal[2], uv[0], uv[1])
  v(p0, t[0])
  v(p1, t[1])
  v(p2, t[2])
  v(p0, t[0])
  v(p2, t[2])
  v(p3, t[3])
}

/** A fixed shape from lists of vertices (position, normal, uv), one list per material. */
function solid(groups) {
  const total = groups.reduce((sum, g) => sum + g.length, 0) / 8
  const position = new Float32Array(total * 3)
  const normal = new Float32Array(total * 3)
  const uv = new Float32Array(total * 2)
  const geometry = new THREE.BufferGeometry()
  let vertex = 0
  groups.forEach((data, index) => {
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

/**
 * A cover board in its own frame: hinge along Y at X = 0, lying toward `side`,
 * outside face at Z = 0 and the pasted-down endpaper at Z = board.
 * `uHinge` is where the cover art has its hinge edge (0 or 1).
 * Materials: 0 outside, 1 the endpaper inside, 2 edges and the cloth turned in.
 */
function boardGeometry(parts, side, uHinge) {
  const x0 = side * HINGE_GAP
  const x1 = side * parts.boardWidth
  const h = parts.h
  const b = parts.board
  const u1 = 1 - uHinge
  const outer = []
  const inner = []
  const edge = []
  // The cloth runs unbroken from the hinge to the fore-edge; the board under it
  // stops short of the hinge, and the cloth of the joint is seen from inside too.
  quad(
    outer,
    [
      [0, 0, 0],
      [x1, 0, 0],
      [x1, h, 0],
      [0, h, 0],
    ],
    [0, 0, -1],
    [uHinge, 0, u1, 0, u1, 1, uHinge, 1],
  )
  quad(
    edge,
    [
      [0, 0, 0],
      [x0, 0, 0],
      [x0, h, 0],
      [0, h, 0],
    ],
    [0, 0, 1],
  )
  // Inside, the cloth is turned in over the head, the tail and the fore-edge, and the
  // endpaper is pasted down within it. The margin that shows round the pages is cloth,
  // as it is on the book standing on the shelf.
  const turn = parts.square + TURN_IN
  const xi = side * (parts.boardWidth - turn)
  const ui = (parts.boardWidth - turn - HINGE_GAP) / (parts.boardWidth - HINGE_GAP)
  const vi = turn / h
  quad(
    inner,
    [
      [x0, turn, b],
      [xi, turn, b],
      [xi, h - turn, b],
      [x0, h - turn, b],
    ],
    [0, 0, 1],
    [0, vi, ui, vi, ui, 1 - vi, 0, 1 - vi],
  )
  for (const [ya, yb] of [
    [0, turn],
    [h - turn, h],
  ]) {
    quad(
      edge,
      [
        [x0, ya, b],
        [x1, ya, b],
        [x1, yb, b],
        [x0, yb, b],
      ],
      [0, 0, 1],
    )
  }
  quad(
    edge,
    [
      [xi, turn, b],
      [x1, turn, b],
      [x1, h - turn, b],
      [xi, h - turn, b],
    ],
    [0, 0, 1],
  )
  // The fore-edge. The edge at the hinge faces into the joint and is never seen, and
  // a face that thin and that nearly edge-on can speckle the page lying over it.
  quad(
    edge,
    [
      [x1, 0, 0],
      [x1, 0, b],
      [x1, h, b],
      [x1, h, 0],
    ],
    [side, 0, 0],
  )
  for (const [y, facing] of [
    [h, 1],
    [0, -1],
  ]) {
    quad(
      edge,
      [
        [x0, y, 0],
        [x1, y, 0],
        [x1, y, b],
        [x0, y, b],
      ],
      [0, facing, 0],
    )
  }
  return solid([outer, inner, edge])
}

/**
 * The outside of the spine piece: the same arc the book shows on the shelf, in the
 * piece's own frame (hinge of the back board along Y at X = 0, outside toward -Z).
 * Materials: 0 the lettered arc, 1 the head and tail caps.
 */
function spineArcGeometry(parts, dir) {
  const ht = parts.t / 2
  const h = parts.h
  const round = parts.round
  const radius = (ht * ht + round * round) / (2 * round)
  const half = Math.asin(Math.min(1, ht / radius))
  const segments = parts.wrapper ? 2 : 10
  const shift = dir > 0 ? ht : -ht
  const arc = []
  for (let i = 0; i <= segments; i++) {
    const phi = -half + (i / segments) * half * 2
    arc.push({
      x: shift - radius * Math.sin(phi),
      z: -(radius * Math.cos(phi) - (radius - round)),
      nx: -Math.sin(phi),
      nz: -Math.cos(phi),
      u: i / segments,
    })
  }
  const art = []
  const caps = []
  for (let i = 0; i < segments; i++) {
    const a = arc[i]
    const c = arc[i + 1]
    const a0 = [a.x, 0, a.z, a.nx, 0, a.nz, a.u, 0]
    const a1 = [a.x, h, a.z, a.nx, 0, a.nz, a.u, 1]
    const c0 = [c.x, 0, c.z, c.nx, 0, c.nz, c.u, 0]
    const c1 = [c.x, h, c.z, c.nx, 0, c.nz, c.u, 1]
    art.push(...a0, ...c0, ...c1, ...a0, ...c1, ...a1)
    if (i > 0) {
      const first = arc[0]
      caps.push(first.x, h, first.z, 0, 1, 0, 0, 0, a.x, h, a.z, 0, 1, 0, 0, 0)
      caps.push(c.x, h, c.z, 0, 1, 0, 0, 0)
      caps.push(first.x, 0, first.z, 0, -1, 0, 0, 0, c.x, 0, c.z, 0, -1, 0, 0, 0)
      caps.push(a.x, 0, a.z, 0, -1, 0, 0, 0)
    }
  }
  return solid([art, caps])
}

/** The inside of the spine piece: a thin lining between the two hinges. */
function spinePlateGeometry(parts, dir) {
  const x0 = 0
  const x1 = dir * parts.t
  const h = parts.h
  const faces = []
  quad(
    faces,
    [
      [x0, 0, STRIP],
      [x1, 0, STRIP],
      [x1, h, STRIP],
      [x0, h, STRIP],
    ],
    [0, 0, 1],
  )
  for (const [y, facing] of [
    [h, 1],
    [0, -1],
  ]) {
    quad(
      faces,
      [
        [x0, y, 0],
        [x1, y, 0],
        [x1, y, STRIP],
        [x0, y, STRIP],
      ],
      [0, facing, 0],
    )
  }
  return solid([faces])
}

/** How a page leaves the gutter to climb (or drop) `rise` onto its pile. */
function climb(rise) {
  const theta = Math.sign(rise) * 1.2 * (1 - Math.exp(-Math.abs(rise) / 1.2))
  if (Math.abs(theta) < 1e-5) return { theta: 0, reach: 1 }
  // The sine integral: how much height the curve gains for a given reach.
  const si = theta - theta ** 3 / 18 + theta ** 5 / 600
  return { theta, reach: rise / si }
}

/** A sheet of a pile or the leaf: buffers that are filled again whenever it moves. */
function sheetGeometry(vertices, indices, groups) {
  const geometry = new THREE.BufferGeometry()
  const dynamic = (size) =>
    new THREE.BufferAttribute(new Float32Array(vertices * size), size).setUsage(
      THREE.DynamicDrawUsage,
    )
  geometry.setAttribute("position", dynamic(3))
  geometry.setAttribute("normal", dynamic(3))
  geometry.setAttribute("uv", dynamic(2))
  geometry.setAttribute("color", dynamic(3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  for (const [start, count, material] of groups) geometry.addGroup(start, count, material)
  return geometry
}

/** Wind each run of triangles to face the way its normals point. */
function orient(geometry, runs) {
  const position = geometry.attributes.position.array
  const normal = geometry.attributes.normal.array
  const index = geometry.index.array
  for (const [start, count] of runs) {
    // Judge by the triangle in the middle of the run: the ends can be slivers.
    const mid = start + Math.floor(count / 6) * 3
    const [a, b, c] = [index[mid], index[mid + 1], index[mid + 2]]
    const ux = position[b * 3] - position[a * 3]
    const uy = position[b * 3 + 1] - position[a * 3 + 1]
    const uz = position[b * 3 + 2] - position[a * 3 + 2]
    const vx = position[c * 3] - position[a * 3]
    const vy = position[c * 3 + 1] - position[a * 3 + 1]
    const vz = position[c * 3 + 2] - position[a * 3 + 2]
    const facing =
      (uy * vz - uz * vy) * normal[a * 3] +
      (uz * vx - ux * vz) * normal[a * 3 + 1] +
      (ux * vy - uy * vx) * normal[a * 3 + 2]
    if (facing >= 0) continue
    for (let i = start; i < start + count; i += 3) {
      const keep = index[i + 1]
      index[i + 1] = index[i + 2]
      index[i + 2] = keep
    }
  }
  geometry.index.needsUpdate = true
}

/* ------------------------------------------------------------------- print */

// A page is drawn in a canvas, where the browser smooths every letter for the eye,
// and the graphics card then scales that drawing to the screen. Scaled the usual
// way, in linear light, the thin strokes of small type come out paler than they
// were drawn, and the type looks starved. So a printed texture is handed over as
// it is, scaled as it is, and only then turned into linear light. It is also read
// half a step sharper than the card would choose, since a page lies almost still.
const AS_DRAWN = /* glsl */ `
#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv, -0.5 );
	sampledDiffuseColor.rgb = mix(
		pow( sampledDiffuseColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ),
		sampledDiffuseColor.rgb * 0.0773993808,
		vec3( lessThanEqual( sampledDiffuseColor.rgb, vec3( 0.04045 ) ) )
	);
	diffuseColor *= sampledDiffuseColor;
#endif
`

/** A material for paper that carries print. Its map must come from `OpenBook.texture`. */
function printed(material) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", AS_DRAWN)
  }
  material.customProgramCacheKey = () => "printed"
  return material
}

/* ----------------------------------------------------------------- the book */

export class OpenBook {
  /**
   * @param options.book, rebbe, dims, binding   the catalog record and its measurements
   * @param options.dir         +1 for a Hebrew binding, -1 for an English one
   * @param options.cloth       the plain cloth material of the binding
   * @param options.edge        { map, gilt } for the page edges
   * @param options.caster      the unseen material that throws shadows
   * @param options.blob        the soft shadow texture
   * @param options.anisotropy  for the page textures
   * @param options.composition what is on the pages; without it, the work's overview
   */
  constructor({
    book,
    rebbe,
    dims,
    binding,
    dir,
    cloth,
    edge,
    caster,
    blob,
    anisotropy,
    composition,
  }) {
    this.book = book
    this.binding = binding
    this.dir = dir
    this.parts = bookParts(dims, book.format)
    this.anisotropy = anisotropy
    this.rebbe = rebbe
    this.own = !composition
    this.composition = composition ?? composeBook(book, rebbe, binding, this.parts.leaf)
    this.count = this.composition.count
    this.leaves = this.count / 2

    this.spread = 0 // how many leaves lie turned, when none is in the air
    // { base, far, tau, ahead }: what is in the air between spread `base`, where tau is
    // 0, and spread `far`, where it is 1. A single leaf when far is the next spread.
    this.turn = null
    this.settling = 0 // how much more of the book shows as read than has been
    this.ppcm = 40
    this.textures = new Map() // a page's key -> { texture, old }
    this.signature = ""
    this.alpha = Math.PI / 2
    this.beta = Math.PI
    this.gutter = 0 // where the gutter lies along X just now

    const parts = this.parts
    const paper = (extra = {}) =>
      printed(
        new THREE.MeshStandardMaterial({
          roughness: 0.93,
          metalness: 0,
          envMapIntensity: 0.7,
          vertexColors: true,
          ...extra,
        }),
      )
    this.materials = {
      tops: [paper(), paper()], // unread pile, read pile
      leaf: [0, 1].map(() =>
        paper({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      ),
      edge: new THREE.MeshStandardMaterial({
        map: edge.map,
        roughness: edge.gilt ? 0.36 : 0.9,
        metalness: edge.gilt ? 0.9 : 0,
        envMapIntensity: edge.gilt ? 1.1 : 0.8,
        vertexColors: true,
      }),
      endpaper: printed(new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 })),
      ground: new THREE.ShadowMaterial({ opacity: 0, depthWrite: false }),
      blob: new THREE.MeshBasicMaterial({
        color: 0x000000,
        alphaMap: blob,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    }
    this.cloth = cloth
    this.casterMaterial = caster
    // A pile of pages throws its shadow from its top as well as from its far sides.
    // Thrown from the sides alone, the shadow stands a little off the pile, and the
    // strip between them goes dark under a leaf in the air and light again the moment
    // the leaf lands and becomes the top of the pile.
    this.pileCaster = caster.clone()
    this.pileCaster.shadowSide = THREE.DoubleSide
    this.blank = null
    this.endpaper = null

    const group = new THREE.Group()
    this.group = group
    const add = (mesh, parent = group, casting = caster) => {
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      const shadow = new THREE.Mesh(mesh.geometry, casting)
      shadow.castShadow = true
      shadow.frustumCulled = false
      mesh.add(shadow)
      parent.add(mesh)
      return mesh
    }

    // The case: back board, spine piece, front board.
    const art = [cloth, this.materials.endpaper, cloth]
    this.backBoard = add(new THREE.Mesh(boardGeometry(parts, -dir, dir > 0 ? 0 : 1), art.slice()))
    this.frontBoard = add(new THREE.Mesh(boardGeometry(parts, dir, dir > 0 ? 1 : 0), art.slice()))
    this.strip = new THREE.Group()
    group.add(this.strip)
    this.spineArc = add(new THREE.Mesh(spineArcGeometry(parts, dir), [cloth, cloth]), this.strip)
    this.spinePlate = add(new THREE.Mesh(spinePlateGeometry(parts, dir), cloth), this.strip)

    // The pages: a pile on each board, and the leaf between them.
    const n = SAMPLES
    this.arcs = new Float32Array(n + 1)
    for (let i = 0; i <= n; i++) this.arcs[i] = parts.leaf.w * Math.pow(i / n, 1.8)
    this.piles = [0, 1].map((which) => {
      const indices = new Uint16Array(n * 18 + 6)
      let k = 0
      for (let block = 0; block < 3; block++) {
        const base = block * (n + 1) * 2
        for (let i = 0; i < n; i++) {
          const a = base + i * 2
          indices.set([a, a + 1, a + 3, a, a + 3, a + 2], k)
          k += 6
        }
      }
      const fore = (n + 1) * 6
      indices.set([fore, fore + 1, fore + 2, fore, fore + 2, fore + 3], k)
      const geometry = sheetGeometry((n + 1) * 6 + 4, indices, [
        [0, n * 6, 0],
        [n * 6, n * 12 + 6, 1],
      ])
      const materials = [this.materials.tops[which], this.materials.edge]
      const mesh = add(new THREE.Mesh(geometry, materials), group, this.pileCaster)
      return { geometry, mesh }
    })
    {
      const across = n + 1
      const cells = n * ROWS
      const indices = new Uint16Array(cells * 12)
      let k = 0
      for (let face = 0; face < 2; face++) {
        const base = face * across * (ROWS + 1)
        for (let j = 0; j < ROWS; j++) {
          for (let i = 0; i < n; i++) {
            const a = base + j * across + i
            indices.set([a, a + 1, a + across + 1, a, a + across + 1, a + across], k)
            k += 6
          }
        }
      }
      this.leafIndices = indices
      this.add = add
      this.flight = [this.makeLeaf(this.materials.leaf)]
    }

    // What it lies on: a plane that only shows shadow, and a soft patch under the book.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(190, 150), this.materials.ground)
    ground.position.set(0, parts.h / 2, -0.05)
    ground.receiveShadow = true
    ground.renderOrder = 1
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.materials.blob)
    patch.position.set(0, parts.h / 2 - 0.5, -0.04)
    patch.scale.set(parts.boardWidth * 2 + parts.t + 9, parts.h + 9, 1)
    patch.renderOrder = 2
    group.add(ground, patch)

    // Wind the sheets from a pose in which nothing is flat or folded away.
    this.shape(0, 0, 0.5, [0.5])
    for (const pile of this.piles) {
      orient(pile.geometry, [
        [0, n * 6],
        [n * 6, n * 6],
        [n * 12, n * 6],
        [n * 18, 6],
      ])
    }
    orient(this.flight[0].geometry, [
      [0, n * ROWS * 6],
      [n * ROWS * 6, n * ROWS * 6],
    ])
    this.signature = ""
  }

  /** A leaf for the air: the same sheet, seen from both sides. */
  makeLeaf(materials) {
    const across = SAMPLES + 1
    const cells = SAMPLES * ROWS
    const geometry = sheetGeometry(across * (ROWS + 1) * 2, this.leafIndices, [
      [0, cells * 6, 0],
      [cells * 6, cells * 6, 1],
    ])
    const mesh = this.add(new THREE.Mesh(geometry, materials))
    mesh.visible = false
    return { geometry, mesh, materials }
  }

  /** More leaves, the first time a flight of them is wanted. */
  makeFlight() {
    while (this.flight.length < FLIGHT) {
      const materials = this.materials.leaf.map((material) => {
        const own = printed(material.clone())
        own.map = null
        return own
      })
      this.flight.push(this.makeLeaf(materials))
    }
  }

  /* -------------------------------------------------------------- textures */

  /** The painted covers and spine belong to the shelf: borrow whatever it has now. */
  setArt(front, back, spine) {
    this.frontBoard.material[0] = front ?? this.cloth
    this.backBoard.material[0] = back ?? this.cloth
    this.spineArc.material[0] = spine ?? this.cloth
  }

  /** How sharp the pages need to be: canvas pixels per centimetre of paper. */
  setSharpness(ppcm) {
    const limit = 2048 / this.parts.h
    ppcm = Math.round(clamp(ppcm, 16, Math.min(96, limit)) / 4) * 4
    if (Math.abs(ppcm - this.ppcm) / this.ppcm < 0.16 && this.blank) return
    this.ppcm = ppcm
    // Pages already drawn stay up until they are drawn again at the new size.
    for (const entry of this.textures.values()) entry.old = true
    this.release(this.blank)
    this.release(this.endpaper)
    this.blank = this.texture(paintLeaf(this.binding, this.parts.leaf, ppcm))
    this.endpaper = this.texture(
      paintEndpaper(
        this.binding,
        { w: this.parts.boardWidth, h: this.parts.h },
        Math.min(ppcm, 36),
      ),
    )
    this.materials.endpaper.map = this.endpaper
    this.materials.endpaper.needsUpdate = true
    this.signature = ""
  }

  /** Set the pages again from scratch: a typeface arrived after they were first set. */
  recompose() {
    if (this.own) {
      this.composition = composeBook(this.book, this.rebbe, this.binding, this.parts.leaf)
    }
    for (const entry of this.textures.values()) entry.old = true
    this.adopt(this.spread)
  }

  /** The composition has changed under the book: take its length, and lie at `spread`. */
  adopt(spread) {
    const shown = this.readSoFar() + this.settling
    this.count = this.composition.count
    this.leaves = this.count / 2
    this.spread = clamp(Math.round(spread), 0, this.leaves)
    this.turn = null
    this.settling = shown - this.readSoFar()
    this.signature = ""
  }

  /** How much of the book lies turned, from 0 to 1. */
  readSoFar() {
    const { turn } = this
    if (!turn) return this.spread / this.leaves
    const taus = this.taus(turn)
    const gone = taus.reduce((sum, tau) => sum + ease(tau), 0) / taus.length
    return lerp(turn.base, turn.far, gone) / this.leaves
  }

  /** How far over each leaf in the air is. The first of a flight leads the others. */
  taus(turn) {
    const count = Math.min(FLIGHT, turn.far - turn.base)
    if (count === 1) return [turn.tau]
    const at = turn.tau * (1 + FLIGHT_LAG)
    const step = FLIGHT_LAG / (count - 1)
    return Array.from({ length: count }, (_, i) => clamp(at - i * step, 0, 1))
  }

  /** A texture of something printed, for a material made by `printed`. */
  texture(canvas) {
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.NoColorSpace
    texture.anisotropy = this.anisotropy
    return texture
  }

  release(texture) {
    if (!texture) return
    const canvas = texture.image
    texture.dispose()
    if (canvas) canvas.width = canvas.height = 0
  }

  /** The texture of a page, drawn if need be. Outside the book lies a blank leaf. */
  page(index) {
    if (index < 0 || index >= this.count) return this.blank
    const key = this.key(index)
    let entry = this.textures.get(key)
    if (!entry || entry.old) {
      if (entry) this.release(entry.texture)
      entry = { texture: this.texture(this.composition.paint(index, this.ppcm)) }
      this.textures.set(key, entry)
    }
    return entry.texture
  }

  key(index) {
    return this.composition.key ? this.composition.key(index) : index
  }

  /** Whether a page has been drawn, as it should look now. */
  drawn(index) {
    if (index < 0 || index >= this.count) return true
    const entry = this.textures.get(this.key(index))
    return Boolean(entry && !entry.old)
  }

  /** The texture of a page if it is drawn, or else some other: it is only passing by. */
  passing(index) {
    if (this.drawn(index)) return this.page(index)
    for (const entry of this.textures.values()) if (!entry.old) return entry.texture
    return this.blank
  }

  /**
   * Draw one page the reader is likely to want next, and let go of pages far behind.
   * Returns true if it drew anything.
   */
  prepare() {
    const { turn } = this
    const here = (turn ? turn.base : this.spread) * 2
    for (const index of [here, here - 1, here + 1, here + 2, here - 2, here - 3]) {
      if (this.drawn(index)) continue
      this.page(index)
      return true
    }
    if (turn || this.textures.size < 12) return false
    const near = new Set()
    for (let index = here - 4; index <= here + 4; index++) {
      if (index >= 0 && index < this.count) near.add(this.key(index))
    }
    for (const [key, entry] of this.textures) {
      if (near.has(key)) continue
      this.release(entry.texture)
      this.textures.delete(key)
    }
    return false
  }

  /* ---------------------------------------------------------------- motion */

  /**
   * Move toward spread `want` (0 = just opened … `leaves` = the last page turned).
   * Returns how much moved, so the caller knows to draw.
   */
  advance(dt, want, still) {
    want = clamp(Math.round(want), 0, this.leaves)
    const unsettled = this.settling !== 0
    if (unsettled) {
      this.settling *= still ? 0 : Math.exp(-5 * dt)
      if (Math.abs(this.settling) < 1e-4) this.settling = 0
    }
    if (still) {
      const moved = this.turn || want !== this.spread || unsettled ? 1 : 0
      this.turn = null
      this.spread = want
      return moved
    }
    if (!this.turn && want !== this.spread) {
      const ahead = want > this.spread
      const way = Math.abs(want - this.spread)
      // Two leaves go over one after the other; to a page farther off, a flight of them.
      const far = way > 2 ? want : this.spread + (ahead ? 1 : -1)
      // The pages it will come to are drawn first, one to a frame.
      const missing = [far * 2, far * 2 - 1].find((index) => !this.drawn(index))
      if (missing !== undefined) {
        this.page(missing)
        return 1
      }
      if (way > 2) this.makeFlight()
      this.turn = ahead
        ? { base: this.spread, far, tau: 0, ahead }
        : { base: far, far: this.spread, tau: 1, ahead }
    }
    const turn = this.turn
    if (!turn) return unsettled ? 1 : 0
    if (want >= turn.far) turn.ahead = true
    else if (want <= turn.base) turn.ahead = false
    const end = turn.ahead ? turn.far : turn.base
    // With more leaves waiting behind this one, each goes over briskly.
    const hurry = want === end ? 1 : 2.6
    const time = turn.far - turn.base > 1 ? FLIGHT_TIME : TURN_TIME
    turn.tau = clamp(turn.tau + ((turn.ahead ? 1 : -1) * dt * hurry) / time, 0, 1)
    if (turn.tau === (turn.ahead ? 1 : 0)) {
      this.spread = end
      this.turn = null
    }
    return 1
  }

  /** Put what is in the air down at once, on whichever side it is heading for. */
  land(want) {
    const { turn } = this
    if (!turn) return
    if (want >= turn.far) turn.ahead = true
    else if (want <= turn.base) turn.ahead = false
    this.spread = turn.ahead ? turn.far : turn.base
    this.turn = null
  }

  /**
   * Set the whole book for this frame.
   * @param alpha  the spine piece: PI/2 upright (shut) … 0 flat (open)
   * @param beta   the front board: PI folded over the pages … 0 flat on the table
   */
  pose(alpha, beta) {
    const { turn } = this
    const base = turn ? turn.base : this.spread
    const taus = turn ? this.taus(turn) : []
    const read = clamp(this.readSoFar() + this.settling, 0, 1)
    this.alpha = alpha
    this.beta = beta

    const air = taus.map((tau) => tau.toFixed(4)).join()
    const signature = [alpha.toFixed(4), beta.toFixed(4), read.toFixed(5), air].join("|")
    const moved = signature !== this.signature
    if (moved) {
      this.signature = signature
      this.shape(alpha, beta, read, taus)
    }

    // Which page shows where. While a leaf is in the air, the pile it left already
    // shows the page beneath it, and the pile it is crossing to still shows the old one.
    const tops = this.materials.tops
    let changed = false
    const set = (material, texture) => {
      if (material.map === texture) return
      const fresh = !material.map !== !texture
      material.map = texture
      if (fresh) material.needsUpdate = true
      changed = true
    }
    const count = taus.length
    const last = count - 1
    // The pages between the first leaf of a flight and the last only pass by.
    const front = (i) =>
      i === 0 ? this.page(base * 2) : this.passing(i === last ? turn.far * 2 - 2 : base * 2 + 2)
    const back = (i) => (i === last ? this.page(turn.far * 2 - 1) : this.passing(base * 2 + 1))
    if (turn) {
      const risen = taus.filter((tau) => tau > 0).length
      const landed = taus.filter((tau) => tau >= 1).length
      set(tops[0], risen === count ? this.page(turn.far * 2) : front(Math.max(risen, 0)))
      set(tops[1], landed ? back(landed - 1) : this.page(base * 2 - 1))
    } else {
      set(tops[0], this.page(base * 2))
      set(tops[1], this.page(base * 2 - 1))
    }
    this.flight.forEach(({ mesh, materials }, i) => {
      // A single leaf shows as long as it is turning; one of many only in the air.
      const flying = i < count && (count === 1 || (taus[i] > 0 && taus[i] < 1))
      if (mesh.visible !== flying) {
        mesh.visible = flying
        changed = true
      }
      if (!flying) return
      set(materials[0], front(i))
      set(materials[1], back(i))
    })
    return moved || changed
  }

  /** Work out every moving part. `taus` has how far over each leaf in the air is. */
  shape(alpha, beta, read, taus) {
    const { parts, dir, arcs } = this
    const n = SAMPLES
    const b = parts.board
    const thickness = lerp(parts.open, parts.closed, Math.sin(alpha))
    const span = thickness + b * 2 // the spine piece, hinge to hinge
    const ca = Math.cos(alpha)
    const sa = Math.sin(alpha)
    const cb = Math.cos(beta)
    const sb = Math.sin(beta)
    const j1x = -span / 2
    const j2x = j1x + span * ca
    const j2z = span * sa

    // The case.
    this.backBoard.position.set(dir * j1x, 0, 0)
    this.strip.position.set(dir * j1x, 0, 0)
    this.strip.rotation.y = -dir * alpha
    this.strip.scale.x = span / parts.t
    this.spineArc.scale.z = Math.max(0.02, sa)
    this.frontBoard.position.set(dir * j2x, 0, j2z)
    this.frontBoard.rotation.y = -dir * beta

    // The gutter: where the top leaves of both piles are sewn to the spine. Lying
    // open it stands level with the boards, so a single leaf runs flat onto its board.
    const unread = thickness * (1 - read)
    const off = STRIP + LIFT + Math.max(0, b - STRIP) * ca
    const gx = j1x + (b + unread) * ca - off * sa
    const gz = (b + unread) * sa + off * ca
    this.gutter = dir * gx

    // The unread pile lies on the back board, which never moves.
    const pileU = {
      rootX: j1x - STRIP * sa,
      rootZ: b,
      ux: -1,
      uz: 0,
      nx: 0,
      nz: 1,
      thickness: Math.max(THIN, unread),
    }
    pileU.rise = pileU.rootZ + pileU.thickness - gz
    // The read pile lies on the front board, and swings with it.
    const within = Math.sin(beta - alpha)
    const pileR = {
      rootX: j2x + STRIP * within * cb - b * sb,
      rootZ: j2z + STRIP * within * sb + b * cb,
      ux: cb,
      uz: sb,
      nx: -sb,
      nz: cb,
      thickness: Math.max(THIN, thickness * read),
    }
    pileR.rise = (pileR.rootX - gx) * pileR.nx + (pileR.rootZ - gz) * pileR.nz + pileR.thickness

    const y0 = parts.square
    const y1 = parts.h - parts.square
    const leafWidth = parts.leaf.w
    const profiles = [pileU, pileR].map((pile, which) => {
      const { theta, reach } = climb(pile.rise)
      const geometry = this.piles[which].geometry
      const position = geometry.attributes.position.array
      const normal = geometry.attributes.normal.array
      const uv = geometry.attributes.uv.array
      const color = geometry.attributes.color.array
      // On which side of the gutter this pile shows, as the reader sees it.
      const onLeft = (which === 0) === dir > 0
      const angles = new Float32Array(n + 1)
      const put = (vertex, x, y, z, nx, ny, nz, u, v, shade) => {
        position.set([dir * x, y, z], vertex * 3)
        normal.set([dir * nx, ny, nz], vertex * 3)
        uv.set([u, v], vertex * 2)
        color.set([shade, shade, shade], vertex * 3)
      }
      const head = (n + 1) * 2
      const tail = (n + 1) * 4
      const lines = pile.thickness * EDGE_K
      let x = gx
      let z = gz
      let bx = 0
      let bz = 0
      for (let i = 0; i <= n; i++) {
        const a = arcs[i]
        const angle = theta * Math.exp(-a / reach)
        angles[i] = angle
        if (i > 0) {
          const step = a - arcs[i - 1]
          const mid = theta * Math.exp(-(a - step / 2) / reach)
          const c = Math.cos(mid)
          const s = Math.sin(mid)
          x += step * (c * pile.ux + s * pile.nx)
          z += step * (c * pile.uz + s * pile.nz)
        }
        const c = Math.cos(angle)
        const s = Math.sin(angle)
        const nx = -s * pile.ux + c * pile.nx
        const nz = -s * pile.uz + c * pile.nz
        const u = onLeft ? 1 - a / leafWidth : a / leafWidth
        const shade = 1 - 0.34 * Math.exp(-a / 0.75)
        put(i * 2, x, y0, z, nx, 0, nz, u, 0, shade)
        put(i * 2 + 1, x, y1, z, nx, 0, nz, u, 1, shade)
        // The pile's head and tail: page edges between the bottom leaf and the top one.
        // Their normals lean toward the face of the pile, which lights them the way
        // light off the pages and the table would; the tail would otherwise lie in
        // the dark with nothing shining up at it.
        bx = pile.rootX + a * pile.ux
        bz = pile.rootZ + a * pile.uz
        const v = a / leafWidth
        const dim = 0.9 - 0.24 * Math.exp(-a / 0.75)
        const lx = pile.nx * 0.8
        const lz = pile.nz * 0.8
        put(head + i * 2, bx, y1, bz, lx, 0.6, lz, 0, v, dim)
        put(head + i * 2 + 1, x, y1, z, lx, 0.6, lz, lines, v, dim)
        put(tail + i * 2, bx, y0, bz, lx, -0.6, lz, 0, v, dim)
        put(tail + i * 2 + 1, x, y0, z, lx, -0.6, lz, lines, v, dim)
      }
      // The fore-edge, slanted because the top leaves have further to go round.
      const fore = (n + 1) * 6
      let ex = z - bz
      let ez = -(x - bx)
      const length = Math.hypot(ex, ez) || 1
      const outward = ex * pile.ux + ez * pile.uz < 0 ? -1 : 1
      ex = (ex / length) * outward
      ez = (ez / length) * outward
      if (length < 1e-4) {
        ex = pile.ux
        ez = pile.uz
      }
      put(fore, bx, y0, bz, ex, 0, ez, 0, 0, 1)
      put(fore + 1, x, y0, z, ex, 0, ez, lines, 0, 1)
      put(fore + 2, x, y1, z, ex, 0, ez, lines, 1, 1)
      put(fore + 3, bx, y1, bz, ex, 0, ez, 0, 1, 1)
      for (const name of ["position", "normal", "uv", "color"]) {
        geometry.attributes[name].needsUpdate = true
      }
      return { theta, reach, angles }
    })

    taus.forEach((tau, i) => {
      if (taus.length > 1 && (tau <= 0 || tau >= 1)) return
      this.shapeLeaf(this.flight[i].geometry, tau, { profiles, beta, gx, gz, y0, y1 })
    })
  }

  /**
   * The leaf in the air. Each point of it is somewhere between lying on the pile it
   * left and lying on the pile it is crossing to; its free edge leads and its root
   * trails, and the corner nearest the reader leads the rest, so it bows as it goes.
   */
  shapeLeaf(geometry, tau, { profiles, beta, gx, gz, y0, y1 }) {
    const { arcs, dir } = this
    const n = SAMPLES
    const leafWidth = this.parts.leaf.w
    const position = geometry.attributes.position.array
    const normal = geometry.attributes.normal.array
    const uv = geometry.attributes.uv.array
    const color = geometry.attributes.color.array
    const across = n + 1
    const back = across * (ROWS + 1)
    const slack = Math.max(LAG_ALONG, LAG_UP)
    const unreadLeft = dir > 0
    for (let j = 0; j <= ROWS; j++) {
      const up = j / ROWS
      const y = lerp(y0, y1, up)
      let x = gx
      let z = gz + 0.03
      let before = 0
      for (let i = 0; i <= n; i++) {
        const a = arcs[i]
        const along = a / leafWidth
        const direction = (at) => {
          const part = at / leafWidth
          const lag = LAG_ALONG * (1 - part) + LAG_UP * up * part
          const s = ease(clamp(tau * (1 + slack) - lag, 0, 1))
          const from = Math.PI - profiles[0].theta * Math.exp(-at / profiles[0].reach)
          const to = beta + profiles[1].theta * Math.exp(-at / profiles[1].reach)
          return lerp(from, to, s)
        }
        if (i > 0) {
          const step = a - before
          const mid = direction(a - step / 2)
          x += step * Math.cos(mid)
          z += step * Math.sin(mid)
        }
        before = a
        const phi = direction(a)
        const nx = Math.sin(phi)
        const nz = -Math.cos(phi)
        const shade = 1 - 0.2 * Math.exp(-a / 0.75)
        const front = j * across + i
        position.set([dir * x, y, z], front * 3)
        normal.set([dir * nx, 0, nz], front * 3)
        uv.set([unreadLeft ? 1 - along : along, up], front * 2)
        color.set([shade, shade, shade], front * 3)
        position.set([dir * x, y, z], (back + front) * 3)
        normal.set([-dir * nx, 0, -nz], (back + front) * 3)
        uv.set([unreadLeft ? along : 1 - along, up], (back + front) * 2)
        color.set([shade, shade, shade], (back + front) * 3)
      }
    }
    for (const name of ["position", "normal", "uv", "color"]) {
      geometry.attributes[name].needsUpdate = true
    }
  }

  /** How strongly the book's own ground shows: 0 on the shelf … 1 lying open. */
  setGround(amount) {
    this.materials.ground.opacity = 0.34 * amount
    this.materials.blob.opacity = 0.3 * amount
  }

  /** Half the width of the open book, boards and all. */
  halfWidth() {
    return this.parts.boardWidth + (this.parts.open + this.parts.board * 2) / 2
  }

  dispose() {
    for (const entry of this.textures.values()) this.release(entry.texture)
    this.textures.clear()
    this.release(this.blank)
    this.release(this.endpaper)
    this.blank = this.endpaper = null
    const materials = this.materials
    for (const material of [
      this.pileCaster,
      ...materials.tops,
      ...this.flight.flatMap((leaf) => leaf.materials),
      materials.edge,
      materials.endpaper,
      materials.ground,
      materials.blob,
    ]) {
      material.dispose()
    }
    this.group.traverse((object) => {
      const casting = object.material === this.casterMaterial || object.material === this.pileCaster
      if (object.isMesh && !casting) object.geometry.dispose()
    })
    this.group.removeFromParent()
  }
}
