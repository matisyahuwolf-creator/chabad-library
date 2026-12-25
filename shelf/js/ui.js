// The page around the shelf: masthead, title ribbon, bottom bar, book pages, the
// controls of an open book, the index and the about sheet. Everything here is
// ordinary DOM.

import { bookBinding } from "./bookart.js"
import { escapeHtml as esc, lerp, mixRgb, smoothstep } from "./util.js"

const ORDINALS = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז"]
const ENGLISH = {
  full: "Full English translation",
  partial: "Partly in English",
  none: "No English translation yet",
  original: "Written in English",
}
const ENGLISH_SHORT = {
  full: "English: full",
  partial: "English: partial",
  none: "English: none yet",
  original: "In English",
}

const mod = (value, n) => ((value % n) + n) % n
const around = (value, n) => mod(value + n / 2, n) - n / 2
const $ = (id) => document.getElementById(id)

/* ------------------------------------------------------------ catalog text */

const ALLOWED = new Set("A B BLOCKQUOTE BR CODE EM I LI OL P SPAN STRONG SUB SUP UL".split(" "))
const DROPPED = new Set("SCRIPT STYLE IFRAME OBJECT EMBED TEMPLATE".split(" "))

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
  return template.innerHTML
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
  const holder = document.createElement("div")
  holder.innerHTML = String(html ?? "")
  return holder.textContent || ""
}

/** Lower case, no vowel points or punctuation: what the search compares. */
const fold = (text) =>
  String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u0591-\u05c7]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

/* ------------------------------------------------------------------- the UI */

export function createUI({ books, rebbes, catalogBase, on }) {
  const count = books.length
  const byNumber = new Map(rebbes.map((rebbe) => [rebbe.n, rebbe]))
  const rebbeOf = (book) => byNumber.get(book.rebbe) ?? rebbes[0]
  const root = document.documentElement
  const ribbon = $("ribbon")
  const detail = $("detail")
  const detailBody = $("detail-body")
  const sheets = { index: $("sheet-index"), about: $("sheet-about") }
  const background = [document.querySelector(".mast"), document.querySelector("main"), $("bar")]

  /* ---- masthead and bar ---- */

  const gens = $("gens")
  gens.innerHTML = rebbes
    .map(
      (rebbe) =>
        `<li><button type="button" data-rebbe="${rebbe.n}" lang="he" title="${esc(rebbe.name)}" aria-label="Jump to the works of ${esc(rebbe.name === "The Rebbe" ? "the Rebbe" : "the " + rebbe.name)}">${ORDINALS[rebbe.n] ?? rebbe.n}</button></li>`,
    )
    .join("")
  gens.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-rebbe]")
    if (button) on.rebbe(Number(button.dataset.rebbe))
  })

  // An arrow that is marked as stopped does nothing (it stays in the tab order, so
  // that the keyboard does not lose its place when the last page is reached).
  for (const [id, by] of [
    ["prev", -1],
    ["next", 1],
  ]) {
    $(id).addEventListener("click", (event) => {
      if (event.currentTarget.getAttribute("aria-disabled") !== "true") on.step(by)
    })
  }
  $("open").addEventListener("click", () => on.open())
  $("bar-title").addEventListener("click", () => on.open())
  $("back").addEventListener("click", () => on.close())
  $("read").addEventListener("click", () => on.read())
  $("shut").addEventListener("click", () => on.close())
  for (const button of document.querySelectorAll("[data-close]")) {
    button.addEventListener("click", () => on.close())
  }

  let current = -1
  let reading = false
  function setCurrent(index) {
    if (index === current || !books[index]) return
    current = index
    const book = books[index]
    const rebbe = rebbeOf(book)
    $("bar-title").textContent = `[\u25B8] ${book.title}`
    // While a book lies open, the middle of the bar counts its pages instead.
    if (!reading) $("count").textContent = `${index + 1} / ${count}`
    $("label").innerHTML =
      `[ ${rebbe.n} \u00B7 ${esc(rebbe.name)}<span class="mast__years"> \u00B7 ${esc(rebbe.life)}</span> ]`
    for (const button of gens.querySelectorAll("button")) {
      if (Number(button.dataset.rebbe) === rebbe.n) button.setAttribute("aria-current", "true")
      else button.removeAttribute("aria-current")
    }
  }

  /* ---- title ribbon ---- */

  ribbon.innerHTML = books
    .map(
      (book, index) =>
        `<div class="ribbon__item" data-index="${index}"><span class="ribbon__title"><span class="ribbon__roman">${esc(book.title)}</span><span class="ribbon__italic">${esc(book.title)}</span></span>${
          book.hebrew
            ? `<span class="ribbon__hebrew" lang="he" dir="rtl">${esc(book.hebrew)}</span>`
            : ""
        }</div>`,
    )
    .join("")
  const titles = [...ribbon.children]
  ribbon.addEventListener("click", (event) => {
    const item = event.target.closest(".ribbon__item")
    if (item) on.go(Number(item.dataset.index))
  })

  const centres = new Float64Array(count) // centre of each title along the strip
  const halves = new Float64Array(count)
  const widths = new Float64Array(count)
  const shown = new Array(count).fill(true)
  const lit = new Array(count).fill(-1)
  let stripLength = 1
  let viewWidth = 1
  let lastPlaced = NaN

  function measure() {
    viewWidth = root.clientWidth
    for (let i = 0; i < count; i++) {
      if (!shown[i]) titles[i].hidden = false
    }
    let cursor = 0
    for (let i = 0; i < count; i++) {
      widths[i] = titles[i].offsetWidth
      halves[i] = titles[i].firstElementChild.offsetWidth / 2
      centres[i] = cursor + halves[i]
      cursor += widths[i]
    }
    stripLength = Math.max(1, cursor)
    for (let i = 0; i < count; i++) {
      if (!shown[i]) titles[i].hidden = true
    }
    lastPlaced = NaN
  }

  function placeRibbon(position) {
    if (position === lastPlaced) return
    lastPlaced = position
    const whole = Math.floor(position)
    const base = mod(whole, count)
    const next = (base + 1) % count
    const focus = lerp(
      centres[base],
      centres[next] + (next <= base ? stripLength : 0),
      position - whole,
    )
    for (let i = 0; i < count; i++) {
      const left = viewWidth / 2 + around(centres[i] - focus, stripLength) - halves[i]
      const visible = left < viewWidth + 60 && left + widths[i] > -60
      if (visible !== shown[i]) {
        shown[i] = visible
        titles[i].hidden = !visible
      }
      if (!visible) continue
      titles[i].style.transform = `translate3d(${left.toFixed(1)}px,0,0)`
      const near = 1 - smoothstep(0.12, 0.92, Math.abs(around(position - i, count)))
      const level = Math.round(near * 50) / 50
      if (level !== lit[i]) {
        lit[i] = level
        titles[i].style.setProperty("--on", level)
      }
    }
  }

  /* ---- page colours ---- */

  const themes = books.map((book) => bookBinding(book).theme)
  const KEYS = ["bg", "glow", "deep", "fg"]
  let colours = null
  let written = ""

  function paintTheme(dt, position) {
    const whole = Math.floor(position)
    const a = themes[mod(whole, count)]
    const b = themes[mod(whole + 1, count)]
    const t = smoothstep(0.22, 0.78, position - whole)
    const k = colours ? 1 - Math.exp(-5.5 * dt) : 1
    colours ??= {}
    for (const key of KEYS) {
      const target = mixRgb(a[key], b[key], t)
      colours[key] = colours[key] ? mixRgb(colours[key], target, k) : target
    }
    const css = KEYS.map((key) => colours[key].map(Math.round).join(","))
    const signature = css.join("|")
    if (signature === written) return
    written = signature
    KEYS.forEach((key, i) => root.style.setProperty(`--${key}`, `rgb(${css[i]})`))
  }

  /* ---- a book's page ---- */

  function rows(links) {
    if (!links?.length) return ""
    return `<ul class="rows">${links
      .map(
        (link) =>
          `<li><a href="${esc(link.url)}" target="_blank" rel="noopener noreferrer"><span>${esc(link.label)}</span><span class="key">${link.home ? "Library" : "Open"} [\u2197]</span></a></li>`,
      )
      .join("")}</ul>`
  }

  function renderDetail(index) {
    const book = books[index]
    if (!book) return
    const rebbe = rebbeOf(book)
    const previous = books[mod(index - 1, count)]
    const following = books[mod(index + 1, count)]
    const status = book.english?.status
    const also = []
    if (book.fullTitle && fold(book.fullTitle) !== fold(book.title)) also.push(esc(book.fullTitle))
    if (book.gloss && fold(book.gloss) !== fold(book.title))
      also.push(`\u201C${esc(book.gloss)}\u201D`)
    const hebrew = book.hebrewFull || book.hebrew
    const facts = [
      ["Kind", book.type],
      ["Language", book.language],
      ["Extent", book.extent],
      ["Date", book.date],
      ...(book.notes ?? []).map((note) => [note.label, note.html]),
    ].filter(([, value]) => value)
    const source = (heading, side, pill = "") =>
      side?.html || side?.links?.length || pill
        ? `<h4 class="where__head">${heading}${pill}</h4>${
            side?.html ? `<div class="prose">${clean(side.html, catalogBase)}</div>` : ""
          }${rows(side?.links)}`
        : ""
    const where = [
      source("In the original", book.original),
      source(
        "In English",
        book.english,
        ENGLISH[status] ? `<span class="pill pill--${esc(status)}">${ENGLISH[status]}</span>` : "",
      ),
    ]
    const catalog = catalogBase + rebbe.page
    const outside = /^https?:\/\//i.test(catalog)
      ? ' target="_blank" rel="noopener noreferrer"'
      : ""

    detailBody.innerHTML = `
      <p class="tag">[ ${esc(rebbe.name)}${book.section ? ` \u00B7 ${esc(plain(book.section))}` : ""} ]</p>
      <h2 class="detail__title" id="detail-title" tabindex="-1">${esc(book.title)}</h2>
      ${hebrew ? `<p class="detail__hebrew" lang="he" dir="rtl">${esc(hebrew)}</p>` : ""}
      ${also.length ? `<p class="detail__alt">${also.join(" \u00B7 ")}</p>` : ""}
      <p class="detail__by"><i>+</i>by ${esc(rebbe.fullName)}<i>+</i></p>
      <p class="detail__read"><a href="#open-${esc(book.slug)}">Open the book <span class="key">[+]</span></a></p>
      ${
        book.description || book.overview
          ? `<section><h3 class="tag">[ ${book.overview ? "Overview" : "Description"} ]</h3>${
              book.description
                ? `<div class="prose prose--lead">${clean(book.description, catalogBase)}</div>`
                : ""
            }${
              book.overview ? `<div class="prose">${clean(book.overview, catalogBase)}</div>` : ""
            }</section>`
          : ""
      }
      ${
        facts.length
          ? `<section><h3 class="tag">[ At a glance ]</h3><dl class="facts">${facts
              .map(
                ([label, value]) => `<dt>${esc(label)}</dt><dd>${clean(value, catalogBase)}</dd>`,
              )
              .join("")}</dl></section>`
          : ""
      }
      ${
        where.some(Boolean)
          ? `<section><h3 class="tag">[ Where to read ]</h3>${where.join("")}</section>`
          : ""
      }
      <section>
        <h3 class="tag">[ About the author ]</h3>
        <p class="author__name">${esc(rebbe.fullName)}${
          rebbe.hebrewName ? `<span lang="he" dir="rtl">${esc(rebbe.hebrewName)}</span>` : ""
        }</p>
        <p class="tag">${esc(rebbe.name)} \u00B7 ${esc(rebbe.life)} \u00B7 Led ${esc(rebbe.leadership)}</p>
        ${rebbe.bio ? `<div class="prose">${clean(rebbe.bio, catalogBase)}</div>` : ""}
        <ul class="rows"><li><a href="${esc(catalog)}"${outside}><span>Every work of ${esc(
          rebbe.name === "The Rebbe" ? "the Rebbe" : "the " + rebbe.name,
        )}, in the written catalog</span><span class="key">Catalog [\u2192]</span></a></li></ul>
      </section>
      <nav class="pager" aria-label="Neighbouring works">
        <a href="#${esc(previous.slug)}"><span class="tag">[ \u2190 ] Previous</span><strong>${esc(previous.title)}</strong></a>
        <a href="#${esc(following.slug)}"><span class="tag">Next [ \u2192 ]</span><strong>${esc(following.title)}</strong></a>
      </nav>`
    detail.scrollTop = 0
  }

  // On a narrow screen the page scrolls up over the book. Tell the stylesheet how
  // much of the book is still in view, so it can let the book go once covered.
  const bookWindow = detail.querySelector(".detail__window")
  detail.addEventListener(
    "scroll",
    () => {
      const height = bookWindow.offsetHeight
      const covered = height ? detail.scrollTop / height : 0
      root.style.setProperty("--book", (1 - smoothstep(0.5, 0.92, covered)).toFixed(2))
    },
    { passive: true },
  )

  /**
   * Move the keyboard to an element. One that is only now coming into view cannot
   * take it yet (with reduced motion it is still hidden for an instant), so try
   * again over the next frames.
   */
  function focusOn(element, tries = 4) {
    if (!element) return
    element.focus({ preventScroll: true })
    if (document.activeElement !== element && tries > 0) {
      requestAnimationFrame(() => focusOn(element, tries - 1))
    }
  }

  function setDetail(open, { focus = true } = {}) {
    const within = detail.contains(document.activeElement)
    document.body.classList.toggle("is-detail", open)
    detail.inert = !open
    if (!focus) return
    if (open) focusOn($("detail-title"))
    else if (within) focusOn($("open"))
  }

  /* ---- an open book ---- */

  const pageText = $("page-text")
  const turners = [$("prev"), $("next")]
  let pagesShown = ""

  function setReading(open, { focus = true } = {}) {
    if (open === reading) return
    reading = open
    const active = document.activeElement
    document.body.classList.toggle("is-reading", open)
    pagesShown = ""
    if (!open) {
      // The middle of the bar goes back to counting books.
      pageText.textContent = ""
      $("count").textContent = current >= 0 ? `${current + 1} / ${count}` : ""
      turners[0].setAttribute("aria-label", "Previous work")
      turners[1].setAttribute("aria-label", "Next work")
      for (const button of turners) button.removeAttribute("aria-disabled")
    }
    if (!focus) return
    // The keyboard goes to the pages, where Space and the arrows turn them. Left on
    // a button, Space would press the button.
    if (open) focusOn(pageText)
    else if (active === pageText || active === $("shut")) focusOn($("read"))
  }

  /** Whether a book lies open in front of the shelf (it still does while it shuts). */
  let lying = false
  function setLying(open) {
    if (open === lying) return
    lying = open
    document.body.classList.toggle("has-book", open)
  }

  /**
   * Say where in the open book the reader is, and what can be turned.
   * page: counted from 0; single: one page shown at a time; dir: 1 for a Hebrew
   * binding, whose pages run right to left, -1 for an English one; pages: what
   * each page says; ready: the book lies open and can be turned.
   */
  function setPages({ page, count: total, single, dir, pages, ready }) {
    const signature = [current, page, total, single, dir, ready].join("|")
    if (signature === pagesShown) return
    pagesShown = signature
    const spread = Math.floor((page + 1) / 2)
    const shown = (single ? [page] : [spread * 2 - 1, spread * 2]).filter(
      (index) => index >= 0 && index < total,
    )
    const numbers = shown.map((index) => index + 1).join("\u2013")
    $("count").innerHTML =
      `<span class="bar__long">Page${shown.length > 1 ? "s" : ""} ${numbers} of ${total}</span>` +
      `<span class="bar__short" aria-hidden="true">${numbers} / ${total}</span>`

    // The arrows point the way the page moves: in a Hebrew book the next page is
    // the one to the left.
    const atStart = single ? page <= 0 : spread <= 0
    const atEnd = single ? page >= total - 1 : spread >= total / 2
    const leftIsNext = dir > 0
    turners[0].setAttribute("aria-label", leftIsNext ? "Next page" : "Previous page")
    turners[1].setAttribute("aria-label", leftIsNext ? "Previous page" : "Next page")
    const stopped = [leftIsNext ? atEnd : atStart, leftIsNext ? atStart : atEnd]
    turners.forEach((button, i) => {
      if (!ready || stopped[i]) button.setAttribute("aria-disabled", "true")
      else button.removeAttribute("aria-disabled")
    })

    // The pages are drawn, not written into the document: say them for anyone who
    // is not looking at the drawing.
    pageText.textContent = ready
      ? shown
          .map((index) => pages[index])
          .filter((entry) => entry && entry.kind !== "blank")
          .map((entry) => `Page ${entry.number}. ${entry.text}`)
          .join(" ")
      : ""
  }

  /* ---- index ---- */

  const indexList = $("index-list")
  const search = $("search")
  const searchCount = $("search-count")
  {
    let html = ""
    let rebbeNow = null
    let sectionNow = null
    books.forEach((book, index) => {
      const rebbe = rebbeOf(book)
      if (rebbe.n !== rebbeNow) {
        if (rebbeNow !== null) html += "</div></section>"
        rebbeNow = rebbe.n
        sectionNow = null
        html += `<section class="group"><header class="group__head"><span class="group__letter" lang="he">${ORDINALS[rebbe.n] ?? ""}</span><h3 class="group__name">${esc(rebbe.name)}</h3><span class="tag">${esc(rebbe.fullName)} \u00B7 ${esc(rebbe.life)}</span></header><div>`
      }
      const section = plain(book.section)
      if (section && section !== sectionNow) {
        sectionNow = section
        html += `<p class="tag group__section">${esc(section)}</p>`
      }
      const status = book.english?.status
      html += `<a class="entry" href="#${esc(book.slug)}" data-index="${index}"><span><span class="entry__title">${esc(book.title)}</span>${
        book.gloss && fold(book.gloss) !== fold(book.title)
          ? `<span class="entry__gloss">${esc(book.gloss)}</span>`
          : ""
      }</span><span class="entry__hebrew" lang="he" dir="rtl">${esc(book.hebrew || "")}</span>${
        ENGLISH_SHORT[status]
          ? `<span class="pill pill--${esc(status)}">${ENGLISH_SHORT[status]}</span>`
          : "<span></span>"
      }</a>`
    })
    if (rebbeNow !== null) html += "</div></section>"
    indexList.innerHTML = html + '<p class="empty" id="index-empty" hidden></p>'
  }
  const entries = [...indexList.querySelectorAll(".entry")]
  const haystacks = books.map((book) => {
    const rebbe = rebbeOf(book)
    return fold(
      [
        book.title,
        book.fullTitle,
        book.hebrew,
        book.hebrewFull,
        book.gloss,
        plain(book.section),
        plain(book.type),
        book.genre,
        rebbe.name,
        rebbe.fullName,
        rebbe.hebrewName,
        ENGLISH_SHORT[book.english?.status],
      ].join(" "),
    )
  })

  function filterIndex() {
    const words = fold(search.value).split(" ").filter(Boolean)
    let matches = 0
    entries.forEach((entry, i) => {
      const hit = words.every((word) => haystacks[i].includes(word))
      entry.hidden = !hit
      if (hit) matches++
    })
    // A heading stays only while something under it does.
    for (const label of indexList.querySelectorAll(".group__section")) {
      let sibling = label.nextElementSibling
      let any = false
      while (sibling && sibling.classList.contains("entry")) {
        if (!sibling.hidden) any = true
        sibling = sibling.nextElementSibling
      }
      label.hidden = !any
    }
    for (const group of indexList.querySelectorAll(".group")) {
      group.hidden = !group.querySelector(".entry:not([hidden])")
    }
    searchCount.textContent = words.length
      ? `${matches} of ${count} works`
      : `${count} works \u00B7 ${rebbes.length} Rebbes`
    const empty = $("index-empty")
    empty.hidden = matches > 0
    if (!matches)
      empty.textContent = `Nothing on the shelf matches \u201C${search.value.trim()}\u201D.`
  }
  search.addEventListener("input", filterIndex)
  filterIndex()

  /* ---- about ---- */

  $("about-count").textContent = `${count}`
  {
    const outside = /^https?:\/\//i.test(catalogBase)
      ? ' target="_blank" rel="noopener noreferrer"'
      : ""
    const link = (page, label) =>
      `<li><a href="${esc(catalogBase + page)}"${outside}><span>${label}</span><span class="key">Catalog [\u2192]</span></a></li>`
    $("about-links").innerHTML =
      link("", "The written catalog, Rebbe by Rebbe") +
      link("dynasty-overview", "The dynasty, a timeline, and the kinds of Chabad writing") +
      link("digital-sources-guide", "A guide to every digital library")
    $("about-rebbes").innerHTML = rebbes
      .map((rebbe) => {
        const works = books.filter((book) => book.rebbe === rebbe.n).length
        return `<li><button type="button" data-rebbe="${rebbe.n}"><span class="rebbes__letter" lang="he">${ORDINALS[rebbe.n] ?? ""}</span><span class="rebbes__name">${esc(rebbe.name)}<small>${esc(rebbe.fullName)} \u00B7 ${esc(rebbe.life)}</small></span><span class="rebbes__works">${esc(rebbe.headline || "")}</span><span class="key">${works} ${works === 1 ? "work" : "works"} [\u2192]</span></button></li>`
      })
      .join("")
    $("about-rebbes").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-rebbe]")
      if (button) on.rebbe(Number(button.dataset.rebbe))
    })
  }

  /* ---- sheets ---- */

  let openSheet = null
  let opener = null
  function setSheet(name) {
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
    if (name === "index" && matchMedia("(hover: hover)").matches) {
      focusOn(search)
      search.select()
    } else if (name) {
      focusOn(sheets[name].querySelector("[data-close]"))
    } else if (opener?.isConnected) {
      focusOn(opener)
      opener = null
    }
  }

  function notice(text) {
    const element = $("notice")
    element.hidden = !text
    element.innerHTML = text || ""
  }

  return {
    measure,
    /** How far down the page the ribbon's titles reach, in pixels (descenders aside). */
    titleLine: () =>
      ribbon.getBoundingClientRect().top + parseFloat(getComputedStyle(ribbon).fontSize),
    setCurrent,
    renderDetail,
    setDetail,
    setReading,
    setLying,
    setPages,
    /** How much of the window an open book may not use, top and bottom, in pixels. */
    readingRoom: () => ({
      top: document.querySelector(".mast__row").getBoundingClientRect().bottom + 12,
      bottom: window.innerHeight - $("bar").getBoundingClientRect().top + 6,
    }),
    setSheet,
    notice,
    focusSearch: () => search.focus({ preventScroll: true }),
    /** Per frame: slide the ribbon and colour the page for a shelf position. */
    frame(dt, position) {
      placeRibbon(position)
      paintTheme(dt, position)
    },
  }
}
