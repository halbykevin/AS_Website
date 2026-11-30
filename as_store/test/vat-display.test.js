// The website shows every price WITH VAT, while the server keeps charging the
// way it always has: items + delivery, then VAT on that (vatAmountFor in
// server/src/app.js). These tests hold the two together — the price on the
// product page must be the price the customer is charged for it.

import test from 'node:test'
import assert from 'node:assert/strict'
import { withVat, withoutVat, shownPrice, vatAmountFor, deliveryFeeFor } from '../src/lib/orders.js'

const VAT = { percent: 11 }
const DELIVERY = { fee: 5, freeOver: 100 }

// What POST /api/orders charges for one line, mirrored the way the server and
// test/checkout-money.test.js do it.
const charged = (price, qty = 1) => {
  const items = Math.round(price * qty * 100) / 100
  const fee = deliveryFeeFor(items, DELIVERY)
  return Math.round((items + fee + vatAmountFor(items + fee, VAT)) * 100) / 100
}

test('withVat adds the same rounded VAT the server adds', () => {
  assert.equal(withVat(748, VAT), 830.28)
  assert.equal(withVat(12.35, VAT), 13.71)
  assert.equal(withVat(5, VAT), 5.55)
  assert.equal(withVat(0, VAT), 0)
  assert.equal(withVat(748, { percent: 0 }), 748)
  assert.equal(withVat(748, null), 748)
})

test('a single product: the shown price plus shown delivery is exactly the charge', () => {
  // Every price from 1 cent to $2,000 in odd steps, under and over the
  // free-delivery threshold.
  for (let cents = 1; cents <= 200000; cents += 37) {
    const p = cents / 100
    const fee = deliveryFeeFor(p, DELIVERY)
    const shown = Math.round((withVat(p, VAT) + withVat(fee, VAT)) * 100) / 100
    assert.equal(shown, charged(p), `price ${p}`)
  }
})

test('exclusive products are shown as they are — they are never taxed', () => {
  assert.equal(shownPrice(130, { exclusive: true }, VAT), 130)
  assert.equal(shownPrice(130, { exclusive: false }, VAT), 144.3)
})

test('the free-delivery threshold converts exactly both ways', () => {
  // Items before VAT >= $100 is the server's rule; with VAT that is >= $111.
  assert.equal(withVat(DELIVERY.freeOver, VAT), 111)
  assert.equal(withVat(99.99, VAT) < 111, true)
})

test('withoutVat turns a shown bound into the API bound without admitting more', () => {
  // "Under $50" with VAT must never let in a product that shows as $50.01.
  const max = withoutVat(50, VAT)
  for (let cents = 4000; cents <= 4600; cents++) {
    const p = cents / 100
    if (p <= max) assert.ok(withVat(p, VAT) <= 50, `${p} shows ${withVat(p, VAT)}`)
    else assert.ok(withVat(p, VAT) > 50, `${p} shows ${withVat(p, VAT)}`)
  }
})
