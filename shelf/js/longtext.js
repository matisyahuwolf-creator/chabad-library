// A whole book of running text, set as pages.
//
// pages.js sets a short book all at once. A translation can run to two thousand pages,
// so here a book is a row of sections (its title, its contents, each chapter) that are
// broken into lines one after another, a few milliseconds at a time, beginning where the
// reader is. A section that is not set yet, or whose text has not arrived, stands in the
// book as a guess of how many pages it will take. Only the places where lines break are
// kept; the lines themselves are made again when a page is painted.
//
// Every section takes an even number of pages, so each begins on the front of a leaf and
// nothing that happens elsewhere in the book moves a page to the other side.
//
// The reader's place is a letter in a section, never a page number, so it holds when the
// type is made larger or the chapters before it turn out longer than was guessed.

import { FONT_HEBREW, makeCanvas } from "./bookart.js"
import { canDivide, divide } from "./hyphens.js"
import { blockText, textOf } from "./manuscript.js"
import {
  BODY,
  CAPS,
  CAP_HEIGHT,
  MARGIN,
  MEASURE,
  ROMAN,
  WIDTH,
  block as plainShape,
  breakLines,
  centred,
  composeTitlePage,
  dropCap,
  flourishOps,
  gridOf,
  hebrewLine,
  layLine,
  lookOf,
  loosest,
  pageFrame,
  paginate,
  paintOps,
  paintPaper,
  parseHtml,
  polish,
  refine,
  ruleOp,
  shifted,
  textWidth,
  tokenize,
  tracked,
} from "./pages.js"
import { clamp, hashString } from "./util.js"

/** The sizes the type can be set in, in thousandths of the page's width. */
export const SIZES = [33, BODY, 46, 55]

const HEBREW_TEXT = (size) => `400 ${size}px ${FONT_HEBREW}`
// What stands before the text itself: help with it, and the front matter of the printed book.
const AIDS =
  /^((map of the main concepts|concept diagram|concepts in this part|before you begin|how to (read|use) this book|about this translation|(title|copyright|printer['\u2019]s) page)$|front matter|preface|publishers?['\u2019]s? preface)/i
const even = (count) => count + (count % 2)
const letters = (text) => (text.match(/[\p{L}\p{N}]/gu) || []).length
const styled = (runs, change) => runs.map((run) => ({ ...run, ...change }))
const said = (text, change = {}) => [{ text, italic: false, bold: false, ...change }]

/** How large a picture in a data: URI is, read from its first bytes. */
function pictureSize(data) {
  try {
    const head = atob(data.slice(data.indexOf(",") + 1, data.indexOf(",") + 88001))
    const byte = (i) => head.charCodeAt(i)
    const two = (i) => byte(i) * 256 + byte(i + 1)
    if (head.startsWith("\x89PNG")) return [two(16) * 65536 + two(18), two(20) * 65536 + two(22)]
    if (byte(0) === 0xff && byte(1) === 0xd8) {
      for (let i = 2; i < head.length - 9; ) {
        const kind = byte(i + 1)
        if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
          return [two(i + 7), two(i + 5)]
        }
        i += 2 + two(i + 2)
      }
    }
    if (head.startsWith("GIF8")) return [byte(6) + byte(7) * 256, byte(8) + byte(9) * 256]
  } catch {
    // A picture that cannot be read is given a plain shape.
  }
  return [4, 3]
}

/** A long line for the head of a page, cut at a word if it will not fit. */
function headLine(text, width) {
  const words = polish(text).toUpperCase().split(" ")
  for (let count = words.length; count > 0; count--) {
    const cut = count < words.length
    const line = tracked(CAPS, 22, words.slice(0, count).join(" ") + (cut ? "\u2026" : ""), 0.18)
    if (line.width <= width || count === 1) return line
  }
  return tracked(CAPS, 22, "", 0.18)
}

/** The first row of a page that belongs to the text itself. */
function firstRow(sheet) {
  return sheet?.find(({ row }) => !row.gap && row.b >= 0)?.row
}

export class LongText {
  /**
   * @param options.book, rebbe, binding  the catalog record and its binding
   * @param options.leaf    the size of a page in centimetres: { w, h }
   * @param options.volume  { id, name, words, explained, parts: [{ title, words, gate }] }
   * @param options.size    one of SIZES
   */
  constructor({ book, rebbe, binding, leaf, volume, size = BODY }) {
    this.book = book
    this.rebbe = rebbe
    this.leaf = leaf
    this.volume = volume
    this.height = (WIDTH * leaf.h) / leaf.w
    this.rtl = book.binding !== "ltr"
    this.look = lookOf(book, binding)
    this.version = 0 // goes up whenever pages are added, dropped or moved
    this.stamp = 0 // goes up when every page must be drawn again
    this.pace = 0 // words to a page, measured as the book is set
    this.mark = null // words that were searched for: { s, b, from, to }
    this.focus = 0
    this.ready = []
    this.job = null
    this.tokens = new Map()
    this.pictures = new Map()
    this.made = 0 // sections so far: one made anew under the same name is another section
    const name = volume.name ? `${book.title}, ${volume.name}` : book.title
    this.name = name
    this.sections = [
      this.section("title", { title: "Title page", kind: "title", blocks: this.aboutBlocks([]) }),
      this.section("contents", { title: "Contents", blocks: [] }),
      this.section("overview", { title: "About this work", blocks: this.overviewBlocks() }),
      ...volume.parts.map((part, index) =>
        this.section(String(index), {
          title: polish(part.title),
          part: index,
          kind: "wait",
          words: part.words,
          gate: part.gate,
        }),
      ),
    ].filter((section) => section.id !== "overview" || section.blocks.length)
    this.chapters = this.sections.filter((section) => section.part !== undefined).length
    this.resize(size)
  }

  section(id, more) {
    const key = ++this.made
    return {
      id,
      key,
      kind: "text",
      words: 0,
      blocks: null,
      sets: [],
      sheets: null,
      count: 2,
      ...more,
    }
  }

  /* ------------------------------------------------------------ the front */

  /** What stands on the back of the title page: a word on the translation. */
  aboutBlocks(preface) {
    const label = this.volume.explained
      ? "This is a working translation, made for private study. It has not been checked against a printed edition of the original."
      : "This translation was made for private study. It has not been checked against a printed edition of the original."
    const own = preface.filter((block) => block.runs && block.t !== "title")
    const blocks = own.map((block) => (block.t === "p" ? { t: "note", runs: block.runs } : block))
    // Some of the translations say it themselves.
    const words = own.map(blockText).join(" ")
    if (/private study/i.test(words) && /not checked/i.test(words)) return blocks
    if (blocks.length) blocks.push({ t: "break" })
    return [...blocks, { t: "note", runs: said(label) }]
  }

  /**
   * What a translation says about itself. A line or two go behind the title page;
   * anything longer has pages of its own before the text.
   */
  introduce(preface) {
    const long = preface.words > 110
    this.renew("title", this.aboutBlocks(long ? [] : preface.blocks))
    if (!long || this.sections.some((section) => section.id === "about")) return
    const title = "About this translation"
    const blocks = preface.blocks.filter((block) => block.t !== "title")
    const first = this.sections.findIndex((section) => section.part !== undefined)
    this.sections.splice(
      first,
      0,
      this.section("about", { title, blocks: [{ t: "title", runs: said(title) }, ...blocks] }),
    )
  }

  overviewBlocks() {
    const lead = parseHtml(this.book.description)
    const overview = parseHtml(this.book.overview)
    if (!overview.length) return []
    return [
      { t: "title", runs: said("About this work") },
      ...lead.map((runs) => ({ t: "lead", runs })),
      ...overview.map((runs) => ({ t: "p", runs })),
    ]
  }

  contentsBlocks() {
    const blocks = [{ t: "title", runs: said("Contents") }]
    const text = this.sections.filter((section) => section.part !== undefined)
    // A book of a few long chapters is easier to use with their parts listed too.
    const deep = text.reduce((sum, { heads }) => sum + 1 + (heads?.length ?? 0), 0) <= 64
    for (const section of text) {
      if (!section.title) continue
      const runs = said(section.title)
      if (section.note) runs.push({ text: `  ${section.note}`, italic: true, bold: false })
      if (section.gate) {
        blocks.push({ t: "gate", runs, to: section.id })
        continue
      }
      blocks.push({ t: "toc", depth: 0, runs, to: section.id })
      if (!deep) continue
      for (const head of section.heads ?? []) {
        blocks.push({ t: "toc", depth: 1, runs: said(head.title), to: section.id, b: head.block })
      }
    }
    return blocks.length > 1 ? blocks : []
  }

  /* ----------------------------------------------------------- the styles */

  /** Set the whole book again in another size of type. The caller keeps the place. */
  resize(size) {
    this.size = size
    this.grid = gridOf(this.height, size)
    const { leading } = this.grid
    const body = {
      size,
      leading,
      italic: false,
      align: size > 42 ? "left" : "justify",
    }
    const small = size * 0.9
    this.style = {
      body,
      left: { ...body, align: "left" },
      quote: { ...body, size: size * 0.96 },
      lead: { ...body, size: size * 1.06, italic: true, align: "center" },
      note: { ...body, size: small, italic: true, align: "center" },
      mid: { ...body, align: "center" },
      date: { ...body, italic: true, align: "center" },
      title: { ...body, size: size * 1.42, leading: size * 1.72, align: "center" },
      longTitle: { ...body, size: size * 1.2, leading: size * 1.5, align: "center" },
      head: { ...body, size: size * 1.07, align: "left" },
      sub: { ...body, italic: true, align: "left" },
      cell: { ...body, size: small, align: "left" },
    }
    this.pace = 0
    this.reset()
  }

  /** Forget every line break: the type has changed, or a typeface arrived late. */
  reset() {
    this.stamp++
    this.ready = []
    this.job = null
    this.tokens.clear()
    for (const section of this.sections) {
      section.sets = []
      section.sheets = null
    }
    this.measure()
  }

  /** How many pages a section will probably take. */
  guess(section) {
    const { lines } = this.grid
    const pace = this.pace || ((MEASURE / (this.size * 0.42)) * lines) / 6.6
    const chapters = section.kind === "wait" ? Math.max(1, section.words / 9000) : 1
    return even(Math.max(2, Math.ceil(section.words / pace + chapters)))
  }

  /** Work out where every section starts, after some of them have changed. */
  measure() {
    let at = 0
    let known = true
    for (const section of this.sections) {
      section.start = at
      section.numbered = known
      if (section.sheets) section.count = even(Math.max(section.sheets.length, 1))
      else {
        section.count = this.guess(section)
        known = false
      }
      at += section.count
    }
    this.count = Math.max(4, at)
    this.version++
  }

  /* ------------------------------------------------------- text that comes */

  /** The text of one part has arrived. `chapters` are as manuscript.js makes them. */
  fill(part, chapters) {
    const at = this.sections.findIndex((section) => section.id === String(part))
    if (at < 0) return
    const preface = chapters[0]?.preface ? chapters[0] : null
    const text = preface ? chapters.slice(1) : chapters
    const { gate } = this.sections[at]
    const made = text.map((chapter, index) =>
      this.section(`${part}.${index}`, {
        title: polish(chapter.title),
        note: chapter.note && polish(chapter.note),
        heads: chapter.heads,
        blocks: chapter.blocks,
        words: chapter.words,
        gate,
        part,
      }),
    )
    if (!made.length) made.push(this.failed(part, "This part of the book is empty."))
    if (this.sections[at] === this.job?.section) this.job = null
    this.sections.splice(at, 1, ...made)
    if (preface) this.introduce(preface)
    this.renew("contents", this.contentsBlocks())
    this.measure()
  }

  /** A part that could not be had says so, on a page of its own. */
  failed(part, words) {
    const { title } = this.volume.parts[part]
    const blocks = [{ t: "note", runs: said(words) }]
    if (title) blocks.unshift({ t: "title", runs: said(title) })
    return this.section(String(part), { title: polish(title), part, blocks, missing: true })
  }

  fail(part, words) {
    const at = this.sections.findIndex((section) => section.id === String(part))
    if (at < 0 || !["wait", "text"].includes(this.sections[at].kind)) return
    if (this.sections[at].blocks && !this.sections[at].missing) return
    this.sections[at] = this.failed(part, words)
    this.measure()
  }

  /** Put a part that failed back to waiting. */
  await(part) {
    const at = this.sections.findIndex((section) => section.id === String(part))
    if (at < 0 || !this.sections[at].missing) return
    const { title, words, gate } = this.volume.parts[part]
    this.sections[at] = this.section(String(part), {
      title: polish(title),
      part,
      kind: "wait",
      words,
      gate,
    })
    this.measure()
  }

  renew(id, blocks) {
    const at = this.sections.findIndex((section) => section.id === id)
    if (at < 0) return
    const old = this.sections[at]
    if (this.job?.section === old) this.job = null
    this.sections[at] = this.section(id, { title: old.title, kind: old.kind, blocks })
    this.ready = this.ready.filter((entry) => entry.section !== old)
  }

  /* --------------------------------------------------------------- setting */

  /** The section to set next: where the reader is, then onward, then from the front. */
  next() {
    const list = this.sections
    const open = (section) =>
      section?.blocks && !section.sheets && !this.ready.some((entry) => entry.section === section)
    const at = clamp(this.focus, 0, list.length - 1)
    for (const i of [at, at + 1, at - 1]) if (open(list[i])) return list[i]
    for (let i = at + 2; i < Math.min(list.length, at + 6); i++) if (open(list[i])) return list[i]
    return list.find(open)
  }

  /** Set for at most `budget` milliseconds. Returns whether there is more to do. */
  work(budget) {
    const end = performance.now() + budget
    do {
      if (!this.job) {
        const section = this.next()
        if (!section) return false
        this.job = { section, run: this.lay(section) }
      }
      const { done, value } = this.job.run.next()
      if (done) {
        this.ready.push({ section: this.job.section, sheets: value })
        this.job = null
      }
    } while (performance.now() < end)
    return true
  }

  /** Whether sections have been set that are not in the book yet. */
  get waiting() {
    return this.ready.length > 0
  }

  /** Put the sections that have been set into the book. Moves pages: keep the place. */
  commit() {
    if (!this.ready.length) return false
    for (const { section, sheets } of this.ready) section.sheets = sheets
    this.ready = []
    const done = this.sections.filter((section) => section.sheets && section.words > 400)
    if (done.length) {
      const words = done.reduce((sum, section) => sum + section.words, 0)
      this.pace = words / done.reduce((sum, section) => sum + section.sheets.length, 0)
    }
    this.measure()
    return true
  }

  /** Set one section now, whatever it takes, and put it in the book. */
  settle(index) {
    const section = this.sections[index]
    if (!section?.blocks || section.sheets) return
    if (this.job?.section === section) this.job = null
    const run = this.lay(section)
    let step = run.next()
    while (!step.done) step = run.next()
    this.ready.push({ section, sheets: step.value })
    this.commit()
  }

  /** Where the text of a section begins, after its title and what stands with it. */
  opens(section) {
    if (section.opens === undefined) {
      const at = section.blocks.findIndex(
        ({ t, runs }) =>
          !["title", "date", "lead", "mid", "note"].includes(t) &&
          !(t === "he" && textOf(runs).length < 160),
      )
      section.opens = at < 0 ? section.blocks.length : at
    }
    return section.opens
  }

  /** Break a section into lines and pages, a block at a time. */
  *lay(section) {
    const { leading, lines } = this.grid
    const rows = []
    const blocks = section.blocks
    const opens = this.opens(section)
    // A chapter opens a little way down its first page.
    if (section.kind !== "title") {
      const sink = blocks[0]?.t === "title" ? 1.6 : 0.6
      rows.push({ gap: true, keep: true, height: leading * sink })
      if (!opens) rows.push({ b: -1, k: 0, height: leading, keep: true })
    }
    for (let b = 0; b < blocks.length; b++) {
      if (b === opens && b > 0 && section.kind !== "title") {
        // The opening as a whole is so many lines deep, whatever its type.
        const depth = rows.reduce((sum, row) => sum + row.height, 0)
        const whole = Math.ceil((depth + leading * 0.55) / leading) * leading
        rows.push({ gap: true, keep: true, height: whole - depth })
      }
      this.setBlock(section, b, rows)
      yield
    }
    // A heading holds on to the two lines after it.
    rows.forEach((row, at) => {
      if (!row.heading) return
      let count = 0
      for (let i = at; i < rows.length - 1 && count < 3; i++) {
        if (!rows[i].gap && !rows[i].heading) count++
        if (count < 3) rows[i].keep = true
      }
    })
    if (section.kind === "title") {
      // The back of the title page: its few lines stand at the foot.
      const depth = rows.reduce((sum, row) => sum + row.height, 0)
      const spare = Math.floor((lines * leading - depth) / leading + 0.01) * leading
      if (spare > 0) rows.unshift({ gap: true, keep: true, height: spare })
    }
    const sheets = rows.length ? paginate(rows, lines * leading) : []
    if (section.kind === "title") sheets.unshift([])
    return sheets
  }

  /** What a block looks like, for the blocks that are lines of type. */
  form(section, b) {
    const { size, style, look } = this
    const { leading } = this.grid
    const block = section.blocks[b]
    const before = section.blocks[b - 1]
    const shape = (x, width, indent = 0) => ({ ...plainShape(width, indent), x })
    const plain = { runs: block.runs, style: style.body, color: look.ink, shape: shape(0, MEASURE) }
    switch (block.t) {
      case "title": {
        const long = textOf(block.runs).length > 84
        return {
          ...plain,
          style: long ? style.longTitle : style.title,
          shape: shape(12, MEASURE - 24),
          rule: true,
        }
      }
      case "date":
        return { ...plain, style: style.date, color: look.accent, shape: shape(30, MEASURE - 60) }
      case "head": {
        if (block.level >= 5) {
          return {
            ...plain,
            runs: styled(block.runs, { bold: true, italic: false }),
            style: { ...style.left, size: size * 0.88 },
            color: look.accent,
            heading: true,
          }
        }
        const sub = block.level > 2
        return {
          ...plain,
          runs: styled(block.runs, sub ? { italic: false } : { bold: true }),
          style: sub ? style.sub : style.head,
          color: look.accent,
          heading: true,
          // One line of air is shared out above and below, more of it above.
          above: leading * 0.66,
          below: leading * 0.34,
        }
      }
      case "li": {
        const step = size * 1.15
        const x = step * (block.depth + (block.mark ? 1 : 0))
        const own = block.mark && textWidth(ROMAN(size), block.mark)
        const hang = Math.max(x, own + size * 0.4)
        return { ...plain, style: style.left, shape: shape(hang, MEASURE - hang), bullet: x - step }
      }
      case "quote":
        return {
          ...plain,
          style: style.quote,
          shape: shape(size * 0.95, MEASURE - size * 1.5),
          bar: true,
        }
      case "lead":
        return { ...plain, style: style.lead, shape: shape(20, MEASURE - 40) }
      case "note":
        return { ...plain, style: style.note, color: look.quiet, shape: shape(40, MEASURE - 80) }
      case "mid":
        return { ...plain, style: style.mid, shape: shape(20, MEASURE - 40) }
      case "gate":
        return {
          ...plain,
          runs: styled(block.runs, { bold: true }),
          style: style.mid,
          color: look.accent,
          shape: shape(20, MEASURE - 40),
          heading: true,
          above: leading * 0.6,
          below: leading * 0.4,
        }
      case "toc": {
        const x = block.depth * size * 1.1
        const width = MEASURE - x - size * 2.6
        return {
          ...plain,
          style: { ...style.left, size: block.depth ? size * 0.92 : size },
          // Lines after the first stand in a little, under the first.
          shape: {
            settled: 1,
            widthAt: (k) => (k ? width - size * 0.8 : width),
            offsetAt: (k) => (k ? size * 0.8 : 0),
            x,
          },
          to: block,
        }
      }
      default: {
        const first =
          b === this.opens(section) ||
          !["p", "li", "quote", "he", "image", "note"].includes(before?.t)
        if (first && b === this.firstParagraph(section)) {
          const cap = this.capital(block.runs)
          if (cap) {
            const wide = (k) => (k < 3 ? MEASURE - cap.indent : MEASURE)
            return {
              ...plain,
              runs: cap.rest,
              shape: { settled: 3, widthAt: wide, offsetAt: (k) => (k < 3 ? cap.indent : 0), x: 0 },
              cap,
            }
          }
        }
        return { ...plain, shape: shape(0, MEASURE, first ? 0 : size * 1.3) }
      }
    }
  }

  /** The paragraph a chapter opens with, if it follows the chapter's own heading. */
  firstParagraph(section) {
    if (section.part === undefined && section.id !== "overview") return -1
    if (section.first === undefined) {
      const at = this.opens(section)
      const { t, runs } = section.blocks[at] ?? {}
      section.first = t === "p" && textOf(runs).length > 260 ? at : -1
    }
    return section.first
  }

  /** A large first letter, with the quotation mark before it if there is one. */
  capital(runs) {
    const all = refine(runs)
    const text = all.map((run) => run.text).join("")
    const [opening, quote, letter] = text.match(/^\s*(\u201c?)([A-Za-z])/) ?? []
    if (!opening) return null
    const cap = dropCap(
      quote + letter.toUpperCase(),
      this.look.accent,
      this.grid.leading,
      this.size,
    )
    let cut = opening.length
    const rest = []
    for (const run of all) {
      const gone = Math.min(cut, run.text.length)
      cut -= gone
      if (run.text.length > gone) rest.push({ ...run, text: run.text.slice(gone) })
    }
    const alone = /^\s/.test(text.slice(opening.length))
    return { ...cap, indent: cap.indent + (alone ? this.size * 0.1 : 0), rest, say: opening, alone }
  }

  /**
   * The words of a block as pieces for the line breaker. The last few are kept at hand.
   * `soft` is whether its longer words may be divided.
   */
  pieces(section, b, soft = section.sets[b]?.soft) {
    const key = `${section.key}:${b}${soft ? ":soft" : ""}`
    let entry = this.tokens.get(key)
    if (entry) return entry
    const form = this.form(section, b)
    const { shape } = form
    let narrowest = Infinity
    for (let k = 0; k <= shape.settled; k++) narrowest = Math.min(narrowest, shape.widthAt(k))
    // The words after a large capital have been through the printer already.
    const runs = form.cap ? form.runs : refine(form.runs)
    entry = { form, ...tokenize(runs, form.style, narrowest, soft ? divide : null) }
    this.tokens.set(key, entry)
    if (this.tokens.size > 70) this.tokens.delete(this.tokens.keys().next().value)
    return entry
  }

  /** Break one block into lines and add its rows. */
  setBlock(section, b, rows) {
    const { leading, lines: most } = this.grid
    const block = section.blocks[b]
    if (block.t === "break") {
      rows.push({ b, k: 0, height: leading, keep: false })
      return
    }
    if (block.t === "image") {
      const [w, h] = (block.shape ??= pictureSize(block.data))
      const room = most * leading
      const high = Math.min((MEASURE * h) / w, room)
      section.sets[b] = { width: (high * w) / h, high }
      rows.push({ b, k: 0, height: Math.min(room, Math.ceil(high / leading) * leading) })
      return
    }
    if (block.t === "sign") {
      const face = ROMAN(this.size)
      const wide = block.lines.map((runs) => textWidth(face, polish(textOf(runs))))
      section.sets[b] = { x: Math.max(0, MEASURE - Math.max(...wide)) }
      block.lines.forEach((_, k) =>
        rows.push({ b, k, height: leading, keep: k < block.lines.length - 1 }),
      )
      return
    }
    if (block.t === "he") {
      const size = this.size * 1.02
      const words = textOf(block.runs).split(" ")
      const lines = []
      let line = ""
      for (const word of words) {
        const longer = line ? `${line} ${word}` : word
        if (line && textWidth(HEBREW_TEXT(size), longer) > MEASURE - 60) {
          lines.push(line)
          line = word
        } else line = longer
      }
      if (line) lines.push(line)
      section.sets[b] = { lines }
      lines.forEach((_, k) => rows.push({ b, k, height: leading, keep: k < lines.length - 1 }))
      return
    }
    if (block.t === "table") {
      this.setTable(section, b, rows)
      return
    }

    const { form, ...words } = this.pieces(section, b, false)
    let { items, glue } = words
    if (!items.length) return
    const { align, size } = form.style
    let found = breakLines(items, glue, form.shape, align, size)
    // Words are divided only in a paragraph that would have a gappy line without it.
    let soft = false
    if (align === "justify" && canDivide() && loosest(items, glue, found, form.shape) > 0.8) {
      soft = true
      ;({ items, glue } = this.pieces(section, b, true))
      found = breakLines(items, glue, form.shape, align, size)
    }
    // A large capital needs three lines beside it.
    if (form.cap && found.length < 4) {
      section.first = -1
      this.tokens.clear()
      this.setBlock(section, b, rows)
      return
    }
    const breaks = new Uint16Array(found.length + 1)
    found.forEach((line, k) => (breaks[k] = line.from))
    breaks[found.length] = items.length
    section.sets[b] = { breaks, soft }
    const last = found.length - 1
    const { heading } = form
    if (form.above) rows.push({ gap: true, drop: true, keep: true, height: form.above })
    found.forEach((_, k) => {
      const together = form.cap ? 2 : 1
      const keep = heading || block.t === "title" || (k < last && (k < together || k === last - 1))
      rows.push({ b, k, height: form.style.leading, keep, heading })
    })
    if (form.below) rows.push({ gap: true, keep: true, height: form.below })
    if (form.rule) {
      const more = b + 1 < this.opens(section)
      rows.push({ b, k: -1, height: leading * (more ? 1.25 : 0.8), keep: true })
    }
  }

  setTable(section, b, rows) {
    const { size, style } = this
    const { leading } = this.grid
    const block = section.blocks[b]
    const gutter = size * 0.7
    const table = [
      ...(block.head.length ? [block.head.map((cell) => styled(cell, { bold: true }))] : []),
      ...block.rows,
    ]
    const columns = Math.max(...table.map((row) => row.length))
    const room = MEASURE - gutter * (columns - 1)
    const least = new Array(columns).fill(0)
    const most = new Array(columns).fill(0)
    const parts = table.map((row) =>
      row.map((cell, c) => {
        const { items, glue } = tokenize(refine(cell), style.cell, room)
        const whole = items.reduce((sum, item, i) => sum + item.w + (i ? glue[i - 1].w : 0), 0)
        for (const item of items) least[c] = Math.max(least[c], item.w)
        most[c] = Math.max(most[c], whole)
        return { items, glue }
      }),
    )
    const sum = (list) => list.reduce((total, value) => total + value, 0)
    let widths
    if (sum(most) <= room) {
      // Room to spare goes to the widest column.
      widths = most.slice()
      widths[most.indexOf(Math.max(...most))] += room - sum(most)
    } else {
      const spare = Math.max(0, room - sum(least))
      const wish = most.map((width, c) => Math.sqrt(Math.max(0, width - least[c])))
      const total = sum(wish) || 1
      widths = least.map((width, c) => width + (spare * wish[c]) / total)
      const over = sum(widths) / room
      if (over > 1) widths = widths.map((width) => width / over)
    }
    const xs = widths.map((_, c) => sum(widths.slice(0, c)) + gutter * c)
    const set = parts.map((row) =>
      row.map(({ items, glue }, c) => {
        const shape = plainShape(widths[c] + 0.5)
        return items.length ? breakLines(items, glue, shape, "left", style.cell.size) : []
      }),
    )
    const pad = leading * 0.36
    const heights = set.map((row) => Math.max(1, ...row.map((l) => l.length)) * leading + pad)
    section.sets[b] = { table: true, xs, widths, lines: set, heights, head: block.head.length > 0 }
    const above = leading * 0.5
    rows.push({ gap: true, drop: true, height: above })
    heights.forEach((height, k) => rows.push({ b, k, height, keep: k === 0 && heights.length > 1 }))
    const depth = above + sum(heights)
    rows.push({
      gap: true,
      drop: true,
      height: Math.ceil((depth + leading * 0.3) / leading) * leading - depth,
    })
  }

  /* -------------------------------------------------------------- painting */

  /** The section a page belongs to and which of its pages it is. */
  find(index) {
    const list = this.sections
    let lo = 0
    let hi = list.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (list[mid].start <= index) lo = mid
      else hi = mid - 1
    }
    const section = list[lo]
    return { section, at: lo, page: index - section.start }
  }

  /** What tells one drawn page from another: the same key, the same drawing. */
  key(index) {
    if (index < 0 || index >= this.count) return "none"
    const { section, page } = this.find(index)
    const state = section.sheets ? "" : "?"
    const number = section.numbered ? index : `-${index % 2}`
    const mark = this.mark?.s === section.id ? this.mark.id : ""
    // The page numbers in the contents are filled in as they become known.
    const known = section.id === "contents" ? this.version : ""
    const seen = section.pictured ?? 0
    return [section.key, page, state, number, mark, known, seen, this.stamp].join("/")
  }

  /** The rows of a page as drawing operations, placed on the page. */
  opsOf(section, sheet, frame, extra) {
    const ops = []
    for (const { row, y } of sheet) {
      if (row.gap) continue
      for (const op of this.rowOps(section, row)) {
        const placed = shifted(op, frame.left, frame.top + y)
        if (op.kind === "picture" || op.kind === "wash") extra.push(placed)
        else ops.push(placed)
      }
    }
    return ops
  }

  rowOps(section, row) {
    const { look, size } = this
    const { leading } = this.grid
    const half = MEASURE / 2
    if (row.b < 0) return flourishOps(look.accent, half, leading * 0.3, 56, 1.7)
    const block = section.blocks[row.b]
    const set = section.sets[row.b]
    if (block.t === "break") {
      const y = leading * 0.34
      return [-1, 0, 1].map((i) => ({
        kind: "ornament",
        color: look.accent,
        which: 0,
        x: half + i * size * 0.8,
        y,
        r: size * 0.11,
        weight: 1.4,
      }))
    }
    if (block.t === "image") {
      const y = (row.height - set.high) / 2
      const x = (MEASURE - set.width) / 2
      return [{ kind: "picture", block, section, x, y, w: set.width, h: set.high }]
    }
    if (block.t === "sign") {
      const font = ROMAN(size)
      const text = polish(textOf(block.lines[row.k]))
      const width = textWidth(font, text)
      const y = size * CAP_HEIGHT
      return [{ kind: "text", font, size, color: look.ink, x: set.x, y, text, width }]
    }
    if (block.t === "he") {
      const line = hebrewLine(
        HEBREW_TEXT,
        size * 1.02,
        set.lines[row.k],
        look.ink,
        half,
        size * 0.7,
      )
      return [...this.washes(section, row, [line]), line]
    }
    if (block.t === "table") return this.tableOps(section, row)
    if (row.k < 0) return flourishOps(look.accent, half, leading * 0.42, 56, 1.7)

    const { form, line } = this.lineOf(section, row)
    const ops = line.ops.map((op) => ({ ...op, x: op.x + form.shape.x, words: true }))
    if (form.cap && row.k === 0) ops.unshift(form.cap.op)
    if (form.bar) ops.push(ruleOp(size * 0.22, -leading * 0.2, 1.7, leading, look.accent))
    if (block.t === "li" && row.k === 0 && block.mark) {
      const number = block.mark !== "\u2022"
      const font = ROMAN(number ? size : size * 0.92)
      const width = textWidth(font, block.mark)
      const x = number
        ? form.shape.x - size * 0.4 - width
        : Math.max(0, form.bullet) + size * 0.3 - width / 2
      const color = number ? look.ink : look.accent
      ops.push({
        kind: "text",
        font,
        size,
        color,
        x: Math.max(0, x),
        y: size * CAP_HEIGHT,
        text: block.mark,
        width,
      })
    }
    if (form.to && row.k === set.breaks.length - 2) ops.push(...this.leaders(form, ops))
    return [...this.washes(section, row, ops), ...ops]
  }

  /** One line of a block, made again from where it breaks. */
  lineOf(section, row) {
    const { form, items, glue } = this.pieces(section, row.b)
    const { breaks } = section.sets[row.b]
    const { k } = row
    const at = Math.min(k, form.shape.settled)
    const line = layLine(
      items,
      glue,
      { from: breaks[k], to: breaks[k + 1] - 1 },
      form.style,
      form.color,
      form.shape.widthAt(at),
      form.shape.offsetAt(at),
      k === breaks.length - 2,
    )
    if (form.cap && k === 0) line.say = form.cap.say + (form.cap.alone ? " " : "") + line.say
    return { form, line, items }
  }

  tableOps(section, row) {
    const { style, look } = this
    const { leading } = this.grid
    const set = section.sets[row.b]
    const block = section.blocks[row.b]
    const head = set.head && row.k === 0
    const cellsHere = head ? block.head : block.rows[row.k - (set.head ? 1 : 0)]
    const ops = []
    cellsHere.forEach((cell, c) => {
      const runs = head ? styled(cell, { bold: true }) : cell
      const { items, glue } = tokenize(refine(runs), style.cell, MEASURE)
      const lines = set.lines[row.k][c]
      lines.forEach((line, k) => {
        const color = head ? look.accent : look.ink
        const last = k === lines.length - 1
        const made = layLine(items, glue, line, style.cell, color, set.widths[c], 0, last)
        for (const op of made.ops) {
          ops.push({ ...shifted(op, set.xs[c], k * leading), words: true })
        }
      })
    })
    const wash = this.washes(section, row, ops)
    const y = row.height - leading * 0.36
    ops.push(ruleOp(0, y, MEASURE, head ? 1.9 : 0.9, head ? look.accent : look.quiet))
    return [...wash, ...ops]
  }

  /** The dots and the page number that end a line of the contents. */
  leaders(form, ops) {
    const { size, look } = this
    const number = this.numberAt(form.to)
    if (!number) return []
    const font = ROMAN(size * 0.94)
    const text = String(number)
    const width = textWidth(font, text)
    const y = size * CAP_HEIGHT
    const last = ops[ops.length - 1]
    const from = last ? last.x + last.width + size * 0.4 : 0
    const to = MEASURE - width - size * 0.3
    const out = []
    const step = size * 0.42
    for (let x = MEASURE - size * 2.1; x > from; x -= step) {
      if (x < to) out.push(ruleOp(x, y - 2, 2.2, 2.2, look.quiet))
    }
    const color = look.ink
    out.push({ kind: "text", font, size, color, x: MEASURE - width, y, text, width })
    return out
  }

  /** The page number a line of the contents points to, once it is known. */
  numberAt({ to, b = 0 }) {
    const index = this.sections.findIndex((section) => section.id === to)
    const section = this.sections[index]
    if (!section?.numbered || !section.sheets) return 0
    return this.indexOf({ s: to, b, w: 0 }) + 1
  }

  /** How many letters of a block come before one of its rows. */
  lettersBefore(section, row) {
    if (row.k <= 0) return 0
    const block = section.blocks[row.b]
    const set = section.sets[row.b]
    const count = (list) => list.reduce((sum, text) => sum + letters(text), 0)
    if (set.breaks) {
      const { form, items } = this.pieces(section, row.b)
      const before = items.slice(0, set.breaks[row.k]).map((item) => item.text)
      return count(before) + (form.cap ? 1 : 0)
    }
    if (block.t === "he") return count(set.lines.slice(0, row.k))
    if (block.t === "sign") return count(block.lines.slice(0, row.k).map(textOf))
    if (block.t === "table") {
      const rows = [...(set.head ? [block.head] : []), ...block.rows].slice(0, row.k)
      return count(rows.flat().map(textOf))
    }
    return 0
  }

  /** A soft wash of colour behind words that were searched for. */
  washes(section, row, ops) {
    if (this.mark?.s !== section.id || this.mark.b !== row.b) return []
    const { from, to } = this.mark
    let at = this.lettersBefore(section, row)
    if (row.k === 0 && section.sets[row.b].breaks && this.pieces(section, row.b).form.cap) at = 1
    const out = []
    for (const op of ops) {
      if (!op.words && !op.rtl) continue
      const count = letters(op.text)
      if (count && at + count > from && at < to) {
        const { size, width } = op
        const x = op.align === "center" ? op.x - width / 2 : op.x
        out.push({
          kind: "wash",
          x: x - size * 0.1,
          y: op.y - size * 0.76,
          w: width + size * 0.2,
          h: size * 1.06,
        })
      }
      at += count
    }
    return out
  }

  /** What stands at the head and foot of a page. */
  furniture(section, page, index, frame) {
    const { look } = this
    const sheet = section.sheets?.[page]
    const out = []
    const opens = page === 0 || (section.kind === "title" && page < 2)
    if (sheet?.length && !opens) {
      const odd = index % 2 === 0
      const text = odd && section.title ? section.title : this.name
      out.push(centred(headLine(text, MEASURE), look.quiet, frame.centre, MARGIN.top - 50))
    }
    if (section.numbered && sheet?.length) {
      const font = ROMAN(31)
      const text = String(index + 1)
      out.push({
        kind: "text",
        font,
        size: 31,
        color: look.ink,
        x: frame.centre,
        y: this.height - MARGIN.bottom + 78,
        text,
        width: textWidth(font, text),
        align: "center",
      })
    }
    return out
  }

  paint(index, ppcm) {
    const { look, leaf, height } = this
    const { section, page } = this.find(index)
    const frame = pageFrame(index + 1, this.rtl, height)
    const canvas = makeCanvas(leaf.w * ppcm, leaf.h * ppcm)
    const ctx = canvas.getContext("2d")
    const sx = canvas.width / WIDTH
    const sy = canvas.height / height
    const seed = hashString(`${this.volume.id}/${section.id}/${page}`)
    paintPaper(ctx, canvas.width, canvas.height, look.paper, frame.gutter, seed)
    const extra = []
    let ops = []
    if (section.kind === "title" && page === 0) {
      ops = this.titlePage(frame).ops
    } else if (section.sheets) {
      ops = this.opsOf(section, section.sheets[page] ?? [], frame, extra)
    } else if (page === 0) {
      ops = this.waitingOps(section, frame)
    }
    for (const op of extra) {
      if (op.kind === "wash") {
        ctx.fillStyle = "rgba(214, 160, 40, 0.34)"
        ctx.fillRect(op.x * sx, op.y * sy, op.w * sx, op.h * sy)
      } else this.paintPicture(ctx, op, sx, sy)
    }
    paintOps(ctx, [...ops, ...this.furniture(section, page, index, frame)], sx, sy)
    return canvas
  }

  titlePage(frame) {
    return composeTitlePage(this.book, this.rebbe, this.look, frame, this.height, {
      volume: this.volume.name,
      line: this.volume.explained ? "Translated and explained" : "In English translation",
      printed: "Original first printed",
    })
  }

  /** A page whose text is still on its way. */
  waitingOps(section, frame) {
    const { size, look } = this
    const middle = frame.top + (frame.bottom - frame.top) * 0.4
    return [-1, 0, 1].map((i) => ({
      kind: "ornament",
      color: look.quiet,
      which: 0,
      x: frame.centre + i * size * 0.9,
      y: middle,
      r: size * 0.14,
      weight: 1.4,
    }))
  }

  paintPicture(ctx, op, sx, sy) {
    const { data } = op.block
    const box = [op.x * sx, op.y * sy, op.w * sx, op.h * sy]
    const picture = this.pictures.get(data)
    if (picture?.width) {
      // Printed on the paper: what is white in the picture is the paper itself.
      ctx.imageSmoothingQuality = "high"
      ctx.globalCompositeOperation = "multiply"
      ctx.drawImage(picture, ...box)
      ctx.globalCompositeOperation = "source-over"
      return
    }
    ctx.fillStyle = "rgba(112, 84, 48, 0.08)"
    ctx.fillRect(...box)
    if (picture !== undefined) return
    // It is drawn when it is ready, by painting the page again.
    this.pictures.set(data, null)
    const image = new Image()
    image.onload = () => {
      this.pictures.set(data, image)
      op.section.pictured = (op.section.pictured ?? 0) + 1
      this.onpicture?.()
    }
    image.src = data
  }

  /* ------------------------------------------------------- finding one's way */

  /** What a page is, for the bar under the book and for a screen reader. */
  info(index) {
    const { section, page } = this.find(clamp(index, 0, this.count - 1))
    const blank = !section.sheets?.[page]?.length && !(section.kind === "title" && page === 0)
    return {
      number: section.numbered ? index + 1 : 0,
      section: section.title,
      part: section.part,
      waiting: !section.sheets,
      missing: Boolean(section.missing),
      blank,
    }
  }

  /** The words of a page, each paragraph on a line of its own. */
  read(index) {
    const { section, page } = this.find(index)
    if (section.kind === "title" && page === 0) {
      return this.titlePage(pageFrame(index + 1, this.rtl, this.height)).say.join("\n")
    }
    const out = []
    let block = -2
    let text = ""
    let glued = false
    const close = () => {
      if (text) out.push(text)
      text = ""
    }
    for (const { row } of section.sheets?.[page] ?? []) {
      if (row.gap || row.b < 0 || row.k < 0) continue
      const source = section.blocks[row.b]
      if (row.b !== block) close()
      block = row.b
      if (section.sets[row.b]?.breaks) {
        const { line } = this.lineOf(section, row)
        const mark = !text && row.k === 0 && source.mark ? `${source.mark} ` : ""
        text += mark + (text && !glued ? " " : "") + line.say
        glued = line.glued
      } else if (source.t === "sign") out.push(textOf(source.lines[row.k]))
      else if (source.t === "he") out.push(section.sets[row.b].lines[row.k])
      else if (source.t === "image") out.push(source.alt || "A picture")
      else if (source.t === "table") {
        const { head } = section.sets[row.b]
        const cellsHere = head && row.k === 0 ? source.head : source.rows[row.k - (head ? 1 : 0)]
        out.push(cellsHere.map(textOf).join(" \u2014 "))
      }
    }
    close()
    return out.join("\n")
  }

  /**
   * The place a page shows: its section, a block of it, and how many letters into it. In a
   * section that is not set yet it is a page of the number that were reckoned with (`of`).
   */
  place(index) {
    const { section, page } = this.find(clamp(index, 0, this.count - 1))
    const { id, sheets } = section
    if (!sheets) return { s: id, b: 0, w: 0, p: page, of: section.count }
    // An empty page, at the end of a section, goes by the one before it.
    let row
    for (let at = page; at >= 0 && !row; at--) row = firstRow(sheets[at])
    if (!row) return { s: id, b: 0, w: 0, p: page }
    return { s: id, b: row.b, w: this.lettersBefore(section, row), p: page }
  }

  /** Where a section is in the book. A part may be known by a chapter of it, and back. */
  sectionAt(id) {
    const name = String(id)
    const exact = this.sections.findIndex((section) => section.id === name)
    if (exact >= 0) return exact
    const [part] = name.split(".")
    return this.sections.findIndex((section) => String(section.part) === part)
  }

  /** The page that shows a place. */
  indexOf({ s, b = 0, w = 0, p = 0, of = 0 }) {
    const at = this.sectionAt(s)
    if (at < 0) return 0
    const section = this.sections[at]
    if (!section.sheets || section.kind === "title" || of) {
      const page = of ? Math.floor((p / of) * section.count) : p
      return section.start + clamp(page, 0, section.count - 1)
    }
    let page = 0
    for (let j = 0; j < section.sheets.length; j++) {
      const first = firstRow(section.sheets[j])
      if (!first) continue
      if (first.b > b || (first.b === b && this.lettersBefore(section, first) > w)) break
      page = j
    }
    return section.start + page
  }

  /** Tell the typesetter where the reader is. */
  attend(index) {
    this.focus = this.find(clamp(index, 0, this.count - 1)).at
  }

  /** The place the text itself begins, after the front of the book and its study aids. */
  get beginning() {
    const text = this.sections.filter((section) => section.part !== undefined)
    const first = text.find((section) => !section.gate && !AIDS.test(section.title)) ?? text[0]
    return { s: first?.id ?? "title", b: 0, w: 0 }
  }

  /** How much of the text lies before a page, from 0 to 1. */
  share(index) {
    const first = this.sections.find((section) => section.part !== undefined)
    if (!first) return 0
    const length = this.count - first.start - 2
    return length > 0 ? clamp((index - first.start) / length, 0, 1) : 0
  }

  /** Every chapter, with the headings inside it, for the list beside the book. */
  outline() {
    return this.sections
      .filter((section) => section.id !== "contents")
      .map((section) => ({
        id: section.id,
        title: section.title,
        note: section.note ?? "",
        gate: Boolean(section.gate),
        front: section.part === undefined,
        waiting: section.kind === "wait",
        missing: Boolean(section.missing),
        page: section.numbered && section.sheets ? section.start + 1 : 0,
        place: { s: section.id, b: 0, w: 0 },
        heads: (section.heads ?? []).map((head) => ({
          title: polish(head.title),
          page: this.numberAt({ to: section.id, b: head.block }),
          place: { s: section.id, b: head.block, w: 0 },
        })),
      }))
  }

  /** Look for words, a little at a time. Yields the places found so far. */
  *search(query, most = 300) {
    const level = (text) =>
      text
        .toLowerCase()
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201c\u201d]/g, '"')
    const want = level(query.replace(/\s+/g, " ").trim())
    const hits = []
    if (want.length < 2) return hits
    let count = 0
    for (const section of this.sections) {
      if (section.part === undefined || !section.blocks) continue
      for (let b = 0; b < section.blocks.length; b++) {
        const text = blockText(section.blocks[b])
        const hay = level(text)
        for (let at = hay.indexOf(want); at >= 0; at = hay.indexOf(want, at + want.length)) {
          const from = letters(text.slice(0, at))
          hits.push({
            title: section.title,
            before: text.slice(Math.max(0, at - 60), at),
            match: text.slice(at, at + want.length),
            after: text.slice(at + want.length, at + want.length + 90),
            s: section.id,
            b,
            from,
            to: from + letters(text.slice(at, at + want.length)),
          })
          if (hits.length >= most) return hits
        }
        if (++count % 60 === 0) yield hits
      }
    }
    return hits
  }

  /** Mark something that was found, or nothing, and return its place. */
  show(hit) {
    if (!hit) {
      this.mark = null
      return null
    }
    const { s, b, from, to } = hit
    this.mark = { s, b, from, to, id: `${b}.${from}` }
    return { s, b, w: from }
  }
}
