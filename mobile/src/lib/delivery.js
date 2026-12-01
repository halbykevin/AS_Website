// Mirrors of deliveryFeeFor() and vatAmountFor() in the API (and the web's
// src/lib/orders.js). The server is always the authority on what gets charged —
// these only let the checkout summary show the charges before the order exists.

export function deliveryFeeFor(subtotal, delivery) {
  const fee = Number(delivery?.fee ?? 0);
  const freeOver = Number(delivery?.freeOver ?? 0);
  if (!Number.isFinite(fee) || fee <= 0) return 0;
  if (freeOver > 0 && Number(subtotal) >= freeOver) return 0;
  return Math.round(fee * 100) / 100;
}

// `base` is items + delivery: the delivery charge is taxable too.
export function vatAmountFor(base, vat) {
  const percent = Number(vat?.percent ?? 0);
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round((Number(base) || 0) * (Math.min(percent, 100) / 100) * 100) / 100;
}

// --- prices as the app shows them: VAT included ----------------------------
//
// A deliberate copy of withVat/shownPrice/withoutVat/vatNote in
// as_store/src/lib/orders.js — keep the two in step: someone who priced a
// product in the app checks out on the web, and the two must quote the same
// figure. Since 2026-11-30 (owner's call) every price the store shows includes
// VAT, because Google Merchant Center requires the tax-inclusive price in
// Lebanon (the website first, the app with 1.2.0).
//
// The API and the order engine still keep prices WITHOUT VAT and add it to the
// order (vatAmountFor above, the server's own rounding), so the conversion is
// display-only and nothing that charges money changes. `withVat` adds that same
// rounded VAT, so a one-item order's shown price + shown delivery is exactly
// the charge. Exclusive products are never taxed and show as they are.

const vatPercentOf = vat => {
  const p = Number(vat?.percent ?? 0);
  return Number.isFinite(p) && p > 0 ? Math.min(p, 100) : 0;
};

const charged = vat => vatPercentOf(vat) > 0;

/** An amount without VAT -> the same amount with VAT, as the server rounds it. */
export function withVat(amount, vat) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + vatAmountFor(n, vat)) * 100) / 100;
}

/** A product's (or bag line's) price as shown: with VAT, unless exclusive. */
export const shownPrice = (amount, product, vat) =>
  product?.exclusive ? Number(amount) || 0 : withVat(amount, vat);

/**
 * For price BOUNDS only ("under $50" means $50 with VAT; the API filters
 * without it). Unrounded on purpose: rounding up would let a product that
 * shows as $50.01 into "under $50".
 */
export function withoutVat(amount, vat) {
  const n = Number(amount);
  const p = vatPercentOf(vat);
  if (!Number.isFinite(n) || !p) return n;
  return n / (1 + p / 100);
}

// What a price says for itself on the product screen and in the bag. Empty at
// 0%, so switching VAT off in Settings retires the wording with it. The product
// card says nothing: its price already includes VAT.
export const VAT_NOTE = 'Price includes VAT';

export const vatNote = vat => (charged(vat) ? VAT_NOTE : '');
