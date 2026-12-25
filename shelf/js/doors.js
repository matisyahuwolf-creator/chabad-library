// The secret doors. Behind the case of every Rebbe's own books is a room, and the case is its
// door: it sinks back into the wall and slides away to the left, with all that stands in it.
//
// The shaders move whatever belongs to a door (DOORS in hallmaterials.js); here is only when.
import { clamp, damp } from "./util.js"

const SINKS = 0.46 // metres back, clear of the case's frame
const SLIDES = 1.12 // and then aside, into the wall
const LONG = 2.7 // seconds it takes
const HALF = 0.56 // half the width of the doorway

/** Off slowly and to a slow stop, as something heavy moves. */
const heavy = (t) => {
  const u = clamp(t, 0, 1)
  return u * u * u * (u * (u * 6 - 15) + 10)
}

export class Doors {
  constructor(hall) {
    this.shared = hall.shared
    this.list = hall.shared.doors.value.map(() => ({ at: 0, goal: 0, seam: 0, seamGoal: 0 }))
  }

  /** Open a door. What shines out of it is `spill`, a colour, and `bright` how strongly. */
  open(side, { spill = [1, 0.8, 0.55], bright = 1 } = {}, atOnce = false) {
    const door = this.list[side]
    Object.assign(door, { goal: 1, spill, bright })
    if (atOnce) door.at = 1
    this.stale = true
  }
  shut(side, atOnce = false) {
    const door = this.list[side]
    door.goal = 0
    if (atOnce) door.at = 0
    this.stale = true
  }
  /** Light leaks round a door that is giving way: 0 to 1. */
  leak(side, level) {
    this.list[side].seamGoal = level
  }

  /** How far a door is open, from 0 to 1, and whether one can walk through it. */
  how(side) {
    return this.list[side]?.at ?? 0
  }
  isOpen(side) {
    const door = this.list[side]
    return Boolean(door?.goal && door.at > 0.86)
  }
  /** Whether a door is to stand open, however far it has come. */
  wanted(side) {
    return this.list[side]?.goal > 0
  }
  /** The door that stands open or is on the move, or -1. */
  get current() {
    return this.list.findIndex((door) => door.at > 0 || door.goal > 0)
  }

  /** Whether anything changed. */
  update(dt) {
    let stirs = Boolean(this.stale)
    this.stale = false
    const { doors, doorway, doorLight } = this.shared
    let widest = 0
    this.list.forEach((door, side) => {
      const before = door.at + door.seam
      door.at = clamp(door.at + Math.sign(door.goal - door.at) * (dt / LONG), 0, 1)
      door.seam = damp(door.seam, door.seamGoal, 2.4, dt)
      if (Math.abs(door.seam - door.seamGoal) < 0.002) door.seam = door.seamGoal
      if (door.at + door.seam !== before) stirs = true
      const slid = SLIDES * heavy((door.at - 0.34) / 0.66)
      doors.value[side].set(SINKS * heavy(door.at / 0.46), slid, door.seam)
      if (door.at > widest) {
        widest = door.at
        doorway.value.set(side, HALF - slid, HALF, heavy(door.at * 1.2 - 0.2))
        doorLight.value.set(...door.spill).multiplyScalar(door.bright)
      }
    })
    if (!widest) doorway.value.w = 0
    return stirs
  }
}
