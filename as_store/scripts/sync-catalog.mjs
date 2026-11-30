#!/usr/bin/env node
/**
 * One command: scrape the source shops from THIS machine, then update the AS
 * Store catalog with what they found.
 *
 *   cd as_store && npm run sync-catalog                 the live store (VPS)
 *   cd as_store && npm run sync-catalog -- --local      a local database instead
 *
 * It exists because the shops block the VPS's IP, so the admin "Import products"
 * page comes back empty. Everything that needs to talk to a shop happens here on
 * your laptop; only the finished data and photos travel to the server.
 *
 * The shops are listed in scripts/catalog-sources.json. A product two shops
 * sell is one product, at the CHEAPEST price, listed from that shop — see
 * server/src/catalogMatch.js for how the same product is recognised across
 * shops (part numbers, barcodes, identical titles — never looser ones), and
 * server/src/catalogCategories.js for how a shop with no categories is filed.
 *
 *   1. preflight        is each shop answering pages, or a bot wall?
 *   2. scrape           python scraper/scrape.py, one folder per shop
 *   3. photos           downloaded locally, named the way the import expects
 *   4. upload           one tarball + products.json over scp       (not --local)
 *   5. photos in place  unpacked into the API's UPLOAD_DIR (before any DB write,
 *                       so no product ever points at an image that isn't there)
 *   6. backup           pg_dump of the database
 *   7. dry run          prints exactly what would change — then asks you
 *   8. import           every shop's listings planned together, the cheapest
 *                       offer setting each product; updates, inserts, hides
 *                       what a shop dropped, purges the storefront cache
 *
 * A whole-catalog run is a mirror, per shop: a product a shop no longer lists is
 * hidden here too (--no-delist opts out) — unless another shop still sells it,
 * in which case that shop's listing takes it over in the same run.
 * Hidden, never deleted — see as_store/OFFLINE-IMPORT.md.
 *
 * The VPS target comes from deploy.env at the repo root — the same file
 * `npm run deploy` uses.
 */

import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyProduct } from '../server/src/catalogCategories.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const AS_STORE = path.join(HERE, '..')
const ROOT = path.join(AS_STORE, '..')
const SCRAPER_DIR = path.join(AS_STORE, 'scraper')
const SERVER_DIR = path.join(AS_STORE, 'server')
const SOURCES_FILE = path.join(HERE, 'catalog-sources.json')

const USAGE = `
Scrape the source shops here, then update the AS Store catalog.

  npm run sync-catalog -- [options]

  --source <keys>   Only these shops, comma-separated keys from
                    scripts/catalog-sources.json (default: every enabled one)
  --url <url>       One shop by address instead (a listed shop keeps its
                    priority; an unlisted one ranks below all listed ones)
  --list            Show the configured shops and exit
  --local           Import into the LOCAL database (as_store/server/.env, or
                    DATABASE_URL if set) instead of the live store. Nothing is
                    sent to the VPS. Use this to test before touching production.
  --mode <mode>     site | auto | crawl | single  (default: the shop's own, site)
  --limit <n>       Stop after n products per shop (default 0 = everything)
  --workers <n>     Parallel fetches (default: the shop's own "workers", else 10)
  --reuse <dir>     Skip the scrape, use an existing run folder
  --no-delist       Keep products a shop no longer sells (default: hide them)
  --delist-floor <n>  How much of what we still list from a shop its scrape must
                    cover before the mirror is trusted, 0-1 (default 0.5). Lower
                    it only when you know the shop really has shrunk that much —
                    it is the one guard between a half-finished crawl and a mass
                    hiding.
  --dry-run         Stop after showing what the import would change
  --yes             Don't ask before writing to the database
  --deploy          Put the import tool on the VPS first if it isn't there yet
                    (commits the tooling files, pushes, deploys). One-time.
`

// --- output helpers --------------------------------------------------------
const C = process.stdout.isTTY
  ? { dim: '\x1b[2m', bold: '\x1b[1m', red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m', off: '\x1b[0m' }
  : { dim: '', bold: '', red: '', green: '', yellow: '', cyan: '', off: '' }

let stepNo = 0
const step = (msg) => console.log(`\n${C.cyan}${C.bold}[${++stepNo}] ${msg}${C.off}`)
const info = (msg) => console.log(`    ${msg}`)
const dim = (msg) => console.log(`${C.dim}    ${msg}${C.off}`)
const warn = (msg) => console.log(`    ${C.yellow}${msg}${C.off}`)
function fail(msg) {
  console.error(`\n${C.red}x ${msg}${C.off}\n`)
  process.exit(1)
}

// --- args ------------------------------------------------------------------
const opts = {
  url: '', source: '', mode: '', limit: 0, workers: null, reuse: '', dryRun: false, yes: false, deploy: false,
  delist: true, delistFloor: null, local: false, list: false,
}
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a === '--url') opts.url = argv[++i]
  else if (a === '--source') opts.source = argv[++i]
  else if (a === '--mode') opts.mode = argv[++i]
  else if (a === '--limit') opts.limit = Number(argv[++i])
  else if (a === '--workers') opts.workers = Number(argv[++i])
  else if (a === '--reuse') opts.reuse = argv[++i]
  else if (a === '--no-delist') opts.delist = false
  else if (a === '--delist-floor') opts.delistFloor = Number(argv[++i])
  else if (a === '--dry-run') opts.dryRun = true
  else if (a === '--yes' || a === '-y') opts.yes = true
  else if (a === '--deploy') opts.deploy = true
  else if (a === '--local') opts.local = true
  else if (a === '--list') opts.list = true
  else if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0) }
  else fail(`Unknown option: ${a}\n${USAGE}`)
}
if (opts.mode && !['site', 'auto', 'crawl', 'single'].includes(opts.mode)) fail('--mode must be one of site, auto, crawl, single')
if (opts.delistFloor !== null && !(opts.delistFloor >= 0 && opts.delistFloor <= 1)) {
  fail('--delist-floor must be a number between 0 and 1.')
}
if (opts.local && opts.deploy) fail('--deploy ships to the VPS; it makes no sense with --local.')

// --- the shops -------------------------------------------------------------
const hostOf = (u) => {
  try {
    return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./i, '').toLowerCase()
  } catch {
    return ''
  }
}

function loadSources() {
  if (!fs.existsSync(SOURCES_FILE)) fail(`${SOURCES_FILE} is missing.`)
  const cfg = JSON.parse(fs.readFileSync(SOURCES_FILE, 'utf8'))
  const list = (cfg.sources || []).map((s) => ({ mode: 'site', enabled: true, ...s, host: hostOf(s.url) }))
  for (const s of list) {
    if (!s.key || !/^[a-z0-9_-]+$/i.test(s.key)) fail(`catalog-sources.json: bad key ${JSON.stringify(s.key)}`)
    if (!s.host) fail(`catalog-sources.json: ${s.key} has no usable url`)
    if (s.skuSuffix) {
      try {
        s.skuSuffixRe = new RegExp(s.skuSuffix, 'i')
      } catch (e) {
        fail(`catalog-sources.json: ${s.key}.skuSuffix is not a valid regex: ${e.message}`)
      }
    }
  }
  return list
}

// A shop's own SKU convention: the manufacturer's part number with the shop's
// codes appended — 961souq sells Lenovo's 83N30010US as "83N30010US-R1-M". The
// part number is what another shop lists the same product under, so it is
// recovered here as the listing's `mpn`, which the import matches on (see
// server/src/catalogMatch.js). The shop's SKU itself is kept untouched: it is
// still the key for that shop's own re-slugged pages.
//
// `"categories": "classify"` files the shop's products into the store's own
// categories by title (server/src/catalogCategories.js) instead of using the
// shop's own trail — 961souq's pages carry none worth having.
//
// `"exclude": [...]` keeps a shop to what AS sells: any product whose category
// falls under one of those paths ("Home & Lifestyle" — cosmetics, appliances,
// toys…) is left out of the import altogether, and so is one no rule can
// identify, since "unknown" is not evidence it belongs here (the owner's call,
// 2026-11-30: nothing from 961souq outside what the store sells). A product
// left out is never imported, and one imported before is delisted like any
// other the shop stopped offering.
function prepareForImport(products, source) {
  let derived = 0
  const excluded = { outside: 0, unknown: 0, byCategory: {} }
  const exclude = (source?.exclude || []).map((p) => String(p).toLowerCase())
  const keep = []
  for (const p of products) {
    if (source?.categories === 'classify') {
      const c = classifyProduct({ name: p.name, brand: p.brand })
      p.category_path = c ? c.path : []
      p.categories = []
      if (!c) p.unfiled = true
    }
    if (exclude.length) {
      const path = (p.category_path || []).join(' > ')
      const low = path.toLowerCase()
      if (!path && source?.categories === 'classify') {
        excluded.unknown++
        continue
      }
      const hit = exclude.find((e) => low === e || low.startsWith(`${e} > `))
      if (hit) {
        excluded.outside++
        excluded.byCategory[path] = (excluded.byCategory[path] || 0) + 1
        continue
      }
    }
    keep.push(p)
    if (source?.skuSuffixRe && !p.mpn && p.sku && source.skuSuffixRe.test(p.sku)) {
      const mpn = p.sku.replace(source.skuSuffixRe, '').trim()
      if (mpn && mpn !== p.sku) {
        p.mpn = mpn
        derived++
      }
    }
    if (source?.maxImages > 0 && Array.isArray(p.images)) p.images = p.images.slice(0, source.maxImages)
  }
  return { products: keep, derived, excluded }
}

const SOURCES = loadSources()

if (opts.list) {
  console.log(`${C.bold}Catalog sources${C.off} (${path.relative(ROOT, SOURCES_FILE)}), highest priority first:\n`)
  let rank = 0
  for (const s of SOURCES) {
    const tag = s.enabled ? `${C.green}#${++rank}${C.off}` : `${C.dim}off${C.off}`
    console.log(`  ${tag}  ${s.key.padEnd(12)} ${s.url}  (${s.mode})`)
    if (s.note) console.log(`${C.dim}       ${s.note}${C.off}`)
  }
  process.exit(0)
}

// Ranking covers every ENABLED shop, whether or not it runs today: a ranked
// shop's last-known price keeps competing on a day it isn't scraped, so running
// one shop on its own can't replace a cheaper price from another. A disabled
// shop is left out on purpose — its products are no longer refreshed, so any
// enabled shop selling the same thing should take them over. (Rank itself only
// breaks price ties.)
const PRIORITY = SOURCES.filter((s) => s.enabled).map((s) => s.host)

let selected
if (opts.url) {
  const h = hostOf(opts.url)
  if (!h) fail(`--url ${opts.url} is not a usable address`)
  const known = SOURCES.find((s) => s.host === h)
  selected = [known ? { ...known, url: opts.url } : { key: h.replace(/[^a-z0-9]+/g, '-'), label: h, url: opts.url, mode: 'site', host: h }]
  if (!PRIORITY.includes(h)) PRIORITY.push(h)
} else if (opts.source) {
  const keys = opts.source.split(',').map((k) => k.trim()).filter(Boolean)
  selected = keys.map((k) => SOURCES.find((s) => s.key === k) || fail(`No source "${k}" in catalog-sources.json (try --list).`))
  // Naming a disabled shop runs it anyway — that is how one is tried before
  // being switched on — ranked after every enabled shop, so it can never take
  // a product over from one.
  for (const s of selected.filter((x) => !x.enabled)) {
    console.log(`${C.yellow}! ${s.key} is disabled in catalog-sources.json — running it because you named it.${C.off}`)
    if (s.note) console.log(`${C.dim}  ${s.note}${C.off}`)
    if (!PRIORITY.includes(s.host)) PRIORITY.push(s.host)
  }
} else {
  selected = SOURCES.filter((s) => s.enabled)
}
if (!selected.length) fail('No shops to sync — enable one in scripts/catalog-sources.json.')
for (const s of selected) s.mode = opts.mode || s.mode || 'site'

// --- elapsed / remaining ---------------------------------------------------
const started = Date.now()
function duration(ms) {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

// Run a command, streaming its output. Rejects on a non-zero exit.
//
// `progress` turns a child's own "[483/1330]" chatter into a time estimate: the
// long steps here are a 20-minute scrape and a few thousand image downloads, and
// watching them without knowing how much is left is the worst part of the job.
function run(cmd, args, { cwd = ROOT, stdin = null, quiet = false, progress = null, noStdin = false, okCodes = [0], env = {} } = {}) {
  return new Promise((resolve, reject) => {
    if (!quiet) dim(`$ ${cmd} ${args.join(' ')}`)
    const t0 = Date.now()
    const child = spawn(cmd, args, {
      cwd,
      stdio: [noStdin ? 'ignore' : stdin === null ? 'inherit' : 'pipe', progress ? 'pipe' : 'inherit', progress ? 'pipe' : 'inherit'],
      env: { ...process.env, PYTHONUNBUFFERED: '1', AS_SYNC_CATALOG: '1', ...env },
    })

    if (progress) {
      let buf = ''
      let firstAt = 0
      let firstDone = 0
      let lastShown = 0

      const show = (done, total, force = false) => {
        const now = Date.now()
        if (!force && now - lastShown < 10_000) return
        lastShown = now
        const pct = Math.round((done / total) * 100)
        // Rate from the first counted item, not from process start — the scraper
        // spends its first minutes collecting links, which would skew it slow.
        const elapsed = now - (firstAt || now)
        const rate = elapsed > 0 ? (done - firstDone) / elapsed : 0
        const left =
          done >= total ? 'done'
          : rate > 0 ? `about ${duration((total - done) / rate)} left`
          : 'estimating…'
        console.log(`${C.cyan}    ── ${done}/${total} (${pct}%) · ${duration(now - t0)} elapsed · ${left}${C.off}`)
      }

      const onChunk = (chunk) => {
        buf += chunk.toString()
        const lines = buf.split(/\r?\n/)
        buf = lines.pop() ?? ''
        for (const line of lines) {
          console.log(line)
          const p = progress(line)
          if (!p) continue
          if (p.counting) {
            // No total yet (the scraper is still discovering products).
            if (Date.now() - lastShown > 10_000) {
              lastShown = Date.now()
              console.log(`${C.cyan}    ── ${p.counting} found so far · ${duration(Date.now() - t0)} elapsed${C.off}`)
            }
            continue
          }
          if (!firstAt) {
            firstAt = Date.now()
            firstDone = p.done
          }
          show(p.done, p.total, p.done === p.total)
        }
      }
      child.stdout.on('data', onChunk)
      child.stderr.on('data', onChunk)
    }

    child.on('error', (e) => reject(new Error(e.code === 'ENOENT' ? `'${cmd}' is not on your PATH.` : e.message)))
    child.on('exit', (code) => {
      if (progress) dim(`(${duration(Date.now() - t0)})`)
      okCodes.includes(code) ? resolve(code) : reject(new Error(`${cmd} exited with ${code}`))
    })
    if (stdin !== null) {
      child.stdin.write(stdin)
      child.stdin.end()
    }
  })
}

// "[483/1330] Product name — 218.0 USD" while scraping products, and
// "page 7: +25 product(s) (total 175)" while still collecting links. The
// [n/total] total is how many product URLs the scraper FOUND, as opposed to how
// many it managed to read — the gap between the two tells a shrinking shop
// apart from a crawl that fell over, and nothing downstream can see it:
// products.json records only the successes.
function scrapeProgress(onTotal) {
  return (line) => {
    const m = /^\s*\[(\d+)\/(\d+)\]/.exec(line)
    if (m) {
      onTotal(Number(m[2]))
      return { done: Number(m[1]), total: Number(m[2]) }
    }
    const c = /\(total (\d+)\)\s*$/.exec(line)
    return c ? { counting: Number(c[1]) } : null
  }
}

// "  …1200/3677  (downloaded 900, already there 300, failed 0)"
const stageProgress = (line) => {
  const m = /(\d+)\/(\d+)\s+\(downloaded/.exec(line)
  return m ? { done: Number(m[1]), total: Number(m[2]) } : null
}

// Same, but captures stdout — for the small probe commands.
function capture(cmd, args, { stdin = null, cwd = ROOT } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: [stdin === null ? 'ignore' : 'pipe', 'pipe', 'inherit'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.on('error', (e) => reject(new Error(e.code === 'ENOENT' ? `'${cmd}' is not on your PATH.` : e.message)))
    child.on('exit', (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(`${cmd} exited with ${code}`))))
    if (stdin !== null) {
      child.stdin.write(stdin)
      child.stdin.end()
    }
  })
}

async function confirm(question) {
  if (opts.yes) return true
  if (!process.stdin.isTTY) fail(`${question}\n  No terminal to ask in — re-run with --yes if that is what you want.`)
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = (await rl.question(`\n${C.bold}${question}${C.off} [y/N] `)).trim().toLowerCase()
  rl.close()
  // Let go of the console: readline leaves stdin flowing and referenced, which
  // both keeps the process alive at exit and confuses child processes that
  // inherit the handle.
  process.stdin.pause()
  return answer === 'y' || answer === 'yes'
}

// --- 1. is the shop serving pages, or a bot wall? --------------------------
const PYTHON = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3')
// scrape.py's exit code for a site answering with a bot challenge.
const EXIT_BLOCKED = 4

// A shop behind a bot challenge answers every request with the challenge page,
// so a 25-minute scrape of it reads nothing — and, worse, reads like a shop that
// emptied its catalog. One request finds out first.
//
// The question is put by the scraper itself (`scrape.py --probe`: same client,
// headers and robots check), never by Node or curl: bot walls sort clients by
// fingerprint, so only the scraper's own client gets the scraper's answer.
// (961souq.com challenges curl but serves Python and Node normally, robots.txt
// included — a check with the wrong client gets the wrong answer either way.)
// This only ever looks: a challenge is the site saying no, and the answer to it
// is a feed or an allowlist from the business, not a different client.
function preflight(url) {
  return new Promise((resolve) => {
    const child = spawn(PYTHON, ['scrape.py', '--probe', url], {
      cwd: SCRAPER_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('error', (e) =>
      resolve({ ok: false, why: e.code === 'ENOENT' ? `'${PYTHON}' is not on your PATH` : e.message }),
    )
    child.on('exit', (code) => {
      const lines = out.trim().split(/\r?\n/)
      const last = lines.reverse().find((l) => /^(OK|BLOCKED|UNREACHABLE)\b/.test(l)) || lines[0] || ''
      if (code === 0) resolve({ ok: true })
      else if (code === EXIT_BLOCKED) {
        resolve({
          ok: false,
          why: `${last.replace(/^BLOCKED\s*/, '')}. Nothing to scrape — it needs a product feed or an allowlist from the business.`,
        })
      } else resolve({ ok: false, why: last.replace(/^UNREACHABLE\s*/, '') || `the probe exited with ${code}` })
    })
  })
}

// --- where the import runs -------------------------------------------------
function loadTarget() {
  const file = path.join(ROOT, 'deploy.env')
  if (!fs.existsSync(file)) {
    fail(`deploy.env not found at ${file}.\n  Run \`npm run deploy:store\` once from the repo root — it creates it.\n  (Or test against your local database with --local.)`)
  }
  const cfg = {}
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (m && !line.trimStart().startsWith('#')) cfg[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
  }
  const host = cfg.DEPLOY_HOST
  if (!host) fail('DEPLOY_HOST is missing from deploy.env.')
  return {
    host,
    user: cfg.DEPLOY_USER || 'root',
    port: cfg.DEPLOY_PORT || '22',
    remotePath: cfg.DEPLOY_PATH || '/opt/as-company',
    key: cfg.DEPLOY_KEY || path.join(process.env.USERPROFILE || process.env.HOME || '', '.ssh', 'id_ed25519'),
  }
}

// The local database the import would write to: DATABASE_URL from the
// environment if set (dotenv never overrides it), else as_store/server/.env.
function localDatabase() {
  let url = process.env.DATABASE_URL || ''
  let uploadDir = process.env.UPLOAD_DIR || ''
  const envFile = path.join(SERVER_DIR, '.env')
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = /^\s*(DATABASE_URL|UPLOAD_DIR)\s*=\s*(.*)$/.exec(line)
      if (!m) continue
      const v = m[2].trim().replace(/^["']|["']$/g, '')
      if (m[1] === 'DATABASE_URL' && !url) url = v
      if (m[1] === 'UPLOAD_DIR' && !uploadDir) uploadDir = v
    }
  }
  if (!url) fail('No DATABASE_URL — set one, or put it in as_store/server/.env.')
  let label = url
  try {
    const u = new URL(url)
    label = `${u.hostname}:${u.port || 5432}${u.pathname}`
  } catch { /* keep as-is, minus nothing secret we can strip */ }
  if (/@/.test(label)) label = label.replace(/\/\/[^@]*@/, '//')
  return { url, label, uploadDir: path.resolve(SERVER_DIR, uploadDir || 'uploads') }
}

// pg_dump for the local backup — on PATH, or a standard Windows install.
function findPgDump() {
  const exe = process.platform === 'win32' ? 'pg_dump.exe' : 'pg_dump'
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (dir && fs.existsSync(path.join(dir, exe))) return path.join(dir, exe)
  }
  if (process.platform === 'win32') {
    const base = 'C:\\Program Files\\PostgreSQL'
    if (fs.existsSync(base)) {
      const versions = fs.readdirSync(base).sort((a, b) => Number(b) - Number(a))
      for (const v of versions) {
        const p = path.join(base, v, 'bin', exe)
        if (fs.existsSync(p)) return p
      }
    }
  }
  return ''
}

// ===========================================================================
console.log(`${C.bold}AS Store — catalog sync${C.off}`)
const T = opts.local ? null : loadTarget()
const LOCAL = opts.local ? localDatabase() : null
const TARGET = T ? `${T.user}@${T.host}` : ''
const SSH_ARGS = T ? ['-i', T.key, '-p', T.port, '-o', 'StrictHostKeyChecking=accept-new'] : []
const SCP_ARGS = T ? ['-i', T.key, '-P', T.port, '-o', 'StrictHostKeyChecking=accept-new'] : [] // scp wants -P
const REMOTE_SERVER = T ? `${T.remotePath}/as_store/server` : ''

// Remote scripts go over stdin (`bash -s`) so nothing has to survive a round of
// shell quoting on the way there.
const remote = (script, { quiet = false, okCodes = [0] } = {}) =>
  run('ssh', [...SSH_ARGS, TARGET, 'bash -s'], { stdin: script, quiet, okCodes })
const remoteCapture = (script) => capture('ssh', [...SSH_ARGS, TARGET, 'bash -s'], { stdin: script })

info(`shops:   ${selected.map((s) => `${s.key} (${s.host}, ${s.mode})`).join(' · ')}`)
info(`ranking: ${PRIORITY.map((h, i) => `${i + 1}. ${h}`).join('  ')}`)
info(
  opts.local
    ? `target:  ${C.yellow}LOCAL database ${LOCAL.label}${C.off} — the live store is not touched`
    : `target:  ${TARGET}:${T.port}  ${REMOTE_SERVER}  ${C.bold}(the live store)${C.off}`,
)
if (opts.delistFloor !== null) {
  info(`floor:   ${Math.round(opts.delistFloor * 100)}% (default 50%) — a scrape may hide that much of a shop's products`)
}

const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
const runDir = opts.reuse ? path.resolve(opts.reuse) : path.join(SERVER_DIR, 'scrapes', `sync-${stamp}`)
const productsFile = path.join(runDir, 'products.json')
// What this run did per shop — how complete each crawl was, and whether it may
// mirror — written beside its output so that --reuse is held to the same
// standard as the run that produced it: reuse skips the scrape, and an
// unverifiable partial run is the one most likely to be reused.
const runMetaFile = path.join(runDir, 'sources-run.json')
const stageDir = path.join(runDir, 'stage')
const tarball = path.join(runDir, 'photos.tar.gz')
const remoteDir = `/tmp/as-catalog-sync-${stamp}`
const reportFile = path.join(runDir, 'import-report.json')

// Share of the URLs it discovered that a mirroring run must actually read.
const SCRAPE_FLOOR = 0.9

/** @type {{key,label,host,url,mode,discovered,read,delist,why,file}[]} */
let ran = []

if (opts.reuse) {
  step('Scrape — skipped')
  if (!fs.existsSync(productsFile)) fail(`No products.json in ${runDir}`)
  info(`reusing ${productsFile}`)
  if (fs.existsSync(runMetaFile)) {
    ran = JSON.parse(fs.readFileSync(runMetaFile, 'utf8')).sources
  } else {
    // A run folder from before multi-shop sync: one shop, its completeness in
    // scrape-meta.json — or nothing, which cannot be trusted to mirror.
    const legacy = path.join(runDir, 'scrape-meta.json')
    const products = JSON.parse(fs.readFileSync(productsFile, 'utf8'))
    const host = hostOf(products[0]?.url || '')
    const meta = fs.existsSync(legacy) ? JSON.parse(fs.readFileSync(legacy, 'utf8')) : null
    const complete = meta && meta.mode === 'site' && meta.discovered && meta.read / meta.discovered >= SCRAPE_FLOOR
    ran = [{
      key: host, label: host, host, url: meta?.url || host, mode: meta?.mode || '?', discovered: meta?.discovered || 0, read: products.length,
      delist: Boolean(complete),
      why: complete ? '' : meta ? 'that crawl was partial' : 'no scrape-meta.json — no record of how complete that crawl was',
    }]
    if (!PRIORITY.includes(host)) PRIORITY.push(host)
  }
} else {
  // --- preflight ----------------------------------------------------------
  step('Checking the shops answer')
  const live = []
  for (const s of selected) {
    const r = await preflight(s.url)
    if (r.ok) {
      info(`${C.green}ok${C.off}    ${s.key}  ${s.url}`)
      live.push(s)
    } else {
      warn(`skip  ${s.key}  ${s.url} — ${r.why}`)
    }
  }
  if (!live.length) fail('No shop answered with pages — nothing to scrape, and nothing was touched.')

  // --- scrape, one folder per shop -----------------------------------------
  for (const s of live) {
    step(`Scraping ${s.label} — ${s.url}`)
    const dir = path.join(runDir, s.key)
    fs.mkdirSync(dir, { recursive: true })
    const modeFlag = { site: '--site', auto: '--auto', crawl: '--crawl', single: '--url' }[s.mode]
    const workers = opts.workers ?? s.workers ?? 10
    const args = ['scrape.py', modeFlag, s.url, '--out', dir, '--name', 'products', '--format', 'json', '--workers', String(workers)]
    if (opts.limit > 0) args.push('--limit', String(opts.limit))
    let discovered = 0
    const code = await run(PYTHON, args, {
      cwd: SCRAPER_DIR,
      progress: scrapeProgress((n) => (discovered = n)),
      okCodes: [0, EXIT_BLOCKED],
    }).catch((e) => {
      warn(`${s.key}: ${e.message} — is Python installed, with \`pip install -r scraper/requirements.txt\` done?`)
      return -1
    })
    // A shop that started challenging partway through: the scraper stopped and
    // exported nothing, so nothing from it is imported (or hidden) this run.
    if (code === EXIT_BLOCKED) warn(`${s.key} started answering with a bot challenge — the scrape stopped, nothing from it this run`)
    const file = path.join(dir, 'products.json')
    const products = code === 0 && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []

    // Mirroring only makes sense for a run that could have seen the whole shop.
    // A single-product, one-category or --limit run legitimately brings back a
    // fraction of the catalog, and calling the remainder "delisted" would hide
    // the store.
    //
    // And a crawl that found 1,339 products and read 782 of them is not a shop
    // that stopped selling 557 things — it is a crawl that broke halfway. The
    // import's --delist-floor cannot tell the difference: it sees only the 782
    // that arrived, which against a catalog that size still clears 50% and
    // would hide the rest. The URLs the scraper failed on exist nowhere but
    // here, so this is where it is checked — per shop, so one shop's bad crawl
    // costs only that shop its mirror, not the others theirs.
    let delist = opts.delist && s.mode === 'site' && !(opts.limit > 0)
    let why = !opts.delist ? '--no-delist' : s.mode !== 'site' ? `mode ${s.mode} is not a whole-shop scrape` : opts.limit > 0 ? '--limit' : ''
    if (!products.length) {
      delist = false
      why = 'nothing was scraped'
    } else if (delist && discovered && products.length / discovered < SCRAPE_FLOOR) {
      delist = false
      why =
        `the scrape read only ${products.length} of the ${discovered} product(s) it found ` +
        `(${Math.round((products.length / discovered) * 100)}%, floor ${Math.round(SCRAPE_FLOOR * 100)}%) — a failed crawl, not a shrinking shop`
    }
    ran.push({ key: s.key, label: s.label, host: s.host, url: s.url, mode: s.mode, discovered, read: products.length, delist, why, file })
    info(`${products.length ? C.green : C.red}${products.length} product(s)${C.off} from ${s.key}`)
    if (delist && discovered > products.length) {
      info(`${C.red}note${C.off}  the scrape missed ${discovered - products.length} of ${discovered} — they will be treated as delisted`)
    }
    if (!delist && opts.delist && products.length) warn(`${s.key} will be imported without delisting: ${why}`)
  }

  // One file, shops in priority order — the import processes them in that order.
  const order = (h) => (PRIORITY.includes(h) ? PRIORITY.indexOf(h) : PRIORITY.length)
  const merged = ran
    .filter((r) => r.read)
    .sort((a, b) => order(a.host) - order(b.host))
    .flatMap((r) => {
      const scraped = JSON.parse(fs.readFileSync(r.file, 'utf8'))
      const source = SOURCES.find((s) => s.key === r.key)
      const { products: items, derived, excluded } = prepareForImport(scraped, source)
      if (derived) info(`${r.key}: part number recovered from the shop's SKU on ${derived} of ${items.length}`)
      if (source?.categories === 'classify') {
        info(`${r.key}: filed into the store's categories by title`)
      }
      if (excluded.outside || excluded.unknown) {
        info(
          `${r.key}: ${C.bold}keeping ${items.length} of ${scraped.length}${C.off} — left out ${excluded.outside} outside what AS sells` +
            (excluded.unknown ? `, ${excluded.unknown} no rule could identify` : ''),
        )
        const top = Object.entries(excluded.byCategory).sort((a, b) => b[1] - a[1])
        dim(top.map(([k, n]) => `${n} ${k}`).join(' · '))
      }
      r.kept = items.length
      r.excluded = excluded
      return items
    })
  fs.writeFileSync(productsFile, JSON.stringify(merged))
  fs.writeFileSync(
    runMetaFile,
    JSON.stringify({ at: new Date().toISOString(), priority: PRIORITY, sources: ran.map(({ file, ...r }) => r) }, null, 2),
  )
}

const products = JSON.parse(fs.readFileSync(productsFile, 'utf8'))
step('What was scraped')
for (const r of ran) {
  info(
    `${r.key.padEnd(12)} ${String(r.read).padStart(5)} product(s)` +
      (r.discovered ? ` of ${r.discovered} found` : '') +
      `  · mirror ${r.delist ? `${C.green}on${C.off}` : `${C.yellow}off${C.off} (${r.why})`}`,
  )
}
if (!products.length) fail('Nothing was scraped — stopping before touching the store.')

// What the import is told: the ranking, and which shops it may mirror.
const mirrored = ran.filter((r) => r.delist).map((r) => r.host)
const notMirrored = ran.filter((r) => !r.delist).map((r) => r.host)
const importFlags = ['--priority', PRIORITY.join(',')]
if (mirrored.length) {
  importFlags.push('--delist')
  if (notMirrored.length) importFlags.push('--delist-skip', notMirrored.join(','))
  if (opts.delistFloor !== null) importFlags.push('--delist-floor', String(opts.delistFloor))
}

// --- 2. photos -------------------------------------------------------------
step('Downloading the product photos')
dim('(from here — the VPS cannot reach the shops, which is the whole point)')
await run(process.execPath, ['src/import-scrape.js', productsFile, '--stage-images', stageDir, '--workers', '8'], {
  cwd: SERVER_DIR,
  progress: stageProgress,
})
const staged = fs.existsSync(stageDir) ? fs.readdirSync(stageDir).filter((f) => f.startsWith('scrape-')) : []
if (!staged.length) fail('No photos were downloaded — stopping.')

const ask = (n) =>
  mirrored.length ?
    `Update ${opts.local ? 'the LOCAL database' : 'the live store'} with these ${n} product(s), and hide the ones listed above as gone?`
  : `Update ${opts.local ? 'the LOCAL database' : 'the live store'} with these ${n} product(s)?`

// ===========================================================================
// --local: the same import, against a database on this machine. Nothing leaves
// the laptop — this is how a new shop is tried before production sees it.
if (opts.local) {
  const env = { DATABASE_URL: LOCAL.url, UPLOAD_DIR: LOCAL.uploadDir }

  step('Putting the photos in place (local)')
  fs.mkdirSync(LOCAL.uploadDir, { recursive: true })
  const have = new Set(fs.readdirSync(LOCAL.uploadDir))
  let copied = 0
  for (const f of staged) {
    if (have.has(f)) continue
    fs.copyFileSync(path.join(stageDir, f), path.join(LOCAL.uploadDir, f))
    copied++
  }
  info(`${staged.length} photo(s) staged, ${staged.length - copied} already in ${LOCAL.uploadDir} → copied ${copied}`)

  step('Backing up the local database')
  const pgDump = findPgDump()
  const backup = path.join(runDir, 'local-before-import.sql')
  if (pgDump) {
    await run(pgDump, ['--file', backup, LOCAL.url], { quiet: true }).then(
      () => info(`${(fs.statSync(backup).size / 1024 / 1024).toFixed(1)} MB -> ${backup}`),
      (e) => warn(`pg_dump failed (${e.message}) — continuing without a backup of a LOCAL database`),
    )
  } else {
    warn('pg_dump not found — no backup taken (this is a local database)')
  }

  step('Dry run — what the import would change')
  await run(process.execPath, ['src/import-scrape.js', productsFile, '--dry-run', ...importFlags], { cwd: SERVER_DIR, env })
  if (opts.dryRun) {
    console.log(`\n${C.green}Dry run only — nothing was written.${C.off}`)
    console.log(`Run it for real:  npm run sync-catalog -- --local --reuse "${runDir}"`)
    process.exit(0)
  }
  if (!(await confirm(ask(products.length)))) {
    console.log(`\nStopped. Nothing was written.`)
    console.log(`Resume later with:  npm run sync-catalog -- --local --reuse "${runDir}"`)
    process.exit(0)
  }

  step('Importing into the local catalog')
  const code = await run(
    process.execPath,
    ['src/import-scrape.js', productsFile, '--purge', '--report', reportFile, ...importFlags],
    { cwd: SERVER_DIR, env, okCodes: [0, 3] },
  )
  console.log(`\n${C.green}${C.bold}Local catalog updated${C.off} (${LOCAL.label}) — ${duration(Date.now() - started)} in total.`)
  if (code === 3) console.log(`${C.red}But a shop's delisting was refused — see DELISTING SKIPPED above.${C.off}`)
  if (notMirrored.length && opts.delist) console.log(`${C.yellow}Not mirrored this run: ${notMirrored.join(', ')}.${C.off}`)
  info(`report:  ${reportFile}`)
  info(`local:   ${runDir}`)
  process.exit(0)
}

// ===========================================================================
// The live store, over SSH.

// --- 3. what does the server already have? ---------------------------------
// The VPS keeps every photo a previous import downloaded, and they are named by
// a hash of the source URL — so anything it already has is byte-for-byte what we
// just staged. Sending only the difference turns a 300 MB upload into a handful
// of files, which matters on a box with a few GB free.
step('Checking the VPS')
// The probe asks for catalogMatch.js too: an older import tool on the VPS knows
// nothing of several shops (no --priority) and must not be fed this run.
const probe = await remoteCapture(`
cd '${REMOTE_SERVER}' 2>/dev/null || { echo 'IMPORT_TOOL=NO_CLONE'; exit 0; }
test -f src/import-scrape.js && test -f src/catalogMatch.js && echo 'IMPORT_TOOL=HAVE' || echo 'IMPORT_TOOL=MISSING'
UP=$(grep -oP '(?<=^UPLOAD_DIR=).*' .env | tr -d '"' | tr -d "'")
echo "UPLOAD_DIR=$UP"
echo '--FILES--'
ls -1 "$UP" 2>/dev/null | grep '^scrape-' || true
`).catch((e) => fail(`Could not reach ${TARGET}: ${e.message}`))

const [head, fileList = ''] = probe.split('--FILES--')
const present = /IMPORT_TOOL=(\w+)/.exec(head)?.[1]
const remoteUploadDir = /UPLOAD_DIR=(.*)/.exec(head)?.[1]?.trim()
if (present === 'NO_CLONE') fail(`${REMOTE_SERVER} does not exist on ${T.host}.`)
if (!remoteUploadDir) fail('Could not read UPLOAD_DIR from the API .env on the VPS.')
const remotePhotos = new Set(fileList.split('\n').map((s) => s.trim()).filter(Boolean))
info(`uploads dir: ${remoteUploadDir} (${remotePhotos.size} photo(s) already there)`)

if (present !== 'HAVE') {
  if (!opts.deploy) {
    fail(
      `The VPS doesn't have this version of the import tool yet.\n` +
        `  Re-run with --deploy and it will put it there:\n` +
        `      npm run sync-catalog -- --deploy\n` +
        `  (Or try it locally first:  npm run sync-catalog -- --local --reuse "${runDir}")`,
    )
  }
  info('not there yet — shipping it')

  // The VPS only ever gets code by pulling the branch, so anything still sitting
  // in the working tree has to be committed and pushed first. Only the paths this
  // tool actually needs — never a blanket `git add -A` over someone's repo.
  // `as_store/src` is in here because the storefront half of this feature ships
  // through the same push: Vercel rebuilds on it, and a product whose only photo
  // was the source shop's logo needs the fallback image or its page won't render.
  const SHIP_PATHS = [
    'as_store/scripts',
    'as_store/server/src',
    'as_store/src',
    // The schema the import needs (products.delisted_at, products.source_keys).
    // deploy.sh fingerprints as_store/db/*.sql to decide whether to migrate, so
    // leaving it out would ship code that reads a column the live database
    // doesn't have yet.
    'as_store/db',
    'as_store/scraper',
    'as_store/server/package.json',
    'as_store/package.json',
    'as_store/OFFLINE-IMPORT.md',
    'as_store/server/README.md',
  ]
  const pending = await capture('git', ['status', '--porcelain', '--', ...SHIP_PATHS])
  if (pending) {
    console.log(`\n    these files need to be committed and pushed for the VPS to get them:`)
    for (const line of pending.split('\n')) console.log(`      ${line.trim()}`)
    if (!(await confirm('Commit and push them?'))) fail('Nothing was committed — stopping.')
    await run('git', ['add', '--', ...SHIP_PATHS])
    await run('git', ['commit', '-m', 'chore(store): catalog sync tooling'])
  }

  const unpushed = await capture('git', ['rev-list', '--count', '@{u}..HEAD']).catch(() => '0')
  if (Number(unpushed) > 0) {
    info(`pushing ${unpushed} commit(s)`)
    await run('git', ['push'])
  }

  // Deploying is safe to retry — it fast-forwards the branch and health-checks
  // itself — so a failure here is a stop, never a half-applied state.
  //
  // noStdin is NOT optional: deploy.ps1 shells out to ssh, and an inherited
  // Windows console that this script has already used for a y/N prompt leaves
  // ssh blocking forever on its first remote probe. Handing the child no stdin
  // at all is what makes the integrated deploy work. deploy.env is required
  // above, so deploy.ps1 has nothing left to ask us.
  await run(process.execPath, [path.join(ROOT, 'scripts', 'deploy.mjs'), '--app', 'store'], { noStdin: true }).catch((e) =>
    fail(
      `The deploy did not finish: ${e.message}\n` +
        `  Your work is committed and pushed, so nothing is lost.\n` +
        `  Run it on its own to see why:  npm run deploy:store   (from as_store/ or the repo root)\n` +
        `  Then re-run this with:  npm run sync-catalog -- --reuse "${runDir}"`,
    ),
  )
  const again = await remoteCapture(`test -f '${REMOTE_SERVER}/src/catalogMatch.js' && echo HAVE || echo MISSING`)
  if (again !== 'HAVE') fail('The deploy finished but the VPS still has no src/catalogMatch.js.')
}
info('import tool present')

// --- 4. pack only the photos it is missing ---------------------------------
step('Packing the new photos')
const missing = staged.filter((f) => !remotePhotos.has(f))
info(`${staged.length} photo(s) here, ${staged.length - missing.length} already on the VPS → sending ${missing.length}`)

if (missing.length) {
  const listFile = path.join(runDir, 'to-upload.txt')
  fs.writeFileSync(listFile, missing.join('\n') + '\n')
  // Relative paths from inside the run folder, for tar and scp alike: in Git
  // Bash they are the MSYS builds, which read "C:\…" as a remote host "C" —
  // only the Windows builds PowerShell finds understand a drive letter.
  await run('tar', ['-czf', path.basename(tarball), '-C', path.basename(stageDir), '-T', path.basename(listFile)], { cwd: runDir })
  info(`${(fs.statSync(tarball).size / 1024 / 1024).toFixed(1)} MB`)
}

// --- 5. upload + unpack the photos ----------------------------------------
step('Uploading')
await remote(`mkdir -p '${remoteDir}'`, { quiet: true })
await run(
  'scp',
  [...SCP_ARGS, ...(missing.length ? [path.basename(tarball)] : []), path.basename(productsFile), `${TARGET}:${remoteDir}/`],
  { cwd: runDir },
)

if (missing.length) {
  step('Putting the photos in place')
  dim('(before any database write, so nothing can point at a missing image)')
  await remote(`
set -euo pipefail
UP='${remoteUploadDir}'
mkdir -p "$UP"
before=$(ls -1 "$UP" | wc -l)
tar -xzf '${remoteDir}/photos.tar.gz' -C "$UP"
after=$(ls -1 "$UP" | wc -l)
rm -f '${remoteDir}/photos.tar.gz'
echo "    uploads: $before files -> $after (+$((after - before)) new)"
df -h "$UP" | awk 'NR==2 {print "    disk free: " $4}'
`)
}

// --- 6. backup + dry run ---------------------------------------------------
step('Backing up the live database')
await remote(`
set -euo pipefail
cd '${REMOTE_SERVER}'
DB=$(grep -oP '(?<=^DATABASE_URL=).*' .env | tr -d '"' | tr -d "'")
pg_dump "$DB" > '${remoteDir}/as_store-before-import.sql'
echo "    $(du -h '${remoteDir}/as_store-before-import.sql' | cut -f1) -> ${remoteDir}/as_store-before-import.sql"
`)

// Host lists are [a-z0-9.-] only (hostOf), so they are safe inside the quotes.
const remoteFlags = importFlags.map((f) => `'${f}'`).join(' ')

step('Dry run — what the import would change')
await remote(`cd '${REMOTE_SERVER}' && node src/import-scrape.js '${remoteDir}/products.json' --dry-run ${remoteFlags}`)

if (opts.dryRun) {
  console.log(`\n${C.green}Dry run only — the live database was not touched.${C.off}`)
  console.log(`Run it for real:  npm run sync-catalog -- --reuse "${runDir}"`)
  process.exit(0)
}

// --- 7. import -------------------------------------------------------------
if (!(await confirm(ask(products.length)))) {
  console.log(`\nStopped. Nothing was written. The photos are already uploaded (harmless).`)
  console.log(`Resume later with:  npm run sync-catalog -- --reuse "${runDir}"`)
  process.exit(0)
}

step('Importing into the live catalog')
// Exit 3 = imported fine, but the delist guard judged a shop's scrape too
// incomplete to mirror. Not a failure of the import, so it must not roll the
// run back — but it must not read as a clean success either.
const code = await remote(
  `cd '${REMOTE_SERVER}' && node src/import-scrape.js '${remoteDir}/products.json' --purge --report '${remoteDir}/import-report.json' ${remoteFlags}`,
  { okCodes: [0, 3] },
)
// The full report (every possible duplicate, every code collision) for review.
await run('scp', [...SCP_ARGS, `${TARGET}:${remoteDir}/import-report.json`, path.basename(reportFile)], { quiet: true, cwd: runDir }).catch(() =>
  warn('could not fetch the import report — it is on the VPS'),
)

console.log(`\n${C.green}${C.bold}Live store updated${C.off} — ${duration(Date.now() - started)} in total.`)
if (code === 3) {
  console.log(`${C.red}But a shop's delisting was refused — see DELISTING SKIPPED above. The catalog still lists${C.off}`)
  console.log(`${C.red}products that shop may have dropped.${C.off}`)
}
if (notMirrored.length && opts.delist) console.log(`${C.yellow}Not mirrored this run: ${notMirrored.join(', ')}.${C.off}`)
info(`backup:  ${TARGET}:${remoteDir}/as_store-before-import.sql`)
info(`report:  ${reportFile}`)
info(`local:   ${runDir}`)
