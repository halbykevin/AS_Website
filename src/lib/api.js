import * as defaults from '../content/site.js'
import { events as defaultEvents } from '../data/events.js'
import { flagUrl } from './flags.js'
import { normalizeHours } from './hours.js'

// ---------------------------------------------------------------------------
// Frontend data layer — talks to the AS Company API (Express + PostgreSQL).
// Public reads fall back to the static defaults in src/content + src/data so
// the site still renders if the backend is unreachable.
// ---------------------------------------------------------------------------

export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8080').replace(/\/$/, '')
const TOKEN_KEY = 'as_admin_token'
const EMAIL_KEY = 'as_admin_email'

// Ask the API to resize/re-encode an uploaded image on the fly (see
// server/src/images.js). Only rewrites our own /uploads URLs — external URLs
// (flagcdn, etc.), data URIs and bundled /public assets pass through untouched.
export function optimizedImage(url, { w, format = 'webp', q = 80 } = {}) {
  if (!url || typeof url !== 'string') return url
  if (!url.includes('/uploads/')) return url
  const sep = url.includes('?') ? '&' : '?'
  const parts = []
  if (w) parts.push(`w=${w}`)
  if (format) parts.push(`format=${format}`)
  if (q) parts.push(`q=${q}`)
  return parts.length ? `${url}${sep}${parts.join('&')}` : url
}

export const auth = {
  token: () => localStorage.getItem(TOKEN_KEY),
  email: () => localStorage.getItem(EMAIL_KEY),
  isAuthed: () => Boolean(localStorage.getItem(TOKEN_KEY)),
  set: (token, email) => {
    localStorage.setItem(TOKEN_KEY, token)
    if (email) localStorage.setItem(EMAIL_KEY, email)
  },
  clear: () => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(EMAIL_KEY)
  },
}

async function request(path, { method = 'GET', body, form, authed = false } = {}) {
  const headers = {}
  if (authed) headers.Authorization = `Bearer ${auth.token()}`
  let payload
  if (form) {
    payload = form // FormData — let the browser set the content type
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  const res = await fetch(`${API_URL}${path}`, { method, headers, body: payload })

  if (res.status === 401 && authed) auth.clear()
  if (!res.ok) {
    let message = 'Request failed'
    try {
      message = (await res.json()).error || message
    } catch {
      /* ignore */
    }
    throw new Error(message)
  }
  if (res.status === 204) return null
  return res.json()
}

// ---------------- Public site ----------------

export const defaultContent = {
  brand: defaults.brand,
  nav: defaults.nav,
  hero: defaults.hero,
  services: defaults.services,
  whatWeDo: defaults.whatWeDo,
  solutions: defaults.solutions,
  eventsSection: defaults.eventsSection,
  store: defaults.store,
  apps: defaults.apps,
  storeShowcase: defaults.storeShowcase,
  about: defaults.about,
  contact: defaults.contact,
  banners: [],
  sections: [],
  categories: [],
  popup: null,
  // The homepage's AS Store panel: settings + the products it is showing right
  // now, resolved by the API from the store's own catalog (see StoreBanner).
  storeBanner: null,
  predictor: null,
  // The physical shop — address, phone, opening hours — as the AS Store admin
  // states them, relayed by /api/shop. null until known: the FAQ, contact page
  // and markup then leave the address and hours out rather than guess.
  shop: null,
  published: false,
  bannerHeight: 6,
  // Empty = events live on this site (/events). Set to the ticketing platform's
  // origin and every events link points there instead — see EventsLink.jsx.
  ticketingUrl: '',
  // The Christmas dress-up as the API states it (with `active` from its date
  // window), or null — see lib/christmas.js.
  christmas: null,
}

const pick = (value, fallback) =>
  value === undefined || value === null || value === '' ? fallback : value

function mergeSettings(s) {
  const d = defaultContent
  return {
    ...d,
    published: Boolean(s.published),
    // Shared aspect-ratio denominator (16 : N) for the three homepage strips.
    bannerHeight: Number(pick(s.bannerHeight, d.bannerHeight)) || 6,
    // Global WhatsApp number (international digits) used to build event/banner
    // "reserve" links — see whatsappBookingUrl().
    whatsappNumber: pick(s.whatsappNumber, ''),
    // Where event reservations go when it isn't the company number above —
    // the ticketing hub and the app read the same setting.
    ticketingWhatsappNumber: pick(s.ticketingWhatsappNumber, ''),
    // Where the events live (the ticketing platform), or '' to keep them here.
    ticketingUrl: pick(s.ticketingUrl, ''),
    // Decided by the API, never from the visitor's clock: the pre-rendered page
    // and its first client render must agree (see lib/christmas.js).
    christmas: s.christmas && typeof s.christmas === 'object' ? s.christmas : null,
    // Browser-tab icon (favicon); applied at runtime in ContentProvider.
    faviconUrl: pick(s.faviconUrl, ''),
    // The app's store listings. Not `pick`: '' is the admin hiding a badge, and
    // only an API that predates the fields (undefined) falls back to the defaults.
    apps: {
      ios: s.appStoreUrl ?? d.apps.ios,
      android: s.playStoreUrl ?? d.apps.android,
    },
    brand: {
      ...d.brand,
      name: pick(s.brandName, d.brand.name),
      legalName: pick(s.legalName, d.brand.legalName),
      tagline: pick(s.tagline, d.brand.tagline),
      logo: pick(s.logoUrl, d.brand.logo),
      logoSize: pick(s.logoSize, d.brand.logoSize),
      logoSizeDesktop: pick(s.logoSizeDesktop, d.brand.logoSizeDesktop),
    },
    hero: {
      ...d.hero,
      eyebrow: pick(s.heroEyebrow, d.hero.eyebrow),
      title: pick(s.heroTitle, d.hero.title),
      subtitle: pick(s.heroSubtitle, d.hero.subtitle),
      primaryCta: { ...d.hero.primaryCta, label: pick(s.heroPrimaryLabel, d.hero.primaryCta.label) },
      secondaryCta: { ...d.hero.secondaryCta, label: pick(s.heroSecondaryLabel, d.hero.secondaryCta.label) },
    },
    services: {
      ...d.services,
      heading: pick(s.servicesHeading, d.services.heading),
      subheading: pick(s.servicesSubheading, d.services.subheading),
    },
    eventsSection: {
      ...d.eventsSection,
      heading: pick(s.eventsHeading, d.eventsSection.heading),
      intro: pick(s.eventsIntro, d.eventsSection.intro),
    },
    about: {
      ...d.about,
      heading: pick(s.aboutHeading, d.about.heading),
      body: Array.isArray(s.aboutBody) && s.aboutBody.length ? s.aboutBody : d.about.body,
      stats: Array.isArray(s.aboutStats) && s.aboutStats.length ? s.aboutStats : d.about.stats,
    },
    contact: {
      ...d.contact,
      heading: pick(s.contactHeading, d.contact.heading),
      subheading: pick(s.contactSubheading, d.contact.subheading),
      email: pick(s.contactEmail, d.contact.email),
      whatsapp: pick(s.contactWhatsapp, d.contact.whatsapp),
      instagram: pick(s.contactInstagram, d.contact.instagram),
      instagramHandle: pick(s.contactInstagramHandle, d.contact.instagramHandle),
    },
    store: {
      ...d.store,
      title: pick(s.storeTitle, d.store.title),
      eyebrow: pick(s.storeEyebrow, d.store.eyebrow),
      description: pick(s.storeDescription, d.store.description),
      url: pick(s.storeUrl, d.store.url),
    },
  }
}

export function mapEvent(e) {
  return {
    id: e.slug, // used in the URL
    recordId: e.id, // used to link reservations
    title: e.title,
    date: e.date,
    time: e.time,
    venue: e.venue,
    city: e.city,
    image: e.imageUrl,
    ticketUrl: e.ticketUrl || '',
    status: e.status || 'open',
    excerpt: e.excerpt,
    description: e.description,
    categoryId: e.categoryId || null,
    categorySlug: e.categorySlug || '',
    categoryName: e.categoryName || '',
    dates: Array.isArray(e.dates) ? e.dates : [],
    // The sync's site key; '' = an event AS hosts (made in the admin).
    source: e.source || '',
  }
}

export function mapBanner(b) {
  return {
    id: b.id,
    title: b.title,
    subtitle: b.subtitle,
    image: b.imageUrl,
    link: b.linkUrl || '',
    active: b.active !== false,
    eventId: b.eventId || null,
    focalX: b.focalX === undefined || b.focalX === null ? 50 : Number(b.focalX),
    focalY: b.focalY === undefined || b.focalY === null ? 50 : Number(b.focalY),
  }
}

export function mapCategory(c) {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    image: c.imageUrl || '',
    visible: c.visible !== false,
  }
}

// Format an event date (YYYY-MM-DD) with weekday, e.g. "Thursday 18 Jun 2026".
function formatBannerDate(date) {
  if (!date) return ''
  const d = new Date(`${date}T00:00:00`)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
}

// The date label shown under the banner title: a weekday range for multi-day
// events ("Thursday 18 Jun 2026 - Friday 03 Jul 2026"), otherwise a single day.
function eventDateLabel(ev) {
  const days = Array.isArray(ev.dates) ? ev.dates.map((d) => d?.date).filter(Boolean).sort() : []
  if (days.length > 1) {
    const start = formatBannerDate(days[0])
    const end = formatBannerDate(days[days.length - 1])
    return start && end ? `${start} - ${end}` : start || end
  }
  return formatBannerDate(ev.date)
}

// The last calendar day an event runs: for a multi-day event the latest date in
// its `dates` array, otherwise its single `date`. Returns '' when undated.
export function eventLastDate(ev) {
  if (!ev) return ''
  const days = Array.isArray(ev.dates) ? ev.dates.map((d) => d?.date).filter(Boolean).sort() : []
  if (days.length) return days[days.length - 1]
  return ev.date || ''
}

// True when an event's last day is already in the past (compared to today).
// Undated events are never "past" — there's nothing to compare against.
export function isEventPast(ev) {
  const last = eventLastDate(ev)
  if (!last) return false
  const d = new Date(`${last}T23:59:59`)
  if (Number.isNaN(d.getTime())) return false
  return d.getTime() < Date.now()
}

// Human date label for an event (weekday range for multi-day, single day else).
export function eventDateText(ev) {
  return eventDateLabel(ev)
}

// Build a WhatsApp "click to chat" link for an event: opens a chat with the
// admin-configured number, pre-filled with the event details so the visitor
// just hits send. Returns '' when no number is set — and nothing falls back to
// the partner's link then: no visitor is ever sent to the site we list from.
// The message does carry `link`, the event's direct link at its source — the
// partner's own page for it, or the hub page for an event AS hosts (owner's
// call, 2026-10-28) — so staff open the listing they buy from in one tap.
// `source` is the source's name, which the ticketing hub passes and this site
// doesn't (as.com.lb names no partners).
export function whatsappBookingUrl(number, event, { source = '', link = '' } = {}) {
  const digits = String(number || '').replace(/\D/g, '')
  if (!digits || !event) return ''
  const location = [event.venue, event.city].filter(Boolean).join(', ')
  const details = [
    event.title && `🎫 ${event.title}`,
    eventDateLabel(event) && `📅 ${eventDateLabel(event)}`,
    location && `📍 ${location}`,
    source && `🏷️ Source: ${source}`,
    link && `🔗 ${link}`,
  ].filter(Boolean)
  const message = [
    "Hello👋 I'd like more details about this event:",
    '',
    ...details,
    '',
    'Is it still available, and how can I reserve a spot?',
  ].join('\n')
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}

// The same chat, for one night of a run rather than the whole run.
export function nightBookingUrl(number, event, night, refs) {
  if (!night?.date) return ''
  return whatsappBookingUrl(number, { ...event, date: night.date, time: night.time, dates: [night] }, refs)
}

// A banner can be "driven" by an event: it then borrows the event's image,
// title and link, so updating the event updates the banner automatically.
// Any field the admin typed on the banner still wins.
function resolveBanner(banner, events) {
  if (!banner.eventId) return banner
  const ev = events.find((e) => e.recordId === banner.eventId)
  if (!ev) return banner
  const dateLabel = eventDateLabel(ev)
  return {
    ...banner,
    image: banner.image || ev.image,
    title: banner.title || ev.title,
    subtitle: banner.subtitle || dateLabel || [ev.venue, ev.city].filter(Boolean).join(', ') || ev.excerpt,
    // Borrow the event's reserve link (our WhatsApp), else its page here —
    // never the partner's ticket URL. A link the admin typed still wins.
    link: banner.link || ev.bookingUrl || `/events/${ev.id}`,
  }
}

export function mapSection(s) {
  return {
    id: s.id,
    eyebrow: s.eyebrow,
    heading: s.heading,
    body: s.body || '',
    image: s.imageUrl || '',
    buttonLabel: s.buttonLabel || '',
    buttonUrl: s.buttonUrl || '',
    theme: s.theme === 'dark' ? 'dark' : 'light',
    visible: s.visible !== false,
  }
}

export function mapStoreProduct(p) {
  return {
    id: p.id,
    name: p.name || '',
    image: p.imageUrl || '',
    link: p.linkUrl || '',
    visible: p.visible !== false,
  }
}

// Combine the showcase section row (copy + flags) with its products. Falls back
// to the static defaults for any empty copy field so the section never looks
// broken; products come straight from the DB (empty = section hidden).
function mapStoreShowcase(meta, products) {
  const d = defaultContent.storeShowcase
  const mapped = Array.isArray(products) ? products.map(mapStoreProduct).filter((p) => p.visible) : []
  if (!meta) return { ...d, products: mapped }
  return {
    enabled: meta.enabled !== false,
    eyebrow: pick(meta.eyebrow, d.eyebrow),
    heading: pick(meta.heading, d.heading),
    subheading: pick(meta.subheading, d.subheading),
    visibleCount: Number(meta.visibleCount) || d.visibleCount,
    products: mapped,
  }
}

// The homepage store banner. The API has already resolved which products to
// show (random sample or the admin's picks) — this only shapes them for the
// card. No price field is mapped because the API never sends one: the banner
// invites people into the store, it does not quote.
export function mapStoreBanner(b) {
  if (!b || b.enabled === false) return null
  const products = Array.isArray(b.products)
    ? b.products
        .filter((p) => p.image)
        .map((p) => ({
          id: p.id,
          slug: p.slug || '',
          name: p.name || '',
          brand: p.brand || '',
          teaser: p.teaser || '',
          image: p.image || '',
        }))
    : []
  if (!products.length) return null
  return {
    perSlide: Math.min(4, Math.max(1, Number(b.perSlide) || 3)),
    // 'random' re-samples on every call; the content provider needs to know
    // that to keep a pre-rendered slide steady (see keepFirstSlide).
    mode: b.mode === 'specific' ? 'specific' : 'random',
    products,
  }
}

export function mapSolution(s) {
  return {
    id: s.id,
    slug: s.slug,
    title: s.title || '',
    summary: s.summary || '',
    icon: s.icon || 'chip',
    image: s.imageUrl || '',
    intro: s.intro || '',
    outro: s.outro || '',
    items: Array.isArray(s.items) ? s.items.filter((it) => it && (it.title || it.description)) : [],
    sort: s.sort || 0,
    visible: s.visible !== false,
  }
}

// The "What We Do" (Absolute Solution) page copy. Falls back to the static
// defaults for any empty field so the page never looks broken.
function mapWhatWeDo(meta) {
  const d = defaultContent.whatWeDo
  if (!meta) return d
  return {
    enabled: meta.enabled !== false,
    eyebrow: pick(meta.eyebrow, d.eyebrow),
    title: pick(meta.title, d.title),
    intro: Array.isArray(meta.intro) && meta.intro.length ? meta.intro : d.intro,
    solutionsHeading: pick(meta.solutionsHeading, d.solutionsHeading),
    solutionsIntro: pick(meta.solutionsIntro, d.solutionsIntro),
    visionHeading: pick(meta.visionHeading, d.visionHeading),
    vision: pick(meta.vision, d.vision),
    missionHeading: pick(meta.missionHeading, d.missionHeading),
    mission: pick(meta.mission, d.mission),
    divisionsHeading: pick(meta.divisionsHeading, d.divisionsHeading),
    divisionsIntro: pick(meta.divisionsIntro, d.divisionsIntro),
    divisions: Array.isArray(meta.divisions) && meta.divisions.length ? meta.divisions : d.divisions,
  }
}

// The shop from /api/shop. null when the store has no address and no hours to
// state, so every consumer can test one value.
export function mapShop(s) {
  if (!s || typeof s !== 'object') return null
  const shop = {
    name: s.name || 'AS Store',
    address: String(s.address || '').trim(),
    phone: String(s.phone || '').trim(),
    whatsapp: String(s.whatsapp || '').trim(),
    email: String(s.email || '').trim(),
    hours: normalizeHours(s.hours),
  }
  return shop.address || shop.hours ? shop : null
}

export function mapPopup(p) {
  if (!p) return null
  return {
    enabled: p.enabled === true,
    title: p.title || '',
    body: p.body || '',
    image: p.imageUrl || '',
    link: p.linkUrl || '',
    linkLabel: p.linkLabel || '',
    trigger: p.trigger === 'scroll' ? 'scroll' : 'load',
    delaySeconds: Number(p.delaySeconds) || 0,
    scrollPercent: Number(p.scrollPercent) || 0,
    // Changes whenever the admin saves — used to re-show a "seen" popup.
    version: p.updatedAt ? String(p.updatedAt) : '1',
  }
}

export function mapPredictorMatch(m) {
  return {
    id: m.id,
    stage: m.stage || '',
    teamA: m.teamA || '',
    teamB: m.teamB || '',
    // The club crest: an uploaded/entered logo, falling back to a country flag
    // when the admin picked one (kept for national-team rounds).
    logoA: flagUrl(m.teamACode, m.teamAFlag),
    logoB: flagUrl(m.teamBCode, m.teamBFlag),
    kickoff: m.kickoff || null,
    visible: m.visible !== false,
  }
}

// The "Guess the score" game: config row + the matches being played. Hidden
// (null) unless enabled with at least one visible match. `closed` is true once
// the admin closes it or the deadline passes — the score inputs then lock.
function mapPredictor(meta, matches) {
  if (!meta || meta.enabled === false) return null
  const list = Array.isArray(matches) ? matches.map(mapPredictorMatch).filter((m) => m.visible) : []
  if (!list.length) return null
  const deadlinePassed = meta.deadline ? new Date(meta.deadline).getTime() < Date.now() : false
  return {
    title: meta.title || 'Guess the Score',
    subtitle: meta.subtitle || '',
    intro: meta.intro || '',
    prize: {
      enabled: meta.prizeEnabled !== false,
      title: meta.prizeTitle || '',
      description: meta.prizeDescription || '',
      image: meta.prizeImageUrl || '',
      amount: meta.prizeAmount || '',
    },
    howToWin: Array.isArray(meta.howToWin) ? meta.howToWin.filter(Boolean) : [],
    repostUrl: meta.repostUrl || '',
    // Players enter by sharing an AS Store item to their story/status.
    shareUrl: meta.shareUrl || 'https://store.as.com.lb',
    shareMessage: meta.shareMessage || '',
    terms: Array.isArray(meta.terms) ? meta.terms.filter(Boolean) : [],
    autoOpen: meta.autoOpen === true,
    trigger: meta.triggerType === 'scroll' ? 'scroll' : 'load',
    delaySeconds: Number(meta.delaySeconds) || 0,
    scrollPercent: Number(meta.scrollPercent) || 0,
    version: meta.updatedAt ? String(meta.updatedAt) : '1',
    deadline: meta.deadline || null,
    closed: meta.closed === true || deadlinePassed,
    successMessage: meta.successMessage || '',
    matches: list,
    // The featured game — the one the score card shows.
    match: list[0],
  }
}

// Submit a public prediction entry.
// body = { fullName, mobile, matchId, scoreA, scoreB, sharePlatform, shareItem }
export const submitPrediction = (data) =>
  request('/api/predictions', { method: 'POST', body: data })

// Submit the public contact form (/contact). The API stores the message and
// emails it to the staff inbox. body = { name, email, phone, subject, message }
export const sendContactMessage = (data) =>
  request('/api/contact', { method: 'POST', body: data })

// Build a WhatsApp "click to chat" link for a general enquiry: prefers the
// admin-configured number (pre-filled message), falling back to the plain
// WhatsApp link from the contact settings. Returns '' when neither is set.
export function whatsappContactUrl(number, fallbackLink, message) {
  const digits = String(number || '').replace(/\D/g, '')
  if (!digits) return fallbackLink || ''
  const text = message || "Hello 👋 I'd like to know more about AS Company."
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

export async function loadSite() {
  try {
    const [settings, services, events, banners, sections, categories, popup, storeMeta, storeProducts, storeBanner, whatWeDoMeta, solutionsList, predictorMeta, predictorMatches, shop] =
      await Promise.all([
        request('/api/settings'),
        request('/api/services'),
        request('/api/events'),
        request('/api/banners').catch(() => []),
        request('/api/sections').catch(() => []),
        request('/api/categories').catch(() => []),
        request('/api/popup').catch(() => null),
        request('/api/store-showcase').catch(() => null),
        request('/api/store-products').catch(() => []),
        request('/api/store-banner').catch(() => null),
        request('/api/what-we-do').catch(() => null),
        request('/api/solutions').catch(() => []),
        request('/api/predictor').catch(() => null),
        request('/api/predictor-matches').catch(() => []),
        request('/api/shop').catch(() => null),
      ])
    const content = settings ? mergeSettings(settings) : { ...defaultContent }
    if (Array.isArray(services) && services.length) {
      content.services = {
        ...content.services,
        items: services.map((s) => ({ title: s.title, description: s.description, icon: s.icon || 'chip' })),
      }
    }
    const baseEvents = Array.isArray(events) && events.length ? events.map(mapEvent) : defaultEvents
    // Attach a "reserve" link to every event, and to every night of a run: a
    // pre-filled WhatsApp chat when a number is configured, otherwise nothing
    // (the page then says "contact us"). Never the partner's ticket URL.
    // Cards, banners and the detail page all open these.
    const reserveNumber = content.ticketingWhatsappNumber || content.whatsappNumber
    // The message carries the event's direct link at its source, as the hub's
    // own Reserve message does (eventRefs() there): a partner event's own page
    // (the night's, for one night), else its page on the ticketing hub.
    const refsOf = (e, night) => {
      const partner = e.source ? [night?.url, e.ticketUrl].find((u) => /^https?:\/\//i.test(u || '')) : ''
      const hub = content.ticketingUrl && e.id ? `${content.ticketingUrl}/events/${encodeURIComponent(e.id)}` : ''
      return { link: partner || hub }
    }
    const mappedEvents = baseEvents.map((e) => ({
      ...e,
      bookingUrl: whatsappBookingUrl(reserveNumber, e, refsOf(e)),
      dates: (e.dates || []).map((d) => ({ ...d, bookingUrl: nightBookingUrl(reserveNumber, e, d, refsOf(e, d)) })),
    }))
    content.banners = Array.isArray(banners)
      ? banners.map(mapBanner).map((b) => resolveBanner(b, mappedEvents)).filter((b) => b.active && b.image)
      : []
    content.sections = Array.isArray(sections) ? sections.map(mapSection).filter((s) => s.visible) : []
    content.categories = Array.isArray(categories) ? categories.map(mapCategory).filter((c) => c.visible) : []
    content.popup = mapPopup(popup)
    content.storeShowcase = mapStoreShowcase(storeMeta, storeProducts)
    content.storeBanner = mapStoreBanner(storeBanner)
    content.predictor = mapPredictor(predictorMeta, predictorMatches)
    content.shop = mapShop(shop)
    content.whatWeDo = mapWhatWeDo(whatWeDoMeta)
    // Solutions from the DB (visible only); fall back to the static defaults so
    // the What We Do page still has content if the table is empty / API is down.
    const mappedSolutions = Array.isArray(solutionsList) ? solutionsList.map(mapSolution).filter((s) => s.visible) : []
    content.solutions = mappedSolutions.length ? mappedSolutions : defaultContent.solutions
    return { content, events: mappedEvents }
  } catch {
    return null
  }
}

// ---------------- Admin auth ----------------

export async function adminLogin(email, password) {
  const { token } = await request('/api/auth/login', { method: 'POST', body: { email, password } })
  auth.set(token, email)
  return token
}

// ---------------- Admin CRUD ----------------

export const adminApi = {
  getSettings: () => request('/api/settings'),
  saveSettings: (data) => request('/api/settings', { method: 'PUT', body: data, authed: true }),

  listServices: () => request('/api/services'),
  createService: (data) => request('/api/services', { method: 'POST', body: data, authed: true }),
  updateService: (id, data) => request(`/api/services/${id}`, { method: 'PUT', body: data, authed: true }),
  deleteService: (id) => request(`/api/services/${id}`, { method: 'DELETE', authed: true }),

  // ?all=1 includes drafts (events not yet published), which only the admin sees.
  listEvents: () => request('/api/events?all=1', { authed: true }),
  publishEvent: (id, published) =>
    request(`/api/events/${id}/publish`, { method: 'PUT', body: { published }, authed: true }),
  createEvent: (data) => request('/api/events', { method: 'POST', body: data, authed: true }),
  updateEvent: (id, data) => request(`/api/events/${id}`, { method: 'PUT', body: data, authed: true }),
  deleteEvent: (id) => request(`/api/events/${id}`, { method: 'DELETE', authed: true }),

  // Seat maps of the events AS Company hosts (server/src/hostedSeatmap.js).
  listSeatmaps: () => request('/api/hosted-events', { authed: true }),
  getSeatmap: (eventId) => request(`/api/hosted-events/${eventId}/seatmap`, { authed: true }),
  saveSeatmap: (eventId, data) =>
    request(`/api/hosted-events/${eventId}/seatmap`, { method: 'PUT', body: data, authed: true }),
  deleteSeatmap: (eventId) =>
    request(`/api/hosted-events/${eventId}/seatmap`, { method: 'DELETE', authed: true }),
  // Tickets booked from those maps (server/src/bookings.js).
  listBookings: (eventId) => request(`/api/hosted-events/${eventId}/bookings`, { authed: true }),
  markBookingPaid: (bookingId) =>
    request(`/api/hosted-events/bookings/${bookingId}/paid`, { method: 'POST', authed: true }),
  cancelBooking: (bookingId) =>
    request(`/api/hosted-events/bookings/${bookingId}/cancel`, { method: 'POST', authed: true }),
  resendBookingEmail: (bookingId) =>
    request(`/api/hosted-events/bookings/${bookingId}/resend`, { method: 'POST', authed: true }),
  // A paid booking's tickets on WhatsApp, now (server/src/ticketsWhatsApp.js).
  sendBookingWhatsApp: (bookingId) =>
    request(`/api/hosted-events/bookings/${bookingId}/whatsapp`, { method: 'POST', authed: true }),
  // The door scanner of a hosted event (server/src/door.js): its PIN, the
  // live count and the scan log. action: 'create' | 'new-pin' | 'on' | 'off'.
  getDoor: (eventId) => request(`/api/hosted-events/${eventId}/door`, { authed: true }),
  updateDoor: (eventId, action) =>
    request(`/api/hosted-events/${eventId}/door`, { method: 'POST', body: { action }, authed: true }),
  // Sold in person at AS Company: paid in cash, tickets issued at once.
  counterSale: (eventId, data) =>
    request(`/api/hosted-events/${eventId}/counter-sale`, { method: 'POST', body: data, authed: true }),

  listBanners: () => request('/api/banners'),
  createBanner: (data) => request('/api/banners', { method: 'POST', body: data, authed: true }),
  updateBanner: (id, data) => request(`/api/banners/${id}`, { method: 'PUT', body: data, authed: true }),
  deleteBanner: (id) => request(`/api/banners/${id}`, { method: 'DELETE', authed: true }),

  listSections: () => request('/api/sections'),
  createSection: (data) => request('/api/sections', { method: 'POST', body: data, authed: true }),
  updateSection: (id, data) => request(`/api/sections/${id}`, { method: 'PUT', body: data, authed: true }),
  deleteSection: (id) => request(`/api/sections/${id}`, { method: 'DELETE', authed: true }),

  listCategories: () => request('/api/categories'),
  createCategory: (data) => request('/api/categories', { method: 'POST', body: data, authed: true }),
  updateCategory: (id, data) => request(`/api/categories/${id}`, { method: 'PUT', body: data, authed: true }),
  deleteCategory: (id) => request(`/api/categories/${id}`, { method: 'DELETE', authed: true }),

  getPopup: () => request('/api/popup'),
  savePopup: (data) => request('/api/popup', { method: 'PUT', body: data, authed: true }),

  getStoreShowcase: () => request('/api/store-showcase'),
  saveStoreShowcase: (data) => request('/api/store-showcase', { method: 'PUT', body: data, authed: true }),
  getStoreBanner: () => request('/api/store-banner'),
  saveStoreBanner: (data) => request('/api/store-banner', { method: 'PUT', body: data, authed: true }),
  storeBannerCatalog: (search = '', limit = 60) =>
    request(`/api/store-banner/catalog?search=${encodeURIComponent(search)}&limit=${limit}`, { authed: true }),
  storeBannerProductsByIds: (ids = []) =>
    request(`/api/store-banner/catalog?ids=${ids.join(',')}`, { authed: true }),

  listStoreProducts: () => request('/api/store-products'),
  createStoreProduct: (data) => request('/api/store-products', { method: 'POST', body: data, authed: true }),
  updateStoreProduct: (id, data) => request(`/api/store-products/${id}`, { method: 'PUT', body: data, authed: true }),
  deleteStoreProduct: (id) => request(`/api/store-products/${id}`, { method: 'DELETE', authed: true }),


  getWhatWeDo: () => request('/api/what-we-do'),
  saveWhatWeDo: (data) => request('/api/what-we-do', { method: 'PUT', body: data, authed: true }),
  listSolutions: () => request('/api/solutions'),
  createSolution: (data) => request('/api/solutions', { method: 'POST', body: data, authed: true }),
  updateSolution: (id, data) => request(`/api/solutions/${id}`, { method: 'PUT', body: data, authed: true }),
  deleteSolution: (id) => request(`/api/solutions/${id}`, { method: 'DELETE', authed: true }),

  getPredictor: () => request('/api/predictor'),
  savePredictor: (data) => request('/api/predictor', { method: 'PUT', body: data, authed: true }),
  listPredictorMatches: () => request('/api/predictor-matches'),
  createPredictorMatch: (data) => request('/api/predictor-matches', { method: 'POST', body: data, authed: true }),
  updatePredictorMatch: (id, data) => request(`/api/predictor-matches/${id}`, { method: 'PUT', body: data, authed: true }),
  deletePredictorMatch: (id) => request(`/api/predictor-matches/${id}`, { method: 'DELETE', authed: true }),
  listPredictions: () => request('/api/predictions', { authed: true }),
  deletePrediction: (id) => request(`/api/predictions/${id}`, { method: 'DELETE', authed: true }),
  deletePredictions: (ids) =>
    request('/api/predictions/bulk-delete', { method: 'POST', body: { ids }, authed: true }),
  archivePrediction: (id, archived = true) =>
    request(`/api/predictions/${id}/archive`, { method: 'PUT', body: { archived }, authed: true }),
  archiveAllPredictions: () => request('/api/predictions/archive-all', { method: 'POST', authed: true }),

  // Lucky-draw wheel (admin-only tool — no public reads).
  listWheelEntries: () => request('/api/wheel-entries', { authed: true }),
  createWheelEntry: (data) => request('/api/wheel-entries', { method: 'POST', body: data, authed: true }),
  createWheelEntries: (entries) =>
    request('/api/wheel-entries/bulk', { method: 'POST', body: { entries }, authed: true }),
  importWheelEntriesFromPredictions: () =>
    request('/api/wheel-entries/import-predictions', { method: 'POST', authed: true }),
  updateWheelEntry: (id, data) => request(`/api/wheel-entries/${id}`, { method: 'PUT', body: data, authed: true }),
  deleteWheelEntry: (id) => request(`/api/wheel-entries/${id}`, { method: 'DELETE', authed: true }),
  deleteWheelEntries: (ids) =>
    request('/api/wheel-entries/bulk-delete', { method: 'POST', body: { ids }, authed: true }),
  clearWheelEntries: () => request('/api/wheel-entries', { method: 'DELETE', authed: true }),
  markWheelWinner: (id) => request(`/api/wheel-entries/${id}/win`, { method: 'POST', authed: true }),
  resetWheelWins: () => request('/api/wheel-entries/reset-wins', { method: 'POST', authed: true }),

  listContactMessages: () => request('/api/contact-messages', { authed: true }),
  markContactMessageRead: (id, read = true) =>
    request(`/api/contact-messages/${id}/read`, { method: 'PUT', body: { read }, authed: true }),
  deleteContactMessage: (id) =>
    request(`/api/contact-messages/${id}`, { method: 'DELETE', authed: true }),

  startScrape: (data) => request('/api/scrape', { method: 'POST', body: data, authed: true }),
  startEventsScrape: (data) => request('/api/scrape/events', { method: 'POST', body: data || {}, authed: true }),
  getScrape: (id) => request(`/api/scrape/${id}`, { authed: true }),
  getEventsSync: () => request('/api/scrape/events/status', { authed: true }),
  saveEventsSync: (data) =>
    request('/api/scrape/events/schedule', { method: 'PUT', body: data, authed: true }),
  listEventsSyncRuns: () => request('/api/scrape/events/runs', { authed: true }),
  getEventsSyncRun: (id) => request(`/api/scrape/events/runs/${id}`, { authed: true }),

  upload: async (file) => {
    const form = new FormData()
    form.append('file', file)
    return request('/api/uploads', { method: 'POST', form, authed: true })
  },
}

// Download an authed file (the API requires a Bearer token, so we can't use a
// plain <a href>): fetch it as a blob and trigger a browser download.
async function downloadAuthed(path, filename, { method = 'GET', body } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${auth.token()}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let message = 'Download failed'
    try {
      message = (await res.json()).error || message
    } catch {
      /* ignore */
    }
    throw new Error(message)
  }
  const blob = await res.blob()
  const objectUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = objectUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(objectUrl)
}

export const downloadScrapeFile = (id, name) =>
  downloadAuthed(`/api/scrape/${id}/files/${encodeURIComponent(name)}`, name)

export const downloadScrapeZip = (id) =>
  downloadAuthed(`/api/scrape/${id}/zip`, `scrape-${id}.zip`)

// A paid booking's tickets, one PDF page per seat (server/src/tickets.js).
export const downloadBookingTickets = (booking) =>
  downloadAuthed(`/api/hosted-events/bookings/${booking.id}/tickets.pdf`, `AS-Tickets-${booking.code}.pdf`)

// A watermarked sample ticket from the design on screen, saved or not.
export const downloadTicketPreview = (eventId, ticket) =>
  downloadAuthed(`/api/hosted-events/${eventId}/ticket-preview`, 'ticket-preview.pdf', { method: 'POST', body: { ticket } })
