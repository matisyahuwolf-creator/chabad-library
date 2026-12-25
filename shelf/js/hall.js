// The library itself: a domed hall with seven sides, one bay for each of the Rebbes.
//
// One side was modelled and lit beforehand (scripts/hall/) and is drawn seven times over.
// Lengths are metres. The first bay stands straight ahead, toward -z, and each one after
// it to the right of the one before.
import * as THREE from "./three.js"
import { clamp, damp, lerp } from "./util.js"
import { KINDS, SIDES, TURN, cook, soften, surface } from "./hallmaterials.js"

/** Numbers packed into text by scripts/hall/. */
export const decode = (text, Type) => {
  const raw = atob(text)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return new Type(bytes.buffer)
}

/** A picture of light, as scripts/hall/pack.py wrote it. */
export async function picture(url, grey) {
  const reply = await fetch(url)
  if (!reply.ok) throw new Error(`${url}: ${reply.status}`)
  const bitmap = await createImageBitmap(await reply.blob(), {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  })
  const texture = new THREE.Texture(bitmap)
  if (grey) texture.format = THREE.RedFormat
  texture.flipY = false
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** Turn a point in a side's own frame (x across, y up, z = minus the distance out) to the room's. */
function toRoom(side, x, y, z, out = new THREE.Vector3()) {
  const c = Math.cos(side * TURN)
  const s = Math.sin(side * TURN)
  return out.set(x * c + z * s, y, -x * s + z * c)
}

/**
 * A soft glow in the air round every lamp: [x, y, z, size, strength] each. `glow` is how
 * brightly the lamps burn.
 */
export function halos(list, glow) {
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  )
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const where = new Float32Array(list.flatMap((lamp) => lamp.slice(0, 3)))
  const look = new Float32Array(list.flatMap((lamp) => lamp.slice(3, 5)))
  geometry.instanceCount = list.length
  geometry.setAttribute("at", new THREE.InstancedBufferAttribute(where, 3))
  geometry.setAttribute("look", new THREE.InstancedBufferAttribute(look, 2))
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      name: "halos",
      uniforms: { glow },
      vertexShader: /* glsl */ `
        attribute vec3 at;
        attribute vec2 look;
        varying vec2 vAt;
        varying float vStrength;
        void main() {
          vAt = position.xy;
          vec4 middle = modelViewMatrix * vec4(at, 1.0);
          float far = -middle.z;
          vStrength = look.y * smoothstep(0.25, 1.6, far);
          // Lifted toward the eye, so that what holds the lamp does not cut the glow.
          middle.xyz *= 1.0 - min(0.4, 0.12 / max(far, 0.1));
          gl_Position = projectionMatrix * (middle + vec4(position.xy * look.x, 0.0, 0.0));
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 glow;
        varying vec2 vAt;
        varying float vStrength;
        void main() {
          float r = length(vAt);
          float fade = max(0.0, 1.0 - r);
          float round = fade * fade * (0.10 + 0.55 * exp(-r * 7.0));
          vec3 colour = vec3(1.0, 0.62, 0.30) * glow * round * vStrength * 0.34;
          gl_FragColor = vec4(colour, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.a = 1.0;
        }`,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcColorFactor,
      depthWrite: false,
      transparent: true,
    }),
  )
  mesh.name = "halos"
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  mesh.renderOrder = 10
  return mesh
}

/** The way to the sun: high, and a little to the left as one comes in, clear of the galleries. */
const SUN = new THREE.Vector3(0.62, 4.74, 0.78).normalize().toArray()

export class Hall {
  constructor(renderer) {
    this.renderer = renderer
    this.turn = TURN
    this.scene = new THREE.Scene()
    this.scene.matrixAutoUpdate = false
    // The hall and all that stands in it. From inside a room it is mostly out of sight.
    this.house = new THREE.Group()
    this.house.matrixAutoUpdate = false
    this.scene.add(this.house)
    this.day = 1 // how much of the light is day
    this.dayGoal = 1
    this.time = 0
    const value = (v) => ({ value: v })
    this.shared = {
      dayMap: value(null),
      dayBroad: value(null),
      lampMap: value(null),
      lampBroad: value(null),
      mapPeak: value(new THREE.Vector2(1, 1)),
      sun: value(new THREE.Vector4(...SUN, 0)),
      dayLight: value(new THREE.Vector3()),
      lampLight: value(new THREE.Vector3()),
      dayRoom: value(null),
      lampRoom: value(null),
      roomLight: value(new THREE.Vector4(0, 0, 1, 0)),
      time: value(0),
      stoneMap: value(null),
      woodMap: value(null),
      clothMap: value(null),
      sides: value(Array.from({ length: SIDES }, () => new THREE.Vector3(0.2, 0.05, 0.05))),
      dusk: value(new THREE.Vector4()),
      doors: value(Array.from({ length: SIDES }, () => new THREE.Vector3())),
      doorway: value(new THREE.Vector4()),
      doorLight: value(new THREE.Vector3()),
    }
  }

  /** Fetch the hall and its light. `progress` is told how far along it is, from 0 to 1. */
  async load(base, progress = () => {}) {
    let done = 0
    const step = (value) => {
      progress(++done / 6)
      return value
    }
    const maps = { dayMap: "day", dayBroad: "day-broad", lampMap: "lamp", lampBroad: "lamp-broad" }
    const [data] = await Promise.all([
      fetch(`${base}hall.json`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`hall.json: ${r.status}`))))
        .then(step),
      ...Object.entries(maps).map(async ([name, file]) => {
        this.shared[name].value = step(await picture(`${base}${file}.webp`, name.endsWith("Map")))
      }),
    ])
    this.data = data
    this.shared.mapPeak.value.set(data.light.day, data.light.lamp)
    for (const name of ["stone", "wood", "cloth"]) {
      this.shared[`${name}Map`].value = cook(this.renderer, name).texture
    }
    this.build(data)
    step()
  }

  build(data) {
    const sideOf = new THREE.InstancedBufferAttribute(new Float32Array([0, 1, 2, 3, 4, 5, 6]), 1)
    for (const part of data.materials) {
      const geometry = new THREE.InstancedBufferGeometry()
      geometry.instanceCount = SIDES
      const position = decode(part.position, Float32Array)
      const normal = decode(part.normal, Int8Array)
      // The model has z up and y going out from the middle; here y is up and -z goes out.
      const placed = new Float32Array(position.length)
      const facing = new Float32Array(position.length)
      for (let i = 0; i < position.length; i += 3) {
        placed[i] = position[i]
        placed[i + 1] = position[i + 2]
        placed[i + 2] = -position[i + 1]
        facing[i] = normal[i] / 127
        facing[i + 1] = normal[i + 2] / 127
        facing[i + 2] = -normal[i + 1] / 127
      }
      geometry.setAttribute("position", new THREE.BufferAttribute(placed, 3))
      geometry.setAttribute("normal", new THREE.BufferAttribute(facing, 3))
      geometry.setAttribute("uv", new THREE.BufferAttribute(decode(part.uv, Float32Array), 2))
      geometry.setAttribute(
        "light",
        new THREE.BufferAttribute(decode(part.light, Int16Array), 2, true),
      )
      geometry.setAttribute(
        "tint",
        new THREE.BufferAttribute(decode(part.tint, Uint8Array), 4, true),
      )
      geometry.setAttribute("side", sideOf)
      if (part.leaf) {
        const leaf = new THREE.BufferAttribute(decode(part.leaf, Uint8Array), 1)
        geometry.setAttribute("leaf", leaf)
      }
      geometry.setIndex(
        new THREE.BufferAttribute(decode(part.index, part.wide ? Uint32Array : Uint16Array), 1),
      )
      const kind = KINDS.includes(part.name) ? part.name : "stone"
      const mesh = new THREE.Mesh(geometry, surface(kind, this.shared, Boolean(part.leaf)))
      mesh.name = kind
      mesh.frustumCulled = false
      mesh.matrixAutoUpdate = false
      this.house.add(mesh)
    }
    const all = []
    const p = new THREE.Vector3()
    for (let side = 0; side < SIDES; side++) {
      for (const [x, y, z, size, strength] of data.halos) {
        toRoom(side, x, z, -y, p)
        all.push([p.x, p.y, p.z, size, strength])
      }
    }
    this.halos = halos(all, this.shared.lampLight)
    this.house.add(this.halos)
  }

  /** The colour each bay is furnished in. */
  setSideColours(list) {
    list.forEach((rgb, i) => {
      const c = new THREE.Color().setRGB(
        rgb[0] / 255,
        rgb[1] / 255,
        rgb[2] / 255,
        THREE.SRGBColorSpace,
      )
      this.shared.sides.value[i].set(c.r, c.g, c.b)
    })
  }

  /** Mix the two lights: 1 is a bright day, 0 is an evening by lamplight. */
  setDay(day) {
    this.day = day
    const s = this.shared
    const sun = lerp(0.045, 1, day) * 27
    const lamps = lerp(1, 0.5, day) * 5.4
    s.dayLight.value
      .set(lerp(0.62, 1, day), lerp(0.8, 1, day), lerp(1.25, 1, day))
      .multiplyScalar(sun)
    s.lampLight.value.setScalar(lamps)
    s.sun.value.w = 3.4 * clamp((day - 0.35) / 0.65, 0, 1) ** 2
    s.dusk.value.set(0.012, 0.022, 0.055, day).multiplyScalar(1 - day)
    s.dusk.value.w = day
    // The reflections were taken with each light at full strength on its own.
    s.roomLight.value.set(sun / 27, 1 / 5.4, lerp(0.34, 0.5, day), 0)
  }

  /** How much light falls at a place on the light map just now: red, green and blue. */
  lightAt(u, v) {
    const { shared } = this
    const peak = shared.mapPeak.value
    const light = [0, 0, 0]
    const add = (map, broad, most, strength) => {
      const [r, g, b] = this.texel(broad.value.image, u, v)
      const [fine] = this.texel(map.value.image, u, v)
      const hue = [g, Math.max(0, 1 - g - b), b]
      const bright = hue[0] * 0.2126 + hue[1] * 0.7152 + hue[2] * 0.0722
      const level = (r ** 4 * fine ** 3 * most) / Math.max(bright, 1e-3)
      light[0] += hue[0] * level * strength.x
      light[1] += hue[1] * level * strength.y
      light[2] += hue[2] * level * strength.z
    }
    add(shared.dayMap, shared.dayBroad, peak.x, shared.dayLight.value)
    add(shared.lampMap, shared.lampBroad, peak.y, shared.lampLight.value)
    return light
  }

  /** One texel of a picture, from 0 to 1. */
  texel(image, u, v) {
    if (!this.probe) {
      const canvas = document.createElement("canvas")
      canvas.width = canvas.height = 1
      this.probe = canvas.getContext("2d", { willReadFrequently: true })
    }
    const x = clamp(Math.floor(u * image.width), 0, image.width - 1)
    const y = clamp(Math.floor(v * image.height), 0, image.height - 1)
    this.probe.drawImage(image, x, y, 1, 1, 0, 0, 1, 1)
    const { data } = this.probe.getImageData(0, 0, 1, 1)
    return [data[0] / 255, data[1] / 255, data[2] / 255]
  }

  /** Take the picture that brass and polished floors reflect, once for each light. */
  takeReflections() {
    const { renderer, shared } = this
    const blank = new THREE.WebGLCubeRenderTarget(2, { type: THREE.HalfFloatType })
    const shots = {}
    const halos = this.halos.visible
    this.halos.visible = false
    for (const mode of ["day", "lamp"]) {
      const target = new THREE.WebGLCubeRenderTarget(256, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
      })
      shared.dayRoom.value = blank.texture
      shared.lampRoom.value = blank.texture
      shared.roomLight.value.set(0, 0, 1, 0)
      shared.dayLight.value.setScalar(mode === "day" ? 27 : 0)
      shared.lampLight.value.setScalar(mode === "lamp" ? 5.4 : 0)
      shared.dusk.value.set(0, 0, 0, 1)
      shared.sun.value.w = 0
      const eye = new THREE.CubeCamera(0.1, 60, target)
      eye.position.set(0, 2.4, 0)
      this.scene.add(eye)
      eye.update(renderer, this.scene)
      this.scene.remove(eye)
      shots[mode] = soften(renderer, target, 128)
    }
    shared.dayRoom.value = shots.day.texture
    shared.lampRoom.value = shots.lamp.texture
    this.halos.visible = halos
    blank.dispose()
    this.setDay(this.day)
  }

  update(dt) {
    this.time += dt
    this.shared.time.value = this.time
    if (Math.abs(this.day - this.dayGoal) > 0.0005) {
      this.setDay(damp(this.day, this.dayGoal, 1.6, dt))
    } else if (this.day !== this.dayGoal) this.setDay(this.dayGoal)
  }
}
