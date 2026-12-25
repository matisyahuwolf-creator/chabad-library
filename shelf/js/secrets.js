// The secret doors and the rooms behind them: how the way in is found, how one goes through,
// stands before an idea, and hears what the Rebbe answered. The address after the # says where
// one is:
//
//   door-1          before the first case, looking for the three books that open it
//   room-1          in the room behind it
//   room-1-2        before the second of its four ideas
//   room-1-meet     at his table
//   room-1-meet-3   hearing the third of his answers
//
// main.js tells this what the address has become (`heed`), asks it for the next thing to do
// (`direct`), and lets it look round after every frame (`update`).
import { showing } from "./demos.js"
import { shapeOf, words } from "./forms.js"
import { haptic } from "./haptics.js"
import * as THREE from "./three.js"
import { BESIDE, HALL, LECTERN, LECTERNS } from "./walk.js"
import { IDLE } from "./world.js"

const KEPT = "chabad-library-doors" // where the doors one has opened are remembered
const TABLE = 5 // the last place in a room: before his table
const HOLDS = 0.6 // seconds between the last of the books and the case beginning to move
const NEXT = 0.5 // between one book and the next, when the case is opened for somebody
const TRIES = [2, 4] // how many wrong books until the row is named, and until the book stirs
const NUDGE = 3.4 // seconds between one stirring of it and the next
const GATHERS = 1.2 // seconds before one arrives that the letters begin to gather
const BRIEF = 0.35 // up to how long a press is a tap
const DESK = { high: 1.085, tilt: (24 * Math.PI) / 180, over: 0.03 } // the top of a desk
const ROWS = ["top", "middle", "bottom"]
const SIZES = { from: 0.125, to: 0.044, by: 0.003 } // how large words stand over the table
const SOON = 1 // seconds before one stands before a case that it begins to move

/** What an address says of a secret door or room, or null if it is about something else. */
export function placeIn(name) {
  const door = /^door-([1-7])$/.exec(name)
  if (door) return { door: true, side: Number(door[1]) - 1 }
  const room = /^room-([1-7])(?:-(?:([1-4])|(meet)(?:-(\d{1,2}))?))?$/.exec(name)
  if (!room) return null
  const [, side, idea, meet, answer] = room
  return {
    side: Number(side) - 1,
    spot: meet ? TABLE : Number(idea ?? 0),
    ask: answer ? Number(answer) - 1 : -1,
  }
}

const nameOf = ({ side, spot, ask }) => {
  const place = spot === TABLE ? `-meet${ask >= 0 ? `-${ask + 1}` : ""}` : spot ? `-${spot}` : ""
  return `room-${side + 1}${place}`
}

function remembered() {
  try {
    const list = JSON.parse(localStorage.getItem(KEPT) ?? "[]")
    return new Set(list.filter((side) => Number.isInteger(side) && side >= 0 && side < 7))
  } catch {
    return new Set()
  }
}

/**
 * @param rooms   what is in the seven rooms (data/rooms.json)
 * @param app     the page: what the visitor does (main.js), with `world` and `walk`
 * @param to      the address: { current, navigate, replace, retreat, swap }
 */
export function createSecrets({ rooms, rebbes, copies, byId, app, ui, chamber, to, still, go }) {
  const { world, walk } = app
  const { doors, volumes } = world
  const known = remembered()
  const found = rooms.map(() => new Map()) // of each case, the books that were found in it
  const worn = rooms.map(() => false) // whether they stand drawn just now
  const coming = rooms.map(() => "") // "asked", "awaited" or "failed": the room itself
  let seek = null // the search: { side, clue, wrong, nudge, helping }
  let want = null // the place in a room that is wanted: { side, spot, ask, go, on }
  let ajar = -1 // the door that was just found, and stands open until one has turned away
  let ajarFor = 0
  let from = null // where the book in the hand was lying: { side, spot, copy, name }
  let lastHeld = null
  let shape = "" // what the letters over the stage have been asked to be
  let demo = null
  const hand = { ...IDLE }
  const { finger } = app

  const title = (side) => rooms[side].title
  const right = (copy) => rooms[copy.side].books.some(({ slug }) => slug === copy.book.slug)
  const where = () => walk.where()
  const inBay = (here, side) => here.side === side && here.out > HALL && !here.room

  /* ------------------------------------------------------------------- the rooms */

  /** Have a room fetched: at leisure, or as fast as can be for somebody who is waiting. */
  function fetchRoom(side, hurry = false) {
    if (world.rooms[side]?.ready || coming[side] === "failed" || coming[side] === "awaited") return
    if (coming[side] === "asked" && !hurry) return
    coming[side] = hurry ? "awaited" : "asked"
    world.room(side, hurry).then(
      () => (world.stale = true),
      (error) => {
        console.error("The room could not be had:", error)
        coming[side] = "failed"
      },
    )
  }

  function remember(side) {
    if (known.has(side)) return
    known.add(side)
    try {
      localStorage.setItem(KEPT, JSON.stringify([...known]))
    } catch {
      // Not allowed here: then it is found anew another day.
    }
    ui.setRooms(roomLines())
  }

  /** For the index: where each case leads, as far as the visitor knows. */
  const roomLines = () =>
    rooms.map((room, side) =>
      known.has(side)
        ? { name: `room-${side + 1}`, title: room.title, known: true }
        : { name: `door-${side + 1}`, title: "", known: false },
    )

  /* ------------------------------------------------------------ looking for the way in */

  const clueAt = (side, i) => rooms[side].books[i]
  /** On to a clue whose book is still to be found. */
  function nextClue() {
    const { books } = rooms[seek.side]
    for (let k = 1; k <= books.length; k++) {
      const i = (seek.clue + k) % books.length
      if (found[seek.side].has(books[i].slug)) continue
      if (i !== seek.clue) Object.assign(seek, { clue: i, wrong: 0, nudge: 0 })
      return
    }
  }
  /** Of the volumes of a work the one nearest to the middle of the case. */
  function volumeOf(side, slug) {
    const own = copies.filter((copy) => copy.side === side && copy.book.slug === slug)
    const off = (copy) => Math.abs(copy.x - 50) + 20 * Math.abs(copy.row - 1)
    return own.sort((a, b) => off(a) - off(b))[0]
  }

  /** One of the three is out: the case gives a little, and light comes round its edges. */
  function find(copy) {
    const { side } = copy
    found[side].set(copy.book.slug, copy)
    worn[side] = true
    volumes.pull(copy.index, true)
    const count = found[side].size
    if (count >= rooms[side].books.length) {
      chamber.say("The case is moving.")
      haptic("door")
      app.choose(null)
      ajar = side
      ajarFor = 0
      remember(side)
      fetchRoom(side, true)
      if (to.current() === `door-${side + 1}`) to.retreat(`bay-${side + 1}`)
      else app.bound = { side, near: true }
      return
    }
    haptic("firm")
    chamber.say(
      count === 1 ? "Something clicked behind the case." : "Light is coming through. One more.",
    )
  }

  /** A book was pulled at, as one tries a handle. False if nothing is being looked for. */
  function pull(copy) {
    if (!seek || copy.side !== seek.side) return false
    if (ajar >= 0) return true
    app.choose(copy)
    if (!right(copy)) {
      volumes.pull(copy.index, false)
      haptic("light")
      seek.wrong++
      chamber.say("Not that one.")
    } else if (found[copy.side].has(copy.book.slug)) {
      haptic("light")
      chamber.say("That one is out already.")
    } else {
      find(copy)
      if (seek && ajar < 0) {
        nextClue()
        app.choose(null)
      }
    }
    return true
  }

  /** What is still to be pulled is pulled for the visitor, one after the other. */
  function helpOut(dt) {
    if (!seek?.helping || (seek.helping -= dt) > 0) return
    const next = rooms[seek.side].books.find(({ slug }) => !found[seek.side].has(slug))
    if (!next) return
    seek.helping = NEXT
    app.choose(null)
    find(volumeOf(seek.side, next.slug))
    if (seek && ajar < 0) nextClue()
  }

  /** Whoever goes on trying in vain is told a little more. */
  function hint(dt) {
    const { slug } = clueAt(seek.side, seek.clue)
    const copy = volumeOf(seek.side, slug)
    if (seek.wrong >= TRIES[1] && (seek.nudge -= dt) < 0) {
      seek.nudge = NUDGE
      volumes.pull(copy.index, false)
    }
    return seek.wrong >= TRIES[0] ? `Look in the ${ROWS[copy.row]} row.` : ""
  }

  /** A book was put back in its row. One of the three does not go in without a sound. */
  function returned(copy) {
    const { side } = copy
    if (known.has(side) || !right(copy) || !inBay(where(), side)) return
    if (found[side].has(copy.book.slug)) {
      volumes.pull(copy.index, true)
      return
    }
    find(copy)
    ui.setHint("Something clicked behind the case.", 4200)
  }

  /* -------------------------------------------------------------------- the address */

  /** Be there at once: behind a sheet, or before the page has opened. */
  function appear({ side, spot }) {
    const room = world.rooms[side]
    if (room?.ready && spot) {
      doors.open(side, room.look.door, true)
      walk.door = side
      walk.place(walk.inRoom(side, spot, chamber.room(spot)))
      Object.assign(want, { go: false, on: true })
    } else walk.place(walk.watching(side, ui.hallRoom()))
  }

  /**
   * The address has changed: `place` is what it says of a secret door or room, or null, and
   * `copy` the book it names. `unseen` is whether one may be brought there without walking.
   */
  function heed(place, { copy = null, unseen = false } = {}) {
    demo = null
    chamber.setGhost(null)
    if (from && from.copy !== copy) from = null
    if (copy && !from) ajar = -1
    const found = place?.door && known.has(place.side)
    if (found) to.replace(`bay-${place.side + 1}`)
    if (place?.door && !found) {
      if (seek?.side !== place.side) {
        seek = { side: place.side, clue: -1, wrong: 0, nudge: 0, helping: 0 }
        nextClue()
      }
      fetchRoom(place.side)
    } else seek = null
    if (!place || place.door) {
      want = null
      return
    }
    const ask = Math.min(place.ask, chamber.answers(place.side).length - 1)
    const before = want
    want = { ...place, ask, go: true, on: false }
    remember(want.side)
    fetchRoom(want.side, true)
    chamber.setRoom(want.side)
    const here = where()
    const within = here.room && here.side === want.side
    if (within) {
      want.on = true
      want.go = walk.spot !== want.spot || !before || before.spot !== want.spot
    } else if (unseen) appear(want)
  }

  /* ----------------------------------------------------------------- what to do next */

  /** Do the next thing toward the room that is wanted. True while there is one. */
  function direct() {
    if (!want) return false
    const { side, spot } = want
    const here = where()
    const within = here.room && here.side === side
    const enter = () => {
      Object.assign(want, { go: false, on: true })
      go(walk.inRoom(side, spot, chamber.room(spot)))
    }
    if (within) {
      if (want.go) enter()
      return true
    }
    // On the way in, or on one's own feet again: then `update` sees to it.
    if (want.on) return true
    if (coming[side] === "failed") {
      want = null
      to.replace(`bay-${side + 1}`)
      return false
    }
    // Some steps off, to see the case move, and it begins to as one gets there.
    if (walk.at !== side || !walk.apart) {
      go(walk.watching(side, ui.hallRoom()))
      return true
    }
    const { trip } = walk
    if (walk.travelling && trip.time - trip.gone > SOON) return true
    const room = world.rooms[side]
    if (!room?.ready || (doors.current >= 0 && doors.current !== side)) return true
    if (!doors.wanted(side)) doors.open(side, room.look.door, still)
    else if (doors.isOpen(side) && !walk.travelling) enter()
    return true
  }

  /** Whether a book can be taken from a case: not before its door is back in its place. */
  function stands(side) {
    if (doors.wanted(side)) shut(side)
    return !doors.how(side)
  }
  function shut(side) {
    doors.shut(side, still)
    if (ajar === side) ajar = -1
    found[side].clear()
    volumes.settle(side)
    worn[side] = false
  }

  /** Where to stand before a case. */
  function station(side) {
    if (ajar === side) return walk.watching(side, ui.hallRoom())
    return walk.before(side, ui.hallRoom(seek?.side === side))
  }

  /** Where the book on the desk lies, if that is the one that is wanted in the hand. */
  function deskOf(copy) {
    if (!copy || from?.copy !== copy) return null
    const room = world.rooms[from.side]
    const turn = LECTERNS[from.spot - 1]
    const { sin, cos } = Math
    const out = new THREE.Vector3(sin(turn), 0, cos(turn))
    const up = new THREE.Vector3(0, 1, 0)
    const along = out.clone().multiplyScalar(-cos(DESK.tilt)).addScaledVector(up, sin(DESK.tilt))
    const facing = up.clone().multiplyScalar(cos(DESK.tilt)).addScaledVector(out, sin(DESK.tilt))
    const thick = facing.clone().multiplyScalar(-copy.turn)
    const wide = thick.clone().cross(along)
    const at = out
      .clone()
      .multiplyScalar(LECTERN)
      .addScaledVector(up, DESK.high)
      .addScaledVector(facing, DESK.over + copy.dims.t / 200)
      .addScaledVector(along, -copy.dims.h / 200)
    const matrix = new THREE.Matrix4().makeBasis(thick, along, wide).setPosition(at)
    return { matrix: matrix.premultiply(room.home), light: room.look.door.spill }
  }

  /* --------------------------------------------------------------- the letters */

  /** How large words can stand over the table, how they fall into lines, and where. */
  function setWords(text) {
    const { frame, wide, high } = walk.words(chamber.room(TABLE))
    const [most, tall] = [wide * 0.88, high * 0.86]
    let size = SIZES.from
    let lines = null
    do {
      lines = world.letters.set(text, most / size)
      if (lines.high * size <= tall && lines.wide * size <= most) break
      size -= SIZES.by
    } while (size > SIZES.to)
    return { lines, size, frame }
  }

  /** Have the letters gather into what belongs to the place one is at. */
  function gather() {
    const { letters, open } = world
    if (!open || !letters || letters.room !== open) {
      shape = ""
      return
    }
    const { side, look } = open
    const at = want?.side === side && want.spot ? nameOf(want) : "name"
    // While a book is in the hand they stay as they are.
    if (at === shape || (shape && app.copy)) return
    // On the way to an idea they wait until one is nearly there.
    const { trip } = walk
    if (shape && want?.spot && (want.go || (trip && trip.time - trip.gone > GATHERS))) return
    shape = at
    const kit = {
      pen: letters.pen,
      tones: look.tones,
      ink: look.letters.ink,
      feel: haptic,
      text: rebbes[side].hebrewShort,
    }
    if (at === "name") {
      letters.show(shapeOf("name", kit), { frame: {}, words: letters.lettersOf(kit.text) })
    } else if (want.spot === TABLE) {
      const said = want.ask < 0 ? rebbes[side].hebrewName : chamber.answers(side)[want.ask].he
      const { lines, size, frame } = setWords(said)
      letters.show(words(kit, lines, size), {
        frame,
        source: [0.02, 0.83, -3.6],
        words: letters.lettersOf(said),
      })
    } else {
      const idea = rooms[side].ideas[want.spot - 1]
      const turn = LECTERNS[want.spot - 1]
      letters.show(shapeOf(idea.id, kit), {
        frame: { turn: turn + BESIDE },
        source: [Math.sin(turn) * LECTERN, 1.18, Math.cos(turn) * LECTERN],
        words: letters.lettersOf(idea.quote.he),
      })
    }
    if (still) letters.settle()
  }

  /** Whether what the hand does goes to the letters: before an idea, once one stands there. */
  const grasps = () =>
    Boolean(want?.spot) &&
    want.spot !== TABLE &&
    !want.go &&
    !app.copy &&
    !app.sheet &&
    !app.leaping &&
    !walk.travelling &&
    shape === nameOf(want)

  /** What the letters are to be told of the visitor's hand, or of the hand that shows it. */
  function touch(dt) {
    if (demo) {
      if (finger.on || finger.tap || !grasps()) demo = null
      else {
        const shown = demo(dt)
        if (shown) {
          chamber.setGhost(world.fromStage(shown.x, shown.y), shown.on)
          return shown
        }
        demo = null
      }
      chamber.setGhost(null)
    }
    const { tap } = finger
    finger.tap = false
    const near = grasps() && (finger.on || finger.over || tap)
    const at = near ? world.onStage(finger.x, finger.y) : null
    if (!at) {
      Object.assign(hand, IDLE)
      return IDLE
    }
    const was = hand.on
    hand.on = finger.on
    hand.tap = tap
    hand.over = true
    hand.dx = was && hand.on ? at[0] - hand.x : 0
    hand.dy = was && hand.on ? at[1] - hand.y : 0
    hand.held = hand.on ? (was ? hand.held + dt : 0) : 0
    hand.x = at[0]
    hand.y = at[1]
    return hand
  }

  /* -------------------------------------------------------------------- every frame */

  /** What stands under the books: that the case is a door, and what one can do about it. */
  function lineOf(side) {
    if (coming[side] === "failed" && known.has(side)) {
      return { say: "The room could not be fetched.", act: "Try again" }
    }
    if (ajar === side) {
      return doors.isOpen(side)
        ? { say: "The way in is open.", act: "Step through", strong: true }
        : { say: "The case is moving\u2026", act: "" }
    }
    if (known.has(side)) return { say: `Behind this case: ${title(side)}`, act: "Open the door" }
    const count = found[side].size
    return count
      ? { say: `${count} of 3 books found`, act: "Go on looking" }
      : { say: "This bookcase is a door", act: "Find the way in" }
  }

  function update(dt) {
    const here = where()
    const { side } = here
    const within = Boolean(here.room)
    const free = !app.copy && !app.sheet && !app.leaping && !walk.travelling
    // On one's own feet one may come in, or go out, without having asked for it.
    if (free && within && !want && walk.at < 0 && !app.bound) {
      want = { side, spot: 0, ask: -1, go: false, on: true }
      chamber.setRoom(side)
      to.replace(nameOf(want))
    } else if (free && !within && want?.on) {
      want = null
      to.replace(`bay-${side + 1}`)
    }

    // A door that was found opens when the room is there, and shuts behind whoever goes.
    if (ajar >= 0) {
      ajarFor += dt
      const room = world.rooms[ajar]
      const about = inBay(here, ajar) || walk.at === ajar
      if (within || !about || coming[ajar] === "failed") {
        if (!doors.wanted(ajar)) shut(ajar)
        ajar = -1
      } else if (!doors.wanted(ajar) && room?.ready && ajarFor > HOLDS && doors.current < 0) {
        doors.open(ajar, room.look.door, still)
      }
    }
    const open = doors.current
    if (open >= 0 && doors.wanted(open) && ajar !== open && want?.side !== open) {
      if (!(within && side === open)) shut(open)
    }

    // Books that were found stay drawn while one is about.
    rooms.forEach((_, i) => {
      doors.leak(i, doors.wanted(i) ? 0 : known.has(i) ? 0.3 : (found[i].size / 3) * 0.85)
      if (!found[i].size) return
      const about = inBay(here, i) || ajar === i
      if (about === worn[i]) return
      worn[i] = about
      if (about) for (const copy of found[i].values()) volumes.pull(copy.index, true)
      else volumes.settle(i)
    })
    const held = world.hand.copy
    if (lastHeld && !held && !lastHeld.desk) returned(lastHeld.copy)
    if (held !== lastHeld?.copy) lastHeld = held && { copy: held, desk: Boolean(deskOf(held)) }

    /* ---- the search ---- */
    if (seek && free && !app.bound && walk.at < 0 && !inBay(here, seek.side)) {
      to.replace("")
      seek = null
    }
    helpOut(dt)
    const seeking = seek && !app.sheet && ajar < 0
    chamber.setSeek(
      seeking
        ? {
            clue: clueAt(seek.side, seek.clue),
            help: hint(dt),
            found: rooms[seek.side].books.map(({ slug }) => found[seek.side].has(slug)),
            chosen: app.chosen?.side === seek.side ? app.chosen : null,
          }
        : null,
    )
    const before = walk.at >= 0 ? walk.at : app.near ? side : -1
    const says = before >= 0 && !seek && !want && !app.copy && !within
    chamber.setWay(says ? lineOf(before) : null)

    /* ---- the room ---- */
    if (world.open) world.open.beside = within && want?.spot ? want.spot - 1 : -1
    gather()
    const thinking = Boolean(want?.spot) && within && side === want.side && !app.copy
    if (thinking) chamber.setThought(want, { focus: !app.sheet })
    else if (!app.copy) chamber.forget()
    chamber.setPlace({
      inside: Boolean(want) || within,
      roaming: within && Boolean(want) && !want.spot && !want.go && !app.copy,
      thinking,
    })
    chamber.setTry(grasps() ? rooms[side].ideas[want.spot - 1].hint : null)
  }

  /* ------------------------------------------------------------- what the visitor does */

  /** To another place in the room one is in. */
  function spot(k) {
    haptic("choice")
    const name = nameOf({ side: want.side, spot: k, ask: -1 })
    // From idea to idea there is one step in the browser's history, not many.
    if (want.spot && k) to.swap(name)
    else to.navigate(name)
  }
  function out() {
    haptic("light")
    to.retreat(`bay-${want.side + 1}`)
  }
  function back() {
    haptic("light")
    to.retreat(nameOf({ ...want, spot: want.ask >= 0 ? TABLE : 0, ask: -1 }))
  }
  function step(by) {
    if (!want?.spot) return
    const last = chamber.answers(want.side).length - 1
    if (want.spot !== TABLE || want.ask < 0) {
      const k = want.spot + by
      if (k >= 1 && k <= TABLE) spot(k)
    } else if (want.ask + by >= 0 && want.ask + by <= last) {
      haptic("choice")
      to.swap(nameOf({ ...want, ask: want.ask + by }))
    }
  }

  const does = {
    way() {
      const side = walk.at >= 0 ? walk.at : where().side
      if (coming[side] === "failed") {
        haptic("choice")
        coming[side] = ""
        fetchRoom(side, true)
      } else if (known.has(side) || ajar === side) through(side)
      else {
        haptic("choice")
        app.choose(null)
        to.navigate(`door-${side + 1}`)
      }
    },
    pull: () => app.chosen && app.take(app.chosen),
    more() {
      haptic("light")
      nextClue()
    },
    help() {
      haptic("choice")
      if (seek) seek.helping = 0.01
    },
    leaveOff() {
      haptic("light")
      to.retreat(`bay-${seek.side + 1}`)
    },
    spot,
    out,
    back,
    before: () => step(-1),
    after: () => step(1),
    ask(k) {
      haptic("firm")
      to.navigate(nameOf({ ...want, ask: k }))
    },
    /** The book of an idea, from the desk it lies on. */
    book(slug) {
      const copy = byId.get(slug)
      if (!copy) return
      from = { side: want.side, spot: want.spot, copy, name: nameOf(want) }
      haptic("firm")
      to.navigate(copy.id)
    },
    show() {
      haptic("choice")
      const idea = rooms[want.side].ideas[want.spot - 1]
      demo = showing(idea.id, world.letters.form, world.letters.time)
    },
  }

  /** In through the door of a case. */
  function through(side) {
    haptic("firm")
    app.choose(null)
    to.navigate(`room-${side + 1}`)
  }

  /** The room one is in was touched: `seen` is what lies there (walk.js). */
  function press(seen) {
    if (!seen.room) {
      if (seen.door) through(seen.side)
      return
    }
    if (!want || want.spot) return
    if (seen.door) out()
    else if (seen.spot) spot(seen.spot)
    else if (seen.floor) app.walkTo(seen.floor)
  }

  ui.setRooms(roomLines())

  return {
    does,
    heed,
    direct,
    station,
    stands,
    deskOf,
    pull,
    press,
    touch,
    update,
    step,
    /** Whether one is in a room, or on the way through its door. */
    get inside() {
      return Boolean(want) || where().room === true
    },
    /** Go to a place of the room by its number. */
    goTo(k) {
      if (want?.on && k <= TABLE && k !== want.spot) spot(k)
    },
    show() {
      if (grasps() && !demo) does.show()
    },
    /** 1 to 4 before an idea, 5 at the table, 0 anywhere else. */
    get spot() {
      return want?.on && !app.copy ? want.spot : 0
    },
    get grasps() {
      return grasps()
    },
    get seeking() {
      return Boolean(seek)
    },
    /** The address of where one is, or null outside of all this. */
    get name() {
      if (want) return nameOf(want)
      return seek ? `door-${seek.side + 1}` : null
    },
    /** The address a book goes back to when it was taken from a desk. */
    get origin() {
      return from?.name ?? null
    },
    get heading() {
      return want ? title(want.side) : ""
    },
    /** Whether a case has just been opened, and what lies behind it. */
    moved: (side) => ajar === side,
    behind: (side) => (ajar === side ? title(side) : ""),
    /** One step back out of it. Returns whether there was one. */
    escape() {
      if (demo) {
        demo = null
        chamber.setGhost(null)
      } else if (want?.spot) back()
      else if (want) out()
      else if (seek) does.leaveOff()
      else return false
      return true
    },
    /** The window has changed: stand where one should in it. */
    resize() {
      const { spot: at } = walk
      if (!want?.on || at < 0 || walk.travelling || app.leaping) return
      walk.place(walk.inRoom(want.side, at, chamber.room(at)))
      if (at === TABLE) shape = "other"
    },
    /** Fetch the room an address asks for, before the page opens. */
    async prepare(place) {
      if (!place || place.door) return
      try {
        await world.room(place.side, true)
      } catch {
        // It is asked for again, and what is wrong is said then.
      }
    },
  }
}
