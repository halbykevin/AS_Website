// The public policy pages, checked as source text.
//
// These pages are the ones Google Merchant Center reads and compares against
// what the checkout charges, and the failure mode is not a crash — it is a
// sentence quietly saying the wrong number for months. There is no React
// renderer in this project and adding one for three static pages would be a
// poor trade, so the assertions read the component source. That catches the
// thing worth catching: a stale figure, a contradiction, or a claim we must
// never make.
//
// Confirmed business rules (store owner, 2026-08-21):
//   delivery estimate  2-5 days
//   delivery cost      $5 under $100, free at $100 or more
//   returns            3 days from delivery, opened items still eligible
//   VAT                11%, charged on items + delivery
//
// Changed 2026-11-30 (owner's call): every price the WEBSITE shows includes
// VAT — Google Merchant Center requires the tax-inclusive price outside the US
// and Canada, and the account was suspended for misrepresentation while the
// site said "VAT added at checkout". The money itself did not change.
//
// Confirmed 2026-08-26:
//   return cost        free - returned in person at an AS shop, nothing
//                      deducted from the refund

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RETURN_DAYS,
  RETURN_IS_FREE,
  merchantReturnPolicyJsonLd,
} from '../src/lib/returnPolicy.js'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

const SHIPPING = read('src/components/ShippingReturns.jsx')
const TERMS = read('src/components/TermsConditions.jsx')
const SEO = read('src/lib/seo.js')

/* -- The superseded claims are gone ---------------------------------------- */

test('the old 24-72 hour delivery claim is nowhere in the policy pages', () => {
  for (const [name, src] of [['ShippingReturns', SHIPPING], ['Terms', TERMS]]) {
    assert.ok(!/24\s*[-–]\s*72/.test(src), `${name} still claims 24-72 hours`)
    assert.ok(!/72 hours/i.test(src), `${name} still claims 72 hours`)
  }
})

test('the old 7-day return window is nowhere in the policy pages', () => {
  // Scoped to return/refund language on purpose — "7 days" is a perfectly
  // legitimate string elsewhere in the codebase (notification stats, spin logs).
  for (const [name, src] of [['ShippingReturns', SHIPPING], ['Terms', TERMS]]) {
    assert.ok(!/7[\s-]?days?/i.test(src), `${name} still mentions a 7-day window`)
  }
})

test('the seeded CMS copy no longer carries the superseded figures', () => {
  const seed = read('db/seed.sql')
  const shippingRow = seed.split('\n').filter((l) => l.includes("('shipping'")).join('\n')
  assert.ok(shippingRow, 'the shipping seed row disappeared')
  assert.ok(!/24-72/.test(shippingRow))
  assert.ok(!/7 days/.test(shippingRow))
  assert.ok(/2-5 days/.test(shippingRow))
  assert.ok(/3-day/.test(shippingRow))
})

/* -- The confirmed rules are stated ---------------------------------------- */

test('the shipping page states the 2-5 day delivery estimate', () => {
  assert.match(SHIPPING, /const DELIVERY_ESTIMATE = '2–5 days'/)
  assert.match(SHIPPING, /Estimated delivery: \{DELIVERY_ESTIMATE\}/)
})

test('the shipping page states a 3-day return window, measured from delivery', () => {
  assert.equal(RETURN_DAYS, 3)
  assert.match(SHIPPING, /import \{ RETURN_DAYS \} from '@\/lib\/returnPolicy'/)
  assert.match(SHIPPING, /days from the day your order is delivered/)
})

test('the shipping page says an opened product is still refundable in the window', () => {
  // The owner's rule, verbatim in intent: "if opened in 3 days it's refundable".
  assert.match(SHIPPING, /Opening the product does not lose you that/)
  assert.match(SHIPPING, /unboxed the item and tried it, you are still eligible/)
})

test('the shipping page says there is no refund after the window', () => {
  assert.match(SHIPPING, /After \{RETURN_DAYS\} days we are not able to offer a refund/)
})

test('both policy pages agree on the return window', () => {
  // They agree by construction now: neither page holds its own copy of the
  // number, both read lib/returnPolicy.js. Assert that, not two equal literals.
  for (const [name, src] of [['ShippingReturns', SHIPPING], ['Terms', TERMS]]) {
    assert.match(
      src,
      /import \{ RETURN_DAYS \} from '@\/lib\/returnPolicy'/,
      `${name} does not read the return window from lib/returnPolicy`,
    )
    const body = src.replace(/^\s*\/\/.*$/gm, '')
    assert.ok(!/const RETURN_DAYS/.test(body), `${name} keeps its own copy of RETURN_DAYS`)
  }
  assert.match(TERMS, /days of delivery/)
})

/* -- The return COST is stated, not implied -------------------------------- */

test('both policy pages state what a return costs the customer', () => {
  // The gap Google Merchant Center reported as "Return cost: Incomplete" in
  // August 2026: the window was verified, the cost was nowhere. A policy that
  // leaves it to be asked about is scored as missing, so it has to be on the
  // page in words.
  assert.equal(RETURN_IS_FREE, true)
  assert.match(SHIPPING, /title="Return cost"/)
  assert.match(SHIPPING, /Returning a product is free/)
  assert.match(SHIPPING, /nothing is taken off your refund to cover it/)
  assert.match(TERMS, /A return costs you nothing/)
})

test('the return cost is not deferred to a conversation', () => {
  // "Contact us and we will tell you what it costs" is the exact pattern that
  // fails Google's completeness review, and the exact thing this page used to
  // say. Scoped to the return sections.
  const returnCopy = SHIPPING.slice(SHIPPING.indexOf('id="returns"'))
  assert.ok(
    !/how to get the product back to us/i.test(returnCopy),
    'the shipping page still defers the return arrangements instead of stating them',
  )
  assert.ok(
    !/(cost|amount|fee)[^.]{0,60}when you contact us/i.test(returnCopy),
    'the shipping page defers the return cost to a conversation',
  )
})

test('the return address is read from settings, never typed into the copy', () => {
  assert.match(SHIPPING, /settings\?\.contact/)
  assert.match(SHIPPING, /const address = String\(contact\.address \|\| ''\)/)
})

/* -- The structured data says the same thing as the page ------------------- */

test('MerchantReturnPolicy markup matches the policy the pages state', () => {
  const policy = merchantReturnPolicyJsonLd('https://store.as.com.lb')
  assert.equal(policy['@type'], 'MerchantReturnPolicy')
  assert.equal(policy.merchantReturnDays, RETURN_DAYS)
  assert.equal(policy.applicableCountry, 'LB')
  assert.equal(policy.returnPolicyCategory, 'https://schema.org/MerchantReturnFiniteReturnWindow')
  assert.equal(policy.returnMethod, 'https://schema.org/ReturnInStore')
  // Free on the page must be FreeReturn in the markup. Google treats a
  // disagreement between the two as a misrepresentation.
  assert.equal(policy.returnFees, 'https://schema.org/FreeReturn')
  assert.match(policy.merchantReturnLink, /\/pages\/shipping#returns$/)
})

test('the return policy is attached to the Organization and to every product Offer', () => {
  // Google reads the offer-level policy for product results and the
  // organization-level one for the site; emitting only one leaves half the
  // surfaces without a return window.
  const hits = SEO.match(/hasMerchantReturnPolicy/g) || []
  assert.ok(hits.length >= 3, `expected Organization + both Offer branches, found ${hits.length}`)
  assert.match(SEO, /import \{ merchantReturnPolicyJsonLd \} from '\.\/returnPolicy\.js'/)
  assert.ok(
    !/'@type': 'MerchantReturnPolicy'/.test(SEO),
    'seo.js hand-rolls a return policy instead of using the shared builder',
  )
})

/* -- Nothing is invented --------------------------------------------------- */

test('the return policy invents no restriction the owner never gave', () => {
  // Every one of these would be a new obligation on the customer that nobody
  // has actually decided. They belong in BUSINESS INPUT REQUIRED, not on a page.
  const forbidden = [
    /unopened/i,
    /original seal/i,
    /restocking/i,
    /non-?returnable/i,
    /return shipping (?:is|costs|will be) (?:paid|charged|borne)/i,
    /exchange only/i,
    /within \d+ (?:business )?days of (?:refund|processing)/i,
  ]
  for (const re of forbidden) {
    assert.ok(!re.test(SHIPPING), `ShippingReturns invents a rule: ${re}`)
    assert.ok(!re.test(TERMS), `Terms invents a rule: ${re}`)
  }
})

test('no policy page publishes a placeholder', () => {
  for (const [name, src] of [['ShippingReturns', SHIPPING], ['Terms', TERMS]]) {
    assert.ok(!/\[INSERT/i.test(src), `${name} contains a placeholder`)
    assert.ok(!/TODO|TBD|XXX/.test(src.replace(/\/\/.*$/gm, '')), `${name} contains a placeholder`)
  }
})

/* -- Prices are stated WITH VAT ------------------------------------------- */

test('the policy pages say every price includes VAT', () => {
  assert.match(SHIPPING, /Every price on this site includes VAT \(\{vatPercent\}%\)/)
  assert.match(TERMS, /Every price shown on the site includes VAT at \{vatPercent\}%/)
})

test('no page anywhere still says VAT is added on top of the shown price', () => {
  // The sentence that got the Merchant Center account suspended: once prices
  // include VAT, any leftover "VAT added at checkout" contradicts the price
  // Google was shown. Swept across every source file that renders copy, with
  // comments stripped (they explain the old rule, and nobody reads them).
  //
  // One file is excused, deliberately: the assistant's rules keep the "+ VAT"
  // wording for the mobile app, which still shows prices before VAT and asks
  // the same endpoint without the website's `prices: 'incl-vat'` flag.
  const excused = new Set([path.join('src', 'lib', 'assistantRules.js')])
  const dirs = ['src/components', 'src/app', 'src/lib']
  const files = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(rel)
      else if (/\.(jsx?|mjs)$/.test(entry.name) && !excused.has(rel)) files.push(rel)
    }
  }
  dirs.forEach(walk)

  const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const claim =
    /((?<!no\s)vat\s+(?:is\s+)?added\s+at\s+checkout)|(not\s+included\s+in\s+the\s+(?:displayed\s+)?(?:product\s+)?price)|(do(?:es)?\s+not\s+include\s+vat)|(['"`]\+ VAT['"`])/i
  const offenders = files.filter((f) => claim.test(code(f)))
  assert.deepEqual(offenders, [], `these files still say VAT is added on top: ${offenders.join(', ')}`)
})

test('the VAT rate is read from settings, never hardcoded in the copy', () => {
  // A typed "11%" would survive an admin changing the rate. Both pages must
  // render whatever settings.vat says.
  for (const [name, src] of [['ShippingReturns', SHIPPING], ['Terms', TERMS]]) {
    assert.match(src, /settings\?\.vat\b/, `${name} does not read the VAT rate from settings`)
    const body = src.replace(/^\/\/.*$/gm, '')
    assert.ok(!/\b11\s?%/.test(body), `${name} hardcodes the VAT rate`)
  }
})

/* -- Delivery money is derived, not typed ---------------------------------- */

test('the delivery fee and threshold are read from settings, not hardcoded', () => {
  for (const [name, src] of [['ShippingReturns', SHIPPING], ['Terms', TERMS]]) {
    assert.match(src, /settings\?\.delivery\?\.fee/, `${name} hardcodes the delivery fee`)
    assert.match(src, /settings\?\.delivery\?\.freeOver/, `${name} hardcodes the threshold`)
    const body = src.replace(/^\s*\/\/.*$/gm, '')
    assert.ok(!/\$100\b/.test(body), `${name} hardcodes the $100 threshold`)
    assert.ok(!/\$5\b/.test(body), `${name} hardcodes the $5 fee`)
  }
})

test('the shipping page resolves the exactly-at-threshold case explicitly', () => {
  // The boundary the owner never specified and the code already decides
  // (`subtotal >= freeOver`). The page has to say which side it falls on, or a
  // $100 shopper cannot tell what they will be charged.
  assert.match(SHIPPING, /\{money\(freeOver\)\} or more/)
  assert.match(SHIPPING, /exactly \{money\(freeOver\)\} ships free/)
  assert.match(TERMS, /exactly \{money\(freeOver\)\} qualifies/)
})

/* -- Reachability ---------------------------------------------------------- */

test('both pages are routed, linked from the footer, and in the sitemap', () => {
  const route = read('src/app/(store)/pages/[slug]/page.jsx')
  assert.match(route, /params\.slug === 'shipping'/)
  assert.match(route, /params\.slug === 'terms'/)

  const footer = read('src/components/Footer.jsx')
  assert.match(footer, /href="\/pages\/shipping"/)
  assert.match(footer, /href="\/pages\/terms"/)
  assert.match(footer, /href="\/pages\/privacy"/)

  const sitemap = read('src/app/sitemap.js')
  assert.match(sitemap, /\/pages\/shipping/)
  assert.match(sitemap, /\/pages\/terms/)
})

test('robots.txt does not block the policy pages or the Merchant feed', () => {
  const robots = read('src/app/robots.js')
  const disallow = robots.match(/disallow:\s*\[([^\]]*)\]/)?.[1] ?? ''
  for (const p of ['/pages', '/google-merchant', '/sitemap']) {
    assert.ok(!disallow.includes(p), `robots.txt disallows ${p}`)
  }
})
