// as.com.lb's Christmas dress-up. The API decides whether it is on
// (settings.christmas.active — the admin switch plus its date window, judged on
// Beirut's calendar; see server/src/christmas.js) and this file only answers
// "what does it look like". Every Christmas piece asks christmasOf() and
// renders nothing when it returns null, so switching the season off removes
// all of it at once.
//
// Never decide the season from Date() in a component: these pages are
// pre-rendered, and a first render that disagrees with the build's HTML does
// not hydrate. `active` arrives in the content snapshot the build used and is
// refreshed with the rest of the content from the API.
//
// A deliberate copy of as_store/src/lib/christmas.js — the two sites dress for
// the season together, in the same colours.

export const TONES = {
  evergreen: '#163A2C',
  red: '#7E1519',
  dark: '#15181A',
}

export const GOLD = '#E1BE6A'
export const GOLD_DEEP = '#B8892E'
export const SNOW = '#FBF7F0'

export function christmasOf(content) {
  const c = content?.christmas
  if (!c?.active) return null
  return { ...c, color: TONES[c.tone] || TONES.evergreen }
}
