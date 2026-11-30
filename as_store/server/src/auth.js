import jwt from 'jsonwebtoken'

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me'

// JWT_SECRET signs more than admin sessions: customer sessions (kind
// 'customer'), guest order-tracking links (kind 'order', in every confirmation
// email) and the Google/Apple sign-in `state` (kind 'google_state' /
// 'apple_state', handed to anyone who opens the sign-in start URL). A valid
// signature therefore proves nothing about who is calling. Admin access is an
// explicit claim — kind 'admin' for the one admin email — and anything without
// it is refused. Rejecting the kinds we know about instead (which is what this
// file used to do) let every other kind through as an admin.
const ADMIN_KIND = 'admin'

export function signAdminToken(email) {
  return jwt.sign({ kind: ADMIN_KIND, email }, SECRET, { expiresIn: '7d' })
}

// Validate credentials against the single admin defined in .env.
export function login(email, password) {
  const okEmail = email && email === process.env.ADMIN_EMAIL
  const okPass = password && password === process.env.ADMIN_PASSWORD
  return okEmail && okPass ? signAdminToken(email) : null
}

const bearer = (req) => {
  const header = req.headers.authorization || ''
  return header.startsWith('Bearer ') ? header.slice(7) : null
}

// The admin payload, or null for anything else: a bad signature, an expired
// token, or a perfectly valid token of another kind. The email is compared too,
// so changing ADMIN_EMAIL ends the old admin's sessions, and an unset
// ADMIN_EMAIL (undefined === undefined) can never match.
function adminPayload(token) {
  let payload
  try {
    payload = jwt.verify(token, SECRET)
  } catch {
    return { error: 'Invalid or expired token' }
  }
  const adminEmail = process.env.ADMIN_EMAIL
  const ok =
    payload?.kind === ADMIN_KIND &&
    typeof payload.email === 'string' &&
    Boolean(adminEmail) &&
    payload.email === adminEmail
  return ok ? { admin: payload } : { error: 'Unauthorized' }
}

// Express middleware: require an admin Bearer token.
export function requireAuth(req, res, next) {
  const token = bearer(req)
  if (!token) return res.status(401).json({ error: 'Unauthorized' })
  const { admin, error } = adminPayload(token)
  if (!admin) return res.status(401).json({ error })
  req.admin = admin
  next()
}

// Optional auth: attaches req.admin if a valid admin token is present, but never
// blocks. Every other token — customer, order, sign-in state — is anonymous here.
export function optionalAuth(req, _res, next) {
  const token = bearer(req)
  if (token) {
    const { admin } = adminPayload(token)
    if (admin) req.admin = admin
  }
  next()
}
