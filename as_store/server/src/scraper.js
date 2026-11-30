// Scraper bridge: runs the Python e-commerce scraper (as_store/scraper/scrape.py)
// as a background job, then ingests its products.json into the catalog —
// upserting brands, categories, products and images. Jobs are tracked in
// memory (lost on restart). Admin-only.

import express from 'express'
import { spawn } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { randomUUID, createHash } from 'node:crypto'
import { query } from './db.js'
import { requireAuth } from './auth.js'
import {
  normalizeUrl,
  hostOf,
  identityKeys,
  createIndex,
  indexPut,
  planListings,
  delistPlan,
  rankHosts,
  possibleDuplicates,
} from './catalogMatch.js'
import { classifyProduct } from './catalogCategories.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const SCRAPER_DIR = path.resolve(process.env.SCRAPER_DIR || path.join(__dirname, '..', '..', 'scraper'))
const SCRAPE_DIR = path.resolve(process.env.SCRAPE_DIR || path.join(__dirname, '..', 'scrapes'))
const PYTHON_BIN = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3')

// Where downloaded product photos land — same disk + public base the /api/uploads
// endpoint uses (app.js), so they're served by the existing /uploads static route.
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'))
const PUBLIC_URL = (process.env.PUBLIC_URL || 'http://localhost:8081').replace(/\/$/, '')
fs.mkdirSync(UPLOAD_DIR, { recursive: true })

const LOG_CAP = 120_000
const KEEP_JOBS = 20

fs.mkdirSync(SCRAPE_DIR, { recursive: true })

/** id -> { id, status, log, summary, error, createdAt } */
const jobs = new Map()

export const slugify = (s) =>
  String(s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

// Identity — urls, part numbers, barcodes, and the decision of which product a
// listing is — lives in catalogMatch.js, pure and tested on its own.
export { normalizeUrl, hostOf }

// --- Image self-hosting ----------------------------------------------------
// Product photos are scraped from other shops (pacmax.me etc.). Hotlinking them
// is fragile (they can break/block) and blocks Google Merchant Center, which
// won't accept another merchant's images. So at ingest time we download each
// image onto our own disk (/uploads) and store THAT url instead of the hotlink.

// Shops show their own logo when a product has no photo — pacmax.me serves
// PACMAC.png that way. Importing it would put another shop's logo on our product
// pages, so those URLs are dropped at the door and the storefront falls back to
// the AS placeholder instead. Add more with PLACEHOLDER_IMAGE_PATTERNS
// (comma-separated regexes) without editing this file.
const DEFAULT_PLACEHOLDER_PATTERNS = [
  'pacmac\\.(png|jpe?g|webp)', // pacmax.me's logo, used on their image-less products
  'woocommerce-placeholder',
  '(^|/)placeholder[-_.]',
  'no[-_]?image',
  'coming[-_]?soon',
  'default[-_](product|image)',
]

const placeholderPatterns = [
  ...DEFAULT_PLACEHOLDER_PATTERNS,
  ...String(process.env.PLACEHOLDER_IMAGE_PATTERNS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
].map((p) => {
  try {
    return new RegExp(p, 'i')
  } catch {
    console.warn(`[scraper] ignoring invalid placeholder pattern: ${p}`)
    return null
  }
}).filter(Boolean)

export const isPlaceholderImage = (url) => !!url && placeholderPatterns.some((re) => re.test(String(url)))

const MIME_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
}

// A file is already ours if it lives under our public origin or the /uploads path.
export const isLocalImage = (url) =>
  !!url && (url.startsWith(`${PUBLIC_URL}/uploads/`) || url.startsWith('/uploads/'))

// Filenames are content-addressed by the REMOTE url, so re-runs (and the
// backfill) resolve the same local file — idempotent, no re-download, no dupes.
export const imageHash = (url) =>
  createHash('sha1').update(String(url)).digest('hex').slice(0, 16)

// Cache the uploads listing once per process so the "already downloaded?" check
// is a Map lookup, not a stat (or a scan of every filename) per image.
let uploadListing = null
export function existingForHash(hash) {
  if (!uploadListing) {
    uploadListing = new Map()
    let names = []
    try { names = fs.readdirSync(UPLOAD_DIR) } catch { /* no uploads dir yet */ }
    for (const name of names) {
      const m = /^scrape-([0-9a-f]+)\./.exec(name)
      if (m && !uploadListing.has(m[1])) uploadListing.set(m[1], name)
    }
  }
  return uploadListing.get(hash) || null
}

const extFromUrl = (u) => {
  try {
    const e = path.extname(new URL(u).pathname).toLowerCase()
    return /^\.(jpe?g|png|webp|gif|avif)$/.test(e) ? (e === '.jpeg' ? '.jpg' : e) : ''
  } catch { return '' }
}

// Download a remote image into /uploads and return its local public url.
// Returns null on any failure so the caller can fall back to the hotlink and
// never lose a product's photo over one bad fetch.
export async function localizeImage(remoteUrl) {
  const url = String(remoteUrl || '').trim()
  if (!url || isLocalImage(url)) return url || null
  try {
    const hash = imageHash(url)
    const cached = existingForHash(hash)
    if (cached) return `${PUBLIC_URL}/uploads/${cached}`

    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AS-Store-image-fetch)' },
    })
    if (!res.ok) return null
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (type && !type.startsWith('image/')) return null
    const buf = Buffer.from(await res.arrayBuffer())
    if (!buf.length) return null

    const ext = MIME_EXT[type] || extFromUrl(url) || '.jpg'
    const filename = `scrape-${hash}${ext}`
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), buf)
    if (uploadListing) uploadListing.set(hash, filename)
    return `${PUBLIC_URL}/uploads/${filename}`
  } catch {
    return null
  }
}

const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d)

// Decode HTML entities (&amp; &gt; &#39; …) that leak into scraped text. Runs
// twice to also handle double-encoded values (&amp;gt;).
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
export function decodeEntities(str) {
  if (!str) return ''
  let s = String(str)
  for (let i = 0; i < 2; i++) {
    s = s.replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : m
      }
      const v = NAMED_ENTITIES[e.toLowerCase()]
      return v != null ? v : m
    })
  }
  return s
}

// Shops often append their own name to product titles (e.g. "MSI Katana …
// Black Pacmax.me"). Strip a trailing occurrence of the source URL's hostname,
// or of its bare label when a real separator precedes it.
export function stripSiteSuffix(name, sourceUrl) {
  if (!name) return name
  let host = ''
  try {
    host = new URL(String(sourceUrl)).hostname.replace(/^www\./i, '').toLowerCase()
  } catch {
    /* no usable URL — nothing to strip */
  }
  if (!host) return name
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  let out = String(name).replace(new RegExp(`[\\s\\-–—|,:]*${esc(host)}\\s*$`, 'i'), '')
  const label = host.split('.')[0]
  if (label.length >= 3) {
    out = out.replace(new RegExp(`\\s*[\\-–—|,:]+\\s*${esc(label)}\\s*$`, 'i'), '')
  }
  out = out.replace(/[\s,\-–—|:]+$/, '').trim()
  return out || name
}

// Derive a short tagline from a (now markdown) description: the first real
// paragraph, skipping ## headings and - bullet lines and stripping any leftover
// markdown markers.
export function taglineFromDescription(description) {
  for (const raw of String(description || '').split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || line.startsWith('-') || line.startsWith('*')) continue
    const clean = line.replace(/[*_`]/g, '').trim()
    if (clean.length <= 120) return clean
    // Cut on a word boundary so it never ends mid-word (e.g. "…and AI-").
    return clean.slice(0, 120).replace(/\s+\S*$/, '').trim() + '…'
  }
  return ''
}

// A scraped category is often a "A > B > C" breadcrumb (HTML-encoded). Decode it
// and keep the most specific (leaf) segment as the category name.
export function cleanCategoryName(raw) {
  const decoded = decodeEntities(raw)
  const segs = decoded.split(/[>›»→|]/).map((x) => x.trim()).filter(Boolean)
  return (segs.length ? segs[segs.length - 1] : decoded).trim()
}

function buildArgs(opts, outDir) {
  const mode =
    opts.mode === 'single' ? '--url'
    : opts.mode === 'crawl' ? '--crawl'
    : opts.mode === 'site' ? '--site'
    : '--auto'
  const args = ['scrape.py', mode, opts.url, '--out', outDir, '--name', 'products', '--format', 'json']

  if (opts.render) args.push('--render')
  if (opts.ignoreRobots) args.push('--no-robots')
  if (!opts.allPages) args.push('--no-pagination')

  const limit = Math.floor(num(opts.limit, 0))
  if (limit > 0) args.push('--limit', String(limit))
  args.push('--workers', String(Math.min(16, Math.max(1, Math.floor(num(opts.workers, 10))))))
  args.push('--delay', String(Math.max(0, num(opts.delay, 0.2))))

  return args
}

// ---- Delisting: what the source shop no longer sells -----------------------
// The upsert is additive, so on its own the catalog only ever grows: a product
// the shop dropped keeps selling here, at a price nobody honours any more.
// Delisting makes a full-site sync a mirror instead — per shop, each with its
// own coverage guard (delistPlan in catalogMatch.js).
//
// Hiding, never deleting. `visible = false` takes it off the storefront, the
// app, search and the sitemap — which is what "removed" means to a customer —
// while the row, its photos and the link from every past order survive, and a
// wrong call costs one click to undo. See db/schema.sql (`delisted_at`).

// Every product's identity, as the import needs it. Read once per run.
export async function loadCatalogIndex() {
  const { rows } = await query(
    `SELECT p.id, p.name, p.price, p.visible, p.delisted_at, p.source_url, p.source_sku, p.source_keys,
            p.mpn, p.gtin, COALESCE(b.name, '') AS brand
       FROM products p LEFT JOIN brands b ON b.id = p.brand_id
      ORDER BY p.id`,
  )
  return createIndex(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      brand: r.brand,
      // The live price: what another shop's offer has to beat (cheapest wins).
      price: Number(r.price) || 0,
      sourceUrl: r.source_url || '',
      sourceSku: r.source_sku || '',
      visible: r.visible,
      delistedAt: r.delisted_at,
      // The codes the shop(s) sold it under, plus whatever staff typed into
      // the product's own MPN/GTIN — so a product made by hand with its barcode
      // filled in is never imported a second time from a shop.
      keys: new Set([
        ...(r.source_keys || []),
        ...identityKeys({ sku: r.source_sku, mpn: r.mpn, gtin: r.gtin, name: r.name, brand: r.brand }),
      ]),
    })),
  )
}

// ---- Ingest a scraped products.json array into the catalog ----
async function uniqueSlug(base) {
  const root = slugify(base) || 'product'
  let slug = root
  let n = 2
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { rows } = await query(`SELECT 1 FROM products WHERE slug = $1 LIMIT 1`, [slug])
    if (!rows[0]) return slug
    slug = `${root}-${n++}`
  }
}

// Category hierarchy: prefer the breadcrumb path (parent → leaf), fall back to
// the flat JSON-LD category. Cleaned, blanks dropped, de-duped by slug (avoids
// a self-parent), capped at 2 levels.
function categoryPathNames(p) {
  const rawPath =
    Array.isArray(p.category_path) && p.category_path.length
      ? p.category_path
      : Array.isArray(p.categories) && p.categories.length
        ? [cleanCategoryName(p.categories[0])]
        : []
  const names = []
  const seen = new Set()
  for (const nm of rawPath) {
    const clean = cleanCategoryName(nm)
    const s = slugify(clean)
    if (clean && s && !seen.has(s)) {
      seen.add(s)
      names.push(clean)
    }
    if (names.length >= 2) break
  }
  return names
}

// Build each level, link child → parent, return the LEAF (most specific) id.
// Only ever inserts a missing slug: an existing category keeps its name, image
// and parent (see OFFLINE-IMPORT.md, the category safety net).
async function upsertCategoryPath(names) {
  let parentId = null
  let categoryId = null
  for (const nm of names) {
    const { rows } = await query(
      `INSERT INTO categories (name, slug, parent_id) VALUES ($1,$2,$3)
       ON CONFLICT (slug) DO UPDATE SET
          name = categories.name,
          parent_id = COALESCE(categories.parent_id, EXCLUDED.parent_id)
       RETURNING id`,
      [nm, slugify(nm), parentId],
    )
    parentId = rows[0].id
    categoryId = rows[0].id
  }
  return categoryId
}

async function upsertBrand(name) {
  const slug = slugify(name)
  if (!name || !slug) return null
  const { rows } = await query(
    `INSERT INTO brands (name, slug) VALUES ($1,$2)
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    [name, slug],
  )
  return rows[0].id
}

// Images (cap to keep galleries sane) — download each onto our own /uploads so
// we never hotlink the source shop. Falls back to the remote url if a download
// fails so a product still shows a photo. Non-destructive (ON CONFLICT DO
// NOTHING) so admin-added images survive a re-scrape.
async function addImages(productId, images, title) {
  let sort = 0
  for (const remote of images.slice(0, 8)) {
    const url = (await localizeImage(remote)) || remote
    await query(
      `INSERT INTO product_images (product_id, url, alt, sort)
       VALUES ($1,$2,$3,$4) ON CONFLICT (product_id, url) DO NOTHING`,
      [productId, url, title, sort++],
    )
  }
}

// One scraped record, decoded and normalized once, for both the decision and
// the write.
function prepareListing(p) {
  const name = stripSiteSuffix(decodeEntities(p?.name || '').trim(), p?.url)
  const price = num(p?.price, 0) || 0
  const description = decodeEntities(p?.description || '').trim()
  // Spec rows arrive as [[label, value], ...]; keep only clean 2-string pairs.
  const specs = Array.isArray(p?.specs)
    ? p.specs
        .filter((r) => Array.isArray(r) && r.length >= 2)
        .map((r) => [decodeEntities(String(r[0])).trim(), decodeEntities(String(r[1])).trim()])
        .filter((r) => r[0] && r[1])
    : []
  const url = normalizeUrl(p?.url || '')
  const allImages = Array.isArray(p?.images) ? p.images.filter(Boolean) : []
  const images = allImages.filter((u) => !isPlaceholderImage(u))
  const sku = decodeEntities(String(p?.sku ?? '')).trim()
  const text = (v) => decodeEntities(String(v ?? '')).trim()
  const brand = text(p?.brand)
  // The shop's own category trail when it has one; otherwise read one off the
  // title, into the store's own categories (catalogCategories.js). What that
  // cannot file either is imported hidden — never live without a category.
  let categoryNames = categoryPathNames(p || {})
  let unfiled = Boolean(p?.unfiled)
  if (!categoryNames.length && !unfiled) {
    const c = classifyProduct({ name, brand })
    if (c) categoryNames = c.path
    else unfiled = true
  }
  return {
    empty: !name && !price,
    title: name || 'Untitled product',
    name: name || 'Untitled product',
    unfiled: unfiled && !categoryNames.length,
    price,
    description,
    tagline: taglineFromDescription(description),
    specs,
    url,
    rawUrl: String(p?.url || ''),
    host: hostOf(url),
    images,
    placeholders: allImages.length - images.length,
    sku,
    brand,
    categoryNames,
    // The shop's SKU plus the manufacturer's MPN/GTIN when the page has them —
    // what lets a second shop's listing be recognised as this product.
    keys: identityKeys({ sku, mpn: text(p?.mpn), gtin: text(p?.gtin), name, brand }),
  }
}

// Group a file's products by shop, in import order: the priority list first,
// then any other shop in the order it appears in the file (a stable sort over
// equal Infinity ranks); products with no url last.
function groupByHost(products, rank) {
  const groups = new Map()
  for (const p of products) {
    const h = hostOf(p?.url || '')
    if (!groups.has(h)) groups.set(h, [])
    groups.get(h).push(p)
  }
  // Infinity === Infinity, so unranked shops compare equal and keep file order.
  const cmp = (a, b) => (a === b ? 0 : a < b ? -1 : 1)
  return [...groups.entries()]
    .map(([h, items], i) => ({ h, items, i }))
    .sort((a, b) => cmp(!a.h, !b.h) || cmp(rank(a.h), rank(b.h)) || a.i - b.i)
    .map(({ h, items }) => [h, items])
}

// Identity keys only accumulate (see indexPut in catalogMatch.js).
const setKeys = (param) =>
  `source_keys = ARRAY(SELECT DISTINCT k FROM unnest(COALESCE(source_keys, '{}') || ${param}::text[]) AS k)`

/**
 * Import scraped products — from one shop or several — into the catalog.
 *
 * Plan, then write. planListings() (catalogMatch.js) resolves every listing
 * of every shop first — its own url, else its own shop's SKU, else the same
 * product from another shop by part number / barcode — and only then decides,
 * per product, whose offer sets it: THE CHEAPEST (the owner's call,
 * 2026-11-30). A product two shops sell is ONE product, at the lower price,
 * listed from that shop. `priority` (hosts, best first) only breaks ties and
 * says whose last-known price still counts on a day that shop isn't scraped.
 *
 * Then each shop's delisting, against who owns what after the run: a product
 * one shop dropped but another still sells has already moved to that shop, so
 * it is never hidden.
 *
 * `dryRun` walks exactly the same plan against the same in-memory catalog and
 * writes nothing — the preview is the real decision, not an estimate of it.
 */
export async function ingestProducts(
  products,
  { delist = false, delistFloor = 0.5, priority = [], delistSkip = [], dryRun = false } = {},
) {
  const list = Array.isArray(products) ? products : []
  const rank = rankHosts(priority)
  const noDelist = new Set(delistSkip.map((h) => String(h).toLowerCase().replace(/^www\./, '')))
  const index = await loadCatalogIndex()

  // Every listing, prepared once, in import order: shops by rank, then file order.
  const groups = groupByHost(list, rank)
  const hostsInRun = groups.map(([h]) => h).filter(Boolean)
  const all = groups.flatMap(([, group]) => group.map(prepareListing))
  const listings = all.filter((L) => !L.empty)

  const summary = {
    products: list.length,
    created: 0,
    updated: 0,
    skipped: all.length - listings.length,
    placeholders: listings.reduce((t, L) => t + L.placeholders, 0),
    unpriced: 0,
    unfiled: 0,
    brands: 0,
    categories: 0,
    // Listings that were another shop's product: not used because another shop
    // is cheaper (duplicates), its own product moved to a cheaper shop (outbid),
    // matched several (ambiguous), revived a product its shop dropped (adopted),
    // or set the price as the cheapest (takenOver).
    cross: { duplicates: 0, outbid: 0, ambiguous: 0, adopted: 0, takenOver: 0 },
    hosts: [],
    delisted: null,
    review: { possible: [], collisions: [], unfiled: [] },
    dryRun,
  }
  const H = new Map()
  for (const host of groups.map(([h]) => h)) {
    const h = {
      host: host || '(no url)',
      rank: rank(host),
      products: 0,
      created: 0,
      updated: 0,
      skipped: 0,
      duplicates: 0,
      outbid: 0,
      ambiguous: 0,
      adopted: 0,
      takenOver: 0,
      unfiled: 0,
      examples: [],
      delisted: null,
    }
    H.set(host, h)
    summary.hosts.push(h)
  }
  for (const L of all) {
    const h = H.get(L.host)
    h.products++
    if (L.empty) h.skipped++
  }

  // ---- 1. plan -------------------------------------------------------------
  const { decisions, outcomes } = planListings(index, listings, {
    rank,
    ranHosts: new Set(hostsInRun),
    // A shop whose scrape we can't trust to be whole: not listing a product
    // proves nothing, so its last-known price keeps standing.
    partialHosts: new Set(delist ? [...noDelist] : hostsInRun),
  })

  // ---- 2. the report, from the plan -----------------------------------------
  const brief = (rows) => (rows || []).filter(Boolean).map((x) => ({ id: x.id, name: x.name, host: x.host || 'made by hand' }))
  outcomes.forEach((o) => {
    const L = o.listing
    const h = H.get(L.host)
    for (const x of o.rejected || []) {
      if (summary.review.collisions.length >= 200) break
      summary.review.collisions.push({
        listing: { name: L.name, url: L.url },
        product: { id: x.product.id, name: x.product.name, host: x.product.host || 'made by hand' },
        why: x.why,
        keys: x.keys,
      })
    }
    const example = (kind, extra = {}) => {
      if (h.examples.length < 100) h.examples.push({ kind, name: L.name, url: L.url, ...extra })
    }
    switch (o.kind) {
      case 'update': h.updated++; summary.updated++; break
      case 'insert': h.created++; summary.created++; if (h.examples.filter((e) => e.kind === 'new').length < 25) example('new'); break
      case 'adopt': h.adopted++; summary.cross.adopted++; example('adopt', { matched: brief([o.matched?.[0] || index.rows.get(o.id)]) }); break
      case 'takeover': h.takenOver++; summary.cross.takenOver++; example('takeover', { matched: brief([index.rows.get(o.id)]), price: L.price }); break
      case 'lost': {
        const own = o.offerKind === 'url' || o.offerKind === 'sku'
        const key = own ? 'outbid' : 'duplicates'
        h[key]++
        summary.cross[key]++
        example(own ? 'outbid' : 'skip', { matched: brief(o.matched), reason: o.reason, price: L.price })
        break
      }
      case 'skip': h.duplicates++; summary.cross.duplicates++; example('skip', { matched: brief(o.matched), reason: o.reason }); break
      case 'ambiguous': h.ambiguous++; summary.cross.ambiguous++; example('ambiguous', { matched: brief(o.matched), reason: o.reason }); break
    }
  })

  // ---- 3. write ---------------------------------------------------------------
  const brandSlugs = new Set()
  const catSlugs = new Set()
  const realId = new Map() // virtual 'new:N' -> products.id
  const inserted = []

  // For what a product is filed under, the highest-priority shop that files
  // it: pacmax's own tree before a title-classified guess. For the price, the
  // winner — whichever shop that is.
  const byRank = (offers) => [...offers].sort((a, b) => (rank(a.listing.host) === rank(b.listing.host) ? a.order - b.order : rank(a.listing.host) < rank(b.listing.host) ? -1 : 1))
  const filedBy = (offers) => byRank(offers).find((o) => o.listing.categoryNames.length)?.listing
  const brandBy = (W, offers) => W.brand || byRank(offers).find((o) => o.listing.brand)?.listing.brand || ''
  const imagesBy = (W, offers) => (W.images.length ? W.images : byRank(offers).find((o) => o.listing.images.length)?.listing.images || [])

  const ordered = decisions.filter((d) => d.winner).sort((a, b) => a.winner.order - b.winner.order)
  for (const d of ordered) {
    const W = d.winner.listing
    const keys = [...new Set(d.offers.flatMap((o) => [...o.listing.keys]))]
    const filer = d.action === 'update' ? W : filedBy(d.offers)
    const categoryNames = filer?.categoryNames || []
    const brand = d.action === 'update' ? W.brand : brandBy(W, d.offers)
    if (d.action === 'update' || d.action === 'insert') {
      if (brand && slugify(brand)) brandSlugs.add(slugify(brand))
      for (const nm of categoryNames) catSlugs.add(slugify(nm))
    }

    if (d.action === 'insert') {
      // Shops hide the price on "call us" items; the scrape brings those in at
      // 0, and a live product priced $0.00 is worse than no product. Import it
      // hidden so it lands in the admin to be priced — and the same for one
      // no shop and no rule could file. Only ever decided here, on INSERT: a
      // re-import never flips the visibility you chose.
      const isPriced = W.price > 0
      const isFiled = categoryNames.length > 0
      if (!isPriced) summary.unpriced++
      if (!isFiled) {
        summary.unfiled++
        H.get(W.host).unfiled++
        if (summary.review.unfiled.length < 500) summary.review.unfiled.push({ name: W.name, url: W.url })
      }
      let id = d.id
      if (!dryRun) {
        const brandId = await upsertBrand(brand)
        const categoryId = await upsertCategoryPath(categoryNames)
        const slug = await uniqueSlug(W.name)
        const { rows } = await query(
          `INSERT INTO products (name, slug, tagline, description, specs, price, category_id, brand_id, source_url, is_new, visible, source_sku, source_keys)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,true,$10,$11,$12::text[]) RETURNING id`,
          [W.name, slug, W.tagline, W.description, JSON.stringify(W.specs), W.price, categoryId, brandId, W.url, isPriced && isFiled, W.sku, keys],
        )
        id = rows[0].id
        realId.set(d.id, id)
        await addImages(id, imagesBy(W, d.offers), W.name)
      }
      if (!isPriced || !isFiled) indexPut(index, { id: d.id, visible: false })
      inserted.push(index.rows.get(d.id))
      continue
    }

    if (dryRun) continue

    if (d.action === 'update') {
      const brandId = await upsertBrand(W.brand)
      const categoryId = await upsertCategoryPath(W.categoryNames)
      // source_sku only ever fills in, never blanks: a shop that stops
      // printing a SKU must not cost us the key that survives its next re-slug.
      const { rowCount } = await query(
        `UPDATE products SET name=$2, tagline=$3, description=$4, specs=$5::jsonb, price=$6,
           category_id=COALESCE($7, category_id), brand_id=COALESCE($8, brand_id), source_url=$9,
           source_sku=COALESCE(NULLIF($10, ''), source_sku), ${setKeys('$11')}
         WHERE id=$1`,
        [d.id, W.name, W.tagline, W.description, JSON.stringify(W.specs), W.price, categoryId, brandId, W.url, W.sku, keys],
      )
      if (rowCount) await addImages(d.id, W.images, W.name)
      continue
    }

    // takeover / adopt: the cheapest shop's listing now sets the product. It
    // keeps its category, brand and photos when it has them — it is already
    // filed, and a second shop's gallery bolted on reads as two products.
    const adopt = d.action === 'adopt'
    const categoryId = await upsertCategoryPath(categoryNames)
    const brandId = await upsertBrand(brand)
    const { rowCount } = await query(
      `UPDATE products SET name=$2, tagline=$3, description=$4, specs=$5::jsonb, price=$6,
         source_url=$7, source_sku=$8, ${setKeys('$9')},
         category_id=COALESCE(category_id, $10), brand_id=COALESCE(brand_id, $11)
         ${adopt ? ', visible = true, delisted_at = NULL' : ''}
       WHERE id=$1`,
      [d.id, W.name, W.tagline, W.description, JSON.stringify(W.specs), W.price, W.url, W.sku, keys, categoryId, brandId],
    )
    const { rows: pics } = await query(`SELECT 1 FROM product_images WHERE product_id = $1 LIMIT 1`, [d.id])
    if (rowCount && !pics[0]) await addImages(d.id, imagesBy(W, d.offers), W.name)
  }

  // ---- 4. delisting, per shop, against who owns what now -----------------------
  if (delist) {
    const seen = new Map()
    for (const L of all) {
      if (!L.url || !L.host) continue
      if (!seen.has(L.host)) seen.set(L.host, new Set())
      seen.get(L.host).add(L.url)
    }
    for (const host of hostsInRun) {
      const h = H.get(host)
      if (noDelist.has(host)) {
        h.delisted = { host, skipped: true }
        continue
      }
      const plan = delistPlan(index, host, seen.get(host) || new Set(), delistFloor)
      let hidden = plan.hide.length
      let restored = plan.restore.length
      if (!plan.aborted) {
        const ids = (rows) => rows.map((x) => realId.get(x.id) ?? x.id).filter((x) => Number.isInteger(x))
        if (!dryRun && plan.hide.length) {
          const { rowCount } = await query(
            `UPDATE products SET visible = false, delisted_at = now()
              WHERE id = ANY($1::int[]) AND visible = true AND delisted_at IS NULL`,
            [ids(plan.hide)],
          )
          hidden = rowCount
        }
        if (!dryRun && plan.restore.length) {
          const { rowCount } = await query(
            `UPDATE products SET visible = true, delisted_at = NULL WHERE id = ANY($1::int[])`,
            [ids(plan.restore)],
          )
          restored = rowCount
        }
        const now = new Date()
        for (const x of plan.hide) indexPut(index, { id: x.id, visible: false, delistedAt: now })
        for (const x of plan.restore) indexPut(index, { id: x.id, visible: true, delistedAt: null })
      }
      h.delisted = {
        host,
        checked: plan.checked,
        covered: plan.covered,
        ratio: plan.ratio,
        missing: plan.missing.length,
        hidden: plan.aborted ? 0 : hidden,
        restored: plan.aborted ? 0 : restored,
        hiddenNames: plan.aborted ? [] : plan.hide.map((x) => x.name),
        aborted: plan.aborted,
      }
    }
    const done = summary.hosts.map((x) => x.delisted).filter((d) => d && !d.skipped)
    const sum = (k) => done.reduce((t, d) => t + (d[k] || 0), 0)
    const skippedHosts = summary.hosts.filter((x) => x.delisted?.skipped).map((x) => x.host)
    summary.delisted = {
      hosts: done.map((d) => d.host),
      checked: sum('checked'),
      hidden: sum('hidden'),
      restored: sum('restored'),
      missing: sum('missing'),
      skippedHosts,
      aborted:
        done.filter((d) => d.aborted).map((d) => d.aborted).join('; ') ||
        (!done.length && !skippedHosts.length ? 'the scrape produced no usable product urls' : undefined),
    }
  }

  summary.brands = brandSlugs.size
  summary.categories = catSlugs.size
  summary.categorySlugs = [...catSlugs]
  // What no identifier proves but a person should look at: new products that
  // read like one another shop already supplies.
  summary.review.possible = possibleDuplicates(inserted, [...index.rows.values()]).map((d) => ({
    score: Math.round(d.score * 100) / 100,
    listing: { id: realId.get(d.listing.id) ?? d.listing.id, name: d.listing.name, host: d.listing.host },
    product: { id: realId.get(d.product.id) ?? d.product.id, name: d.product.name, host: d.product.host || 'made by hand' },
  }))
  return summary
}

function jobView(j) {
  return { id: j.id, status: j.status, log: j.log, summary: j.summary, error: j.error }
}

function prune() {
  try {
    const dirs = fs
      .readdirSync(SCRAPE_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => ({ name: d.name, t: fs.statSync(path.join(SCRAPE_DIR, d.name)).mtimeMs }))
      .sort((a, b) => b.t - a.t)
    for (const d of dirs.slice(KEEP_JOBS)) {
      fs.rmSync(path.join(SCRAPE_DIR, d.name), { recursive: true, force: true })
    }
  } catch {
    /* ignore */
  }
}

export const scraperRouter = express.Router()
// Scoped to /api/scrape on purpose: this router is mounted at the root, so an
// unscoped `use` would put admin auth in front of every route mounted after it
// (it shadowed the whole customer notifications API) and turn 404s into 401s.
scraperRouter.use('/api/scrape', requireAuth)

scraperRouter.post('/api/scrape', (req, res) => {
  const opts = req.body || {}
  if (!opts.url || !/^https?:\/\//i.test(opts.url)) {
    return res.status(400).json({ error: 'A valid http(s) URL is required' })
  }

  const id = randomUUID()
  const outDir = path.join(SCRAPE_DIR, id)
  fs.mkdirSync(outDir, { recursive: true })

  const job = { id, status: 'running', log: '', summary: null, error: null, createdAt: Date.now() }
  jobs.set(id, job)
  const append = (chunk) => {
    job.log = (job.log + chunk.toString()).slice(-LOG_CAP)
  }

  const args = buildArgs(opts, outDir)
  append(`$ ${PYTHON_BIN} ${args.join(' ')}\n`)

  let proc
  try {
    // PYTHONUNBUFFERED: piped stdout is block-buffered by default, which makes
    // the run log arrive in rare big chunks instead of streaming line by line.
    proc = spawn(PYTHON_BIN, args, {
      cwd: SCRAPER_DIR,
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    })
  } catch (e) {
    job.status = 'error'
    job.error = `Failed to launch Python: ${e.message}`
    return res.status(202).json(jobView(job))
  }

  proc.stdout.on('data', append)
  proc.stderr.on('data', append)
  proc.on('error', (e) => {
    job.status = 'error'
    job.error = `Failed to launch Python (${PYTHON_BIN}): ${e.message}`
  })
  proc.on('close', async (code) => {
    if (job.status === 'error') return
    try {
      const file = path.join(outDir, 'products.json')
      if (!fs.existsSync(file)) {
        job.status = 'error'
        job.error = 'The scraper produced no products. Check the URL/log above.'
        append(`\n[exit ${code}] no products.json written.`)
        return
      }
      const products = JSON.parse(fs.readFileSync(file, 'utf8'))
      append(`\nIngesting ${products.length} scraped product(s) into the catalog…\n`)
      // Delisting is only meaningful for a run that saw the whole shop: a
      // single-product or --limit run legitimately returns a fraction of the
      // catalog, and treating the rest as gone would empty the store. Opt-in,
      // and only where the request could have covered everything.
      const delist = Boolean(opts.delist) && opts.mode === 'site' && !(Math.floor(num(opts.limit, 0)) > 0)
      job.summary = await ingestProducts(products, { delist })
      job.status = 'done'
      const s = job.summary
      append(
        `Done. ${s.created} new, ${s.updated} updated, ${s.skipped} skipped · ` +
          `${s.brands} brand(s), ${s.categories} categor(ies).\n`,
      )
      const x = s.cross
      if (x.duplicates || x.outbid || x.ambiguous || x.adopted || x.takenOver) {
        append(
          `Across shops (cheapest price wins): ${x.duplicates} not used, another shop is cheaper or the same` +
            (x.takenOver ? `, ${x.takenOver} now priced from this shop` : '') +
            (x.outbid ? `, ${x.outbid} moved to a cheaper shop` : '') +
            (x.adopted ? `, ${x.adopted} revived from a delisted product` : '') +
            (x.ambiguous ? `, ${x.ambiguous} matching several products (left alone)` : '') +
            '.\n',
        )
      }
      if (s.unfiled) append(`${s.unfiled} new product(s) could not be filed into a category — imported hidden.\n`)
      if (s.delisted) {
        append(
          s.delisted.aborted
            ? `Delisting skipped — ${s.delisted.aborted}\n`
            : `Delisted: ${s.delisted.hidden} hidden, ${s.delisted.restored} restored.\n`,
        )
      }
    } catch (e) {
      job.status = 'error'
      job.error = e.message
      append(`\n[ingest error] ${e.message}\n`)
    } finally {
      prune()
    }
  })

  res.status(202).json(jobView(job))
})

scraperRouter.get('/api/scrape/:id', (req, res) => {
  const job = jobs.get(req.params.id)
  if (!job) return res.status(404).json({ error: 'Job not found' })
  res.json(jobView(job))
})
