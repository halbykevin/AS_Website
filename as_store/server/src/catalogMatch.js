// Cross-source identity for the catalog sync: deciding when a listing scraped
// from one shop is a product we already carry from another, so that pulling
// from several businesses never puts the same thing in the catalog twice.
//
// Pure — no database, no I/O — so every rule here is tested on its own
// (test/catalog-match.test.js) and the dry run and the real import share it.
//
// The rule is identifiers, not titles. Shops write titles for search engines
// ("HP Victus 15-fa2013dx: 7 Ultimate Gaming Laptop Features"), and two configs
// of one laptop differ by a single token, so a title match that merges them
// sells the wrong machine at the wrong price. A manufacturer part number or a
// barcode is the same string on every shop that sells the item. Titles are only
// ever used to *flag* a likely duplicate for a person (possibleDuplicates), and
// as a sanity check that two listings sharing an identifier are about the same
// thing at all.

// ---- urls ------------------------------------------------------------------

// Normalize a product URL so re-imports can't create duplicates via trivially
// different forms of the same address: trailing slash, #fragment, www., host
// case, and %-encoding (e.g. %e2%80%b3 vs the literal ″). The result is only an
// identity key for dedupe, never re-fetched.
export function normalizeUrl(raw) {
  if (!raw) return ''
  try {
    const u = new URL(String(raw).trim())
    u.hash = ''
    u.hostname = u.hostname.replace(/^www\./i, '').toLowerCase()
    let path = u.pathname.replace(/\/+$/, '')
    try { path = decodeURIComponent(path) } catch { /* malformed — keep raw */ }
    let search = u.search
    try { search = decodeURIComponent(search) } catch { /* malformed — keep raw */ }
    return `${u.protocol}//${u.hostname}${path}${search}`
  } catch {
    return String(raw).trim()
  }
}

export const hostOf = (url) => {
  try {
    return new URL(String(url)).hostname.replace(/^www\./i, '').toLowerCase()
  } catch {
    return ''
  }
}

// ---- identifiers -----------------------------------------------------------

export const gtinDigits = (raw) => String(raw ?? '').replace(/\D/g, '')

// GTIN-8 / UPC-12 / EAN-13 / GTIN-14 with a valid mod-10 check digit. The same
// rule as isValidGtin in app.js (the admin's write path), kept here so this
// module stays importable without the whole API.
export function isValidGtin(raw) {
  const d = gtinDigits(raw)
  if (![8, 12, 13, 14].includes(d.length)) return false
  if (/^0+$/.test(d)) return false
  const body = d.slice(0, -1).split('').reverse()
  const sum = body.reduce((t, c, i) => t + Number(c) * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === Number(d.slice(-1))
}

// A barcode, compared as GTIN-14: a UPC-12 and the EAN-13 that is the same
// number with a leading zero must meet. Only a value that *is* a number counts —
// "B95WHUA#ABA" contains digits but is not a barcode.
export function gtinKey(raw) {
  const s = String(raw ?? '').trim().replace(/^'/, '')
  if (!s || !/^[\d\s-]+$/.test(s) || !isValidGtin(s)) return ''
  return gtinDigits(s).padStart(14, '0')
}

// Filler shops print where a code should be, and colour/variant words that a
// letters-only code could otherwise collide with.
const JUNK_PART = new Set([
  'NA', 'NONE', 'NULL', 'TBD', 'TBA', 'NOSKU', 'UNDEFINED', 'UNKNOWN', 'DEFAULT', 'SAMPLE',
  'BLACK', 'WHITE', 'SILVER', 'GOLD', 'BLUE', 'GREEN', 'PINK', 'GREY', 'GRAY', 'PURPLE', 'YELLOW',
  'ORANGE', 'BROWN', 'BEIGE', 'SINGLE', 'DOUBLE', 'SMALL', 'MEDIUM', 'LARGE', 'STANDARD', 'GENERIC',
])

// A part number, folded so the same one written two ways meets: case, spaces
// and punctuation are presentation ("VA2432-H-W-2" = "va2432 h w 2"). Returns
// '' for anything too generic to identify a product on its own: short codes,
// short pure numbers (a shop's internal row ids — pacmax's "18458"), and the
// filler shops print when they have none.
export function partKey(raw) {
  const s = String(raw ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
  if (s.length < 5 || s.length > 40 || JUNK_PART.has(s)) return ''
  if (!/[A-Z]/.test(s) && s.length < 8) return ''
  return s
}

// Every identity key a listing (or a stored product) carries, namespaced so a
// barcode and a part number can never be mistaken for each other:
//   G:<gtin14>   a valid barcode — strong
//   P:<part>     a code with letters and digits ("B95WHUA#ABA") — strong
//   N:<code>     letters only ("PD-LSDSR-WH", an accessory maker's house code)
//                or a long all-digit code that is not a valid barcode — weak:
//                either may be one shop's own invention, so it only counts when
//                both sides name the same brand (see agree()).
export function identityKeys({ sku, mpn, gtin, name, brand } = {}) {
  const keys = new Set()
  for (const v of [sku, mpn, gtin]) {
    if (v == null || v === '') continue
    const g = gtinKey(v)
    if (g) keys.add(`G:${g}`)
    const p = partKey(v)
    if (p && !g) keys.add(/[A-Z]/.test(p) && /\d/.test(p) ? `P:${p}` : `N:${p}`)
  }
  const t = titleKey(name, brand)
  if (t) keys.add(t)
  return keys
}

// The same title from the same brand: "Apple USB-C to Lightning Cable (1 m)"
// at two shops, word for word (noise and punctuation aside, in any order).
// Weak, like N: — it only counts with the same brand named on both sides — and
// only for a title specific enough to name one thing: three words or more, one
// of them a number (a capacity, a size, a model). "Slim Pen 2" and "Surface
// Slim Pen 2" differ, so they stay apart and go to the review list instead.
export function titleKey(name, brand) {
  const b = brandKey(brand)
  if (!b || !name) return ''
  const words = [...titleTokens(name, brand)].sort()
  if (words.length < 3 || !words.some((w) => /\d/.test(w))) return ''
  return `T:${b}|${words.join(' ')}`
}

// ---- brands and titles -----------------------------------------------------

export const brandKey = (raw) =>
  String(raw ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

// "HP" and "HP Inc." are one brand; "HP" and "Lenovo" are not. Empty on
// either side is not a conflict — plenty of shops omit the brand.
export function brandsConflict(a, b) {
  const x = brandKey(a)
  const y = brandKey(b)
  if (!x || !y) return false
  return !(x.startsWith(y) || y.startsWith(x))
}

// Words that say nothing about which product a title is: connectives, and the
// search-engine filler shops bolt on ("7 Best Ultimate PC Upgrades").
const TITLE_NOISE = new Set([
  'a', 'an', 'and', 'the', 'for', 'with', 'w', 'of', 'in', 'on', 'to', 'by', 'or', 'new',
  'best', 'top', 'ultimate', 'upgrade', 'upgrades', 'feature', 'features', 'pc',
  'buy', 'online', 'price', 'lebanon', 'original', 'genuine', 'official', 'sale',
])

// Lowercased word tokens of a title, minus noise and the brand itself.
export function titleTokens(name, brand = '') {
  const b = brandKey(brand)
  return new Set(
    String(name ?? '')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t && !TITLE_NOISE.has(t) && t !== b && !(t.length === 1 && !/\d/.test(t))),
  )
}

// ---- the decision ----------------------------------------------------------

const intersects = (a, b) => {
  for (const x of a) if (b.has(x)) return true
  return false
}

// Do a listing and a stored product that share an identifier really describe
// the same thing? Three guards, each cheap and each aimed at a specific way a
// shared code can lie:
//   - the brands, where both are known, must agree;
//   - a weak code (letters only, or digits only) needs both brands present
//     and equal;
//   - the titles must share at least one meaningful word — a cable and a laptop
//     that collide on a short code share none.
export function agree(listing, product, sharedKeys) {
  if (brandsConflict(listing.brand, product.brand)) return { ok: false, why: 'brands differ' }
  const strong = [...sharedKeys].some((k) => k.startsWith('G:') || k.startsWith('P:'))
  if (!strong) {
    const a = brandKey(listing.brand)
    const b = brandKey(product.brand)
    if (!a || !b || brandsConflict(a, b)) return { ok: false, why: 'only a weak code in common, without a shared brand' }
  }
  const ta = titleTokens(listing.name, listing.brand)
  const tb = titleTokens(product.name, product.brand)
  if (ta.size && tb.size && !intersects(ta, tb)) return { ok: false, why: 'titles have nothing in common' }
  return { ok: true }
}

/**
 * Which product elsewhere in the catalog a listing is, if any — for a listing
 * that matched nothing of its own shop (neither by url nor by that shop's SKU).
 * `candidates` are the products sharing one of its identifiers, never from the
 * listing's own host ('' host = made by hand in the admin).
 *
 * Returns one of
 *   { action: 'new' }                      nothing like it
 *   { action: 'match', product }           this listing is that product: an
 *                                          offer for it (see planListings)
 *   { action: 'skip', product, reason }    that product is not the sync's to
 *                                          touch — made or hidden by a person
 *   { action: 'ambiguous', products }      matches several — write nothing
 * plus `rejected`: candidates sharing a code that failed agree(), for review.
 *
 * Who then gets to set the product's price is not decided here — it takes
 * every shop's offer at once (planListings).
 */
export function decideCrossSource(listing, candidates) {
  const rejected = []
  let matches = []
  const strong = new Set()
  for (const c of candidates) {
    const shared = new Set([...listing.keys].filter((k) => c.keys.has(k)))
    if (!shared.size) continue
    const verdict = agree(listing, c, shared)
    if (verdict.ok) {
      matches.push(c)
      if ([...shared].some((k) => k.startsWith('G:') || k.startsWith('P:'))) strong.add(c)
    } else rejected.push({ product: c, why: verdict.why, keys: [...shared] })
  }

  if (!matches.length) return { action: 'new', rejected }
  // Two safe tie-breaks before calling it ambiguous: a barcode or part number
  // outranks a title alone, and one live product outranks its hidden copies
  // (a shop's re-slugs leave delisted twins behind). Anything still several is
  // left alone — guessing would overwrite the wrong product.
  if (matches.length > 1 && strong.size) matches = matches.filter((c) => strong.has(c))
  if (matches.length > 1) {
    const live = matches.filter((c) => c.visible)
    if (live.length === 1) matches = live
  }
  if (matches.length > 1) return { action: 'ambiguous', products: matches, rejected }

  const p = matches[0]
  if (!p.isNew && !p.host) return { action: 'skip', product: p, reason: 'made by hand in the admin', rejected }
  if (!p.isNew && !p.visible && !p.delistedAt) return { action: 'skip', product: p, reason: 'hidden by a person', rejected }
  return { action: 'match', product: p, rejected }
}

// The shops in priority order. Since prices are decided cheapest-first, rank
// only breaks ties (equal price: the shop already listing it, then the higher
// rank), orders the run, and says whose last-known price still counts on a day
// that shop is not scraped — only a ranked (configured, enabled) shop's.
export function rankHosts(priority = []) {
  const ranks = new Map()
  for (const h of priority) {
    const k = String(h || '').toLowerCase().replace(/^www\./, '')
    if (k && !ranks.has(k)) ranks.set(k, ranks.size)
  }
  return (host) => {
    const k = String(host || '').toLowerCase().replace(/^www\./, '')
    return ranks.has(k) ? ranks.get(k) : Number.POSITIVE_INFINITY
  }
}

// ---- the catalog as the import sees it -------------------------------------
// One in-memory index of every product's identity, loaded once per import and
// kept current as the import writes, so a product inserted from the first shop
// is already there to be recognised when the second shop lists it a minute
// later. The real import and the dry run walk the same index through the same
// resolveListing(); the only difference is whether rows get written.
//
// Row: { id, name, brand, sourceUrl, sourceSku, visible, delistedAt, keys:Set }

export function createIndex(rows = []) {
  const index = { rows: new Map(), byUrl: new Map(), bySku: new Map(), byKey: new Map() }
  for (const r of rows) indexPut(index, r)
  return index
}

const addTo = (map, key, id) => {
  if (!map.has(key)) map.set(key, new Set())
  map.get(key).add(id)
}

// Insert a row, or merge into the one with the same id. Identity keys only
// ever accumulate: a code a product was once sold under stays a way to
// recognise it, so a shop that changes its SKU format can't split a product
// another shop is already matched to.
export function indexPut(index, row) {
  const prev = index.rows.get(row.id)
  const next = { ...(prev || {}), ...row }
  next.host = hostOf(next.sourceUrl)
  next.keys = new Set([...(prev?.keys || []), ...(row.keys || [])])
  index.rows.set(row.id, next)
  if (next.sourceUrl && !index.byUrl.has(next.sourceUrl)) index.byUrl.set(next.sourceUrl, row.id)
  if (next.sourceSku && next.host) addTo(index.bySku, `${next.host}\n${next.sourceSku}`, row.id)
  for (const k of next.keys) addTo(index.byKey, k, row.id)
  // A product that moved to another shop's listing must stop answering to the
  // old shop's url and SKU, or that shop's next run would claim it back by url.
  if (prev && prev.sourceUrl && prev.sourceUrl !== next.sourceUrl) {
    if (index.byUrl.get(prev.sourceUrl) === row.id) index.byUrl.delete(prev.sourceUrl)
    if (prev.sourceSku && prev.host) index.bySku.get(`${prev.host}\n${prev.sourceSku}`)?.delete(row.id)
  }
  return next
}

/**
 * Which product, if any, a scraped listing is — the whole identity question in
 * one place, in the order of confidence:
 *   'url'   the product imported from this very page
 *   'sku'   this shop's SKU on exactly one of this shop's products (a shop that
 *           deleted and re-created the page hands it a new url)
 *   then decideCrossSource() against every other shop and the hand-made rows:
 *   'new' | 'match' | 'skip' | 'ambiguous'
 *
 * listing: { url (normalized), rawUrl, host, sku, keys:Set, brand, name, price }
 */
export function resolveListing(index, listing) {
  const byUrl = index.byUrl.get(listing.url) ?? (listing.rawUrl ? index.byUrl.get(listing.rawUrl) : undefined)
  if (byUrl !== undefined) return { kind: 'url', id: byUrl }

  // Ambiguity is no match: if two of this shop's rows carry the SKU, guessing
  // between them would overwrite the wrong product.
  if (listing.sku && listing.host) {
    const ids = index.bySku.get(`${listing.host}\n${listing.sku}`)
    if (ids && ids.size === 1) return { kind: 'sku', id: [...ids][0] }
  }

  if (!listing.keys?.size) return { kind: 'new', rejected: [] }
  const ids = new Set()
  for (const k of listing.keys) for (const id of index.byKey.get(k) || []) ids.add(id)
  const candidates = [...ids].map((id) => index.rows.get(id)).filter((r) => r.host !== listing.host)
  const d = decideCrossSource(listing, candidates)
  return { kind: d.action, ...d, id: d.product?.id }
}

const priced = (price) => Number(price) > 0

/**
 * The whole run's decisions, before anything is written: which product each
 * listing is, and — where several shops sell one product — whose offer sets
 * it. THE CHEAPEST PRICE WINS (the owner's call, 2026-11-30): a product two
 * shops sell is listed at the lower of their two prices, from that shop.
 *
 * Every listing is resolved first, from every shop, and only then are offers
 * compared, so the answer cannot depend on which shop happened to be imported
 * first. Within a product's offers:
 *   - a priced offer beats an unpriced one, and another shop's offer can only
 *     win priced (it never turns a live product into a $0 one);
 *   - equal prices keep the shop already listing it (no churn), then rank;
 *   - the owning shop's LAST KNOWN price still competes on a day that shop was
 *     not scraped (or its scrape was partial) — otherwise running one shop on
 *     its own would replace a cheaper price nobody re-checked. Only a ranked
 *     shop's price stands this way: a shop no longer synced has no say.
 *
 *   listings  [{ host, url, rawUrl, sku, keys, brand, name, price, ... }]
 *   rank      rankHosts(priority)
 *   ranHosts  hosts scraped in this run
 *   partialHosts  hosts whose scrape this run was incomplete
 *
 * Mutates the index to the post-run state (so delistPlan() sees who owns what
 * afterwards; new products get virtual ids 'new:N'). Returns
 *   decisions  [{ id, action: 'update'|'insert'|'takeover'|'adopt'|'keep'|'none',
 *                 winner, offers }]  — one per product something offered for
 *   outcomes   one per listing: { listing, kind, id?, reason?, matched? } where
 *              kind is the decision's action for the winning listing, 'lost'
 *              for an offer that did not win, or 'skip' | 'ambiguous'
 */
export function planListings(index, listings, { rank = () => Number.POSITIVE_INFINITY, ranHosts = new Set(), partialHosts = new Set() } = {}) {
  const offers = new Map()
  const outcomes = new Array(listings.length)
  let virtual = 0

  // First, every listing lends its codes to its own product (the one at its
  // url or under its SKU), so another shop's listing can recognise that
  // product THIS run — even a row imported before its codes were stored.
  for (const L of listings) {
    const own = resolveListing(index, { ...L, keys: new Set() })
    if (own.kind === 'url' || own.kind === 'sku') indexPut(index, { id: own.id, keys: L.keys })
  }

  listings.forEach((L, order) => {
    const r = resolveListing(index, L)
    if (r.kind === 'skip' || r.kind === 'ambiguous') {
      outcomes[order] = { listing: L, kind: r.kind, reason: r.reason || 'matches several products', matched: r.products || [r.product], rejected: r.rejected }
      return
    }
    let id = r.id
    if (r.kind === 'new') {
      id = `new:${++virtual}`
      // Provisionally live, so a later shop's listing of the same thing finds
      // an offer to join rather than a "hidden" product to stay away from.
      indexPut(index, { id, isNew: true, name: L.name, brand: L.brand, sourceUrl: L.url, sourceSku: L.sku, visible: true, delistedAt: null, price: L.price, keys: L.keys })
    }
    if (!offers.has(id)) offers.set(id, [])
    offers.get(id).push({ listing: L, kind: r.kind, order, rejected: r.rejected })
  })

  const decisions = []
  for (const [id, list] of offers) {
    const P = index.rows.get(id)
    // One offer per shop: its own page of the product if it has one, else its
    // first. A shop listing the same product twice is still one offer.
    const byHost = new Map()
    for (const o of list) {
      const prev = byHost.get(o.listing.host)
      if (!prev || (prev.kind === 'match' && o.kind !== 'match')) byHost.set(o.listing.host, o)
    }
    const current = (o) => o.standing || o.kind === 'url' || o.kind === 'sku' || (o.kind === 'new' && P.isNew && o.listing.url === P.sourceUrl)
    const pool = [...byHost.values()].filter((o) => o.kind !== 'match' || priced(o.listing.price))
    const ownerAbsent = P.host && !byHost.has(P.host) && (!ranHosts.has(P.host) || partialHosts.has(P.host))
    if (!P.isNew && P.visible && priced(P.price) && ownerAbsent && Number.isFinite(rank(P.host))) {
      pool.push({ standing: true, host: P.host, price: Number(P.price) })
    }
    const priceOf = (o) => Number(o.standing ? o.price : o.listing.price)
    const hostOfferOf = (o) => (o.standing ? o.host : o.listing.host)
    pool.sort(
      (a, b) =>
        Number(priced(priceOf(b))) - Number(priced(priceOf(a))) ||
        (priced(priceOf(a)) ? priceOf(a) - priceOf(b) : 0) ||
        Number(current(b)) - Number(current(a)) ||
        (rank(hostOfferOf(a)) === rank(hostOfferOf(b)) ? 0 : rank(hostOfferOf(a)) < rank(hostOfferOf(b)) ? -1 : 1) ||
        (a.order ?? -1) - (b.order ?? -1),
    )
    const winner = pool[0] || null

    let action
    if (!winner) action = 'none'
    else if (winner.standing) action = 'keep'
    else if (P.isNew) action = 'insert'
    else if (winner.kind === 'url' || winner.kind === 'sku') action = 'update'
    else if (!P.visible && P.delistedAt) action = 'adopt'
    else action = 'takeover'

    // Why an offer did not set the product — said per offer, for the report.
    const why = (o) => {
      if (!winner) return 'no shop offers it with a price'
      if (o.kind === 'match' && !priced(o.listing.price)) return 'this listing has no price'
      const wp = priceOf(winner)
      const wh = hostOfferOf(winner)
      const stale = winner.standing ? ' (its last known price — not scraped this run)' : ''
      if (!priced(wp)) return `kept on ${wh}`
      if (priced(o.listing.price) && Number(o.listing.price) === wp) return `same price at ${wh}${stale}`
      return `cheaper at ${wh}: $${wp}${stale}`
    }
    // Who it was listed from before this run, for the report.
    const was = { id, name: P.name, host: P.host, price: P.price }
    for (const o of list) {
      const base = { listing: o.listing, id, offerKind: o.kind, rejected: o.rejected }
      outcomes[o.order] = o === winner ? { ...base, kind: action, matched: [was] } : { ...base, kind: 'lost', reason: why(o), matched: [was] }
    }
    decisions.push({ id, action, winner: winner?.standing ? null : winner, offers: list })

    // The index after the run.
    const keys = new Set(list.flatMap((o) => [...o.listing.keys]))
    if (action === 'update' || action === 'takeover' || action === 'adopt' || action === 'insert') {
      const W = winner.listing
      indexPut(index, {
        id,
        name: W.name,
        brand: W.brand || P.brand,
        sourceUrl: W.url,
        sourceSku: W.sku || (action === 'update' ? P.sourceSku : ''),
        price: W.price,
        keys,
        ...(action === 'adopt' ? { visible: true, delistedAt: null } : {}),
        ...(action === 'insert' ? { visible: priced(W.price) } : {}),
      })
    }
  }
  return { decisions, outcomes }
}

/**
 * Delisting for one shop: which of its products to hide (it stopped listing
 * them) and which to bring back (it lists them again). `seen` is the set of
 * normalized urls this run scraped from that shop.
 *
 * Coverage is measured against what we still list from that shop (`active`),
 * not against everything we ever imported from it. Counting the already-hidden
 * rows in the denominator makes the ratio fall permanently the first time a
 * shop shrinks: after pacmax.me went from 1787 products to 384, a complete
 * scrape of all 384 would have scored 21% forever and refused every future run.
 * Against `active` a complete scrape scores 100%, and a half-finished one still
 * scores 50%, which is the case the floor is actually for.
 *
 * Hide only a product that is live and unstamped — those two conditions keep a
 * person's decision from being overwritten in either direction (see
 * db/schema.sql, delisted_at).
 */
export function delistPlan(index, host, seen, floor = 0.5) {
  const owned = [...index.rows.values()].filter((r) => r.sourceUrl && r.host === host)
  const missing = owned.filter((r) => !seen.has(normalizeUrl(r.sourceUrl)))
  const active = owned.filter((r) => !r.delistedAt)
  const plan = { host, checked: active.length, missing, hide: [], restore: [] }
  if (!owned.length) return plan

  const missingActive = missing.filter((r) => !r.delistedAt).length
  const covered = active.length - missingActive
  const ratio = active.length ? covered / active.length : 1
  plan.covered = covered
  plan.ratio = ratio
  if (ratio < floor) {
    plan.aborted =
      `the scrape covered only ${covered} of the ${active.length} product(s) we still list from ` +
      `${host} (${Math.round(ratio * 100)}%, floor ${Math.round(floor * 100)}%) — ` +
      `too incomplete to tell a delisting from a failed crawl`
    return plan
  }
  const gone = new Set(missing)
  plan.hide = missing.filter((r) => r.visible && !r.delistedAt)
  plan.restore = owned.filter((r) => r.delistedAt && !gone.has(r))
  return plan
}

// ---- review: likely duplicates no identifier proves ------------------------

const hasDigit = (t) => /\d/.test(t)

// Listings that were inserted as new but read like a product from another shop:
// the same brand, the same numbers (model, capacity, size — where configs
// differ), and most of the same words. Never merged automatically; this is the
// list a person checks. `pool` is every product to compare against.
export function possibleDuplicates(listings, pool, { minJaccard = 0.6, limit = 200 } = {}) {
  // Inverted index on the numeric tokens: two titles with no number in common
  // cannot pass the "same numbers" rule, so they are never compared.
  const byNum = new Map()
  const prepared = pool.map((p) => {
    const t = titleTokens(p.name, p.brand)
    const nums = [...t].filter(hasDigit)
    for (const n of nums) {
      if (!byNum.has(n)) byNum.set(n, [])
      byNum.get(n).push(p)
    }
    return { p, t, nums: new Set(nums) }
  })
  const prep = new Map(prepared.map((x) => [x.p, x]))

  const out = []
  for (const l of listings) {
    const t = titleTokens(l.name, l.brand)
    const nums = new Set([...t].filter(hasDigit))
    if (!nums.size) continue
    const seen = new Set()
    let best = null
    for (const n of nums) {
      for (const p of byNum.get(n) || []) {
        if (seen.has(p) || p.host === l.host || p.id === l.id) continue
        seen.add(p)
        if (brandsConflict(l.brand, p.brand)) continue
        const q = prep.get(p)
        if (q.nums.size !== nums.size || ![...nums].every((x) => q.nums.has(x))) continue
        let inter = 0
        for (const x of t) if (q.t.has(x)) inter++
        const j = inter / (t.size + q.t.size - inter)
        if (j >= minJaccard && (!best || j > best.score)) best = { listing: l, product: p, score: j }
      }
    }
    if (best) out.push(best)
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}
