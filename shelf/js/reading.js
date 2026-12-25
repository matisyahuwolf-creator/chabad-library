// The reader's place in the book that is in hand, and the words that are on their way to it.
//
// hand.js turns the leaves and longtext.js sets the type. This is what lies between them: it
// fetches a translation part by part, the part the reader is at first; puts it into the book
// as it is set, without moving the page that is being read; and remembers where the reader
// stopped, on this device only.
//
// A page is counted from 0. A book shows two pages, or one where two would be too small to
// read; then `page` is the one that shows, and otherwise the first of the two.

import { LongText, SIZES } from "./longtext.js"
import { bookParts } from "./openbook.js"
import { clamp } from "./util.js"

const STORE = "chabad-library-reading"
const KEPT = 300 // how many books' places are remembered
const TOGETHER = 2 // files fetched at a time
const COMMIT = 0.35 // seconds between putting newly set chapters into the book
const REST = 0.5 // how long the title page is seen before the book falls open further on

/* ------------------------------------------------------------- what is remembered */

function recall() {
  try {
    const { size, places } = JSON.parse(localStorage.getItem(STORE)) ?? {}
    return { size: SIZES.includes(size) ? size : 0, places: places ?? {} }
  } catch {
    return { size: 0, places: {} }
  }
}

function store(memory) {
  try {
    const recent = Object.entries(memory.places)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, KEPT)
    localStorage.setItem(STORE, JSON.stringify({ ...memory, places: Object.fromEntries(recent) }))
  } catch {
    // Private browsing, or no room: the place is kept for this visit only.
  }
}

/* ------------------------------------------------------------------- the session */

export class Reading {
  /**
   * @param texts  where the words come from (texts.js)
   * @param hand   the hand that holds the book
   * @param size   the size of type to begin with
   */
  constructor(texts, hand, size) {
    this.texts = texts
    this.hand = hand
    this.memory = recall()
    this.size = this.memory.size || size
    this.version = 0 // goes up whenever what the page shows about the book may have changed
    this.clear()
  }

  clear() {
    this.copy = null
    this.text = null // the translation; null for a book that holds only its overview
    this.page = 0
    this.anchor = null // the words the reader turned to, which stay in view when pages move
    this.opened = false
    this.since = 0 // seconds since it lay open
    this.goal = null // where to turn to as soon as that chapter is there
    this.arrived = [] // parts that have come and are not in the book yet
    this.asked = new Set()
    this.trouble = new Map() // part -> the TextError that came instead of it
    this.tried = new Set() // parts that failed while the reader was waiting for them
    this.busy = 0
    this.leave = "" // whether Claude lets the page fetch its words, once that is known
    this.heard = false // whether an answer has come, of any kind
    this.refused = false // whether the answer was that the reader does not allow it
    this.failures = 0
    this.lastCommit = 0
    this.after = null // something to do once no leaf is turning
    this.seen = null
    this.version++
  }

  /** Where a book was left: { s, b, w, p, share, title, at }, or null. */
  placeOf(copy) {
    return this.memory.places[copy.id] ?? null
  }

  /**
   * A book has been taken in hand. Its first words are sent for, to be there when it opens,
   * unless Claude would have to ask the reader first: it asks once the book is to be read.
   */
  hold(copy) {
    if (this.copy === copy) return
    this.clear()
    this.copy = copy
    const { volume, book, rebbe, binding, dims, record } = copy
    if (!volume) return
    this.text = new LongText({
      book,
      rebbe,
      binding,
      leaf: bookParts(dims, record.format).leaf,
      volume: {
        ...volume,
        parts: volume.parts.map(({ title, words, gate }) => ({ title, words, gate })),
      },
      size: this.size,
    })
    this.text.onpicture = () => (this.version += 1)
    const { text } = this
    this.texts.leave(volume).then((leave) => {
      if (this.text !== text) return
      this.leave = leave
      this.version++
      this.fetchMore()
    })
  }

  /** Whether Claude is asking the reader if the words may be fetched. */
  get asking() {
    return this.leave === "prompt" && !this.heard
  }

  /** The book lies open from now on. Returns what its pages hold, or null for the overview. */
  open() {
    this.opened = true
    this.since = 0
    this.page = 0
    this.anchor = null
    if (this.text) {
      const left = this.placeOf(this.copy)
      this.goal = left?.share > 0 ? left : "beginning"
      this.fetchMore()
    }
    this.version++
    return this.text
  }

  shut() {
    this.opened = false
    this.goal = null
    this.after = null
    this.version++
  }

  /* ----------------------------------------------------------------- the words */

  /** The part of the volume the reader is at, or is on the way to. */
  get partWanted() {
    const { text } = this
    if (!text) return -1
    const place = this.aim() ?? (this.opened ? text.place(this.page) : null)
    const section = place && text.sections[text.sectionAt(place.s)]
    if (section?.part !== undefined) return section.part
    const { s } = text.beginning
    return text.sections[text.sectionAt(s)]?.part ?? 0
  }

  /** The place the book is to turn to, if there is one. */
  aim() {
    const { goal, text } = this
    if (!goal || !text) return null
    if (goal !== "beginning") return goal
    return text.beginning
  }

  /** Send for what is wanted next: what is read now, what comes after it, then the rest. */
  fetchMore() {
    const { text, copy } = this
    if (!text || !(this.opened || this.leave === "granted")) return
    const { parts } = copy.volume
    const here = this.partWanted
    const order = [here]
    // After a no, nothing is asked for but what the reader comes to.
    if (!this.refused) order.push(here + 1, here - 1)
    // The whole book is brought in only once it is being read.
    if (!this.refused && this.opened && this.failures < 3) order.push(...parts.keys())
    for (const part of order) {
      if (part < 0 || part >= parts.length || this.asked.has(part)) continue
      const urgent = part === here
      // While Claude is asking the reader, or may be about to, one question is enough.
      if (!urgent && (this.busy >= TOGETHER || !this.opened || !this.leave || this.asking)) return
      // What failed is asked for once more when the reader comes to it, and then only by hand.
      if (this.trouble.has(part) && (!urgent || this.tried.has(part))) continue
      this.ask(part, urgent)
    }
  }

  ask(part, urgent) {
    const { text, copy } = this
    this.asked.add(part)
    this.trouble.delete(part)
    this.busy++
    this.version++
    this.texts
      .part(copy.volume, part, { urgent })
      .then(
        (chapters) => {
          if (this.text !== text) return
          this.heard = true
          this.failures = 0
          this.pardon()
          this.arrived.push({ part, chapters })
        },
        (error) => {
          if (this.text !== text) return
          this.heard = true
          this.failures++
          if (error.refused) this.refused = true
          this.asked.delete(part)
          this.trouble.set(part, error)
          if (part !== this.partWanted) return
          // The page the reader is waiting for says so itself.
          this.tried.add(part)
          this.arrived.push({ part, error })
        },
      )
      .finally(() => {
        if (this.text !== text) return
        this.busy--
        this.version++
      })
  }

  /** It is allowed after all, or may be: what was refused can be asked for again. */
  pardon() {
    if (!this.refused) return
    this.refused = false
    for (const [part, error] of this.trouble) {
      if (!error.refused) continue
      this.trouble.delete(part)
      this.tried.delete(part)
    }
  }

  /** What has gone wrong with the part the reader is at, if anything has. */
  get problem() {
    return this.trouble.get(this.partWanted) ?? null
  }

  /** Whether the words the reader wants are still on their way. */
  get waiting() {
    const { text } = this
    if (!text || this.problem) return false
    const place = this.aim() ?? text.place(this.page)
    const section = text.sections[text.sectionAt(place.s)]
    return Boolean(section) && !section.sheets
  }

  /** Ask again for the part that did not come, and first for leave to have it if need be. */
  async retry() {
    const { text, asking } = this
    const part = this.partWanted
    const trouble = this.trouble.get(part)
    if (!asking && !trouble) return
    await this.texts.askLeave()
    // What Claude still asks about is on its way already, and comes as soon as it may.
    if (asking || this.text !== text || this.trouble.get(part) !== trouble) return
    this.failures = 0
    this.tried.delete(part)
    this.after = () => {
      this.pardon()
      this.keep((into) => into.await(part))
      this.ask(part, true)
    }
  }

  /* -------------------------------------------------------------- moving about */

  /** Turn to a page. */
  go(page) {
    const count = this.count
    if (!count) return
    this.page = clamp(page, 0, count - 1)
    this.hand.turnTo(this.page)
    if (this.text) {
      this.anchor = this.text.place(this.pageRead)
      this.text.attend(this.page)
      this.remember()
      this.fetchMore()
    }
    this.version++
  }

  get count() {
    return this.hand.readerState()?.count ?? this.text?.count ?? 0
  }

  /** On by one page or spread (1), or back (-1). */
  turn(by) {
    const state = this.hand.readerState()
    if (!state) return
    this.goal = null
    if (!state.single) {
      const spread = clamp(Math.floor((this.page + 1) / 2) + by, 0, state.count / 2)
      this.go(spread ? spread * 2 - 1 : 0)
      return
    }
    // One at a time, a page with nothing on it is passed over.
    let page = this.page + by
    while (page > 0 && page < state.count - 1 && this.empty(page)) page += by
    this.go(page)
  }

  empty(page) {
    if (!this.text) return this.hand.pages?.[page]?.kind === "blank"
    const { blank, waiting } = this.text.info(page)
    return blank && !waiting
  }

  /** Turn to a place in the text: { s, b, w }. It may still have to be fetched. */
  goTo(place) {
    const { text } = this
    if (!text) return
    this.goal = place
    text.focus = Math.max(0, text.sectionAt(place.s))
    this.since = REST
    this.fetchMore()
    this.version++
  }

  /** Turn straight to a page. */
  jump(page) {
    this.goal = null
    this.go(page)
  }

  /** Mark something that was found, and turn to it. */
  show(hit) {
    const place = this.text.show(hit)
    if (place) this.goTo(place)
    this.version++
  }

  /** Set the text in another size, at the same words. */
  setSize(size) {
    this.memory.size = this.size = size
    store(this.memory)
    if (this.text) this.after = () => this.keep((text) => text.resize(size))
    this.version++
  }

  /** The lettering of the pages has only now arrived: set them again. */
  refresh() {
    if (this.text) this.after = () => this.keep((text) => text.reset())
  }

  /** Do something that moves pages about, and stay at the words that are being read. */
  keep(change) {
    const { text } = this
    const place = this.anchor ?? text.place(this.page)
    change(text)
    const at = text.sectionAt(place.s)
    // What lies before the reader is set at once, so that the page does not go blank.
    if (this.opened && text.sections[at]?.words < 40000) text.settle(at)
    this.page = clamp(text.indexOf(place), 0, text.count - 1)
    this.hand.adopt(this.page)
    text.attend(this.page)
    // A page that was waited for has its words now, and from here on they are what counts.
    if (this.anchor?.of) this.anchor = text.place(this.pageRead)
    this.version++
  }

  remember() {
    const { text, copy, page } = this
    if (!text || !this.opened) return
    const { section, waiting } = text.info(this.pageRead)
    if (waiting) return
    const place = text.place(this.pageRead)
    this.memory.places[copy.id] = {
      ...place,
      share: text.share(page),
      title: section,
      at: Date.now(),
    }
    clearTimeout(this.saving)
    this.saving = setTimeout(() => store(this.memory), 500)
  }

  /* ------------------------------------------------------------------- frames */

  /**
   * Bring in what has arrived and set some of it, for about `budget` milliseconds.
   * Returns true while there is more to do.
   */
  update(dt, budget) {
    const { text, hand } = this
    if (!text) return false
    const state = hand.readerState()
    const lying = this.opened && state?.open === 1
    if (lying) this.since += dt
    // While a leaf is in the air the book stays as it is.
    if (state?.turning) return true
    if (this.after) {
      const { after } = this
      this.after = null
      after()
    }
    this.lastCommit += dt
    if (this.arrived.length) {
      const { arrived } = this
      this.arrived = []
      this.keep((into) => {
        for (const { part, chapters, error } of arrived) {
          if (chapters) into.fill(part, chapters)
          else into.fail(part, error.say ?? "This part could not be fetched.")
        }
      })
    }
    const aim = this.aim()
    if (aim) text.focus = Math.max(0, text.sectionAt(aim.s))
    const more = text.work(budget)
    const focused = text.sections[text.focus]
    const wanted = focused && !focused.sheets && text.ready.some((r) => r.section === focused)
    if (text.waiting && (wanted || this.lastCommit > COMMIT || !more)) {
      this.lastCommit = 0
      this.keep((into) => into.commit())
      if (aim) text.focus = Math.max(0, text.sectionAt(aim.s))
    }
    if (aim && lying && this.since >= REST) {
      const section = text.sections[text.sectionAt(aim.s)]
      if (section?.sheets) {
        this.goal = null
        this.go(text.indexOf(aim))
      }
    }
    this.fetchMore()
    return more || text.waiting || this.arrived.length > 0
  }

  /* ----------------------------------------------------------- what the page says */

  /** The page, or the two pages, that lie before the reader. */
  shown() {
    const state = this.hand.readerState()
    const count = this.count
    const spread = Math.floor((this.page + 1) / 2)
    const pages = state?.single ? [this.page] : [spread * 2 - 1, spread * 2]
    return pages.filter((page) => page >= 0 && page < count)
  }

  /** What a page is: { number, section, blank, waiting, missing }. */
  about(index) {
    if (this.text) return this.text.info(index)
    const { number = 0, section = "", kind } = this.hand.pages?.[index] ?? {}
    return { number, section, blank: kind === "blank", waiting: false, missing: false }
  }

  /** Of the pages that show, the one being read: the page turned to, if it says anything. */
  get pageRead() {
    const filled = this.shown().filter((index) => !this.about(index).blank)
    return filled.includes(this.page) ? this.page : (filled[0] ?? this.page)
  }

  /** The chapter the reader is in, by its id. */
  get sectionNow() {
    return this.text?.place(this.pageRead).s
  }

  /** Everything the bars round an open book need to know. Asked for every frame. */
  view() {
    const state = this.hand.readerState()
    if (!state || !this.copy) return null
    const { text, page } = this
    const { count, single, dir } = state
    const lies = state.open === 1
    const signature = [page, count, single, lies, this.version, text?.version].join()
    if (this.seen?.signature === signature) return this.seen
    const shown = this.shown()
    const spread = Math.floor((page + 1) / 2)
    // Of two pages, the chapter is that of the one that was turned to, if it says anything.
    const info = shown.map((index) => this.about(index))
    const aimed = info[shown.indexOf(page)]
    const main = aimed && !aimed.blank ? aimed : (info.find((entry) => !entry.blank) ?? info[0])
    this.seen = {
      signature,
      page,
      count,
      single,
      dir,
      ready: lies,
      start: single ? page <= 0 : spread <= 0,
      end: single ? page >= count - 1 : spread >= count / 2,
      numbers: info.filter((entry) => entry.number && !entry.blank).map((entry) => entry.number),
      // Until every chapter is set, how many pages there are is not known.
      total: text?.sections.some((section) => !section.sheets) ? 0 : count,
      section: main?.section ?? "",
      share: text ? text.share(page) : count > 1 ? page / (count - 1) : 0,
      waiting: this.waiting,
      asking: this.asking,
      problem: this.problem,
    }
    return this.seen
  }

  /** The words of the pages before the reader, for a screen reader. */
  words() {
    const list = this.hand.pages
    return this.shown()
      .map((index) => (this.text ? this.text.read(index) : (list?.[index]?.text ?? "")))
      .filter(Boolean)
      .join("\n")
  }

  /** The chapters, for the list beside the book. */
  outline() {
    if (this.text) return this.text.outline()
    const list = this.hand.pages ?? []
    const out = []
    list.forEach(({ section, number, kind }, index) => {
      if (kind === "blank" || !section || out[out.length - 1]?.title === section) return
      out.push({ title: section, page: number, index, heads: [], front: false, note: "" })
    })
    return out
  }

  /** How many of the volume's parts are in the book. */
  get gathered() {
    const parts = this.copy?.volume?.parts.length ?? 0
    const { text } = this
    if (!text) return { have: 0, parts }
    const missing = new Set(
      text.sections.filter((s) => s.part !== undefined && !s.blocks).map((s) => s.part),
    )
    for (const part of this.trouble.keys()) missing.add(part)
    return { have: parts - missing.size, parts }
  }
}

export { SIZES }
