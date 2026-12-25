// "Show me": what there is to do with each of the shapes in the secret rooms (forms.js), done
// once by a hand of light.
//
// Each is a list of moments [second, x, y, down]: where the hand is, in metres from the middle of
// the shape, and whether it presses from then until the next. Between them it moves evenly.
import { clamp, lerp } from "./util.js"

const SHORT = 0.35 // seconds up to which a press is a tap
const LIFTS = 0.7 // seconds the hand stays after the last of it

/** A press that begins at a second and is over at once. */
const tap = (at, x, y) => [
  [at, x, y, 1],
  [at + 0.14, x, y, 0],
]

/** The hand carried through a list of places at an even pace, pressing. */
const carried = (from, to, places) =>
  places.map(([x, y], i) => [
    lerp(from, to, i / (places.length - 1)),
    x,
    y,
    i < places.length - 1 ? 1 : 0,
  ])

const arc = (r, from, to, steps) =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = (lerp(from, to, i / steps) * Math.PI) / 180
    return [Math.cos(a) * r, Math.sin(a) * r]
  })

const DEMOS = {
  city: [
    [0, 0.8, -0.2, 0],
    ...carried(0.6, 5.4, [
      [0.5, 0],
      [-0.9, 0],
      [-0.9, 0],
      [0, 0],
      [0.95, 0],
      [0.95, 0],
    ]),
  ],
  flame: [
    [0, 0.6, -0.2, 0],
    ...carried(0.6, 2.4, [
      [0.1, 0],
      [-0.75, 0],
      [-0.75, 0],
    ]),
    [4.6, -0.75, 0, 0],
  ],
  world: [
    [0, 0.6, -0.2, 0],
    [0.6, 0.2, 0.1, 1],
    [3.6, 0.2, 0.1, 0],
  ],
  sun: [
    [0, 1.1, -0.7, 0],
    [0.6, 1.05, -0.95, 1],
    [2.8, -0.42, 0.34, 1],
    [3.8, -0.42, 0.34, 0],
  ],
  river: [
    [0, 0.5, -0.4, 0],
    [0.6, 0.05, 0, 1],
    [6.4, 0, 0.05, 0],
  ],
  sea: [
    [0, 0.8, 0, 0],
    ...carried(0.6, 3, [
      [0.8, 0.15],
      [-0.8, 0.2],
      [0.6, 0.1],
    ]),
    [5, 0.6, 0.1, 0],
  ],
  twoflames: [
    [0, 0, -0.4, 0],
    ...tap(0.7, 0.62, -0.1),
    [2.6, 0.62, -0.1, 0],
    ...tap(3.4, -0.62, -0.1),
    [6.5, -0.62, -0.1, 0],
  ],
  wheel: [[0, 0.2, -0.9, 0], ...carried(0.6, 2.8, arc(0.8, -85, 96, 14)), [4, -0.08, 0.8, 0]],
  body: [[0, 0.8, -0.6, 0], ...tap(0.8, 0.62, -0.2), [4, 0.62, -0.2, 0]],
  dam: [
    [0, 0.4, -0.5, 0],
    [0.6, 0.06, -0.1, 1],
    [4.2, 0.06, -0.1, 0],
    [6, 0.06, -0.1, 0],
  ],
  glass: [
    [0, -1.1, -0.9, 0],
    ...[-0.93, -0.31, 0.31, 0.93].flatMap((x, i) => tap(0.7 + i * 0.9, x, -0.55)),
    [5.6, 0.93, -0.55, 0],
  ],
  speech(form, time) {
    const [x, y] = form.at(time + 1.6)
    return [[0, 0, -0.7, 0], ...tap(1.6, x, y), [5, x, y, 0]]
  },
  over: [[0, 0.3, -0.7, 0], ...tap(0.7, 0, -0.2), [3, 0, -0.2, 0]],
  ark: [
    [0, 0.4, -0.9, 0],
    [0.6, 0.1, -0.9, 1],
    [4, 0.1, 0.1, 0],
  ],
  wood: [
    [0, 0.5, -0.6, 0],
    ...[0, 1, 2, 3].flatMap((i) => tap(0.7 + i * 1.3, 0, 0)),
    [7.4, 0, 0, 0],
  ],
  windows: [
    [0, 0.8, -0.7, 0],
    ...[
      [-0.5, 0.35],
      [0.42, 0.42],
      [0, -0.2],
      [0.72, -0.36],
      [-0.76, -0.4],
    ].flatMap(([x, y], i) => tap(0.7 + i * 0.75, x, y)),
    [5.4, -0.76, -0.4, 0],
  ],
  lamps: [
    [0, -1, -0.5, 0],
    ...carried(
      0.5,
      6.6,
      [-1, ...[0, 1, 2, 3, 4, 5, 6].map((k) => (k / 6 - 0.5) * 2)].map((w, i) =>
        i ? [w * 1.12, 0.42 + 0.3 * (1 - w * w)] : [-1, -0.4],
      ),
    ),
  ],
  spring: [[0, 0.5, -0.6, 0], ...[0, 1, 2, 3].flatMap((i) => tap(0.7 + i * 2, 0, 0)), [9, 0, 0, 0]],
  flint: [
    [0, -0.9, -0.6, 0],
    [0.6, -0.6, -0.4, 1],
    [3, -0.6, -0.4, 0],
    ...[0, 1, 2].flatMap((i) => tap(3.9 + i * 1.1, 0.6, -0.3)),
    [7.6, 0.6, -0.3, 0],
  ],
  rope: [[0, 0.5, -0.5, 0], ...tap(0.7, 0, 0.15), ...tap(3.1, 0, 0.15), [5, 0, 0.15, 0]],
  heavens: [
    [0, 0.4, 1, 0],
    [0.6, 0, 1.1, 1],
    [4.8, 0, -1.2, 1],
    [6.2, 0, -1.2, 0],
  ],
  boards: [[0, 0.5, -0.8, 0], ...tap(0.7, 0, 0), ...tap(3, 0, 0), [5.6, 0, 0, 0]],
  treasury: [[0, 0.5, -0.9, 0], ...tap(0.7, 0, -0.4), [3.6, 0, -0.4, 0]],
  cage: [
    [0, 0.7, -0.6, 0],
    [0.6, 0.3, 0, 1],
    [3.6, 0, 0.1, 0],
  ],
  three: [
    [0, 0.8, -0.4, 0],
    ...carried(0.7, 4.6, [
      [0.5, 0],
      [0.15, 0.1],
      [0, 0.05],
      [0, 0],
    ]),
  ],
  switch(form) {
    const [x, y] = form.at()
    return [
      [0, 0, 0, 0],
      [0.5, 0, 0, 1],
      [1.4, -x * 0.4, y * 0.6, 1],
      [2.6, x, y, 1],
      [2.9, x, y, 0],
      [4.6, x, y, 0],
    ]
  },
  oil: [
    [0, 0.6, 0.8, 0],
    ...tap(0.7, -0.35, 0.6),
    ...tap(1.9, 0.4, 0.6),
    ...tap(3.1, 0.05, 0.6),
    [6, 0.05, 0.6, 0],
  ],
  globe: [
    [0, 0.8, -0.5, 0],
    ...tap(0.7, 0.2, 0.15),
    ...tap(2, -0.35, -0.2),
    ...carried(3, 4.4, [
      [0.5, 0],
      [-0.4, 0],
    ]),
    [6, -0.4, 0, 0],
  ],
}

/**
 * Do it once. Gives a function that is told how much time has passed and answers with what the
 * shape is to be told (`hand`, as in forms.js), or with null when it is over.
 */
export function showing(id, form, time) {
  const moments = typeof DEMOS[id] === "function" ? DEMOS[id](form, time) : DEMOS[id]
  if (!moments) return null
  const long = moments[moments.length - 1][0]
  const hand = { on: false, tap: false, over: true, held: 0, x: 0, y: 0, dx: 0, dy: 0 }
  ;[, hand.x, hand.y] = moments[0]
  let now = 0
  return (dt) => {
    now += dt
    if (now > long + LIFTS) return null
    let i = 0
    while (i < moments.length - 1 && moments[i + 1][0] <= now) i++
    const [from, ax, ay, down] = moments[i]
    const [to, bx, by] = moments[i + 1] ?? [from + 1, ax, ay]
    const t = clamp((now - from) / Math.max(to - from, 1e-3), 0, 1)
    const eased = down ? t : t * t * (3 - 2 * t)
    const [x, y] = [lerp(ax, bx, eased), lerp(ay, by, eased)]
    const was = hand.on
    hand.on = Boolean(down)
    hand.tap = was && !hand.on && hand.held < SHORT
    hand.dx = was && hand.on ? x - hand.x : 0
    hand.dy = was && hand.on ? y - hand.y : 0
    hand.held = hand.on ? (was ? hand.held + dt : 0) : 0
    hand.x = x
    hand.y = y
    return hand
  }
}
