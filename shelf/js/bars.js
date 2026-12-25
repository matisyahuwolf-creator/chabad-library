// What stands round an open book: its title and tools above, the place in it below, and at
// the side the list of its chapters or of the words that were looked for.

import { SIZES } from "./reading.js"
import { focusOn } from "./ui.js"
import { LOW, escapeHtml as esc } from "./util.js"

const $ = (id) => document.getElementById(id)
const PATIENCE = 0.5 // seconds before a wait is spoken of
const MANY = 260 // lines of contents beyond which only the chapter at hand is unfolded
const MOST = 300 // places a search lists
const SLICE = 7 // milliseconds a search may take at a time
const NAMES = ["Small", "Medium", "Large", "Largest"]
const LINGER = 2.8 // seconds until the bars leave a low window to the book
const TOLD = 4600 // milliseconds the reader is told how to have them back

// While Claude's question lies over the page, and after it was closed without an answer.
const ASKING = {
  say: "Claude asks first whether this page may read from your Google Drive.",
  retry: true,
}

export function createBars({ reading, on }) {
  const { body } = document
  const read = $("read")
  const slider = $("read-slider")
  const chapter = $("read-chapter")
  const pageLine = $("read-page")
  const note = $("read-note")
  const pageText = $("page-text")
  const turners = [$("turn-left"), $("turn-right")]
  const panel = $("panel")
  const list = $("panel-list")
  const find = $("find")
  const findCount = $("find-count")
  const tools = { contents: $("tool-contents"), search: $("tool-search") }
  const sizes = $("sizes")

  let shown = "" // what the bars were last written for
  let titled = null
  let sliding = false // whether the reader has hold of the slider
  let patience = 0
  let noted = ""
  let spoken = ""
  let speakIn = -1
  let kind = null // which list is open: "contents", "search" or none
  let lines = [] // what each line of the list stands for
  let listed = ""
  let listAge = 0
  const low = matchMedia(LOW)
  let away = false // whether the bars have been put away
  let lain = 0 // seconds the book has lain open
  let told = false

  /* ---- the bars ---- */

  $("shut").addEventListener("click", () => on.shut())
  turners.forEach((button, i) => {
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-disabled") !== "true") on.turn(i ? -dir : dir)
    })
  })
  let dir = 1

  slider.addEventListener("input", () => {
    sliding = true
    const page = Number(slider.value)
    fill(page)
    const { number, section } = reading.about(page)
    chapter.textContent = section
    pageLine.textContent = number ? `Page ${number}` : ""
  })
  slider.addEventListener("change", () => {
    sliding = false
    shown = ""
    on.jump(Number(slider.value))
  })
  const fill = (page) => {
    const most = Number(slider.max) || 1
    slider.style.setProperty("--done", `${((page / most) * 100).toFixed(2)}%`)
  }

  function setReading(open, { focus = true } = {}) {
    if (body.classList.contains("is-reading") === open) return
    const within = read.contains(document.activeElement)
    body.classList.toggle("is-reading", open)
    read.inert = !open
    shown = noted = spoken = ""
    titled = null
    patience = 0
    sliding = false
    setAway(false)
    lain = 0
    if (!open) {
      setPanel(null)
      setSizes(false)
      find.value = ""
      hits = []
      pageText.textContent = ""
      note.hidden = true
      if (within) document.activeElement.blur?.()
    } else if (focus) {
      // The keyboard goes to the pages, where Space and the arrows turn them. Left on a
      // button, Space would press the button.
      focusOn(pageText)
    }
  }

  /** Put the bars away, so that nothing is seen but the book, or bring them back. */
  function setAway(next) {
    if (next === away) return
    away = next
    body.classList.toggle("is-quiet", away)
    if (!away) return
    setPanel(null)
    setSizes(false)
    if (told) return
    told = true
    const hint = $("read-hint")
    const press = matchMedia("(hover: none)").matches ? "Tap" : "Click"
    hint.textContent = `${press} the middle of the page for the controls.`
    hint.classList.add("is-shown")
    setTimeout(() => hint.classList.remove("is-shown"), TOLD)
  }

  /** In a low window there is no room for both: the bars go once they are not in use. */
  function giveWay() {
    const used = kind || !sizes.hidden || sliding || read.querySelector(".read__bars:focus-within")
    if (low.matches && !used) setAway(true)
  }

  /** Write down where in the book the reader is. Called every frame. */
  function update(dt) {
    const view = reading.view()
    if (!view) return
    if (view.ready && lain < LINGER) {
      lain += dt
      if (lain >= LINGER) giveWay()
    }
    say(dt)
    wait(dt, view)
    refreshList(dt)
    if (view.signature === shown) return
    shown = view.signature
    dir = view.dir
    if (titled !== reading.copy) {
      titled = reading.copy
      const { book, volume } = titled
      $("read-title").innerHTML =
        esc(book.title) + (volume?.name ? ` <i>\u00B7</i> ${esc(volume.name)}` : "")
      $("read-tools").hidden = !volume
      slider.dir = dir > 0 ? "rtl" : "ltr"
      sizes.innerHTML = SIZES.map(
        (size, i) =>
          `<button type="button" data-size="${size}" aria-label="${NAMES[i]}" style="font-size:${15 + i * 5}px">A</button>`,
      ).join("")
    }
    for (const button of sizes.children) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.size) === reading.size))
    }

    if (!sliding) {
      // Where two pages show, the slider goes by twos, and rests on the second of them.
      const spread = Math.floor((view.page + 1) / 2)
      slider.step = view.single ? "1" : "2"
      slider.max = String(Math.max(1, view.single ? view.count - 1 : view.count))
      slider.value = String(view.single ? view.page : spread * 2)
      fill(Number(slider.value))
      const { numbers, total, share } = view
      const which = numbers.length
        ? `${numbers.length > 1 ? numbers.join("\u2013") : numbers[0]}`
        : ""
      const percent = `${Math.round(share * 100)}%`
      chapter.textContent = view.section || reading.copy.book.title
      pageLine.textContent = !which
        ? ""
        : total
          ? `${which} of ${total.toLocaleString("en")}`
          : `${which} \u00B7 ${percent}`
      slider.setAttribute(
        "aria-valuetext",
        [view.section, which && `page ${which}`, percent].filter(Boolean).join(", "),
      )
    }

    // The arrows point the way the page moves: in a Hebrew book the next page is the one to
    // the left.
    const leftIsNext = dir > 0
    turners[0].setAttribute("aria-label", leftIsNext ? "Next page" : "Previous page")
    turners[1].setAttribute("aria-label", leftIsNext ? "Previous page" : "Next page")
    const stopped = leftIsNext ? [view.end, view.start] : [view.start, view.end]
    turners.forEach((button, i) => {
      // One that is stopped stays in the tab order, so that the keyboard keeps its place.
      if (!view.ready || stopped[i]) button.setAttribute("aria-disabled", "true")
      else button.removeAttribute("aria-disabled")
    })
    if (view.ready) speakIn = 0.3
  }

  /** The pages are drawn, not written: say them for anyone who is not looking at them. */
  function say(dt) {
    if (speakIn < 0) return
    speakIn -= dt
    if (speakIn > 0) return
    speakIn = -1
    const words = reading.words()
    if (words === spoken) return
    spoken = words
    pageText.textContent = words
  }

  /** What there is to say while the words are on their way, or do not come. */
  function wait(dt, { waiting, asking, problem }) {
    patience = waiting ? patience + dt : 0
    const late = patience > PATIENCE
    const trouble = problem ?? (late && asking ? ASKING : null)
    const signature = trouble ? trouble.say : late ? "wait" : ""
    if (signature === noted) return
    noted = signature
    note.hidden = !signature
    note.classList.toggle("is-waiting", signature === "wait")
    if (!signature) return
    if (!trouble) {
      note.textContent = "The text is on its way\u2026"
      return
    }
    const { say, link, retry, refused } = trouble
    const act = refused ? "Switch it on" : trouble === ASKING ? "Ask again" : "Try again"
    note.innerHTML = `<p>${esc(say)}</p><div class="read__acts">${
      retry ? `<button class="plate" type="button" data-retry>${act}</button>` : ""
    }${
      link
        ? `<a class="plate plate--quiet" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open the file</a>`
        : ""
    }</div>`
  }
  note.addEventListener("click", (event) => {
    if (event.target.closest("[data-retry]")) on.retry()
  })

  /* ---- the size of the type ---- */

  function setSizes(open) {
    sizes.hidden = !open
    $("tool-size").setAttribute("aria-expanded", String(open))
  }
  $("tool-size").addEventListener("click", () => {
    setPanel(null)
    setSizes(sizes.hidden)
    on.press()
  })
  sizes.addEventListener("click", (event) => {
    const button = event.target.closest("[data-size]")
    if (button) on.size(Number(button.dataset.size))
  })

  /* ---- the list at the side ---- */

  function setPanel(next) {
    if (next === kind) return
    const within = panel.contains(document.activeElement)
    const was = kind
    kind = next
    for (const [name, button] of Object.entries(tools)) {
      button.setAttribute("aria-expanded", String(name === kind))
    }
    panel.classList.toggle("is-open", Boolean(kind))
    panel.inert = !kind
    if (!kind) {
      if (within) focusOn(tools[was])
      return
    }
    setSizes(false)
    $("panel-title").textContent = kind === "contents" ? "Contents" : "Search in this book"
    $("panel-search").hidden = kind !== "search"
    listed = ""
    list.scrollTop = 0
    if (kind === "contents") {
      fillContents()
      list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "center" })
      focusOn(list.querySelector('[aria-current="true"]') ?? $("panel-close"))
    } else {
      fillHits()
      focusOn(find)
      find.select()
    }
  }
  for (const [name, button] of Object.entries(tools)) {
    button.addEventListener("click", () => {
      setPanel(kind === name ? null : name)
      on.press()
    })
  }
  $("panel-close").addEventListener("click", () => setPanel(null))

  list.addEventListener("click", (event) => {
    const button = event.target.closest("[data-line]")
    if (!button) return
    const line = lines[Number(button.dataset.line)]
    setPanel(null)
    focusOn(pageText)
    if (line.match !== undefined) on.show(line)
    else if (line.index !== undefined) on.jump(line.index)
    else on.goTo(line.place)
  })

  /** As chapters come in and are set, the list fills with their pages. */
  function refreshList(dt) {
    if (!kind) return
    listAge += dt
    if (listAge < 0.6) return
    listAge = 0
    if (kind === "contents") fillContents()
    else if (reading.gathered.have !== searchedIn) look()
  }

  function fillContents() {
    const outline = reading.outline()
    const here = reading.sectionNow
    const signature = `${reading.text?.version}|${here}|${outline.length}`
    if (signature === listed) return
    listed = signature
    const all = outline.reduce((sum, chapterLine) => sum + 1 + chapterLine.heads.length, 0)
    lines = []
    const line = (entry, look, current) => {
      lines.push(entry)
      const { title, note: about, page, missing, waiting } = entry
      const at = page || (missing ? "\u2013" : waiting ? "\u2026" : "")
      return `<button class="line${look}" type="button" data-line="${lines.length - 1}"${
        current ? ' aria-current="true"' : ""
      }><span>${esc(title)}${about ? `<small>${esc(about)}</small>` : ""}</span><span>${at}</span></button>`
    }
    const top = list.scrollTop
    list.innerHTML = outline
      .map((entry) => {
        const current = entry.id !== undefined && entry.id === here
        const heads = all <= MANY || current ? entry.heads : []
        return (
          line(entry, entry.gate ? " line--gate" : "", current) +
          heads.map((head) => line(head, " line--head", false)).join("")
        )
      })
      .join("")
    list.scrollTop = top
  }

  /* ---- looking for words ---- */

  let hits = []
  let searching = 0 // goes up with every new search, so that an older one stops
  let searchedIn = -1
  let searched = ""
  let typing = 0

  find.addEventListener("input", () => {
    clearTimeout(typing)
    typing = setTimeout(look, 220)
  })
  find.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault()
      clearTimeout(typing)
      look()
    }
  })

  function look() {
    const query = find.value.trim()
    const run = ++searching
    if (query !== searched) list.scrollTop = 0
    searched = query
    searchedIn = reading.gathered.have
    if (query.length < 2 || !reading.text) {
      hits = []
      fillHits()
      return
    }
    const finder = reading.text.search(query, MOST)
    const step = () => {
      if (run !== searching || kind !== "search") return
      const until = performance.now() + SLICE
      let state
      do state = finder.next()
      while (!state.done && performance.now() < until)
      hits = state.value ?? []
      if (state.done) fillHits(true)
      else setTimeout(step, 0)
    }
    step()
  }

  function fillHits(done = hits.length > 0) {
    const query = find.value.trim()
    lines = hits
    const { have, parts } = reading.gathered
    const still = have < parts ? ` in the ${have} of ${parts} parts that are here so far` : ""
    findCount.textContent =
      query.length < 2 || !done
        ? ""
        : hits.length >= MOST
          ? `The first ${MOST} places${still}`
          : `${hits.length || "No"} ${hits.length === 1 ? "place" : "places"}${still}`
    const top = list.scrollTop
    list.innerHTML = hits.length
      ? hits
          .map(
            (hit, i) =>
              `<button class="line line--hit" type="button" data-line="${i}"><small>${esc(hit.title)}</small>${hit.before.length >= 60 ? "\u2026" : ""}${esc(hit.before)}<mark>${esc(hit.match)}</mark>${esc(hit.after)}\u2026</button>`,
          )
          .join("")
      : `<p class="panel__empty">${
          query.length > 1 && done
            ? `\u201C${esc(query)}\u201D is not in the text${still}.`
            : "Type a word, or a few words as they stand together."
        }</p>`
    list.scrollTop = top
  }

  return {
    setReading,
    update,
    /** Close what is open over the book. Returns false if nothing was. */
    fold() {
      if (!sizes.hidden) {
        setSizes(false)
        focusOn($("tool-size"))
        return true
      }
      if (!kind) return false
      setPanel(null)
      return true
    },
    openPanel: setPanel,
    giveWay,
    /** Away with the bars, or back with them. */
    hush: () => setAway(!away),
    /** How much of the window the bars take, above and below, in pixels. */
    room: () =>
      low.matches
        ? { top: 6, bottom: 6 }
        : {
            top: document.querySelector(".read__top").offsetHeight + 8,
            bottom: document.querySelector(".read__foot").offsetHeight + 8,
          },
  }
}
