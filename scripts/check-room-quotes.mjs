/**
 * Checks every quotation in shelf/data/rooms.json against the page it is taken from.
 *
 *   node scripts/check-room-quotes.mjs [--cache <folder>] [--places]
 *
 * The pages are read from the online Chabad Library (chabadlibrary.org). With --cache they are
 * kept in a folder, so that a second run needs no network. With --places the script also prints
 * where in the library each page stands, to compare with the source given in the data.
 *
 * A quotation may leave words out: the parts between " … " are looked for one after the other.
 * Only the letters are compared. Vowel points, punctuation and the notes' numbers differ from one
 * printing to the next.
 */
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

const run = promisify(execFile)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const read = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"))
const args = process.argv.slice(2)
const places = args.includes("--places")
const cache = args.includes("--cache")
  ? path.resolve(args[args.indexOf("--cache") + 1] ?? "")
  : null
const API = "https://chabadlibrary.org/books/api/"

if (cache) mkdirSync(cache, { recursive: true })

const { rooms, saying } = read("shelf/data/rooms.json")
const { books, rebbes } = read("shelf/data/books.json")
const bySlug = new Map(books.map((book) => [book.slug, book]))
const problems = []
const wrong = (where, what) => problems.push(`${where}: ${what}`)

/** One page of the library, from the cache or the network. curl follows the system's proxy. */
async function page(id) {
  const query = `main?path=${id}`
  const file =
    cache && path.join(cache, createHash("sha1").update(query).digest("hex").slice(0, 16) + ".json")
  if (file && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"))
  const options = { maxBuffer: 1 << 26 }
  const { stdout } = await run(
    "curl",
    ["-sSf", "--compressed", "-m", "60", "--retry", "3", "--retry-delay", "2", API + query],
    options,
  )
  const answer = JSON.parse(stdout)
  if (file) writeFileSync(file, stdout)
  return answer
}

const plain = (html) =>
  String(html ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&(quot|#34);/g, '"')
    .replace(/&(apos|#0?39);/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\[[a-z_]+(_[^\]]*)?\]|\[\/[a-z_]+\]/gi, " ")

/** The Hebrew letters of a text, nothing else. */
const letters = (text) =>
  plain(text)
    .normalize("NFKD")
    .replace(/[^\u05d0-\u05ea]/g, "")

async function check(where, quote) {
  const ids = [].concat(quote.page)
  for (const field of ["he", "source"]) if (!quote[field]) wrong(where, `no ${field}`)
  if (ids.some((id) => !Number.isInteger(id))) return wrong(where, "no page")
  let text = ""
  for (const id of ids) {
    const { content } = await page(id)
    const data = content.data
    // The text of the page and its notes; a quotation never runs from one into the other.
    text += Object.values(data ?? {})
      .filter((part) => typeof part === "string")
      .map(letters)
      .join("|")
    if (places) {
      const tree = content.tree.map((step) => plain(step.heading).trim()).slice(1)
      console.log(`${where}\n    ${quote.source}\n    ${id}  ${tree.join(" > ")}`)
    }
  }
  let from = 0
  for (const part of quote.he.split("…").map(letters).filter(Boolean)) {
    const at = text.indexOf(part, from)
    if (at < 0) wrong(where, `not on page ${ids}: ${quote.he}`)
    else from = at + part.length
  }
}

/** Everything the page shows must be there, and must be of the right kind. */
function shape() {
  if (rooms.length !== rebbes.length) wrong("rooms", `${rooms.length} rooms`)
  rooms.forEach((room, i) => {
    const where = `room ${room.n}`
    if (room.n !== i + 1) wrong(where, `stands in place ${i + 1}`)
    if (!room.title) wrong(where, "no title")
    if (room.books.length !== 3) wrong(where, `${room.books.length} books open the door`)
    if (room.ideas.length !== 4) wrong(where, `${room.ideas.length} ideas`)
    for (const { slug, clue } of room.books) {
      if (bySlug.get(slug)?.rebbe !== room.n) wrong(where, `${slug} is not in this bookcase`)
      if (!clue) wrong(where, `no clue for ${slug}`)
    }
    const seen = new Set()
    for (const idea of room.ideas) {
      const spot = `${where}, ${idea.id}`
      if (!/^[a-z]+$/.test(idea.id) || seen.has(idea.id)) wrong(spot, "needs a name of its own")
      seen.add(idea.id)
      for (const field of ["hebrew", "said", "title", "text", "hint"])
        if (!idea[field]) wrong(spot, `no ${field}`)
      if (!idea.quote?.en) wrong(spot, "no translation")
      if (idea.book && bySlug.get(idea.book)?.rebbe !== room.n) wrong(spot, `book ${idea.book}`)
    }
    for (const answer of [...room.meeting, ...(room.closing ? [room.closing] : [])]) {
      const spot = `${where}, “${answer.ask ?? answer.topic}”`
      if (!answer.ask === !answer.topic) wrong(spot, "needs either a question or a topic")
      if (!answer.who || !answer.en) wrong(spot, "no setting or no translation")
    }
  })
  const text = JSON.stringify({ rooms, saying })
  for (const [word, better] of [
    ["God", "G-d"],
    ["\u2014,", "a comma"],
  ])
    if (text.includes(word)) wrong("rooms.json", `${word} should be ${better}`)
}

shape()

const all = [["the saying", saying]]
for (const room of rooms) {
  for (const idea of room.ideas) {
    all.push([`room ${room.n}, ${idea.id}`, idea.quote])
    if (idea.also) all.push([`room ${room.n}, ${idea.id} (also)`, idea.also])
  }
  for (const answer of [...room.meeting, ...(room.closing ? [room.closing] : [])])
    all.push([`room ${room.n}, “${answer.ask ?? answer.topic}”`, answer])
}
// One after the other: the library is a small public service.
for (const [where, quote] of all) {
  try {
    await check(where, quote)
  } catch (error) {
    wrong(where, error.message.split("\n")[0])
  }
}

for (const problem of problems) console.error(`✗ ${problem}`)
console.log(
  `${all.length} quotations, ${problems.length ? `${problems.length} problems` : "all found on their pages"}`,
)
process.exitCode = problems.length ? 1 : 0
