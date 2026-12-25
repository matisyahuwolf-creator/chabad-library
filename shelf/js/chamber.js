// The page round a secret door and the room behind it: the line that says a case is a door, the
// clues to its three books, the way from idea to idea, what is said of each, and what the Rebbe
// answered whoever asked him. Ordinary DOM, as in ui.js. What happens when is in secrets.js.
import { KEYHOLE, focusOn } from "./ui.js"
import { COMPACT, LOW, escapeHtml as esc, keepWhole, theRebbe as the } from "./util.js"

const $ = (id) => document.getElementById(id)
const LIBRARY = "https://chabadlibrary.org/books/"
const SAID = 3600 // milliseconds a word about the last book pulled stays
const TABLE = 5 // the last place in a room: before his table
const ORDINAL = ["first", "second", "third"]

/** Our own texts, with *words in italics*. */
const rich = (text) => keepWhole(esc(text).replace(/\*([^*]+)\*/g, "<i>$1</i>"))
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)

/** "ch. 3", "p. 129" and "10 Shevat 5711" are not divided where a line ends. */
const together = (source) =>
  source
    .replace(/\b(ch\.|vol\.|pp?\.|letter|maamar) (?=\d)/g, "$1\u00A0")
    .replace(/\b(\d{1,2}) ((?:Menachem )?[A-Z]\w+)(?: (?=5\d{3}|I))?/g, (all) =>
      all.replace(/ /g, "\u00A0"),
    )

/** Where a text was printed, with a link to its page. A few run over two. */
function sourceOf({ source, page }) {
  const pages = [].concat(page)
  const link = (id, label) =>
    `<a href="${LIBRARY}${id}" target="_blank" rel="noopener noreferrer">${label} \u2197</a>`
  const links =
    pages.length > 1
      ? pages.map((id, i) => link(id, `the ${ORDINAL[i]} page`)).join(" and ")
      : link(pages[0], "See it in the original")
  return `<span class="source"><span>${esc(together(source))}</span><span class="nowrap">${pages.length > 1 ? "In the original: " : ""}${links}</span></span>`
}

export function createChamber({ rooms, saying, rebbes, titleOf, on }) {
  const { body } = document
  const compact = matchMedia(COMPACT)
  const low = matchMedia(LOW)
  const touch = matchMedia("(hover: none)")
  const way = $("way")
  const seek = $("seek")
  const ways = $("ways")
  const thought = $("thought")
  const thoughtBody = $("thought-body")
  const attempt = $("try")
  const ghost = $("ghost")
  const seen = new Set() // the ideas that were looked at, to be marked

  /* ---- a case that is a door ---- */

  let wayNow = ""
  /** What is said of the case one stands before: { say, act, strong }, or null for nothing. */
  function setWay(next) {
    const key = next ? [next.say, next.act, next.strong].join("|") : ""
    if (key === wayNow) return
    wayNow = key
    way.classList.toggle("is-shown", Boolean(next))
    body.classList.toggle("is-before", Boolean(next))
    way.inert = !next
    if (!next) return
    way.classList.toggle("way--strong", Boolean(next.strong))
    way.disabled = !next.act
    way.innerHTML = `<span class="way__fold"><span class="way__row">${KEYHOLE}<span class="way__say">${esc(next.say)}</span>${
      next.act ? `<span class="way__do">${esc(next.act)}</span>` : ""
    }</span></span>`
  }
  way.inert = true
  way.addEventListener("click", () => on.way())

  /* ---- the three books ---- */

  const marks = [...$("seek-marks").children]
  const clueLine = $("seek-clue")
  const bookLine = $("seek-book")
  let clueNow = ""
  let bookNow = ""
  let word = { text: "", till: 0, count: 0, about: "" }

  /**
   * The search for the way in: `found` says of each of the three books whether it was found,
   * `clue` is the one that is asked about, `help` one more hint at it, `chosen` the book that is
   * pointed at. Null puts it away.
   */
  function setSeek(next) {
    const shown = Boolean(next)
    if (body.classList.contains("is-seeking") !== shown) {
      const held = seek.contains(document.activeElement)
      body.classList.toggle("is-seeking", shown)
      seek.inert = !shown
      if (!shown) {
        clueNow = bookNow = ""
        word.till = 0
        if (held) focusOn(way)
        return
      }
      focusOn($("seek-title"))
    }
    if (!next) return
    const count = next.found.filter(Boolean).length
    marks.forEach((mark, i) => mark.classList.toggle("is-found", i < count))
    $("seek-count").textContent = `${count} of ${marks.length} found`
    const clue = `${next.clue.clue}|${next.help}`
    if (clue !== clueNow) {
      clueNow = clue
      clueLine.innerHTML = `<span>${rich(next.clue.clue)}${
        next.help ? ` <i>${esc(next.help)}</i>` : ""
      }</span>`
    }
    $("seek-more").hidden = count >= marks.length - 1
    const { chosen } = next
    // What was said of one book gives way as soon as another is pointed at.
    word.about ??= chosen?.id ?? ""
    if (chosen && chosen.id !== word.about) word.till = 0
    const talks = performance.now() < word.till
    const line = talks ? `say ${word.count}` : (chosen?.id ?? "none")
    if (line === bookNow) return
    bookNow = line
    $("seek-pull").disabled = !chosen
    if (talks) bookLine.innerHTML = `<p class="seek__word">${esc(word.text)}</p>`
    else if (chosen) {
      const { title, line: under } = titleOf(chosen)
      bookLine.innerHTML = `<p class="card__title">${esc(title)}</p>${
        under ? `<p class="card__line">${under}</p>` : ""
      }`
    } else {
      bookLine.innerHTML = `<p class="card__line">${
        touch.matches
          ? "Tap a book to see its name. Tap it again to pull it."
          : "Point at a book to see its name. Click to pull it."
      }</p>`
    }
  }

  /** Say what came of pulling a book: for whoever looks, and for whoever listens. */
  function say(text) {
    word = { text, till: performance.now() + SAID, count: word.count + 1, about: null }
    $("say").textContent = text
  }

  $("seek-pull").addEventListener("click", () => on.pull())
  $("seek-more").addEventListener("click", () => on.more())
  $("seek-open").addEventListener("click", () => on.help())
  $("seek-leave").addEventListener("click", () => on.leaveOff())

  /* ---- the room, and its five places ---- */

  let roomNow = -1
  const list = $("ways-list")
  function setRoom(side) {
    if (side === roomNow) return
    roomNow = side
    if (side < 0) return
    const { title, ideas } = rooms[side]
    const rebbe = rebbes[side]
    $("ways-title").textContent = title
    $("ways-of").innerHTML = `The secret room of ${esc(the(rebbe))}`
    const place = (spot, hebrew, name) =>
      `<li><button type="button" data-spot="${spot}"><span class="ways__hebrew" lang="he" dir="rtl">${esc(hebrew)}</span><span class="ways__name">${esc(name)}</span></button></li>`
    list.innerHTML =
      ideas.map((idea, i) => place(i + 1, idea.hebrew, idea.title)).join("") +
      place(TABLE, "\u05D9\u05D7\u05D9\u05D3\u05D5\u05EA", `Meet ${the(rebbe)}`)
    list.scrollLeft = 0
    markSeen()
  }
  function markSeen() {
    for (const button of list.querySelectorAll("button")) {
      button.classList.toggle("is-seen", seen.has(`${roomNow}-${button.dataset.spot}`))
    }
  }
  list.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-spot]")
    if (button) on.spot(Number(button.dataset.spot))
  })
  $("ways-out").addEventListener("click", () => on.out())

  /**
   * Where one is: `inside` a room or on the way into it, free to look round in it (`roaming`),
   * or before one of its places (`thinking`).
   */
  function setPlace({ inside, roaming, thinking }) {
    const has = (name) => body.classList.contains(name)
    if (has("is-inside") !== inside) body.classList.toggle("is-inside", inside)
    if (has("is-roaming") !== roaming) {
      body.classList.toggle("is-roaming", roaming)
      ways.inert = !roaming
      if (roaming) {
        const last = list.querySelector(`[data-spot="${lastSpot}"]`)
        focusOn(last && thought.contains(document.activeElement) ? last : $("ways-title"))
      }
    }
    if (has("is-thinking") !== thinking) {
      const within = thought.contains(document.activeElement)
      body.classList.toggle("is-thinking", thinking)
      thought.inert = !thinking
      if (!thinking && within) document.activeElement.blur?.()
    }
  }

  /* ---- what is said ---- */

  let thoughtNow = ""
  let lastSpot = 0

  const quoteOf = ({ he, en, source, page }) => `<figure class="quote">
      <blockquote lang="he" dir="rtl">${esc(he)}</blockquote>
      <blockquote class="quote__en">${rich(en)}</blockquote>
      <figcaption>${sourceOf({ source, page })}</figcaption>
    </figure>`

  function ideaOf(side, k) {
    const { title, ideas } = rooms[side]
    const idea = ideas[k]
    return `
      <p class="caps">${esc(title)} \u00B7 ${k + 1} of ${ideas.length}</p>
      <p class="book__hebrew thought__hebrew" lang="he" dir="rtl">${esc(idea.hebrew)}</p>
      <p class="thought__said">${esc(idea.said)}</p>
      <h2 class="book__title" id="thought-title" tabindex="-1">${rich(idea.title)}</h2>
      <div class="prose prose--lead"><p>${rich(idea.text)}</p></div>
      ${quoteOf(idea.quote)}
      ${
        idea.also
          ? `<p class="thought__also">Also: <span lang="he" dir="rtl">${esc(idea.also.he)}</span> ${sourceOf(idea.also)}</p>`
          : ""
      }
      ${
        idea.book
          ? `<ul class="rows"><li><button type="button" data-book="${esc(idea.book)}"><span>${esc(titleOf(idea.book).title)}</span><span>Take the book in hand \u2192</span></button></li></ul>`
          : ""
      }`
  }

  const answersOf = (side) => {
    const { meeting, closing } = rooms[side]
    return closing ? [...meeting, closing] : meeting
  }
  const headOf = (answer) => (answer.ask ? `\u201C${rich(answer.ask)}\u201D` : rich(answer.topic))

  function meetingOf(side) {
    const rebbe = rebbes[side]
    const who = the(rebbe)
    const questions = answersOf(side)
      .map(
        (answer, i) =>
          `<li><button type="button" data-ask="${i}"><span>${headOf(answer)}</span><span aria-hidden="true">\u2192</span></button></li>`,
      )
      .join("")
    return `
      <p class="caps">${esc(rooms[side].title)}</p>
      <h2 class="book__title" id="thought-title" tabindex="-1">Meet ${esc(who)}</h2>
      <p class="book__hebrew" lang="he" dir="rtl">${esc(rebbe.hebrewName)}</p>
      <p class="book__by">${esc(rebbe.fullName)}, <span class="nowrap">${esc(rebbe.life)}</span></p>
      <div class="prose prose--lead"><p>${esc(capital(who))} received people one at a time, each alone with him in his room. It is called <i>yechidus</i>. Chassidim of old explained the word as three things: made clear, set in place, made one. One came to see where one stood, settled how to serve <span class="nowrap">G-d</span> from then on, and gave oneself over to it whole.</p></div>
      <p class="thought__also">${sourceOf({ source: "HaYom Yom, 10 Elul", page: 3701350151 })}</p>
      <section><h3 class="caps">Hear his answer</h3><ul class="rows">${questions}</ul></section>
      <section>${quoteOf(saying)}
        <p class="thought__note">So only his own recorded words are given here, each with the page it is printed on. The translations are ours. Nothing is made up, and nobody speaks for him.</p>
      </section>`
  }

  function answerOf(side, k) {
    const answer = answersOf(side)[k]
    return `
      <p class="caps">${esc(capital(the(rebbes[side])))}</p>
      <h2 class="book__title thought__ask" id="thought-title" tabindex="-1">${headOf(answer)}</h2>
      <p class="thought__who">${rich(answer.who)}</p>
      <blockquote class="thought__answer">${rich(answer.en)}</blockquote>
      <figure class="quote quote--small">
        <blockquote lang="he" dir="rtl">${esc(answer.he)}</blockquote>
        <figcaption>${sourceOf(answer)}</figcaption>
      </figure>`
  }

  /** `spot` is 1 to 4 for an idea, or 5 for the table, and `ask` which answer is heard. */
  function setThought({ side, spot, ask = -1 }, { focus = true } = {}) {
    const key = `${side}-${spot}-${ask}`
    if (key === thoughtNow) return
    const moved = thoughtNow !== ""
    thoughtNow = key
    lastSpot = spot
    seen.add(`${side}-${spot}`)
    markSeen()
    const { ideas } = rooms[side]
    const meets = spot === TABLE
    thoughtBody.innerHTML = meets
      ? ask < 0
        ? meetingOf(side)
        : answerOf(side, ask)
      : ideaOf(side, spot - 1)
    // The words come in afresh whenever they are others.
    thoughtBody.classList.remove("is-fresh")
    if (moved) {
      void thoughtBody.offsetWidth
      thoughtBody.classList.add("is-fresh")
    }
    const [before, after, back] = [$("thought-before"), $("thought-after"), $("thought-back")]
    const count = answersOf(side).length
    before.disabled = meets ? ask === 0 : spot === 1
    before.setAttribute(
      "aria-label",
      meets
        ? ask < 0
          ? "Back to the last idea"
          : "The answer before this"
        : "The idea before this",
    )
    after.hidden = meets && ask < 0
    after.disabled = meets && ask === count - 1
    after.textContent = meets ? "Another" : spot < ideas.length ? "Next idea" : "Meet him"
    back.textContent = meets && ask >= 0 ? "All answers" : "Step back"
    thought.scrollTop = 0
    if (focus) focusOn($("thought-title"))
  }
  /** The panel has closed: whatever comes next in it comes with it. */
  function forget() {
    thoughtNow = ""
  }

  $("thought-before").addEventListener("click", () => on.before())
  $("thought-after").addEventListener("click", () => on.after())
  $("thought-back").addEventListener("click", () => on.back())
  thoughtBody.addEventListener("click", (event) => {
    const button = event.target.closest("[data-ask], [data-book]")
    if (!button) return
    if (button.dataset.book) on.book(button.dataset.book)
    else on.ask(Number(button.dataset.ask))
  })

  /* ---- what there is to do ---- */

  let tryNow = ""
  /** What to do with the letters, and an offer to show it. Null puts it away. */
  function setTry(hint) {
    const key = hint ?? ""
    if (key === tryNow) return
    tryNow = key
    attempt.classList.toggle("is-shown", Boolean(hint))
    attempt.inert = !hint
    if (hint) $("try-hint").textContent = hint
  }
  $("try-show").addEventListener("click", () => on.show())

  /** The hand of light that shows it, at a place in the window, or null. */
  function setGhost(place, down = false) {
    ghost.classList.toggle("is-shown", Boolean(place))
    ghost.classList.toggle("is-down", Boolean(place) && down)
    if (!place) return
    ghost.style.transform = `translate3d(${place[0].toFixed(1)}px, ${place[1].toFixed(1)}px, 0)`
  }

  /**
   * The part of the window in which a place of the room is seen, as shares of it: 0 for
   * whoever has just come in, 1 to 4 for its ideas, 5 for the table.
   */
  function room(spot) {
    const [wide, high] = [innerWidth, innerHeight]
    const top = ($("top").offsetHeight - 6) / high
    if (!spot) return { top, bottom: Math.max(0.5, 1 - (ways.offsetHeight + 8) / high) }
    const foot = spot === TABLE ? 10 : attempt.offsetHeight + (compact.matches ? 8 : 18)
    if (compact.matches) {
      const share = thought.querySelector(".book__window").offsetHeight / high
      return { top, bottom: share - foot / high }
    }
    return {
      left: 0,
      right: (wide - thought.offsetWidth + (low.matches ? 40 : 70)) / wide,
      top,
      bottom: 1 - foot / high,
    }
  }

  /* ---- where no room can be drawn ---- */

  /** All there is in a room, as one page to read. */
  function plain(side) {
    const { ideas } = rooms[side]
    const part = (html) =>
      `<section>${html.replace(' id="thought-title" tabindex="-1"', "").replace("<h2 ", "<h3 ").replace("</h2>", "</h3>")}</section>`
    thoughtBody.innerHTML = `
      <p class="caps">The secret room of ${esc(the(rebbes[side]))}</p>
      <h2 class="book__title" id="thought-title" tabindex="-1">${esc(rooms[side].title)}</h2>
      ${ideas.map((idea, k) => part(ideaOf(side, k))).join("")}
      ${part(meetingOf(side).replace(/<section><h3 class="caps">Hear his answer.*?<\/section>/s, ""))}
      ${answersOf(side)
        .map((answer, k) => part(answerOf(side, k)))
        .join("")}`
    thoughtNow = "plain"
    $("thought-before").hidden = $("thought-after").hidden = true
    $("thought-back").textContent = "Back to the index"
    setPlace({ inside: true, roaming: false, thinking: true })
    thought.scrollTop = 0
    focusOn($("thought-title"))
  }

  /** Away with it again. */
  function leave() {
    setPlace({ inside: false, roaming: false, thinking: false })
  }

  return {
    leave,
    setWay,
    setSeek,
    say,
    setRoom,
    setPlace,
    setThought,
    forget,
    setTry,
    setGhost,
    room,
    plain,
    answers: (side) => answersOf(side),
  }
}
