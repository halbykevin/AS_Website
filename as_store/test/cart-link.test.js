// /cart/add?items=<id>:<qty>,… — what a shared link may and may not put in a bag.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCartItems, planCartAdd, utmQuery, cartLineOf, MAX_LINK_ITEMS } from '../src/lib/cartLink.js'

const product = (over = {}) => ({
  id: 1,
  name: 'Mouse',
  slug: 'mouse',
  price: 20,
  visible: true,
  callForPrice: false,
  exclusive: false,
  minQty: 1,
  maxQty: 2,
  qtyStep: 1,
  images: ['https://img/1.jpg'],
  ...over,
})

const plan = (items, list) =>
  planCartAdd(parseCartItems(items), new Map(list.map((p) => [p.id ?? p.__id, p.__missing ? null : p])))

test('parses ids and quantities only', () => {
  assert.deepEqual(parseCartItems('812:1,77:2'), [
    { id: 812, qty: 1 },
    { id: 77, qty: 2 },
  ])
  assert.deepEqual(parseCartItems('812'), [{ id: 812, qty: null }])
  assert.deepEqual(parseCartItems('9:7.5'), [{ id: 9, qty: 7.5 }])
})

test('drops anything that is not id:qty — prices, names, junk, zero, negatives', () => {
  assert.deepEqual(parseCartItems('812:1:499,abc,77:0,5:-1,6:1e3,  ,<script>,0:1'), [])
  assert.deepEqual(parseCartItems(''), [])
  assert.deepEqual(parseCartItems(null), [])
})

test('a repeated id keeps its last quantity; the list is capped', () => {
  assert.deepEqual(parseCartItems('5:1,6:1,5:2'), [
    { id: 5, qty: 2 },
    { id: 6, qty: 1 },
  ])
  const many = Array.from({ length: 30 }, (_, i) => `${i + 1}:1`).join(',')
  assert.equal(parseCartItems(many).length, MAX_LINK_ITEMS)
})

test('a plain link adds every item at the asked quantity, with no notes', () => {
  const r = plan('1:2,2:1', [product(), product({ id: 2, name: 'Pad' })])
  assert.deepEqual(
    r.lines.map((l) => [l.product.id, l.qty]),
    [
      [1, 2],
      [2, 1],
    ],
  )
  assert.equal(r.replaceBag, false)
  assert.deepEqual(r.notes, [])
})

test('missing and hidden products are skipped and counted', () => {
  const r = plan('1:1,2:1,3:1', [product(), { __id: 2, __missing: true }, product({ id: 3, visible: false })])
  assert.deepEqual(
    r.lines.map((l) => l.product.id),
    [1],
  )
  assert.match(r.notes[0], /2 items in this link are no longer available/)
})

test('call-for-price products are never added, priced or not', () => {
  const r = plan('1:1,2:1', [product(), product({ id: 2, name: 'iPad', callForPrice: true, price: null })])
  assert.deepEqual(
    r.lines.map((l) => l.product.id),
    [1],
  )
  assert.match(r.notes[0], /iPad is priced on request/)
})

test('quantity is clamped to the product bounds, and the clamp is reported', () => {
  const r = plan('1:5', [product()])
  assert.equal(r.lines[0].qty, 2)
  assert.match(r.notes[0], /set to 2 — the most per order is 2/)
})

test('no quantity in the link means the product minimum, silently', () => {
  const r = plan('1', [product({ minQty: 5, maxQty: 10000, qtyStep: 0.01 })])
  assert.equal(r.lines[0].qty, 5)
  assert.deepEqual(r.notes, [])
})

test('a fractional amount is snapped onto the product grid (floor, never up)', () => {
  const r = plan('1:7.5', [product({ minQty: 5, maxQty: 10000, qtyStep: 0.01 })])
  assert.equal(r.lines[0].qty, 7.5)
  const whole = plan('1:1.5', [product()])
  assert.equal(whole.lines[0].qty, 1)
})

test('an exclusive item replaces the bag and is bought alone — even though it is unlisted', () => {
  const raione = product({ id: 9, name: 'RaiOne', exclusive: true, visible: false, minQty: 5, maxQty: 10000, qtyStep: 0.01 })
  const r = plan('1:1,9:130', [product(), raione])
  assert.equal(r.replaceBag, true)
  assert.deepEqual(
    r.lines.map((l) => [l.product.id, l.qty]),
    [[9, 130]],
  )
  assert.match(r.notes.at(-1), /RaiOne is bought on its own/)
})

test('only campaign tags travel on to checkout', () => {
  const sp = new URLSearchParams('items=1:1&utm_source=whatsapp&utm_medium=chatbot&price=1&utm_campaign=x')
  assert.equal(utmQuery(sp), '?utm_source=whatsapp&utm_medium=chatbot&utm_campaign=x')
  assert.equal(utmQuery(new URLSearchParams('items=1:1')), '')
})

test('the bag line is built from the API product, never the link', () => {
  const line = cartLineOf(product({ price: 20 }), 2)
  assert.deepEqual(line, {
    id: 1,
    title: 'Mouse',
    image: 'https://img/1.jpg',
    price: 20,
    qty: 2,
    slug: 'mouse',
    exclusive: false,
    minQty: 1,
    maxQty: 2,
    qtyStep: 1,
  })
})
