// The rules behind /cart/add?items=<id>:<qty>,… — pure, so they are tested
// (test/cart-link.test.js) and the page only fetches and dispatches.
//
// A link carries product ids and quantities, nothing else. Prices, names and
// bounds are always read from the API, never from the URL: a link can be
// edited by anyone it is forwarded to, and the checkout would otherwise show a
// figure the server then refuses to charge.

import { clampQty } from '../store/cartSlice.js'

// A bag of more lines than this is not something anyone sends in a chat.
export const MAX_LINK_ITEMS = 10

// "812:1,77:2" → [{ id: 812, qty: 1 }, { id: 77, qty: 2 }]. A missing qty is
// null (the product's own minimum decides). Malformed entries are dropped, a
// repeated id keeps its last quantity, and the order of first appearance holds.
export function parseCartItems(raw) {
  const byId = new Map()
  for (const part of String(raw || '').split(',').slice(0, 50)) {
    const m = part.trim().match(/^(\d{1,9})(?::(\d{1,6}(?:\.\d{1,2})?))?$/)
    if (!m) continue
    const id = Number(m[1])
    const qty = m[2] === undefined ? null : Number(m[2])
    if (!id || (qty !== null && !(qty > 0))) continue
    byId.set(id, { id, qty })
  }
  return [...byId.values()].slice(0, MAX_LINK_ITEMS)
}

// Only the campaign tags travel on to checkout — whatever else is on the URL
// (the items, anything appended along the way) stays behind.
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']
export function utmQuery(searchParams) {
  const out = new URLSearchParams()
  for (const k of UTM_KEYS) {
    const v = searchParams?.get?.(k)
    if (v) out.set(k, String(v).slice(0, 100))
  }
  const s = out.toString()
  return s ? `?${s}` : ''
}

const isListed = (p) => p && (p.visible !== false || p.exclusive)
const isPriced = (p) => !p.callForPrice && p.price != null && Number(p.price) > 0

/**
 * Decide what a link puts in the bag.
 *
 * @param requests  parseCartItems() output
 * @param products  Map<id, product JSON | null> — null when the API had none
 * @returns { lines: [{ product, qty }], replaceBag, notes: string[] }
 */
export function planCartAdd(requests, products) {
  const notes = []
  let missing = 0
  const sellable = []

  for (const req of requests) {
    const p = products.get(req.id)
    // Hidden means not for sale — except an exclusive product, which is hidden
    // precisely so that only a link reaches it (mirrors loadProduct()).
    if (!isListed(p)) {
      missing++
      continue
    }
    if (!isPriced(p)) {
      notes.push(`${p.name} is priced on request — message us on WhatsApp for a quote.`)
      continue
    }
    sellable.push({ req, p })
  }
  if (missing) {
    notes.unshift(
      missing === 1
        ? 'One item in this link is no longer available.'
        : `${missing} items in this link are no longer available.`,
    )
  }

  // An exclusive product is bought on its own (db/exclusive.sql): the bag
  // becomes just that one, and anything else the link asked for is left out.
  const exclusive = sellable.find(({ p }) => p.exclusive)
  const chosen = exclusive ? [exclusive] : sellable
  if (exclusive && sellable.length > 1) {
    notes.push(`${exclusive.p.name} is bought on its own, so the other items in this link were left out.`)
  }

  const lines = chosen.map(({ req, p }) => {
    const bounds = { minQty: p.minQty, maxQty: p.maxQty, qtyStep: p.qtyStep }
    const qty = clampQty(req.qty ?? p.minQty ?? 1, bounds)
    if (req.qty != null && qty !== req.qty) {
      notes.push(
        qty < req.qty
          ? `${p.name}: set to ${qty} — the most per order is ${p.maxQty}. Message us on WhatsApp for more.`
          : `${p.name}: set to ${qty}, the minimum for this item.`,
      )
    }
    return { product: p, qty }
  })

  return { lines, replaceBag: Boolean(exclusive), notes }
}

// What the bag line looks like — the same shape the product page adds.
export const cartLineOf = (p, qty) => ({
  id: p.id,
  title: p.name,
  image: (Array.isArray(p.images) && p.images[0]) || p.image || '',
  price: Number(p.price) || 0,
  qty,
  slug: p.slug,
  exclusive: Boolean(p.exclusive),
  minQty: p.minQty,
  maxQty: p.maxQty,
  qtyStep: p.qtyStep,
})
