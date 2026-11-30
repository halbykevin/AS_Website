// Admin access is an explicit claim, not "any token our secret signed".
//
// JWT_SECRET also signs customer sessions, guest order-tracking links (sent in
// every confirmation email) and the Google/Apple sign-in state (handed to anyone
// who opens the sign-in start URL). Each of those used to pass requireAuth,
// because it only refused kind 'customer'. These tests mint each one the way the
// real code does and prove an admin route refuses it — over HTTP through the
// real app, and through optionalAuth, which decides what `?all=1` reveals.

import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'

process.env.JWT_SECRET = 'test-secret'
process.env.ADMIN_EMAIL = 'admin@example.test'
process.env.ADMIN_PASSWORD = 'correct horse'
process.env.PUBLIC_URL = 'https://store-api.example.test'
process.env.APPLE_SERVICES_ID = 'lb.com.as.store.web'
process.env.GOOGLE_CLIENT_ID = 'test-client'

const { login, signAdminToken, requireAuth, optionalAuth } = await import('../src/auth.js')
const { signCustomerToken, signOrderToken } = await import('../src/customerAuth.js')
const { beginGoogleAuth } = await import('../src/google.js')
const { beginAppleWebAuth } = await import('../src/apple.js')
const { app } = await import('../src/app.js')

// The sign-in start routes put the state in the redirect URL — that is exactly
// what an anonymous visitor can read.
const fakeRes = () => ({ append() {}, setHeader() {}, getHeader() {} })
const stateFrom = (url) => new URL(url).searchParams.get('state')

const tokens = {
  order: signOrderToken(1234),
  customer: signCustomerToken({ id: 7, mobile: '96170123456' }),
  google_state: stateFrom(beginGoogleAuth(fakeRes(), '/', '')),
  apple_state: stateFrom(beginAppleWebAuth(fakeRes(), '/')),
  // A pre-fix admin token: right email, no kind. Sessions issued before the fix
  // look like this and must log in again.
  legacy_admin: jwt.sign({ email: process.env.ADMIN_EMAIL }, 'test-secret', { expiresIn: '7d' }),
  // Right kind, wrong person.
  other_email: jwt.sign({ kind: 'admin', email: 'someone@else.test' }, 'test-secret'),
  // Right claims, wrong key.
  forged: jwt.sign({ kind: 'admin', email: process.env.ADMIN_EMAIL }, 'not-our-secret'),
  expired: jwt.sign({ kind: 'admin', email: process.env.ADMIN_EMAIL }, 'test-secret', { expiresIn: -10 }),
}

let server
let base
before(async () => {
  server = app.listen(0)
  await new Promise((r) => server.once('listening', r))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server?.close())

const call = (path, token, init = {}) =>
  fetch(`${base}${path}`, {
    ...init,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) },
  })

test('the sign-in states really are signed with JWT_SECRET (so the test means something)', () => {
  assert.equal(jwt.verify(tokens.google_state, 'test-secret').kind, 'google_state')
  assert.equal(jwt.verify(tokens.apple_state, 'test-secret').kind, 'apple_state')
  assert.equal(jwt.verify(tokens.order, 'test-secret').kind, 'order')
})

for (const [kind, token] of Object.entries(tokens)) {
  test(`a ${kind} token is refused on admin routes`, async () => {
    // /api/auth/me is requireAuth and nothing else; the admin orders, customers
    // and settings routes answer 401 before touching the database.
    for (const [method, path] of [
      ['GET', '/api/auth/me'],
      ['GET', '/api/admin/orders'],
      ['GET', '/api/admin/customers'],
      ['PUT', '/api/settings'],
      ['GET', '/api/admin/wallet'],
    ]) {
      const res = await call(path, token, { method })
      assert.equal(res.status, 401, `${method} ${path} with a ${kind} token`)
    }
  })

  test(`a ${kind} token is anonymous to optionalAuth`, () => {
    const req = { headers: { authorization: `Bearer ${token}` } }
    let called = false
    optionalAuth(req, {}, () => (called = true))
    assert.equal(called, true)
    assert.equal(req.admin, undefined)
  })
}

test('no token at all is refused', async () => {
  assert.equal((await call('/api/auth/me')).status, 401)
})

test('a fresh admin token from POST /api/auth/login is accepted', async () => {
  const res = await call('/api/auth/login', null, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
  })
  assert.equal(res.status, 200)
  const { token } = await res.json()
  assert.equal(jwt.verify(token, 'test-secret').kind, 'admin')

  const me = await call('/api/auth/me', token)
  assert.equal(me.status, 200)
  assert.deepEqual(await me.json(), { email: process.env.ADMIN_EMAIL })

  const req = { headers: { authorization: `Bearer ${token}` } }
  optionalAuth(req, {}, () => {})
  assert.equal(req.admin?.email, process.env.ADMIN_EMAIL)
})

test('wrong credentials get no token', () => {
  assert.equal(login(process.env.ADMIN_EMAIL, 'wrong'), null)
  assert.equal(login('', ''), null)
})

test('an unset ADMIN_EMAIL matches nothing, not undefined === undefined', () => {
  const saved = process.env.ADMIN_EMAIL
  delete process.env.ADMIN_EMAIL
  try {
    const token = jwt.sign({ kind: 'admin' }, 'test-secret')
    let status
    requireAuth(
      { headers: { authorization: `Bearer ${token}` } },
      { status: (s) => ((status = s), { json() {} }) },
      () => assert.fail('must not reach the route'),
    )
    assert.equal(status, 401)
  } finally {
    process.env.ADMIN_EMAIL = saved
  }
})

test('signAdminToken is what login issues', () => {
  const payload = jwt.verify(signAdminToken('x@y.z'), 'test-secret')
  assert.equal(payload.kind, 'admin')
  assert.equal(payload.email, 'x@y.z')
})
