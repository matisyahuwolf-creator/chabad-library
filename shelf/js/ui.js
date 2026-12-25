// The page around the hall: the card that says where the visitor is and what they are
// pointing at, the seven letters that walk to a bay, the page about the book in hand, the
// index and the about sheet. Everything here is ordinary DOM. What stands round an open book
// is in bars.js.

import { refine } from "./pages.js"
import { COMPACT, LOW, escapeHtml as esc, keepWhole, mixRgb, theRebbe as the } from "./util.js"

const LETTERS = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז"]
const PACE = 200 // words read in a minute, in a text like these
const ENGLISH = {
  full: "Full English translation",
  partial: "Partly in English",
  none: "No English translation yet",
  original: "Written in English",
}
// Of a work that can be read here: what has been published elsewhere.
const PUBLISHED = {
  full: "Published in full",
  partial: "Published in part",
  none: "Not published in English yet",
  original: "Written in English",
}
const ENGLISH_SHORT = {
  full: "English: full",
  partial: "English: partial",
  none: "English: none yet",
  original: "In English",
}

/** The mark of a secret door. */
export const KEYHOLE = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 21V8.6a5.5 5.5 0 0 1 11 0V21zM12 10.4a1.7 1.7 0 0 1 .8 3.2l.7 3.2h-3l.7-3.2a1.7 1.7 0 0 1 .8-3.2z" /></svg>`

const $ = (id) => document.getElementById(id)
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`

/* ------------------------------------------------------------ catalog text */

const ALLOWED = new Set("A B BLOCKQUOTE BR CODE EM I LI OL P SPAN STRONG SUB SUP UL".split(" "))
const DROPPED = new Set("SCRIPT STYLE IFRAME OBJECT EMBED TEMPLATE".split(" "))
const BLOCK = "blockquote, li, p"

/**
 * Catalog fields carry a little inline HTML (emphasis, links). Keep only that,
 * send outside links to a new tab, and point links between catalog pages at the
 * written catalog.
 */
function clean(html, catalogBase) {
  const template = document.createElement("template")
  template.innerHTML = String(html ?? "")
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue
      if (child.nodeType !== Node.ELEMENT_NODE || DROPPED.has(child.tagName)) {
        child.remove()
        continue
      }
      walk(child)
      if (!ALLOWED.has(child.tagName)) {
        child.replaceWith(...child.childNodes)
        continue
      }
      for (const attribute of [...child.attributes]) {
        const keep =
          (child.tagName === "A" && attribute.name === "href") ||
          attribute.name === "lang" ||
          attribute.name === "dir"
        if (!keep) child.removeAttribute(attribute.name)
      }
      if (child.tagName === "A") linkOut(child, catalogBase)
    }
  }
  walk(template.content)
  // Quotation marks are curled by what stands on either side, through links and italics.
  const texts = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT)
  const blocks = new Map()
  while (texts.nextNode()) {
    const node = texts.currentNode
    const block = node.parentElement?.closest(BLOCK) ?? null
    if (!blocks.has(block)) blocks.set(block, [])
    blocks.get(block).push(node)
  }
  for (const nodes of blocks.values()) {
    refine(nodes.map((node) => ({ text: node.nodeValue }))).forEach(({ text }, i) => {
      nodes[i].nodeValue = text
    })
  }
  return keepWhole(template.innerHTML)
}

function linkOut(anchor, catalogBase) {
  let href = anchor.getAttribute("href") || ""
  if (!/^https?:\/\//i.test(href)) {
    // Anything else with a scheme is not a link this page should carry.
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//") || !href) {
      anchor.replaceWith(...anchor.childNodes)
      return
    }
    href = catalogBase + href.replace(/^\.?\/+/, "").replace(/\.md(?=#|$)/, "")
    anchor.setAttribute("href", href)
  }
  if (/^https?:\/\//i.test(href)) {
    anchor.target = "_blank"
    anchor.rel = "noopener noreferrer"
  }
}

const plain = (html) => {
  const holder = document.createElement("template")
  holder.innerHTML = String(html ?? "")
  return holder.content.textContent || ""
}

/** Lower case, no vowel points or punctuation: what the search compares. */
const fold = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u0591-\u05c7]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

/** Words to the nearest useful number, and the time they take to read. */
function lengthOf(words) {
  const step = words > 20000 ? 1000 : 100
  const about = Math.max(step, Math.round(words / step) * step).toLocaleString("en")
  const hours = words / PACE / 60
  const time =
    hours >= 1.75
      ? `about ${Math.round(hours)} hours`
      : hours >= 0.75
        ? "about an hour"
        : `about ${Math.max(5, Math.round((hours * 60) / 5) * 5)} minutes`
  return `${about} words, ${time} of reading`
}

/** Under a book's title: which volume it is, or what the title means. */
export function whichOf({ book, volume, of, number }) {
  if (volume) {
    return [volume.name && esc(volume.name), of > 1 && `${number + 1} of ${of}`]
      .filter(Boolean)
      .join("<i>\u00B7</i>")
  }
  const says = book.gloss && fold(book.gloss) !== fold(book.title)
  return says ? `\u201C${keepWhole(esc(book.gloss))}\u201D` : ""
}

/** Move the keyboard to an element, which may only now be coming into view. */
export function focusOn(element, tries = 5) {
  if (!element) return
  element.focus({ preventScroll: true })
  if (document.activeElement !== element && tries > 0) {
    requestAnimationFrame(() => focusOn(element, tries - 1))
  }
}

/* ------------------------------------------------------------------- the UI */

export function createUI({ books, rebbes, copies, catalogBase, on }) {
  const root = document.documentElement
  const { body } = document
  const compact = matchMedia(COMPACT)
  const low = matchMedia(LOW)
  const own = new Map() // a work's slug -> its copies
  for (const copy of copies) {
    if (!own.has(copy.book.slug)) own.set(copy.book.slug, [])
    own.get(copy.book.slug).push(copy)
  }
  const readable = (book) => Boolean(own.get(book.slug)?.[0]?.volume)
  const worksOf = (rebbe) => books.filter((book) => book.rebbe === rebbe.n)
  const anyTexts = books.some(readable)

  /* ---- the letters of the seven bays ---- */

  const bays = $("bays")
  bays.innerHTML =
    rebbes
      .map(
        (rebbe) =>
          `<li><button type="button" data-side="${rebbe.n - 1}" lang="he" title="${esc(rebbe.name)}" aria-label="Walk to ${esc(the(rebbe))}">${LETTERS[rebbe.n] ?? rebbe.n}</button></li>`,
      )
      .join("") + '<li class="bays__line" id="bays-line" aria-hidden="true"></li>'
  bays.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-side]")
    if (button) on.bay(Number(button.dataset.side))
  })
  const letters = [...bays.querySelectorAll("button")]
  let sideNow = -1

  /** The bay that is before the visitor. */
  function setSide(side) {
    if (side === sideNow) return
    sideNow = side
    letters.forEach((button, i) => {
      if (i === side) button.setAttribute("aria-current", "true")
      else button.removeAttribute("aria-current")
    })
    $("bays-line").style.transform = `translate3d(${side * 100}%, 0, 0)`
  }

  /* ---- the card ---- */

  const card = $("card")
  let cardNow = ""

  /**
   * The bay before the visitor, or the book they are pointing at. `behind` is what lies behind
   * a case that has opened: its books are out of the way then.
   */
  function setCard({
    side,
    at = false,
    copy = null,
    before = false,
    after = false,
    touch = false,
    behind = "",
  }) {
    const signature = [side, at, copy?.id, before, after, touch, behind].join("|")
    if (signature === cardNow) return
    const wasBook = cardNow !== "" && card.querySelector(".card__face--book")
    const held = card.contains(document.activeElement) ? document.activeElement.dataset.do : ""
    cardNow = signature
    $("deck").hidden = side < 0
    if (side < 0) return
    card.innerHTML = copy
      ? faceOfBook(copy, before, after, Boolean(wasBook))
      : faceOfBay(rebbes[side], at, touch, behind)
    // The keyboard stays where it was, on the button that does the same as before.
    if (held) {
      const same = card.querySelector(`[data-do="${held}"]:not([disabled])`)
      focusOn(same ?? card.querySelector("[data-do]:not([disabled])"))
    }
  }

  function faceOfBay(rebbe, at, touch, behind) {
    const works = worksOf(rebbe)
    const here = works.filter(readable)
    const volumes = here.reduce((sum, book) => sum + own.get(book.slug).length, 0)
    const dot = "<i>\u00B7</i>"
    const line = behind
      ? `Behind it: ${esc(behind)}`
      : at
        ? touch
          ? "Run a finger along the books"
          : "Point at a book to see what it is"
        : `<span class="nowrap">${esc(rebbe.life)}${dot}${plural(works.length, "work")}</span>${
            volumes
              ? `<span class="card__more">${dot}${plural(volumes, "volume")} to read</span>`
              : ""
          }`
    return `<div class="card__face">
        <div class="card__text">
          <p class="card__title"><b>${esc(rebbe.name)}</b> ${
            rebbe.hebrewShort ? `<span lang="he" dir="rtl">${esc(rebbe.hebrewShort)}</span>` : ""
          }</p>
          <p class="card__line">${line}</p>
        </div>
        ${
          at
            ? '<button class="plate plate--quiet" type="button" data-do="leave">Step back</button>'
            : '<button class="plate" type="button" data-do="enter">Walk in</button>'
        }
      </div>`
  }

  function faceOfBook(copy, before, after, same) {
    const { book, volume, of } = copy
    const which = whichOf(copy)
    const arrow = (by, there, label, path) =>
      `<button class="turn" type="button" data-do="${by < 0 ? "before" : "after"}" aria-label="${label}"${there ? "" : " disabled"}><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" /></svg></button>`
    return `<div class="card__face card__face--book${same ? " card__face--same" : ""}">
        ${arrow(-1, before, "The book to the left", "M14.5 5l-7 7 7 7")}
        <div class="card__text">
          <p class="card__title">${esc(book.title)}</p>
          ${which ? `<p class="card__line">${which}</p>` : ""}
          <p class="mark${volume ? " mark--here" : ""}">${
            volume
              ? `The whole ${of > 1 ? "volume" : "book"}, in English`
              : "A short overview of the work"
          }</p>
        </div>
        ${arrow(1, after, "The book to the right", "M9.5 5l7 7-7 7")}
        <button class="plate" type="button" data-do="take">Take it down</button>
      </div>`
  }

  card.addEventListener("click", (event) => {
    const button = event.target.closest("[data-do]")
    if (button && !button.disabled) on[button.dataset.do]?.()
  })

  /* ---- a word of help ---- */

  const hint = $("hint")
  let hintGone = 0
  /** Say it until it is taken back, or for so many milliseconds. */
  function setHint(text, long = 0) {
    clearTimeout(hintGone)
    if (text) {
      hint.textContent = text
      hint.hidden = false
      requestAnimationFrame(() => requestAnimationFrame(() => hint.classList.add("is-shown")))
      if (long) hintGone = setTimeout(() => setHint(""), long)
      return
    }
    hint.classList.remove("is-shown")
    hintGone = setTimeout(() => (hint.hidden = true), 900)
  }

  /* ---- the light ---- */

  $("light").addEventListener("click", () => on.light())
  function setLight(day) {
    body.classList.toggle("is-day", day)
    $("light").setAttribute(
      "aria-label",
      day ? "See the hall by evening" : "See the hall by daylight",
    )
  }

  /* ---- the page of the book in hand ---- */

  const book = $("book")
  const bookBody = $("book-body")
  $("do-read").addEventListener("click", () => on.read())
  $("do-return").addEventListener("click", () => on.putBack())

  function rows(links) {
    if (!links?.length) return ""
    return `<ul class="rows">${links
      .map(
        (link) =>
          `<li><a href="${esc(link.url)}" target="_blank" rel="noopener noreferrer"><span>${esc(link.label)}</span><span>${link.home ? "Library" : "Open"} \u2197</span></a></li>`,
      )
      .join("")}</ul>`
  }

  /** What is said of the words that are in this very book. `left` is where it was left. */
  function hereOf(copy, left) {
    const { volume, of } = copy
    const { original, english } = copy.book
    if (!volume) {
      const links = original?.links?.length || english?.links?.length
      return `<div class="book__here">
          <strong>A short overview of the work</strong>
          <p>The text itself is not held here.${links ? " Where to read it is set out below." : ""}</p>
        </div>`
    }
    const share = Math.round((left?.share ?? 0) * 100)
    return `<div class="book__here">
        <strong>The whole ${of > 1 ? "volume" : "book"} in English${volume.explained ? ", translated and explained" : ""}</strong>
        <p>${lengthOf(volume.words)}. A working translation, for private study.</p>
        ${
          left?.share > 0
            ? `<p>You stopped${left.title ? ` at \u201C${esc(left.title)}\u201D` : ""}, ${share < 1 ? "near the beginning" : `${share}% of the way through`}.</p><div class="book__left"><i style="width:${Math.max(1, share)}%"></i></div>`
            : ""
        }
      </div>`
  }

  /** `files`: where no book can be opened, the files its text is in: [{ label, url }]. */
  function renderBook(copy, left, files = null) {
    const { book: work, rebbe, volume, number, of } = copy
    const status = work.english?.status
    const also = []
    if (work.fullTitle && fold(work.fullTitle) !== fold(work.title)) also.push(esc(work.fullTitle))
    if (work.gloss && fold(work.gloss) !== fold(work.title)) {
      also.push(`\u201C${keepWhole(esc(work.gloss))}\u201D`)
    }
    const hebrew = work.hebrewFull || work.hebrew
    const facts = [
      ["Kind", work.type],
      ["Language", work.language],
      ["Extent", work.extent],
      ["Date", work.date],
      ...(work.notes ?? []).map((note) => [note.label, note.html]),
    ].filter(([, value]) => value)
    const source = (heading, side, pill = "") =>
      side?.html || side?.links?.length || pill
        ? `<h4 class="where__head">${heading}${pill}</h4>${
            side?.html ? `<div class="prose">${clean(side.html, catalogBase)}</div>` : ""
          }${rows(side?.links)}`
        : ""
    const says = volume ? PUBLISHED : ENGLISH
    const where = [
      source("In the original", work.original),
      source(
        volume ? "In English, elsewhere" : "In English",
        work.english,
        says[status] ? `<span class="pill pill--${esc(status)}">${says[status]}</span>` : "",
      ),
    ]
    const catalog = catalogBase + rebbe.page
    const outside = /^https?:\/\//i.test(catalog)
      ? ' target="_blank" rel="noopener noreferrer"'
      : ""
    const set = own.get(work.slug)
    const name = (each) => each.volume.name || `Volume ${each.number + 1}`

    bookBody.innerHTML = `
      <p class="caps">${esc(rebbe.name)}${work.section ? ` \u00B7 ${esc(plain(work.section))}` : ""}</p>
      <h2 class="book__title" id="book-title" tabindex="-1">${esc(work.title)}</h2>
      ${
        volume && (volume.name || of > 1)
          ? `<p class="book__volume">${esc(volume.name || `Volume ${number + 1}`)}${volume.sub ? ` <span class="nowrap">(${esc(volume.sub)})</span>` : ""}</p>`
          : ""
      }
      ${hebrew ? `<p class="book__hebrew" lang="he" dir="rtl">${esc(hebrew)}</p>` : ""}
      ${also.length ? `<p class="book__alt">${also.join(" \u00B7 ")}</p>` : ""}
      <p class="book__by">${esc(work.by || `by ${rebbe.fullName}`)}</p>
      ${hereOf(copy, left)}
      ${files?.length ? `<section><h3 class="caps">The text</h3>${rows(files)}</section>` : ""}
      ${
        work.description || work.overview
          ? `<section><h3 class="caps">${work.overview ? "Overview" : "Description"}</h3>${
              work.description
                ? `<div class="prose prose--lead">${clean(work.description, catalogBase)}</div>`
                : ""
            }${
              work.overview ? `<div class="prose">${clean(work.overview, catalogBase)}</div>` : ""
            }</section>`
          : ""
      }
      ${
        volume && of > 1
          ? `<section><h3 class="caps">The ${of} volumes here</h3><div class="vols">${set
              .map(
                (each) =>
                  `<a href="#${esc(each.id)}"${each === copy ? ' aria-current="true"' : ""}>${esc(name(each))}</a>`,
              )
              .join("")}</div></section>`
          : ""
      }
      ${
        facts.length
          ? `<section><h3 class="caps">At a glance</h3><dl class="facts">${facts
              .map(
                ([label, value]) =>
                  `<dt class="caps">${esc(label)}</dt><dd>${clean(value, catalogBase)}</dd>`,
              )
              .join("")}</dl></section>`
          : ""
      }
      ${
        where.some(Boolean)
          ? `<section><h3 class="caps">Where to read</h3>${where.join("")}</section>`
          : ""
      }
      <section>
        <h3 class="caps">About ${esc(the(rebbe))}</h3>
        <p class="author__name">${esc(rebbe.fullName)}${
          rebbe.hebrewName ? `<span lang="he" dir="rtl">${esc(rebbe.hebrewName)}</span>` : ""
        }</p>
        <p class="caps">${esc(rebbe.life)} \u00B7 Led ${esc(rebbe.leadership)}</p>
        ${rebbe.bio ? `<div class="prose">${clean(rebbe.bio, catalogBase)}</div>` : ""}
        <ul class="rows"><li><a href="${esc(catalog)}"${outside}><span>Every work of ${esc(
          the(rebbe),
        )}, in the written catalog</span><span>Catalog \u2192</span></a></li></ul>
      </section>`
    $("do-read").textContent = volume
      ? left?.share > 0
        ? "Go on reading"
        : "Read"
      : "Open the book"
    $("do-read").hidden = Boolean(files)
    if (files) $("do-return").textContent = "Back to the index"
    book.scrollTop = 0
    // The page takes a little of the colour of the binding.
    const { cloth } = copy.binding
    root.style.setProperty(
      "--tint",
      `rgb(${mixRgb([24, 14, 8], cloth, 0.42).map(Math.round).join(" ")})`,
    )
  }

  /** `held`: its page is there. `away`: something of a book is before the visitor at all. */
  function setHeld(held, { focus = true } = {}) {
    if (body.classList.contains("is-held") === held) return
    const within = book.contains(document.activeElement)
    body.classList.toggle("is-held", held)
    book.inert = !held
    if (held && focus) focusOn($("book-title"))
    else if (!held && within) document.activeElement.blur?.()
  }

  function setHolding(holding, { focus = true } = {}) {
    if (body.classList.contains("is-holding") === holding) return
    body.classList.toggle("is-holding", holding)
    $("foot").inert = holding
    if (!holding && focus) focusOn(card.querySelector(".plate"))
  }

  // On a phone a page is drawn up over the whole screen, and the top line makes room for it.
  for (const page of [book, $("thought")]) {
    const clear = page.querySelector(".book__window")
    page.addEventListener(
      "scroll",
      () => {
        const high = clear.offsetHeight
        const over = high > 0 && page.scrollTop > high - $("top").offsetHeight
        body.classList.toggle(`is-over-${page.id}`, over)
      },
      { passive: true },
    )
  }

  /** The part of the window a book in the hand has to itself, in pixels. */
  function room() {
    const top = $("top").offsetHeight
    if (compact.matches) {
      return { left: 0, top, right: innerWidth, bottom: innerHeight * 0.45 + 4 }
    }
    return { left: 0, top, right: innerWidth - book.offsetWidth + 70, bottom: innerHeight }
  }

  /**
   * And the part in which the hall is seen, between the top line and the card, as shares.
   * `seeks` is whether the search for the way in stands there instead of the card.
   */
  function hallRoom(seeks = false) {
    const top = ($("top").offsetHeight - 6) / innerHeight
    if (seeks && low.matches) return { left: 332 / innerWidth, right: 1, top, bottom: 1 }
    const foot = compact.matches ? (seeks ? 316 : 268) : low.matches ? 78 : seeks ? 176 : 216
    return { top, bottom: Math.max(1 - foot / innerHeight, 0.5) }
  }

  /* ---- index ---- */

  const list = $("index-list")
  const search = $("search")
  const searchCount = $("search-count")
  const chips = (work) =>
    own
      .get(work.slug)
      .map(
        (copy) =>
          `<a href="#${esc(copy.id)}" data-find="${esc(fold(copy.volume.name))}">${esc(copy.volume.name || `Volume ${copy.number + 1}`)}</a>`,
      )
      .join("")
  {
    let html = ""
    let rebbeNow = null
    let sectionNow = null
    books.forEach((work, index) => {
      const rebbe = rebbes[work.rebbe - 1]
      if (rebbe.n !== rebbeNow) {
        if (rebbeNow !== null) html += "</div></section>"
        rebbeNow = rebbe.n
        sectionNow = null
        html += `<section class="group"><header class="group__head"><span class="group__letter" lang="he">${LETTERS[rebbe.n] ?? ""}</span><h3 class="group__name">${esc(rebbe.name)}</h3><span class="group__of">${esc(rebbe.fullName)}, ${esc(rebbe.life)}</span></header><div>`
      }
      const section = plain(work.section)
      if (section && section !== sectionNow) {
        sectionNow = section
        html += `<p class="caps group__section">${esc(section)}</p>`
      }
      const status = work.english?.status
      const volumes = readable(work) ? own.get(work.slug).length : 0
      const pill =
        volumes > 1
          ? `<button class="pill pill--here" type="button" data-more aria-expanded="false" aria-controls="vols-${index}">${volumes} volumes to read here</button>`
          : volumes
            ? '<span class="pill pill--here">To read here</span>'
            : ENGLISH_SHORT[status]
              ? `<span class="pill pill--${esc(status)}">${ENGLISH_SHORT[status]}</span>`
              : "<span></span>"
      html += `<div class="entry" data-index="${index}"><p><a class="entry__title" href="#${esc(work.slug)}">${esc(work.title)}</a>${
        work.gloss && fold(work.gloss) !== fold(work.title)
          ? `<span class="entry__gloss">${keepWhole(esc(work.gloss))}</span>`
          : ""
      }</p><p class="entry__hebrew" lang="he" dir="rtl">${esc(work.hebrew || "")}</p>${pill}${
        volumes > 1
          ? `<div class="entry__vols" id="vols-${index}"><div><div class="vols">${chips(work)}</div></div></div>`
          : ""
      }</div>`
    })
    if (rebbeNow !== null) html += "</div></section>"
    list.innerHTML = html + '<p class="empty" id="index-empty" hidden></p>'
  }
  const entries = [...list.querySelectorAll(".entry")]
  const volumeLinks = entries.map((entry) => [...entry.querySelectorAll(".vols a")])
  const haystacks = books.map((work) => {
    const rebbe = rebbes[work.rebbe - 1]
    return fold(
      [
        work.title,
        work.fullTitle,
        work.hebrew,
        work.hebrewFull,
        work.gloss,
        plain(work.section),
        plain(work.type),
        work.genre,
        rebbe.name,
        rebbe.fullName,
        rebbe.hebrewName,
        ENGLISH_SHORT[work.english?.status],
      ].join(" "),
    )
  })
  const opened = new Set() // works whose volumes were opened by hand
  let only = "all"

  function showVolumes(i, open) {
    const button = entries[i].querySelector("[data-more]")
    if (!button) return
    entries[i].classList.toggle("is-open", open)
    button.setAttribute("aria-expanded", String(open))
    entries[i].querySelector(".entry__vols").inert = !open
  }

  function filterIndex() {
    const words = fold(search.value).split(" ").filter(Boolean)
    let matches = 0
    entries.forEach((entry, i) => {
      const work = books[i]
      const left = words.filter((word) => !haystacks[i].includes(word))
      // Words that are not the work's may be those of one of its volumes.
      const found = volumeLinks[i].filter((link) => {
        const hit = left.every((word) => link.dataset.find.includes(word))
        link.hidden = left.length > 0 && !hit
        return hit
      })
      const hit = (!left.length || found.length > 0) && (only === "all" || readable(work))
      entry.hidden = !hit
      if (hit) matches++
      showVolumes(i, opened.has(i) || only === "here" || (left.length > 0 && found.length > 0))
    })
    // A heading stays only while something under it does.
    for (const label of list.querySelectorAll(".group__section")) {
      let sibling = label.nextElementSibling
      let any = false
      while (sibling && sibling.classList.contains("entry")) {
        if (!sibling.hidden) any = true
        sibling = sibling.nextElementSibling
      }
      label.hidden = !any
    }
    for (const group of list.querySelectorAll(".group")) {
      group.hidden = !group.querySelector(".entry:not([hidden])")
    }
    searchCount.textContent =
      words.length || only === "here"
        ? `${matches} of ${plural(books.length, "work")}`
        : `${plural(books.length, "work")} \u00B7 ${plural(rebbes.length, "Rebbe")}`
    const empty = $("index-empty")
    empty.hidden = matches > 0
    if (!matches) {
      empty.textContent = `Nothing in the library matches \u201C${search.value.trim()}\u201D.`
    }
  }
  search.addEventListener("input", filterIndex)

  /** Where the case of each Rebbe leads: [{ name, title, known }], for the index. */
  function setRooms(rooms) {
    $("about-rooms").hidden = false
    const groups = [...list.querySelectorAll(".group")]
    rooms.forEach(({ name, title, known }, side) => {
      const group = groups[side]
      if (!group) return
      let line = group.querySelector(".group__room")
      if (!line) {
        line = document.createElement("p")
        line.className = "group__room"
        group.querySelector(".group__head").after(line)
      }
      line.innerHTML = `<a href="#${esc(name)}">${KEYHOLE}<span>${
        known
          ? `His secret room: <b>${esc(title)}</b>`
          : "His bookcase is the door to a secret room"
      }</span><span>${known ? "Go in" : "Find the way in"} \u2192</span></a>`
    })
  }
  list.addEventListener("click", (event) => {
    const button = event.target.closest("[data-more]")
    if (!button) return
    const i = Number(button.closest(".entry").dataset.index)
    const open = !entries[i].classList.contains("is-open")
    if (open) opened.add(i)
    else opened.delete(i)
    showVolumes(i, open)
    on.press()
  })
  $("filter").hidden = !anyTexts
  $("filter").addEventListener("click", (event) => {
    const button = event.target.closest("[data-filter]")
    if (!button) return
    only = button.dataset.filter
    for (const each of $("filter").children) {
      each.setAttribute("aria-pressed", String(each === button))
    }
    filterIndex()
    on.press()
  })
  filterIndex()

  /* ---- about ---- */

  $("about-count").textContent = `${books.length}`
  {
    const outside = /^https?:\/\//i.test(catalogBase)
      ? ' target="_blank" rel="noopener noreferrer"'
      : ""
    const link = (page, label) =>
      `<li><a href="${esc(catalogBase + page)}"${outside}><span>${label}</span><span>Catalog \u2192</span></a></li>`
    $("about-links").innerHTML =
      link("", "The written catalog, Rebbe by Rebbe") +
      link("dynasty-overview", "The dynasty, a timeline, and the kinds of Chabad writing") +
      link("digital-sources-guide", "A guide to every digital library")
    $("about-rebbes").innerHTML = rebbes
      .map((rebbe) => {
        const count = worksOf(rebbe).length
        return `<li><button type="button" data-side="${rebbe.n - 1}"><span class="rebbes__letter" lang="he">${LETTERS[rebbe.n] ?? ""}</span><span class="rebbes__name">${esc(rebbe.name)}<small>${esc(rebbe.fullName)}, ${esc(rebbe.life)}</small></span><span class="rebbes__works">${esc(rebbe.headline || "")}</span><span class="rebbes__count">${plural(count, "work")} \u2192</span></button></li>`
      })
      .join("")
    $("about-rebbes").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-side]")
      if (button) on.bay(Number(button.dataset.side))
    })
    if (anyTexts) {
      const here = books.filter(readable)
      const volumes = copies.filter((copy) => copy.volume)
      const words = volumes.reduce((sum, copy) => sum + copy.volume.words, 0)
      $("about-texts").textContent =
        `${here.length} of the works can be read here in English from cover to cover, ` +
        `${volumes.length} volumes with about ${Math.round(words / 1e6)} million words. ` +
        "They are working translations, made for private study, and are read live from the " +
        "library\u2019s own Google Drive by someone who may open the files there. The other " +
        "books open to a few pages about the work: their texts are not held here."
      $("about-rights").textContent =
        "The translations here are for private study. Publishing them needs the permission of " +
        "whoever holds the rights to the work."
    }
  }

  /* ---- sheets ---- */

  const sheets = { index: $("sheet-index"), about: $("sheet-about") }
  const background = [$("top"), $("main")]
  for (const button of document.querySelectorAll("[data-close]")) {
    button.addEventListener("click", () => on.close())
  }
  let openSheet = null
  let opener = null
  function setSheet(name, { focus = true } = {}) {
    if (name === openSheet) return
    if (name && !openSheet) opener = document.activeElement
    openSheet = name
    for (const [key, sheet] of Object.entries(sheets)) {
      const open = key === name
      sheet.classList.toggle("is-open", open)
      sheet.inert = !open
      if (open) sheet.scrollTop = 0
    }
    for (const element of background) element.inert = Boolean(name)
    if (!focus) return
    if (name === "index" && matchMedia("(hover: hover)").matches) {
      focusOn(search)
      search.select()
    } else if (name) {
      focusOn(sheets[name].querySelector("[data-close]"))
    } else if (opener?.isConnected && opener !== body) {
      focusOn(opener)
    }
    if (!name) opener = null
  }

  function notice(html) {
    const element = $("notice")
    element.hidden = !html
    element.innerHTML = html || ""
  }

  return {
    setSide,
    setCard,
    setRooms,
    setHint,
    setLight,
    renderBook,
    setHeld,
    setHolding,
    room,
    hallRoom,
    setSheet,
    notice,
    /** How far along the hall's opening is, from 0 to 1. */
    progress(share) {
      $("wait-line").style.transform = `scaleX(${Math.max(0.02, share).toFixed(3)})`
    },
  }
}
