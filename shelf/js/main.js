// Start-up, and what the visitor is doing: walking about the hall, standing before a case
// with a book in the hand, or reading. The address after the # says which:
//
//   (nothing)     the hall
//   bay-3         before the books of the third Rebbe
//   tanya         a book in the hand: the slug of a work, or the id of one of its volumes
//   open-tanya    the same book, lying open
//   door-3        looking for the way into the secret room behind that Rebbe's case
//   room-3        in it (secrets.js has the places inside)
//   index, about  a sheet over whatever was there
//
// Going from one of these to another takes time: a book has to be put back before one can
// walk on, and a case walked up to before a book can be taken. What is wanted is written
// down at once, and `direct` does the next thing toward it whenever the hands are free.

import { createBars } from "./bars.js"
import { createChamber } from "./chamber.js"
import { createControls } from "./controls.js"
import { makeCopies } from "./copies.js"
import { SIDES, TURN } from "./hallmaterials.js"
import { haptic } from "./haptics.js"
import { loadHyphens } from "./hyphens.js"
import { PAGE_FONTS, polish } from "./pages.js"
import { Reading, SIZES } from "./reading.js"
import { createSecrets, placeIn } from "./secrets.js"
import { Texts } from "./texts.js"
import { createUI, whichOf } from "./ui.js"
import { LOW, clamp, damp, prefersReducedMotion, smoothstep } from "./util.js"
import { Walk, outTo, standing } from "./walk.js"
import { World } from "./world.js"

const NAME = "Chabad Library"
const NEAR = 2.75 // metres from the books at which one stands before them
const STEADY = 0.16 // seconds a bay is faced before the card speaks of it
const LEAP = 170 // milliseconds the picture is dark for, for whoever would rather not be moved

const around = (value, n) => value - n * Math.round(value / n)

async function loadCatalog() {
  const response = await fetch("data/books.json")
  if (!response.ok) throw new Error(`The catalog did not load (${response.status}).`)
  const data = await response.json()
  if (!data.books?.length || !data.rebbes?.length) throw new Error("The catalog is empty.")
  // The catalog is typed with straight quotation marks; the library shows printer's ones.
  const curl = (record, fields) => {
    for (const field of fields) if (record[field]) record[field] = polish(record[field])
  }
  for (const book of data.books) curl(book, ["title", "fullTitle", "gloss", "section"])
  for (const rebbe of data.rebbes) curl(rebbe, ["fullName", "relation", "headline"])
  return data
}

/** What is in the seven secret rooms. If it cannot be had, the library does without them. */
async function loadRooms() {
  try {
    const response = await fetch("data/rooms.json")
    const data = response.ok ? await response.json() : null
    return data?.rooms?.length === SIDES ? data : null
  } catch {
    return null
  }
}

function catalogBase() {
  const base = document.querySelector('meta[name="shelf:catalog-base"]')?.content || "catalog/"
  return base.endsWith("/") ? base : base + "/"
}

/** How much of daylight there is at this hour where the visitor is, from 0 to 1. */
function daylight(date = new Date()) {
  const hour = date.getHours() + date.getMinutes() / 60
  return smoothstep(6, 8, hour) * (1 - smoothstep(16.5, 19, hour))
}

async function start() {
  const canvas = document.getElementById("hall")
  const { body } = document
  const still = prefersReducedMotion()
  const texts = new Texts()
  let data
  let within = null // what is in the secret rooms
  try {
    ;[data, within] = await Promise.all([
      loadCatalog(),
      loadRooms(),
      texts.load(),
      loadHyphens("data/hyphens.json"),
    ])
  } catch (error) {
    body.classList.remove("is-loading")
    const notice = document.getElementById("notice")
    notice.hidden = false
    notice.textContent = `${error.message} Reload the page to try again.`
    return
  }
  const { books, rebbes } = data
  const copies = makeCopies(books, rebbes, (slug) => texts.of(slug))
  const byId = new Map(copies.map((copy) => [copy.id, copy]))
  // A work is known by its slug as well, and is then its first volume.
  for (const copy of copies) {
    if (copy.number === 0 && !byId.has(copy.book.slug)) byId.set(copy.book.slug, copy)
  }

  /* --------------------------------------------------- what the visitor is doing */

  const walk = new Walk()
  let world = null
  let reading = null
  let bars = null
  let controls = null
  let secrets = null
  let chamber = null

  const app = {
    walk,
    still,
    copy: null, // the book that is wanted in the hand
    read: false, // and whether it is to lie open
    sheet: null,
    chosen: null, // the book pointed at
    bound: null, // where to walk once the hands are free: { side, near }
    leaping: false,
    finger: { on: false, over: false, tap: false, x: 0, y: 0 }, // what touches the letters
    pointerX: 0,
    pointerY: 0,
    turned: 0, // how far the book in the hand has been turned round
    turning: 0,

    /** "hall", "held" or "reading"; in a secret room before an idea "stage", or "table". */
    get mode() {
      if (this.copy) return this.read ? "reading" : "held"
      if (world?.hand.copy) return "held"
      const spot = secrets?.spot ?? 0
      return spot > 4 ? "table" : spot ? "stage" : "hall"
    },
    get secrets() {
      return secrets
    },
    /** Whether the visitor stands before a case, with its books within reach. */
    get near() {
      return near
    },
    /** 1 for a Hebrew binding, whose pages run from right to left; -1 for an English one. */
    get dir() {
      return this.copy?.turn ?? 1
    },
    get world() {
      return world
    },

    standsAt: (side) => near && where.side === side,

    /** Point at a book, so that it stands forward. */
    choose(copy, { tick = false } = {}) {
      if (copy === app.chosen) return
      app.chosen = copy
      world.volumes.point(copy ? copy.index : -1)
      if (tick && copy) haptic("light")
    },

    /** The book `across` places along the row, or `down` rows further. */
    stepTo(across, down) {
      if (world.doors.how(where.side)) return
      const next = app.chosen ? neighbour(app.chosen, across, down) : middleOf(where.side)
      if (!next) return
      app.choose(next, { tick: true })
    },

    /** Take a book down, or while one looks for the way in, pull at it. */
    take(copy) {
      if (secrets?.pull(copy)) return
      app.choose(copy)
      haptic("firm")
      navigate(copy.id)
    },

    /** Walk to a bay. One already stood before is stepped back from. */
    visit(side, copy = null) {
      app.strolled()
      haptic("choice")
      app.choose(copy)
      if (current() === `bay-${side + 1}`) {
        if (walk.at !== side) app.bound = { side, near: true }
      } else navigate(`bay-${side + 1}`)
    },
    enter() {
      app.visit(where.faced)
    },
    leave() {
      haptic("light")
      app.choose(null)
      if (current().startsWith("bay-")) retreat("")
      else app.bound = { side: where.side, near: false }
    },

    /** Walk to a place on the floor. */
    walkTo(place) {
      const [x, z] = standing(...place, walk.door)
      const long = Math.hypot(x - walk.x, z - walk.z)
      if (long < 0.3) return
      haptic("light")
      app.choose(null)
      app.strolled()
      world.marker.go([x, z])
      go({ x, z, yaw: null, pitch: long > 2 ? 0.03 : walk.pitch, side: -1 })
    },

    spin(pixels, speed) {
      app.turned += pixels * 0.0082
      app.turning = clamp(speed * 0.0082, -9, 9)
    },
    turn(by) {
      const page = reading.page
      reading.turn(by)
      if (reading.page !== page) haptic("light")
    },
    toEnd(last) {
      reading.jump(last ? reading.count - 1 : 0)
    },
    /** The bars round the open book: away, or back. */
    hush() {
      haptic("light")
      bars.hush()
    },
    /** A page was turned by hand, and the bars are not what is wanted. */
    giveWay: () => bars.giveWay(),
    /** The type a size larger (1) or smaller (-1). */
    resize(by) {
      if (!reading.text) return
      const at = clamp(SIZES.indexOf(reading.size) + by, 0, SIZES.length - 1)
      if (SIZES[at] === reading.size) return
      haptic("choice")
      reading.setSize(SIZES[at])
    },

    openIndex: () => navigate("index"),
    /** Out of whatever is open. Returns whether there was anything. */
    escape() {
      if (app.sheet) close()
      else if (app.copy && app.read) {
        if (!bars.fold()) close()
      } else if (app.copy) close()
      else if (near && app.chosen) app.choose(null)
      else if (secrets?.escape()) return true
      else if (near) app.leave()
      else return false
      return true
    },

    /** The visitor has touched something. */
    stirred() {
      quietFor = 0
    },
    /** The visitor has begun to walk, and needs no telling how. */
    strolled() {
      if (hinting) {
        hinting = false
        ui.setHint("")
      }
      const now = current()
      if (now.startsWith("bay-") && walk.at < 0 && !walk.travelling && !app.bound) replace("")
    },
  }

  let where = walk.where()
  let near = false
  let quietFor = 0
  let hinting = false

  /* ---- the rows of a case ---- */

  const inRow = (side, row) =>
    copies.filter((copy) => copy.side === side && copy.row === row).sort((a, b) => a.x - b.x)
  const midOf = (copy) => copy.x + (copy.face ? copy.dims.w : copy.dims.t) / 2

  function neighbour(copy, across, down) {
    if (down) {
      const row = inRow(copy.side, copy.row + down)
      const at = midOf(copy)
      return row.sort((a, b) => Math.abs(midOf(a) - at) - Math.abs(midOf(b) - at))[0] ?? null
    }
    const row = inRow(copy.side, copy.row)
    const next = row[row.indexOf(copy) + across]
    if (next) return next
    // On from the end of a row to the start of the one below it, and back.
    const other = inRow(copy.side, copy.row + across)
    return other[across > 0 ? 0 : other.length - 1] ?? null
  }

  function middleOf(side) {
    const row = [1, 0, 2].map((n) => inRow(side, n)).find((list) => list.length)
    return row?.sort((a, b) => Math.abs(midOf(a) - 50) - Math.abs(midOf(b) - 50))[0] ?? null
  }

  /* --------------------------------------------------------------- the address */

  const current = () => {
    try {
      return decodeURIComponent(location.hash.slice(1))
    } catch {
      return ""
    }
  }
  const trail = [] // the addresses before this one, as far as this page made them
  let lately = current()
  let returning = 0 // waiting to see whether the way back leads where it should

  function navigate(name) {
    clearTimeout(returning)
    if (name === current()) apply()
    else location.hash = name
  }

  /** Change the address without another step in the browser's history. */
  function replace(name) {
    try {
      history.replaceState(null, "", `#${name}`)
      lately = name
    } catch {
      // Not allowed where this page is shown: then the address stays behind.
    }
  }

  /** Go on to `name` in place of where one is, so that the way back does not lead through it. */
  function swap(name) {
    if (name === current()) return
    replace(name)
    if (name === current()) apply()
    else navigate(name)
  }

  /** Close back to `name`, by the browser's own way back if that leads there. */
  function retreat(name) {
    if (trail[trail.length - 1] !== name) {
      navigate(name)
      return
    }
    history.back()
    clearTimeout(returning)
    returning = setTimeout(() => {
      if (current() !== name) location.hash = name
    }, 260)
  }

  addEventListener("hashchange", () => {
    clearTimeout(returning)
    const now = current()
    if (now === lately) return
    if (trail[trail.length - 1] === now) trail.pop()
    else trail.push(lately)
    lately = now
    apply()
  })

  /** What the address would be for what lies under a sheet. */
  const beneath = () =>
    app.copy
      ? `${app.read ? "open-" : ""}${app.copy.id}`
      : (secrets?.name ?? (walk.at >= 0 ? `bay-${walk.at + 1}` : ""))

  function close() {
    haptic("light")
    if (app.sheet) retreat(world ? beneath() : "")
    else if (app.copy && app.read) retreat(app.copy.id)
    else if (app.copy) {
      // Back to where it came from, however it was come to: a desk in a room, or its case.
      const last = trail[trail.length - 1]
      const own = last === "" || !world ? "" : `bay-${app.copy.side + 1}`
      retreat(secrets?.origin ?? own)
    }
  }

  function apply({ first = false } = {}) {
    controls?.drop()
    const name = current()
    const cameFrom = app.sheet
    if (name === "index" || name === "about") {
      app.sheet = name
      ui.setSheet(name, { focus: !first })
      return
    }
    app.sheet = null
    ui.setSheet(null, { focus: !first })
    const opens = name.startsWith("open-")
    const copy = byId.get(opens ? name.slice(5) : name) ?? null
    const place = within ? placeIn(name) : null
    const bay = /^bay-([1-7])$/.exec(name)
    const had = app.copy
    app.copy = copy
    app.read = Boolean(copy) && opens
    const heading = copy ? copy.book.title : place && !place.door && within.rooms[place.side].title
    document.title = heading ? `${heading} \u00B7 ${NAME}` : NAME
    if (!world) {
      withoutHall(copy, place)
      return
    }
    app.bound = null
    const sought = secrets?.seeking
    secrets?.heed(place, { copy, unseen: first || Boolean(cameFrom) })
    const side = bay ? Number(bay[1]) - 1 : place?.door ? place.side : -1
    if (copy) {
      if (copy !== had) app.turned = around(app.turned, Math.PI * 2)
      app.choose(copy)
      const far = walk.at !== copy.side || first
      // Behind the sheet that is just closing, the visitor is brought to the bay itself.
      if (far && (first || cameFrom)) approach(copy.side)
    } else if (side >= 0) {
      const far = walk.at !== side
      if (far && (first || cameFrom)) approach(side)
      // The search takes up more of the window, so that one stands a little otherwise.
      if (far || sought || secrets?.seeking) app.bound = { side, near: true }
    } else if (place) {
      app.choose(null)
    } else if (first) {
      // An address nothing answers to, as of a book that is not here, is the hall's.
      if (name) replace("")
      arrive()
    } else if (!had && walk.at >= 0 && !cameFrom) {
      app.bound = { side: walk.at, near: false }
    }
  }

  /* -------------------------------------------------------------------- moving */

  /** Where to stand before a case, so that its books lie in the free part of the window. */
  const before = (side) => secrets?.station(side) ?? walk.before(side, ui.hallRoom())

  /** Set out for a place, or for whoever would rather not be moved, be there. */
  function go(station) {
    if (!still) {
      walk.goTo(station)
      return
    }
    app.leaping = true
    canvas.classList.add("is-jumping")
    setTimeout(() => {
      walk.place(station)
      app.leaping = false
      canvas.classList.remove("is-jumping")
    }, LEAP)
  }

  /** Be a few steps from a bay, looking into it. */
  function approach(side) {
    const [x, z] = outTo(side, 5.6)
    walk.place({ x, z, yaw: side * TURN, pitch: 0.04, side: -1 })
  }

  /** Come into the hall. */
  function arrive() {
    const station = walk.entrance()
    walk.place(still ? station : { ...station, z: station.z + 1.1 })
    if (!still) walk.goTo(station)
  }

  /** Do the next thing toward what is wanted, whenever the hands and feet are free. */
  function direct() {
    const { hand } = world
    const { copy } = app
    if (app.leaping) return
    if (hand.copy && hand.copy !== copy) {
      if (hand.holding) {
        hand.putBack(copy || app.bound ? 1.5 : 1)
        reading.shut()
      }
      return
    }
    if (!copy) {
      if (reading.copy) reading.clear()
      if (secrets?.direct() || !app.bound) return
      const { side, near: close } = app.bound
      app.bound = null
      go(close ? before(side) : walk.facing(side))
      return
    }
    if (!hand.holding) {
      const desk = secrets?.deskOf(copy) ?? null
      if (!hand.copy && !desk) {
        if (walk.at !== copy.side || walk.apart) {
          go(before(copy.side))
          return
        }
        if (walk.travelling || (secrets && !secrets.stands(copy.side))) return
      }
      hand.take(copy, desk)
      reading.hold(copy)
    }
    if (app.read && !hand.wantRead) {
      if (pagesReady) hand.open(reading.open(), 0)
    } else if (!app.read && hand.wantRead) {
      hand.shut()
      reading.shut()
    }
  }

  /* ------------------------------------------------------------- the page around */

  const ui = createUI({
    books,
    rebbes,
    copies,
    catalogBase: catalogBase(),
    on: {
      bay(side) {
        if (!world) navigate("")
        else if (app.standsAt(side) && !app.copy && !app.sheet) app.leave()
        else app.visit(side)
      },
      enter: () => app.enter(),
      leave: () => app.leave(),
      before: () => app.stepTo(-1, 0),
      after: () => app.stepTo(1, 0),
      take: () => app.chosen && app.take(app.chosen),
      read() {
        haptic("firm")
        navigate(`open-${app.copy.id}`)
      },
      putBack() {
        close()
      },
      close,
      press: () => haptic("light"),
      light() {
        haptic("choice")
        world.hall.dayGoal = world.hall.dayGoal > 0.5 ? 0 : 1
        ui.setLight(world.hall.dayGoal > 0.5)
      },
    },
  })

  // The clues, and the panels of the secret rooms.
  const does =
    (what, otherwise = null) =>
    (...given) =>
      secrets ? secrets.does[what](...given) : otherwise?.()
  if (within) {
    chamber = createChamber({
      ...within,
      rebbes,
      titleOf(which) {
        const copy = typeof which === "string" ? byId.get(which) : which
        return { title: copy.book.title, line: whichOf(copy) }
      },
      on: {
        way: does("way"),
        pull: does("pull"),
        more: does("more"),
        help: does("help"),
        leaveOff: does("leaveOff"),
        spot: does("spot"),
        out: does("out"),
        back: does("back", () => navigate("")),
        before: does("before"),
        after: does("after"),
        ask: does("ask"),
        book: does("book", () => {}),
        show: does("show"),
      },
    })
  }

  /** Where no picture can be drawn, the index is the library. */
  function withoutHall(copy, place) {
    if (place) {
      ui.setHeld(false)
      ui.setSheet(null)
      chamber.plain(place.side)
      return
    }
    chamber?.leave()
    if (copy) {
      const { volume } = copy
      const files = (volume?.parts ?? []).map((part) => ({
        label: part.title || volume.name || copy.book.title,
        url: texts.link(part),
      }))
      ui.renderBook(copy, null, files)
    }
    ui.setHeld(Boolean(copy))
    if (!copy) ui.setSheet("index", { focus: false })
  }

  /* ------------------------------------------------------------------ typefaces */

  // The pages are set in their own typefaces. A book is not opened until they have loaded, or
  // have been waited for long enough.
  let pagesReady = false
  async function loadPageFonts() {
    if (document.fonts?.load) {
      // A face that cannot be had is not waited for, and does not end the wait for the rest.
      const all = Promise.allSettled(
        PAGE_FONTS.map(([font, sample]) => document.fonts.load(font, sample)),
      ).then(() => true)
      const late = new Promise((done) => setTimeout(() => done(false), 4000))
      if (!(await Promise.race([all, late]))) all.then(lateFonts)
    }
    pagesReady = true
  }

  function lateFonts() {
    world?.hand.repaint()
    reading?.refresh()
    layOut()
  }

  /* --------------------------------------------------------------------- frames */

  let rooms = null
  function layOut() {
    if (!world) return
    rooms = { held: ui.room(), read: bars.room() }
  }

  function resize() {
    if (!world) return
    walk.resize(innerWidth / innerHeight)
    world.resize(innerWidth, innerHeight, devicePixelRatio)
    layOut()
    if (walk.at >= 0 && !walk.travelling && !app.leaping) walk.place(before(walk.at))
    secrets?.resize()
    walk.see(world.camera)
  }

  const view = {}
  let last = 0
  let facedFor = 0
  let faced = -1
  let covered = 0 // seconds a sheet has lain over the hall
  let count = 0
  let cost = 4 // milliseconds it takes to letter one book, about

  function frame(now) {
    requestAnimationFrame(frame)
    const elapsed = (now - last) / 1000
    last = now
    step(clamp(elapsed, 0.001, 0.05), elapsed)
  }

  function step(dt, elapsed = dt) {
    count++
    quietFor += dt
    walk.door = world.doorway
    direct()
    covered = app.sheet ? covered + dt : 0
    const moving = !app.leaping && walk.update(dt, still)
    if (moving) {
      walk.see(world.camera)
      where = walk.where()
      near = where.inside && where.far < NEAR && Math.abs(where.across) < 1.7
    }
    if (!walk.travelling) world.marker.done()
    if (app.chosen && !app.copy && !near && walk.at !== app.chosen.side) app.choose(null)
    controls.update(dt, moving)

    // A book that was turned round turns back by the short way.
    const { hand, volumes } = world
    app.turned += app.turning * dt
    app.turning = Math.abs(app.turning) < 0.002 ? 0 : app.turning * Math.exp(-2.8 * dt)
    if (app.mode !== "held" || !app.copy) {
      app.turned = damp(around(app.turned, Math.PI * 2), 0, 5, dt)
      app.turning = 0
      if (Math.abs(app.turned) < 0.0005) app.turned = 0
    }

    const side = walk.at >= 0 ? walk.at : where.faced
    volumes.facing = side
    if (walk.at >= 0 || where.inside) volumes.setNear(side)

    const busy = reading.update(dt, hand.covering >= 1 ? 9 : 4)
    view.room = rooms.held
    view.readTop = rooms.read.top
    view.readBottom = rooms.read.bottom
    view.spin = app.turned
    view.pointerX = app.sheet ? 0 : app.pointerX
    view.pointerY = app.sheet ? 0 : app.pointerY
    view.still = still
    const stirs = world.update(dt, { moving, view, still, touch: secrets?.touch(dt) })
    secrets?.update(dt)
    // Under a sheet that has come up altogether nothing is seen of the hall.
    const drew = covered < 0.8 && world.draw(stirs || world.missed, elapsed)
    world.missed = covered >= 0.8 && (world.missed || stirs)

    // The books are lettered a few at a time: whenever nothing else is going on, and on the
    // way too where that costs little.
    if (!busy && (!drew || (cost < 8 && count % 3 === 0))) {
      const from = performance.now()
      const left = volumes.work(drew ? 0 : 9)
      const spent = performance.now() - from
      if (left && drew) cost += (spent - cost) * 0.1
    }

    /* ---- and what the page says of it ---- */

    const held = Boolean(app.copy) && hand.copy === app.copy && hand.holding
    ui.setHolding(Boolean(app.copy))
    const shows = held && !app.read && hand.lifted > 0
    if (shows !== shown) {
      shown = shows
      if (shows) ui.renderBook(app.copy, reading.placeOf(app.copy))
      ui.setHeld(shows, { focus: !app.sheet })
      if (shows) layOut()
    }
    bars.setReading(held && app.read && hand.wantRead, { focus: !app.sheet })
    if (app.read && held) bars.update(dt)

    ui.setSide(side)
    facedFor = side === faced ? facedFor + dt : 0
    faced = side
    if (!app.copy && (facedFor >= STEADY || near || walk.at >= 0)) {
      const { chosen } = app
      ui.setCard({
        side,
        at: near || walk.at >= 0,
        copy: chosen,
        before: Boolean(chosen && neighbour(chosen, -1, 0)),
        after: Boolean(chosen && neighbour(chosen, 1, 0)),
        touch: matchMedia("(hover: none)").matches,
        behind: secrets?.behind(side),
      })
    }
  }
  let shown = false

  /* ---------------------------------------------------------------------- begin */

  try {
    world = new World(canvas)
    world.resize(innerWidth, innerHeight, devicePixelRatio)
    const lettered = loadPageFonts()
    await world.load({ books, rebbes, copies, base: "" }, ui.progress)
    await world.letter(lateFonts)
    world.hand.warm(copies[0])
    ui.progress(1)
    lettered.catch(() => {})
  } catch (error) {
    console.error("The hall could not be drawn:", error)
    world = null
    body.classList.remove("is-loading")
    body.classList.add("no-webgl")
    const doors = within?.rooms.map(({ title }, i) => ({
      name: `room-${i + 1}`,
      title,
      known: true,
    }))
    if (doors) ui.setRooms(doors)
    apply({ first: true })
    return
  }

  // In a low window the pages come out smaller, and the type is set the larger for it.
  const size = matchMedia(LOW).matches ? 55 : world.hand.compact ? 46 : 39
  reading = new Reading(texts, world.hand, size)
  bars = createBars({
    reading,
    on: {
      shut: () => close(),
      turn: (by) => app.turn(by),
      jump: (page) => reading.jump(page),
      goTo(place) {
        haptic("choice")
        reading.goTo(place)
      },
      show(hit) {
        haptic("choice")
        reading.show(hit)
      },
      size(size) {
        haptic("choice")
        reading.setSize(size)
      },
      retry() {
        haptic("choice")
        reading.retry()
      },
      press: () => haptic("light"),
    },
  })
  if (chamber) {
    const to = { current, navigate, replace, retreat, swap }
    const { rooms: seven } = within
    const all = { rooms: seven, rebbes, copies, byId, app, ui, chamber, to, still, go }
    secrets = createSecrets(all)
  }
  controls = createControls(canvas, app)

  const { hall } = world
  hall.setDay(daylight())
  hall.dayGoal = hall.day
  ui.setLight(hall.day > 0.5)
  resize()
  // Whoever comes straight to a secret room waits for it behind the curtain.
  await secrets?.prepare(placeIn(current()))
  apply({ first: true })
  walk.see(world.camera)
  where = walk.where()

  addEventListener("resize", resize)
  // A picture that was taken away, as from a tab long left alone, comes back with the page.
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault()
    ui.notice("The picture was lost. Reload the page to go on.")
  })
  canvas.addEventListener("webglcontextrestored", () => location.reload())
  document.fonts?.addEventListener?.("loadingdone", () => layOut())
  // Whether the texts can be had takes a while to find out: ask before a book is opened.
  if (texts.volumes.length) texts.connection()

  last = performance.now()
  requestAnimationFrame(frame)
  requestAnimationFrame(() => body.classList.remove("is-loading"))
  if (!current() && !app.sheet) {
    hinting = true
    const touch = matchMedia("(hover: none)").matches
    setTimeout(() => {
      if (hinting) {
        ui.setHint(
          touch
            ? "Drag to look around. Tap the floor to walk there, or hold to keep walking."
            : "Drag to look around. Click the floor to walk there, or use the arrow keys.",
        )
      }
    }, 1500)
    setTimeout(() => app.strolled(), 15000)
  }

  // For looking at the page from the console, and for checking it.
  window.__library = { app, world, walk, reading, texts, copies, byId, step, navigate, secrets }
}

start()
