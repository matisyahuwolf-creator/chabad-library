// What the secret rooms are made of. They borrow the light, the wood, the brass and the stone of
// the hall (hallmaterials.js) and add their own: floors, skies, water, glass, leaves, snow.
//
// A room is shaded in its own frame: the middle of its stage is the origin, y is up, and -z leads
// away from the hall. `vWorld` is a place in that frame, and `cameraPosition` the visitor's eye.
import * as THREE from "./three.js"
import { BODIES, FINISH, HELPERS, LIGHT } from "./hallmaterials.js"
import { LECTERN, LECTERNS } from "./walk.js"

const four = (of) => `vec4(${LECTERNS.map((turn) => (of(turn) * LECTERN).toFixed(4)).join(", ")})`

export const ROOM_LIGHT = /* glsl */ `
uniform vec3 eyeAt;
#define cameraPosition eyeAt
${LIGHT}
uniform vec4 roomSize; // how far out its walls are, how high it is, how dense its air is, and how wet its floor
uniform vec3 air; // what colour the air takes from the light
float inward(vec3 from, vec3 ray) { return 1.0; }
/** What a place in the room mirrors, seen from there and not from the middle. */
vec3 mirroredFrom(vec3 from, vec3 ray, float blur) {
  float a = max(dot(ray.xz, ray.xz), 1e-5);
  float b = dot(from.xz, ray.xz);
  float c = dot(from.xz, from.xz) - roomSize.x * roomSize.x;
  float far = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
  if (ray.y > 1e-4) far = min(far, (roomSize.y - from.y) / ray.y);
  vec3 seen = mirrored(normalize(from + ray * far - vec3(0.0, 1.7, 0.0)), blur);
  return seen / (1.0 + 0.4 * max(bright(seen) - 0.5, 0.0));
}
vec3 hazy(vec3 colour, vec3 world) {
  float far = distance(world, cameraPosition);
  return mix(colour, air * dayLight + lampLight * 0.012, 1.0 - exp(-far * roomSize.z));
}
`

/** What each room has over it. It reads the time, the stone and the dice. */
const HEAVEN = /* glsl */ `
float dice2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 dice22(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
/** Slow clouds, 0 to 1, out of the stone's own picture. */
float drift(vec2 p) { return texture2D(stoneMap, p).r * 0.62 + texture2D(stoneMap, p * 2.3 + 0.37).r * 0.38; }
/** Stars in a direction: small, uneven, and none of them larger than a point. */
float stars(vec3 way, float many) {
  vec3 a = abs(way);
  vec2 p = a.y > max(a.x, a.z) ? way.xz / a.y : a.x > a.z ? vec2(way.z / a.x, way.y / a.x) + 3.0 : vec2(way.x / a.z, way.y / a.z) + 7.0;
  p *= many;
  vec2 cell = floor(p);
  vec2 r = dice22(cell);
  float size = 0.035 + 0.05 * fract(r.x * 37.0) * fract(r.y * 11.0);
  float far = length(fract(p) - 0.2 - 0.6 * r);
  float soften = max(fwidth(p.x) + fwidth(p.y), 1e-4) * 0.6;
  float there = step(0.62, fract(r.x * 91.7 + r.y * 13.1));
  float seen = 1.0 - smoothstep(size * 0.4, size * 0.4 + soften + 0.02, far);
  return there * seen * min(1.0, size / soften) * (0.25 + 2.2 * pow(fract(r.y * 57.3), 6.0)) * (0.82 + 0.18 * sin(time * (1.0 + 3.0 * r.x) + r.y * 40.0));
}

/** The sky over each room, toward \`way\`. */
vec3 heaven(vec3 way) {
  float up = clamp(way.y, 0.0, 1.0);
#if ROOM == 1
  vec3 c = mix(vec3(0.030, 0.050, 0.115), vec3(0.008, 0.016, 0.050), smoothstep(0.0, 0.7, up));
  return c + vec3(0.75, 0.85, 1.0) * stars(way, 46.0);
#elif ROOM == 2
  float cloud = smoothstep(0.42, 0.75, drift(way.xz * 0.22 + time * 0.0016));
  vec3 c = mix(vec3(0.10, 0.24, 0.42), vec3(0.20, 0.36, 0.52), 0.5 + 0.5 * way.x);
  return mix(c, vec3(0.62, 0.42, 0.46), cloud * 0.55) + vec3(0.9) * stars(way, 22.0) * (1.0 - cloud);
#elif ROOM == 4
  float cloud = smoothstep(0.52, 0.86, drift(way.xz / (0.35 + up) * 0.16 + time * 0.0012));
  vec3 c = mix(vec3(0.40, 0.62, 0.92), vec3(0.10, 0.27, 0.66), smoothstep(0.1, 0.95, up));
  return mix(c, vec3(1.02, 1.0, 0.96), cloud * 0.75);
#elif ROOM == 5
  float cloud = smoothstep(0.5, 0.8, drift(way.xz / (0.4 + up) * 0.15 + time * 0.0009));
  vec3 c = mix(vec3(0.050, 0.075, 0.150), vec3(0.010, 0.018, 0.056), smoothstep(0.1, 0.8, up));
  float river = exp(-pow(dot(way, vec3(0.62, -0.28, 0.73)) * 3.4, 2.0)) * drift(way.xz * 0.9);
  c += vec3(0.05, 0.06, 0.09) * river;
  c += vec3(0.80, 0.88, 1.0) * (stars(way, 34.0) + stars(way.zxy, 58.0) * 0.6) * (1.0 - cloud);
  return mix(c, vec3(0.030, 0.040, 0.075), cloud * 0.7);
#elif ROOM == 6
  float cloud = smoothstep(0.45, 0.8, drift(way.xz / (0.4 + up) * 0.17 + time * 0.0011));
  vec3 c = mix(vec3(0.36, 0.60, 0.88), vec3(0.11, 0.30, 0.66), smoothstep(0.1, 0.9, up));
  return mix(c, vec3(1.0, 0.98, 0.92), cloud * 0.62);
#else
  float cloud = smoothstep(0.38, 0.8, drift(way.xz / (0.5 + up) * 0.15 + time * 0.0010));
  float east = 0.5 - 0.5 * way.z;
  vec3 low = mix(vec3(0.94, 0.62, 0.42), vec3(1.0, 0.74, 0.46), east);
  vec3 c = mix(low, vec3(0.42, 0.60, 0.84), smoothstep(0.05, 0.85, up));
  return mix(c, mix(vec3(1.0, 0.66, 0.50), vec3(1.0, 0.90, 0.82), up), cloud * 0.6);
#endif
}
`

const VERTEX = /* glsl */ `
attribute vec2 light;
attribute vec4 tint;
#ifdef LEAF
attribute float leaf; // 1 for what belongs to the door
uniform vec3 door; // how far it has sunk and slid
#endif
varying vec3 vWorld;
varying vec3 vNormal2;
varying vec2 vUv2;
centroid varying vec2 vLight;
varying vec4 vTint;
void main() {
  vWorld = position;
#ifdef LEAF
  vWorld -= leaf * vec3(door.y, 0.0, door.x);
#endif
  vNormal2 = normal;
  vUv2 = uv;
  vLight = light;
  vTint = vec4(tint.rgb * 2.0, tint.a);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vWorld, 1.0);
}
`

const HEAD = /* glsl */ `
#define vSide 0.0
varying vec3 vWorld;
varying vec3 vNormal2;
varying vec2 vUv2;
centroid varying vec2 vLight;
varying vec4 vTint;
uniform vec4 realm; // the line between the two lights over the small city: its way (x, z), its place, how strong they are
${HELPERS}
uniform vec4 desks; // how brightly the books shine that lie open on the four desks
uniform vec3 deskLight;
/** The light over an open book: it falls on the book, and on the top of the desk under it. */
vec3 overBook(vec3 n) {
  if (vWorld.y < 0.98 || vWorld.y > 1.4) return vec3(0.0);
  vec4 x = ${four(Math.sin)} - vWorld.x;
  vec4 z = ${four(Math.cos)} - vWorld.z;
  float y = 1.52 - vWorld.y;
  vec4 far = x * x + z * z + y * y;
  vec4 falls = max(x * n.x + z * n.z + y * n.y, 0.0) / (far * sqrt(far));
  falls *= 1.0 - smoothstep(0.25, 0.75, far);
  return deskLight * dot(desks, falls) * smoothstep(0.98, 1.04, vWorld.y);
}
vec3 fallen(vec3 n) { return lit(vLight) + overBook(n); }
${HEAVEN}
// What is borrowed from the hall mirrors the room too as it is seen from its own place. A lamp
// would otherwise run down the narrow edge of a board as a white line.
#define mirrored(ray, blur) mirroredFrom(vWorld, ray, blur)
`

/** The courses a wall is laid in: the length and height of a block, how deep its joints are. */
const COURSES = {
  2: [0.86, 0.43, 0.5],
  3: [1.12, 0.56, 0.16],
  4: [0.78, 0.39, 0.72],
}

const BODY = {
  ...BODIES,

  stone: (room) => /* glsl */ `
    bool upright = abs(n.y) < 0.55;
    vec3 along3 = normalize(vec3(n.z, 0.0, -n.x) + 1e-5);
    float along = dot(vWorld, along3);
#if ROOM == 2
    if (vWorld.y > 3.42) { upright = true; along = atan(vWorld.z, vWorld.x) * max(1.2, length(vWorld.xz)); }
#endif
    vec2 q = upright ? vec2(along, vWorld.y) : vWorld.xz;
    vec4 t = texture2D(stoneMap, q * 0.31 + floor(n.xz * 3.0) * 0.17);
    vec3 own = mix(vec3(0.70, 0.60, 0.465), vec3(0.60, 0.505, 0.385), t.r) * vTint.rgb;
    own *= 1.0 - 0.13 * t.a - 0.10 * t.g;
    own *= 0.93 + 0.14 * t.b;
    ${
      COURSES[room]
        ? /* glsl */ `
    if (upright && vWorld.y > 0.02) {
      vec3 course = vec3(${COURSES[room].map((v) => v.toFixed(3)).join(", ")});
#if ROOM == 2
      if (vWorld.y > 3.42) course.x *= max(1.2, length(vWorld.xz)) / 4.9;
#endif
      float row = floor(q.y / course.y);
      float at = q.x / course.x + 0.5 * mod(row, 2.0) + 0.13 * dice1(row);
      float key = floor(at) + row * 17.0;
      own *= 1.0 + (dice1(key) - 0.5) * 0.30 * course.z;
      own *= mix(vec3(1.0), vec3(1.06, 1.0, 0.92), dice1(key + 3.0) * course.z);
      float joint = max(line((fract(at + 0.5) - 0.5) * course.x, 0.0035), line((fract(q.y / course.y + 0.5) - 0.5) * course.y, 0.0035));
      own *= 1.0 - joint * 0.62 * course.z;
      // The upper edge of a block catches the light.
      own *= 1.0 + 0.25 * course.z * line((fract(q.y / course.y + 0.5) - 0.5) * course.y + 0.008, 0.004);
    }`
        : ""
    }
    vec3 light = fallen(n);
    vec3 colour = own * light;
    colour += mirrored(reflect(-eye, n), 4.0) * fresnel(dot(n, eye), 0.02, 0.10) * open(light);`,

  floor: (room) => FLOORS[room],

  brass: /* glsl */ `
    vec3 light = fallen(n);
    vec3 metal = GOLD * vTint.rgb;
    vec3 colour = metal * light * 0.24;
    colour += mirrored(reflect(-eye, n), 2.0) * metal * (0.2 + 0.8 * open(light)) * 1.1;`,

  leather: /* glsl */ `
    vec4 t = texture2D(clothMap, vUv2 * 1.6);
    vec3 own = vec3(0.052, 0.085, 0.070) * vTint.rgb * (0.72 + 0.5 * t.r) * (0.8 + 0.4 * t.b);
    vec3 light = fallen(n);
    vec3 colour = own * light;
    colour += mirrored(reflect(-eye, n), 4.0) * fresnel(dot(n, eye), 0.025, 0.14) * open(light);`,

  paper: /* glsl */ `
    vec3 light = fallen(n);
    vec3 own = vec3(0.80, 0.74, 0.60) * min(1.0, vTint.a * 2.0 + 0.2);
    if (vTint.a > 0.6) {
      // A page: lines of print, too small to be read from where one stands.
      vec2 q = (vUv2 - vec2(0.13, 0.11)) / vec2(0.73, 0.78);
      float row = q.y * 23.0;
      float key = floor(row) + 40.0 * step(vWorld.x, 0.0) + 90.0 * step(vWorld.z, 0.0);
      float ends = dice1(key) > 0.78 ? 0.35 + 0.5 * dice1(key + 7.0) : 1.0;
      float word = q.x * 8.0 + 0.9 * sin(q.x * 21.0 + key * 5.0) * 0.4;
      float in_ = step(0.0, q.x) * step(q.x, ends) * step(0.0, q.y) * step(q.y, 1.0);
      float small = clamp(fwidth(row) * 1.5 - 0.35, 0.0, 1.0);
      vec2 soften = vec2(fwidth(word), fwidth(row)) + 1e-4;
      float ink = smoothstep(0.0, soften.y, 0.24 - abs(fract(row) - 0.5));
      ink *= smoothstep(0.0, soften.x, 0.42 - abs(fract(word) - 0.5));
      own *= 1.0 - in_ * mix(ink * 0.62, 0.25, small);
    }
    vec3 colour = own * light;`,

  sky: /* glsl */ `
    vec3 colour = heaven(-eye) * skyLight;`,

  lamp: /* glsl */ `
    float edge = clamp(dot(n, eye), 0.0, 1.0);
    float power = vTint.a * 200.0;
    vec3 colour = vTint.rgb * dayLight * min(power, 24.0) * (0.45 + 0.55 * edge);
#if ROOM == 5
    if (power < 6.0) {
      // A window: a warm room behind a curtain, or a dark one that mirrors the evening.
      vec2 q = vUv2;
      float fold = 0.72 + 0.28 * sin(q.x * 95.0 + 2.0 * drift(q * 0.6) * 6.0);
      colour = vTint.rgb * dayLight * power * mix(0.55, 1.1, fold) * (0.7 + 0.5 * drift(q * 0.31 + vWorld.xz * 0.2));
      colour += mirroredFrom(vWorld, reflect(-eye, n), 1.0) * fresnel(edge, 0.05, 0.8);
    }
#endif`,

  mirror: /* glsl */ `
    vec3 light = fallen(n);
    float r = length(vWorld.xz);
    float w = atan(vWorld.z, vWorld.x);
    vec3 ray = reflect(-eye, n);
    vec3 seen = mirroredFrom(vWorld, ray, 0.4);
    vec3 colour = vec3(0.010, 0.010, 0.013) * light + seen * fresnel(dot(n, eye), 0.07, 0.85);
    float gilt = max(line(r - 1.318, 0.0045), line(r - 1.34, 0.0018));
    gilt = max(gilt, line(r - 1.25, 0.0018));
    float tick = (fract(w / 6.2831853 * 84.0) - 0.5) / 84.0 * 6.2831853 * r;
    gilt = max(gilt, line(tick, 0.0012) * past(r - 1.25) * (1.0 - past(r - 1.318)));
    colour = mix(colour, GOLD * (light * 0.45 + seen * 0.8), gilt);`,

  water: /* glsl */ `
    vec3 light = fallen(n);
    vec3 colour;
    if (abs(n.y) < 0.5) {
      // Water coming down a wall, in a thin uneven sheet.
      vec3 along3 = vec3(n.z, 0.0, -n.x);
      vec2 q = vec2(dot(vWorld, along3), vWorld.y);
      float a = texture2D(woodMap, vec2(q.y * 0.35 + time * 0.55, q.x * 0.9)).b;
      float b = texture2D(woodMap, vec2(q.y * 0.8 + time * 0.95 + 0.3, q.x * 2.1 + 0.4)).r;
      float sheet = a * 0.6 + b * 0.4;
      vec3 bent = normalize(n + along3 * (sheet - 0.5) * 0.9);
      colour = vec3(0.05, 0.085, 0.09) * light * (0.5 + sheet);
      colour += vec3(0.75, 0.9, 0.95) * light * pow(sheet, 5.0) * 1.6;
      colour += mirroredFrom(vWorld, reflect(-eye, bent), 1.5) * fresnel(dot(bent, eye), 0.05, 0.7);
    } else {
      float r = length(vWorld.xz);
      vec2 p = vWorld.xz;
      vec2 wave = vec2(texture2D(stoneMap, p * 0.42 + vec2(time * 0.011, time * 0.007)).r, texture2D(stoneMap, p * 0.42 + vec2(0.37, 0.71) - vec2(time * 0.008, time * 0.012)).r) - 0.5;
      float ring = sin(r * 26.0 - time * 1.7) * exp(-r * 1.1) * 0.35;
      vec3 bent = normalize(n + vec3(wave.x + ring * p.x / max(r, 0.05), 0.0, wave.y + ring * p.y / max(r, 0.05)) * 0.055);
      vec3 seen = mirroredFrom(vWorld, reflect(-eye, bent), 0.3);
      colour = vec3(0.006, 0.026, 0.032) * light + seen * fresnel(dot(bent, eye), 0.045, 0.9);
    }`,

  glass: /* glsl */ `
    float power = vTint.a * 200.0;
    float edge = clamp(dot(n, eye), 0.0, 1.0);
    vec3 colour;
    if (power > 1.2) {
      // A window onto a bright morning: leaves out of focus, and light.
      vec2 q = vec2(atan(vWorld.x, vWorld.z) * 1.5, vWorld.y * 0.32);
      float leaves = smoothstep(0.35, 0.75, textureLod(stoneMap, q * 0.35, 4.0).r + 0.55 - vWorld.y * 0.26);
      colour = mix(vec3(0.98, 0.99, 1.0), vec3(0.42, 0.62, 0.34), leaves * 0.62) * dayLight * power * 0.85;
    } else {
      // A vessel with the light behind it: deepest where one looks through most glass.
      vec3 ray = reflect(-eye, n);
      float full = 1.0 - past(vUv2.y - 0.2);
      vec3 through = pow(max(vTint.rgb, 0.02), vec3(mix(0.8, 1.7, 1.0 - edge) + full * 0.35));
      colour = through * dayLight * (0.95 + 0.7 * edge);
      colour += mirrored(ray, 1.5) * fresnel(edge, 0.05, 0.75);
    }`,

  green: /* glsl */ `
    vec3 light = fallen(n);
    vec2 q = vUv2 * 12.0;
    bool cut = vTint.a > 0.4;
    float best = 0.0;
    float key = 0.0;
    float rib = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 cell = floor(q) + vec2(float(x), float(y));
        vec2 r = dice22(cell);
        vec2 d = q - cell - 0.2 - 0.6 * r;
        float w = r.x * 6.283 + sin(time * 0.6 + r.y * 6.0) * 0.12;
        d = mat2(cos(w), -sin(w), sin(w), cos(w)) * d;
        float shape = 1.0 - length(vec2(d.x * 1.25, d.y * (2.6 + 1.8 * abs(d.x))));
        float over = shape > 0.36 ? 1.0 + fract(r.x * 13.0 + r.y * 7.0) : 0.0;
        if (over > best) { best = over; key = fract(r.x * 31.0 + r.y * 17.0); rib = abs(d.y); }
      }
    }
    if (cut && best == 0.0) discard;
    vec3 own = mix(vec3(0.050, 0.115, 0.022), vec3(0.175, 0.290, 0.060), key);
    own = mix(own, own * 1.5, 1.0 - smoothstep(0.0, 0.03, rib));
    if (best == 0.0) own = vec3(0.010, 0.022, 0.008);
    own *= 0.75 + 0.5 * texture2D(stoneMap, vUv2 * 0.23).r;
    vec3 colour = own * light * 1.25 + own * dayLight * 0.10;`,

  snow: /* glsl */ `
    vec3 light = fallen(n);
    vec4 t = texture2D(stoneMap, vWorld.xz * 0.6 + vWorld.y * 0.3);
    vec3 own = mix(vec3(0.74, 0.80, 0.92), vec3(0.88, 0.91, 0.96), t.r);
    vec3 colour = own * light;
    vec2 g = floor((vWorld.xz + vWorld.y * vec2(0.7, 0.3)) * 260.0);
    float spark = step(0.9965, dice2(g)) * pow(dice2(g + floor(eye.xz * 14.0)), 3.0);
    colour += spark * light * 5.0;`,

  town: /* glsl */ `
    vec4 t = texture2D(stoneMap, vUv2 * 2.2);
    vec3 own = vec3(0.60, 0.53, 0.43) * vTint.rgb * (0.78 + 0.4 * t.r) * (0.9 + 0.2 * t.b);
    vec3 light = fallen(n);
    vec3 colour = own * light;
    float awake = vTint.a * 2.0;
    vec3 glow = vec3(1.0, 0.62, 0.28);
    float over = 0.0;
    if (realm.w > 0.0) {
      // Two lights contend for the city, each on its own side of the line.
      over = smoothstep(-0.05, 0.05, dot(vWorld.xz, realm.xy) - realm.z);
      vec3 reign = mix(vec3(0.20, 0.30, 0.62) * 0.55, vec3(1.0, 0.72, 0.34) * 1.5, over);
      colour = mix(colour, colour * 0.45 + own * reign * (0.55 + 0.45 * n.y), realm.w);
      glow = mix(glow, mix(vec3(0.75, 0.16, 0.10) * 0.55, vec3(1.0, 0.72, 0.36) * 1.5, over), realm.w);
    }
    if (awake > 0.02 && abs(n.y) < 0.4) {
      // Small windows with someone awake behind them.
      vec2 cell = vec2(0.021, 0.036);
      vec2 q = vec2(vUv2.x, vWorld.y - 0.004) / cell;
      vec2 f = abs(fract(q) - 0.5) * cell;
      float pane = (1.0 - past(f.x - 0.0042)) * (1.0 - past(f.y - 0.0085));
      float who = dice2(floor(q) + floor(vWorld.xz * 7.0));
      float on = step(1.0 - awake * 0.85, who) * (0.75 + 0.25 * sin(time * (0.4 + who) + who * 50.0));
      colour = mix(colour, own * 0.1 * light + glow * on * 1.5, pane);
    }`,

  cloth: /* glsl */ `
    vec4 t = texture2D(stoneMap, vUv2 * 0.35);
    vec4 w = texture2D(clothMap, vUv2 * 2.4);
    vec3 own = vec3(0.75, 0.70, 0.60) * vTint.rgb * (0.86 + 0.2 * t.r) * (0.95 + 0.08 * t.b) * (0.94 + 0.1 * w.g);
#if ROOM == 5
    own *= 1.0 - 0.28 * smoothstep(0.9, 0.0, vWorld.y) * (0.4 + 0.8 * t.r);
#endif
    vec3 colour = own * fallen(n);`,
}

/** Lay a round carpet: a field, a border and a medallion, in three colours. */
const CARPET = /* glsl */ `
vec4 carpet(vec2 p, float r0, float r1, vec3 ground, vec3 dark, vec3 cream) {
  float r = length(p);
  float w = atan(p.y, p.x);
  float on = past(r - r0) * (1.0 - past(r - r1));
  float m = (r - r0) / (r1 - r0);
  vec3 own = ground;
  float turn = w / 6.2831853;
  // Flowers on a lattice in the field.
  vec2 cell = vec2(turn * 56.0, r * 5.2);
  vec2 q = abs(fract(cell + vec2(0.5 * mod(floor(cell.y), 2.0), 0.0)) - 0.5);
  float bloom = 1.0 - past(length(q * vec2(1.0, 1.05)) - 0.15 - 0.05 * cos(atan(q.y, q.x) * 6.0));
  own = mix(own, cream, bloom * 0.62);
  own = mix(own, dark, (1.0 - past(length(q) - 0.05)) * 0.8);
  // Borders inside and out.
  float edge = min(r - r0, r1 - r);
  float band = 1.0 - past(edge - 0.34);
  own = mix(own, dark, band);
  float gems = abs(fract(turn * 72.0) - 0.5) * 1.25 + abs(edge - 0.19) * 3.4 - 0.42;
  own = mix(own, cream, (1.0 - past(gems)) * band * 0.75);
  own = mix(own, ground * 1.2, (1.0 - past(gems + 0.2)) * band);
  float rule = max(max(line(edge - 0.34, 0.008), line(edge - 0.305, 0.004)), max(line(edge - 0.075, 0.008), line(edge - 0.045, 0.004)));
  own = mix(own, cream, rule * 0.8);
  vec4 t = texture2D(clothMap, p * 1.3);
  own *= 0.72 + 0.42 * t.w * (0.6 + 0.8 * t.g);
  return vec4(own, on);
}
`

const SHINY = /* glsl */ `
    float facing = dot(n, eye);
    vec3 ray = reflect(-eye, n);
    vec3 seen = mirroredFrom(vWorld, ray, 1.2 + (1.0 - gloss) * 2.0);
    colour += seen * fresnel(facing, 0.03, 0.55) * gloss * smoothstep(0.02, 0.4, open(light));`

const FLOORS = {
  // Boards that run round the room, and a carpet on them.
  1: /* glsl */ `
    vec2 p = vUv2;
    vec3 light = fallen(n);
    float r = length(p);
    float ring = floor(r / 0.62);
    float many = floor(6.2831853 * (ring + 0.5) * 0.62 / 0.16);
    float place = (atan(p.y, p.x) / 6.2831853 + 0.5) * many;
    float key = floor(place) + ring * 131.0;
    float across = (fract(place) - 0.5) * 6.2831853 * r / many;
    vec3 own = walnut(vec2(r + dice1(key) * 3.0, across + dice1(key + 7.0) * 2.0), vec3(1.1, 1.0, 0.95)) * (0.7 + 0.55 * dice1(key + 3.0));
    own *= 1.0 - 0.65 * max(line(abs(across) - 3.14159265 * r / many, 0.0014), line((fract(r / 0.62 + 0.5) - 0.5) * 0.62, 0.0014));
    float gloss = 0.7;
    vec4 rug = carpet(p, 1.72, 3.95, vec3(0.250, 0.030, 0.036), vec3(0.016, 0.022, 0.058), vec3(0.50, 0.38, 0.23));
    own = mix(own, rug.rgb, rug.a);
    gloss *= 1.0 - rug.a;
    vec3 colour = own * light;
    ${SHINY}`,
  // Slate, wet, with rings cut into it as if something had just been dropped into the pool.
  2: /* glsl */ `
    vec2 p = vUv2;
    vec3 light = fallen(n);
    float r = length(p);
    vec4 t = texture2D(stoneMap, p * 0.33);
    vec3 own = vec3(0.085, 0.115, 0.125) * (0.7 + 0.6 * t.r) * (1.0 + 0.5 * t.a);
    float gap = 0.17 + 0.05 * r;
    float ripple = line((fract((r - 1.62) / 0.42) - 0.5) * 0.42, 0.006) * step(1.62, r);
    own *= 1.0 - 0.6 * ripple;
    vec3 bent = normalize(n + vec3(p.x, 0.0, -p.y) / max(r, 0.1) * ripple * 0.12);
    float gloss = 0.8 + 0.5 * smoothstep(0.35, 0.7, drift(p * 0.21));
    vec3 colour = own * light;
    float facing = dot(bent, eye);
    vec3 seen = mirroredFrom(vWorld, reflect(-eye, bent), 1.0);
    colour += seen * fresnel(facing, 0.045, 0.75) * gloss;`,
  // Pale six-sided tiles, with a few of them in colour.
  3: /* glsl */ `
    vec2 p = vUv2;
    vec3 light = fallen(n);
    float r = length(p);
    vec2 h = p / 0.17;
    vec2 s = vec2(1.0, 1.7320508);
    vec2 a = mod(h, s) - s * 0.5;
    vec2 b = mod(h - s * 0.5, s) - s * 0.5;
    vec2 g = dot(a, a) < dot(b, b) ? a : b;
    vec2 id = h - g;
    vec2 e = abs(g);
    float edge = 0.5 - max(e.x, dot(e, vec2(0.5, 0.8660254)));
    float key = dice2(floor(id * 2.0 + 0.5));
    vec4 t = texture2D(stoneMap, p * 0.4 + key);
    vec3 own = vec3(0.68, 0.66, 0.62) * (0.88 + 0.16 * t.r) * (0.94 + 0.12 * key);
    vec3 hue = key > 0.75 ? vec3(0.16, 0.30, 0.55) : key > 0.5 ? vec3(0.62, 0.40, 0.14) : key > 0.25 ? vec3(0.50, 0.14, 0.12) : vec3(0.14, 0.40, 0.26);
    float band = step(abs(length(id * 0.17) - 3.55), 0.10) + step(abs(length(id * 0.17) - 1.95), 0.08);
    own = mix(own, hue, clamp(band, 0.0, 1.0) * 0.8);
    own *= 1.0 - 0.4 * line(edge * 0.17, 0.0022);
    float gloss = 0.75;
    vec3 colour = own * light;
    ${SHINY}`,
  // Worn flagstones, laid in rings.
  4: /* glsl */ `
    vec2 p = vUv2;
    vec3 light = fallen(n);
    float r = length(p);
    float ring = floor((r - 1.62) / 0.56);
    float many = max(6.0, floor(6.2831853 * (1.62 + (ring + 0.5) * 0.56) / 0.74));
    float place = (atan(p.y, p.x) / 6.2831853 + 0.5) * many + 0.37 * ring;
    float key = floor(place) + ring * 71.0;
    vec4 t = texture2D(stoneMap, p * 0.33 + dice1(key));
    vec3 own = mix(vec3(0.60, 0.49, 0.35), vec3(0.70, 0.58, 0.42), t.r) * (0.82 + 0.34 * dice1(key + 1.0));
    own *= 1.0 - 0.18 * t.a - 0.12 * t.g;
    float wobble = (t.b - 0.5) * 0.008;
    float joint = max(line((fract((r - 1.62) / 0.56 + 0.5) - 0.5) * 0.56 + wobble, 0.006), line((fract(place + 0.5) - 0.5) / many * 6.2831853 * r + wobble, 0.006));
    own *= 1.0 - joint * 0.58;
    vec3 colour = own * light;`,
  // Cobbles, with snow between them and drifts of it toward the houses.
  5: /* glsl */ `
    vec2 p = vUv2;
    vec3 light = fallen(n);
    float r = length(p);
    float ring = floor(r / 0.115);
    float many = floor(6.2831853 * (ring + 0.5) * 0.115 / 0.13);
    float place = (atan(p.y, p.x) / 6.2831853 + 0.5) * many + 0.5 * mod(ring, 2.0);
    float key = floor(place) + ring * 211.0;
    vec2 d = vec2((fract(place) - 0.5) / many * 6.2831853 * r, (fract(r / 0.115) - 0.5) * 0.115);
    float far = length(d * vec2(1.0, 1.12)) + 0.006 * dice1(key + 2.0);
    float dome = clamp(1.0 - far / 0.062, 0.0, 1.0);
    vec3 own = vec3(0.13, 0.135, 0.15) * (0.6 + 0.8 * dice1(key)) * (0.45 + 0.75 * sqrt(dome));
    vec2 out_ = d / max(length(d), 1e-3);
    float bend = smoothstep(0.02, 0.06, far) * 0.6 * (1.0 - smoothstep(0.004, 0.02, fwidth(p.x) + fwidth(p.y)));
    vec3 bent = normalize(n + vec3(p.x * out_.y, 0.0, -p.y * out_.y) / max(r, 0.1) * bend);
    float lay = drift(p * 0.24);
    float snow = smoothstep(0.30, 0.52, lay * 0.62 + (r - 3.3) * 0.26 + (1.0 - dome) * 0.20);
    vec3 white = mix(vec3(0.70, 0.78, 0.92), vec3(0.86, 0.90, 0.96), lay);
    vec3 colour = own * light;
    colour += mirroredFrom(vWorld, reflect(-eye, bent), 1.6) * fresnel(dot(bent, eye), 0.05, 0.6) * (0.35 + dome);
    float spark = step(0.996, dice2(floor(p * 240.0))) * pow(dice2(floor(p * 240.0) + floor(eye.xz * 14.0)), 3.0);
    colour = mix(colour, white * light * (1.0 + spark * 6.0), snow);`,
  // Paving about the stage, and beyond it grass, with flowers in it.
  6: /* glsl */ `
    vec2 p = vUv2;
    vec3 light = fallen(n);
    float r = length(p);
    float ring = floor((r - 1.62) / 0.52);
    float many = max(6.0, floor(6.2831853 * (1.62 + (ring + 0.5) * 0.52) / 0.66));
    float place = (atan(p.y, p.x) / 6.2831853 + 0.5) * many + 0.41 * ring;
    float key = floor(place) + ring * 71.0;
    vec4 t = texture2D(stoneMap, p * 0.36 + dice1(key));
    vec3 own = mix(vec3(0.50, 0.49, 0.44), vec3(0.62, 0.60, 0.54), t.r) * (0.84 + 0.3 * dice1(key + 1.0));
    float joint = max(line((fract((r - 1.62) / 0.52 + 0.5) - 0.5) * 0.52, 0.012), line((fract(place + 0.5) - 0.5) / many * 6.2831853 * r, 0.012));
    // Grass between the stones, and then only grass.
    vec4 blade = texture2D(woodMap, p.yx * vec2(1.6, 0.5) + 0.2 * drift(p * 0.4));
    vec4 other = texture2D(woodMap, p * vec2(1.3, 0.45) + 0.6);
    vec3 grass = mix(vec3(0.045, 0.105, 0.018), vec3(0.155, 0.270, 0.050), blade.b * 0.6 + other.b * 0.4) * (0.7 + 0.6 * drift(p * 0.5));
    vec2 cell = floor(p * 7.0);
    vec2 spot = dice22(cell);
    float bud = length(p * 7.0 - cell - 0.2 - 0.6 * spot);
    vec3 petal = spot.x > 0.66 ? vec3(0.92, 0.88, 0.80) : spot.x > 0.33 ? vec3(0.86, 0.62, 0.10) : vec3(0.52, 0.30, 0.62);
    grass = mix(grass, petal, (1.0 - past(bud - 0.10 - 0.03 * cos(atan(p.y * 7.0 - cell.y - 0.2 - 0.6 * spot.y, p.x * 7.0 - cell.x - 0.2 - 0.6 * spot.x) * 5.0))) * step(0.72, fract(spot.y * 37.0)));
    float meadow = smoothstep(3.42, 3.62, r + 0.35 * (drift(p * 0.6) - 0.5));
    own = mix(own, grass, max(meadow, joint * 0.85));
    vec3 colour = own * light;`,
  // Oak in herringbone, and a pale round carpet.
  7: /* glsl */ `
    vec2 p = vUv2;
    vec3 light = fallen(n);
    float wide = 0.092;
    vec2 h = mat2(0.70710678, 0.70710678, -0.70710678, 0.70710678) * p / wide;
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
    vec4 t = textureGrad(woodMap, on * wide * grain + vec2(dice1(key), dice1(key + 5.0)), dFdx(p) * grain, dFdy(p) * grain);
    vec3 own = mix(vec3(0.27, 0.160, 0.082), vec3(0.47, 0.310, 0.175), t.r * 0.6 + t.b * 0.4);
    own *= (0.80 + 0.36 * dice1(key + 2.0)) * (1.0 - 0.35 * t.g);
    vec2 far = min(on, vec2(4.0, 1.0) - on) * wide;
    own *= 1.0 - 0.5 * line(min(far.x, far.y), 0.0012);
    float gloss = 0.65;
    vec4 rug = carpet(p, 1.72, 3.85, vec3(0.52, 0.50, 0.46), vec3(0.075, 0.130, 0.250), vec3(0.62, 0.58, 0.50));
    own = mix(own, rug.rgb, rug.a);
    gloss *= 1.0 - rug.a;
    vec3 colour = own * light;
    ${SHINY}`,
}

/** The material of one kind of surface in one of the rooms. */
export function fitting(kind, room, shared, leaf = false) {
  const body = BODY[kind] ?? BODY.stone
  return new THREE.ShaderMaterial({
    name: `room ${kind}`,
    uniforms: shared,
    defines: { ROOM: room, ...(leaf ? { LEAF: 1 } : {}) },
    side: kind === "green" || kind === "cloth" ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform vec3 skyLight;
      ${ROOM_LIGHT}
      ${HEAD}
      ${kind === "floor" ? CARPET : ""}
      void main() {
        vec3 n = normalize(vNormal2);
        vec3 eye = normalize(cameraPosition - vWorld);
        ${typeof body === "function" ? body(room) : body}
        ${FINISH}
      }`,
  })
}

/** How much light each surface throws back, about, where nobody looks closely. */
const PLAIN = {
  stone: [0.62, 0.53, 0.41],
  wood: [0.17, 0.085, 0.043],
  floor: [0.3, 0.24, 0.17],
  brass: [0.5, 0.35, 0.16],
  coffer: [0.1, 0.15, 0.27],
  leather: [0.05, 0.1, 0.075],
  paper: [0.75, 0.7, 0.58],
  mirror: [0.03, 0.03, 0.035],
  water: [0.02, 0.05, 0.06],
  green: [0.1, 0.19, 0.05],
  snow: [0.8, 0.84, 0.92],
  town: [0.62, 0.55, 0.44],
  cloth: [0.75, 0.7, 0.6],
}

/**
 * One plain shader for every surface of a room, for the picture of it that shines in its floor:
 * `of` gives the material for a kind, and `light` is how strong the two lights of the room are.
 */
export function probe(room, shared) {
  const light = { value: new THREE.Vector2() }
  const made = new Map()
  const material = (kind) =>
    new THREE.ShaderMaterial({
      name: "room probe",
      uniforms: {
        ...shared,
        both: light,
        own: { value: new THREE.Vector3(...(PLAIN[kind] ?? PLAIN.stone)) },
        shines: { value: kind === "sky" ? 2 : kind === "lamp" || kind === "glass" ? 1 : 0 },
      },
      defines: { ROOM: room },
      side: kind === "green" || kind === "cloth" ? THREE.DoubleSide : THREE.FrontSide,
      vertexShader: /* glsl */ `
        attribute vec2 light;
        attribute vec4 tint;
        varying vec2 vLight;
        varying vec4 vTint;
        varying vec3 vWay;
        void main() {
          vLight = light;
          vTint = vec4(tint.rgb * 2.0, tint.a);
          vWay = position - vec3(0.0, 1.7, 0.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D dayMap;
        uniform sampler2D dayBroad;
        uniform sampler2D lampMap;
        uniform sampler2D lampBroad;
        uniform sampler2D stoneMap;
        uniform vec2 mapPeak;
        uniform vec2 both;
        uniform vec3 skyLight;
        uniform vec3 own;
        uniform int shines;
        uniform float time;
        varying vec2 vLight;
        varying vec4 vTint;
        varying vec3 vWay;
        ${HEAVEN}
        vec3 rebuilt(sampler2D broad, sampler2D fine, vec2 at) {
          vec3 b = texture2D(broad, at).rgb;
          float f = texture2D(fine, at).r;
          float most = b.r * b.r;
          vec3 hue = vec3(b.g, 1.0 - b.g - b.b, b.b);
          return hue * (most * most * f * f * f / dot(hue, vec3(0.2126, 0.7152, 0.0722)));
        }
        void main() {
          vec3 colour;
          if (shines == 2) colour = heaven(normalize(vWay)) * skyLight * step(0.001, both.x);
          else if (shines == 1) colour = vTint.rgb * min(vTint.a * 200.0, 24.0) * both.x;
          else colour = own * vTint.rgb * (rebuilt(dayBroad, dayMap, vLight) * mapPeak.x * both.x + rebuilt(lampBroad, lampMap, vLight) * mapPeak.y * both.y);
          gl_FragColor = vec4(colour, 1.0);
        }`,
    })
  return {
    light,
    of(kind) {
      if (!made.has(kind)) made.set(kind, material(kind))
      return made.get(kind)
    },
    dispose() {
      for (const one of made.values()) one.dispose()
    },
  }
}
