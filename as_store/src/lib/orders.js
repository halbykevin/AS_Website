// Shared order helpers used by the storefront (account/order pages) and the
// admin orders page. Pure — importable anywhere.

export const ORDER_STATUSES = [
  { value: 'pending', label: 'Pending', tone: 'amber' },
  { value: 'confirmed', label: 'Confirmed', tone: 'blue' },
  { value: 'shipped', label: 'Shipped', tone: 'indigo' },
  { value: 'delivered', label: 'Delivered', tone: 'green' },
  { value: 'cancelled', label: 'Cancelled', tone: 'red' },
]

export const statusMeta = (v) =>
  ORDER_STATUSES.find((s) => s.value === v) || { value: v, label: v, tone: 'gray' }

// Tailwind badge classes per status (literal strings so JIT compiles them).
export const statusClasses = (v) =>
  ({
    amber: 'bg-amber-100 text-amber-700',
    blue: 'bg-blue-100 text-blue-700',
    indigo: 'bg-indigo-100 text-indigo-700',
    green: 'bg-emerald-100 text-emerald-700',
    red: 'bg-red-100 text-red-700',
    gray: 'bg-as-ink/10 text-as-ink/60',
  })[statusMeta(v).tone] || 'bg-as-ink/10 text-as-ink/60'

// Whole amounts stay clean ("$120"); anything with cents shows both digits, so
// a VAT line reads "$12.10" rather than "$12.1".
export const money = (n) => {
  const v = Number(n || 0)
  return `$${v.toLocaleString(undefined, {
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
}

// Mirror of deliveryFeeFor() in the API. The server is always the authority —
// this exists so the cart and checkout can *show* the charge before the order
// is created, never to decide what gets charged.
export function deliveryFeeFor(subtotal, delivery) {
  const fee = Number(delivery?.fee ?? 0)
  const freeOver = Number(delivery?.freeOver ?? 0)
  if (!Number.isFinite(fee) || fee <= 0) return 0
  if (freeOver > 0 && Number(subtotal) >= freeOver) return 0
  return Math.round(fee * 100) / 100
}

// Mirror of vatAmountFor() in the API — same caveat as above: for display
// before the order exists, never the authority. `base` is items + delivery,
// because the delivery charge is taxable too.
export function vatAmountFor(base, vat) {
  const percent = Number(vat?.percent ?? 0)
  if (!Number.isFinite(percent) || percent <= 0) return 0
  return Math.round((Number(base) || 0) * (Math.min(percent, 100) / 100) * 100) / 100
}

// --- prices as the website shows them: VAT included ------------------------
//
// The API, the database and the order engine all keep prices WITHOUT VAT, and
// the server adds VAT to the order (vatAmountFor above). The website shows
// every price WITH it (owner's call, 2026-11-30), because Google Merchant
// Center requires that outside the US and Canada: the price in the feed, on the
// product page and at checkout must be the one the customer pays, and a price
// that grew by 11% at checkout is what got the account blocked for
// "Misrepresentation". So the conversion happens at display time, here, and
// nothing that charges money changes.
//
// `withVat` adds the SAME rounded VAT the server adds (vatAmountFor), so a
// product priced $748 shows $830.28 and a one-item checkout charges $830.28 —
// not a figure rounded a different way that is a cent out. The delivery fee is
// taxed too (the server's VAT base is items + delivery), so it is shown with
// VAT as well.
//
// The mobile app still shows "+ VAT" (mobile/src/lib/delivery.js); until it
// follows, the two deliberately read differently.

const vatPercentOf = (vat) => {
  const p = Number(vat?.percent ?? 0)
  return Number.isFinite(p) && p > 0 ? Math.min(p, 100) : 0
}

const charged = (vat) => vatPercentOf(vat) > 0

/** An amount without VAT -> the same amount with VAT, as the server rounds it. */
export function withVat(amount, vat) {
  const n = Number(amount)
  if (!Number.isFinite(n)) return 0
  return Math.round((n + vatAmountFor(n, vat)) * 100) / 100
}

/**
 * The price of a product (or a bag line) as shown on the website. An exclusive
 * product is never taxed (db/exclusive.sql), so its price is already the total.
 */
export const shownPrice = (amount, product, vat) =>
  product?.exclusive ? Number(amount) || 0 : withVat(amount, vat)

/**
 * The other direction, for price BOUNDS only: "under $50" on the website means
 * $50 with VAT, but the API filters on prices without it. Never use this to
 * work out what someone pays — that is always the server's withVat side.
 */
export function withoutVat(amount, vat) {
  const n = Number(amount)
  const p = vatPercentOf(vat)
  if (!Number.isFinite(n) || !p) return n
  // Unrounded on purpose: rounding $50 / 1.11 up to 45.05 would let a product
  // that shows as $50.01 into "under $50".
  return n / (1 + p / 100)
}

// What a price says for itself on the product page and in the bag. Empty at 0%
// on purpose — a note about a tax nobody is charged is noise, and tying the
// wording to the rate means switching VAT off in Settings retires it
// everywhere. The product card says nothing: its price already includes VAT,
// and a qualifier under every tile of a grid is noise.
export const VAT_NOTE = 'Price includes VAT'

export const vatNote = (vat) => (charged(vat) ? VAT_NOTE : '')

// What an order actually costs. Handles both a placed order (deliveryFee /
// vatAmount on the record) and pre-checkout figures.
export const orderTotal = (o) =>
  o?.total != null
    ? Number(o.total)
    : Number(o?.subtotal || 0) + Number(o?.deliveryFee || 0) + Number(o?.vatAmount || 0)

export const orderDate = (iso) => {
  try {
    return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
  } catch {
    return ''
  }
}

// --- mobile numbers ---------------------------------------------------------
//
// A deliberate mirror of `normalizeMobile()` in as_store/server/src/customerAuth.js.
// The server is the one that decides — every order goes through its check — but
// a form that only finds out after a round trip is a form that wastes the tap.
// Keep the two in step: a rule loosened there and not here silently rejects
// numbers the server would have accepted.
export function normalizeMobile(raw) {
  let d = String(raw || '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (!d.startsWith('961')) {
    if (d.startsWith('0')) d = d.slice(1)
    if (d.length >= 6 && d.length <= 8) d = `961${d}`
  }
  return d.length >= 9 && d.length <= 15 ? d : ''
}

export const isValidMobile = (raw) => Boolean(normalizeMobile(raw))

// How an order was paid, in one place, because five screens ask. 'wallet' means
// store credit covered the whole thing — there was no payment page and there is
// no cash to collect, so it must not read as either.
export const paymentLabel = (order) => {
  if (order?.paymentMethod === 'wallet') return 'Paid from wallet'
  if (order?.paymentMethod === 'whish')
    return order?.paymentStatus === 'paid' ? 'Paid online' : 'Online payment'
  return 'Cash on delivery'
}
