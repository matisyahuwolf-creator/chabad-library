#!/usr/bin/env node
// Reads the written catalog (content/*.md) and the overviews written for the shelf
// (shelf/overviews/*.md), and writes shelf/data/books.json: one record per
// catalogued work, with everything the shelf needs to bind the book and fill its
// pages. No dependencies.
//
//   node scripts/build-shelf-data.mjs           write shelf/data/books.json
//   node scripts/build-shelf-data.mjs --list    print one line per work and stop
//   node scripts/build-shelf-data.mjs --check   fail if books.json is out of date
//
// The facts a reader reads (descriptions, dates, where to find each work) come
// straight from the catalog pages. The overview a book opens to is the one part
// written for the shelf: shelf/overviews/ holds a file per Rebbe, named like his
// catalog page, with a "## Title" heading for each work (the title as the shelf
// shows it) and plain paragraphs under it. What a work looks like on the shelf,
// such as the short title stamped on its spine, how many volumes thick it stands
// and its format, is worked out here and can be set by hand in
// scripts/shelf-overrides.json.

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const contentDir = path.join(root, "content")
const overviewDir = path.join(root, "shelf", "overviews")
const outFile = path.join(root, "shelf", "data", "books.json")
const overridesFile = path.join(root, "scripts", "shelf-overrides.json")

const HEBREW = /[\u0590-\u05FF]/
const LATIN = /[A-Za-z]/
// Names the page itself answers to, which a book therefore cannot use as its address.
const RESERVED = new Set([
  "index",
  "about",
  "settings",
  "sidebar",
  "customize",
  "upgrade",
  "downloads",
])

/* ------------------------------------------------------------------ helpers */

const escapeHtml = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

const slugify = (text) =>
  String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019\u2018"\u201C\u201D.]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

const stripMarks = (text) => String(text).replace(/\*+/g, "").replace(/`/g, "").trim()

/** Hebrew abbreviations are typed with straight quotes; print them as gershayim. */
const hebrewMarks = (text) =>
  String(text)
    .replace(/([\u05D0-\u05EA])"(?=[\u05D0-\u05EA])/g, "$1\u05F4")
    .replace(/([\u05D0-\u05EA])'(?=[\u05D0-\u05EA\s]|$)/g, "$1\u05F3")

const LIBRARIES = [
  { host: /(^|\.)sefaria\.org$/, label: "Sefaria", home: "https://www.sefaria.org/texts/Chasidut" },
  {
    host: /(^|\.)chabad\.org$/,
    label: "Chabad.org",
    home: "https://www.chabad.org/library/",
    names: /\bchabad\.org\b/i,
  },
  {
    host: /(^|\.)hebrewbooks\.org$/,
    label: "HebrewBooks",
    home: "https://hebrewbooks.org/",
    names: /\bhebrewbooks(\.org)?\b/i,
  },
  {
    host: /(^|\.)chabadlibrary\.org$/,
    label: "Chabad Library",
    home: "https://chabadlibrary.org/books/",
    names: /\bchabadlibrary(\.org)?\b|\bchabad library\b/i,
  },
  {
    host: /(^|\.)(kehotonline\.com|kehot\.com|kehot\.org)$/,
    label: "Kehot",
    home: "https://store.kehotonline.com/",
    names: /\bkehot\b/i,
  },
  {
    host: /(^|\.)(sie\.org|sichos-in-english\.org)$/,
    label: "Sichos in English",
    home: "https://www.sie.org/",
    names: /\bsie(\.org)?\b|\bsichos in english\b/i,
  },
  { host: /(^|\.)wikisource\.org$/, label: "Wikisource" },
  { host: /(^|\.)wikipedia\.org$/, label: "Wikipedia" },
  { host: /(^|\.)chabadpedia\.(co\.il|com)$/, label: "Chabadpedia" },
  { host: /(^|\.)otzar770\.com$/, label: "Otzar 770" },
  { host: /(^|\.)chabadlibrarybooks\.com$/, label: "Chabad Library Books" },
  { host: /(^|\.)lahak\.org$/, label: "Lahak" },
  { host: /(^|\.)learnchassidus\.com$/, label: "Learn Chassidus" },
  { host: /(^|\.)therebbe\.org$/, label: "TheRebbe.org" },
  { host: /(^|\.)daat\.ac\.il$/, label: "Daat" },
  { host: /(^|\.)archive\.org$/, label: "Internet Archive" },
  { host: /(^|\.)amazon\.com$/, label: "Amazon" },
]
LIBRARIES[0].names = /\bsefaria\b/i

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return ""
  }
}
const libraryOf = (url) => LIBRARIES.find((library) => library.host.test(hostOf(url)))

/** Find the web addresses in a run of catalog text, without their trailing punctuation. */
function findUrls(text) {
  const found = []
  // With a scheme, or written bare ("sie.org", "chabadlibrary.org/books/adhaam/").
  const pattern =
    /https?:\/\/[^\s<>"`]+|(?<![\w@/.\u2011-])(?:[a-z0-9-]+\.)+(?:org|com|net|edu|co\.il|ac\.il|org\.il)\b(?:\/[^\s<>"`]*)?/gi
  for (let match; (match = pattern.exec(text)); ) {
    let written = match[0]
    for (;;) {
      const last = written.at(-1)
      const unbalanced = last === ")" && written.split("(").length < written.split(")").length
      if (/[.,;:!?*\]'\u2019\u201D]/.test(last) || unbalanced) written = written.slice(0, -1)
      else break
    }
    const bare = !/^https?:\/\//i.test(written)
    // "chabad.org/Kehot" means the one or the other, not a page.
    if (bare && /^[^/]+\/(?:[A-Z]|[^/]*\.(?:org|com|net)\b)/.test(written)) {
      written = written.slice(0, written.indexOf("/"))
    }
    const url = bare
      ? `https://${written.replace(/^[^/]+/, (host) => host.toLowerCase())}`
      : written
    found.push({ url, written, bare, start: match.index, end: match.index + written.length })
  }
  return found
}

/**
 * The catalog is written in Markdown. Turn one field of it into the little inline
 * HTML the page shows: emphasis, code and links.
 */
function inline(markdown) {
  let text = String(markdown ?? "").trim()
  if (!text) return ""
  const held = []
  const hold = (html) => `\u0001${held.push(html) - 1}\u0002`

  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) =>
    hold(`<a href="${escapeHtml(href)}">${escapeHtml(stripMarks(label))}</a>`),
  )
  // "Sefaria (https://…)" reads better as the word itself, linked.
  text = text.replace(/([^\s(]+)\s*\(\s*(https?:\/\/[^\s()]+)\s*\)/g, (_, word, href) =>
    hold(`<a href="${escapeHtml(href)}">${escapeHtml(stripMarks(word))}</a>`),
  )
  {
    let out = ""
    let at = 0
    for (const { url, written, bare, start, end } of findUrls(text)) {
      const label = bare ? written : hostOf(url)
      out += text.slice(at, start) + hold(`<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`)
      at = end
    }
    text = out + text.slice(at)
  }
  text = text.replace(/`([^`]+)`/g, (_, code) => hold(`<code>${escapeHtml(code)}</code>`))
  text = escapeHtml(text)
  text = text.replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>")
  text = text.replace(/\*\*(.+?)\*\*(?!\*)/g, "<strong>$1</strong>")
  text = text.replace(/\*(.+?)\*/g, "<em>$1</em>")
  text = text.replace(/\*/g, "")
  text = text.replace(/\u0001(\d+)\u0002/g, (_, i) => held[Number(i)])
  return text
    .replace(/<(em|strong)>\s*<\/\1>/g, "")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
}

const paragraphs = (blocks) => blocks.map((block) => `<p>${inline(block)}</p>`).join("")

/** An italic span: its asterisks stand against the words, not against a space. */
const ITALIC = /\*(?=\S)([^*]+?)(?<=\S)\*/g

/**
 * A paragraph of an overview: plain prose whose only markup is *italics*. Quotation
 * marks and apostrophes are set as a printer would set them: a mark opens at the
 * start, after a space, a bracket or a dash, also when an italic span opens there.
 */
function prose(markdown) {
  const text = escapeHtml(String(markdown).replace(/\s+/g, " ").trim())
    .replace(/((?:^|[\s(\[\u2014\u2013])\*?)"/g, "$1\u201C")
    .replace(/"/g, "\u201D")
    .replace(/((?:^|[\s(\[\u2014\u2013\u201C])\*?)'(?=\*?\p{L})/gu, "$1\u2018")
    .replace(/'/g, "\u2019")
  return text.replace(ITALIC, "<em>$1</em>").replace(/\*/g, "").trim()
}

/**
 * The overviews, by Rebbe and by the title the shelf shows:
 * Map of "n:Title" to { html, file }. Anything odd in the files is added to `warnings`.
 */
async function readOverviews(warnings) {
  const found = new Map()
  const files = (await readdir(overviewDir).catch(() => []))
    .filter((name) => /^\d+-.+\.md$/.test(name))
    .sort()
  for (const file of files) {
    const n = Number(/^\d+/.exec(file)[0])
    const text = withoutFrontmatter(await readFile(path.join(overviewDir, file), "utf8"))
    let title = null
    let blocks = []
    let lines = []
    const endBlock = () => {
      if (lines.length) blocks.push(lines.join(" "))
      lines = []
    }
    const endWork = () => {
      endBlock()
      if (title !== null && blocks.length) {
        const key = `${n}:${title}`
        const where = `shelf/overviews/${file}: "${title}"`
        const earlier = found.get(key)
        if (earlier) {
          const also = earlier.file === file ? "" : ` (also in ${earlier.file})`
          warnings.push(`${where} is written twice${also}; the later text is used`)
        }
        if (blocks.some((b) => b.replace(ITALIC, "").includes("*"))) {
          warnings.push(`${where} has an asterisk without a partner`)
        }
        const html = blocks
          .map((b) => prose(b))
          .filter(Boolean)
          .map((p) => `<p>${p}</p>`)
          .join("")
        if (html) found.set(key, { html, file })
      }
      blocks = []
    }
    for (const line of text.split(/\r?\n/)) {
      const heading = /^##\s+(.+?)\s*$/.exec(line)
      if (heading) {
        endWork()
        title = heading[1]
      } else if (/^#\s/.test(line)) {
        endWork()
        title = null
      } else if (!line.trim()) endBlock()
      else if (title !== null) lines.push(line.trim())
    }
    endWork()
  }
  return found
}

/* ------------------------------------------------------- reading the catalog */

function withoutFrontmatter(text) {
  if (!text.startsWith("---")) return text
  const end = text.indexOf("\n---", 3)
  return end < 0 ? text : text.slice(text.indexOf("\n", end + 1) + 1)
}

function parseTable(lines) {
  const cells = (line) =>
    line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => cell.trim())
  return lines.filter((line) => !/^\|[\s:|-]+\|$/.test(line.trim())).map(cells)
}

/** The two tables on the catalog's home page: who the Rebbes are, and their pages. */
function readHome(text) {
  const tables = []
  let current = null
  for (const line of withoutFrontmatter(text).split("\n")) {
    if (line.trim().startsWith("|")) (current ??= []).push(line)
    else if (current) {
      tables.push(parseTable(current))
      current = null
    }
  }
  if (current) tables.push(parseTable(current))

  const people = tables.find((table) => /full name/i.test(table[0]?.join(" ") ?? ""))
  const pages = tables.find((table) => /file/i.test(table[0]?.join(" ") ?? ""))
  if (!people) throw new Error('content/index.md: the "seven Rebbes" table was not found')

  const rebbes = new Map()
  for (const row of people.slice(1)) {
    const n = Number(row[0])
    if (!n) continue
    const [, name, aka] = /^\*\*(.+?)\*\*\s*(?:\((.+)\))?/.exec(row[1]) ?? [
      null,
      stripMarks(row[1]),
    ]
    rebbes.set(n, {
      n,
      name,
      aka: aka ?? "",
      fullName: stripMarks(row[2]).replace(/^R\.\s+/, "Rabbi "),
      life: row[3],
      leadership: row[4],
      relation: stripMarks(row[5] ?? ""),
    })
  }
  for (const row of pages?.slice(1) ?? []) {
    const rebbe = rebbes.get(Number(row[0]))
    const file = /\(([^)]+\.md)\)/.exec(row[1])?.[1]
    if (!rebbe || !file) continue
    rebbe.file = file
    rebbe.page = file.replace(/\.md$/, "")
    rebbe.headline = stripMarks(row[3] ?? "")
  }
  return rebbes
}

const FIELD = /(\*\*|\*)([A-Z][A-Za-z /&()-]{0,44}?):\1/g
const KINDS = {
  type: /^type(\/genre)?$/i,
  language: /^(original )?language$/i,
  extent: /^(extent( \/ scope)?|scope)$/i,
  date: /^(date( authored)?|period)$/i,
  description: /^description$/i,
  original: /^original online/i,
  english: /^english$/i,
}

/** One Rebbe's page: the lines about him, and every work under "Complete Works". */
function readPage(text) {
  const lines = withoutFrontmatter(text).split("\n")
  const page = { heading: "", facts: {}, bio: [], works: [] }
  let mode = "head"
  let section = ""
  let work = null
  let paragraph = []
  const endParagraph = () => {
    if (paragraph.length) page.bio.push(paragraph.join(" "))
    paragraph = []
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    if (/^# /.test(line)) {
      page.heading = stripMarks(line.slice(2))
      continue
    }
    if (/^## /.test(line)) {
      endParagraph()
      work = null
      const title = line.slice(3).trim()
      if (/biograph/i.test(title)) mode = "bio"
      else if (/complete works/i.test(title)) mode = "works"
      else mode = "skip"
      continue
    }
    if (mode === "head" || mode === "bio") {
      const fact = /^(?:-\s+)?\*\*([^*]+?):\*\*\s*(.*)$/.exec(line)
      if (mode === "head" && fact) page.facts[fact[1].trim().toLowerCase()] = fact[2].trim()
      else if (!line.trim() || /^-{3,}$/.test(line.trim())) endParagraph()
      else paragraph.push(line.trim())
      continue
    }
    if (mode !== "works") continue
    if (/^### /.test(line)) {
      section = stripMarks(line.slice(4))
      work = null
      continue
    }
    if (/^#{4,} /.test(line)) {
      work = null
      continue
    }
    if (line.startsWith("**")) {
      work = { header: line, section, body: [] }
      page.works.push(work)
      continue
    }
    if (work) work.body.push(line)
  }
  endParagraph()
  return page
}

/** Split a work's heading line into its Hebrew title, its transliteration and its gloss. */
function readHeader(written) {
  const line = hebrewMarks(written)
  const bold = /^\*\*(.+?)\*\*(?!\*)/.exec(line)
  if (!bold) return null
  let inside = bold[1].trim()
  let rest = line.slice(bold[0].length).trim()
  let hebrew = ""
  let latin = ""

  if (HEBREW.test(inside) && LATIN.test(inside)) {
    // "Hebrew — Transliteration", where either side may itself contain a dash.
    const dashes = [...inside.matchAll(/\s[\u2014\u2013]\s/g)]
    const cut = dashes.find(
      (dash) =>
        !LATIN.test(inside.slice(0, dash.index)) &&
        /^[*"'(\[]*[A-Za-z]/.test(inside.slice(dash.index + dash[0].length)),
    )
    if (cut) {
      hebrew = inside.slice(0, cut.index)
      latin = inside.slice(cut.index + cut[0].length)
    } else latin = inside
  } else if (HEBREW.test(inside)) {
    // "**Hebrew** — *Transliteration* (…)"
    hebrew = inside
    const next = /^[\u2014\u2013-]\s*\*(.+?)\*(?!\*)/.exec(rest)
    if (next) {
      latin = next[1]
      rest = rest.slice(next[0].length).trim()
    }
  } else latin = inside

  // The first bracketed note after the title usually holds the gloss, and on some
  // pages the Hebrew title too.
  let gloss = ""
  let aside = ""
  if (rest.startsWith("(")) {
    let depth = 0
    let end = -1
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "(") depth++
      else if (rest[i] === ")" && --depth === 0) {
        end = i
        break
      }
    }
    const note = end > 0 ? rest.slice(1, end) : rest.slice(1)
    rest = end > 0 ? rest.slice(end + 1).trim() : ""
    const quoted = /["\u201C]([^"\u201C\u201D\u0590-\u05FF]+)["\u201D]/.exec(note)
    if (quoted) gloss = quoted[1].replace(/[,;]\s*$/, "").trim()
    if (!hebrew && HEBREW.test(note)) {
      hebrew = note.split(/,\s|\s\/\s|;\s|\s["\u201C]/)[0].trim()
    }
    if (!quoted && !HEBREW.test(note)) aside = stripMarks(note)
    else if (!quoted && hebrew && note.includes(" / ")) {
      aside = stripMarks(note.split(" / ").slice(1).join(" / "))
    }
  }
  // A plain bracketed note is a gloss too, unless it is a list of examples or a count.
  let examples = ""
  if (/^e\.g\.,?\s/i.test(aside)) examples = aside.replace(/^e\.g\.,?\s*/i, "")
  else if (aside && !/^\d+\s+vols?\.?$/i.test(aside)) gloss ||= aside
  const alias = /^,?\s*also (?:titled|called|known as)\s+(.+)$/i.exec(rest)
  const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)
  return {
    hebrewFull: stripMarks(hebrew),
    latin: stripMarks(latin),
    gloss: capital(stripMarks(gloss)),
    examples,
    alias: alias ? stripMarks(alias[1]) : "",
    trailing: alias ? "" : rest,
  }
}

/** Pull the labelled fields ("Type:", "Extent:", "English:" …) out of a work's lines. */
function readFields(body) {
  const text = body.join("\n")
  const marks = [...text.matchAll(FIELD)]
  const tidy = (value) =>
    value
      .replace(/\n\s*-\s+/g, " ")
      .replace(/^\s*-\s+/, "")
      .replace(/\s*\n\s*/g, " ")
      .replace(/\s+-\s*$/, "")
      .trim()
  const fields = {
    notes: [],
    lead: marks.length ? tidy(text.slice(0, marks[0].index)) : tidy(text),
  }
  marks.forEach((mark, i) => {
    const label = mark[2].trim()
    const value = tidy(text.slice(mark.index + mark[0].length, marks[i + 1]?.index ?? text.length))
    const kind = Object.keys(KINDS).find((key) => KINDS[key].test(label))
    if (!kind) fields.notes.push({ label, text: value })
    else if (fields[kind]) fields[kind] += " " + value
    else fields[kind] = value
    if (/^original online \/ english/i.test(label)) fields.shared = true
  })
  return fields
}

/* -------------------------------------------------- working out the binding */

const GENRES = [
  [/english translation|in english/i, "english"],
  [/halach|responsa|legal/i, "halacha"],
  [/liturg|prayer|siddur/i, "liturgy"],
  [/letters|igros|igrot/i, "letters"],
  [/sichos|talks/i, "sichos"],
  [/histor|memoir|biograph|periodical/i, "history"],
  [/educat|guidance/i, "education"],
  [/reshimos|notes|gloss/i, "notes"],
  [/index|reference/i, "reference"],
  [/maamarim|discourses/i, "maamarim"],
  [/chassidus|tracts|kuntres/i, "chassidus"],
]

function guessGenre(section, type) {
  for (const [pattern, genre] of GENRES) if (pattern.test(section)) return genre
  for (const [pattern, genre] of GENRES) if (pattern.test(type ?? "")) return genre
  return "other"
}

function guessVolumes(extent) {
  const text = stripMarks(extent ?? "")
  const match = /(\d+)\s*(?:[\u2013-]\s*(\d+))?\+?[\s-]*(?:[a-z]+[\s-])?(?:volumes?|vols?\b)/i.exec(
    text,
  )
  if (!match) return 1
  return Math.max(1, Number(match[2] ?? match[1]))
}

function guessFormat(title, type, extent, volumes) {
  const text = `${title} ${type ?? ""}`
  if (volumes <= 1 && /kuntres|tract|pamphlet|booklet|monograph|short|letter\b|essay/i.test(text)) {
    return "kuntres"
  }
  if (volumes <= 1 && /\b(short|brief|pamphlet|booklet|single discourse)\b/i.test(extent ?? "")) {
    return "kuntres"
  }
  return "standard"
}

function guessYear(date) {
  const text = stripMarks(date ?? "")
  const printed = /(?:printed|published|printing)[^.;]*?\b(1[5-9]\d\d|20[0-2]\d)\b/i.exec(text)
  return Number(printed?.[1]) || null
}

function guessEnglish(text, language, section) {
  const plain = stripMarks(text ?? "").toLowerCase()
  if (/english translation/i.test(section ?? "")) return "full"
  if (/\benglish\b/i.test(language ?? "") && !/hebrew|yiddish/i.test(language ?? ""))
    return "original"
  if (/full english translation/i.test(language ?? "")) return "full"
  if (!plain) return "none"
  const some =
    /selected|selection|individual|partial|partly|some |adapt|excerpt|scattered|portions|in progress|translated in|translated within|available in|several|a few/
  if (/^(fully|full |complete|yes\b|translated|published|the whole|entire)/.test(plain))
    return "full"
  if (/^(no\b|none|not (translated|applicable)|untranslated|effectively no|n\/a)/.test(plain)) {
    return some.test(plain) ? "partial" : "none"
  }
  if (/^(partial|partly|selected|selections|in progress|largely|mostly|some\b|a\b)/.test(plain)) {
    return "partial"
  }
  if (/no (full|complete|comprehensive|standalone)/.test(plain)) return "partial"
  return "partial"
}

/** A few words that say what an address is, taken from just before it in the text. */
function hintBefore(text, start) {
  const before = text.slice(0, start)
  const named = /\[([^\]]+)\]\($/.exec(before)
  if (named) return stripMarks(named[1])
  const pieces = before
    .replace(/\[[^\]]*\]\([^)]*\)/g, " ")
    .split(/[;:(]|\.\s+(?=[A-Z])|https?:\/\/\S+/)
    .map((piece) =>
      stripMarks(piece)
        .replace(/^.*\)/, "")
        .replace(/^[\s,.\u2014\u2013-]+/, "")
        .replace(/\s*[\u2014\u2013,-]\s*$/, "")
        .replace(/^((and|or|also|see|at|on|via|from|e\.g\.,?|the|an?)\s+)+/i, "")
        .replace(/\s+(at|on|via|from)$/i, "")
        .trim(),
    )
    .filter(Boolean)
  const hint = pieces.at(-1) ?? ""
  return hint.length >= 3 && hint.length <= 34 ? hint : ""
}

/** The rows under "Where to read": every address the catalog gives, then the libraries it names. */
function readLinks(written) {
  const text = String(written ?? "")
  const links = []
  const key = (url) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")
  const add = (link) => {
    if (!links.some((other) => key(other.url) === key(link.url))) links.push(link)
  }
  for (const { url, start } of findUrls(text)) {
    const library = libraryOf(url)
    const root = /^https?:\/\/[^/]+\/?$/.test(url)
    if (root && library?.home) continue // the library's own front door is added below
    add({
      label: library?.label ?? hostOf(url),
      url,
      hint: hintBefore(text, start),
      ...(root ? { home: true } : {}),
    })
  }
  // Several addresses at one library: tell them apart by what the catalog says of each.
  const counts = new Map()
  const unhinted = new Map()
  for (const link of links) {
    if (link.home) link.hint = ""
    else if (link.hint.toLowerCase().startsWith(link.label.toLowerCase())) {
      link.hint = link.hint.slice(link.label.length).replace(/^[\s\u2014\u2013:,-]+/, "")
    }
    if (link.home) continue
    counts.set(link.label, (counts.get(link.label) ?? 0) + 1)
    if (!link.hint) unhinted.set(link.label, (unhinted.get(link.label) ?? 0) + 1)
  }
  const numbers = new Map()
  for (const link of links) {
    const { label, hint } = link
    delete link.hint
    if (link.home || counts.get(label) < 2) continue
    if (hint) link.label = `${label} \u00B7 ${hint}`
    else if (unhinted.get(label) > 1) {
      const n = (numbers.get(label) ?? 0) + 1
      numbers.set(label, n)
      link.label = `${label} \u00B7 ${n}`
    }
  }
  const plain = stripMarks(text)
  for (const library of LIBRARIES) {
    if (!library.home) continue
    const named =
      library.names?.test(plain) || findUrls(text).some(({ url }) => library.host.test(hostOf(url)))
    if (!named || links.some((link) => library.host.test(hostOf(link.url)))) continue
    add({ label: library.label, url: library.home, home: true })
  }
  return links
}

/* ------------------------------------------------------------------- build */

const shortTitle = (latin) =>
  latin
    .replace(/\s*\([^)]*\)\s*$/, "")
    .split(/\s\/\s/)[0]
    .trim()

const shortHebrew = (hebrew) =>
  hebrew
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .split(/\s\/\s/)[0]
    .trim()

async function build() {
  const overrides = JSON.parse(await readFile(overridesFile, "utf8").catch(() => "{}"))
  const bookOverrides = overrides.books ?? {}
  const used = new Set()
  const warnings = []

  const rebbes = readHome(await readFile(path.join(contentDir, "index.md"), "utf8"))
  const overviews = await readOverviews(warnings)
  const files = (await readdir(contentDir)).filter((name) => /^\d+-.+\.md$/.test(name)).sort()
  const books = []
  const skipped = []

  for (const file of files) {
    const n = Number(/^\d+/.exec(file)[0])
    const rebbe = rebbes.get(n)
    if (!rebbe) {
      warnings.push(`${file}: no row for Rebbe ${n} in content/index.md`)
      continue
    }
    rebbe.file ??= file
    rebbe.page ??= file.replace(/\.md$/, "")
    const page = readPage(await readFile(path.join(contentDir, file), "utf8"))
    const named = page.facts["hebrew name"] ?? ""
    rebbe.hebrewName = hebrewMarks(
      (/^[\u0590-\u05FF"'\u05F3\u05F4 ]+/.exec(named)?.[0] ?? "")
        .trim()
        .replace(/\s+[\u2014\u2013-]$/, ""),
    )
    rebbe.bio = paragraphs(page.bio.slice(0, 1))
    Object.assign(rebbe, overrides.rebbes?.[n] ?? {})
    rebbe.id ??= slugify(rebbe.name)

    for (const work of page.works) {
      const header = readHeader(work.header)
      if (!header?.latin && !header?.hebrewFull) continue
      const fields = readFields(work.body)
      const key = `${n}:${slugify(header.latin || header.hebrewFull)}`
      const set = bookOverrides[key] ?? {}
      if (bookOverrides[key]) used.add(key)

      const described = fields.type || fields.description || fields.original || fields.english
      if (set.exclude || (!described && !set.include)) {
        skipped.push({ key, why: set.exclude || "no catalog fields under this heading" })
        continue
      }

      const fullTitle = header.latin
      const title = set.title ?? shortTitle(fullTitle)
      const hebrewFull = set.hebrewFull ?? header.hebrewFull
      const volumes = set.volumes ?? guessVolumes(fields.extent)
      const genre = set.genre ?? guessGenre(work.section, fields.type)
      const englishText = fields.english ?? (fields.shared ? fields.original : "")
      const status = set.english ?? guessEnglish(englishText, fields.language, work.section)
      const binding = set.binding ?? (genre === "english" || status === "original" ? "ltr" : "rtl")
      // On a book's page each field stands as a sentence of its own, so it opens
      // with a capital even where the catalog runs several fields along one line.
      const say = (text) => {
        const html = inline(text)
        return /^[a-z]/.test(html) ? html[0].toUpperCase() + html.slice(1) : html
      }
      const notes = fields.notes.map((note) => ({ label: note.label, html: say(note.text) }))
      if (header.examples) notes.unshift({ label: "For example", html: say(header.examples) })
      if (header.alias) notes.unshift({ label: "Also titled", html: say(header.alias) })

      books.push({
        key,
        slug: set.slug ?? slugify(title),
        rebbe: n,
        title,
        fullTitle,
        hebrew: set.hebrew ?? shortHebrew(hebrewFull),
        hebrewFull,
        gloss: set.gloss ?? header.gloss,
        by: set.by ?? "",
        section: work.section,
        genre,
        type: say(fields.type),
        language: say(fields.language),
        extent: say(fields.extent),
        date: say(fields.date),
        description: say(
          fields.description || fields.lead || header.trailing.replace(/^[\u2014\u2013-]\s*/, ""),
        ),
        overview: overviews.get(`${n}:${title}`)?.html ?? "",
        notes,
        original: {
          html: fields.shared ? "" : say(fields.original),
          links: fields.shared ? [] : readLinks(fields.original),
        },
        english: {
          status,
          html: say(fields.shared ? fields.original : fields.english),
          links: readLinks(fields.shared ? fields.original : fields.english),
        },
        volumes,
        year: set.year === undefined ? guessYear(fields.date) : set.year,
        place: set.place ?? "",
        format: set.format ?? guessFormat(title, fields.type, fields.extent, volumes),
        binding,
      })
    }
  }

  for (const key of Object.keys(bookOverrides)) {
    if (!used.has(key) && !skipped.some((entry) => entry.key === key)) {
      warnings.push(`scripts/shelf-overrides.json: "${key}" matches no work in the catalog`)
    }
  }

  // Every overview should belong to a work on the shelf, and once any are written,
  // every work should have one.
  const titled = new Set(books.map((book) => `${book.rebbe}:${book.title}`))
  for (const [key, { file }] of overviews) {
    if (!titled.has(key)) {
      const title = key.slice(key.indexOf(":") + 1)
      warnings.push(`shelf/overviews/${file}: "${title}" is not the title of a work on the shelf`)
    }
  }
  if (overviews.size) {
    for (const book of books) {
      if (!book.overview) warnings.push(`no overview for "${book.title}" (Rebbe ${book.rebbe})`)
    }
  }

  // Two works can share a title (every Rebbe has his Igros Kodesh). Give each of
  // those the Rebbe's name, so every book has an address of its own.
  const bySlug = new Map()
  for (const book of books) bySlug.set(book.slug, [...(bySlug.get(book.slug) ?? []), book])
  for (const [slug, group] of bySlug) {
    // "open-" before a book's address is the address of that book lying open.
    const taken = RESERVED.has(slug) || slug.startsWith("comment-") || slug.startsWith("open-")
    if (group.length < 2 && !taken && slug) continue
    for (const book of group)
      book.slug = [slug, rebbes.get(book.rebbe).id].filter(Boolean).join("-")
  }
  const slugs = new Set()
  for (const book of books) {
    if (slugs.has(book.slug)) warnings.push(`two works share the address "${book.slug}"`)
    slugs.add(book.slug)
  }

  const list = [...rebbes.values()].sort((a, b) => a.n - b.n).map(({ file, ...rebbe }) => rebbe)
  return { rebbes: list, books, skipped, warnings }
}

const flags = new Set(process.argv.slice(2))
const { rebbes, books, skipped, warnings } = await build()

if (flags.has("--list")) {
  for (const book of books) {
    console.log(
      [
        book.key.padEnd(46),
        book.slug.padEnd(34),
        book.title.padEnd(34),
        (book.hebrew || "\u2014").padEnd(22),
        String(book.volumes).padStart(3),
        book.format.padEnd(8),
        book.genre.padEnd(9),
        book.english.status.padEnd(8),
        String(book.year ?? "").padEnd(5),
        book.place,
      ].join(" | "),
    )
  }
  for (const entry of skipped) console.log(`left out: ${entry.key} (${entry.why})`)
  for (const warning of warnings) console.warn(`warning: ${warning}`)
  console.log(`${books.length} works on the shelf, ${skipped.length} left out`)
  process.exit(0)
}

const json =
  JSON.stringify({ rebbes, books: books.map(({ key, ...book }) => book) }, null, 1).replace(
    /\n\s+/g,
    (space) => (space.length > 4 ? " " : "\n"),
  ) + "\n"

for (const warning of warnings) console.warn(`warning: ${warning}`)
// A shelf with no overview at all is a lost folder, not a state of the catalog.
if (!books.some((book) => book.overview)) {
  console.error("shelf/overviews: no overview was found for any work, so nothing was written")
  process.exit(1)
}
if (flags.has("--check")) {
  const current = await readFile(outFile, "utf8").catch(() => "")
  if (current !== json) {
    console.error("shelf/data/books.json is out of date: run node scripts/build-shelf-data.mjs")
    process.exit(1)
  }
  console.log("shelf/data/books.json is up to date")
} else {
  await mkdir(path.dirname(outFile), { recursive: true })
  await writeFile(outFile, json)
  console.log(
    `${path.relative(root, outFile)}: ${books.length} works by ${rebbes.length} Rebbes` +
      (skipped.length ? `, ${skipped.length} catalog headings left out` : ""),
  )
}
