#!/usr/bin/env node
/**
 * Build the iOS app on EAS and upload it to App Store Connect, in one command.
 *
 *   npm run app:ios                 (repo root)  build + upload
 *   npm run app:ios -- --latest                  upload the newest finished build, no new build
 *   npm run release:ios             (in mobile/) the same
 *
 * What "upload" means: the build lands in App Store Connect (TestFlight first,
 * then selectable for an App Store version). Apple processes it for 10-30
 * minutes; sending that version to review is still one click in App Store
 * Connect — the script prints where.
 *
 * Why it never asks for an Apple login: the Apple ID's two-factor codes go to a
 * number that receives nothing, so eas-cli cannot sign in to Apple. Everything
 * it needs was created in the browser and uploaded to EAS instead (see
 * mobile/APPSTORE.md): the distribution certificate + provisioning profile
 * (expire 2027-09-21) for the build, and the App Store Connect API key for the
 * upload. So every step runs --non-interactive; if EAS ever asks for an Apple
 * login, one of those credentials has lapsed.
 *
 * Everything goes through `npx eas-cli@latest`: eas.json pins a CLI floor the
 * globally installed CLI falls below. See mobile/package.json.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MOBILE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
const EAS = ['--yes', 'eas-cli@latest']
const isWin = process.platform === 'win32'

const argv = process.argv.slice(2)
const has = (f) => argv.includes(f)

if (has('--help') || has('-h')) {
  console.log(
    [
      '',
      'Build the iOS app on EAS and upload it to App Store Connect.',
      '',
      '  --latest   upload the newest finished iOS build instead of building',
      '',
    ].join('\n'),
  )
  process.exit(0)
}

const say = (s = '') => console.log(s)
const die = (s) => {
  console.error(`\n  x ${s}\n`)
  process.exit(1)
}

const quote = (s) => (/[\s"^&|<>()%!]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : s)

// The Apple Developer team that signs the app ("Roy Araygy", read off the
// signing line of the 1.1.2 build log). Not a secret — it is printed inside
// every signed build. EAS asks for it whenever it cannot log in to Apple, which
// here is always; handing it over up front is what keeps the run question-free.
const APPLE_TEAM_ID = 'K85Z6HH5FB'
const env = { ...process.env, EXPO_APPLE_TEAM_ID: process.env.EXPO_APPLE_TEAM_ID || APPLE_TEAM_ID }

// Windows needs a shell to resolve the npx .cmd shim; one pre-quoted string
// keeps Node from warning about concatenated arguments (DEP0190).
const npx = (args) =>
  isWin
    ? spawnSync(['npx', ...args].map(quote).join(' '), { shell: true, cwd: MOBILE_DIR, stdio: 'inherit', env })
    : spawnSync('npx', args, { cwd: MOBILE_DIR, stdio: 'inherit', env })

// ---------------------------------------------------------------- preflight --
const readJson = (name) => {
  try {
    return JSON.parse(readFileSync(join(MOBILE_DIR, name), 'utf8'))
  } catch (e) {
    return die(`Could not read ${name} - ${e.message}`)
  }
}
const app = readJson('app.json').expo || {}
const ascAppId = readJson('eas.json').submit?.production?.ios?.ascAppId
if (!ascAppId) die('eas.json has no submit.production.ios.ascAppId - the App Store Connect app to upload to.')

say(`\nAS Company mobile - iOS ${app.version} (${app.ios?.bundleIdentifier || 'bundle id ?'})\n`)
say('  The build number is raised by EAS on its own (eas.json: autoIncrement).')
say(`  The version shown in the App Store is app.json's "version": ${app.version}.`)
say('  Apple refuses a version it has already released, so raise it there first')
say('  if this is a new release rather than a re-upload.\n')

// ------------------------------------------------------------ build + upload --
let r
if (has('--latest')) {
  say('  Uploading the newest finished iOS build to App Store Connect...\n')
  r = npx([...EAS, 'submit', '--platform', 'ios', '--profile', 'production', '--latest', '--non-interactive', '--wait'])
  if (r.status !== 0) die('The upload failed - see the output above.')
} else {
  say('  Building on EAS, then uploading to App Store Connect (--auto-submit).')
  say('  The build takes roughly 15-30 minutes. Safe to leave this running.\n')
  r = npx([...EAS, 'build', '--platform', 'ios', '--profile', 'production', '--non-interactive', '--auto-submit'])
  if (r.status !== 0) die('The build or the upload failed - see the output above.')
}

// ---------------------------------------------------------------- what next --
const asc = `https://appstoreconnect.apple.com/apps/${ascAppId}`
say('')
say('  -- Uploaded to App Store Connect -------------------------------')
say('')
say('  Apple now processes the build (10-30 min, it emails when done). Then:')
say('')
say(`  1. ${asc}/testflight/ios`)
say('     The build appears here first - install it from TestFlight and walk')
say('     the app once on a real iPhone before it goes to review.')
say(`  2. ${asc}/distribution`)
say(`     Add (+) version ${app.version} if it is not there, fill in "What's New",`)
say('     pick this build under "Build", then Add for Review > Submit.')
say('')
