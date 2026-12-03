// Which QR code, of those the camera sees, the door should check now.
//
// The camera reads about eight frames a second and a ticket is held up for
// several, so the same code arrives dozens of times. The rules:
//
// - A code that was checked is ignored for as long as it stays in view, so a
//   guest who keeps holding their phone up isn't read twice. Once it has been
//   out of view for GONE_MS it counts as new again: the same ticket shown
//   again is checked again, and comes back "already used".
// - While the screen is busy (an answer is up, a check is in flight) codes are
//   seen but not *taken*: nothing is remembered about them, so the moment the
//   screen is free the next frame still finds them. Remembering them was the
//   bug — the next guest's ticket, held up while the last answer was still on
//   screen, was marked as handled without ever being checked, and then ignored
//   for as long as it stayed in view.
// - Several codes in one frame (two tickets on one screen, a poster behind the
//   guest): each is tracked on its own, and the first one not already handled
//   is the one checked.

export const GONE_MS = 3000

export function codeGate({ goneMs = GONE_MS } = {}) {
  const handled = new Map() // code -> when it was last seen

  return {
    /**
     * The codes in one camera frame (an empty frame too — that is how a code
     * leaves). Returns the code to check now, or null.
     */
    offer(codes, now, { busy = false } = {}) {
      for (const [code, seen] of handled) if (now - seen >= goneMs) handled.delete(code)
      let next = null
      for (const code of codes) {
        if (!code) continue
        if (handled.has(code)) handled.set(code, now)
        else if (next === null) next = code
      }
      if (next === null || busy) return null
      handled.set(next, now)
      return next
    },

    /** A code that was checked is still in front of the camera. */
    holding(now, withinMs = 1000) {
      for (const seen of handled.values()) if (now - seen < withinMs) return true
      return false
    },

    /** Forget every code, so whatever is in view is checked again. */
    reset() {
      handled.clear()
    },
  }
}
