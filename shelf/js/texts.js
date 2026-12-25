// Where the words of the translations come from.
//
// `texts/volumes.json`, if it is there, lists the volumes that can be read whole:
//   { volumes: [{ id, work, name, hebrew, words, explained, parts: [part] }] }
// where a part is one file of the volume: { kind: "txt" | "md" | "epub", words, title }
// and either `file`, a path beside the list, or `id`, a file in the owner's own Google
// Drive. A copy of this site without the list has no whole texts, and says so; files
// in Drive are read as they are at that moment, by whoever may read them there, through
// the Google Drive connection of the Claude app. Nothing is stored here.

import { readManuscript } from "./manuscript.js"
import { polish } from "./pages.js"

const DRIVE = "Google Drive"
const LEAVE = `mcp:${DRIVE}` // Claude's name for the reader's permission to use it
const HOUR = 3600 * 1000
const KEPT = 40 // parts kept in memory once read

// What Claude answers when the reader has said no to Google Drive, here or before.
const REFUSED = new Set(["not_in_manifest", "consent_denied"])

/** A text that could not be had: `say` is for the reader, `link` opens the file itself. */
export class TextError extends Error {
  constructor(code, say, { link = "", retry = true } = {}) {
    super(say)
    this.code = code
    this.say = say
    this.link = link
    this.retry = retry
    this.refused = REFUSED.has(code)
  }
}

const SAY = {
  offline: "There is no connection to the internet just now.",
  unavailable:
    "The words of this book are read live from the library\u2019s Google Drive. That works when this page is open in Claude, for someone who may read the files.",
  needs_reauth: "Google Drive needs to be connected again, in Claude\u2019s settings.",
  server_not_connected:
    "Google Drive is not connected to Claude yet. It can be connected in Claude\u2019s settings, under Connectors.",
  approval_required:
    "This book is read from your Google Drive, and that needs your permission. Try again, and allow it when Claude asks.",
  not_in_manifest:
    "This book is read live from your Google Drive, which is switched off for this page.",
  selection_required:
    "More than one Google Drive is connected. Try again, and choose the one with the books when Claude asks.",
  blocked_by_policy: "Reading from Google Drive is not allowed for this account.",
  rate_limited: "Google Drive is asking for a short pause. Try again in a minute.",
  response_too_large: "This part of the book is too long to be sent here in one piece.",
  tool_error:
    "Google Drive could not open this file. It may have been moved, or this account may not see it.",
  server_unavailable: "Google Drive did not answer. Try again in a moment.",
  short: "Only a part of this text could be fetched.",
  unknown: "The text could not be fetched. Try again in a moment.",
}
SAY.upstream_error = SAY.server_unavailable
SAY.not_granted = SAY.capability_disabled = SAY.capability_removed = SAY.unavailable
SAY.held_export = SAY.unavailable
SAY.server_not_found = SAY.server_not_connected
SAY.consent_required = SAY.approval_required
SAY.consent_denied = SAY.not_in_manifest

// After Claude's own list of what this page may use has been shown. What is switched on there
// after a first no counts only once the page is opened anew, and the page cannot see that.
const STILL_OFF =
  "Google Drive is still off for this visit. If you have just switched it on, reload the page: the book opens here again."

const bytesOf = (base64) => {
  const raw = atob(base64.replace(/\s+/g, ""))
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}
const plainOf = (bytes) => new TextDecoder("utf-8").decode(bytes)
const BASE64 = /^[A-Za-z0-9+/\s]+=*\s*$/
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

/** One of the services the Claude app offers a page, or null outside it. */
const service = (name) => Promise.resolve(globalThis.claude?.use?.(name)).catch(() => null)

/** The file in a connector's answer, however it was packed: { bytes } or { text }. */
function unpack(result) {
  const blocks = Array.isArray(result?.content) ? result.content : []
  const found = []
  const look = (value) => {
    if (!value || typeof value !== "object") return
    if (typeof value.content === "string" && value.content.length > 3) {
      if (BASE64.test(value.content)) found.push({ bytes: bytesOf(value.content) })
    }
    if (typeof value.fileContent === "string") found.push({ text: value.fileContent })
  }
  look(result?.payload)
  look(result?.structuredContent)
  for (const block of blocks) {
    const inside = block.resource
    if (inside?.blob) found.push({ bytes: bytesOf(inside.blob) })
    else if (inside?.text) found.push({ text: inside.text })
    if (block.type !== "text") continue
    try {
      look(JSON.parse(block.text))
    } catch {
      // Not an answer in JSON: nothing to take from it.
    }
  }
  const size = ({ bytes, text }) => (bytes ? bytes.length : text.length)
  return found.sort((a, b) => size(b) - size(a))[0] ?? null
}

/* ----------------------------------------------------------- a book's zip */

/** The files inside a zip, by name: { method, start, size }. */
function openZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new TextError("zip", SAY.unknown)
  const files = new Map()
  let at = view.getUint32(end + 16, true)
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) break
    const [name, extra, note] = [28, 30, 32].map((k) => view.getUint16(at + k, true))
    const local = view.getUint32(at + 42, true)
    files.set(plainOf(bytes.subarray(at + 46, at + 46 + name)), {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      start: local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true),
    })
    at += 46 + name + extra + note
  }
  return {
    async read(name) {
      const file = files.get(name)
      if (!file) throw new TextError("zip", SAY.unknown)
      const packed = bytes.subarray(file.start, file.start + file.size)
      if (file.method === 0) return plainOf(packed)
      const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"))
      return new Response(stream).text()
    },
  }
}

/* -------------------------------------------------------------- the texts */

export class Texts {
  constructor(base = "texts/") {
    this.base = base
    this.volumes = []
    this.works = new Map() // a work's slug -> its volumes, in order
    this.kept = new Map() // a part's key -> the promise of its chapters
    this.zips = new Map()
    this.busy = 0
    this.waiting = []
    this.begged = false // whether the reader has been shown where to switch Google Drive on
  }

  /** Read the list of volumes. Resolves to whether there is one. */
  async load() {
    try {
      const reply = await fetch(`${this.base}volumes.json`)
      if (!reply.ok) return false
      const { volumes } = await reply.json()
      for (const volume of volumes) {
        for (const field of ["name", "sub"]) {
          if (volume[field]) volume[field] = polish(volume[field])
        }
        this.volumes.push(volume)
        if (!this.works.has(volume.work)) this.works.set(volume.work, [])
        this.works.get(volume.work).push(volume)
      }
    } catch {
      return false
    }
    return this.volumes.length > 0
  }

  /** The volumes of a work that can be read whole. */
  of(slug) {
    return this.works.get(slug) ?? []
  }

  /** Where a volume can be opened outside this page. */
  link({ id, file }) {
    if (file) return this.base + file
    return id ? `https://drive.google.com/file/d/${encodeURIComponent(id)}/view` : ""
  }

  /**
   * The chapters of one part of a volume, as manuscript.js makes them. Rejects with a
   * TextError. `urgent` is for the part the reader is waiting for.
   */
  part(volume, index, { urgent = false } = {}) {
    const key = `${volume.id}/${index}`
    let entry = this.kept.get(key)
    if (entry) {
      // The last ones used are the last to be let go.
      this.kept.delete(key)
      this.kept.set(key, entry)
      if (urgent) this.hurry(entry.job)
      return entry.promise
    }
    const part = volume.parts[index]
    const title = volume.parts.length > 1 ? (part.title ?? "") : ""
    const job = { run: () => this.read(part, title) }
    entry = { job, promise: this.queue(job, urgent) }
    this.kept.set(key, entry)
    entry.promise.catch(() => this.kept.delete(key))
    if (this.kept.size > KEPT) this.kept.delete(this.kept.keys().next().value)
    return entry.promise
  }

  /** Two files at a time, the reader's first. */
  queue(job, urgent) {
    return new Promise((done, failed) => {
      Object.assign(job, { done, failed })
      if (urgent) this.waiting.unshift(job)
      else this.waiting.push(job)
      this.pump()
    })
  }

  hurry(job) {
    const at = this.waiting.indexOf(job)
    if (at > 0) this.waiting.unshift(...this.waiting.splice(at, 1))
  }

  pump() {
    while (this.busy < 2 && this.waiting.length) {
      const job = this.waiting.shift()
      this.busy++
      job
        .run()
        .then(job.done, job.failed)
        .finally(() => {
          this.busy--
          this.pump()
        })
    }
  }

  async read(part, title) {
    let source
    if (part.kind === "epub") {
      const name = part.file ?? part.id
      if (!this.zips.has(name)) {
        const zip = this.fetch(part).then(({ bytes }) => openZip(bytes))
        this.zips.set(name, zip)
        zip.catch(() => this.zips.delete(name))
      }
      source = await (await this.zips.get(name)).read(part.entry)
    } else {
      const { bytes, text } = await this.fetch(part)
      source = text ?? plainOf(bytes)
    }
    return readManuscript(part.kind, source, title)
  }

  /** The file of a part: { bytes } or { text }. */
  fetch(part) {
    return part.file ? this.fromHere(part) : this.fromDrive(part)
  }

  async fromHere(part) {
    let reply
    try {
      reply = await fetch(this.base + part.file)
    } catch {
      throw new TextError("offline", navigator.onLine === false ? SAY.offline : SAY.unknown)
    }
    if (!reply.ok) throw new TextError("missing", SAY.unknown)
    return { bytes: new Uint8Array(await reply.arrayBuffer()) }
  }

  /** The Claude app's way to the reader's own connections, or null outside it. */
  connection() {
    this.reach ??= service("mcp")
    return this.reach
  }

  /**
   * Whether the words of a volume may be sent for: "granted", "denied", or "prompt" where
   * Claude will ask the reader at the first call.
   */
  async leave(volume) {
    if (volume?.parts.every((part) => part.file)) return "granted"
    const permissions = await service("permissions")
    return (await permissions?.state(LEAVE).catch(() => null)) ?? "unavailable"
  }

  /**
   * Have Claude ask the reader. After a no it does not ask a second time; it shows its own
   * list of what this page may use, to switch Google Drive on there. Resolves once that is
   * closed.
   */
  async askLeave() {
    const permissions = await service("permissions")
    const leave = permissions && (await this.leave())
    if (leave === "prompt") await permissions.request([LEAVE]).catch(() => {})
    if (leave !== "denied") return
    await permissions
      .manage()
      .catch(() => permissions.request([LEAVE]))
      .catch(() => {})
    this.begged = true
  }

  async fromDrive(part) {
    const link = this.link(part)
    const mcp = await this.connection()
    if (!mcp) {
      this.reach = null
      throw new TextError("unavailable", SAY.unavailable, { link })
    }
    const keep = { cache: { staleTime: 6 * HOUR, gcTime: 168 * HOUR } }
    const call = async (tool, input, tries = 2) => {
      try {
        const file = unpack(await mcp.callTool(DRIVE, tool, input, keep))
        if (file) return file
        throw { code: "tool_error" }
      } catch (error) {
        if (error?.retryable && tries > 1) {
          await pause(Math.min(error.retryAfterMs ?? 900, 8000) * (1 + Math.random() * 0.4))
          return call(tool, input, tries - 1)
        }
        throw error
      }
    }
    try {
      const input = { fileId: part.id }
      if (part.kind === "md") input.exportMimeType = "text/markdown"
      return await call("download_file_content", input)
    } catch (error) {
      const code = error?.code ?? "unknown"
      if (code === "response_too_large" && part.kind !== "epub") {
        // Asked for as plain reading text the same words make a much smaller answer.
        const file = await call("read_file_content", { fileId: part.id }).catch(() => null)
        const words = file?.text?.match(/\S+/g)?.length ?? 0
        if (words > part.words * 0.94) return file
      }
      let say = SAY[code] ?? SAY.unknown
      if (REFUSED.has(code) && this.begged) say = STILL_OFF
      // Where nothing may be read for this reader at all, Claude says why in its own words.
      if (code === "held_export" && error.message) say = error.message
      const retry = !["blocked_by_policy", "response_too_large", "held_export"].includes(code)
      const offline = globalThis.navigator?.onLine === false
      if (offline) throw new TextError("offline", SAY.offline, { link })
      throw new TextError(code, say, { link, retry })
    }
  }
}
