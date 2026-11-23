// The storefront's Christmas dress-up — settings.christmas (JSONB), edited at
// /admin/settings -> Christmas. One switch with a date window: the storefront
// asks `active` and nothing else, so the season starts and ends on its own and
// nobody has to remember to take the snow down in February.
//
// `active` is decided HERE, on the server, at request time — never in a
// component from the visitor's clock. A page rendered from the visitor's date
// would disagree with the cached HTML the CDN holds; one rendered from this
// field changes when the cache does (an admin save purges it, the hourly
// revalidate catches a date boundary).
//
// The site API has a deliberate copy of this file (server/src/christmas.js)
// for as.com.lb, with that site's own wording — keep the date rules in step.

const TONES = ["evergreen", "red", "dark"];

export const CHRISTMAS_DEFAULTS = {
  enabled: false,
  start: "", // YYYY-MM-DD, Beirut. '' = from whenever it is switched on
  end: "", //   YYYY-MM-DD, Beirut, inclusive. '' = until switched off
  tone: "evergreen",
  snow: true,
  lights: true,
  ornaments: true,
  // The gold link in the nav; it goes where the hero's button goes.
  navLabel: "Christmas gifts",
  hero: {
    enabled: true,
    eyebrow: "Christmas at AS Store",
    heading: "Tech worth unwrapping.",
    body: "Genuine laptops, audio, gaming and wearables — picked for everyone on your list.",
    buttonLabel: "Shop Christmas gifts",
    buttonHref: "/category/audio-video",
    chipsTitle: "Gift guide",
    chips: [
      { label: "Under $50", href: "/shop?max=50" },
      { label: "Under $100", href: "/shop?max=100" },
      { label: "For gamers", href: "/category/gaming-consoles" },
      { label: "For music lovers", href: "/category/audio-video" },
      { label: "For the office", href: "/category/computers-gear" },
    ],
  },
  // Rows shown first on the homepage, each a category (or the whole catalog
  // when blank) cut to a price range. Empty rows simply don't render.
  rows: [
    { title: "Gifts under $100", category: "audio-video", minPrice: null, maxPrice: 100 },
    { title: "For gamers", category: "gaming-consoles", minPrice: null, maxPrice: null },
    { title: "The big gifts", category: "laptops", minPrice: 500, maxPrice: null },
  ],
  greeting: {
    enabled: true,
    heading: "Merry Christmas & a happy new year",
    body: "From everyone at AS Store.",
  },
};

const MAX_CHIPS = 8;
const MAX_ROWS = 6;

const text = (v, fallback, max = 200) =>
  typeof v === "string" ? v.trim().slice(0, max) : fallback;
const bool = (v, fallback) => (typeof v === "boolean" ? v : fallback);
const date = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim()) ? v.trim() : "");
// Links are rendered as <a href>: a path on this site or an http(s) URL, and
// nothing else — a `javascript:` link typed into the admin must not reach a page.
const href = (v, fallback) => {
  if (typeof v !== "string") return fallback;
  const s = v.trim();
  if (s === "") return "";
  return /^\/(?!\/)/.test(s) || /^https?:\/\//i.test(s) ? s.slice(0, 500) : fallback;
};
const slug = (v) =>
  typeof v === "string" ? v.trim().toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 120) : "";
const price = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

// Any stored or posted shape -> the full, safe shape. Missing keys take the
// defaults, so a row saved before a field existed still renders correctly.
function normalize(raw) {
  const d = CHRISTMAS_DEFAULTS;
  const c = raw && typeof raw === "object" ? raw : {};
  const h = c.hero && typeof c.hero === "object" ? c.hero : {};
  const g = c.greeting && typeof c.greeting === "object" ? c.greeting : {};
  return {
    enabled: bool(c.enabled, d.enabled),
    start: date(c.start),
    end: date(c.end),
    tone: TONES.includes(c.tone) ? c.tone : d.tone,
    snow: bool(c.snow, d.snow),
    lights: bool(c.lights, d.lights),
    ornaments: bool(c.ornaments, d.ornaments),
    navLabel: text(c.navLabel, d.navLabel, 40),
    hero: {
      enabled: bool(h.enabled, d.hero.enabled),
      eyebrow: text(h.eyebrow, d.hero.eyebrow, 60),
      heading: text(h.heading, d.hero.heading, 80),
      body: text(h.body, d.hero.body, 240),
      buttonLabel: text(h.buttonLabel, d.hero.buttonLabel, 40),
      buttonHref: href(h.buttonHref, d.hero.buttonHref),
      chipsTitle: text(h.chipsTitle, d.hero.chipsTitle, 40),
      chips: Array.isArray(h.chips)
        ? h.chips
            .map((x) => ({ label: text(x?.label, "", 40), href: href(x?.href, "") }))
            .filter((x) => x.label && x.href)
            .slice(0, MAX_CHIPS)
        : d.hero.chips,
    },
    rows: Array.isArray(c.rows)
      ? c.rows
          .map((r) => ({
            title: text(r?.title, "", 60),
            category: slug(r?.category),
            minPrice: price(r?.minPrice),
            maxPrice: price(r?.maxPrice),
          }))
          .filter((r) => r.title)
          .slice(0, MAX_ROWS)
      : d.rows,
    greeting: {
      enabled: bool(g.enabled, d.greeting.enabled),
      heading: text(g.heading, d.greeting.heading, 80),
      body: text(g.body, d.greeting.body, 240),
    },
  };
}

// Today in Beirut as YYYY-MM-DD — the shop's calendar, whatever zone the VPS keeps.
export function beirutToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Beirut",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isActive(c, today = beirutToday()) {
  if (!c.enabled) return false;
  if (c.start && today < c.start) return false;
  if (c.end && today > c.end) return false;
  return true;
}

// For the API response: the saved settings plus `active`, which is read-only.
export function christmasJson(raw) {
  const c = normalize(raw);
  return { ...c, active: isActive(c) };
}

// For a PUT: undefined/null = "leave the column alone" (the COALESCE pattern
// every settings field uses), anything else is normalised before it is stored.
export function christmasValue(v) {
  if (v === undefined || v === null || typeof v !== "object") return null;
  return JSON.stringify(normalize(v)); // `active` is never stored — normalize drops it
}
