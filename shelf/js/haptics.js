// A small tap under the finger: light for a press, crisper for a choice, firmer when a book is
// taken, opened or put back. A device that cannot do it does nothing.

const TAPS = { light: 5, choice: 9, firm: 16 }

// An iPhone does not vibrate for a page, but a switch that flips gives its own tick.
const APPLE =
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
let flip = null

function makeFlip() {
  const label = document.createElement("label")
  label.setAttribute("aria-hidden", "true")
  label.style.cssText = "position:fixed;left:-99px;top:0;width:1px;height:1px;opacity:0"
  const input = document.createElement("input")
  input.type = "checkbox"
  input.tabIndex = -1
  input.setAttribute("switch", "")
  label.append(input)
  label.addEventListener("click", (event) => event.stopPropagation())
  document.body.append(label)
  return label
}

export function haptic(kind = "light") {
  try {
    if (APPLE) {
      flip ??= makeFlip()
      flip.click()
    } else navigator.vibrate?.(TAPS[kind] ?? TAPS.light)
  } catch {
    // Not allowed here: then without.
  }
}
