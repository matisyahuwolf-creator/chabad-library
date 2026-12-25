// The pages of an opened book.
//
// A work whose text is not in the library opens to an overview of it, set as a short
// printed book: a title page, four sections (what the work is, its facts, where to
// read it, the Rebbe it stands under) and a colophon that says what these pages are.
// (A book with its whole text in it is set by longtext.js, with the same title page.)
//
// composeBook() lays the whole book out once, in page units: a page is 1000 units
// wide whatever its size in centimetres, and each page becomes a list of drawing
// operations. paint() replays one page's list onto a canvas of any resolution, so
// the type is rasterised at the size it is shown and stays sharp.

import {
  FONT_HEBREW,
  FONT_LATIN,
  fitLines,
  generationMark,
  grainTile,
  hebrewFont,
  latinFont,
  makeCanvas,
  ornament,
} from "./bookart.js"
import { authorOf, clamp, hashString, hslToRgb, mixRgb, rgbCss, theRebbe } from "./util.js"

/* ------------------------------------------------------------------- type */

const FONT_TEXT = '"EB Garamond", "Cormorant", "Frank Ruhl Libre", Georgia, serif'

/** Faces to load before composing: [cssFontString, sampleText] pairs for document.fonts.load(). */
export const PAGE_FONTS = [
  ['400 40px "EB Garamond", Georgia, serif', "1745"],
  ['italic 400 40px "EB Garamond", Georgia, serif', "1745"],
  ['500 40px "EB Garamond", Georgia, serif', "Tanya"],
  ['italic 500 40px "EB Garamond", Georgia, serif', "Tanya"],
  ['600 40px "EB Garamond", Georgia, serif', "Tanya"],
  ['italic 600 40px "EB Garamond", Georgia, serif', "Tanya"],
  [`600 40px ${FONT_LATIN}`, "Tanya"],
  [`italic 500 40px ${FONT_LATIN}`, "Tanya"],
  [`400 40px ${FONT_HEBREW}`, "אבגדהוזחטי"],
  [`500 40px ${FONT_HEBREW}`, "אבגדהוזחטי"],
  [`700 40px ${FONT_HEBREW}`, "אבגדהוזחטי"],
  [`900 40px ${FONT_HEBREW}`, "אבגדהוזחטי"],
]

const textFont =
  (weight, italic = false) =>
  (size) =>
    `${italic ? "italic " : ""}${weight} ${size}px ${FONT_TEXT}`

export const ROMAN = textFont(500)
const ITALIC = textFont(500, true)
const BOLD = textFont(600)
const BOLD_ITALIC = textFont(600, true)
const faceOf = (bold, italic) => (bold ? (italic ? BOLD_ITALIC : BOLD) : italic ? ITALIC : ROMAN)

// Hebrew words inside English text: upright whatever surrounds them, and a little
// smaller, because a Hebrew letter stands as tall as a capital.
const HEBREW_INLINE = [textFont(400), textFont(700)]
const HEBREW_SCALE = 0.9

export const CAPS = latinFont(600)
const DISPLAY_ITALIC = latinFont(500, true)

// The display face has old-style figures, and its 1 is drawn like a capital I.
// Wherever it is used, figures come from the text face instead, at the height
// of the capitals and in a weight that matches them.
const FIGURES = textFont(400)
const FIGURES_ITALIC = textFont(400, true)
const FIGURE_SCALE = 0.97

/* --------------------------------------------------------------- the page */

// Page units: thousandths of the page width. The camera frames every open book at
// the same size on screen, so type and margins follow the width of the page.
export const WIDTH = 1000
export const MARGIN = { top: 120, bottom: 135, outer: 100, inner: 135 }
export const MEASURE = WIDTH - MARGIN.outer - MARGIN.inner

export const BODY = 39
export const CAP_HEIGHT = 0.66 // of the text face, in ems
const DESCENT = 0.28
const INDENT = BODY * 1.3

/**
 * The lines of a full page and the distance between them. The leading is as near
 * to 1.42 of the type as lets a whole number of lines fill the page exactly, from
 * the top margin to the bottom one, whatever the height of the leaf.
 */
export function gridOf(height, size = BODY) {
  const depth = height - MARGIN.top - MARGIN.bottom - size * (CAP_HEIGHT + DESCENT)
  let lines = Math.max(2, Math.round(depth / (size * 1.42)) + 1)
  // A page of fewer than 22 lines takes one more where the lines can close up for it.
  if (lines < 22 && depth / lines >= size * 1.38) lines += 1
  return { lines, leading: depth / (lines - 1) }
}

// Every row of the running text is a whole number of lines deep, or shares a line
// with its neighbour, so that the lines of facing pages stand level.
const stylesFor = (leading) => ({
  body: { size: BODY, leading, italic: false, align: "justify" },
  plain: { size: BODY, leading, italic: false, align: "left" },
  note: { size: BODY, leading, italic: true, align: "left" },
  lead: { size: 42, leading, italic: true, align: "center" },
})

const COLOPHON = { size: BODY, leading: 56, italic: true, align: "center" }

const SECTION = {
  overview: "Overview",
  glance: "At a glance",
  where: "Where to read",
}

const ENGLISH = {
  full: "Full English translation",
  partial: "Partly in English",
  none: "No English translation yet",
  original: "Written in English",
}

/** Where page `number` (counted from 1) lies, and where its block of text sits. */
export function pageFrame(number, rtl, height) {
  const odd = number % 2 === 1
  // A Hebrew book opens from the right: its first page lies to the left of the gutter.
  const leftOfGutter = rtl ? odd : !odd
  const left = leftOfGutter ? MARGIN.outer : MARGIN.inner
  return {
    gutter: leftOfGutter ? "right" : "left",
    left,
    right: left + MEASURE,
    centre: left + MEASURE / 2,
    top: MARGIN.top,
    bottom: height - MARGIN.bottom,
  }
}

/* -------------------------------------------------------------- measuring */

let pen = null
let penFont = ""
const widths = new Map()

/**
 * Whether every face that `text` needs in `font` has arrived. Until then a width is
 * that of a stand-in, and must not be kept: the pages are set again when the face
 * comes, and would be set to the old widths.
 */
function arrived(font, text) {
  try {
    return document.fonts?.check ? document.fonts.check(font, text) : true
  } catch {
    return true
  }
}

// The same, for a browser that answers too soon: start afresh whenever faces arrive.
if (typeof document !== "undefined" && document.fonts?.addEventListener) {
  document.fonts.addEventListener("loadingdone", () => widths.clear())
}

function pencil() {
  if (!pen) {
    pen = makeCanvas(2, 2).getContext("2d")
    pen.direction = "ltr"
  }
  return pen
}

function inked(font) {
  const ctx = pencil()
  if (penFont !== font) ctx.font = penFont = font
  return ctx
}

export function textWidth(font, text) {
  const key = `${font}\n${text}`
  let width = widths.get(key)
  if (width === undefined) {
    width = inked(font).measureText(text).width
    if (!arrived(font, text)) return width
    if (widths.size > 60000) widths.clear()
    widths.set(key, width)
  }
  return width
}

/** fitLines() from the bindings, measured with this module's context. */
function fit(text, face, box) {
  const best = fitLines(pencil(), text, face, box)
  penFont = ""
  return best
}

/**
 * One line of display type as a position for each glyph, letterspaced by
 * `trackEm`. The spacing is added to the kerned advance of every pair, so AV and
 * LT stay as close as the face means them to be. Figures are set in `figureFace`.
 */
export function tracked(face, size, text, trackEm, figureFace = FIGURES) {
  const font = face(size)
  const figureFont = figureFace(size * FIGURE_SCALE)
  const chars = [...text]
  const lining = chars.map((ch) => ch >= "0" && ch <= "9")
  const xs = []
  let x = 0
  chars.forEach((ch, i) => {
    xs.push(x)
    const own = lining[i] ? figureFont : font
    const next = chars[i + 1]
    if (next === undefined) x += textWidth(own, ch)
    else if (lining[i] !== lining[i + 1]) x += textWidth(own, ch) + size * trackEm
    else x += textWidth(own, ch + next) - textWidth(own, next) + size * trackEm
  })
  const figures = lining.includes(true)
  return { font, figureFont: figures ? figureFont : null, lining, size, chars, xs, width: x }
}

const SEPARATOR = /[\u00b7\u2014\u2013]/

/** Tracked capitals no wider than `width`: turned over into two lines if they must be. */
function trackedLines(face, text, { width, size, track, lines = 2 }) {
  const whole = tracked(face, size, text, track)
  if (whole.width <= width) return [whole]
  const fitted = (line, widest) => tracked(face, (size * width * 0.995) / widest, line, track)
  // A little too wide: set a little smaller rather than turned over.
  if (lines < 2 || whole.width <= width * 1.06) return [fitted(text, whole.width)]
  const words = text.split(" ")
  let best = null
  for (let cut = 1; cut < words.length; cut++) {
    // A line does not end or begin with the mark that parted the two halves.
    const head = words
      .slice(0, cut)
      .join(" ")
      .replace(/\s*[\u00b7\u2014\u2013]$/, "")
    const tail = words
      .slice(cut)
      .join(" ")
      .replace(/^[\u00b7\u2014\u2013]\s*/, "")
    if (!head || !tail) continue
    const marked = SEPARATOR.test(words[cut - 1]) || SEPARATOR.test(words[cut][0])
    const widest = Math.max(
      tracked(face, size, head, track).width,
      tracked(face, size, tail, track).width,
    )
    // The halves are best parted at a mark, and otherwise as evenly as they go.
    const score = widest - (marked ? width * 0.2 : 0)
    if (!best || score < best.score) best = { score, widest, texts: [head, tail] }
  }
  if (!best) return [fitted(text, whole.width)]
  if (best.widest <= width) return best.texts.map((line) => tracked(face, size, line, track))
  return best.texts.map((line) => fitted(line, best.widest))
}

/* ----------------------------------------------------------------- colour */

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a, b) => {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function rgbToHsl([r, g, b]) {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l * 100]
  const s = d / (1 - Math.abs(2 * l - 1))
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  return [h, s * 100, l * 100]
}

const INK = [42, 33, 27]

/** The paper of the pages: a warm cream, a touch lighter than the edges of the block. */
const paperOf = (binding) =>
  mixRgb([240, 232, 212], [248, 243, 231], clamp(binding?.paperTone ?? 0.5, 0, 1))

/**
 * The second ink, for headings, rules and ornaments: the colour of the binding,
 * deepened until small type in it reads easily on the paper.
 */
function accentOf(binding, paper) {
  const [hue, saturation] = binding?.light
    ? rgbToHsl(binding.theme.bg)
    : (binding?.hsl ?? [10, 50, 20])
  const h = ((hue % 360) + 360) % 360
  // A grey or khaki cloth makes a muddy ink; those books are ruled in red-brown.
  const drab = saturation < 18 || (h > 40 && h < 115)
  const [inkHue, inkSaturation] = drab ? [10, 56] : [h, clamp(saturation * 1.1, 30, 54)]
  let lightness = 31
  let rgb = hslToRgb(inkHue, inkSaturation, lightness)
  while (contrast(rgb, paper) < 6.5 && lightness > 12) {
    lightness -= 1
    rgb = hslToRgb(inkHue, inkSaturation, lightness)
  }
  return rgb
}

export function lookOf(book, binding) {
  const paper = paperOf(binding)
  return {
    paper,
    ink: rgbCss(INK),
    // Running heads: lighter than the text, yet dark enough for small type seen at an angle.
    quiet: rgbCss(mixRgb(INK, paper, 0.25)),
    accent: rgbCss(accentOf(binding, paper)),
    ornament: binding?.ornament ?? 0,
    rebbe: book.rebbe,
  }
}

/* ------------------------------------------------------------ catalog text */

const BLOCKS = new Set("P DIV LI UL OL BLOCKQUOTE H1 H2 H3 H4 H5 H6".split(" "))
const DROPPED = new Set("SCRIPT STYLE TEMPLATE IFRAME OBJECT EMBED".split(" "))
export const HEBREW = /[\u0590-\u05ff\ufb1d-\ufb4f]/
const LETTER = /\p{L}/u

/**
 * Catalog HTML as paragraphs of styled runs: [[{ text, italic, bold }]]. Links are
 * kept as their text; a page cannot be clicked.
 */
export function parseHtml(html) {
  const template = document.createElement("template")
  template.innerHTML = String(html ?? "")
  const paragraphs = [[]]
  const walk = (node, italic, bold) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        paragraphs[paragraphs.length - 1].push({ text: child.nodeValue, italic, bold })
      } else if (child.nodeType === Node.ELEMENT_NODE && !DROPPED.has(child.tagName)) {
        const tag = child.tagName
        if (tag === "BR") {
          paragraphs.push([])
          continue
        }
        const block = BLOCKS.has(tag)
        if (block) paragraphs.push([])
        walk(child, italic || tag === "EM" || tag === "I", bold || tag === "STRONG" || tag === "B")
        if (block) paragraphs.push([])
      }
    }
  }
  walk(template.content, false, false)
  return paragraphs.filter((runs) => runs.some((run) => run.text.trim()))
}

const opensQuote = (before) => before === "" || /[\s([{\u2014\u2013/"'-]/.test(before)

/**
 * Typewriter marks to printer's marks: curled quotes, apostrophes, the ellipsis,
 * and no space left inside a bracket (the catalog has "chabad.org )" after a link).
 */
export function refine(runs) {
  const texts = runs.map((run) =>
    run.text
      .replace(/\s+/g, " ")
      .replace(/\.\.\./g, "\u2026")
      .replace(/ (?=[)\]])/g, "")
      .replace(/([([]) /g, "$1"),
  )
  const all = texts.join("")
  let out = ""
  for (let i = 0; i < all.length; i++) {
    const ch = all[i]
    const before = all[i - 1] ?? ""
    const after = all[i + 1] ?? ""
    if (ch === '"') {
      // Between two Hebrew letters it is the mark of an abbreviation, not a quote.
      if (HEBREW.test(before) && HEBREW.test(after)) out += "\u05f4"
      else out += opensQuote(before) ? "\u201c" : "\u201d"
    } else if (ch === "'") {
      if (HEBREW.test(before)) out += "\u05f3"
      else out += opensQuote(before) && /[\p{L}\p{N}]/u.test(after) ? "\u2018" : "\u2019"
    } else {
      out += ch
    }
  }
  let at = 0
  return runs.map((run, i) => ({ ...run, text: out.slice(at, (at += texts[i].length)) }))
}

export const polish = (text) => refine([{ text: String(text ?? "").trim() }])[0].text

/** A text with case, accents and punctuation put aside, to tell whether two say the same. */
const fold = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

const plainText = (html) =>
  parseHtml(html)
    .map((runs) =>
      runs
        .map((run) => run.text)
        .join("")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .join(" ")

/* ------------------------------------------------------- words and spaces */

// A line never begins with one of these marks standing alone: they close what came before.
const TRAILING = /^[\u2014\u2013=/&+\u00b7\u00d7]$/
// "c. 1788", "vol. 3": the number stays with its abbreviation.
const ABBREVIATION = /^\(?(?:c|ca|vol|vols|no|nos|p|pp|ch|chs|pt|par|sec|approx)\.$/i
// "(= 1801)": an opening bracket with only a sign after it stays with what it opens.
const OPENING = /^[([\u201c\u2018][^\p{L}\p{N}]*$/u

/** Places inside a word where a line may end: after a hyphen, dash or slash between letters. */
function softPieces(text) {
  const out = []
  let start = 0
  for (let i = 2; i < text.length - 2; i++) {
    if (
      "-\u2013\u2014/".includes(text[i]) &&
      LETTER.test(text[i - 1]) &&
      LETTER.test(text[i + 1]) &&
      i + 1 - start >= 3
    ) {
      out.push(text.slice(start, i + 1))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out
}

/** A word too long for any line is cut after its punctuation, wherever that falls. */
function hardPieces(text) {
  const out = []
  let start = 0
  for (let i = 1; i < text.length - 1; i++) {
    if ("/.-_?&=:,".includes(text[i]) && i + 1 - start >= 2) {
      out.push(text.slice(start, i + 1))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out
}

/**
 * A paragraph as the line breaker sees it: `items` that cannot be divided, and the
 * `glue` between each one and the next ({ w, stretch, shrink, penalty, text }).
 * A penalty of Infinity forbids a line end there. Glue marked `merge` joins pieces
 * that are drawn as one string when they stay on the same line. `divide`, if it is
 * given, takes a word and returns the pieces it may be divided into with a hyphen.
 */
export function tokenize(runs, style, narrowest, divide = null) {
  const size = style.size
  const space = textWidth(ROMAN(size), " ")
  const wordSpace = (penalty) => ({
    w: space,
    stretch: space * SPACE_STRETCH,
    shrink: space * SPACE_SHRINK,
    penalty,
    text: " ",
  })
  const joint = (penalty) => ({ w: 0, stretch: 0, shrink: 0, penalty, text: "", merge: true })

  // Words, each as the differently styled parts it is made of.
  const words = []
  let open = null
  for (const run of runs) {
    for (const bit of run.text.split(/(\s+)/)) {
      if (!bit) continue
      if (/^\s+$/.test(bit)) {
        open = null
        continue
      }
      if (!open) words.push((open = []))
      const last = open[open.length - 1]
      if (last && last.italic === run.italic && last.bold === run.bold) last.text += bit
      else open.push({ text: bit, italic: run.italic, bold: run.bold })
    }
  }

  const items = []
  const glue = []
  const push = (item, before) => {
    if (items.length) glue.push(before)
    items.push(item)
  }
  const phrases = [] // runs of Hebrew words: { from, to } in items
  let phrase = null
  let previous = null
  for (const word of words) {
    const whole = word.map((part) => part.text).join("")
    let penalty = 0
    if (previous !== null) {
      if (TRAILING.test(whole) || OPENING.test(previous)) penalty = Infinity
      else if (ABBREVIATION.test(previous) && /^[\d~]/.test(whole)) penalty = Infinity
    }
    if (HEBREW.test(whole)) {
      // Consecutive Hebrew words are one phrase, drawn as one string so that the
      // browser orders it from right to left. An ellipsis that trails a Hebrew
      // word belongs to the phrase, not to the English around it.
      const face = HEBREW_INLINE[word[0].bold ? 1 : 0]
      const text = whole.replace(/([\u0590-\u05ff])\u2026/g, "$1\u2026\u200f")
      const item = { text, say: whole, face, size: size * HEBREW_SCALE, hebrew: true }
      item.w = textWidth(face(item.size), text)
      if (phrase && phrase.to === items.length - 1) {
        const within = textWidth(face(item.size), " ")
        push(item, { w: within, stretch: 0, shrink: 0, penalty: Infinity, text: " ", merge: true })
        phrase.to = items.length - 1
      } else {
        push(item, wordSpace(penalty))
        phrases.push((phrase = { from: items.length - 1, to: items.length - 1 }))
      }
    } else {
      phrase = null
      word.forEach((part, p) => {
        const face = faceOf(part.bold, style.italic !== part.italic)
        softPieces(part.text).forEach((whole, q) => {
          const pieces = divide && word.length === 1 ? divide(whole) : [whole]
          pieces.forEach((piece, r) => {
            const item = { text: piece, face, size, w: textWidth(face(size), piece) }
            if (r > 0) push(item, { ...joint(DIVIDED), hyphen: textWidth(face(size), "-") })
            else if (p === 0 && q === 0) push(item, wordSpace(penalty))
            else push(item, joint(q > 0 ? 50 : Infinity))
          })
        })
      })
    }
    previous = whole
  }

  // A long Hebrew phrase may run on to the next line; a short one stays whole.
  for (const { from, to } of phrases) {
    let width = 0
    for (let i = from; i <= to; i++) width += items[i].w + (i > from ? glue[i - 1].w : 0)
    if (width > narrowest * 0.5) for (let i = from; i < to; i++) glue[i].penalty = 30
  }

  // Nothing may be wider than a line: cut it after its punctuation, or failing
  // that set the one word smaller.
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (item.w <= narrowest) continue
    const parts = item.hebrew ? [item.text] : hardPieces(item.text)
    if (parts.length > 1) {
      const pieces = parts.map((text) => ({ ...item, text, w: textWidth(item.face(size), text) }))
      items.splice(i, 1, ...pieces)
      glue.splice(i, 0, ...pieces.slice(1).map(() => joint(200)))
      i--
      continue
    }
    item.size *= (narrowest / item.w) * 0.985
    item.w = textWidth(item.face(item.size), item.text)
  }
  return { items, glue }
}

/* ---------------------------------------------------------- line breaking */

// Justified text. A word space should grow to no more than 1.8 of its width and
// shrink to no less than 0.85, and the letters themselves are set up to 3% wider
// or narrower with it: too little to see, and it spares the spaces. A line that
// cannot be filled within that may open its spaces further, as far as LOOSEST
// times the stretch (2.6 of a space); past that it is left short of the margin,
// better ragged than gappy. With LOOSEST at 1 every line keeps to 1.8 or is ragged.
const SPACE_STRETCH = 0.8
const SPACE_SHRINK = 0.15
const EXPAND = 0.03
const LOOSEST = 2
// A line left short is spaced like an ordinary loose line, not set tight.
const RAGGED = 0.5

// What it costs to divide a word at the end of a line.
const DIVIDED = 90

/** How far a line must be let out (above 0) or taken in (below 0) to fill its width. */
function fillRatio(slack, stretch, shrink, glyphs) {
  if (slack < 0) {
    const give = shrink + glyphs * EXPAND
    return give > 0 ? slack / give : -Infinity
  }
  const give = stretch + glyphs * EXPAND
  if (slack <= give) return give > 0 ? slack / give : 0
  // The letters are as wide as they go; only the spaces open further.
  return stretch > 0 ? 1 + (slack - give) / stretch : Infinity
}

/** How bad one line would be: `stretch` and `shrink` are what its spaces can give. */
function lineCost(align, { natural, width, stretch, shrink, glyphs, penalty, last, first, em }) {
  const slack = width - natural
  if (align !== "justify") {
    if (slack < 0) return 1e12
    // Ragged or centred: what each line leaves empty, squared. The last line of a
    // ragged paragraph may be any length, short of a stray word.
    if (last && align === "left") return !first && natural < em * 2.4 ? 8000 : 0
    return slack * slack + (penalty === 0 ? 0 : penalty * 40)
  }
  const ratio = fillRatio(slack, stretch, shrink, glyphs)
  if (last) {
    if (slack >= 0) return 100 + (!first && natural < em * 2.4 ? 60000 : 0)
    return (10 + 100 * (-ratio) ** 3) ** 2
  }
  let badness
  if (ratio < 0) badness = 100 * (-ratio) ** 3
  else if (ratio <= LOOSEST) badness = 400 * ratio ** 3
  // Too loose to fill: the line is left short instead, better ragged than gappy.
  // It is the last resort, and the shorter the line would be, the worse.
  else badness = 400 * LOOSEST ** 3 * (1 + (2 * slack) / width) + 300
  return (10 + badness + penalty) ** 2
}

/**
 * Choose every line end of a paragraph at once, so that no line is looser than it
 * must be (the total-fit method of Knuth and Plass, without hyphenation).
 * `shape.widthAt(k)` is the width of line k; from line `shape.settled` on, it no
 * longer changes. Returns [{ from, to }]: the first and last item of each line.
 */
export function breakLines(items, glue, shape, align, em) {
  const n = items.length
  const settled = shape.settled
  const states = settled + 1
  // cost[i * states + l]: the best way to have set the first i items in l lines
  // (l counts no further than `settled`).
  const cost = new Float64Array((n + 1) * states).fill(Infinity)
  const back = new Int32Array((n + 1) * states).fill(-1)
  cost[0] = 0
  for (let i = 0; i < n; i++) {
    for (let l = 0; l < states; l++) {
      const base = cost[i * states + l]
      if (base === Infinity) continue
      const width = shape.widthAt(l)
      const next = Math.min(l + 1, settled)
      let natural = 0
      let glyphs = 0
      let stretch = 0
      let shrink = 0
      for (let j = i; j < n; j++) {
        natural += items[j].w
        glyphs += items[j].w
        if (j > i) {
          natural += glue[j - 1].w
          stretch += glue[j - 1].stretch
          shrink += glue[j - 1].shrink
        }
        const give = align === "justify" ? shrink + glyphs * EXPAND : 0
        if (j > i && natural - give > width + 0.01) break
        const last = j === n - 1
        const penalty = last ? 0 : glue[j].penalty
        if (penalty === Infinity) continue
        const first = i === 0
        const hyphen = last ? 0 : (glue[j].hyphen ?? 0)
        if (hyphen && natural + hyphen - give > width + 0.01) continue
        const d = lineCost(align, {
          natural: natural + hyphen,
          width,
          stretch,
          shrink,
          glyphs,
          penalty,
          last,
          first,
          em,
        })
        const at = (j + 1) * states + next
        if (base + d < cost[at]) {
          cost[at] = base + d
          back[at] = i * states + l
        }
      }
    }
  }
  let at = -1
  for (let l = 0; l < states; l++) {
    const k = n * states + l
    if (cost[k] < Infinity && (at < 0 || cost[k] < cost[at])) at = k
  }
  const lines = []
  if (at < 0) {
    // No way through (a run that may not be divided is wider than a line): fill
    // each line in turn.
    let from = 0
    while (from < n) {
      const width = shape.widthAt(Math.min(lines.length, settled))
      let to = from
      let natural = items[from].w
      while (to + 1 < n && natural + glue[to].w + items[to + 1].w <= width) {
        natural += glue[to].w + items[to + 1].w
        to++
      }
      lines.push({ from, to })
      from = to + 1
    }
    return lines
  }
  while (at > 0) {
    const from = back[at]
    lines.unshift({ from: Math.floor(from / states), to: Math.floor(at / states) - 1 })
    at = from
  }
  return lines
}

/** How far the loosest line of a paragraph is let out, the last line aside. */
export function loosest(items, glue, lines, shape) {
  let most = 0
  for (let k = 0; k < lines.length - 1; k++) {
    const { from, to } = lines[k]
    let glyphs = glue[to].hyphen ?? 0
    let space = 0
    let stretch = 0
    let shrink = 0
    for (let j = from; j <= to; j++) {
      glyphs += items[j].w
      if (j === from) continue
      space += glue[j - 1].w
      stretch += glue[j - 1].stretch
      shrink += glue[j - 1].shrink
    }
    const width = shape.widthAt(Math.min(k, shape.settled))
    most = Math.max(most, fillRatio(width - glyphs - space, stretch, shrink, glyphs))
  }
  return most
}

/**
 * One broken line as a row of drawing operations, set to `width` from `offset`.
 * The row also says how the line was filled: `ratio` is how far its spaces were
 * let out or taken in, and `short` marks a line left ragged.
 */
export function layLine(items, glue, line, style, color, width, offset, last) {
  const pieces = []
  const gaps = []
  let say = ""
  for (let j = line.from; j <= line.to; j++) {
    const item = items[j]
    const before = j > line.from ? glue[j - 1] : null
    const open = pieces[pieces.length - 1]
    say += (before ? before.text : "") + (item.say ?? item.text)
    if (before?.merge && open.face === item.face && open.size === item.size) {
      open.text += before.text + item.text
    } else {
      if (before) gaps.push(before)
      pieces.push({ text: item.text, face: item.face, size: item.size })
    }
  }
  if (glue[line.to]?.hyphen) pieces[pieces.length - 1].text += "-"
  let glyphs = 0
  for (const piece of pieces) glyphs += piece.w = textWidth(piece.face(piece.size), piece.text)
  const natural = gaps.reduce((sum, gap) => sum + gap.w, glyphs)
  const slack = width - natural

  // How far the line is let out or taken in to meet the measure; 0 leaves it as it falls.
  const stretch = gaps.reduce((sum, gap) => sum + gap.stretch, 0)
  const shrink = gaps.reduce((sum, gap) => sum + gap.shrink, 0)
  let ratio = 0
  let short = false
  if (slack < 0) {
    ratio = Math.max(-1, fillRatio(slack, stretch, shrink, glyphs))
  } else if (style.align === "justify" && !last) {
    ratio = fillRatio(slack, stretch, shrink, glyphs)
    // A line left short keeps the spacing of an ordinary line, so that it does not
    // stand out as tighter than the lines around it.
    short = ratio > LOOSEST * 1.0001
    if (short) ratio = RAGGED
  }
  const scale = 1 + EXPAND * clamp(ratio, -1, 1)

  const rise = style.size * CAP_HEIGHT
  const ops = []
  let x = offset + (style.align === "center" ? Math.max(0, slack) / 2 : 0)
  pieces.forEach((piece, k) => {
    const op = {
      kind: "text",
      font: piece.face(piece.size),
      size: piece.size,
      color,
      x,
      y: rise,
      text: piece.text,
      width: piece.w * scale,
    }
    if (scale !== 1) op.stretch = scale
    ops.push(op)
    x += op.width
    if (k < gaps.length) {
      const gap = gaps[k]
      x += gap.w + (ratio > 0 ? gap.stretch : gap.shrink) * ratio
    }
  })
  // A line that ends inside a word, after its hyphen or slash, reads on without a space.
  const glued = glue[line.to]?.text === ""
  return { height: style.leading, line: true, ops, say, glued, ratio, short }
}

/**
 * Set one paragraph. `shape` gives the width and left offset of each line
 * ({ widthAt, offsetAt, settled }). Returns its lines as rows.
 */
function setParagraph(runs, style, color, shape) {
  let narrowest = Infinity
  for (let k = 0; k <= shape.settled; k++) narrowest = Math.min(narrowest, shape.widthAt(k))
  const { items, glue } = tokenize(refine(runs), style, narrowest)
  if (!items.length) return []
  const lines = breakLines(items, glue, shape, style.align, style.size)
  return lines.map((line, k) => {
    const at = Math.min(k, shape.settled)
    const width = shape.widthAt(at)
    return layLine(
      items,
      glue,
      line,
      style,
      color,
      width,
      shape.offsetAt(at),
      k === lines.length - 1,
    )
  })
}

/** The reading text of consecutive lines of one paragraph. */
const readLines = (rows) =>
  rows.reduce((text, row, k) => text + (k && !rows[k - 1].glued ? " " : "") + row.say, "")

export const block = (width, indent = 0) => ({
  settled: indent ? 1 : 0,
  widthAt: (k) => (k === 0 ? width - indent : width),
  offsetAt: (k) => (k === 0 ? indent : 0),
})

/* -------------------------------------------------------------- the pieces */

const glyphsOp = (line, color, x, y) => ({
  kind: "glyphs",
  font: line.font,
  figureFont: line.figureFont,
  lining: line.lining,
  size: line.size,
  color,
  x,
  y,
  chars: line.chars,
  xs: line.xs,
  width: line.width,
})

export const centred = (line, color, cx, y) => glyphsOp(line, color, cx - line.width / 2, y)

export const ruleOp = (x, y, w, h, color) => ({ kind: "rule", color, x, y, w, h })

/** A short rule parted by a lozenge, as under a heading. */
export function flourishOps(color, cx, y, half, weight) {
  const gap = weight * 4.5
  return [
    ruleOp(cx - half, y - weight / 2, half - gap, weight, color),
    ruleOp(cx + gap, y - weight / 2, half - gap, weight, color),
    { kind: "ornament", color, which: 0, x: cx, y, r: weight * 3.2, weight },
  ]
}

/** A centred line of display type. Figures in it are taken from the text face. */
function displayLine(face, figureFace, size, text, color, cx, y) {
  if (/[0-9]/.test(text)) return centred(tracked(face, size, text, 0, figureFace), color, cx, y)
  const font = face(size)
  const width = textWidth(font, text)
  return { kind: "text", font, size, color, x: cx, y, text, width, align: "center" }
}

/** A centred line of Hebrew. */
export function hebrewLine(face, size, text, color, cx, y) {
  const font = face(size)
  const width = textWidth(font, text)
  return { kind: "text", font, size, color, x: cx, y, text, width, align: "center", rtl: true }
}

/**
 * A large first letter, three lines deep: from the top of the first line's
 * capitals to the baseline of the third. Returns the op and the room it takes.
 */
export function dropCap(letter, color, leading, body = BODY) {
  const reach = 2 * leading + body * CAP_HEIGHT
  const capHeight = inked(CAPS(100)).measureText("H").actualBoundingBoxAscent / 100 || 0.63
  let size = reach / capHeight
  let box = inked(CAPS(size)).measureText(letter)
  let baseline = reach
  // The tail of a Q or a J stays clear of the fourth line: the letter is set
  // smaller, its head still level with the first line.
  const clear = body * 0.12
  if (box.actualBoundingBoxDescent > clear) {
    size *= (reach + clear) / (box.actualBoundingBoxAscent + box.actualBoundingBoxDescent)
    box = inked(CAPS(size)).measureText(letter)
    baseline = box.actualBoundingBoxAscent
  }
  const left = box.actualBoundingBoxLeft
  const width = left + box.actualBoundingBoxRight
  return {
    indent: width + body * 0.26,
    op: {
      kind: "text",
      font: CAPS(size),
      size,
      color,
      x: left,
      y: baseline,
      text: letter,
      width,
      box: [
        0,
        baseline - box.actualBoundingBoxAscent,
        width,
        baseline + box.actualBoundingBoxDescent,
      ],
    },
  }
}

/**
 * The running text of the book after its title page: every row, top to bottom.
 * A row is { height, ops, say } with its ops placed from its own top left corner;
 * `keep` holds it on the same page as the row after it.
 */
function buildFlow(book, rebbe, look, leading) {
  const style = stylesFor(leading)
  const rows = []
  let section = ""
  let paragraphs = 0
  const add = (row) => rows.push({ ...row, section })
  // Empty space. With `drop` it falls away where a page begins.
  const space = (height, drop = false) => add({ gap: true, keep: true, drop, height })

  /** A section heading and the rule under it: two lines deep, after a line of space. */
  const heading = (name) => {
    if (rows.length) space(leading, true)
    section = name
    const line = tracked(CAPS, 33, name.toUpperCase(), 0.2)
    add({
      height: 48,
      keep: true,
      heading: true,
      say: name,
      ops: [centred(line, look.accent, MEASURE / 2, 21)],
    })
    add({
      height: 2 * leading - 48,
      keep: true,
      ops: flourishOps(look.accent, MEASURE / 2, 6, 56, 1.7),
    })
  }

  /**
   * The lines of one paragraph. No page ends after its first line or begins with
   * its last; `together` lines open it on one page, and `tail` holds its last
   * line to whatever follows.
   */
  const paragraph = (lines, { together = 1, tail = false } = {}) => {
    const id = ++paragraphs
    lines.forEach((row, k) => {
      const last = k === lines.length - 1
      add({ ...row, para: id, keep: last ? tail : k < together || k === lines.length - 2 })
    })
  }

  const prose = (html, kind, { tail = false } = {}) => {
    const all = parseHtml(html)
    all.forEach((runs, index) => {
      const lines = setParagraph(runs, kind, look.ink, block(MEASURE))
      paragraph(lines, { tail: tail && index === all.length - 1 })
    })
  }

  /** The small heading of one entry. With the space above it, it is one line deep. */
  const label = (text) => {
    const name = polish(text)
    const [line] = trackedLines(CAPS, name.toUpperCase(), {
      width: MEASURE,
      size: 26,
      track: 0.16,
      lines: 1,
    })
    space(leading * 0.34)
    add({
      height: leading * 0.66,
      keep: true,
      say: name,
      ops: [glyphsOp(line, look.accent, 0, 17)],
    })
  }

  /** The first paragraph of the overview, opened with a large capital if a letter begins it. */
  const opening = (runs) => {
    const text = runs
      .map((run) => run.text)
      .join("")
      .trimStart()
    const first = text[0] ?? ""
    if (!/[A-Za-z]/.test(first)) return null
    const cap = dropCap(first.toUpperCase(), look.accent, leading)
    // The paragraph without its first letter.
    const rest = []
    let cut = false
    for (const run of runs) {
      if (cut) rest.push(run)
      else if (run.text.trim()) {
        cut = true
        rest.push({ ...run, text: run.text.trimStart().slice(1) })
      }
    }
    // A capital that is a word by itself ("A sicha is…") keeps the space after it.
    const alone = /^\s/.test(text.slice(1))
    const indent = cap.indent + (alone ? BODY * 0.1 : 0)
    const lines = setParagraph(rest, style.body, look.ink, {
      settled: 3,
      widthAt: (k) => (k < 3 ? MEASURE - indent : MEASURE),
      offsetAt: (k) => (k < 3 ? indent : 0),
    })
    if (lines.length < 3) return null
    const say = first + (alone ? " " : "") + lines[0].say
    lines[0] = { ...lines[0], ops: [cap.op, ...lines[0].ops], say }
    return lines
  }

  /* ---- overview ---- */

  const lead = parseHtml(book.description)
  const overview = parseHtml(book.overview)
  if (lead.length || overview.length) {
    heading(SECTION.overview)
    // What the catalog says of the work in a sentence, set larger and centred.
    for (const runs of lead) {
      const shape = { settled: 0, widthAt: () => MEASURE - 30, offsetAt: () => 15 }
      const lines = setParagraph(runs, style.lead, look.ink, shape)
      paragraph(lines, { tail: overview.length > 0 })
    }
    if (lead.length && overview.length) {
      add({
        height: leading,
        keep: true,
        ops: [
          {
            kind: "ornament",
            color: look.accent,
            which: look.ornament,
            x: MEASURE / 2,
            y: leading * 0.36,
            r: 10,
            weight: 1.6,
          },
        ],
      })
    }
    overview.forEach((runs, index) => {
      const opened = index === 0 ? opening(runs) : null
      if (opened) {
        // The three lines beside the capital stay on one page.
        paragraph(opened, { together: 2 })
      } else {
        const shape = block(MEASURE, index ? INDENT : 0)
        paragraph(setParagraph(runs, style.body, look.ink, shape))
      }
    })
  }

  /* ---- at a glance ---- */

  const facts = [
    ["Kind", book.type],
    ["Language", book.language],
    ["Extent", book.extent],
    ["Date", book.date],
    ...(book.notes ?? []).map((note) => [note.label, note.html]),
  ].filter(([, value]) => plainText(value))
  if (facts.length) {
    heading(SECTION.glance)
    for (const [name, value] of facts) {
      label(name)
      prose(value, style.plain)
    }
  }

  /* ---- where to read ---- */

  const status = ENGLISH[book.english?.status]
  const original = plainText(book.original?.html)
  const english = plainText(book.english?.html)
  if (original || english || status) {
    heading(SECTION.where)
    // The closing note holds on to the lines before it, so that it never stands
    // alone at the head of a page.
    if (original) {
      label("In the original")
      prose(book.original.html, style.plain, { tail: !(english || status) })
    }
    if (english || status) {
      label("In English")
      if (status) {
        const lines = setParagraph([{ text: status }], style.note, look.ink, block(MEASURE))
        paragraph(lines, { tail: true })
      }
      if (english) prose(book.english.html, style.plain, { tail: true })
    }
    if (book.original?.links?.length || book.english?.links?.length) {
      space(leading)
      const note = [{ text: "The links to these are beside the book while it is closed." }]
      paragraph(setParagraph(note, style.note, look.ink, block(MEASURE)))
    }
  }

  /* ---- about the Rebbe ---- */

  if (rebbe) {
    heading(`About ${theRebbe(rebbe)}`)
    const cx = MEASURE / 2
    let used = 0
    const name = polish(rebbe.fullName || rebbe.name)
    if (name) {
      const set = fit(name, CAPS, { width: MEASURE, height: 64, maxSize: 54, maxLines: 1 })
      const op = displayLine(CAPS, FIGURES, set.size, name, look.ink, cx, 34)
      add({ height: 54, keep: true, say: name, ops: [op] })
      used += 54
    }
    if (rebbe.hebrewName) {
      const face = hebrewFont(500)
      const set = fit(rebbe.hebrewName, face, {
        width: MEASURE * 0.9,
        height: 64,
        maxSize: 41,
        maxLines: 1,
      })
      const op = hebrewLine(face, set.size, rebbe.hebrewName, look.ink, cx, 34)
      add({ height: 46, keep: true, say: rebbe.hebrewName, ops: [op] })
      used += 46
    }
    const career = [rebbe.name, rebbe.life, rebbe.leadership && `Led ${rebbe.leadership}`]
      .filter(Boolean)
      .map(polish)
      .join(" \u00b7 ")
    if (career) {
      const lines = trackedLines(CAPS, career.toUpperCase(), {
        width: MEASURE,
        size: 24,
        track: 0.16,
      })
      lines.forEach((line, k) => {
        const op = centred(line, look.accent, cx, 26)
        add({ height: 32, keep: true, say: k ? "" : career, ops: [op] })
        used += 32
      })
    }
    // Name, Hebrew name and dates together are a whole number of lines deep.
    if (used) space(Math.ceil((used + 22) / leading) * leading - used)
    parseHtml(rebbe.bio).forEach((runs, index) => {
      const shape = block(MEASURE, index ? INDENT : 0)
      paragraph(setParagraph(runs, style.body, look.ink, shape))
    })
  }

  // A heading is never left at the foot of a page: it holds on to the three lines
  // that follow it, the small heading of an entry counting as one.
  rows.forEach((row, at) => {
    if (!row.heading) return
    let lines = 0
    for (let i = at + 1; i < rows.length; i++) {
      if (rows[i].say && ++lines === 3) break
      rows[i].keep = true
    }
  })
  return rows
}

/* -------------------------------------------------------------- pagination */

/**
 * Fill pages `room` deep with the rows, turning the page only where a row lets go
 * of the next. Returns the pages as lists of { row, y }.
 */
export function paginate(rows, room) {
  const sheets = [[]]
  let y = 0
  const turn = () => {
    sheets.push([])
    y = 0
  }
  let i = 0
  while (i < rows.length) {
    // Rows that hold on to the next one go to the next page together.
    let end = i
    while (end < rows.length - 1 && rows[end].keep) end++
    const group = rows.slice(i, end + 1)
    i = end + 1
    const height = group.reduce((sum, row) => sum + row.height, 0)
    if (sheets[sheets.length - 1].length && y + height > room + 0.01) turn()
    for (const row of group) {
      // A group deeper than a page (it should not happen) spills on regardless.
      if (!row.gap && y > 0 && y + row.height > room + 0.01) turn()
      const sheet = sheets[sheets.length - 1]
      // A page does not begin with the space that parted two sections.
      if (row.gap && row.drop && !sheet.length) continue
      sheet.push({ row, y })
      y += row.height
    }
  }
  return sheets.filter((sheet) => sheet.some(({ row }) => !row.gap))
}

/* ----------------------------------------------------- the title page */

/**
 * The parts of a Hebrew title. The catalog writes alternative and series titles
 * in one line ("A / B", "Series — Title (note)"); a title page sets each on a
 * line of its own, the one stamped on the spine largest.
 */
function hebrewTitle(book) {
  let rest = String(book.hebrewFull || book.hebrew || "").trim()
  if (!rest) return null
  const parts = []
  const aside = rest.match(/^(.*\S)\s*\(([^()]+)\)$/)
  if (aside) rest = aside[1]
  for (const part of rest.split(/\s+[/\u2014\u2013-]\s+/)) if (part.trim()) parts.push(part.trim())
  if (aside) parts.push(aside[2].trim())
  const spine = new Set(String(book.hebrew || "").split(/\s+/))
  let main = 0
  let most = 0
  parts.forEach((part, i) => {
    const words = part.split(/\s+/)
    const share = words.filter((word) => spine.has(word)).length / words.length
    if (share > most) {
      most = share
      main = i
    }
  })
  return { parts, main }
}

/**
 * `edition` is for a volume of a translation: { volume, line, printed }, where `volume`
 * names the volume, `line` says what the pages are, and `printed` stands before the
 * place and year of the original.
 */
export function composeTitlePage(book, rebbe, look, frame, height, edition = {}) {
  const ops = []
  const cx = frame.centre
  const inner = MEASURE - 50 // the widest a line of type runs inside the frame

  // The frame: a heavy rule with a hairline inside it.
  const box = { left: frame.left - 38, right: frame.right + 38, top: 80, bottom: height - 92 }
  ops.push({
    kind: "frame",
    color: look.accent,
    x: box.left,
    y: box.top,
    w: box.right - box.left,
    h: box.bottom - box.top,
    weight: 3.6,
    inset: 11.5,
    hairline: 1.6,
  })

  // Head and foot of the page hold still; what lies between is spaced by its size.
  const head = box.top + 82
  ops.push(centred(tracked(CAPS, 23, "CHABAD LIBRARY", 0.34), look.accent, cx, head))

  let foot = box.bottom - 58
  const imprint = [book.place, book.year].map((part) => polish(part)).filter(Boolean)
  const said = edition.line ?? "An overview of the work"
  const printed = imprint.length
    ? [edition.printed ?? "First printed", ...imprint].join(" \u00b7 ")
    : ""
  if (printed) {
    const [line] = trackedLines(CAPS, printed.toUpperCase(), {
      width: inner,
      size: 22,
      track: 0.24,
      lines: 1,
    })
    ops.push(centred(line, look.ink, cx, foot))
    foot -= 43
  }
  ops.push(centred(tracked(CAPS, 23, said.toUpperCase(), 0.27), look.accent, cx, foot))
  ops.push(ruleOp(cx - 64, foot - 54, 128, 1.6, look.accent))

  const zone = { top: head + 36, bottom: foot - 54 - 34 }
  const english = polish(book.title)
  const gloss = polish(book.gloss)
  const hebrew = hebrewTitle(book)
  const author = authorOf(book, rebbe)
  const name = polish(rebbe?.name)
  const honorific = name && (/^the\s/i.test(name) ? name : `The ${name}`)

  /** Everything between head and foot as a stack of pieces, at `scale` of its full size. */
  const arrange = (scale) => {
    const stack = []
    const piece = (depth, draw) => stack.push({ height: depth, draw })
    const air = (depth) => stack.push({ height: depth })
    const spring = (weight, least) => stack.push({ spring: weight, height: least })
    // Lines of one size: all but the last are a full line deep, the last only as
    // deep as its letters stand.
    const lines = (list, size, leading, rise, draw) => {
      list.forEach((line, k) => {
        const depth = k === list.length - 1 ? size * rise : size * leading
        piece(depth, (top) => ops.push(draw(line, top + size * rise)))
      })
    }
    const mark = (top) => ops.push(...flourishOps(look.accent, cx, top + 4, 74, 1.8))

    spring(0.75, 26)
    if (hebrew) {
      const single = hebrew.parts.length === 1
      const heavy = hebrewFont(900)
      const bold = hebrewFont(700)
      const main = fit(hebrew.parts[hebrew.main], heavy, {
        width: inner * 0.94,
        height: (single ? 330 : 250) * scale,
        maxSize: 132 * scale,
        maxLines: single ? 3 : 2,
        leading: 1.1,
      })
      hebrew.parts.forEach((part, i) => {
        if (i === hebrew.main) {
          if (i > 0) air(main.size * 0.2)
          lines(main.lines, main.size, 1.1, 0.62, (line, y) =>
            hebrewLine(heavy, main.size, line, look.ink, cx, y),
          )
          return
        }
        const minor = fit(part, bold, {
          width: inner * 0.86,
          height: 130 * scale,
          maxSize: clamp(main.size * 0.5, 42, 60) * scale,
          maxLines: 2,
          leading: 1.16,
        })
        if (i > hebrew.main) air(minor.size * 0.62)
        lines(minor.lines, minor.size, 1.16, 0.62, (line, y) =>
          hebrewLine(bold, minor.size, line, look.ink, cx, y),
        )
      })
      air(44 * scale)
      piece(8, mark)
      air(40 * scale)
      const size = 37 * Math.max(scale, 0.9)
      const set = trackedLines(CAPS, english.toUpperCase(), { width: inner, size, track: 0.2 })
      lines(set, set[0].size, 1.42, 0.64, (line, y) => centred(line, look.ink, cx, y))
    } else {
      // A work written in English: its title is the main line.
      const main = fit(english, CAPS, {
        width: inner * 0.96,
        height: 340 * scale,
        maxSize: 112 * scale,
        maxLines: 3,
        leading: 1.04,
      })
      // Figures from the text face are wider than the ones the title was fitted with.
      const widest = Math.max(...main.lines.map((line) => tracked(CAPS, main.size, line, 0).width))
      const size = main.size * Math.min(1, (inner * 0.96) / widest)
      lines(main.lines, size, 1.04, 0.64, (line, y) =>
        displayLine(CAPS, FIGURES, size, line, look.ink, cx, y),
      )
      air(46 * scale)
      piece(8, mark)
    }
    if (gloss && fold(gloss) !== fold(english)) {
      const set = fit(`\u201c${gloss}\u201d`, DISPLAY_ITALIC, {
        width: inner * 0.84,
        height: 150,
        maxSize: 38,
        maxLines: 3,
        leading: 1.2,
      })
      air(34 * scale)
      lines(set.lines, set.size, 1.2, 0.66, (line, y) =>
        displayLine(DISPLAY_ITALIC, FIGURES_ITALIC, set.size, line, look.ink, cx, y),
      )
    }

    // Which volume of the set this is.
    if (edition.volume) {
      const which = polish(edition.volume).toUpperCase()
      const set = trackedLines(CAPS, which, { width: inner * 0.9, size: 31, track: 0.18 })
      air(40 * scale)
      lines(set, set[0].size, 1.42, 0.64, (line, y) => centred(line, look.accent, cx, y))
    }

    // The mark of the Rebbe's generation, as at the foot of the spine.
    spring(1, 34)
    piece(64, (top) => {
      const y = top + 32
      ops.push(
        { kind: "mark", color: look.accent, x: cx, y, r: 30, rebbe: look.rebbe, weight: 1.7 },
        ruleOp(cx - 150, y - 0.8, 98, 1.6, look.accent),
        ruleOp(cx + 52, y - 0.8, 98, 1.6, look.accent),
      )
    })
    spring(1, 34)

    if (author.hebrew) {
      const face = hebrewFont(500)
      const set = fit(author.hebrew, face, {
        width: inner * 0.9,
        height: 70,
        maxSize: 45,
        maxLines: 1,
      })
      lines([author.hebrew], set.size, 1.1, 0.62, (line, y) =>
        hebrewLine(face, set.size, line, look.ink, cx, y),
      )
      air(30)
    }
    if (author.latin) {
      const set = trackedLines(CAPS, polish(author.latin).toUpperCase(), {
        width: inner,
        size: 26,
        track: 0.2,
        lines: book.by ? 2 : 1,
      })
      lines(set, set[0].size, 1.5, 0.64, (line, y) => centred(line, look.ink, cx, y))
    }
    if (honorific && author.hebrew) {
      const line = tracked(CAPS, 21, honorific.toUpperCase(), 0.26)
      air(25)
      lines([line], 21, 1, 0.64, (entry, y) => centred(entry, look.accent, cx, y))
    }
    spring(0.6, 26)
    return stack
  }

  // Set it full size; a title too long for the page is set smaller until it fits.
  const room = zone.bottom - zone.top
  const depth = (stack) => stack.reduce((sum, entry) => sum + entry.height, 0)
  let stack = arrange(1)
  for (let scale = 0.92; scale > 0.55 && depth(stack) > room; scale -= 0.08) stack = arrange(scale)
  const spare = Math.max(0, room - depth(stack))
  const springs = stack.reduce((sum, entry) => sum + (entry.spring ?? 0), 0)
  let y = zone.top
  for (const entry of stack) {
    entry.draw?.(y)
    y += entry.height + (entry.spring ? (spare * entry.spring) / springs : 0)
  }

  const say = [
    "Chabad Library",
    String(book.hebrewFull || book.hebrew || "").trim(),
    english,
    gloss && fold(gloss) !== fold(english) ? `\u201c${gloss}\u201d` : "",
    edition.volume,
    author.hebrew,
    polish(author.latin),
    author.hebrew && honorific,
    said,
    printed,
  ].filter(Boolean)
  return { ops, say, area: [box.left, box.top, box.right, box.bottom] }
}

/* -------------------------------------------------------- the colophon */

// What the colophon says, around the title of the work. The second sentence of
// its second paragraph is for a book whose overview has been written.
const NOT_THE_WORK = ", not the work itself. The library does not hold its text"
/** Where the text is, as far as the catalog knows. */
function elsewhere(book) {
  const original = Boolean(plainText(book.original?.html))
  const english = !["none", ""].includes(book.english?.status ?? "")
  if (original && english) {
    return "; where to read it, in the original and in English, is set out in these pages."
  }
  if (original) return "; where to read it in the original is set out in these pages."
  if (english) return "; where to read it in English is set out in these pages."
  return "."
}
const FROM_THE_CATALOG = "The facts here come from the library's written catalog."
const WRITTEN_FOR_IT = " The overview was written for this library."

function composeColophon(book, written, look, frame) {
  const ops = []
  const say = []
  const cx = frame.centre
  const width = MEASURE - 110
  const texts = [
    [
      { text: "These pages are an overview of " },
      { text: String(book.title ?? "").trim(), italic: true },
      { text: NOT_THE_WORK + elsewhere(book) },
    ],
    [{ text: written ? FROM_THE_CATALOG + WRITTEN_FOR_IT : FROM_THE_CATALOG }],
  ]
  const shape = block(width)
  const paragraphs = texts.map((runs) => setParagraph(runs, COLOPHON, look.ink, shape))
  const leading = COLOPHON.leading
  const between = leading * 0.62
  const lines = paragraphs.reduce((sum, rows) => sum + rows.length, 0)
  const depth = 64 + lines * leading + between * (paragraphs.length - 1)
  // A little above the middle of the page, where a short text sits best.
  let y = frame.top + (frame.bottom - frame.top - depth) * 0.42
  ops.push({
    kind: "ornament",
    color: look.accent,
    which: look.ornament,
    x: cx,
    y: y + 12,
    r: 13,
    weight: 1.6,
  })
  y += 64
  paragraphs.forEach((rows, index) => {
    if (index) y += between
    for (const row of rows) {
      for (const op of row.ops) ops.push({ ...op, x: op.x + cx - width / 2, y: op.y + y })
      y += leading
    }
    say.push(readLines(rows))
  })
  const line = tracked(CAPS, 21, "CHABAD LIBRARY", 0.34)
  ops.push(ruleOp(cx - 64, frame.bottom - 62, 128, 1.6, look.accent))
  ops.push(centred(line, look.accent, cx, frame.bottom - BODY * DESCENT))
  say.push("Chabad Library")
  return { ops, say, area: [frame.left, frame.top, frame.right, frame.bottom] }
}

/* --------------------------------------------------------------- painting */

/** The bare paper: its colour, a light grain, and a little age toward the open edges. */
export function paintPaper(ctx, width, height, paper, gutter, seed) {
  const tile = makeCanvas(256, 256)
  const t = tile.getContext("2d")
  t.fillStyle = rgbCss(paper)
  t.fillRect(0, 0, 256, 256)
  t.globalCompositeOperation = "soft-light"
  t.globalAlpha = 0.42
  t.drawImage(grainTile("paper"), 0, 0)
  // The grain starts somewhere else on every page, so that facing pages differ.
  const dx = seed % 256
  const dy = (seed >>> 8) % 256
  ctx.save()
  ctx.translate(-dx, -dy)
  ctx.fillStyle = ctx.createPattern(tile, "repeat")
  ctx.fillRect(dx, dy, width, height)
  ctx.restore()
  tile.width = tile.height = 0

  const reach = width * 0.085
  const shade = (x0, y0, x1, y1, x, y, w, h) => {
    const fade = ctx.createLinearGradient(x0, y0, x1, y1)
    fade.addColorStop(0, "rgba(112, 84, 48, 0.1)")
    fade.addColorStop(0.45, "rgba(112, 84, 48, 0.028)")
    fade.addColorStop(1, "rgba(112, 84, 48, 0)")
    ctx.fillStyle = fade
    ctx.fillRect(x, y, w, h)
  }
  shade(0, 0, 0, reach, 0, 0, width, reach)
  shade(0, height, 0, height - reach, 0, height - reach, width, reach)
  // The gutter is shaded by the scene, not here.
  if (gutter !== "left") shade(0, 0, reach, 0, 0, 0, reach, height)
  if (gutter !== "right") shade(width, 0, width - reach, 0, width - reach, 0, reach, height)
}

/** The outline of a box as four rules `px` thick, inside the box. */
function outline(ctx, x0, y0, x1, y1, px) {
  ctx.fillRect(x0, y0, x1 - x0, px)
  ctx.fillRect(x0, y1 - px, x1 - x0, px)
  ctx.fillRect(x0, y0 + px, px, y1 - y0 - 2 * px)
  ctx.fillRect(x1 - px, y0 + px, px, y1 - y0 - 2 * px)
}

/**
 * The binding's ornament at the size of a line of type. The four long petals of
 * the fleuron close up into a cross of strokes when small, so it is drawn there
 * with four round ones.
 */
function sprig(ctx, which, cx, cy, r, weight) {
  if (which !== 1) {
    ornament(ctx, which, cx, cy, which === 0 ? r : r * 1.1, weight)
    return
  }
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI / 4 + (i * Math.PI) / 2
    ctx.beginPath()
    ctx.arc(
      cx + Math.cos(angle) * r * 0.52,
      cy + Math.sin(angle) * r * 0.52,
      r * 0.39,
      0,
      Math.PI * 2,
    )
    ctx.fill()
  }
}

/** Replay a page's operations. `sx` and `sy` are canvas pixels per page unit. */
export function paintOps(ctx, ops, sx, sy) {
  // Rules first, on whole pixels, so that a hairline stays a line at any size and
  // the corners of a frame close.
  const whole = (thickness) => {
    ctx.globalAlpha = thickness < 1 ? clamp(thickness, 0.7, 1) : 1
    return Math.max(1, Math.round(thickness))
  }
  for (const op of ops) {
    if (op.kind === "frame") {
      ctx.fillStyle = op.color
      const x0 = Math.round(op.x * sx)
      const y0 = Math.round(op.y * sy)
      const x1 = Math.round((op.x + op.w) * sx)
      const y1 = Math.round((op.y + op.h) * sy)
      const px = whole(op.weight * sx)
      outline(ctx, x0, y0, x1, y1, px)
      // The hairline keeps the same distance from the heavy rule on every side.
      const gap = Math.max(px + 2, Math.round(op.inset * sx))
      outline(ctx, x0 + gap, y0 + gap, x1 - gap, y1 - gap, whole(op.hairline * sx))
      continue
    }
    if (op.kind !== "rule") continue
    const horizontal = op.w >= op.h
    const px = whole((horizontal ? op.h * sy : op.w * sx) || 0)
    ctx.fillStyle = op.color
    if (horizontal) {
      const x0 = Math.round(op.x * sx)
      const y0 = Math.round((op.y + op.h / 2) * sy - px / 2)
      ctx.fillRect(x0, y0, Math.round((op.x + op.w) * sx) - x0, px)
    } else {
      const x0 = Math.round((op.x + op.w / 2) * sx - px / 2)
      const y0 = Math.round(op.y * sy)
      ctx.fillRect(x0, y0, px, Math.round((op.y + op.h) * sy) - y0)
    }
  }
  ctx.globalAlpha = 1

  const hair = 0.9 / Math.min(sx, sy) // the thinnest stroke that still shows
  ctx.setTransform(sx, 0, 0, sy, 0, 0)
  ctx.textBaseline = "alphabetic"
  let font = ""
  let color = ""
  let align = ""
  let rtl = null
  const setup = (op, wantAlign, wantRtl) => {
    if (op.color !== color) ctx.fillStyle = ctx.strokeStyle = color = op.color
    if (op.font && op.font !== font) ctx.font = font = op.font
    if (wantAlign !== align) ctx.textAlign = align = wantAlign
    if (wantRtl !== rtl) ctx.direction = (rtl = wantRtl) ? "rtl" : "ltr"
  }
  for (const op of ops) {
    if (op.kind === "text") {
      setup(op, op.align ?? "left", Boolean(op.rtl))
      if (op.stretch) {
        ctx.setTransform(sx * op.stretch, 0, 0, sy, sx * op.x, sy * op.y)
        ctx.fillText(op.text, 0, 0)
        ctx.setTransform(sx, 0, 0, sy, 0, 0)
      } else {
        ctx.fillText(op.text, op.x, op.y)
      }
    } else if (op.kind === "glyphs") {
      setup(op, "left", false)
      for (let i = 0; i < op.chars.length; i++) {
        if (op.chars[i] === " " || (op.figureFont && op.lining[i])) continue
        ctx.fillText(op.chars[i], op.x + op.xs[i], op.y)
      }
      if (op.figureFont) {
        ctx.font = font = op.figureFont
        for (let i = 0; i < op.chars.length; i++) {
          if (op.lining[i]) ctx.fillText(op.chars[i], op.x + op.xs[i], op.y)
        }
      }
    } else if (op.kind === "ornament") {
      setup(op, align, rtl)
      sprig(ctx, op.which, op.x, op.y, op.r, Math.max(op.weight, hair))
    } else if (op.kind === "mark") {
      setup(op, align, rtl)
      generationMark(ctx, op.x, op.y, op.r, op.rebbe, Math.max(op.weight, hair))
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
}

/** The box an operation inks, in page units: [left, top, right, bottom]. */
function opBox(op) {
  if (op.box) return op.box
  if (op.kind === "rule" || op.kind === "frame") return [op.x, op.y, op.x + op.w, op.y + op.h]
  if (op.kind === "text") {
    const left = op.align === "center" ? op.x - op.width / 2 : op.x
    return [left, op.y - op.size * 0.8, left + op.width, op.y + op.size * 0.28]
  }
  if (op.kind === "glyphs") {
    return [op.x, op.y - op.size * 0.72, op.x + op.width, op.y + op.size * 0.24]
  }
  const r = op.kind === "ornament" ? op.r * 1.2 : op.r + op.weight
  return [op.x - r, op.y - r, op.x + r, op.y + r]
}

export const shifted = (op, dx, dy) => {
  const moved = { ...op, x: op.x + dx, y: op.y + dy }
  if (op.box) moved.box = [op.box[0] + dx, op.box[1] + dy, op.box[2] + dx, op.box[3] + dy]
  return moved
}

/* ------------------------------------------------------------ composition */

/**
 * Lay the overview out as pages. `page` is the leaf size in centimetres: { w, h }.
 * Returns a composition:
 *   count   : number of pages, always even and at least 4
 *   pages   : [{ number (1-based), kind: "title" | "text" | "colophon" | "blank", section, text }]
 *             `text` is the page's plain reading text for screen readers (paragraphs
 *             separated by "\n"), "" for a blank page.
 *   paint(index, ppcm) → a canvas of round(page.w * ppcm) × round(page.h * ppcm) pixels,
 *             the page as the reader sees it. The caller owns the canvas.
 *   inspect(index) → what a page draws and where, in page units, for tests.
 */
export function composeBook(book, rebbe, binding, page) {
  const height = (WIDTH * page.h) / page.w
  const rtl = book.binding !== "ltr"
  const look = lookOf(book, binding)
  const seed = hashString(String(book.slug ?? book.title ?? ""))
  const grid = gridOf(height)
  const pages = []
  const frameOf = (number) => pageFrame(number, rtl, height)

  const title = composeTitlePage(book, rebbe, look, frameOf(1), height)
  pages.push({ kind: "title", section: "Title page", ...title })

  const flow = buildFlow(book, rebbe, look, grid.leading)
  const running = polish(book.title).toUpperCase()
  for (const sheet of paginate(flow, grid.lines * grid.leading)) {
    const number = pages.length + 1
    const frame = frameOf(number)
    const first = sheet.find(({ row }) => !row.gap).row
    const ops = []
    const say = []
    // The lines of one paragraph read as one.
    let reading = []
    const close = () => {
      if (reading.length) say.push(readLines(reading))
      reading = []
    }
    for (const { row, y } of sheet) {
      for (const op of row.ops ?? []) ops.push(shifted(op, frame.left, frame.top + y))
      if (!row.say) continue
      if (reading.length && row.para !== reading[0].para) close()
      reading.push(row)
      if (!row.para) close()
    }
    close()
    // The running head: the title on even pages, the section on odd ones. A page
    // that opens a section has its heading there instead.
    const furniture = []
    if (!first.heading) {
      const text = number % 2 ? first.section.toUpperCase() : running
      const [line] = trackedLines(CAPS, text, { width: MEASURE, size: 22, track: 0.2, lines: 1 })
      furniture.push(centred(line, look.quiet, frame.centre, MARGIN.top - 50))
    }
    pages.push({ kind: "text", section: first.section, ops, say, furniture })
  }

  // The colophon is the last page, on the back of a leaf: an even number.
  while (pages.length < 3 || pages.length % 2 === 0) {
    pages.push({ kind: "blank", section: "", ops: [], say: [] })
  }
  const written = parseHtml(book.overview).length > 0
  const colophon = composeColophon(book, written, look, frameOf(pages.length + 1))
  pages.push({ kind: "colophon", section: "Colophon", ...colophon })

  pages.forEach((entry, index) => {
    entry.number = index + 1
    entry.frame = frameOf(entry.number)
    entry.furniture ??= []
    if (entry.kind === "text" || entry.kind === "colophon") {
      const font = ROMAN(31)
      const text = String(entry.number)
      entry.furniture.push({
        kind: "text",
        font,
        size: 31,
        color: look.ink,
        x: entry.frame.centre,
        y: height - MARGIN.bottom + 78,
        text,
        width: textWidth(font, text),
        align: "center",
      })
    }
  })

  const describe = (op) => ({
    kind: op.kind,
    text: op.text ?? op.chars?.join(""),
    box: opBox(op),
  })
  return {
    count: pages.length,
    pages: pages.map(({ number, kind, section, say }) => ({
      number,
      kind,
      section,
      text: say.join("\n"),
    })),
    paint(index, ppcm) {
      const entry = pages[index]
      const canvas = makeCanvas(page.w * ppcm, page.h * ppcm)
      const ctx = canvas.getContext("2d")
      const sx = canvas.width / WIDTH
      const sy = canvas.height / height
      paintPaper(
        ctx,
        canvas.width,
        canvas.height,
        look.paper,
        entry.frame.gutter,
        seed + index * 7919,
      )
      paintOps(ctx, [...entry.ops, ...entry.furniture], sx, sy)
      return canvas
    },
    inspect(index) {
      const entry = pages[index]
      const { frame } = entry
      return {
        width: WIDTH,
        height,
        gutter: frame.gutter,
        lines: grid.lines,
        leading: grid.leading,
        // Where the page's own matter must stay: the frame of a title page, else
        // the block of text.
        area: entry.area ?? [frame.left, frame.top, frame.right, frame.bottom],
        ops: entry.ops.map(describe),
        furniture: entry.furniture.map(describe),
      }
    },
  }
}

/* ------------------------------------------------------- endpaper and leaf */

/** The decorated paper pasted inside a board: size in cm { w, h }. */
export function paintEndpaper(binding, size, ppcm) {
  const canvas = makeCanvas(size.w * ppcm, size.h * ppcm)
  const ctx = canvas.getContext("2d")
  const { width, height } = canvas
  const paper = paperOf(binding)
  const cloth = binding?.cloth ?? [90, 40, 40]
  // The colour of the binding, let down with paper until it is quiet.
  const ground = mixRgb(cloth, paper, binding?.light ? 0.5 : 0.72)
  const figure = mixRgb(ground, binding?.light ? (binding.foil?.rgb ?? INK) : cloth, 0.17)

  const tile = makeCanvas(256, 256)
  const t = tile.getContext("2d")
  t.fillStyle = rgbCss(ground)
  t.fillRect(0, 0, 256, 256)
  t.globalCompositeOperation = "soft-light"
  t.globalAlpha = 0.5
  t.drawImage(grainTile("paper"), 0, 0)
  ctx.fillStyle = ctx.createPattern(tile, "repeat")
  ctx.fillRect(0, 0, width, height)
  tile.width = tile.height = 0

  // A small figure repeated on a half-drop lattice, drawn outward from the middle
  // of the sheet so that it meets every edge alike. Its scale follows the sheet.
  const which = binding?.ornament ?? 0
  const step = width / 11
  const rise = step * 0.82
  const r = step * (which === 2 ? 0.2 : which === 3 ? 0.17 : 0.15)
  const weight = Math.max(0.8, step * 0.02)
  ctx.fillStyle = ctx.strokeStyle = rgbCss(figure)
  const across = Math.ceil(width / 2 / step) + 1
  const down = Math.ceil(height / 2 / rise) + 1
  for (let j = -down; j <= down; j++) {
    const shift = j % 2 ? step / 2 : 0
    for (let i = -across; i <= across; i++) {
      const x = width / 2 + i * step + shift
      const y = height / 2 + j * rise
      ornament(ctx, which, x, y, r, weight)
      // A dot in each opening of the lattice.
      ctx.beginPath()
      ctx.arc(x + step / 2, y, step * 0.022, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  return canvas
}

/** A blank leaf of the same paper as the pages: size in cm { w, h }. */
export function paintLeaf(binding, size, ppcm) {
  const canvas = makeCanvas(size.w * ppcm, size.h * ppcm)
  const ctx = canvas.getContext("2d")
  paintPaper(ctx, canvas.width, canvas.height, paperOf(binding), null, 4099)
  return canvas
}
