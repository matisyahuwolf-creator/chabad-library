// Small shared helpers: maths, seeded randomness, colour.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
export const lerp = (a, b, t) => a + (b - a) * t
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Frame-rate independent approach toward a target. Larger lambda is faster. */
export const damp = (current, target, lambda, dt) =>
  lerp(current, target, 1 - Math.exp(-lambda * dt))

export function hashString(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Deterministic random numbers in [0, 1), so every visit draws the same books. */
export function seededRandom(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** h in degrees, s and l in percent. Returns [r, g, b] in 0..255. */
export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360
  s /= 100
  l /= 100
  const k = (n) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)]
}

export const rgbCss = (rgb, alpha = 1) =>
  alpha >= 1
    ? `rgb(${rgb[0] | 0}, ${rgb[1] | 0}, ${rgb[2] | 0})`
    : `rgba(${rgb[0] | 0}, ${rgb[1] | 0}, ${rgb[2] | 0}, ${alpha})`

export const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

export const escapeHtml = (text) =>
  String(text ?? "").replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch],
  )

/** The Name is not divided where a line ends. For markup: what stands in a tag is left alone. */
export const keepWhole = (html) =>
  html.replace(/\bG-d\w*(?![^<]*>)/g, '<span class="nowrap">$&</span>')

/** A Rebbe's name as it runs on in a sentence. */
export const theRebbe = ({ name }) => (name === "The Rebbe" ? "the Rebbe" : `the ${name}`)

/**
 * Whose a book is, as its cover and title page say it: { latin, hebrew }. A work that other
 * hands compiled says so (its `by`), and only names the Rebbe in Hebrew if `by` ends in him.
 */
export function authorOf(book, rebbe) {
  const name = rebbe?.fullName || rebbe?.name || ""
  return {
    latin: book.by || name,
    hebrew: !book.by || (name && book.by.endsWith(name)) ? rebbe?.hebrewName || "" : "",
  }
}

/** The two shapes of window that are laid out in their own way. styles.css has the same. */
export const COMPACT =
  "(max-width: 759.98px) and (max-aspect-ratio: 1 / 1), (max-aspect-ratio: 82 / 100)"
export const LOW = "(max-height: 480px) and (min-aspect-ratio: 1 / 1)"

export const prefersReducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
