// Start-up, the reader's place on the shelf, and every way of moving along it.
//
// A place on the shelf is a number: whole numbers are books, and the shelf is a
// ring, so place 0 and place `count` are the same book. `position` is where the
// reader is now, `target` where the shelf is heading.

import { Shelf } from "./scene.js"
import { createUI } from "./ui.js"
import { clamp, lerp, prefersReducedMotion } from "./util.js"

const mod = (value, n) => ((value % n) + n) % n
const around = (value, n) => mod(value + n / 2, n) - n / 2

/** One step of a critically damped spring: quick, and it never overshoots. */
function spring(value, velocity, target, omega, dt) {
  const offset = value - target
  const decay = Math.exp(-omega * dt)
  const carry = velocity + omega * offset
  return [target + (offset + carry * dt) * decay, (velocity - omega * carry * dt) * decay]
}

async function loadCatalog() {
  const response = await fetch("data/books.json")
  if (!response.ok) throw new Error(`The catalog did not load (${response.status}).`)
  const data = await response.json()
  if (!data.books?.length || !data.rebbes?.length) throw new Error("The catalog is empty.")
  return data
}

function catalogBase() {
  const base = document.querySelector('meta[name="shelf:catalog-base"]')?.content || "catalog/"
  return base.endsWith("/") ? base : base + "/"
}

async function start() {
  const canvas = document.getElementById("shelf")
  let data
  try {
    data = await loadCatalog()
  } catch (error) {
    const notice = document.getElementById("notice")
    notice.hidden = false
    notice.textContent = `${error.message} Reload the page to try again.`
    return
  }
  const { books, rebbes } = data
  const count = books.length
  const slugs = new Map(books.map((book, index) => [book.slug, index]))
  const still = prefersReducedMotion()

  const state = {
    position: 0,
    target: 0,
    velocity: 0,
    active: 0, // the book turned to face the reader, or -1 while the shelf is moved
    hover: -1,
    detail: false,
    sheet: null,
    spin: 0,
    spinVelocity: 0,
    pointerX: 0,
    pointerY: 0,
    drag: null,
  }

  const ui = createUI({
    books,
    rebbes,
    catalogBase: catalogBase(),
    on: {
      go: (index) => (index === state.active && !state.detail ? openBook(index) : goTo(index)),
      step: (by) => step(by),
      open: () => openBook(shownIndex()),
      close: () => close(),
      rebbe: (n) => {
        const first = books.findIndex((book) => book.rebbe === n)
        if (first < 0) return
        if (state.sheet || state.detail) {
          goTo(first, { instant: true })
          navigate("")
        } else goTo(first)
      },
    },
  })

  let shelf = null
  try {
    shelf = new Shelf(canvas, books, rebbes)
  } catch (error) {
    console.error("The 3D shelf could not start:", error)
    document.body.classList.add("no-webgl")
    ui.notice(
      'This browser could not draw the shelf in 3D. Every work is in the <a href="#index">index</a>.',
    )
  }

  /* ------------------------------------------------------------- places */

  const shownIndex = () =>
    state.active >= 0 ? state.active : mod(Math.round(state.position), count)

  /** Keep the numbers small: fold whole laps of the ring out of position and target. */
  function fold() {
    const lap = Math.floor(state.position / count) * count
    state.position -= lap
    state.target -= lap
  }

  function goTo(index, { instant = false } = {}) {
    index = mod(index, count)
    fold()
    state.target = Math.round(state.position + around(index - state.position, count))
    state.active = index
    if (instant || still) {
      state.position = state.target
      state.velocity = 0
    }
  }

  function step(by) {
    const from = state.active >= 0 ? state.active : Math.round(state.target)
    if (state.detail) navigate(books[mod(from + by, count)].slug)
    else goTo(from + by)
  }

  /* ------------------------------------------------------------- routes */

  // The address after the # is the whole route: a book's slug, "index", "about",
  // or nothing for the shelf.
  let returnTo = ""

  function navigate(name) {
    if (decodeURIComponent(location.hash.slice(1)) === name) applyRoute()
    else location.hash = name
  }

  function openBook(index) {
    navigate(books[mod(index, count)].slug)
  }

  function close() {
    if (state.sheet) navigate(returnTo)
    else navigate("")
  }

  function applyRoute({ first = false } = {}) {
    const name = decodeURIComponent(location.hash.slice(1))
    const sheet = name === "index" || name === "about" ? name : null
    const book = slugs.get(name)

    if (sheet) {
      // A sheet opens over whatever was there, and closes back to it.
      if (!state.sheet) returnTo = state.detail ? books[state.active].slug : ""
      state.sheet = sheet
      ui.setSheet(sheet)
      return
    }
    const cameFromSheet = Boolean(state.sheet)
    state.sheet = null
    ui.setSheet(null)

    if (book !== undefined) {
      const jump = first || cameFromSheet || Math.abs(around(book - state.position, count)) > 6
      goTo(book, { instant: jump })
      if (!state.detail || state.active !== book || first) state.spin = 0
      state.spinVelocity = 0
      state.detail = true
      state.hover = -1
      ui.renderDetail(book)
      ui.setDetail(true, { focus: !first })
      document.title = `${books[book].title} \u00B7 Chabad Library`
    } else {
      if (state.detail) {
        // Unwind by the short way round.
        state.spin = around(state.spin, Math.PI * 2)
        state.spinVelocity = 0
      }
      state.detail = false
      ui.setDetail(false, { focus: !first })
      if (state.active < 0) goTo(Math.round(state.target))
      document.title = "Chabad Library"
    }
  }

  window.addEventListener("hashchange", () => applyRoute())

  /* ------------------------------------------------------------ pointer */

  const cmPerPx = () => shelf?.cmPerPx ?? 0.05
  const restFocus = (place) => (shelf ? shelf.restFocus(place) : place * 4)
  const restPosition = (x) => (shelf ? shelf.restPosition(x) : x / 4)

  canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return
    canvas.setPointerCapture(event.pointerId)
    state.drag = {
      id: event.pointerId,
      kind: state.detail ? "spin" : "shelf",
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastTime: event.timeStamp,
      speed: 0, // pixels per millisecond, smoothed
      moved: false,
      from: 0,
    }
  })

  canvas.addEventListener("pointermove", (event) => {
    const drag = state.drag
    if (!drag || drag.id !== event.pointerId) {
      if (event.pointerType === "mouse") hoverAt(event)
      return
    }
    const dx = event.clientX - drag.startX
    if (!drag.moved) {
      if (Math.abs(dx) < 6) return
      drag.moved = true
      drag.startX = event.clientX
      canvas.classList.add("is-dragging")
      state.hover = -1
      if (drag.kind === "shelf") {
        state.active = -1
        drag.from = restFocus(state.position)
      } else drag.from = state.spin
      return
    }
    const elapsed = Math.max(1, event.timeStamp - drag.lastTime)
    drag.speed = lerp(drag.speed, (event.clientX - drag.lastX) / elapsed, 0.4)
    drag.lastX = event.clientX
    drag.lastTime = event.timeStamp
    if (drag.kind === "shelf") {
      state.position = state.target = restPosition(drag.from - dx * cmPerPx())
      state.velocity = 0
    } else {
      state.spin = drag.from + dx * 0.0082
      state.spinVelocity = 0
    }
  })

  function release(event) {
    const drag = state.drag
    if (!drag || drag.id !== event.pointerId) return
    state.drag = null
    canvas.classList.remove("is-dragging")
    if (event.type === "pointercancel") {
      if (drag.moved && drag.kind === "shelf") goTo(Math.round(state.position))
      return
    }
    if (!drag.moved) {
      // A click: choose the book under the pointer, or open the chosen one.
      if (state.detail || !shelf) return
      const box = canvas.getBoundingClientRect()
      const hit = shelf.pick(event.clientX - box.left, event.clientY - box.top)
      if (hit < 0) return
      if (hit === state.active) openBook(hit)
      else goTo(hit)
      return
    }
    const speed = event.timeStamp - drag.lastTime > 90 ? 0 : drag.speed
    if (drag.kind === "shelf") {
      // Let go mid-swing and the shelf carries on a little, then a book turns out.
      const thrown = restFocus(state.position) - speed * 190 * cmPerPx()
      goTo(Math.round(restPosition(thrown)))
    } else {
      state.spinVelocity = clamp(speed * 1000 * 0.0082, -9, 9)
    }
  }
  canvas.addEventListener("pointerup", release)
  canvas.addEventListener("pointercancel", release)

  let hoverQueued = null
  function hoverAt(event) {
    hoverQueued = event
  }
  function resolveHover() {
    const event = hoverQueued
    hoverQueued = null
    if (!event || !shelf || state.detail || state.sheet || state.drag) return
    const box = canvas.getBoundingClientRect()
    const hit = shelf.pick(event.clientX - box.left, event.clientY - box.top)
    state.hover = hit
    canvas.classList.toggle("is-pointing", hit >= 0)
  }
  canvas.addEventListener("pointerleave", () => {
    state.hover = -1
    hoverQueued = null
    canvas.classList.remove("is-pointing")
  })

  window.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return
    state.pointerX = (event.clientX / window.innerWidth) * 2 - 1
    state.pointerY = (event.clientY / window.innerHeight) * 2 - 1
  })
  document.documentElement.addEventListener("pointerleave", () => {
    state.pointerX = state.pointerY = 0
  })

  // The wheel moves along the shelf. Books stay shut while it turns, and when it
  // stops the nearest one turns out.
  let wheelRest = 0
  window.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey || state.sheet) return
      if (state.detail) {
        // Over the book, the wheel still reads its page.
        if (event.target === canvas) document.getElementById("detail").scrollTop += event.deltaY
        return
      }
      event.preventDefault()
      let delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      if (event.deltaMode === 1) delta *= 18
      else if (event.deltaMode === 2) delta *= window.innerHeight
      delta = clamp(delta, -260, 260)
      state.active = -1
      state.hover = -1
      state.target = restPosition(restFocus(state.target) + delta * cmPerPx() * 0.9)
      clearTimeout(wheelRest)
      wheelRest = setTimeout(() => {
        if (state.active < 0 && !state.drag) goTo(Math.round(state.target))
      }, 170)
    },
    { passive: false },
  )

  /* ----------------------------------------------------------- keyboard */

  window.addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const typing = event.target.matches?.("input, textarea, select")
    if (event.key === "Escape") {
      if (state.sheet || state.detail) {
        event.preventDefault()
        close()
      }
      return
    }
    if (typing || state.sheet) return
    const onControl = event.target.closest?.("a, button")
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault()
        step(1)
        break
      case "ArrowLeft":
        event.preventDefault()
        step(-1)
        break
      case "Home":
        if (!state.detail) {
          event.preventDefault()
          goTo(0)
        }
        break
      case "End":
        if (!state.detail) {
          event.preventDefault()
          goTo(count - 1)
        }
        break
      case "Enter":
      case " ":
        if (!state.detail && !onControl) {
          event.preventDefault()
          openBook(shownIndex())
        }
        break
      case "/":
        event.preventDefault()
        navigate("index")
        break
      default:
        if (!state.detail && /^[1-9]$/.test(event.key)) {
          const first = books.findIndex((book) => book.rebbe === Number(event.key))
          if (first >= 0) goTo(first)
        }
    }
  })

  /* -------------------------------------------------------------- frame */

  function resize() {
    shelf?.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio, ui.titleLine())
    ui.measure()
  }
  window.addEventListener("resize", resize)

  const view = {}
  let last = performance.now()
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
    last = now
    if (!state.drag?.moved || state.drag.kind !== "shelf") {
      ;[state.position, state.velocity] = spring(
        state.position,
        state.velocity,
        state.target,
        9.5,
        dt,
      )
      if (Math.abs(state.position - state.target) < 0.0004 && Math.abs(state.velocity) < 0.002) {
        state.position = state.target
        state.velocity = 0
      }
    }
    if (state.drag?.kind !== "spin" || !state.drag.moved) {
      state.spin += state.spinVelocity * dt
      state.spinVelocity *= Math.exp(-2.8 * dt)
      if (Math.abs(state.spinVelocity) < 0.002) state.spinVelocity = 0
    }
    if (hoverQueued) resolveHover()

    view.position = state.position
    view.active = state.active
    view.hover = state.hover
    view.detail = state.detail
    view.spin = state.spin
    view.pointerX = state.detail || state.sheet ? 0 : state.pointerX
    view.pointerY = state.detail || state.sheet ? 0 : state.pointerY
    view.still = still
    shelf?.update(dt, view)

    ui.setCurrent(state.detail ? state.active : mod(Math.round(state.position), count))
    ui.frame(dt, state.position)
    requestAnimationFrame(frame)
  }

  /* -------------------------------------------------------------- begin */

  // Open at the Tanya, the first book of the library, unless the address names one.
  const opening = slugs.get("tanya") ?? 0
  goTo(opening, { instant: true })
  resize()
  applyRoute({ first: true })
  ui.setCurrent(shownIndex())
  ui.frame(0, state.position)

  // The ribbon is measured again whenever a typeface arrives.
  document.fonts?.addEventListener?.("loadingdone", () => ui.measure())
  await shelf?.loadFonts()
  ui.measure()
  if (shelf && !still && !state.detail) shelf.startIntro(state.active)
  last = performance.now()
  requestAnimationFrame(frame)
  requestAnimationFrame(() => document.body.classList.add("is-ready"))
  window.__shelf = { state, shelf } // for checking the page from the console
}

start()
