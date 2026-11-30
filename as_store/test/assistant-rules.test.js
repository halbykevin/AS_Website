// The shopping assistant's rules (src/lib/assistantRules.js): what it is told,
// and what of a product leaves it.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { systemPrompt, publicProduct, brief } from '../src/lib/assistantRules.js'

const cats = [{ slug: 'laptops' }, { slug: 'phones' }]

test('the assistant stays on AS Store, keeps off stock, and never prices call-for-price items', () => {
  const p = systemPrompt({ categories: cats, vatPercent: 11 })
  assert.match(p, /Only AS Store/)
  assert.match(p, /politely say you can only help with AS Store/)
  assert.match(p, /Never state whether something is in stock/)
  assert.match(p, /callForPrice has no public price/)
  assert.match(p, /Never write out a web address or link/)
  assert.match(p, /cards\s+underneath your message/)
  assert.match(p, /Orders page/)
  assert.match(p, /laptops, phones/)
})

test('"+ VAT" is required only when VAT is actually charged', () => {
  assert.match(systemPrompt({ categories: cats, vatPercent: 11 }), /11% VAT is added at checkout.*"\+ VAT"/)
  assert.doesNotMatch(systemPrompt({ categories: cats, vatPercent: 0 }), /VAT/)
})

test('a product leaves without its supplier link, with numeric prices', () => {
  const out = publicProduct({ id: 1, slug: 'x', price: '499.00', oldPrice: '549.00', sourceUrl: 'https://supplier/x' })
  assert.equal('sourceUrl' in out, false)
  assert.equal(out.price, 499)
  assert.equal(out.oldPrice, 549)
  assert.equal(publicProduct({ id: 2, price: null, oldPrice: null }).price, null)
})

test('the model sees call-for-price, never the supplier link', () => {
  const b = brief({ slug: 'ipad', name: 'iPad', price: null, callForPrice: true, sourceUrl: 'https://supplier' })
  assert.equal(b.callForPrice, true)
  assert.equal(b.price, null)
  assert.equal('sourceUrl' in b, false)
  assert.equal(brief({ slug: 'm', name: 'M', price: '20' }).price, 20)
  assert.equal(brief({ slug: 'm', name: 'M', price: 20 }).callForPrice, undefined)
})
