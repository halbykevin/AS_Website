// as.com.lb's Christmas dress-up — settings.christmas (JSONB), edited at
// /admin -> Site Settings -> Christmas. One switch with a date window: the site
// asks `active` and nothing else, so the season starts and ends on its own.
//
// `active` is decided HERE, at request time, never in a component from the
// visitor's clock: the pre-rendered pages carry the value the build saw, the
// browser's refresh of /api/settings carries today's, and a page that decided
// from Date() during render would not hydrate.
//
// A deliberate copy of as_store/server/src/christmas.js (the store's has the
// shop's own banner and rows) — keep the date rules in step.

const TONES = ['evergreen', 'red', 'dark']

export const CHRISTMAS_DEFAULTS = {
  enabled: false,
  start: '', // YYYY-MM-DD, Beirut. '' = from whenever it is switched on
  end: '', //   YYYY-MM-DD, Beirut, inclusive. '' = until switched off
  tone: 'evergreen',
  snow: true,
  lights: true,
  searchPlaceholder: 'Search for a Christmas gift…',
  storeLabel: 'Christmas gift picks',
  eventsLabel: 'Christmas & New Year shows',
  greeting: {
    enabled: true,
    heading: 'Season’s greetings from AS Company',
    body: 'Merry Christmas and a happy new year — from all of us at Absolute Solutions SAL.',
  },
}

const text = (v, fallback, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : fallback)
const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback)
const date = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : '')

function normalize(raw) {
  const d = CHRISTMAS_DEFAULTS
  const c = raw && typeof raw === 'object' ? raw : {}
  const g = c.greeting && typeof c.greeting === 'object' ? c.greeting : {}
  return {
    enabled: bool(c.enabled, d.enabled),
    start: date(c.start),
    end: date(c.end),
    tone: TONES.includes(c.tone) ? c.tone : d.tone,
    snow: bool(c.snow, d.snow),
    lights: bool(c.lights, d.lights),
    searchPlaceholder: text(c.searchPlaceholder, d.searchPlaceholder, 60),
    storeLabel: text(c.storeLabel, d.storeLabel, 40),
    eventsLabel: text(c.eventsLabel, d.eventsLabel, 40),
    greeting: {
      enabled: bool(g.enabled, d.greeting.enabled),
      heading: text(g.heading, d.greeting.heading, 80),
      body: text(g.body, d.greeting.body, 240),
    },
  }
}

// Today in Beirut as YYYY-MM-DD — the company's calendar, whatever zone the VPS keeps.
export function beirutToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Beirut',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function isActive(c, today = beirutToday()) {
  if (!c.enabled) return false
  if (c.start && today < c.start) return false
  if (c.end && today > c.end) return false
  return true
}

// For the API response: the saved settings plus `active`, which is read-only.
export function christmasJson(raw) {
  const c = normalize(raw)
  return { ...c, active: isActive(c) }
}

// For a PUT: absent = keep the column (COALESCE), anything else is normalised.
export function christmasValue(v) {
  if (v === undefined || v === null || typeof v !== 'object') return null
  return JSON.stringify(normalize(v))
}
