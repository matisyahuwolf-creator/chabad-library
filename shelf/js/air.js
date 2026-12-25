// Two small things that make the hall feel alive: the ring on the floor that shows where a
// step would lead, and the dust that floats in the light.
import * as THREE from "./three.js"
import { COMMON, HAZE } from "./hallmaterials.js"
import { damp, seededRandom } from "./util.js"

const RING = 0.34 // metres from its middle to its rim
const HALF = 0.62

export class Marker {
  constructor(hall) {
    this.uniforms = {
      level: { value: 0 },
      going: { value: 0 },
      dusk: hall.shared.dusk,
    }
    this.goal = 0
    this.goingGoal = 0
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF * 2, HALF * 2).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        name: "marker",
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `
          varying vec2 vAt;
          void main() {
            vAt = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float level;
          uniform float going;
          uniform vec4 dusk;
          varying vec2 vAt;
          void main() {
            float r = length(vAt);
            float soft = max(fwidth(r), 1e-4);
            float size = ${RING.toFixed(2)} * mix(1.0, 0.52, going);
            float rim = 1.0 - smoothstep(0.009, 0.009 + soft * 1.4, abs(r - size));
            float middle = 1.0 - smoothstep(0.03, 0.03 + soft * 1.4, r);
            float glow = exp(-abs(r - size) * 26.0) * 0.32 + exp(-r * 9.0) * 0.14;
            vec3 gold = mix(vec3(1.0, 0.83, 0.52), vec3(0.62, 0.41, 0.12), dusk.w);
            float ink = max(max(rim, middle * 0.85), glow) * level;
            gl_FragColor = vec4(gold, ink * 0.94);
          }`,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    )
    this.mesh.name = "marker"
    this.mesh.renderOrder = 6
    this.mesh.visible = false
    hall.scene.add(this.mesh)
  }

  /** Lie at a place on the floor, or go out when there is none. */
  at(place) {
    this.goal = place ? 1 : 0
    if (!place || this.goingGoal) return
    this.put(place)
  }

  /** The visitor is on the way to a place. */
  go(place) {
    this.put(place)
    this.goal = this.goingGoal = 1
  }

  /** And has arrived, or thought better of it. */
  done() {
    if (this.goingGoal) this.goal = 0
    this.goingGoal = 0
  }

  put([x, z]) {
    this.mesh.position.set(x, 0.012, z)
    this.mesh.updateMatrix()
    this.mesh.updateMatrixWorld(true)
    this.placed = true
  }

  /** Whether anything changed. */
  update(dt) {
    const { level, going } = this.uniforms
    const before = level.value + going.value
    level.value = damp(level.value, this.goal, this.goal ? 16 : 7, dt)
    going.value = damp(going.value, this.goingGoal, 11, dt)
    if (Math.abs(level.value - this.goal) < 0.004) level.value = this.goal
    if (Math.abs(going.value - this.goingGoal) < 0.004) going.value = this.goingGoal
    this.mesh.visible = level.value > 0
    const { placed } = this
    this.placed = false
    return placed || Math.abs(level.value + going.value - before) > 1e-5
  }
}

/** Specks of dust, seen where light falls on them. */
export class Motes {
  constructor(hall, count = 420) {
    const rand = seededRandom(0x70a7)
    const home = new Float32Array(count * 3)
    const own = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const r = 7.6 * Math.sqrt(rand())
      const a = rand() * Math.PI * 2
      home.set([Math.cos(a) * r, 0.2 + rand() ** 1.5 * 9, Math.sin(a) * r], i * 3)
      own.set([rand(), rand(), rand(), 0.5 + rand() ** 3 * 1.4], i * 4)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute("position", new THREE.BufferAttribute(home, 3))
    geometry.setAttribute("own", new THREE.BufferAttribute(own, 4))
    this.drift = { value: 0 }
    this.speed = 0
    this.points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        name: "motes",
        uniforms: { ...hall.shared, drift: this.drift, high: { value: 900 } },
        vertexShader: /* glsl */ `
          ${COMMON}
          ${HAZE}
          attribute vec4 own;
          uniform float drift;
          uniform float high;
          varying vec3 vColour;
          void main() {
            float t = drift;
            vec3 p = position;
            p += 0.34 * vec3(
              sin(t * (0.21 + own.x * 0.2) + own.y * 40.0),
              sin(t * (0.17 + own.y * 0.2) + own.z * 40.0) * 0.7,
              sin(t * (0.19 + own.z * 0.2) + own.x * 40.0));
            p.y = 0.15 + mod(p.y - 0.15 - t * (0.012 + own.z * 0.02), 9.2);
            vec4 seen = viewMatrix * vec4(p, 1.0);
            float far = -seen.z;
            gl_Position = projectionMatrix * seen;
            float size = own.w * 0.0052 * high * projectionMatrix[1][1] * 0.5 / max(far, 0.2);
            // One too small to draw is drawn fainter instead.
            gl_PointSize = clamp(size, 1.6, 9.0);
            float dim = min(1.0, size / 1.6);
            float near = smoothstep(0.5, 1.5, far) * smoothstep(13.0, 6.0, far);
            float bright = sun.w > 0.0 ? sunned(p) * sun.w * 0.5 : 0.0;
            vec3 light = SUNSHINE * bright + lampLight * vec3(0.030, 0.019, 0.010) + dayLight * 0.0011;
            vColour = light * dim * dim * near * (0.55 + 0.45 * sin(t * (0.6 + own.x) + own.y * 30.0));
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vColour;
          void main() {
            vec2 q = gl_PointCoord * 2.0 - 1.0;
            float a = max(0.0, 1.0 - dot(q, q));
            gl_FragColor = vec4(vColour * a * a, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcColorFactor,
        depthWrite: false,
        transparent: true,
      }),
    )
    this.points.name = "motes"
    this.points.frustumCulled = false
    this.points.matrixAutoUpdate = false
    this.points.renderOrder = 9
    hall.scene.add(this.points)
  }

  /** `high` is how many pixels high the picture is. `floating` lets the dust drift. */
  update(dt, floating) {
    this.speed = damp(this.speed, floating ? 1 : 0, 1.1, dt)
    if (!floating && this.speed < 0.02) this.speed = 0
    this.drift.value += this.speed * dt
    return this.speed > 0
  }

  resize(high) {
    this.points.material.uniforms.high.value = high
  }
}
