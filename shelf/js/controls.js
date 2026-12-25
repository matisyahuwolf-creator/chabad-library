// Hands and feet: what a finger, a mouse, a trackpad and a keyboard do in the hall, with a
// book in the hand, and over an open one.
//
// In the hall a drag looks round, as if one had hold of the room; a tap on the floor walks
// there and a tap on a bay walks into it; holding still walks on for as long as it is held;
// the wheel and a pinch step nearer or back. Before a case, a finger runs along the books.
// Before an idea in one of the secret rooms, whatever is done is done to the letters.

import { haptic } from "./haptics.js"
import { LOW, clamp, damp, lerp } from "./util.js"
import { standing } from "./walk.js"

const DEG = Math.PI / 180
const SLOP = { mouse: 5, touch: 9, pen: 7 } // pixels a tap may stray
const HOLD = 300 // milliseconds until holding still is walking
const FINGER = 0.012 // metres added round a book for a fingertip
const TAP = 350 // and until a press on the letters is no longer a tap
const FASTER = 1.75
const MIDDLE = [0.17, 0.09] // how far to each side the middle goes: over one page, over two

/**
 * @param canvas  what is touched
 * @param app     the page: where the visitor is, and everything they can do (main.js)
 */
export function createControls(canvas, app) {
  const { walk, world, finger } = app
  const thought = document.getElementById("thought")
  const fingers = new Map()
  const keys = new Set()
  const glide = { x: 0, y: 0 } // what is left of the last sweep of a look, pixels a second
  let drag = null
  let pinch = null
  let holding = 0
  let hover = null // where the mouse rests, or null
  let hoverStale = false
  let steering = false

  /** How far the head turns for a pixel: the room keeps under the finger, and a little more. */
  const perPixel = (type) =>
    ((2 * Math.tan((walk.fov * DEG) / 2)) / innerHeight) * (type === "mouse" ? 1.2 : 1.45)
  const look = (dx, dy, type) => walk.look(dx * perPixel(type), dy * perPixel(type))

  /* ---------------------------------------------------------------- pointer */

  /** Whether one stands at a place in a secret room: before an idea, or at the table. */
  const placed = () => app.mode === "stage" || app.mode === "table"
  const looks = () => app.mode === "hall" || app.mode === "table"

  function drop() {
    clearTimeout(holding)
    finger.on = false
    if (drag?.kind === "walk") walk.steer(0, 0)
    if (drag) {
      try {
        canvas.releasePointerCapture(drag.id)
      } catch {
        // The pointer had already gone.
      }
    }
    drag = pinch = null
    canvas.classList.remove("is-dragging")
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return
    // A press on the picture takes the keyboard away from whatever button had it.
    document.activeElement?.blur?.()
    fingers.set(event.pointerId, [event.clientX, event.clientY])
    canvas.setPointerCapture(event.pointerId)
    app.stirred()
    if (fingers.size === 2) {
      // A second finger: whatever the two go on to do is not a tap.
      drop()
      const [a, b] = [...fingers.values()]
      pinch = { from: Math.hypot(a[0] - b[0], a[1] - b[1]) }
      pinch.last = pinch.from
      return
    }
    if (fingers.size > 2 || pinch) return
    glide.x = glide.y = 0
    const touch = event.pointerType !== "mouse"
    const { mode } = app
    drag = {
      id: event.pointerId,
      type: event.pointerType,
      touch,
      mode,
      kind: null,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
      began: event.timeStamp,
      speedX: 0, // pixels a second, smoothed
      speedY: 0,
      copy: null,
    }
    if (mode === "stage") {
      drag.kind = "touch"
      Object.assign(finger, { on: true, over: !touch, x: event.clientX, y: event.clientY })
    }
    if (mode !== "hall") return
    const seen = world.under(event.clientX, event.clientY, touch ? FINGER : 0)
    if (app.near && seen.copy) drag.copy = seen.copy
    clearTimeout(holding)
    if (drag.copy || (app.near && seen.deep)) return
    holding = setTimeout(() => {
      if (!drag || drag.kind || app.mode !== "hall") return
      drag.kind = "walk"
      walk.steer(1, 0)
      world.marker.at(null)
      haptic("light")
    }, HOLD)
  })

  canvas.addEventListener("pointermove", (event) => {
    if (fingers.has(event.pointerId)) {
      fingers.set(event.pointerId, [event.clientX, event.clientY])
    }
    if (pinch) {
      if (fingers.size < 2) return
      const [a, b] = [...fingers.values()]
      const now = Math.hypot(a[0] - b[0], a[1] - b[1])
      if (app.mode === "hall") {
        walk.push((now - pinch.last) * 0.0085)
        app.strolled()
      }
      pinch.last = now
      return
    }
    if (!drag || drag.id !== event.pointerId) {
      if (event.pointerType === "mouse") {
        hover = [event.clientX, event.clientY]
        hoverStale = true
      }
      return
    }
    if (drag.kind === "touch") {
      finger.x = event.clientX
      finger.y = event.clientY
      return
    }
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    if (!drag.kind) {
      const far = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY)
      if (far < (SLOP[drag.type] ?? 9)) return
      clearTimeout(holding)
      if (drag.mode === "reading") drag.kind = "swipe"
      else if (drag.mode === "held") drag.kind = "spin"
      else drag.kind = drag.touch && drag.copy ? "browse" : "look"
      if (drag.kind !== "browse") canvas.classList.add("is-dragging")
      if (drag.kind === "look") world.marker.at(null)
      // What was moved to get here is not made up for in a jump.
      drag.x = event.clientX
      drag.y = event.clientY
      drag.time = event.timeStamp
      if (drag.kind === "browse") app.choose(drag.copy, { tick: true })
      return
    }
    const elapsed = Math.max(1, event.timeStamp - drag.time) / 1000
    drag.speedX = lerp(drag.speedX, dx / elapsed, 0.35)
    drag.speedY = lerp(drag.speedY, dy / elapsed, 0.35)
    drag.x = event.clientX
    drag.y = event.clientY
    drag.time = event.timeStamp
    if (drag.kind === "look" || drag.kind === "walk") look(dx, dy, drag.type)
    else if (drag.kind === "spin") app.spin(dx, 0)
    else if (drag.kind === "browse") {
      const { copy } = world.under(event.clientX, event.clientY, FINGER)
      if (copy) app.choose(copy, { tick: true })
    }
  })

  function release(event) {
    fingers.delete(event.pointerId)
    if (pinch) {
      if (fingers.size) return
      const by = pinch.last / Math.max(1, pinch.from)
      if (app.mode === "reading" && event.type !== "pointercancel") {
        if (by > 1.18) app.resize(1)
        else if (by < 0.85) app.resize(-1)
      }
      pinch = null
      return
    }
    if (!drag || drag.id !== event.pointerId) return
    const was = drag
    drop()
    if (event.type === "pointercancel" || was.mode !== app.mode) return
    const quiet = event.timeStamp - was.time > 90
    if (was.kind === "look" && !quiet && !app.still) {
      glide.x = clamp(was.speedX, -2600, 2600)
      glide.y = clamp(was.speedY, -1600, 1600)
    } else if (was.kind === "spin") {
      app.spin(0, quiet ? 0 : was.speedX)
    } else if (was.kind === "swipe") {
      // A stroke across carries the page with it, the way a leaf of this binding turns. A
      // stroke up or down the page is not one.
      const dx = event.clientX - was.startX
      const dy = event.clientY - was.startY
      if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        app.turn(Math.sign(dx) === app.dir ? 1 : -1)
        app.giveWay()
      }
    } else if (was.kind === "touch") {
      const far = Math.hypot(event.clientX - was.startX, event.clientY - was.startY)
      finger.tap = far < (SLOP[was.type] ?? 9) && event.timeStamp - was.began < TAP
    } else if (!was.kind) {
      if (was.mode === "reading") pressPage(event, was)
      else if (was.mode === "hall") press(event, was)
    }
    if (event.pointerType === "mouse") {
      hover = [event.clientX, event.clientY]
      hoverStale = true
    }
  }
  canvas.addEventListener("pointerup", release)
  canvas.addEventListener("pointercancel", release)
  canvas.addEventListener("contextmenu", (event) => event.preventDefault())
  canvas.addEventListener("pointerleave", () => {
    hover = null
    hoverStale = false
    finger.over = false
    world.marker.at(null)
    canvas.classList.remove("is-pointing")
  })

  /** A tap or a click in the hall. */
  function press(event, { touch }) {
    const seen = world.under(event.clientX, event.clientY, touch ? FINGER : 0)
    const { copy, floor, side } = seen
    if (seen.room || seen.door) app.secrets?.press(seen)
    else if (copy && app.near) {
      if (!touch || copy === app.chosen) app.take(copy)
      else app.choose(copy, { tick: true })
    } else if (copy) {
      app.visit(side, copy)
    } else if (floor) app.walkTo(floor)
    else if (app.standsAt(side)) app.choose(null)
    else app.visit(side)
  }

  /**
   * A tap or a click on a page turns to it: the side still to be read goes forward. With one
   * page showing, the two halves of the window stand for the two pages. A tap in the middle, or
   * beside the book, puts the bars away or brings them back.
   */
  function pressPage(event, { touch }) {
    const side = world.hand.readerSide(event.clientX, event.clientY)
    const state = world.hand.readerState()
    if (!state) return
    const off = Math.abs(event.clientX / innerWidth - 0.5)
    if (touch || matchMedia(LOW).matches) {
      if (!side || off < MIDDLE[state.single ? 0 : 1]) {
        app.hush()
        return
      }
    }
    if (!side) return
    if (!state.single) app.turn(side)
    else app.turn(event.clientX < innerWidth / 2 === app.dir > 0 ? 1 : -1)
    app.giveWay()
  }

  /** What the mouse rests on: a book stands forward, the floor shows where a step leads. */
  function rest() {
    hoverStale = false
    if (!hover || drag) return
    let pointing = false
    let place = null
    if (app.mode === "stage") {
      finger.over = true
      ;[finger.x, finger.y] = hover
    } else finger.over = false
    if (app.mode === "reading") pointing = world.hand.readerSide(...hover) !== 0
    else if (app.mode === "hall" && !app.sheet) {
      const { copy, floor, deep, side, door, spot } = world.under(...hover)
      if (copy) {
        pointing = true
        if (app.near && !app.secrets?.moved(copy.side)) app.choose(copy)
      } else if (door || spot) pointing = true
      else if (floor) place = standing(...floor, walk.door)
      else pointing = deep && !app.standsAt(side)
    }
    if (place && Math.hypot(place[0] - walk.x, place[1] - walk.z) < 0.7) place = null
    canvas.classList.toggle("is-pointing", pointing)
    world.marker.at(place)
  }

  addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return
    app.pointerX = (event.clientX / innerWidth) * 2 - 1
    app.pointerY = (event.clientY / innerHeight) * 2 - 1
  })
  document.documentElement.addEventListener("pointerleave", () => {
    app.pointerX = app.pointerY = 0
  })

  /* ------------------------------------------------------------------ wheel */

  const swipe = { sum: 0, peak: 0, low: 0, done: false, rest: 0 }

  /** Over an open book a sweep of the wheel or the trackpad turns one page. */
  function sweep(dx, dy) {
    clearTimeout(swipe.rest)
    swipe.rest = setTimeout(() => {
      swipe.sum = 0
      swipe.done = false
    }, 160)
    const across = Math.abs(dx) > Math.abs(dy)
    // Down is on, and across carries the page with it.
    const on = across ? -dx * app.dir : dy
    const size = Math.abs(on)
    if (swipe.done) {
      // A sweep that has turned its page may still be growing, and then goes on gliding for a
      // while. A new one shows as a push that is stronger than the glide had become.
      const gliding = swipe.low < swipe.peak * 0.6
      if (!gliding || size < 24 || size < swipe.low * 1.6 + 8) {
        if (size > swipe.peak) swipe.peak = swipe.low = size
        else swipe.low = Math.min(swipe.low, size)
        return
      }
      swipe.sum = 0
      swipe.done = false
    }
    swipe.sum += on
    if (Math.abs(swipe.sum) > 56) {
      swipe.done = true
      swipe.peak = swipe.low = size
      app.turn(Math.sign(swipe.sum))
    }
  }

  addEventListener(
    "wheel",
    (event) => {
      if (app.sheet || event.target !== canvas) {
        // Nothing outside the lists scrolls or zooms the page.
        if (event.ctrlKey && !app.sheet) event.preventDefault()
        return
      }
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? innerHeight : 1
      const dx = clamp(event.deltaX * unit, -260, 260)
      const dy = clamp(event.deltaY * unit, -260, 260)
      if (app.mode === "reading") {
        if (!event.ctrlKey) sweep(dx, dy)
      } else if (app.mode === "held") {
        document.getElementById("book").scrollTop += dy
      } else if (placed()) {
        thought.scrollTop += dy
      } else {
        app.stirred()
        if (event.ctrlKey) walk.push(-dy * 0.012)
        else if (Math.abs(dy) >= Math.abs(dx)) walk.push(dy * 0.0026)
        else walk.look(-dx * 0.0016, 0)
        if (event.ctrlKey || Math.abs(dy) >= Math.abs(dx)) app.strolled()
        hoverStale = Boolean(hover)
      }
    },
    { passive: false },
  )

  /* --------------------------------------------------------------- keyboard */

  const WALKING = new Set(["KeyW", "KeyA", "KeyS", "KeyD"])
  const ARROWS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"])

  addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === "Escape") {
      if (app.escape()) event.preventDefault()
      return
    }
    if (event.target.matches?.("input, textarea, select") || app.sheet) return
    const onControl = event.target.closest?.("a, button")
    // A key held down does a thing once, and does not go on to act on what came of it.
    const held = event.repeat && (event.key === "Enter" || event.key === " ")
    if (event.key === "/") {
      event.preventDefault()
      app.openIndex()
      return
    }
    if (app.mode === "reading") {
      // The arrows follow the page: left for the page on the left.
      const turn = {
        ArrowLeft: () => app.turn(app.dir),
        ArrowRight: () => app.turn(-app.dir),
        ArrowDown: () => app.turn(1),
        ArrowUp: () => app.turn(-1),
        PageDown: () => app.turn(1),
        PageUp: () => app.turn(-1),
        " ": () => app.turn(event.shiftKey ? -1 : 1),
        Home: () => app.toEnd(false),
        End: () => app.toEnd(true),
      }[event.key]
      // In the list beside the book, the keys move about the list.
      if (!turn || (event.key === " " && onControl) || event.target.closest?.(".panel")) return
      event.preventDefault()
      if (!held) turn()
      return
    }
    if (app.mode === "held") return
    const { secrets } = app
    if (/^[1-7]$/.test(event.key)) {
      if (secrets?.inside) secrets.goTo(Number(event.key))
      else app.visit(Number(event.key) - 1)
      return
    }
    if (placed()) {
      const does = {
        ArrowLeft: () => secrets.step(-1),
        ArrowRight: () => secrets.step(1),
        ArrowUp: () => (thought.scrollTop -= 60),
        ArrowDown: () => (thought.scrollTop += 60),
        Enter: () => secrets.show(),
        " ": () => secrets.show(),
      }[event.key]
      if (!does || ((event.key === "Enter" || event.key === " ") && onControl)) return
      event.preventDefault()
      if (!held) does()
      return
    }
    if ((event.key === "Enter" || event.key === " ") && !onControl) {
      event.preventDefault()
      if (held || secrets?.inside) return
      if (app.near && app.chosen) app.take(app.chosen)
      else if (!app.near) app.enter()
      return
    }
    const arrow = ARROWS.has(event.key)
    if (arrow && app.near) {
      event.preventDefault()
      // Enter is then for the book, and no longer for a button that was pressed before.
      onControl?.blur()
      const [across, down] = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }[event.key]
      app.stepTo(across, down)
      return
    }
    if (arrow || WALKING.has(event.code)) {
      event.preventDefault()
      keys.add(arrow ? event.key : event.code)
      keys.fast = event.shiftKey
      app.stirred()
    }
  })
  addEventListener("keyup", (event) => {
    keys.delete(event.code)
    keys.delete(event.key)
    if (event.key === "Shift") keys.fast = false
  })
  addEventListener("blur", () => keys.clear())

  function steer() {
    const on = (key) => (keys.has(key) ? 1 : 0)
    const ahead = on("KeyW") + on("ArrowUp") - on("KeyS") - on("ArrowDown")
    const across = on("KeyD") - on("KeyA")
    const turn = on("ArrowRight") - on("ArrowLeft")
    if (!ahead && !across && !turn) {
      if (steering) walk.steer(0, 0, 0)
      steering = false
      return
    }
    const pace = keys.fast ? FASTER : 1
    steering = true
    walk.steer(clamp(ahead, -1, 1) * pace, across * pace, turn)
    if (ahead || across) app.strolled()
  }

  /* ------------------------------------------------------------------ frame */

  return {
    drop,
    /** Called every frame. `moved` is whether the visitor has moved since the last. */
    update(dt, moved) {
      if (app.mode === "hall" && !app.sheet) steer()
      else if (steering || keys.size) {
        keys.clear()
        steer()
      }
      if (drag?.kind === "walk") app.strolled()
      if (glide.x || glide.y) {
        if (looks()) look(glide.x * dt, glide.y * dt, "touch")
        glide.x = damp(glide.x, 0, 4.2, dt)
        glide.y = damp(glide.y, 0, 5.5, dt)
        if (Math.hypot(glide.x, glide.y) < 4 || !looks()) glide.x = glide.y = 0
      }
      if ((hoverStale || moved) && hover) rest()
    },
    /** The mouse may be over something else now. */
    refresh() {
      hoverStale = Boolean(hover)
    },
  }
}
