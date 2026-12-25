// Where an English word may be divided at the end of a line, by the method and the
// patterns of TeX: every pattern that fits somewhere in the word votes on the places
// between its letters, the highest vote at a place wins, and an odd one allows a break.

let rules = null
let longest = 0
const known = new Map()

/** Fetch the patterns. Until they are there, no word is divided. */
export async function loadHyphens(url) {
  if (rules) return
  const reply = await fetch(url)
  if (!reply.ok) throw new Error(`${url}: ${reply.status}`)
  const { patterns } = await reply.json()
  const made = new Map()
  for (const pattern of patterns.split(" ")) {
    const letters = pattern.replace(/\d/g, "")
    const votes = new Array(letters.length + 1).fill(0)
    let at = 0
    for (const sign of pattern) {
      if (sign >= "0" && sign <= "9") votes[at] = Number(sign)
      else at++
    }
    made.set(letters, votes)
    longest = Math.max(longest, letters.length)
  }
  rules = made
}

export const canDivide = () => Boolean(rules)

/**
 * A word as the pieces it may be divided into, itself alone if it may not be. Names,
 * and so the Names of G-d, are never divided: a word with a capital stays whole.
 */
export function divide(word) {
  if (!rules || word.length < 6) return [word]
  let pieces = known.get(word)
  if (pieces) return pieces
  pieces = [word]
  const [, before, letters] = word.match(/^([^\p{L}]*)([a-z]{5,})[^\p{L}]*$/u) ?? []
  if (letters) {
    const padded = `_${letters}_`
    const votes = new Array(padded.length + 1).fill(0)
    for (let from = 0; from < padded.length; from++) {
      const most = Math.min(longest, padded.length - from)
      for (let length = 1; length <= most; length++) {
        const found = rules.get(padded.slice(from, from + length))
        if (!found) continue
        for (let k = 0; k <= length; k++) {
          if (found[k] > votes[from + k]) votes[from + k] = found[k]
        }
      }
    }
    // At least two letters stay on the line and three go over.
    const cuts = []
    for (let k = 2; k <= letters.length - 3; k++) {
      if (votes[k + 1] % 2) cuts.push(before.length + k)
    }
    if (cuts.length) {
      pieces = [0, ...cuts].map((cut, i) => word.slice(cut, cuts[i]))
    }
  }
  if (known.size > 30000) known.clear()
  known.set(word, pieces)
  return pieces
}
