// How the file of a translation becomes a book: chapters, each a list of plain blocks
// that longtext.js can set in type. Nothing here changes the words. It only works out
// which lines are headings, lists, tables and pictures, so that they can look it.
//
// A chapter is { title, note, blocks, heads, words }. `heads` lists the headings inside
// it, for the table of contents: { title, block } with the block's place in `blocks`.
//
// A block is { t, runs … }, where runs are [{ text, italic, bold }] and t is one of
//   title  the opening line of a chapter        head   a heading, `level` 2 to 5
//   date   the line that opens a discourse      p      a paragraph
//   note   a line about the text, not of it     mid    a short centred line
//   li     an item of a list, `depth`, `mark`   quote  a passage set in
//   he     a passage in Hebrew                  sign   lines signed at the foot of a letter
//   break  a pause                              table  `head`, `rows`: cells of runs
//   image  `data`, a data: URI, and `alt`

const plainRuns = (text) => [{ text, italic: false, bold: false }]

export const textOf = (runs) =>
  runs
    .map((run) => run.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim()

const countWords = (text) => (text.match(/\S+/g) || []).length

/** The words of a block as one plain string: what search looks through. */
export function blockText(block) {
  if (block.t === "table") {
    return [block.head, ...block.rows].map((row) => row.map(textOf).join(" ")).join(" ")
  }
  if (block.t === "sign") return block.lines.map(textOf).join(" ")
  return block.runs ? textOf(block.runs) : ""
}

/** Collects chapters as a file is read from the top. */
class Outline {
  constructor(title = "") {
    this.chapters = []
    this.first = title
  }

  get now() {
    if (!this.chapters.length) this.open(this.first)
    return this.chapters[this.chapters.length - 1]
  }

  open(title, note = "") {
    this.chapters.push({ title: title.trim(), note: note.trim(), blocks: [], heads: [], words: 0 })
  }

  add(block) {
    const chapter = this.now
    chapter.blocks.push(block)
    chapter.words += countWords(blockText(block))
  }

  head(level, runs) {
    const chapter = this.now
    if (level < 4) chapter.heads.push({ title: textOf(runs), block: chapter.blocks.length })
    this.add({ t: "head", level, runs })
  }

  done() {
    return this.chapters.filter((chapter) => chapter.blocks.length)
  }
}

const tidy = (source) =>
  String(source ?? "")
    .replace(/^\ufeff/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/[\u200b\u2060\ufeff]/g, "")

/** The opening words of a paragraph, for a discourse that is known by them. */
function openingWords(text, limit = 74) {
  const quoted = text.match(/^["\u201c]([^"\u201d]{3,400})/)
  let words = (quoted ? quoted[1] : text.replace(/^\(?\d{1,3}[.)]\s*/, ""))
    .replace(/\s*[[(][^\])]*[\])]/g, "")
    .trim()
  const cut = words.length > limit
  if (cut) words = words.slice(0, limit).replace(/\s+\S*$/, "")
  words = words.replace(/[\s,;:.\u2013\u2014-]+$/, "")
  return quoted ? `\u201c${words}${cut ? "\u2026" : ""}\u201d` : `${words}\u2026`
}

/* -------------------------------------------------------------- plain text */

// "With G-d's help. Shabbos Parshas Noach, 5631." stands over a discourse. Some translations
// have "Thank G-d." for the same two letters.
const HEAVEN =
  /^\[?(?:With (?:the )?(?:G-d['\u2019]s |Heaven['\u2019]s )?help(?: of (?:Heaven|Hashem|G-d))?|Thank G-d|Baruch Hashem|Blessed is Hashem)\]?[.,]/i
const NAMED =
  /^(?:Maamar|Maamarim|Sichah|Sicha|Sichos|Talks?|Letters?|Summary|Foreword|Preface|Introduction|Additions?|Addend(?:um|a)|Appendix|Notes for|Chapter|Kitzur)\b/i
const MONTHS =
  "Tishrei|Marcheshvan|MarCheshvan|Cheshvan|Kislev|Teves|Shevat|Adar|Nissan|Iyar|Sivan|Tammuz|Av|Menachem Av|Elul"
const DATED = new RegExp(
  `^(?:(?:Summer|Winter|Spring|Autumn|${MONTHS}|(?:The |Erev |Motzaei |\\d{1,2} ).{2,60}?|.{3,48}?),? )?5\\d{3}$`,
)
// A line cut short in the middle of a sentence is no heading, though it ends like one.
const SENTENCE =
  /^(?:And|But|So|Then|Now|Because|Since|With|That|This|These|Those|Here|There|It|If|When|What['\u2019]s|We|He|They|I|You|For|As|In|At first|To understand|One could|Also|Still|Even)\b/

const closes = (text) => /[.:,;?!"\u201d')\]\u2026]$/.test(text)

/**
 * A plain text file: paragraphs parted by empty lines. Some have their headings marked
 * with "###"; in the others a heading is a short line with nothing to close it.
 */
function readPlain(source, title = "") {
  const paragraphs = tidy(source)
    .split(/\n[ \t]*(?:\n[ \t]*)+/)
    .map((text) => text.trim())
    .filter(Boolean)
  const marked = paragraphs.some((text) => /^#{1,5} /.test(text))
  const out = new Outline(title)
  // A file that is one part of a volume opens with its own title.
  const own = Boolean(title)
  let fresh = false // whether the chapter has only its opening so far
  let above = "" // an opening line that stood over the heading of the chapter it belongs to
  // The first lines of a file that is a whole volume are a note about it. The text
  // itself starts a chapter, named after its heading or known by its opening words.
  const begin = (name) => {
    if (out.now.preface) out.open(name)
  }

  paragraphs.forEach((text, index) => {
    const next = paragraphs[index + 1] ?? ""
    const flat = text.replace(/\s*\n\s*/g, " ")

    if (index === 0) {
      if (own) {
        out.open(title)
        const [, name, occasion] = flat.match(/^(.*\S) - (\S.*)$/) ?? [null, flat, ""]
        out.add({ t: "title", runs: plainRuns(name) })
        if (occasion) out.add({ t: "date", runs: plainRuns(occasion) })
        fresh = true
        return
      }
      out.open("About this translation")
      out.now.preface = true
      for (const line of text.split(/\s*\n\s*/)) out.add({ t: "note", runs: plainRuns(line) })
      return
    }

    const heading = text.match(/^(#{1,5}) +(.*)$/s)
    if (heading) {
      const level = heading[1].length
      const runs = plainRuns(heading[2].replace(/\s+/g, " "))
      if (level <= 3) {
        out.open(textOf(runs))
        out.add({ t: "title", runs })
        fresh = true
      } else out.head(level, runs)
      return
    }
    if (/^(?:\*\s*){3,}$/.test(text) || /^(?:-\s*){3,}$/.test(text)) {
      out.add({ t: "break" })
      return
    }
    if (text.includes("\n")) {
      const lines = text.split(/\s*\n\s*/)
      const short = lines.every((line) => line.length < 110)
      if (short && lines.length < 9) {
        out.add({ t: "sign", lines: lines.map(plainRuns) })
        return
      }
    }

    // The line that opens a discourse. It may follow the discourse's title.
    if (!marked && HEAVEN.test(flat) && flat.length < 210) {
      const rest = flat.replace(HEAVEN, "").trim()
      if (!rest && !own && NAMED.test(next) && !closes(next)) {
        above = flat
        return
      }
      if (NAMED.test(rest)) {
        out.open(rest.replace(/[.\s]+$/, ""))
        out.add({ t: "title", runs: plainRuns(rest) })
        out.add({ t: "date", runs: plainRuns(flat.slice(0, flat.length - rest.length).trim()) })
        fresh = true
        return
      }
      if (!fresh && !own) {
        const when = rest
          .replace(/[.\s]+$/, "")
          .replace(/^\((.*)\)$/, "$1")
          .replace(/\.$/, "")
        out.open(openingWords(next.replace(/\s*\n\s*/g, " ")), when)
      }
      out.add({ t: "date", runs: plainRuns(flat) })
      fresh = true
      return
    }

    if (!marked && flat.length < 260 && !/schneers/i.test(flat)) {
      const named = NAMED.test(flat) && (!closes(flat) || /^Maamar ["\u201c]/.test(flat))
      if (/^Chapter \d+\W*$/i.test(flat)) {
        out.head(3, plainRuns(flat))
        return
      }
      if (named && flat.length < 230) {
        if (own) out.head(2, plainRuns(flat))
        else {
          out.open(flat)
          out.add({ t: "title", runs: plainRuns(flat) })
          if (above) out.add({ t: "date", runs: plainRuns(above) })
          above = ""
          fresh = true
        }
        return
      }
      const dated = flat.length < 70 && DATED.test(flat)
      if (dated && !own) {
        out.open(flat)
        out.add({ t: "title", runs: plainRuns(flat) })
        fresh = true
        return
      }
      const quiet =
        flat.length < 90 &&
        !closes(flat) &&
        !/[.?!] /.test(flat) &&
        !SENTENCE.test(flat) &&
        /^(?:["\u201c][^"\u201d]+["\u201d]|[(\d\p{Lu}])/u.test(flat) &&
        next.length > flat.length
      if (dated || quiet) {
        // A title over a discourse that opens with the same verse is a chapter's.
        if (!own && (out.now.preface || /^["\u201c]/.test(next))) {
          out.open(flat)
          out.add({ t: "title", runs: plainRuns(flat) })
          fresh = true
        } else out.head(dated ? 2 : 3, plainRuns(flat))
        return
      }
    }
    fresh = false
    begin(openingWords(flat))
    out.add({ t: "p", runs: plainRuns(flat) })
  })
  return out.done()
}

/* ---------------------------------------------------------------- markdown */

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

/** One line of a document as styled runs. */
export function inline(source) {
  const runs = []
  let italic = false
  let bold = false
  const put = (text) => {
    if (!text) return
    const last = runs[runs.length - 1]
    if (last && last.italic === italic && last.bold === bold) last.text += text
    else runs.push({ text, italic, bold })
  }
  const mark =
    /\\([!-/:-@[-`{-~])|(\*{1,3})|!\[(?:[^\]\\]|\\.)*\]\s?(?:\[[^\]]*\]|\([^)]*\))|\[((?:[^\]\\]|\\.)*)\]\([^)\s]*\)|&(#\d+|#x[\da-f]+|[a-z]+);/gi
  let at = 0
  for (const found of source.matchAll(mark)) {
    put(source.slice(at, found.index))
    at = found.index + found[0].length
    if (found[1]) put(found[1])
    else if (found[2]) {
      if (found[2].length !== 2) italic = !italic
      if (found[2].length !== 1) bold = !bold
    } else if (found[3] !== undefined) {
      for (const run of inline(found[3])) {
        const [i, b] = [italic, bold]
        italic = italic || run.italic
        bold = bold || run.bold
        put(run.text)
        italic = i
        bold = b
      }
    } else if (found[4]) {
      const name = found[4].toLowerCase()
      if (name[0] === "#") {
        const code = name[1] === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1))
        put(code > 31 && code < 0x110000 ? String.fromCodePoint(code) : "")
      } else put(ENTITIES[name] ?? found[0])
    }
  }
  put(source.slice(at))
  return runs.filter((run) => run.text)
}

/** Whether every word of a line is in one style, as a title line is. */
const all = (runs, style) => runs.every((run) => run[style] || !run.text.trim())

/** The cells of one row of a table. A bar inside a cell is written "\|". */
function cells(line) {
  const inner = line.trim().replace(/^\|/, "").replace(/\|$/, "")
  return inner.split(/(?<!\\)\|/).map((cell) => inline(cell.trim()))
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/
const ITEM = /^(\s*)([*+-]|\d{1,3}[.)])\s+(\S.*)$/

/** A document as Google Docs writes it out in Markdown. */
function readMarkdown(source, title = "") {
  const pictures = new Map()
  const body = tidy(source).replace(
    /^\[([^\]\n]+)\]:\s*<?(data:image\/[\w.+-]+;base64,[A-Za-z0-9+/=]+)>?\s*$/gm,
    (_, name, data) => {
      pictures.set(name, data)
      return ""
    },
  )
  const lines = body.split("\n")

  // Which level of heading opens a chapter: the highest one there is more than one of.
  const levels = []
  let titled = false
  for (const line of lines) {
    const heading = line.match(HEADING)
    if (!heading) continue
    const level = heading[1].length
    if (!levels.length && level === 1) {
      titled = true
      levels.push(0)
    } else levels.push(level)
  }
  let top = 2
  for (let level = 1; level < 6; level++) {
    if (levels.filter((l) => l === level).length > 1) {
      top = level
      break
    }
  }

  const out = new Outline(title)
  if (titled || !title) {
    out.open("About this translation")
    out.now.preface = true
  } else {
    out.open(title)
    out.add({ t: "title", runs: plainRuns(title) })
  }
  let skipping = false // inside the document's own list of contents
  let first = true

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue

    const heading = line.match(HEADING)
    if (heading) {
      const level = heading[1].length
      const runs = inline(heading[2]).map((run) => ({ ...run, bold: false }))
      const name = textOf(runs)
      if (!name) continue
      skipping = /^(table of )?contents$/i.test(name)
      if (skipping) continue
      if (first && titled) {
        first = false
        out.add({ t: "title", runs })
        continue
      }
      first = false
      const before = out.now
      if (level <= top && before.blocks.length === 1 && /:$/.test(before.title)) {
        // One heading that the document has on two lines.
        before.title += ` ${name}`
        before.blocks[0].runs.push(...plainRuns(" "), ...runs)
      } else if (level <= top) {
        out.open(name)
        out.add({ t: "title", runs })
      } else out.head(Math.min(5, level - top + 1), runs)
      continue
    }
    if (skipping) continue

    const picture = line.trim().match(/^!\[((?:[^\]\\]|\\.)*)\]\s?(?:\[([^\]]*)\]|\(([^)\s]*)\))$/)
    if (picture) {
      const data =
        pictures.get(picture[2]) ?? (/^data:image\//.test(picture[3] ?? "") && picture[3])
      // A picture before anything else is the document's cover. The book has its own.
      const cover = out.now.preface && !out.now.blocks.length
      if (data && !cover) out.add({ t: "image", data, alt: textOf(inline(picture[1])) })
      continue
    }

    if (/^\s*\|/.test(line)) {
      const table = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) table.push(lines[i++])
      i--
      const rule = table.findIndex((row) => /^\s*\|?(\s*:?-{2,}:?\s*\|?)+\s*$/.test(row))
      const head = rule === 1 ? cells(table[0]) : []
      const rows = table.slice(rule === 1 ? 2 : 0).map(cells)
      const width = Math.max(head.length, ...rows.map((row) => row.length))
      for (const row of [head, ...rows]) while (row.length < width) row.push([])
      out.add({ t: "table", head: head.some((cell) => textOf(cell)) ? head : [], rows })
      continue
    }

    if (/^\s*>/.test(line)) {
      const runs = inline(line.replace(/^\s*>\s?/, ""))
      if (textOf(runs)) out.add({ t: "quote", runs })
      continue
    }

    const item = line.match(ITEM)
    if (item) {
      const mark = /\d/.test(item[2]) ? item[2] : "\u2022"
      const depth = Math.min(3, Math.floor(item[1].replace(/\t/g, "  ").length / 2))
      out.add({ t: "li", depth, mark, runs: inline(item[3]) })
      continue
    }
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
      out.add({ t: "break" })
      continue
    }

    const runs = inline(line.trim())
    const text = textOf(runs)
    if (!text) continue
    // The lines of a title: short, and set in one style throughout.
    const opening = out.now.blocks.every((block) =>
      ["title", "he", "date", "mid"].includes(block.t),
    )
    if (out.now.preface && text.length < 130 && (all(runs, "bold") || all(runs, "italic"))) {
      out.add({ t: "mid", runs })
    } else if (opening && text.length < 130 && all(runs, "italic")) {
      // When and where a discourse was said, under its title.
      out.add({ t: "date", runs: plainRuns(text) })
    } else if (isHebrew(text)) out.add({ t: "he", runs: plainRuns(text) })
    else out.add({ t: "p", runs })
  }
  return out.done()
}

const HEBREW = /[\u0590-\u05ff\ufb1d-\ufb4f]/g

/** Whether a passage is in Hebrew: more than half of its letters are. */
function isHebrew(text) {
  const hebrew = (text.match(HEBREW) || []).length
  return hebrew > 3 && hebrew > (text.match(/\p{L}/gu) || []).length * 0.6
}

/* ------------------------------------------------------------- electronic */

/** One file of an electronic book: a chapter with its own headings. */
function readPage(source, title = "") {
  const page = new DOMParser().parseFromString(source, "application/xhtml+xml")
  const out = new Outline(title)
  out.open(title)

  const runsOf = (node, italic = false, bold = false, runs = []) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        const text = child.nodeValue.replace(/\s+/g, " ")
        if (text) runs.push({ text, italic, bold })
      } else if (child.nodeType === 1) {
        const tag = child.localName
        if (tag === "br") runs.push({ text: " ", italic, bold })
        else if (!/^(script|style|svg|img|image)$/.test(tag)) {
          runsOf(child, italic || /^(em|i)$/.test(tag), bold || /^(strong|b)$/.test(tag), runs)
        }
      }
    }
    return runs
  }

  let first = true
  const walk = (node, around) => {
    for (const child of node.children) {
      const tag = child.localName
      const kind = child.getAttribute("class") || ""
      if (/^h[1-6]$/.test(tag)) {
        const runs = runsOf(child)
        if (!textOf(runs)) continue
        if (first) out.add({ t: "title", runs })
        else out.head(Math.max(2, Number(tag[1]) - 2), runs)
        first = false
      } else if (tag === "p") {
        const runs = runsOf(child)
        const text = textOf(runs)
        if (!text) continue
        if (around === "he" || isHebrew(text)) out.add({ t: "he", runs: plainRuns(text) })
        else if (around === "src" || /\bsrc\b/.test(kind)) out.add({ t: "note", runs })
        else if (around === "quote") out.add({ t: "quote", runs })
        else out.add({ t: "p", runs })
      } else if (/^(ul|ol)$/.test(tag)) {
        let number = Number(child.getAttribute("start") || 1)
        for (const item of child.children) {
          if (item.localName !== "li") continue
          const runs = runsOf(item)
          const mark = tag === "ol" ? `${number++}.` : "\u2022"
          if (textOf(runs)) out.add({ t: "li", depth: around === "li" ? 1 : 0, mark, runs })
        }
      } else if (tag === "hr") out.add({ t: "break" })
      else if (tag === "blockquote") walk(child, "quote")
      else if (tag === "nav" || tag === "svg") continue
      else if (tag === "div" && !child.querySelector("p, div, ul, ol, h1, h2, h3, h4, h5, h6")) {
        const runs = runsOf(child)
        if (!textOf(runs)) continue
        // An entry of the glossary, and a line of the index.
        if (/\bglh\b/.test(kind)) {
          out.add({ t: "head", level: 5, runs })
        } else out.add({ t: /\bixe\b/.test(kind) ? "li" : "p", depth: 0, mark: "", runs })
      } else walk(child, /\bhe\b/.test(kind) ? "he" : /\bsrc\b/.test(kind) ? "src" : around)
    }
  }
  const body = page.querySelector("body")
  if (body && !page.querySelector("parsererror")) walk(body, "")
  return out.done()
}

/** Turn one file into chapters. `kind` is "txt", "md" or "epub". */
export function readManuscript(kind, source, title = "") {
  if (kind === "epub") return readPage(source, title)
  if (kind === "md") return readMarkdown(source, title)
  return readPlain(source, title)
}
