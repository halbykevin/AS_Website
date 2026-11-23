// The storefront's Christmas dress-up. The API decides whether it is on
// (settings.christmas.active — the admin switch plus its date window, judged on
// Beirut's calendar; see server/src/christmas.js), and this file only answers
// "what does it look like". Every Christmas component asks christmasOf() and
// renders nothing when it returns null, so switching the season off removes
// all of it at once.
//
// as.com.lb has a deliberate copy (src/lib/christmas.js there): the two sites
// dress for the season together, in the same colours.

// The season's colour behind the decorations. Brand red stays the brand's;
// these sit around it. Evergreen is the default because AS red already reads
// as Christmas red — on red, the red ornaments would vanish.
export const TONES = {
  evergreen: '#163A2C',
  red: '#7E1519',
  dark: '#15181A',
}

export const GOLD = '#E1BE6A' // on the season's colour: 7:1+ on evergreen and dark
export const GOLD_DEEP = '#B8892E' // a gold that still reads as gold on white
export const SNOW = '#FBF7F0'

export function christmasOf(settings) {
  const c = settings?.christmas
  if (!c?.active) return null
  return { ...c, color: TONES[c.tone] || TONES.evergreen }
}

// Where a homepage Christmas row's "See all" goes: the category page (or the
// whole shop) with the same price range applied — both read ?min= / ?max=.
export function rowHref(row) {
  const qs = new URLSearchParams()
  if (row.minPrice != null) qs.set('min', String(row.minPrice))
  if (row.maxPrice != null) qs.set('max', String(row.maxPrice))
  const base = row.category ? `/category/${row.category}` : '/shop'
  const q = qs.toString()
  return q ? `${base}?${q}` : base
}
