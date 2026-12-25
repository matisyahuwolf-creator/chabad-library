// What stands in the lit case of each bay, and where.
//
// A work whose translation the library holds stands there as its volumes, each to be read
// from cover to cover. Any other work is a single book, with its overview printed in it.
// Lengths are centimetres.
import { bookBinding, bookDimensions, volumeRecord } from "./bookart.js"

export const ROWS = 3
const WIDE = 100 // how wide a row is
const MARGIN = 0.8 // clear at each end of it
const AIR = 0.1 // between the volumes of a set
const APART = 1.1 // at least this between one work and the next
const SPREAD = 4.2 // and no more than this
const ROUND_FACE = 1.3 // clear on each side of a book that shows its cover

/** Every book in the cases, set by set. `of(slug)` gives the volumes of a work, or nothing. */
export function makeCopies(books, rebbes, of = () => null) {
  const copies = []
  for (const rebbe of rebbes) {
    for (const book of books) {
      if (book.rebbe !== rebbe.n) continue
      const volumes = of(book.slug)
      const own = volumes?.length ? volumes : [null]
      own.forEach((volume, number) => {
        const record = volume ? volumeRecord(book, volume) : book
        copies.push({
          id: volume ? volume.id : book.slug,
          index: copies.length,
          book,
          rebbe,
          side: rebbe.n - 1,
          volume,
          number, // which one of its set this is
          of: own.length,
          record,
          dims: bookDimensions(record),
          binding: bookBinding(record),
          turn: record.binding === "ltr" ? -1 : 1,
          face: false,
          row: 0,
          x: 0,
        })
      })
    }
  }
  for (const rebbe of rebbes) stand(copies.filter((copy) => copy.rebbe === rebbe))
  return copies
}

const across = (copy) => (copy.face ? copy.dims.w : copy.dims.t)

/** The room between two books that stand next to each other. */
function between(a, b) {
  const sides = (a.face ? ROUND_FACE : 0) + (b.face ? ROUND_FACE : 0)
  return Math.max(sides, a.book === b.book ? AIR : APART)
}

function widths(list) {
  let sum = 0
  list.forEach((copy, i) => {
    sum += across(copy) + (i ? between(list[i - 1], copy) : 0)
  })
  return sum
}

/**
 * Break a side's books into its three rows, as evenly as can be, and rather between two
 * works than in the middle of one. Null when they do not all fit.
 */
function breaks(list) {
  const room = WIDE - MARGIN * 2
  const total = widths(list)
  const even = Math.min(room, total / ROWS)
  let best = null
  const cost = (from, to) => {
    if (from >= to) return list.length < ROWS ? 0 : 400
    const wide = widths(list.slice(from, to))
    if (wide > room) return Infinity
    const split = to < list.length && list[to - 1].book === list[to].book ? 26 : 0
    return (wide - even) ** 2 / 30 + split
  }
  for (let i = 0; i <= list.length; i++) {
    const first = cost(0, i)
    if (first === Infinity) break
    if (best && first >= best.cost) continue
    for (let j = i; j <= list.length; j++) {
      const second = cost(i, j)
      if (second === Infinity) break
      const sum = first + second + cost(j, list.length)
      if (!best || sum < best.cost) best = { cost: sum, at: [0, i, j, list.length] }
    }
  }
  return best && best.cost < Infinity ? best.at : null
}

/** Stand one side's books in its case: some with their covers to the room, to fill it. */
function stand(list) {
  if (!list.length) return
  // Whose cover shows first: the first volume of every set that can be read, then the works
  // that stand alone, then further volumes of the smaller sets.
  const order = [...list].sort((a, b) => rank(a) - rank(b) || a.index - b.index)
  let at = breaks(list)
  for (const copy of order) {
    copy.face = true
    const next = breaks(list)
    if (next) at = next
    else copy.face = false
  }
  at ??= [0, Math.ceil(list.length / 3), Math.ceil((list.length * 2) / 3), list.length]
  for (let row = 0; row < ROWS; row++) {
    const own = list.slice(at[row], at[row + 1])
    if (!own.length) continue
    // What room is left goes between the works, and round the covers that show.
    const seams = own.slice(1).map((copy, i) => {
      const prior = own[i]
      return prior.book !== copy.book || prior.face || copy.face
    })
    const count = seams.filter(Boolean).length
    const spare = WIDE - MARGIN * 2 - widths(own)
    const more = Math.min(SPREAD, spare / (count + 1))
    let x = MARGIN + (spare - more * count) / 2
    own.forEach((copy, i) => {
      if (i) x += between(own[i - 1], copy) + (seams[i - 1] ? more : 0)
      copy.row = row
      copy.x = x
      x += across(copy)
    })
  }
}

function rank(copy) {
  if (copy.volume) return copy.number === 0 ? 0 : 200 + copy.number * 10 + copy.of
  return 100
}
