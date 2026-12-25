// What the hall is made of: stone, walnut, marble, brass, glass and cloth, as shaders.
//
// The light in the hall was worked out beforehand (scripts/hall/) for the hall by day and
// the hall by lamplight. Every surface here is its own colour times a mixture of the two,
// and what shines also reflects the hall itself, from a picture of it taken all round at
// each of the two lights.
import * as THREE from "./three.js"

export const SIDES = 7
export const TURN = (-2 * Math.PI) / SIDES // each side stands to the right of the one before
export const KINDS = [
  "stone",
  "wood",
  "floor",
  "brass",
  "sky",
  "lamp",
  "rug",
  "coffer",
  "leather",
  "paper",
]

// ------------------------------------------------------------------- textures

const NOISE = /* glsl */ `
uvec2 mixBits(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u;
  v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u;
  v.y += v.x * 1664525u;
  return v ^ (v >> 16u);
}
float dice(vec2 p) {
  return float(mixBits(uvec2(ivec2(p) + 4096)).x) / 4294967295.0;
}
// Value noise that repeats after "per" cells, so a texture made of it has no seam.
float soft(vec2 p, vec2 per) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dice(mod(i, per));
  float b = dice(mod(i + vec2(1.0, 0.0), per));
  float c = dice(mod(i + vec2(0.0, 1.0), per));
  float d = dice(mod(i + vec2(1.0, 1.0), per));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float cloud(vec2 p, vec2 per, int octaves) {
  float sum = 0.0;
  float share = 0.5;
  float whole = 0.0;
  for (int k = 0; k < 8; k++) {
    if (k >= octaves) break;
    sum += share * soft(p + float(k) * 17.0, per);
    whole += share;
    p *= 2.0;
    per *= 2.0;
    share *= 0.5;
  }
  return sum / whole;
}
float vein(vec2 p, vec2 per, float sharp) {
  vec2 bend = vec2(cloud(p, per, 4), cloud(p + 31.0, per, 4)) - 0.5;
  float n = cloud(p + bend * 1.9, per, 5);
  return pow(1.0 - abs(2.0 * n - 1.0), sharp);
}
`

const RECIPES = {
  // clouds, fine veins, speckle, broad veins
  stone: /* glsl */ `
    vec4 make(vec2 uv) {
      float clouds = cloud(uv * 4.0, vec2(4.0), 6);
      float fine = vein(uv * 6.0, vec2(6.0), 26.0) * smoothstep(0.35, 0.75, cloud(uv * 5.0 + 9.0, vec2(5.0), 3));
      float broad = vein(uv * 2.0, vec2(2.0), 16.0);
      float speck = 0.5 * soft(uv * 220.0, vec2(220.0)) + 0.5 * soft(uv * 480.0, vec2(480.0));
      return vec4(smoothstep(0.2, 0.8, clouds), fine, speck, broad);
    }`,
  // the figure of the wood, its pores, its streaks, and how the board darkens
  wood: /* glsl */ `
    vec4 make(vec2 uv) {
      float bend = cloud(vec2(uv.x * 2.0, uv.y * 3.0), vec2(2.0, 3.0), 4);
      float ring = 0.5 + 0.5 * sin(6.2831853 * (uv.y * 5.0 + bend * 2.6));
      ring = mix(ring, cloud(vec2(uv.x * 3.0, uv.y * 40.0), vec2(3.0, 40.0), 3), 0.45);
      float pores = smoothstep(0.66, 0.86, soft(vec2(uv.x * 26.0, uv.y * 420.0), vec2(26.0, 420.0)));
      pores *= smoothstep(0.3, 0.6, cloud(vec2(uv.x * 6.0, uv.y * 60.0), vec2(6.0, 60.0), 2));
      float streak = cloud(vec2(uv.x * 2.0, uv.y * 110.0), vec2(2.0, 110.0), 3);
      float shade = cloud(uv * vec2(2.0, 4.0) + 5.0, vec2(2.0, 4.0), 3);
      return vec4(ring, pores, streak, shade);
    }`,
  // the pebble of leather, a weave, blotches, and wear
  cloth: /* glsl */ `
    vec4 make(vec2 uv) {
      float best = 9.0;
      float next = 9.0;
      vec2 p = uv * 90.0;
      vec2 cell = floor(p);
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec2 at = cell + vec2(float(x), float(y));
          uvec2 r = mixBits(uvec2(ivec2(mod(at, 90.0)) + 77));
          vec2 spot = at + vec2(float(r.x), float(r.y)) / 4294967295.0;
          float d = distance(p, spot);
          if (d < best) { next = best; best = d; } else if (d < next) { next = d; }
        }
      }
      float pebble = smoothstep(0.02, 0.5, next - best);
      float weave = 0.5 + 0.25 * sin(uv.x * 6.2831853 * 160.0) + 0.25 * sin(uv.y * 6.2831853 * 160.0);
      float blotch = cloud(uv * 5.0, vec2(5.0), 5);
      float wear = cloud(uv * 14.0 + 3.0, vec2(14.0), 4);
      return vec4(pebble, weave, blotch, wear);
    }`,
}

/** Draw a repeating texture with the graphics card, once, when the hall is built. */
export function cook(renderer, name, size = 1024) {
  const target = new THREE.WebGLRenderTarget(size, size, {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    depthBuffer: false,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  })
  const material = new THREE.ShaderMaterial({
    vertexShader:
      "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `varying vec2 at;\n${NOISE}\n${RECIPES[name]}\nvoid main() { gl_FragColor = clamp(make(at), 0.0, 1.0); }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  sheet.frustumCulled = false
  const scene = new THREE.Scene().add(sheet)
  const before = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.render(scene, new THREE.Camera())
  renderer.setRenderTarget(before)
  sheet.geometry.dispose()
  material.dispose()
  return target
}

/**
 * A picture taken all round, made soft: every direction a mean of what lies about it, so that
 * a lamp in a polished floor is a round glow. Blurred by a smaller picture alone it would be
 * a square one. The picture itself is thrown away.
 */
export function soften(renderer, picture, size) {
  const target = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  })
  const material = new THREE.ShaderMaterial({
    uniforms: { picture: { value: picture.texture }, face: { value: 0 } },
    vertexShader:
      "varying vec2 at; void main() { at = uv * 2.0 - 1.0; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform samplerCube picture;
      uniform int face;
      varying vec2 at;
      void main() {
        vec3 ray =
          face == 0 ? vec3(1.0, -at.y, -at.x) :
          face == 1 ? vec3(-1.0, -at.y, at.x) :
          face == 2 ? vec3(at.x, 1.0, at.y) :
          face == 3 ? vec3(at.x, -1.0, -at.y) :
          face == 4 ? vec3(at.x, -at.y, 1.0) : vec3(-at.x, -at.y, -1.0);
        ray = normalize(ray);
        vec3 a = normalize(cross(ray, abs(ray.y) < 0.7 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
        vec3 b = cross(ray, a);
        vec4 sum = vec4(0.0);
        for (int i = 0; i < 48; i++) {
          float r = sqrt((float(i) + 0.5) / 48.0);
          float w = float(i) * 2.39996;
          vec3 way = ray + (a * cos(w) + b * sin(w)) * r * 0.085;
          sum += vec4(min(textureLod(picture, way, 2.0).rgb, vec3(24.0)), 1.0) * exp(-4.0 * r * r);
        }
        gl_FragColor = vec4(sum.rgb / sum.w, 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  sheet.frustumCulled = false
  const scene = new THREE.Scene().add(sheet)
  const camera = new THREE.Camera()
  const before = renderer.getRenderTarget()
  for (let face = 0; face < 6; face++) {
    material.uniforms.face.value = face
    target.texture.generateMipmaps = face === 5
    renderer.setRenderTarget(target, face)
    renderer.render(scene, camera)
  }
  renderer.setRenderTarget(before)
  sheet.geometry.dispose()
  material.dispose()
  picture.dispose()
  return target
}

// -------------------------------------------------------------------- shading

/**
 * The Rebbe's own case on every side is a door. It sinks back into the wall and slides away to
 * the left; what stands in it goes with it.
 */
export const DOORS = /* glsl */ `
uniform vec3 doors[${SIDES}]; // of each door: how far it has sunk, how far it has slid, what light leaks round it
vec3 withDoor(vec3 p, float which) {
  vec3 door = doors[int(which + 0.5)];
  return vec3(p.x - door.y, p.y, p.z - door.x);
}
/** It is darker back in the wall than where its light was worked out. */
float sunk(float which) { return 1.0 - 0.72 * smoothstep(0.0, 0.46, doors[int(which + 0.5)].x); }
`

/** How light is read and mirrored, in the hall and in the rooms behind it. */
export const LIGHT = /* glsl */ `
uniform sampler2D dayMap;
uniform sampler2D dayBroad;
uniform sampler2D lampMap;
uniform sampler2D lampBroad;
uniform vec2 mapPeak; // how bright each map is at its brightest
uniform vec3 dayLight;
uniform vec3 lampLight;
uniform vec4 sun; // the way to the sun, and how strongly it shines in
uniform samplerCube dayRoom;
uniform samplerCube lampRoom;
uniform vec4 roomLight; // how strong each reflection is (the second one under lampLight), then what is well lit
uniform float time;
const vec3 GOLD = vec3(0.92, 0.66, 0.31);

float bright(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
/** Put a light together from its two pictures, as scripts/hall/pack.py took it apart. */
vec3 rebuilt(sampler2D broad, sampler2D fine, vec2 at) {
  vec3 b = texture2D(broad, at).rgb;
  float f = texture2D(fine, at).r;
  float most = b.r * b.r;
  vec3 hue = vec3(b.g, 1.0 - b.g - b.b, b.b);
  return hue * (most * most * f * f * f / bright(hue));
}
vec3 lit(vec2 at) {
  return rebuilt(dayBroad, dayMap, at) * mapPeak.x * dayLight + rebuilt(lampBroad, lampMap, at) * mapPeak.y * lampLight;
}
/** How open to the hall a place is, judged by how much light reaches it. */
float open(vec3 light) { return clamp(bright(light) / roomLight.z, 0.0, 1.0); }
vec3 mirrored(vec3 ray, float blur) {
  vec3 seen = vec3(0.0);
  if (roomLight.x > 0.0) seen += textureLod(dayRoom, ray, blur).rgb * roomLight.x;
  if (roomLight.y > 0.0) seen += textureLod(lampRoom, ray, blur).rgb * lampLight * roomLight.y;
  return seen;
}
/** How much a surface mirrors: the least, seen straight on, and the most, along it. */
float fresnel(float facing, float least, float most) {
  float f = 1.0 - clamp(facing, 0.0, 1.0);
  float g = f * f;
  return least + (most - least) * g * g * f;
}
`

/** Used by everything that stands in the hall: the sides, the light and the reflections. */
export const COMMON = /* glsl */ `
#define TURN ${TURN.toFixed(9)}
${LIGHT}
/** Whether a look from out in the bays or the galleries goes back into the hall: 0 to 1. */
float inward(vec3 from, vec3 ray) {
  float out_ = length(from.xz);
  return 1.0 - smoothstep(-0.35, 0.2, dot(ray.xz, from.xz) / max(out_, 0.01)) * smoothstep(7.8, 9.2, out_);
}
/** The same, seen from a place near the edge of the room and not from its middle. */
vec3 mirroredFrom(vec3 from, vec3 ray, float blur) {
  vec2 p = from.xz;
  vec2 d = ray.xz;
  float a = max(dot(d, d), 1e-5);
  float b = dot(p, d);
  float c = dot(p, p) - 79.0;
  float far = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
  vec3 hit = from + ray * far;
  hit.y = min(hit.y, 21.0);
  vec3 seen = mirrored(normalize(hit - vec3(0.0, 2.4, 0.0)), blur);
  // A lamp glows in the stone; it does not dazzle there.
  return seen / (1.0 + 0.4 * max(bright(seen) - 0.5, 0.0));
}
`

/** The middle of the glass eye in the dome, and half the width of its opening. */
const EYE = [23.7, 1.5]

export const HAZE = /* glsl */ `
const vec3 SUNSHINE = vec3(1.0, 0.86, 0.66);
/** How much of the sun's disc is seen through the glass eye from a place in the hall. */
float sunned(vec3 world) {
  float up = ${EYE[0].toFixed(2)} - world.y;
  vec2 q = world.xz + sun.xz * (up / sun.y);
  float out_ = -9.0;
  for (int k = 0; k < ${SIDES}; k++) {
    float a = float(k) * TURN;
    out_ = max(out_, dot(q, vec2(-sin(a), -cos(a))));
  }
  float soften = up / sun.y * 0.0052 + 0.012;
  return smoothstep(soften, -soften, out_ - ${EYE[1].toFixed(2)});
}
/** The dust the sunbeam lights up between the eye and what is seen. */
float beam(vec3 world) {
  vec3 way = world - cameraPosition;
  vec3 from = cameraPosition - vec3(0.0, ${EYE[0].toFixed(2)}, 0.0);
  vec3 c = from - sun.xyz * dot(from, sun.xyz);
  vec3 d = way - sun.xyz * dot(way, sun.xyz);
  const float R = 1.9;
  float A = dot(d, d);
  float B = dot(c, d);
  float C = dot(c, c);
  float inside = B * B - A * (C - R);
  if (inside <= 0.0 || A < 1e-6) return 0.0;
  float half_ = sqrt(inside);
  float t0 = clamp((-B - half_) / A, 0.0, 1.0);
  float t1 = clamp((-B + half_) / A, 0.0, 1.0);
  // Thickest along the middle of the beam and thinning to nothing at its edge.
  float sum = (t1 - t0) - (C * (t1 - t0) + B * (t1 * t1 - t0 * t0) + A * (t1 * t1 * t1 - t0 * t0 * t0) / 3.0) / R;
  float toward = 0.5 + 0.5 * dot(normalize(way), sun.xyz);
  return max(sum, 0.0) * length(way) * (0.55 + 0.9 * toward * toward);
}
vec3 hazy(vec3 colour, vec3 world) {
  float far = distance(world, cameraPosition);
  vec3 air = dayLight * vec3(0.0066, 0.0073, 0.0079) + lampLight * vec3(0.0337, 0.0219, 0.0124);
  colour = mix(colour, air, 1.0 - exp(-far * 0.011));
  if (sun.w > 0.0) colour += SUNSHINE * (sun.w * 0.021 * beam(world));
  return colour;
}
`

export const FINISH = /* glsl */ `
  gl_FragColor = vec4(hazy(colour, vWorld), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`

// `centroid`: along the edge of a part, where the middle of a pixel lies beside it, the light
// must still be read within the part. Just outside lies the light of some other place.
const VERTEX = /* glsl */ `
attribute float side;
attribute vec2 light;
attribute vec4 tint;
#ifdef LEAF
attribute float leaf; // 1 for what belongs to the door
#endif
varying vec3 vWorld;
varying vec3 vPlace;
varying vec3 vNormal2;
varying vec2 vUv2;
centroid varying vec2 vLight;
varying vec4 vTint;
varying float vSide;
varying float vSunk;
void main() {
  float c = cos(side * TURN);
  float s = sin(side * TURN);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vPlace = position;
  // A hair wider than it is, so that no gap shows where two sides meet.
  vec3 p = vec3(position.x * 1.0004, position.yz);
  vSunk = 1.0;
#ifdef LEAF
  if (leaf > 0.5) {
    p = withDoor(p, side);
    vSunk = sunk(side);
  }
#endif
  vWorld = turn * p;
  vNormal2 = turn * normal;
  vUv2 = uv;
  vLight = light;
  vTint = vec4(tint.rgb * 2.0, tint.a);
  vSide = side;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`

/** Lines that stay sharp at any distance, dice, and the figure of walnut. */
export const HELPERS = /* glsl */ `
uniform sampler2D stoneMap;
uniform sampler2D woodMap;
uniform sampler2D clothMap;
/** One across a line of half-width w at d = 0, and never thinner than a pixel. */
float line(float d, float w) {
  float soften = fwidth(d);
  return (1.0 - smoothstep(w - soften * 0.5, w + soften * 0.75, abs(d))) * min(1.0, 2.0 * w / max(soften, 1e-5));
}
float past(float d) {
  float soften = max(fwidth(d), 1e-5);
  return smoothstep(-soften * 0.6, soften * 0.6, d);
}
float dice1(float n) { return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
vec3 walnut(vec2 at, vec3 tint) {
  vec4 t = texture2D(woodMap, at * vec2(0.55, 1.35));
  vec3 c = mix(vec3(0.105, 0.047, 0.021), vec3(0.245, 0.122, 0.058), t.r * 0.62 + t.b * 0.38);
  c *= 0.72 + 0.5 * t.a;
  c *= 1.0 - 0.45 * t.g;
  return c * tint;
}
`

const FRAGMENT_HEAD = /* glsl */ `
uniform vec3 sides[${SIDES}];
uniform vec4 dusk; // the colour of the sky at night, and how much of it is day
varying vec3 vWorld;
varying vec3 vPlace;
varying vec3 vNormal2;
varying vec2 vUv2;
centroid varying vec2 vLight;
varying vec4 vTint;
varying float vSide;
varying float vSunk;
uniform vec4 doorway; // the side whose door is open, its opening from and to, and how open it is
uniform vec3 doorLight; // what shines out of it
const float TAN = ${Math.tan(Math.PI / SIDES).toFixed(9)};

${HELPERS}
/** The light that falls out of an open door on a place in its bay: that of a bright rectangle. */
vec3 spilled(vec3 n) {
  if (doorway.w <= 0.0 || abs(vSide - doorway.x) > 0.5) return vec3(0.0);
  float c = cos(vSide * TURN);
  float s = sin(vSide * TURN);
  vec3 p = vec3(c * vWorld.x - s * vWorld.z, vWorld.y, s * vWorld.x + c * vWorld.z);
  vec3 up = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
  if (p.z < -11.36) return vec3(0.0);
  vec3 a = normalize(vec3(doorway.y, 0.0, -11.45) - p);
  vec3 b = normalize(vec3(doorway.z, 0.0, -11.45) - p);
  vec3 d = normalize(vec3(doorway.z, 2.235, -11.45) - p);
  vec3 e = normalize(vec3(doorway.y, 2.235, -11.45) - p);
  float sum = 0.0;
  sum += acos(clamp(dot(a, b), -1.0, 1.0)) * dot(normalize(cross(a, b) + 1e-6), up);
  sum += acos(clamp(dot(b, d), -1.0, 1.0)) * dot(normalize(cross(b, d) + 1e-6), up);
  sum += acos(clamp(dot(d, e), -1.0, 1.0)) * dot(normalize(cross(d, e) + 1e-6), up);
  sum += acos(clamp(dot(e, a), -1.0, 1.0)) * dot(normalize(cross(e, a) + 1e-6), up);
  return doorLight * (abs(sum) * 0.159 * doorway.w);
}
vec3 fallen(vec3 n) { return lit(vLight) * vSunk + spilled(n); }
`

/** What each kind of surface looks like, given `n` and `eye`: every one of them sets `colour`. */
export const BODIES = {
  stone: /* glsl */ `
    vec4 t = texture2D(stoneMap, vUv2 * 0.31);
    vec3 own = mix(vec3(0.70, 0.60, 0.465), vec3(0.60, 0.505, 0.385), t.r) * vTint.rgb;
    own *= 1.0 - 0.13 * t.a - 0.10 * t.g;
    own *= 0.95 + 0.10 * t.b;
    vec3 light = fallen(n);
    vec3 colour = own * light;
    float shine = fresnel(dot(n, eye), 0.02, 0.10);
    colour += mirrored(reflect(-eye, n), 4.0) * shine * open(light);`,

  wood: /* glsl */ `
    vec3 light = fallen(n) * vTint.a * 2.0;
    vec3 own = walnut(vUv2, vTint.rgb);
    vec3 colour = own * light;
    float shine = fresnel(dot(n, eye), 0.04, 0.34);
    vec3 ray = reflect(-eye, n);
    // The board of a shelf mirrors the dark of its case, not the lamp beyond it.
    colour += mirrored(ray, 3.0) * shine * open(light) * vTint.a * 2.0 * inward(vWorld, ray);`,

  brass: /* glsl */ `
    vec3 light = fallen(n);
    vec3 colour = GOLD * light * 0.22;
    colour += mirrored(reflect(-eye, n), 2.0) * GOLD * (0.2 + 0.8 * open(light)) * 1.15;`,

  paper: /* glsl */ `
    vec3 light = fallen(n);
    vec3 colour = vec3(0.80, 0.74, 0.60) * (light + lampLight * 0.25);`,

  sky: /* glsl */ `
    vec4 t = texture2D(stoneMap, vWorld.xy * vec2(0.06, 0.09) + vSide * 0.37 + time * 0.0006);
    float drift = smoothstep(0.2, 0.9, t.r);
    float above = clamp((vWorld.y - 2.9) / 2.2, 0.0, 1.0);
    vec3 day = mix(vec3(1.0, 0.93, 0.80), vec3(0.50, 0.72, 1.0), above * above * (1.0 - 0.7 * drift));
    vec3 night = dusk.rgb * (0.7 + 0.5 * drift) * mix(vec3(1.5, 1.2, 1.0), vec3(0.7), above);
    if (vWorld.y < 20.0) {
      // Treetops beyond the glass, out of focus.
      vec2 at = vec2(vPlace.x * 0.055 + vSide * 0.23, vWorld.y * 0.07);
      float crown = textureLod(stoneMap, at, 3.0).r * 1.5 + textureLod(stoneMap, at * 2.7 + 0.4, 2.0).r * 0.5 - 0.35;
      float trees = smoothstep(0.32, -0.08, (vWorld.y - 2.95) / 2.0 - crown * 0.62);
      day = mix(day, vec3(0.22, 0.29, 0.17), trees * 0.72);
      night *= 1.0 - 0.6 * trees;
    }
    vec3 colour = day * dayLight * vTint.a * 80.0 * (0.8 + 0.3 * drift) * 0.115 + night;`,

  lamp: /* glsl */ `
    float edge = clamp(dot(n, eye), 0.0, 1.0);
    vec3 glow = mix(vec3(1.0, 0.56, 0.26), vec3(1.0, 0.76, 0.48), edge);
    vec3 colour = glow * lampLight * vTint.a * 80.0 * (0.55 + 0.45 * edge) * 1.01;
    colour += vec3(0.62, 0.56, 0.44) * dayLight * 0.055;`,

  leather: /* glsl */ `
    vec4 t = texture2D(clothMap, vUv2 * 1.6);
    vec3 own = mix(vec3(0.030, 0.082, 0.060), vec3(0.058, 0.128, 0.092), t.b) * (0.8 + 0.35 * t.r);
    vec3 light = fallen(n);
    float gilt = 0.0;
    if (vWorld.y > 0.7) gilt = max(line(vUv2.y - 1.075, 0.0035), line(vUv2.y - 1.05, 0.0014));
    vec3 colour = own * light;
    float shine = fresnel(dot(n, eye), 0.025, 0.12);
    colour += mirrored(reflect(-eye, n), 4.0) * shine * open(light);
    colour = mix(colour, GOLD * (light * 0.35 + mirrored(reflect(-eye, n), 2.0) * 0.7), gilt);`,

  coffer: /* glsl */ `
    vec4 t = texture2D(stoneMap, vUv2 * 0.7 + vSide * 0.31 + floor(vWorld.y) * 0.17);
    vec3 light = fallen(n);
    vec2 p = vUv2 - 0.5;
    float r = length(p);
    float a = atan(p.y, p.x);
    float star = 0.30 * (0.52 + 0.48 * pow(abs(cos(a * 4.0)), 1.6)) * (0.86 + 0.14 * cos(a * 8.0));
    float gilt = 1.0 - past(r - star);
    gilt *= 1.0 - 0.85 * line(r - 0.075, 0.012);
    vec2 e = 0.5 - abs(p);
    gilt = max(gilt, line(min(e.x, e.y) - 0.055, 0.011));
    vec3 own = mix(vec3(0.075, 0.125, 0.235), vec3(0.125, 0.195, 0.33), t.r);
    vec3 colour = own * light;
    vec3 leaf = GOLD * (light * 0.75 + mirrored(reflect(-eye, n), 3.5) * 0.5 * open(light));
    colour = mix(colour, leaf, gilt * 0.92);`,

  rug: /* glsl */ `
    vec2 m = (vUv2 - 0.5) * vec2(2.3, 2.85);
    vec2 e = vec2(1.15, 1.425) - abs(m);
    float edge = min(e.x, e.y);
    vec3 ground = sides[int(vSide + 0.5)];
    vec3 dark = ground * 0.30 + vec3(0.012, 0.010, 0.016);
    vec3 cream = vec3(0.46, 0.35, 0.22);
    vec3 own = ground;
    // The field: small flowers on a lattice, and a medallion.
    vec2 cell = m * vec2(4.2, 4.2);
    vec2 q = abs(fract(cell + 0.5) - 0.5);
    float bloom = 1.0 - past(q.x + q.y - 0.13 - 0.05 * cos(atan(q.y, q.x) * 8.0));
    float vine = line(q.x - q.y, 0.018) * 0.5;
    own = mix(own, cream, max(bloom, vine) * 0.62);
    float r = length(m * vec2(1.0, 0.8));
    float w = atan(m.y * 0.8, m.x);
    float lobes = 0.47 + 0.045 * cos(w * 14.0);
    own = mix(own, dark, 1.0 - past(r - lobes));
    own = mix(own, cream, line(r - lobes, 0.010) * 0.85);
    float petals = 0.30 + 0.09 * cos(w * 7.0);
    own = mix(own, ground * 1.25, 1.0 - past(r - petals));
    own = mix(own, cream, line(r - petals, 0.007) * 0.8);
    own = mix(own, cream, (1.0 - past(r - 0.10 - 0.02 * cos(w * 7.0))) * 0.85);
    // The borders.
    float band = 1.0 - past(edge - 0.33);
    own = mix(own, dark, band);
    // A whole number of lozenges between the corners, and one in each corner.
    vec2 k = e.x < e.y ? vec2(m.y / 2.19, 11.0) : vec2(m.x / 1.64, 8.0);
    vec2 g = vec2(fract((k.x + 0.5) * k.y) - 0.5, (edge - 0.195) / 0.2);
    if (max(e.x, e.y) < 0.33) g = (e - 0.195) / 0.2;
    float motif = 1.0 - past(abs(g.x) + abs(g.y) - 0.34);
    float heart = 1.0 - past(abs(g.x) + abs(g.y) - 0.15);
    own = mix(own, cream, motif * band * 0.8);
    own = mix(own, ground, heart * band);
    own = mix(own, cream, max(max(line(edge - 0.33, 0.007), line(edge - 0.30, 0.004)), max(line(edge - 0.085, 0.007), line(edge - 0.055, 0.004))) * 0.8);
    own = mix(own, vec3(0.36, 0.29, 0.19), 1.0 - past(edge - 0.018));
    vec4 t = texture2D(clothMap, vUv2 * vec2(2.3, 2.85) * 1.3);
    own *= 0.74 + 0.4 * t.w * (0.6 + 0.8 * t.g);
    vec3 colour = own * (fallen(n) + SUNSHINE * (sun.w * sunned(vWorld)));`,

  floor: /* glsl */ `
    vec2 p = vUv2;
    vec3 light = fallen(n);
    float y = p.y;
    vec3 cream = vec3(0.60, 0.52, 0.41);
    vec3 green = vec3(0.036, 0.070, 0.055);
    vec3 rose = vec3(0.27, 0.115, 0.085);
    vec3 own;
    float gloss = 1.0;
    float gilt = 0.0;
    if (y < ${(8.6).toFixed(2)}) {
      float s = p.x / (max(y, 0.01) * TAN); // -1 to 1 across the side
      // The field is laid in rings of slabs, cut like a web.
      float ring = floor((y - 0.32) / 0.94);
      float middle = 0.32 + (ring + 0.5) * 0.94;
      float many = max(1.0, floor(middle * 0.963 / 0.98 + 0.5));
      float shift = mod(ring, 2.0) * 0.5;
      float place = (vSide + s * 0.5 + 0.5) * many + shift;
      float slab = mod(floor(place), many * 7.0);
      float key = ring * 61.0 + slab;
      vec2 cut = vec2(dice1(key), dice1(key + 9.0));
      float turnBy = dice1(key + 4.0) * 6.283;
      mat2 lay = mat2(cos(turnBy), -sin(turnBy), sin(turnBy), cos(turnBy)) * 0.33;
      vec4 t = textureGrad(stoneMap, lay * vWorld.xz + cut, lay * dFdx(vWorld.xz), lay * dFdy(vWorld.xz));
      float joint = max(line((fract((y - 0.32) / 0.94 + 0.5) - 0.5) * 0.94, 0.0028), line((fract(place + 0.5) - 0.5) / many * 2.0 * y * TAN, 0.0028));
      vec3 field = cream * (0.86 + 0.22 * t.r) * (0.93 + 0.12 * dice1(key + 2.0));
      field *= 1.0 - 0.30 * t.a - 0.24 * t.g;
      field = mix(field, cream * 0.33, joint * 0.75);
      vec4 v = texture2D(stoneMap, vWorld.xz * 0.27);
      vec3 verde = green * (0.65 + 0.8 * v.r) + vec3(0.16, 0.22, 0.17) * (v.a * 0.55 + v.g * 0.5);
      vec3 rosso = rose * (0.7 + 0.6 * v.r) + vec3(0.42, 0.33, 0.27) * (v.a * 0.35 + v.g * 0.4);
      own = field;
      // Two stars of seven points, one inside the other, about the table.
      float x = abs(p.x);
      float outer = y - mix(2.55, 3.96, x / (3.96 * TAN));
      float inner = y - mix(3.06, 2.12, x / (2.12 * TAN));
      float disc = y - 1.62;
      own = mix(own, rosso, 1.0 - past(outer));
      own = mix(own, verde, 1.0 - past(inner));
      own = mix(own, field, 1.0 - past(disc));
      gilt = max(max(line(outer * 0.8, 0.010), line(inner * 0.86, 0.010)), line(disc, 0.010));
      // A band that runs round the hall before the bays.
      float band = past(y - 7.02) * (1.0 - past(y - 7.52));
      own = mix(own, verde, band);
      float key2 = (vSide + s * 0.5 + 0.5) * 8.0;
      vec2 d = vec2((fract(key2) - 0.5) * y * TAN * 0.25, (y - 7.27));
      float gem = abs(d.x) * 0.8 + abs(d.y) - 0.13;
      own = mix(own, cream * 0.95, (1.0 - past(gem)) * band);
      gilt = max(gilt, max(line(y - 7.02, 0.009), line(y - 7.52, 0.009)));
    } else if (y < ${(8.6 + 0.45).toFixed(2)}) {
      vec4 v = texture2D(stoneMap, vWorld.xz * 0.27);
      own = green * (0.65 + 0.8 * v.r) + vec3(0.16, 0.22, 0.17) * (v.a * 0.55 + v.g * 0.5);
      gilt = max(line(y - 8.6, 0.009), line(y - 9.04, 0.009));
    } else {
      // Herringbone oak in the bays.
      float w = 0.085;
      vec2 h = mat2(0.70710678, 0.70710678, -0.70710678, 0.70710678) * p / w;
      vec2 c = floor(h);
      float way = mod(c.x - c.y, 8.0);
      vec2 board;
      vec2 on;
      if (way < 4.0) {
        board = vec2(c.x - way, c.y);
        on = vec2(h.x - board.x, h.y - c.y);
      } else {
        board = vec2(c.x, c.y - (7.0 - way)) + 0.5;
        on = vec2(h.y - c.y + (7.0 - way), h.x - c.x);
      }
      float key = board.x * 13.7 + board.y * 71.3;
      vec2 grain = vec2(0.6, 1.3);
      vec4 t = textureGrad(woodMap, on * w * grain + vec2(dice1(key), dice1(key + 5.0)), dFdx(p) * grain, dFdy(p) * grain);
      own = mix(vec3(0.17, 0.088, 0.040), vec3(0.34, 0.195, 0.095), t.r * 0.6 + t.b * 0.4);
      own *= (0.74 + 0.5 * dice1(key + 2.0)) * (1.0 - 0.35 * t.g);
      vec2 far = min(on, vec2(4.0, 1.0) - on) * w;
      own *= 1.0 - 0.6 * line(min(far.x, far.y), 0.0012);
      gloss = 0.6;
    }
    vec3 colour = own * light;
    float facing = dot(n, eye);
    vec3 ray = reflect(-eye, n);
    vec3 seen = mirroredFrom(vWorld, ray, 1.5 * (1.0 - gloss) + 0.6 * smoothstep(0.0, 0.9, facing));
    seen *= 0.15 + 0.85 * inward(vWorld, ray);
    colour += seen * fresnel(facing, 0.035, 0.62) * gloss * smoothstep(0.05, 0.55, open(light));
    vec3 shaft = SUNSHINE * (sun.w * sunned(vWorld));
    colour += own * shaft;
    colour = mix(colour, GOLD * (light * 0.4 + shaft * 0.5 + seen * 0.75 * open(light)), gilt);`,
}

/** The light that leaks round a door that has begun to give way. */
const SEAM = /* glsl */ `
    vec3 door = doors[int(vSide + 0.5)];
    if (door.z > 0.0 && vPlace.z < -11.3 && abs(vPlace.x) < 1.1 && vPlace.y < 2.7) {
      vec2 q = vec2(abs(vPlace.x) - 0.56, vPlace.y - 2.235);
      float far = abs(max(q.x, q.y));
      float thin = max(0.0016, fwidth(far) * 0.7);
      float seam = exp(-far / thin) * min(1.0, 0.0016 / thin * 1.6) * 9.0 + exp(-far * 34.0) * 0.55 + exp(-far * 9.0) * 0.07;
      colour += vec3(1.0, 0.66, 0.30) * seam * door.z * (1.0 - smoothstep(0.0, 0.12, door.x));
    }`

/**
 * The material for one kind of surface. `shared` holds the uniforms all of them read; `leaf`
 * says whether some of it belongs to the doors.
 */
export function surface(kind, shared, leaf = false) {
  return new THREE.ShaderMaterial({
    name: `hall ${kind}`,
    uniforms: shared,
    defines: leaf ? { LEAF: 1 } : {},
    vertexShader: `${COMMON.split("\n")
      .filter((l) => l.startsWith("#define"))
      .join("\n")}\n${DOORS}\n${VERTEX}`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      ${DOORS}
      ${HAZE}
      ${FRAGMENT_HEAD}
      void main() {
        vec3 n = normalize(vNormal2);
        vec3 eye = normalize(cameraPosition - vWorld);
        ${BODIES[kind]}
        ${leaf && kind === "wood" ? SEAM : ""}
        ${FINISH}
      }`,
  })
}
