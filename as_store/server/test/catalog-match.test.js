// Cross-source identity for the catalog sync (src/catalogMatch.js): when a
// listing from one shop is a product we already carry from another.
//
// The failure modes on either side are expensive. A missed match lists the
// same thing twice; a false match sells one laptop config at another's price.
// So most of these tests are about what must NOT merge.

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  partKey,
  gtinKey,
  identityKeys,
  titleKey,
  brandsConflict,
  agree,
  decideCrossSource,
  createIndex,
  indexPut,
  planListings,
  delistPlan,
  rankHosts,
  possibleDuplicates,
  normalizeUrl,
} from '../src/catalogMatch.js'

const keys = (...k) => new Set(k)

// ---- identifiers ------------------------------------------------------------

test('a part number written two ways is one key', () => {
  assert.equal(partKey('VA2432-H-W-2'), partKey('va2432 h w 2'))
  assert.equal(partKey('B95WHUA#ABA'), 'B95WHUAABA')
  assert.equal(partKey(' mf0j4 '), 'MF0J4')
})

test('codes too generic to identify a product are dropped', () => {
  assert.equal(partKey('18458'), '') // a shop's internal row id
  assert.equal(partKey('AB12'), '') // too short
  assert.equal(partKey('N/A'), '')
  assert.equal(partKey('Black'), '')
  assert.equal(partKey(''), '')
  assert.equal(partKey(null), '')
})

test('barcodes compare as GTIN-14, so a UPC meets its EAN', () => {
  assert.equal(gtinKey('012345678905'), gtinKey('0012345678905'))
  assert.equal(gtinKey('0194253715818'), '00194253715818')
  assert.equal(gtinKey('0194253715819'), '') // bad check digit
  assert.equal(gtinKey('B95WHUA#ABA'), '') // digits inside a part number are not a barcode
})

test('identity keys are namespaced by strength', () => {
  assert.deepEqual([...identityKeys({ sku: 'B95WHUA#ABA' })], ['P:B95WHUAABA'])
  assert.deepEqual([...identityKeys({ gtin: '0194253715818' })], ['G:00194253715818'])
  assert.deepEqual([...identityKeys({ sku: 'PD-LSDSR-WH' })], ['N:PDLSDSRWH']) // letters only: weak
  assert.deepEqual([...identityKeys({ sku: '600023852' })], ['N:600023852']) // long digits, not a barcode: weak
  assert.deepEqual(
    [...identityKeys({ sku: 'SHOP-77812', mpn: 'MU7A3LL/A', gtin: '0194253715818' })].sort(),
    ['G:00194253715818', 'P:MU7A3LLA', 'P:SHOP77812'],
  )
})

// ---- the guards -------------------------------------------------------------

test('brands: a suffix is the same brand, a different name is not', () => {
  assert.equal(brandsConflict('HP', 'HP Inc.'), false)
  assert.equal(brandsConflict('Hp', 'HP'), false)
  assert.equal(brandsConflict('HP', 'Lenovo'), true)
  assert.equal(brandsConflict('', 'Lenovo'), false) // unknown is not a conflict
})

test('a shared strong code with agreeing brands and titles is a match', () => {
  const v = agree(
    { brand: 'HP', name: 'HP Victus 15-fa2013dx: 7 Ultimate Gaming Laptop Features' },
    { brand: 'Hp', name: 'HP Victus 15 Gaming Laptop i5 RTX 3050 (B95WHUA)' },
    keys('P:B95WHUAABA'),
  )
  assert.equal(v.ok, true)
})

test('a shared code between different brands is not a match', () => {
  const v = agree({ brand: 'HP', name: 'HP Victus 15' }, { brand: 'Dell', name: 'Dell G15 laptop' }, keys('P:B95WHUAABA'))
  assert.equal(v.ok, false)
})

test('a weak code needs the same brand named on both sides', () => {
  const cable = { brand: 'Porodo', name: 'Porodo Lifestyle Foot Callus Remover' }
  assert.equal(agree(cable, { brand: '', name: 'Foot Callus Remover' }, keys('N:PDLSDSRWH')).ok, false)
  assert.equal(agree(cable, { brand: 'Porodo', name: 'Porodo Callus Remover Pink' }, keys('N:PDLSDSRWH')).ok, true)
})

test('titles with nothing in common veto a code collision', () => {
  const v = agree({ brand: '', name: 'USB-C Cable 2m' }, { brand: '', name: 'Gaming Laptop 16 inch' }, keys('P:AB1234'))
  assert.equal(v.ok, false)
})

// ---- which product a listing is ------------------------------------------------

const listing = (over = {}) => ({
  host: 'b.test', price: 100, brand: 'HP', name: 'HP Victus 15 laptop', keys: keys('P:B95WHUAABA'), ...over,
})
const product = (over = {}) => ({
  id: 1, host: 'a.test', visible: true, delistedAt: null, brand: 'HP', name: 'HP Victus 15-fa2013dx',
  keys: keys('P:B95WHUAABA'), ...over,
})

test('no shared code: new', () => {
  assert.equal(decideCrossSource(listing(), [product({ keys: keys('P:OTHER1') })]).action, 'new')
})

test('a shared code: an offer for that product (who sets it is decided later, on price)', () => {
  const d = decideCrossSource(listing(), [product()])
  assert.equal(d.action, 'match')
  assert.equal(d.product.id, 1)
})

test('a hand-made product is never touched, and never duplicated', () => {
  const d = decideCrossSource(listing(), [product({ host: '' })])
  assert.equal(d.action, 'skip')
  assert.match(d.reason, /by hand/)
})

test('a product a person hid stays hidden', () => {
  assert.equal(decideCrossSource(listing(), [product({ visible: false, delistedAt: null })]).action, 'skip')
})

test('a product WE hid is still an offer (it can be revived)', () => {
  assert.equal(decideCrossSource(listing(), [product({ visible: false, delistedAt: new Date() })]).action, 'match')
})

test('matching several products at once: left alone', () => {
  const d = decideCrossSource(listing(), [product(), product({ id: 2, host: 'c.test' })])
  assert.equal(d.action, 'ambiguous')
  assert.equal(d.products.length, 2)
})

test('…unless a part number outranks a title, or one live product outranks its hidden twin', () => {
  const tkey = 'T:hp|15 laptop victus'
  const byTitle = product({ id: 2, host: 'c.test', keys: keys(tkey) })
  let d = decideCrossSource(listing({ keys: keys('P:B95WHUAABA', tkey) }), [product(), byTitle])
  assert.equal(d.action, 'match')
  assert.equal(d.product.id, 1)
  const stale = product({ id: 3, visible: false, delistedAt: new Date() })
  d = decideCrossSource(listing(), [product(), stale])
  assert.equal(d.action, 'match')
  assert.equal(d.product.id, 1)
})

test('only the priority list ranks shops; anything else ranks last', () => {
  const rank = rankHosts(['a.test', 'b.test'])
  assert.equal(rank('a.test'), 0)
  assert.equal(rank('www.b.test'), 1)
  assert.equal(rank('old-shop.test'), Infinity)
})

// ---- the whole flow, several runs, in memory ------------------------------------

// The same shape as ingestProducts: plan every listing of every shop, then
// each shop's delisting against who owns what afterwards.
function importRun(index, shops, priority = ['a.test', 'b.test'], { partial = [] } = {}) {
  const rank = rankHosts(priority)
  const listings = []
  for (const [host, items] of shops) {
    for (const it of items) {
      const url = normalizeUrl(it.url)
      listings.push({ url, rawUrl: it.url, host, sku: it.sku || '', keys: identityKeys(it), brand: it.brand || '', name: it.name, price: it.price ?? 10 })
    }
  }
  const ran = shops.map(([h]) => h)
  const { decisions, outcomes } = planListings(index, listings, { rank, ranHosts: new Set(ran), partialHosts: new Set(partial) })
  // Give inserted products real-looking ids, as the database would.
  for (const d of decisions.filter((x) => x.action === 'insert')) {
    const row = index.rows.get(d.id)
    row.isNew = false
  }
  for (const [host, items] of shops) {
    if (partial.includes(host)) continue
    const seen = new Set(items.map((it) => normalizeUrl(it.url)))
    const plan = delistPlan(index, host, seen, 0.5)
    if (plan.aborted) continue
    for (const x of plan.hide) indexPut(index, { id: x.id, visible: false, delistedAt: new Date() })
    for (const x of plan.restore) indexPut(index, { id: x.id, visible: true, delistedAt: null })
  }
  return outcomes.map((o) => ({ host: o.listing.host, name: o.listing.name, kind: o.kind, reason: o.reason }))
}

const A = 'https://a.test/p/'
const B = 'https://b.test/item/'
const victusA = (price = 900) => ({ url: `${A}victus`, sku: 'B95WHUA#ABA', brand: 'HP', name: 'HP Victus 15-fa2013dx Gaming Laptop', price })
const victusB = (price = 880) => ({ url: `${B}9911`, sku: 'BT-9911', mpn: 'B95WHUA#ABA', brand: 'HP', name: 'HP Victus 15 Gaming Laptop RTX 3050', price })
const fillerA = Array.from({ length: 8 }, (_, i) => ({ url: `${A}f${i}`, sku: `FILL${i}00X`, brand: 'X', name: `Filler ${i}`, price: 10 }))

const victus = (index) => [...index.rows.values()].filter((r) => /Victus/.test(r.name))
const live = (index) => [...index.rows.values()].filter((r) => r.visible)

test('two shops selling one product: one product, at the cheaper price, from the cheaper shop', () => {
  const index = createIndex()
  const res = importRun(index, [['a.test', [victusA(900), ...fillerA]], ['b.test', [victusB(880)]]])
  const v = victus(index)
  assert.equal(v.length, 1)
  assert.equal(v[0].price, 880)
  assert.equal(v[0].host, 'b.test')
  assert.equal(res.find((r) => r.host === 'a.test' && /Victus/.test(r.name)).kind, 'lost')
})

test('…and the other way round: the first shop is cheaper, it keeps it', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(850), ...fillerA]], ['b.test', [victusB(880)]]])
  assert.equal(victus(index)[0].price, 850)
  assert.equal(victus(index)[0].host, 'a.test')
})

test('the order shops are imported in does not change the answer', () => {
  const i1 = createIndex()
  importRun(i1, [['a.test', [victusA(900), ...fillerA]], ['b.test', [victusB(880)]]])
  const i2 = createIndex()
  importRun(i2, [['b.test', [victusB(880)]], ['a.test', [victusA(900), ...fillerA]]])
  assert.deepEqual([victus(i1)[0].price, victus(i1)[0].host], [victus(i2)[0].price, victus(i2)[0].host])
})

test('equal prices: the shop already listing it keeps it — no churn', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(900), ...fillerA]]])
  importRun(index, [['a.test', [victusA(900), ...fillerA]], ['b.test', [victusB(900)]]])
  assert.equal(victus(index)[0].host, 'a.test')
})

test('prices change: the product follows the cheapest, in one run', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(900), ...fillerA]], ['b.test', [victusB(880)]]])
  // b raises its price above a's: a takes it back the same run.
  importRun(index, [['a.test', [victusA(900), ...fillerA]], ['b.test', [victusB(950)]]])
  assert.equal(victus(index).length, 1)
  assert.equal(victus(index)[0].host, 'a.test')
  assert.equal(victus(index)[0].price, 900)
})

test('an offer with no price never wins, and never revives a product', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(900), ...fillerA]], ['b.test', [victusB(0)]]])
  assert.equal(victus(index)[0].host, 'a.test')
  assert.equal(victus(index)[0].price, 900)
  // a drops it; b still lists it, but without a price: it stays hidden.
  importRun(index, [['a.test', fillerA], ['b.test', [victusB(0)]]])
  assert.equal(victus(index)[0].visible, false)
})

test('the first shop drops it, the second still sells it: revived in the same run, never hidden', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(850), ...fillerA]], ['b.test', [victusB(880)]]])
  const res = importRun(index, [['a.test', fillerA], ['b.test', [victusB(880)]]])
  const v = victus(index)
  assert.equal(v.length, 1, 'still one product')
  assert.equal(v[0].visible, true)
  assert.equal(v[0].host, 'b.test')
  assert.equal(res.find((r) => r.host === 'b.test').kind, 'takeover')
})

test('a product WE already hid comes back when another shop sells it', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(850), ...fillerA]]])
  importRun(index, [['a.test', fillerA]]) // a drops it: hidden + stamped
  assert.equal(victus(index)[0].visible, false)
  const res = importRun(index, [['b.test', [victusB(880)]]])
  assert.equal(res[0].kind, 'adopt')
  assert.equal(victus(index)[0].visible, true)
  assert.equal(victus(index).length, 1)
})

test('a shop not scraped today keeps its price in the contest', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(850), ...fillerA]]])
  // Only b runs, dearer: a's last known $850 still stands.
  let res = importRun(index, [['b.test', [victusB(880)]]])
  assert.equal(res[0].kind, 'lost')
  assert.match(res[0].reason, /a\.test.*last known/)
  assert.equal(victus(index)[0].price, 850)
  // Only b runs, cheaper: it takes it.
  res = importRun(index, [['b.test', [victusB(820)]]])
  assert.equal(res[0].kind, 'takeover')
  assert.equal(victus(index)[0].price, 820)
})

test('a shop no longer synced has no say: any priced offer replaces its stale price', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(500), ...fillerA]]], ['a.test'])
  // a is dropped from the configuration; b is dearer but is the only live offer.
  const res = importRun(index, [['b.test', [victusB(880)]]], ['b.test'])
  assert.equal(res[0].kind, 'takeover')
  assert.equal(victus(index)[0].host, 'b.test')
})

test('a partial scrape is not evidence a shop stopped selling something', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(850), ...fillerA]]])
  const res = importRun(index, [['a.test', fillerA.slice(0, 3)], ['b.test', [victusB(880)]]], undefined, { partial: ['a.test'] })
  assert.equal(res.find((r) => r.host === 'b.test').kind, 'lost')
  assert.equal(victus(index)[0].host, 'a.test')
  assert.equal(victus(index)[0].visible, true)
})

test('a shop delisting never hides another shop\'s products', () => {
  const index = createIndex()
  const other = { url: `${B}only-b`, sku: 'ONLYB123', brand: 'Y', name: 'Only on B', price: 5 }
  importRun(index, [['a.test', fillerA], ['b.test', [other]]])
  importRun(index, [['a.test', fillerA.slice(0, 6)]])
  assert.equal([...index.rows.values()].find((r) => r.name === 'Only on B').visible, true)
})

test('a half-finished crawl of one shop hides nothing from that shop', () => {
  const index = createIndex()
  importRun(index, [['a.test', fillerA]], ['a.test'])
  importRun(index, [['a.test', fillerA.slice(0, 2)]], ['a.test']) // 25% < 50% floor
  assert.equal(live(index).length, 8)
})

test('a re-slugged page is found by its own shop\'s SKU, not re-created', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(), ...fillerA]]], ['a.test'])
  const res = importRun(index, [['a.test', [{ ...victusA(), url: `${A}victus-2026` }, ...fillerA]]], ['a.test'])
  assert.equal(res[0].kind, 'update')
  assert.equal(victus(index).length, 1)
})

test('a product a person hid is never re-listed by another shop, however cheap', () => {
  const index = createIndex()
  importRun(index, [['a.test', [victusA(900), ...fillerA]]])
  const v = victus(index)[0]
  indexPut(index, { id: v.id, visible: false, delistedAt: null }) // hidden by hand
  const res = importRun(index, [['b.test', [victusB(1)]]])
  assert.equal(res[0].kind, 'skip')
  assert.equal(victus(index)[0].visible, false)
  assert.equal(victus(index).length, 1)
})

// ---- the same title from the same brand -------------------------------------------

test('a title key: same brand, same words in any order, specific enough', () => {
  assert.equal(titleKey('Apple USB-C to Lightning Cable (1 m)', 'Apple'), titleKey('Apple USB-C to Lightning Cable 1m'.replace('1m', '(1 m)'), 'APPLE'))
  assert.equal(titleKey('Apple Pencil Tips (4 Pack)', 'Apple'), titleKey('Apple Pencil Tips - 4 pack', 'Apple'))
  assert.notEqual(titleKey('Microsoft Slim Pen 2', 'Microsoft'), titleKey('Microsoft Surface Slim Pen 2', 'Microsoft'))
  assert.equal(titleKey('Apple Magic Mouse', 'Apple'), '') // no number: too generic to name one thing
  assert.equal(titleKey('USB-C Cable 1m 60W', ''), '') // no brand: nothing to anchor it
})

test('two shops, no part number, identical title: one product', () => {
  const index = createIndex()
  const a = { url: `${A}lightning-1m`, sku: '', brand: 'Apple', name: 'Apple USB-C to Lightning Cable (1 m)', price: 25 }
  const b = { url: `${B}777`, sku: 'SB777', brand: 'Apple', name: 'Apple USB-C to Lightning Cable (1 m)', price: 22 }
  importRun(index, [['a.test', [a, ...fillerA]], ['b.test', [b]]])
  const rows = [...index.rows.values()].filter((r) => /Lightning/.test(r.name))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].price, 22)
})

test('a product stored before its codes were: recognised the same run its own shop lends them', () => {
  // As production looks before its first multi-shop run: rows with no keys.
  const index = createIndex([{ id: 7, name: 'HP Victus 15-fa2013dx Gaming Laptop', brand: 'HP', price: 900, sourceUrl: normalizeUrl(`${A}victus`), visible: true, delistedAt: null, keys: new Set() }])
  importRun(index, [['a.test', [victusA(900)]], ['b.test', [victusB(880)]]])
  assert.equal(victus(index).length, 1, 'no second Victus')
  assert.equal(victus(index)[0].price, 880)
})

// ---- review -------------------------------------------------------------------

test('possible duplicates: same brand, same numbers, mostly the same words', () => {
  const pool = [
    { id: 1, host: 'a.test', brand: 'Lenovo', name: 'Lenovo Legion 27Q-11 27" QHD Gaming Monitor' },
    { id: 2, host: 'a.test', brand: 'Apple', name: 'Apple iPhone 16 Pro 256GB Black Titanium' },
  ]
  const fresh = [
    { id: 10, host: 'b.test', brand: 'Lenovo', name: 'Lenovo Legion 27Q-11 27" QHD Monitor' },
    { id: 11, host: 'b.test', brand: 'Apple', name: 'Apple iPhone 16 Pro 512GB Black Titanium' }, // another config
  ]
  const found = possibleDuplicates(fresh, pool)
  assert.equal(found.length, 1)
  assert.equal(found[0].product.id, 1)
})
