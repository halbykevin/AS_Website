# AS Company Website

Website for **AS Company (Absolute Solutions SAL)** — market leader in telecommunication and electronics in Lebanon since 2008. The site showcases what AS Company does and promotes **upcoming events**. Clicking an event (banner or card) opens a **pre-filled WhatsApp chat** to the admin-configured reservations number (`settings.ticketing_whatsapp_number`, Site Settings → Events — 76 123 923 since 2026-10-05; empty = the company's `settings.whatsapp_number`, which as.com.lb's Contact page, FAQ and structured data keep using) so visitors reserve over WhatsApp; if no number is set the page says "contact us" — it **never** falls back to the event's `ticket_url`. See *No visitor is ever sent to a partner* below. A built-in **admin dashboard** lets staff edit all content, manage events, and run an **events sync** that pulls what's on from Lebanon's ticketing sites into the site.

> **No visitor is ever sent to a partner.** The sites we list from — Antoine Ticketing, Ticketing
> Box Office, Tick'it, ihjoz — are where AS buys tickets; a visitor handed to one has been handed to
> the competition. So `ticket_url` and each night's `dates[].url` are **internal**: staff read them in
> the admin, the seat-map readers fetch from them, and `hasSeatmap()` reads their host — and no
> page ever renders them as a link or text. Concretely: the Reserve button is our WhatsApp or
> "contact us", never the partner (hub `bookingUrl()`, site `whatsappBookingUrl`, app
> `eventBookingUrl`); each night of a run gets "Reserve →" on our
> WhatsApp (`nightBookingUrl`), not "Tickets →" to the partner; the `Event` JSON-LD's
> `offers.url` is **our own page** (Google renders it as a "Tickets" button in search); the
> seat-map API's "empty" answer carries no `url`; and the events sync drops partner sales lines from
> descriptions (`scrub_partners` in `WebScarping/event_sources/common.py` — "🎟️ tickit.co",
> "Réservations à la Librairie Antoine"; it matches the businesses, never a bare "Antoine", which is a
> first name).
>
> **The one exception, the owner's call of 2026-10-28: the pre-filled WhatsApp message carries the
> event's direct link at its source.** Under title/date/venue it adds `🏷️ Source: <name>` and
> `🔗 <link>` (`eventRefs()` — hub `lib/events.js`, app `lib/whatsapp.js`, mirrored in the site's
> `refsOf`): for a partner event the partner's own page for it (`dates[].url` for a message about
> one night or a seat request on that night, else `ticket_url`), for an AS-hosted event — or a
> partner row with no link — its page on the hub. It lets staff open the listing they buy from in
> one tap, and it is knowingly the one place a visitor sees a partner's link (the message is typed
> on their phone). Nothing *on a page* links the partner because of it.
>
> Still from the partners, by design or for now: event **images** are loaded from their
> CDNs, and the public `/api/events` JSON still includes `ticketUrl` (the clients need its host).
>
> The site carries **no ticketing-partner branding**. The "Reservations powered by Ticketing Box
> Office" badge and its logo are gone from the footer, `/events`, the event detail page and the
> mobile app, and `public/ticketing-box-office.png` + the `ticketing` block in `content/site.js`
> were deleted with them. The banner slider is expected to gain a logo + slogan later — nothing is
> there now.
>
> **Exception since 2026-10-20 (owner's call): the ticketing hub names each event's source**, as
> plain text — a pill on the card, a chip on the event page, and a *Source* filter on `/events`
> (see *Where an event comes from* below). It is a name, never a link or a logo, and reserving is
> still our WhatsApp. **Since 2026-10-28 the mobile app names them too** (a pill on the card and
> the event screen, a *Source* row on the Events tab — `mobile/src/lib/sources.js`, a copy of the
> hub's list). as.com.lb still shows no partner names.

> The old in-house reservation form was removed: the API endpoints, admin page, and on-site form are gone. The `reservations` table is retained in the DB (no longer read/written) in case the data is needed later.

## Architecture

```
Browser ──► Vercel (React static site, this repo root)          as.com.lb
     │      Vercel (Next.js events platform, as_ticketing/)     ticketing.as.com.lb
     │              └── no backend: reads the site API below
     │
     └─────► https://api.yourdomain.com  (Node/Express API in /server, on the VPS)
                          ├── PostgreSQL          (data)
                          ├── /uploads            (logo & event images on disk)
                          ├── /scrapes            (per-run scraper output, runtime-only)
                          └── WebScarping/         (Python scraper, spawned per scrape job)
```

- **Frontend** — React 18 + Vite 5 + Tailwind 3 + React Router 7. Hosted on **Vercel**.
- **Backend** — Express + PostgreSQL (`pg`) in [server/](server/). Runs on the **VPS** under PM2, exposed at an `api.` subdomain with SSL. JWT-based single-admin auth. Images stored on disk.
- The two talk over HTTP; the frontend's API base is `VITE_API_URL`.

> History: an earlier iteration used PocketBase — fully removed. Don't reintroduce PocketBase concepts.

## AS Ticketing Hub (`as_ticketing/`)

`ticketing.as.com.lb` — the events platform, a **third Vercel project on this repo**
(root directory `as_ticketing`, dev port 5181). Next.js 15 + Tailwind.

- **It has no backend.** Events, categories and settings all come from the marketing site's
  API (`/api/events`, `/api/categories`, `/api/settings`) — the same one `as.com.lb` reads,
  filled by the events sync. One admin, one database, two properties. The store is the
  opposite case (products/orders/customers/wallet exist nowhere else, so it earns its own
  API); ticketing does not, and a second copy of the sync would be two things to keep in step.
- **Its URLs match the marketing site's on purpose**: `/events/<slug>` uses the same slugs,
  because both read the same rows. That is what lets `as.com.lb/events` 301 across one-to-one
  later instead of dumping every existing link on a homepage. `/` redirects to `/events`.
- **`settings.ticketing_url` is the handover switch** (Site Settings → Events, the twin of
  `store_url`). Empty = events stay on `as.com.lb/events`; set it and the marketing site's nav,
  footer, banner + "Book now" CTA, category tiles, event cards, contact page and detail-page
  back-links all point here instead. They move together because they all go through
  [src/components/EventsLink.jsx](src/components/EventsLink.jsx) — ten call sites deciding
  separately would eventually half-migrate.
- `src/lib/events.js` is a **deliberate copy** of the marketing site's date helpers and
  `whatsappBookingUrl` (like `wheel.js` across the spin packages). They must stay in step: a
  visitor arriving from `as.com.lb` and one landing here directly have to be offered the same
  reservation, worded the same way.
- **Seat picking, on all four sources.** An event whose partner publishes a hall
  gets a live seat map on its page: `GET /api/events/:slug/seatmap`
  ([server/src/seatmap.js](server/src/seatmap.js)) routes to one reader per site
  in [server/src/seatmap/](server/src/seatmap/) and the hub draws the answer
  ([SeatMap.jsx](as_ticketing/src/components/SeatMap.jsx)). Pick seats, or a
  quantity of a zone, or a table whole → a pre-filled WhatsApp message.
  - **The three publish different things, and the panel stays honest about it.**
    `tbo.js` rebuilds the hall as a grid (every seat is an `<input class=
    "CellBtnClass">` in their page). `ihjoz.js` serves *their* SVG of the room:
    tap a `seating="assigned"` block to load its numbered seats from
    `/sections/<id>/map`, tap an `unassigned` one to take a zone or a table of
    four whole. `tickit.js` serves their venue SVG plus zones from the JSON API
    their own bundle calls — **Tick'it has no seats to pick** ("free seating
    within your selected zone" is their own wording), so the zone is the choice
    and inventing seat numbers there would be inventing a promise.
    `antoine.js` reads Tixity's seating plan (each seat's x/y, row, number,
    category, live status) and **rebuilds the hall as rows** like `tbo.js` —
    a block's row A plus its angled wings rejoin as one row; free-seating
    categories are zones, and Metro Al Madina's table zones are drawn from the
    plan's rectangles. The hub's and the app's `hasSeatmap()` gate on a host
    list that must name every source with a reader.
  - **A partner's drawing is served, not redrawn**, because 82 tables called
    V1…VII 25 mean nothing as a list and where they sit is the question being
    asked. That puts third-party markup in our DOM, so
    [seatmap/svg.js](server/src/seatmap/svg.js) reduces it to an **allow-list**
    of shapes and attributes — no `<script>`, no `on*`, no `xlink:href`, no
    `url()` in a style, no ids to collide with ours, only the `data-sid` that
    addresses a block. Anything not named there is dropped, so a tag nobody has
    seen cannot arrive and be trusted by accident.
  - **It is a request, not a booking, and every layer says so**: nothing we run
    can hold a seat, so staff confirm each one by hand and go back to the
    customer if a seat has gone.
  - Fetched on demand and cached a minute — a map stored by the sync would be
    hours stale, which is a worse lie than "as of a minute ago" — only ever from
    a URL already on the event row (never one from the query string). The night
    is identified by **date and time**, because a run can play twice in one day
    and each show is its own hall. `SEATMAP_ENABLED=0` turns it all off;
    `SEATMAP_SOURCES=` keeps only the sources named. Full reasoning in
    [as_ticketing/README.md](as_ticketing/README.md).
- **You can search it.** A box in the `/events` hero and in the header on every
  page, suggesting as you type: [as_ticketing/src/lib/search.js](as_ticketing/src/lib/search.js)
  matches, [EventSearch.jsx](as_ticketing/src/components/EventSearch.jsx) draws.
  There is no search endpoint — the catalogue is ~70 rows every page already
  loads, so it is matched in memory, which keeps the "no backend of its own"
  rule intact. **One matcher, two callers**: the listing filters the grid
  server-side and the box ranks suggestions client-side through the same
  `searchEvents()`, so a suggestion and the page it leads to can never disagree.
  Every word must land somewhere (title beats venue, start-of-field beats
  mid-word), text is folded first (case, accents, HTML, punctuation; Arabic
  survives), and the client index deliberately sees less than the server —
  titles/venues/cities/categories only, while the results page also searches
  descriptions, where a support act's name usually hides. That is why the
  dropdown never says "nothing found": its last row is always *see all results*.
  A `?q=` page is `noindex, follow` with a self-canonical and no structured data
  — an infinite query space rearranging pages Google already has.
- **Where an event comes from.** Every card and event page names its source, and
  `/events?source=<slug>` filters by it — a second row of chips under the
  categories, each with a count under the current category and search, that
  carry the category and `q` along (and vice versa). On a phone both rows become
  two dropdowns under "Filter by" ([FilterSelects.jsx](as_ticketing/src/components/FilterSelects.jsx)).
  [as_ticketing/src/lib/sources.js](as_ticketing/src/lib/sources.js) is the one
  list: **AS Ticketing** (`events.source = ''`, i.e. made by hand in the admin —
  always shown in the filter, even at 0, as the slot for AS's own events; it was
  "AS Company" until 2026-10-28, and the old `?source=as-company` still resolves
  as an alias of `as-ticketing`), then
  Ticketing Box Office, Antoine Ticketing, Tick'it, ihjoz. `sourceOf()` reads the
  API's `source` field (added to `eventJson` for this) and falls back to the
  `ticketUrl` host on an API without it. A fifth sync site needs a row there or
  its events go unlabelled — there **and** in the app's copy,
  [mobile/src/lib/sources.js](mobile/src/lib/sources.js). A source view is `noindex, follow`, out of the
  sitemap, with no structured data — the same events cut another way, and a page
  per partner would rank us for their names.
- **Search is a feature here, not a chore** — it is how someone finds an event they
  didn't know existed. [as_ticketing/src/lib/seo.js](as_ticketing/src/lib/seo.js) is the
  one place canonicals, OpenGraph and JSON-LD derive from. The load-bearing piece is
  `schema.org/Event` on every event page (the date/venue rich result, and the Events
  experience on Search and Maps); a multi-night run emits **one Event per night**, `offers`
  deliberately carries **no price** (we don't know it, and a fabricated `0` is a
  misrepresentation where Google checks markup against reality), and each
  `/events?category=<slug>` is its own indexable page while an unknown one is noindexed.
  A finished event keeps its page — marked ended, `noindex, follow`, out of the sitemap —
  because a 404 the morning after the show discards every link it earned. Full reasoning in
  [as_ticketing/README.md](as_ticketing/README.md).
- **`as.com.lb/events` 301s here**, one-to-one, from the root [vercel.json](vercel.json) —
  and is out of the marketing site's generated `sitemap.xml` with it. Two domains rendering
  the same events under different URLs split the ranking signals between them, and the
  slugs match precisely so that this redirect can be an exact mapping rather than a dump
  onto a listing page. The destination is hardcoded there because a static host cannot
  read `settings.ticketing_url`: turning that setting off would put the marketing site's
  own `/events` back in the nav while the redirect still sent everyone here, so unset the
  redirect in the same change.
- **The chrome is light because the logo is.** The supplied artwork
  (`as_ticketing/public/Logo/logo.png`) is a square stacked lockup on a white card, so a dark
  header would frame it in a white box. The header also can't use the lockup as-is — at 34px
  its wordmark would be four pixels tall — so it relays the same elements horizontally: the
  ticket mark (cropped out of the original) plus "Ticketing Hub" as live text. The favicon is
  the mark on a transparent square. Full detail in
  [as_ticketing/README.md](as_ticketing/README.md).

## Scripts

Frontend (repo root): `npm run dev` · `npm run build` (pre-renders — needs the API, see
*Pre-rendering & AI search*) · `npm run build:spa` (plain SPA, no API needed) · `npm run preview`
Backend ([server/](server/)): `npm run dev` · `npm start` · `npm run migrate` · `npm run seed`

`npm run app` (repo root) is the Android release: it builds the Play Store bundle on EAS,
waits, then prints (and copies) the expo.dev link to download the `.aab` from and upload to
Play Console by hand — a browser fetches 60 MB faster than the script and is where the
upload happens anyway. `--download` keeps a local copy in `mobile/build/` as well, `--latest`
skips the build and prints the newest bundle's link. `npm run app:test` is the installable
test APK (that one does download, and goes onto a connected phone); `mobile`'s own
`npm run play` adds an `eas submit` leg for when the manual upload should stop.
See [mobile/scripts/apk.mjs](mobile/scripts/apk.mjs).

`npm run app:ios` (repo root) is the iOS release: it builds on EAS with `--auto-submit`, which
uploads the build to App Store Connect (TestFlight, then selectable for the App Store version);
`-- --latest` uploads the newest finished build without building. It runs fully
`--non-interactive` because no Apple login is possible (the Apple ID's 2FA number receives
nothing) — the certificate, profile and App Store Connect API key all live on EAS. Sending the
version to review is still one click in App Store Connect; the script prints where.
See [mobile/scripts/ios.mjs](mobile/scripts/ios.mjs).

`npm run reel30` (repo root) builds the mobile app's 30-second reel to
`marketing/out/as-app-reel-30s.mp4`; `npm run reel` renders the earlier 26-second cut, and
`npm run reel:studio` opens the Remotion editor to tune either. `npm run reel:host` builds the
event-hosting reel to `marketing/out/as-host-reel.mp4`.
See [marketing/README.md](marketing/README.md).

`npm run kill` (repo root) stops every dev server across all the sub-projects at once —
it clears whatever is listening on the project's ports (vite 5173-5175, next 5180, site API
8080, store API 8081, expo 8082-8083) and their child processes. `npm run kill:dry` lists them
without killing. See [scripts/kill-dev.mjs](scripts/kill-dev.mjs).

**Deploy the APIs:** `npm run deploy` (from any of the three package folders, on any OS).
The repo holds **two** Node APIs, both served from one clone at `/opt/as-company` on the VPS:
`site` = [server/](server/) → pm2 `as-api` :8080, and `store` = [as_store/server/](as_store/server/)
→ pm2 `as-store-api` :8081. Target one with `npm run deploy:site` / `deploy:store`.

[scripts/deploy.mjs](scripts/deploy.mjs) routes to [deploy.ps1](deploy.ps1) on Windows/macOS —
which checks/creates the SSH key, installs it on the VPS on first run, remembers the target in
`deploy.env` (git-ignored), pushes the branch, then runs [deploy.sh](deploy.sh) over SSH — or
straight to `deploy.sh` when already on the VPS. `deploy.sh` preflights each app's `.env`,
fast-forwards the branch **once**, then per app: installs deps only when its manifests changed,
**fingerprints every schema-bearing file it owns** (the store's includes `as_store/db/*.sql`,
since its `migrate.js` reads `../../db`) to decide whether `npm run migrate` is needed (taking a
`pg_dump` first), restarts its PM2 process, and health-checks `/api/health`. An app with no
changes is left running untouched; a failed health check rolls the code back. Flags: `--app`,
`--branch`, `--dry-run`, `--force-migrate`, `--skip-migrate`, `--force-restart`.
Details in [server/README.md](server/README.md).

> The store API **must** live inside the clone (`/opt/as-company/as_store/server`) — a standalone
> copy of `as_store/server/` breaks `migrate.js`'s `../../db` lookup. See [as_store/DEPLOY.md](as_store/DEPLOY.md).

## Mobile app (`mobile/`)

An Expo (SDK 54 / React Native 0.81) app that is **both** products in one binary: the marketing site's
events and What We Do, and the full AS Store storefront with accounts, cart, checkout and orders. It
talks to the same two APIs as the web (`websiteApiUrl` / `storeApiUrl`, plus `storeWebUrl` for the
legal pages it links out to) and has no backend of its own. Everything visual comes from
[mobile/src/theme](mobile/src/theme) + [mobile/src/ui](mobile/src/ui) — build new screens from those
primitives rather than raw `View`/`Text`. Full detail in [mobile/README.md](mobile/README.md).

Store-publishing requirements that are easy to break and hard to notice:

- **Account deletion must exist and must stay honest.** `DELETE /api/account` +
  [mobile/app/account/delete.jsx](mobile/app/account/delete.jsx). Deleting cascades everything
  personal but keeps the order rows (bookkeeping/warranty) with their PII scrubbed, and refuses while
  an order is in flight. The endpoint, that screen's copy, and the "Deleting your account" section of
  [as_store/src/components/PrivacyPolicy.jsx](as_store/src/components/PrivacyPolicy.jsx) describe the
  same behaviour on purpose — that policy is what Google Play and the App Store review. Anything new
  that hangs off a customer (the AS Wallet ledger, for instance) must cascade on `customers.id` and
  be named in all three.
- **The privacy policy covers the app, not just the website**, and is reachable from the account tab
  **signed out** ([mobile/app/legal.jsx](mobile/app/legal.jsx)). Anything new the app collects — push
  tokens, device info, a new sign-in method — belongs in that page in the same change.
- **Android 15/16 readiness** (Play Console flagged both before Feb 2027): the app must not restrict
  orientation — `orientation: "default"` in app.json, so the manifest emits
  `screenOrientation="unspecified"`, because Android 16 ignores the restriction on foldables and
  tablets anyway and a portrait-locked layout just letterboxes there. And it must not touch the
  deprecated window-colour APIs: `edgeToEdgeEnabled: true`, and **never pass `backgroundColor` to
  `<StatusBar>`** — that prop calls `Window.setStatusBarColor`, deprecated in Android 15, a no-op
  under edge-to-edge, and enough for Play to flag the build. Tint the status-bar area by giving a
  `SafeAreaView edges={['top']}` a background instead, the way GlobalPromoBanner does.
- **R8 has to stay on.** `expo-build-properties` with `enableMinifyInReleaseBuilds` +
  `enableShrinkResourcesInReleaseBuilds` in app.json: the Android template defaults
  `minifyEnabled` to **false**, which is how bundle 20 (1.1.0) shipped at **1% obfuscation**
  and got flagged by Play (fix by Feb 2027 — under 25% in any category "may impact your
  visibility and publishing capabilities"). Because R8 renames classes and reflection breaks
  only in release, a minified build must be walked by hand (`npm run apk:prod`) before upload
  — the debug build you developed against will never show it.
- **OTA updates**: `expo-updates` with the `fingerprint` runtime policy and a channel per EAS profile.
  `npm run update` ships a JS-only fix without a store review; anything touching native code needs a
  real build, and fingerprint is what stops such an update from reaching a binary that can't run it.
  [mobile/.fingerprintignore](mobile/.fingerprintignore) keeps the generated `android/`/`ios/` out of
  it: EAS creates them in its own prebuild and git can't always say they're ignored there, and the
  disagreement fails the build ("Runtime version calculated on local machine not equal…",
  2026-12-01). Don't edit `eas.json` while a build is uploading — it is part of the fingerprint too.
- **EAS uploads the whole repo** (mobile/ is a subfolder), minus the root
  [.easignore](.easignore) — which replaces every .gitignore. A new top-level project or a big
  local folder must be added there, or it ships with every build: on 2026-12-01 `marketing/`,
  `as_ticketing/.next` and `mobile/build` made the archive 1.4 GB (a 24-minute upload); without them
  it is ~6 MB.
- **Error containment — nothing should take the whole app down.** Four layers, each catching what the
  one below can't see: `<Boundary>` around a section ([mobile/src/components/Boundary.jsx](mobile/src/components/Boundary.jsx)),
  `ScreenBoundary` exported as every route's `ErrorBoundary` (a broken screen keeps the tab bar
  alive), [CrashScreen.jsx](mobile/src/components/CrashScreen.jsx) as the root last resort, and
  `installGlobalErrorHandler()` ([mobile/src/lib/errors.js](mobile/src/lib/errors.js)) for throws
  **outside** render — which React boundaries cannot see and which otherwise kill a release build.
  New screens should keep the `ErrorBoundary` export; new data-driven sections should get a
  `<Boundary>`. All of it funnels through `reportError`, the one place to wire a reporting service.
  There is no crash *reporting* wired up today.

## Marketing video (`marketing/`)

A **Remotion** studio (its own npm package, JSX like the rest of the repo) that renders AS's
social video. It holds four **1080x1920** reels: `HostReel` (30s, AS now hosts events and builds
their stage plan, tickets and door, built 2026-11-26, `npm run reel:host`), `ChristmasReel` (24s,
December 2026: an item a day on Instagram + the Daily Spin for a free event ticket or a discount,
built 2026-11-26, `npm run reel:xmas`), and two for the mobile app: `AppReel30` (30s, voice-over and original music,
built 2026-11-06, `npm run reel30`) and the earlier silent `AppReel` (~26s, `npm run reel`). The
voiced reels share one kit ([src/lib/reelKit.jsx](marketing/src/lib/reelKit.jsx)) and one voice
script (`voice.py --reel <folder>`). It is a studio, not a one-off: another reel is a scene folder and a
`<Composition>`, not another project. `npm run reel:studio` opens the editor; `npm run content`
inside it refreshes the data. Full detail in [marketing/README.md](marketing/README.md).

- **`AppReel30` is one timeline, heard and seen.** [timeline.json](marketing/src/reels/app30/timeline.json)
  drives the picture, and `scripts/reel30/music.py` cues its effects from the same file, so a moved
  cue moves its sound. Kokoro speaks the script and Whisper finds each word's frame, so headline
  words land as they are spoken; a real recording re-times everything (`voice.py --recording`). The
  delivery map is rendered by **HyperFrames** and played back as video. The music is synthesized
  from code, so there is nothing to license and nothing for Content ID to claim. Tools are local to
  `marketing/` (`.venv`, `.tools`, git-ignored).
- **`ChristmasReel`'s wheel is a draft until replaced.** `src/data/xmas-wheel.json` is a proposed
  December wheel; once those slices are set in `/admin/spin`, `npm run xmas:wheel` swaps in the live
  wheel (it refuses one with no ticket slice or one naming a partner) and the reel is rebuilt. The
  31 items are never shown, only announced on Instagram, so the reel holds only while one is posted
  every day. Its music is an original arrangement of Jingle Bells (public domain), played by code.
- **`HostReel` is the one reel with live footage, and its licence is checked, not remembered.**
  [footage.json](marketing/src/reels/host/footage.json) lists each clip with its source and licence;
  `scripts/host/footage.mjs` re-reads the clip's Mixkit page on every run and refuses anything not
  marked `videoFree` (Mixkit's *Restricted* licence forbids ads and company social media, and most of
  its crowd footage is Restricted), then yt-dlp fetches the 4K source and ffmpeg cuts 9:16. Brands
  inside a clip aren't covered by any licence, so each clip was also cleared by eye. The footage is
  stock illustrating *kinds* of event, never presented as AS's; replace it with `"licence": "own"`
  footage once AS has filmed one of its own. The hall is a real AS-built seat map snapshotted by
  `scripts/host/snapshot.mjs` (geometry only, never the organiser's name, prices or sales), the
  ticket is `ticketPdf.js` redrawn, and the closing number is Site Settings' reservations WhatsApp.
- **It advertises what has to stay true.** AS Wallet must be switched on in `/admin/wallet` before
  it is posted (the app hides the wallet while it is off). Apple never appears with a price, because
  that is the line AS may not advertise prices on. "Dealer price" is the owner's claim: the catalogue
  has one price per product, so the reel shows no before/after or saving. No ticketing partner is
  named. Events and prices are dated snapshots: re-run `npm run content` and re-render once they pass.

- **Nothing on screen is invented.** `scripts/fetch-content.mjs` snapshots real products (with
  their photos), real upcoming events and the real 14-slice prize wheel from the two live APIs into
  `src/data/`, and that snapshot is **committed** — a render has to produce the same frames twice,
  and a video that shipped last week should still rebuild next month, neither of which is true if
  scenes fetch at render time. Every number is derived, not typed: "1,200+ products" is the measured
  count rounded *down*, the cashback figures come from the same `earn_percent` the app uses, and
  `+ VAT` follows every price because VAT is added at checkout.
- **The closing card cannot promise a store that isn't live.** `stores` in `src/config.js` has been
  `{ android: true, ios: true }` since the listings went public on 2026-10-12. Turn a flag off if a
  listing is ever pulled and `AppReel`'s wording and buttons change themselves. `AppReel`'s buttons
  are typed pills; `AppReel30` uses the official badges (`public/badges/`, copied from the site's),
  unmodified and fade-in only, because they are trademarked artwork with their own rules.
- **`src/lib/wheel.js` is a third deliberate copy** of the spin geometry (app + store CMS being the
  other two), for the same reason: the wheel in an advert must be the wheel in the app, down to
  which slice sits under the pointer at rest. The app's chrome — tab bar, product tile, header — is
  likewise rebuilt from `mobile/src/components/`, so **a navigation change in the app dates this
  reel**; re-check it before a re-cut.
- Event **poster artwork is deliberately not used** (it is the promoters', and an advert is not a
  listing page) — the cards are drawn from the facts. Icons are originals rather than Ionicons
  traced by eye, and WhatsApp is named in words rather than approximated as a mark.

## Sign in with Apple (store + app + API)

Two front doors, one account. The iOS app signs in natively (`POST /api/account/apple`); the
storefront does a full-page trip like Google's (`/api/account/apple/start` → Apple →
`POST /api/account/apple/callback` → `/auth/apple`). Both end in `completeAppleSignIn` in
[as_store/server/src/app.js](as_store/server/src/app.js), recognising the customer by
`customers.apple_sub` (Apple's `sub` is per developer team, so the app and the website see the
same one). Verification lives in [apple.js](as_store/server/src/apple.js); full detail in
[as_store/server/README.md](as_store/server/README.md).

- **The website is a separate Apple client** — a Services ID (`APPLE_SERVICES_ID`), not the
  app's bundle id. Unset, `auth/methods` reports `appleWeb: false` and no web button shows.
  The app reads `apple`, a separate flag, so nothing web-side can hide the app's button.
- **Apple returns with a cross-site POST**, so the web state cookie must stay
  `SameSite=None; Secure` (a Lax one never comes back) and callback redirects must be 303.
- **A refresh token is revoked by the client that got it** — `apple_refresh_client` (NULL =
  the app) travels with `apple_refresh_token`, including through account merges. Anything
  that moves or copies one must move both.

## Checkout requires a mobile number (store + app + API)

Every order carries a number someone can actually be called on, whatever the sign-in was. Google and
email-code sign-ins bring no mobile with them, so for those customers the checkout field starts empty
and this is the only thing between that and an undeliverable order.

- The rule lives in `POST /api/orders`: `normalizeMobile(phone)` must resolve, for **signed-in
  customers too**, not only for guests. That is the one place the website, the app and anything else
  all pass through.
- Both checkouts mirror the same normaliser client-side (`isValidMobile` in
  [as_store/src/lib/orders.js](as_store/src/lib/orders.js) and
  [mobile/src/lib/format.js](mobile/src/lib/format.js)) purely to save the round trip. Loosen the
  server rule without loosening these and valid numbers get rejected before they are ever sent.
- A signed-in account with **no** `customers.mobile` gets the number backfilled from the order, so it
  is never typed twice. Conditional on the column being empty and on no other account owning it — the
  number on file is what signs them in, and a delivery contact must not silently rewrite it.

## The shopping assistant is one endpoint, two clients

The AS Store's chat assistant lives in the storefront's own route,
[as_store/src/app/api/chat/route.js](as_store/src/app/api/chat/route.js): the system
prompt, three tools pointed at the real catalog, the tool-round budget, the per-IP
rate limit and the model key, which never leaves that server. The website's
`ChatWidget` and the app's [assistant screen](mobile/app/assistant.jsx) are both
**clients of it** — the app POSTs to `<storeWebUrl>/api/chat` rather than the
store API, because a port into Express would be a second prompt to keep in step
and a second place to leak a key from. The route takes plain JSON with no cookies
and no auth, and React Native's fetch has no browser origin, so a mobile client
needs nothing the web has.

- **Answers are grounded and the products are real rows.** The model returns
  slugs its tools looked up; both clients render them with their own product tile
  (live price, working Add to Bag), so a price on screen is never one the model
  typed. In the app they pass through `mapChatProduct` to rebase the photo host.
- The website hides the bubble when no key is configured (`aiConfigured()`, checked
  server-side); the app can't know before asking, so it shows the route's own 503
  wording instead.
- **The rules are in [src/lib/assistantRules.js](as_store/src/lib/assistantRules.js)**
  (pure, tested): the prompt, and what of a product leaves the route (`sourceUrl`,
  the supplier's page, never does). The assistant is told to stay on AS Store and
  decline anything else, never state stock, never price a `callForPrice` product,
  and state prices the way the asking client shows them: the website and the app
  (from 1.2.0) send `prices: 'incl-vat'` and get VAT-inclusive figures; a client
  that sends nothing (app 1.1.x still installed) keeps "+ VAT" (only while
  `settings.vat.percent` is above 0).

## Website prices include VAT; the Merchant feed lives on the store API (store)

Since 2026-11-30 (owner's call) **every price store.as.com.lb shows includes VAT**: cards, product
page, bag, checkout, search, filters, the policy pages, FAQ, llms.txt, the product JSON-LD and the
Google feed. Merchant Center requires the tax-inclusive price outside the US/Canada, and the
account was suspended for *Misrepresentation* (from ~2026-11-10) while the site said "VAT added at
checkout" and the feed sent the price before VAT.

- **The money did not change.** Prices are stored and sent by the API without VAT, and
  `POST /api/orders` still charges items + delivery + VAT on both. The website converts at display
  time with `shownPrice`/`withVat` in [as_store/src/lib/orders.js](as_store/src/lib/orders.js),
  which add the *same rounded* VAT the server does — a one-item order's shown price + shown
  delivery equals the charge exactly (tested, `test/vat-display.test.js`). The checkout summary
  derives its rows from the server's arithmetic so they add up to the total charged, and states
  "Includes VAT" below it. Exclusive products are never taxed and show as they are.
- Delivery ($5 → $5.55) and the free-delivery threshold ($100 before VAT = $111 with it) are
  stated with VAT; `withoutVat` turns a shown price bound ("under $50") into the API's.
- **The mobile app does the same from 1.2.0** (built 2026-11-30): `withVat`/`shownPrice`/
  `withoutVat` are a deliberate copy in [mobile/src/lib/delivery.js](mobile/src/lib/delivery.js),
  used by the card, product screen, bag, checkout (rows derived exactly as on the web), home
  search and the catalogue's price filter/index. Keep the two copies in step.
- **The feed is `https://store-api.as.com.lb/api/google-merchant.xml`**, built by the store API
  from the storefront's own `lib/merchantFeed.js` (15-minute cache). It used to be a Vercel route,
  which silently froze at ~1,066 items when the catalogue reached ~11k: the feed grew to ~15 MB,
  past a Vercel Function's 4.5 MB response cap, so every rebuild failed and the last copy that
  fitted kept being served. `store.as.com.lb/google-merchant.xml` now 308s to the API.
- **Gemini sometimes hangs for 20–60 s** (seen 2026-11-27); `lib/ai.js` gives up at
  30 s with no retry.

## The add-to-bag link (`/cart/add`)

`/cart/add?items=<id>:<qty>,…` ([page](as_store/src/app/(store)/cart/add/CartAdd.jsx),
rules in [src/lib/cartLink.js](as_store/src/lib/cartLink.js)) — a link staff can send
in a chat — fills the bag and goes to
`/checkout`, carrying only `utm_*` along. Ids and quantities only — prices, names and
bounds come from `/api/products/id/:id`. Hidden, missing and call-for-price products
are skipped, quantities snap to the product's bounds, an exclusive item replaces the
bag, and an item already in the bag is set to the link's quantity (opening a link
twice must not double it). When something was skipped it says so instead of
redirecting. `noindex, nofollow`.

## Admin tokens carry `kind: 'admin'`

`JWT_SECRET` also signs customer sessions, guest order-tracking links and the
Google/Apple sign-in state, so a valid signature proves nothing.
[auth.js](as_store/server/src/auth.js) admits only `kind === 'admin'` for the
`ADMIN_EMAIL` (fixed 2026-11-27 — before it, `requireAuth` refused only
`kind: 'customer'`, and an order or sign-in token passed as admin). A new token kind
needs nothing here; a new admin path must keep using `requireAuth`/`optionalAuth`.
Tested in `server/test/admin-auth.test.js`.

## The Shop tab is the catalog (mobile app)

`/(tabs)/shop` renders [CatalogScreen](mobile/src/components/store/CatalogScreen.jsx) over the whole
catalog: the product grid with the sort/filter toolbar, and nothing else. It used to be a menu — an
"All products" card above a wall of category tiles — which made browsing a two-tap errand and gave
the tab nothing to show but signposts.

- **One component, two routes.** `/category/<slug>` is the same screen scoped to one department, so
  the fiddly parts (the `getItemLayout` row arithmetic, the per-density cell styles, the prebuilt
  filter index) exist once. The list heading is optional — the Shop tab hides it, because the nav bar
  already says Shop and repeating it pushes the first row of products off the screen.
- **Categories didn't disappear, they became a filter**: the category facet shows on the whole-catalog
  view only (`showCategory`), and the home tab's `CategoryWall` still deep-links to `/category/<slug>`.

## Search on the home screen (mobile app)

The app's front door opens with a search box that suggests as you type
([mobile/src/components/home/HomeSearch.jsx](mobile/src/components/home/HomeSearch.jsx)). Before it,
the only way in was the magnifier in the Shop tab's header — three taps from launch, for a catalogue
of ~1,400 products nobody browses for something they can already name.

- **One endpoint, two clients.** It calls `GET /api/search/suggest` — the same one the website's
  search dialog calls — which returns the ranked products **plus** the matching categories and
  brands in one round trip. Three requests per keystroke is a phone's battery, and two clients
  ranking the same catalogue by two sets of rules would be two answers to one question. The app's
  [lib/search.js](mobile/src/lib/search.js) is a deliberate copy of the store's (same `MIN_QUERY`,
  same tokenizer, same six remembered searches); only the plumbing differs — recents live in
  AsyncStorage, and caching is React Query's (`useSuggestions`), whose `keepPreviousData` is what
  stops the panel blanking between one keystroke's results and the next.
- **The bar and its panel live in the screen's fixed header, not in the scroll.** A dropdown
  absolutely positioned over the body is clipped on Android, and one that scrolls away with the
  content is not a dropdown — so the panel is a laid-out block the home content makes room for,
  capped at 42% of the screen (≤360pt) so the keyboard and it can never meet.
- **It does not close on blur.** Closing there would unmount the row that the tap causing the blur
  was headed for. It closes on Cancel, on opening a result, and on Android's back — which
  `HomeSearch` claims while the panel is up, ahead of Home's "leave the app?" guard
  ([useConfirmExit](mobile/src/lib/useConfirmExit.js)).
- A brand has no addressable page in the app (the shop's brand filter isn't a route), so a brand
  suggestion **runs as a search** instead; `/search` takes `?q=` and starts on the results with the
  keyboard down. Price-hidden products show their "call for price" label — `money(null)` would print
  `$0` and undo the flag.

## Add-to-Bag flight (mobile app)

The product photo arcs out of the card and lands on the bag icon
([mobile/src/components/FlyToCart.jsx](mobile/src/components/FlyToCart.jsx)), with the tab-bar badge
popping as the count rises. Reanimated only — no native dependency, so it ships as an OTA update.

- **The overlay is mounted above every screen** (in `AppProviders`). It has to be: the image starts
  inside a virtualized list and ends on the app's chrome, and nothing rendered inside either one can
  cross that boundary.
- **The landing spot is registered, and registrations are a stack.** `useCartTarget()` on the tab
  bar's bag, and again on every `AppHeader` bag (Shop, a category, search) and the product screen's —
  a screen pushed over the tabs covers the tab bar, so it claims the target while it is up and hands
  it back. Each call gets its own identity so two screens stack rather than overwrite.
- **Registered while *focused*, not while mounted.** The tab navigator keeps a tab alive once you
  have visited it, so a bag that registered on mount would still hold the landing spot from a screen
  you left three taps ago and the photo would fly to where that bag used to be. The header's bag
  passes a focus flag (`useFocusEffect`); losing focus unregisters, regaining it re-registers on top.
  Before the header registered at all, adding from a pushed screen sent the photo past the bottom
  edge toward a tab bar that wasn't on screen.
- **The flight is decoration only.** `dispatch(addItem(...))` runs first and unconditionally; leaving
  the screen mid-flight cannot lose the item, and reduced motion skips the animation entirely.
- Source views need `collapsable={false}` — Android flattens layout-only views away, and a view that
  no longer exists cannot be measured.

## Exclusive items (store + app + admin)

A product sold **on its own terms**, outside every store rule — `products.exclusive`, schema in
[as_store/db/exclusive.sql](as_store/db/exclusive.sql). The first one is **RaiOne**, a software
licence at **$1 each**, **$5 minimum**, **10,000 maximum**, in steps of **0.01** — so the quantity a
customer types *is* the amount they pay: someone settling $130 enters 130, someone settling $7.50
enters 7.5, and Whish collects exactly that.

- **One flag, not four columns**, because the exemptions only make sense together: a licence has
  nothing to deliver, nothing to tax at the door, and no cash for a driver to collect. `exclusive`
  turns off **VAT**, the **delivery fee**, **cash on delivery** (Whish Pay only), **AS Wallet**
  (earns none, spends none) and **Daily Spin vouchers**, and it replaces the 2-per-product bag cap
  with `min_qty`/`max_qty`. All of it is enforced in `POST /api/orders`, which is the only place
  both storefronts and the app pass through — the clients merely stop *offering* what the server
  would refuse.
- **It is bought on its own.** Mixing one into a bag of physical goods would mean pro-rating every
  rule above across the lines — VAT on half the subtotal, delivery on the other half, credit earned
  on part of it — and each of those is a way for the figure on screen to drift from the figure
  charged. The API refuses the mix (`code: 'exclusive_alone'`, naming the product) and both
  checkouts say so before the form is filled in.
- **The order carries its own snapshot** (`orders.exclusive`), like the delivery fee and the VAT
  rate: `syncOrderWallet` reconciles an order's earnings on every status change, and re-reading the
  product's flag then would rewrite what an order earned the day someone clears it.
- **Whish is forced, not demanded.** A `cod` reaching the API is a stale client — every checkout
  offers only Whish for these — so the order is switched rather than refused; the payment page is
  what it was trying to reach. Vouchers and `useWallet` arriving on one are **ignored and logged**:
  nothing is claimed, so nothing has to be given back, and refusing would turn a stale client into a
  sale that cannot complete at all.
- **No address is required** for an exclusive order (there is nowhere to deliver to), which is why
  that check moved below the bag read in `POST /api/orders`. The **mobile number is still mandatory**
  — see *Checkout requires a mobile number*.
- **Nothing to track.** `orderJson` carries the `exclusive` snapshot, and on it the order page (web
  `account/orders/[id]`, app `orders/[id]`) is a **payment result only** — success, amount, the
  AS-Punch renewal outcome, a reference — with no status timeline and no delivery card; the order
  lists read "Paid", and the confirmation email drops "Track your order". Same for a typed-amount
  RaiOne purchase and an AS-Punch renewal link.
- **`min_qty`/`max_qty`/`qty_step` are independent of the flag** and useful on any product: null
  means "follow the store default" (`MAX_ITEM_QTY` = 2, step 1). The API **resolves them to real
  numbers** for the storefront and the app so neither carries its own copy of the default — but
  hands the **admin the raw columns**, the same `admin` split the price uses, because the editor
  writes back what it is shown and a resolved `2` would pin every product it touched to today's
  default.
- **A step below 1 makes the quantity an amount, not a count.** That is a separate column from
  `exclusive` on purpose: `exclusive` is about tax, delivery and payment, `qty_step` is about what a
  quantity even means for this product, and an exclusive product sold in whole units is perfectly
  reasonable. `order_items.qty` and both `products.min_qty`/`max_qty` are therefore `NUMERIC(10,2)`
  — an INTEGER there would truncate 7.5 to 7 and charge fifty cents less than was agreed. **pg
  returns NUMERIC as a string**, so `orderItemJson` coerces it: `"7.50"` concatenates rather than
  adds in every client that totals a bag.
- **`snapQty()` is the one authority on what a quantity becomes** — floor onto the product's grid,
  then clamp, then settle at two decimals. It **floors, never rounds**, so a snapped quantity is
  never more than what was asked for (7.5 of a whole-unit product is 7, not 8), and it divides
  through a `1e6` round because `7.5 / 0.01` is `749.9999999999999` in binary floating point, which
  would floor to 749 and quietly turn $7.50 into $7.49. Both cart slices and both quantity fields
  mirror it to *show* a figure early; only the server decides one.
- **A fractional line counts as one thing in the bag**, not seven and a half — the bag badge and the
  order notification's `itemCount` count entries when the step is below 1.
- **Unlisted is a real behaviour, not just an absent row.** RaiOne ships `visible = false`, which
  keeps it out of the grid, search, the category pages, the sitemap and the Merchant feed — but
  `loadProduct()` in [as_store/src/lib/catalog.js](as_store/src/lib/catalog.js) 404s every hidden
  product on purpose (that is how the catalog sync retires one), so **an exclusive product is
  explicitly excepted there**. That one line is the whole difference between an exclusive link and a
  404; the API serving the row is not enough, because the page never reaches it. The page is then
  `noindex, follow` and drops its `Product` markup — a shared link can still be crawled, and feeding
  Google an Offer for a product deliberately kept out of the Merchant feed would undo the point of
  keeping it out. **Its slug is case-sensitive** (`WHERE p.slug = $1`), so `/product/RaiOne` works
  and `/product/raione` does not.

### AS-Punch licence renewal (`/product/RaiOne?renewal=<code>`)

An AS-Punch installation's **Renew now** button opens RaiOne with a code issued by the AS-Punch
licence server ([server/src/licenseRenewal.js](as_store/server/src/licenseRenewal.js),
[LicenseRenewalBox.jsx](as_store/src/components/LicenseRenewalBox.jsx)). The page then shows that
business's monthly amount in a **disabled** field instead of the typed amount and Add to Bag, takes
name + mobile, and goes straight to Whish — it never touches the bag.

- **The amount is never the browser's.** `POST /api/orders` with `licenseRenewal` resolves the code
  against the licence server again and prices a single line (price = amount, qty 1) from that
  answer; the sent quantity is ignored. Only an exclusive product can carry a renewal, so every
  exemption above (no VAT, delivery, cash, wallet, vouchers) applies. A code that is paid, lapsed,
  superseded by a price change, or unknown is refused with a sentence the customer can act on.
- **Paid means reported, and reported means retried.** `markWhishPaid` calls
  `queueLicenseRenewal`, which reports the payment (HMAC-signed with
  `LICENSE_SERVER_BILLING_SECRET`) before the customer's order page loads. If the licence server is
  down the order stays `license_renewal_status = 'pending'` and a worker re-sends it with backoff
  capped at an hour — indefinitely, because it is money already taken. The notification outbox was
  not used for this: it gives up after four tries. The licence server is idempotent on the order id.
- **Without a code RaiOne is exactly what it was** — typed amount, $5 minimum. The RaiOne Systems
  desktop app sends its customers to this page to pay, so it must stay open.
- The code is read in the browser (`window.location.search`), and an exclusive product's buy box
  renders nothing until it has been, so the editable amount never flashes before the fixed one.
- Unset `LICENSE_SERVER_URL` / `LICENSE_SERVER_BILLING_SECRET` = renewal links say "unavailable";
  ordinary orders are unaffected. Schema: [db/license_renewal.sql](as_store/db/license_renewal.sql)
  (columns on `orders`, applied last by `migrate.js`).

### The quantity picker

Pressing **+** is fine over a range of 1–2, absurd over 1–10,000, and cannot reach 7.5 at all — so a
product whose cap exceeds the store default **or whose step is below 1** (`isBulk()` in both cart
slices) gets a **typed quantity box** instead:
[as_store/src/components/QtyField.jsx](as_store/src/components/QtyField.jsx) and
[mobile/src/components/QtyField.jsx](mobile/src/components/QtyField.jsx), on the product page, in
the bag, and — on the web — in a [QtyDialog](as_store/src/components/QtyDialog.jsx) that opens from
the tile's **Add to Bag** so the quantity is chosen *before* the item goes in rather than edited
afterwards. (The app's tile opens the product screen instead, where the box already lives.)

- The field **holds a raw string while focused** and commits clamped on blur: clamping each
  keystroke turns "1" into the minimum before the "3" of "130" has been typed, and would eat the
  "." of "7.5" the moment it was typed.
- **The arrows still move in whole units** even at a step of 0.01 — nudging $7.50 a cent at a time
  is not a nudge anyone wants — while the box accepts one decimal point and at most two decimals,
  because the cent is the smallest thing money has.
- A **running total** sits beside it (`130 × $1.00 = $130.00`), because where a licence costs $1 the
  quantity and the amount are the same number and that should be legible before the bag, not after.
- **The box says what it is asking for.** `qtyLabelOf()` (in both cart slices, worded identically)
  puts **Amount ($)** above a field whose step is below 1 on a $1 product — where the number typed
  *is* the dollars — **Amount** on any other fractional product, and **Quantity** on a whole-unit
  bulk one. A stepper over 1–2 needs no label; a box that takes 5–10,000 does, and leaving it to be
  inferred from the total underneath leaves the one thing the field is for unsaid. It renders on the
  product page, in the web's QtyDialog and above the app's footer box — the same word everywhere the
  same box appears.
- **Ordinary products are untouched** — one tap, straight to the bag, cap still 2.

## Call for price (store + app + admin)

Per-product flag (`products.call_for_price`) that hides a price and offers a WhatsApp enquiry
instead — for lines AS may not advertise a price on (Apple hardware). Copy lives in
`settings.call_for_price_*`; helpers in [as_store/src/lib/callForPrice.jsx](as_store/src/lib/callForPrice.jsx)
and [mobile/src/lib/callForPrice.js](mobile/src/lib/callForPrice.js).

- **Hiding it means the API stops sending it.** `productJson(row, admin)` nulls
  `price`/`oldPrice`/`salePercent` unless the caller is an authenticated admin — hiding the number in
  the UI while still serving it in JSON (to scrapers, to Google) would not be hiding it. The detail
  routes carry `optionalAuth` for exactly that; the admin's `?all=1` list and the create/update
  responses pass `admin: true` so the CMS still sees the real price. The price stays in the column —
  the sales engine, past orders and switching the flag back off all need it.
- **It must also be unsellable.** `POST /api/orders` rejects any such line with
  `code: 'call_for_price'`, naming the product. That is the real guard: the storefront hides Add to
  Bag, but a bag saved before the flag was set still arrives at checkout.
- Price arithmetic must skip these: `productJsonLd` omits the Offer price (else Google keeps
  advertising it), and `catalogFilters.js` + the API's `minPrice/maxPrice` exclude them from ranges —
  a null price otherwise reads as $0 and wins "Price: Low to High".
- **They sort last everywhere you browse.** `browseOrder` in the store API (`p.call_for_price` first
  in the ORDER BY) covers the shop, categories, the homepage rows and the app in one place, and
  `sortProducts` in both `catalogFilters.js` (web **and** mobile) keeps it true after a client-side
  re-sort. Two deliberate exceptions: a **search** ranks by relevance (someone who typed "iPad Pro"
  wants the iPad, priced or not), and the **admin** list keeps its own `(sort, id)` order — staff
  arrange their catalog by hand and a reshuffle there only hides what they are looking for.
- Marking is manual: a toggle in the product editor and a bulk **Call for price / Show price** pair
  in the admin products list (`PUT /api/products/bulk/call-for-price`), so filtering to Apple →
  Laptops and flipping all of them is one click. Nothing is automatic — a brand rule would hide
  prices on scraper-imported products nobody has looked at yet.

## AS Store homepage (store + admin)

The storefront homepage is the products themselves — one horizontal rail per category under a small
title, between the nav and the footer, and nothing else. The hero, marketing acts and scroll
choreography that used to fill it are gone
([src/app/(store)/page.jsx](as_store/src/app/(store)/page.jsx) +
[home/HomeRow.jsx](as_store/src/components/home/HomeRow.jsx)).

- **The admin picks the categories**: `categories.show_on_home` (a toggle in `/admin/categories`,
  ordered by the same `sort` as the rest), the twin of `show_in_nav`. A department's row includes its
  subcategories' products, because the API's `?category=` already resolves the parent. With nothing
  ticked the page falls back to the first few categories — a fresh install still has a homepage.
- **The first row** (newest / featured / one category) and **how many products every row holds** are
  `settings.homeNew` in `/admin/settings` → Homepage.
- **Each row asks for only what it shows** (`loadRowProducts` → `/api/products?category=&limit=`),
  server-rendered — the homepage no longer pulls the whole 1,400-product catalog to slice eight
  products off it. Products with no photo are skipped, so a row over-fetches to fill.
- `?sort=newest` on `/api/products` exists for the "newest arrivals" row; every browse order already
  puts "call for price" products last (see above).

## Catalog sync (store)

`cd as_store && npm run sync-catalog` scrapes the source shops **from your machine**
(the VPS's IP is blocked, which is the whole reason the script exists), ships the photos
and `products.json` up, and imports them (`--local` imports into a local database
instead and never touches the VPS — test there first) —
[scripts/sync-catalog.mjs](as_store/scripts/sync-catalog.mjs) →
[server/src/import-scrape.js](as_store/server/src/import-scrape.js) →
`ingestProducts` in [server/src/scraper.js](as_store/server/src/scraper.js). Full detail in
[as_store/OFFLINE-IMPORT.md](as_store/OFFLINE-IMPORT.md).

- **There is no mobile database.** The app reads the same API and Postgres as the web, so
  an import is live everywhere the moment it commits — no rebuild, no OTA. `--purge` only
  clears the *Next.js* storefront cache; the app's own React Query cache is 5 minutes.
- **A whole-catalog run is a mirror, not an append.** `applyDelist()` hides what the shop
  has stopped selling (`visible = false` + a `products.delisted_at` stamp) — the import
  still never deletes a product, because past orders, warranty lookups and photos hang off
  the row. A product the shop lists again is un-hidden by the next run.
- `delisted_at` is what makes a hide *ours*, and it is the only thing standing between a
  nightly sync and someone's manual decision: **hidden + stamped** = we hid it (restorable),
  **hidden + no stamp** = a person hid it (never touched), **visible + stamped** = a person
  overrode us (never touched). Anything that changes product visibility automatically must
  respect those three states.
- **A partial scrape is indistinguishable from a mass delisting**, so delisting only runs on
  a `--mode site` scrape with no `--limit`, and only when the file covers ≥ `--delist-floor`
  (0.5) of what we **still list** from that host. Below it: nothing is hidden, and the run
  exits 3. Already-archived rows are out of that ratio on purpose — counting them would make
  the guard refuse for ever once a shop shrinks (pacmax.me went 1787 → 384, which scores 21%
  against everything ever imported and 100% against what we still list). Scope is by source
  host, matched with an anchored regex: `LIKE '%//host/%'` needs a slash after the hostname
  and silently matched **nothing** for a shop on plain WordPress permalinks
  (`https://pacmax.me?product=slug`), so the mirror reported "on" and hid nothing for months.
  Hand-made products (`source_url = ''`) and other shops' imports can never be caught.
- **Identity is `source_url`, then `products.source_sku`.** A shop that deletes and re-creates
  a product hands it a new url, and a url-only match reads that as a new product — the old row
  stays live and the catalog carries both (one pacmax rebuild did this 30 times). The SKU
  survives a re-slug. It is scoped to the same host and treats two matches as no match; it is
  never shown to a customer and is not `mpn` (that one is staff-owned and goes to Google).
- **Several shops, one catalog** (since 2026-11-30): pacmax.me and 961souq.com, listed in
  [as_store/scripts/catalog-sources.json](as_store/scripts/catalog-sources.json). A product
  two shops sell is **one product at the cheapest price**, listed from that shop (owner's
  call). [catalogMatch.js](as_store/server/src/catalogMatch.js) — pure, tested — recognises
  it across shops by **part number or barcode**, or an identical title from the same brand
  with a number in it; never by a looser title (two laptop configs differ by one word).
  Brands must agree and a weak code needs the same brand named both sides. Every code a
  product was sold under accumulates in `products.source_keys` (identity only, like
  `source_sku`); staff `mpn`/`gtin` and a product's own title are read too, so a hand-made
  product is never imported again.
  - **Plan, then write** (`planListings`): every listing of every shop is resolved first,
    then per product the cheapest priced offer wins — so import order can't change the
    answer. Equal prices keep the shop already listing it (no churn), then the config
    order. A shop not scraped this run (or scraped partially) keeps its **last-known price**
    in the contest, or running one shop alone would replace a cheaper price nobody
    re-checked; only an enabled shop's price stands this way. An unpriced offer never wins.
    Delisting runs per shop afterwards, so a product one shop drops but another still sells
    has already moved and is never hidden.
  - **Categories by title** ([catalogCategories.js](as_store/server/src/catalogCategories.js),
    tested): for shops whose pages carry no category (`"categories": "classify"`), and as the
    fallback for any listing without one. Targets are the store's existing categories by
    exact name, following pacmax's conventions; the rule ORDER is the design (accessory
    before the device it names, "with …"/"for …" read as contents/compatibility, a phone
    before its "12GB RAM").
  - **961souq is kept to what AS sells** (owner's call): `"exclude": ["Home & Lifestyle"]`
    drops everything the classifier files there — cosmetics, appliances, LEGO/toys, smart
    home, scooters; lifestyle-only brands (Beper, Remington, Sephora, Porodo *Lifestyle*…)
    always land there whatever their words — and anything it can't identify. On a sample,
    ~78% of 961souq is kept. Never create Home & Lifestyle categories in the store from it.
  - Its SKUs are the maker's part number plus its own codes; `skuSuffix` strips them. It
    challenges **curl** but serves the scraper's client normally — check a site with
    `scrape.py --probe`, never curl. The scraper stops on a bot challenge (exit 4) and never
    tries to get past one; that needs a feed or an allowlist from the business.
  - `--dry-run` is the real ingest with writes off, so its numbers are exact; `--local`
    runs the whole sync against a local database. Title lookalikes and refused code
    collisions are only *listed* for review.
- Everything else stays additive on purpose: category images are snapshotted and restored,
  admin-added product images survive, and `--dry-run` names every product it would hide.

## Daily Spin (mobile app + store admin)

A once-per-cooldown prize wheel that lives **only in the mobile app** and is driven entirely from
the AS Store CMS at `/admin/spin`. Schema in [as_store/db/spin.sql](as_store/db/spin.sql), API in
[as_store/server/src/spin.js](as_store/server/src/spin.js), admin page in
[as_store/src/app/admin/spin/page.jsx](as_store/src/app/admin/spin/page.jsx), app screen in
[mobile/app/spin.jsx](mobile/app/spin.jsx).

- **The server draws the prize**, always. `POST /api/spin` picks a slice (weighted, via
  `crypto.randomInt`), records it and mints the voucher inside one transaction holding a
  per-customer advisory lock; the app then animates to the id it was handed. The wheel can never
  disagree with the award, and a customer who kills the app mid-spin has still won.
- **Sign-in is required to spin** (`requireCustomer`), but `GET /api/spin` is public so the screen
  shows the real prizes behind the sign-in prompt. The cooldown is the `spin_spins` log — the next
  spin is allowed `cooldown_hours` after the customer's last row — so reinstalling, signing out or
  changing the device clock buys nothing.
- Tables: `spin_settings` (singleton id=1: copy, `cooldown_hours`, default voucher validity),
  `spin_prizes` (the slices: `type` `percent|amount|free_delivery|gift|none`, `weight` = odds,
  `stock`, colour), `spin_spins` (the log **and** the cooldown clock), `vouchers` (what a win is
  worth — account-bound, single-use, `source` `spin|admin`). `orders` gained
  `discount_amount`/`voucher_code`/`voucher_id`, snapshotted like the delivery fee and VAT, so
  total = subtotal + delivery + VAT − discount.
- **Redemption is real money**: `redeemVoucher()` in `spin.js` is the single place the rules live
  (status, expiry, minimum order, percent cap) and is called by `POST /api/orders`. It flips the
  voucher to `used` *before* the order exists — that atomic flip is what stops double-spending —
  and `releaseVoucher()` gives it back if the order fails, Whish rejects the payment, or an admin
  cancels the order. `gift` prizes are staff-fulfilled and never touch checkout.
- The app picks rewards at checkout from `GET /api/vouchers?subtotal=`, which returns each one with
  `eligible` + the exact `discount` — the client never re-implements the money rules.
- Geometry lives in `src/lib/wheel.js` in **both** packages (a deliberate copy — the admin preview
  and the app wheel must land on the same slice). The app needs `react-native-svg`, so a native
  rebuild is required, not just an OTA update.
- **The wheel since 2026-11-30 (owner's rule): only 3%, 5%, 7% and 10% off, and the bigger the
  discount the rarer it is.** Eight slices so each prize covers as much of the wheel as its real
  chance — 3% ×4 (weight 150 each, 60%), 5% ×2 (125 each, 25%), 7% (100, 10%), 10% (50, 5%); every
  spin wins, ~4.25% average. Set as data in `/admin/spin` (the old slices are hidden, not deleted,
  so past spins and the vouchers they minted keep their rows).

## AS Wallet (store credit — store + app + admin)

Spend money, get a percentage back as credit; spend the credit on a later order. Schema in
[as_store/db/wallet.sql](as_store/db/wallet.sql), API in
[as_store/server/src/wallet.js](as_store/server/src/wallet.js), CMS at `/admin/wallet`
([page](as_store/src/app/admin/wallet/page.jsx)), customer pages at `/account/wallet` on the website
and [mobile/app/account/wallet.jsx](mobile/app/account/wallet.jsx) in the app. Default:
**spend $1,000, get $50 back** (`earn_percent` = 5), CMS-editable.

> This **replaced AS Points**. The deal is identical; the unit is the one customers already think in,
> so there is nothing to convert and nothing to redeem before it can be spent — which is why the
> redeem screens, `blocksWorth`, and the whole points→voucher path are gone. `wallet.sql` converts
> any existing `loyalty_ledger` balance to credit at the old rate, once, guarded by a sentinel note.
> The `loyalty_*` tables are **retained but never read**, like `reservations` on the marketing site.

- **There is no balance column.** A balance is `SUM(wallet_ledger.amount)` — every cent traces to the
  order that earned it or the order that spent it, and nothing can drift out of step with the history
  the customer reads. Rows are append-only; a correction is another row (`earn` / `revoke` / `spend` /
  `refund` / `adjust`).
- **Earning is reconciled, not appended.** `syncOrderWallet(orderId)` compares what an order *should*
  have credited against what it already did and writes only the difference, so it is safe to call
  from anywhere an order changes — it is wired into order creation, `markWhishPaid`, and the admin
  status route. That is what makes delivered → cancelled → delivered land on the right balance
  instead of paying twice. `POST /api/admin/wallet/resync` replays it over every order (the way to
  apply a changed rate to history, or to backfill orders that predate the wallet).
- Credit lands per `settings.award_on` — `delivered` (default), `confirmed`, or `created` — and a
  cancellation always takes it back. The basis is the items subtotal minus item discounts **minus
  whatever the wallet itself paid**: delivery and VAT never earn (a free-delivery voucher therefore
  doesn't reduce it), and credit must not breed credit.
- **Spending is a payment, not a discount**, so it comes off *after* VAT — the tax is on the goods
  whoever's money buys them. `orders.wallet_amount` snapshots it beside the delivery fee and VAT, and
  total = subtotal + delivery + VAT − discount − wallet. Vouchers are untouched and still apply to
  the same order: the voucher discounts the goods, the wallet pays what is left.
- **The debit is claimed before the order exists.** `spendFromWallet()` writes it under a
  per-customer advisory lock and returns an entry id; checkout then `attachWalletSpend()`s the order
  onto it, or `releaseWalletSpend()`s it back — the same shape `redeemVoucher`/`releaseVoucher` uses,
  and the only thing that stops one balance being spent twice from two devices. `refundOrderWallet()`
  gives it back when an admin cancels; reopening a cancelled order deliberately does **not** re-take
  it.
- **Clients ask for the wallet, never for an amount.** `POST /api/orders { useWallet: true }` lets
  the server decide what `min_order` / `max_percent` / the balance allow, and prices the order from
  its own figure. `GET /api/wallet?total=` returns that same `spendable` number so a checkout can
  show it first — the client never re-implements the money rules (the same reason the vouchers list
  carries its own `discount`).
- **"Get $N back" appears on the product page and at checkout**, on both platforms
  ([as_store/src/lib/wallet.js](as_store/src/lib/wallet.js) → `creditFor`, and
  [mobile/src/components/WalletEarn.jsx](mobile/src/components/WalletEarn.jsx)). Those estimates
  mirror `walletEarnFor()` on the server exactly — item spend after discounts and after wallet
  payment, floored to the cent — so a promise made before checkout is the one the server keeps; pass
  item money only, never delivery or VAT. They render nothing when the wallet is off.

## AS-hosted events: seat maps & tickets (admin + API + hub)

Events AS Company hosts itself — made by hand in `/admin/events`, `events.source = ''` (the
"AS Ticketing" source on the hub) — get a seat map, ticket prices and stock of their own. The
Events page opens on **Hosted by AS** (the synced ones are a second tab), and each hosted
event has **Seat map & tickets** → `/admin/events/:id/seatmap`
([SeatmapEditor.jsx](src/admin/pages/SeatmapEditor.jsx)). First version, built 2026-10-20 —
the owner will refine the details.

- **The hall is a grid.** Seats sit on cells; the **stage, entrances and standing areas** are
  rectangles over cells. Tools: paint seats (click one, drag a block), mark sold / held /
  available, drag a stage / entrance / standing area, select an area to rename, move, resize,
  re-price or delete it, erase; Undo (Ctrl+Z). **Quick layout** generates a whole hall (rows ×
  seats, aisles, stage in front or behind, a door) to adjust from.
- **Halls up to 200 columns × 150 rows and 12,000 seats** (since 2026-10-24; was 80 × 60). The
  editor's `MAX_*` in [seatmapLayout.js](src/admin/components/seatmapLayout.js) and the server's
  `LIMITS` in [seatLayout.js](server/src/seatLayout.js) must match; 12,000 seats keeps a saved map
  under the API's 1 MB JSON limit, so the editor refuses more rather than letting the server drop
  them. The map **zooms** (− / + / **Fit**, 4–48 px a cell, remembered per computer in
  localStorage) and goes **full screen** with its own Save (portalled to `<body>` so the admin's
  header can't sit over it; Esc leaves). Seat numbers hide below 16 px a cell and row letters
  below 10 px. The hub needed nothing: it already fits a hall to the screen and zooms.
- **Ticket types** (name, price, colour; USD or LBP) price every seat and standing area.
  Availability is per seat (`free` | `sold` | `held` — held is kept off sale) and, for a
  standing area, `capacity − sold`. The **Tickets** table totals sold, held, available and
  sold value per type; the events list shows "N of M tickets available" per event.
- **Rows are lettered from the stage outwards** (row A nearest it; from the top with no stage),
  seats numbered 1… left to right; a row can be renamed by clicking its letter. That rule lives
  in `rowLabels()` in [server/src/hostedSeatmap.js](server/src/hostedSeatmap.js), mirrored in
  [seatmapLayout.js](src/admin/components/seatmapLayout.js) for the live preview — keep them in step.
- **Stored in `event_seatmaps`** (one row per event, cascades with it: `published` + `layout`
  JSONB). The server is the authority: `sanitizeLayout()` clamps the grid (≤ 200 × 150, ≤ 12,000 seats), drops
  off-grid / duplicate seats, unknown ticket types and bad colours, and caps standing sales at
  capacity, on every save. A synced event refuses a map (409) — its hall is the partner's.
- **An event made here starts as a draft** (`events.published = false`; existing and synced rows
  default to live). Drafts are out of every public read — `/api/events`, `/api/events/:slug`, the
  seat map — so as.com.lb, the app and the hub never see one; the admin's list asks for them with
  `?all=1`, which needs the token. **Publish** / **Unpublish** (the events list and the editor's
  header; `PUT /api/events/:id/publish`) flips it, and the editor's Publish saves unsaved map
  changes first. **Publish means live now**: the API calls the hub's `POST /api/revalidate`
  ([server/src/hubRevalidate.js](server/src/hubRevalidate.js) →
  [as_ticketing/src/app/api/revalidate/route.js](as_ticketing/src/app/api/revalidate/route.js)),
  which drops every cached read of the site API (all tagged `site-api`) — on publish/unpublish,
  on an edit or delete of a live event, and on a live event's seat-map save. It needs
  `HUB_REVALIDATE_URL` + `HUB_REVALIDATE_SECRET` on the VPS and the same secret as
  `REVALIDATE_SECRET` on the hub's Vercel project; unset or failing, the change still saves and
  the hub catches up within its 5-minute cache (the admin says which happened).
- **Seat picking is a separate switch** (`event_seatmaps.published`, "Seat picking on the
  ticketing hub", on by default): off, a live event shows just the Reserve on WhatsApp button.
  `eventJson` carries `hasSeatmap` (seat picking on and a map exists), which
  the hub's `hasSeatmap()` accepts alongside its partner host list, and
  `GET /api/events/:slug/seatmap` answers a hosted event from the database (`source: 'as'`,
  the partner shape plus `grid`) — outside `SEATMAP_ENABLED`/`SEATMAP_SOURCES`, which exist
  for the partners. The hub's `GridHall` draws it; picks go to WhatsApp like any other.
- **These are real bookings, not WhatsApp requests** (since 2026-10-21 —
  [server/src/bookings.js](server/src/bookings.js)). On an AS event the hub's seat map ends in
  **Book these** → name and mobile (required — the tickets go there on WhatsApp), email
  (optional since 2026-10-24: given, it gets every email; left out, the customer has the
  on-screen booking page and WhatsApp) → **Reserve for 24h · pay at AS Company** or
  **Buy now** (Whish). Partner events keep the WhatsApp request flow — we can't hold their seats.
  - **A reservation holds its seats for 24 hours** (`ticket_bookings`, status `reserved`), then
    **expires on its own** and the seats go back on sale — swept every minute
    (`startBookingsSchedule`) and before every availability read, so a seat is free the moment
    its time is up. A payment started on Whish gets an hour's grace, and the sweep asks Whish
    before releasing one.
  - **Two people can never book the same seat.** Every booking runs in a transaction that locks
    the event's `event_seatmaps` row (`SELECT … FOR UPDATE`), and each held seat is a row in
    `ticket_booking_seats` whose primary key is `(event_id, seat_id)` — the lock serialises, the
    key guarantees. Tested: ten simultaneous bookings of one seat → one 201, nine 409 "Seat A1
    was just taken by someone else". The hub also re-reads the map every 20 s and drops a picked
    seat someone else booked. Standing areas are counted under the same lock.
  - **Prices are the server's**, from the layout at booking time, snapshotted into the booking
    (`seats`/`zones`/`total`).
  - **Online booking fee** (since 2026-10-24, owner's call): `settings.booking_fee` (Site
    Settings → Events, default **$1**, 0 = off) **per ticket**, on bookings made on the hub only —
    never **Sell at counter**, never free tickets (a free booking stays free), never an event
    priced in LBP. `createBooking` adds it inside `total` and snapshots it in
    `ticket_bookings.fees`, like the store's delivery fee, so Whish and the cash counter collect
    exactly what was shown and a changed setting never rewrites an existing booking. The hub
    shows it before booking from `booking.feePerTicket` on the seat-map answer; the booking page,
    the emails and the admin's Bookings list show it as **Fees**. Deploy the hub before an API
    that charges a new fee — the hub only shows what the API reports. Limits: 10 tickets per booking, 2 unpaid reservations per mobile per
    event, 6 bookings per IP per 10 min, a honeypot field.
  - **Online payment reuses the store's Whish account**: `server/src/whish.js` is a deliberate
    copy of `as_store/server/src/whish.js` (keep in step), reading the same `WHISH_*` values from
    the site API's `.env`. Ticket payments use **externalIds from 700,000,000 up** — Whish knows a
    payment only by that id, and the store's are its order ids, so the ranges must never meet.
    **Paid means Whish said so** (`getCollectStatus`), on the callback, the return redirect, the
    booking page and the sweep — never the browser's word. "Buy now" is offered only when Whish is
    configured and `PUBLIC_URL`/`TICKETING_PUBLIC_URL` are public https (`onlinePaymentReady()`).
  - **Cash at AS Company**: staff find the booking by its code (`AS-XXXXXX`, no 0/O/1/I/L) in the
    editor's **Bookings** panel and press **Paid in cash**; **Cancel** frees the seats (a paid
    booking's refund is by hand). A payment that lands after a booking expired takes its seats back
    if still free, otherwise it stays paid and is flagged `needs_attention` for staff.
  - **Emails** ([mailer.js](server/src/mailer.js)): the customer gets *reserved* (with the hold's
    end, the code, how to pay, the shop from `/api/shop`), *paid*, *expired* and *cancelled*; the
    staff inbox (`CONTACT_NOTIFY_TO`) gets every new reservation and payment. WhatsApp
    notifications are the next step, not built.
  - **The customer's page** is `ticketing.as.com.lb/bookings/<code>?t=<token>` — the token is
    what makes it theirs (the code alone shows nothing); noindex, no-store, `no-referrer`.
  - In the editor, booked seats show reserved (amber) / paid (dark) and **no tool touches them**;
    the API refuses a save that would remove a booked seat or standing area, and refuses a save
    from a page loaded before someone else's save (`baseUpdatedAt`), which is what stopped a stale
    tab from quietly un-selling seats.
  - The mobile app does not draw AS halls (its `hasSeatmap()` is host-only), so it sends them to
    the hub instead (since 2026-10-28): an AS-hosted event's button is **Book on AS Ticketing**,
    which opens the event's hub page in the phone's browser (`eventBookingUrl` in
    [mobile/src/lib/whatsapp.js](mobile/src/lib/whatsapp.js)) — the browser, not an in-app sheet,
    so the booking page a reservation ends on is still there after the customer leaves the app.
- **A paid booking gets tickets; a reservation never does** (since 2026-10-23 —
  [server/src/tickets.js](server/src/tickets.js), drawn by [ticketPdf.js](server/src/ticketPdf.js)).
  One per seat or standing place, in the `tickets` table, issued the moment a booking is paid
  (online, cash, counter or free) and again on first read if that failed (`ensureTickets` is
  idempotent). The customer gets them as a PDF attached to the *paid* email and as QR codes +
  a download on their booking page; staff get **Download tickets** in Bookings.
  - **The design is AS Ticketing's own** (`as_ticketing/as-ticket-generator/ticket.py`, same
    200 × 80 mm layout) redrawn as a vector PDF with pdfkit: fonts and the trimmed logo live in
    `server/assets/tickets/`. The left panel is the event's picture unless the editor's
    **Printed ticket** card sets another, which also takes the venue's Arabic name; *Preview
    ticket* renders a watermarked sample whose QR is deliberately not a ticket. Arabic is laid
    out a word at a time (`visualWords`) because fontkit reverses digits inside an RTL run.
  - **The QR code is `AST1:<serial>:<secret>` and nothing else.** The serial is printed; the
    secret (random, ~79 bits) is printed nowhere, and is what makes a code unforgeable. Holder,
    seat and validity are looked up at the door, never read from the code — a ticket can be
    cancelled after it was printed. Upper case + digits only, so it stays a coarse QR version 2.
  - **Cancelling voids, never deletes**, so a scan says "cancelled" rather than "unknown". A seat
    gets a ticket only while its booking holds it (`ticket_booking_seats`) — the late-payment
    edge case in `markPaid` can't print a second ticket for one chair.
  - `POST /api/hosted-events/tickets/verify` answers `valid | void | unknown` with the ticket's
    details — read-only, for the admin; the door below admits.
- **The door scanner** (since 2026-10-24) — `www.as.com.lb/door`
  ([src/door/Door.jsx](src/door/Door.jsx), API [server/src/door.js](server/src/door.js)), a page
  in the site's SPA outside the publish gate, phone-first, no app to install.
  - **Door staff never get the admin.** Each event's *Seat map & tickets* page has a **Door
    scanning** card that makes a **six-digit PIN** (`event_doors`; two live doors never share
    one, because the PIN alone picks the event) plus a QR code opening the page, the live
    "N of M in" with a per-gate split, and the scan log. The PIN gets a **door token** signed with
    its **own key** derived from `JWT_SECRET` — `requireAuth` checks only the signature, so a
    shared key would have made every door phone an admin. It ends the day after the event's last
    night (≥ 12 h from when it was made); **New PIN** or **Turn off** bumps `event_doors.version`
    and signs every phone out. PIN tries: 10 per IP per hour.
  - **Admitting is one UPDATE** that needs the ticket valid and `checked_in_at` empty, so three
    gates scanning one screenshot at once let one person in (tested). Answers: admitted ·
    already (when, which gate) · void (cancelled) · other_event (which event — never whose) ·
    unknown (nothing more). The door sees seat, section and name, never the buyer's mobile.
    **Undo** within 15 minutes. A **typed ticket number** (QR won't scan) is looked up first and
    admitted only after staff check the name — the number is printed in plain sight, the secret
    isn't. A handheld scanner gun "types" the QR text into the same box and works as a scan.
  - **Offline fallback** ([doorClient.js](src/door/doorClient.js)): every phone keeps the event's
    guest list, refreshed each minute online, with each code as a **SHA-256 fingerprint only**
    (a lost phone can't print tickets). With no signal it decides from that list, says OFFLINE,
    queues the admit and syncs on reconnect (`POST /api/door/sync`, admitted as of the phone's
    time). A ticket another gate let in meanwhile comes back a **conflict** — logged, shown on the
    phone, never hidden. The same admit re-sent (a lost answer, or two syncs racing) is a repeat,
    not a conflict; the page also runs one sync at a time.
  - Camera: `BarcodeDetector` where the browser has it (Chrome/Android), else **jsQR** on a
    downscaled frame, lazy-loaded (iPhone). Read ~8×/s. **Which code gets checked is
    [codeGate.js](src/door/codeGate.js)** (tested: `node --test "src/door/*.test.js"`): a code
    held in view is checked once, and again after 3 s out of view or on **Check it again** (a hint
    over the camera says why it's silent). A code seen while an answer is on screen is **not**
    remembered. Remembering it was the "first scan works, the second needs a refresh" bug, fixed
    2026-12-03. A green ADMIT gives way to the next ticket after 1 s; a refusal stays until it
    times out or is tapped. A paused camera video is resumed, a camera the system ends is
    restarted, and the screen is kept awake while scanning. Tapping an answer away puts focus
    back in the ticket box when the last code came from it, because a handheld scanner types
    wherever focus is.
  - Every scan of every outcome is a `ticket_scans` row (method `scan | manual | offline |
    manual-offline | undo`). Hand-marked "sold" seats have no tickets, so nobody can scan in on
    them — sell them at the counter first.
  - **On WhatsApp too** ([server/src/ticketsWhatsApp.js](server/src/ticketsWhatsApp.js)): every
    move to *paid* (Whish, cash at the shop, counter, free) with a mobile sends a **UTILITY
    template whose document header is the tickets PDF** (uploaded to `/{phone}/media` first),
    six body params and a URL button to the booking page (`{{1}}` = `<code>?t=<token>`). The
    template is **defined once, beside the sender** (`ticketsTemplateDefinition`), and
    `npm run whatsapp:tickets-template` (in `server/`) submits exactly that — `--status` shows
    Meta's review, `--dry-run` prints it. Off until `WHATSAPP_TICKETS_TEMPLATE` names the approved
    template. Never awaited by a payment; each attempt's outcome is on the booking
    (`whatsapp_status` sent/failed + Meta's reason) and the admin's Bookings shows it with
    **Send / Resend on WhatsApp**. "Sent" means accepted by Meta, not delivered — delivery
    failures arrive on the webhook, which isn't wired to this yet.
  - **Meta wiring (2026-10-24):** sends from **+961 79 123 272** (phone id `1220518127810205`,
    WABA `1028417589679650` "Absolute Solutions Store") with a never-expiring system-user token
    (`aswhatsappbot`) issued for the app **AS Company Automation** — the older app **WP1** is
    blocked by Meta (every call, even `/me`, answers code 200 "API access blocked"), so a token
    from WP1 will never work. `tickets_confirmed` was approved and is live (2026-10-24).
  - **An approved template's wording can't change in place**, so each wording is a new name:
    `LATEST_TEMPLATE` in ticketsWhatsApp.js (`tickets_confirmed_v2` adds "Questions? WhatsApp AS
    Ticketing on +961 76 123 923, or AS Company on +961 70 123 923" as fixed text). Submit it,
    keep sending the old one, and switch `WHATSAPP_TICKETS_TEMPLATE` on the VPS once it's
    approved. The customer emails carry the same two numbers, read live from Site Settings
    (`ticketing_whatsapp_number`, `whatsapp_number`) — change one there and resubmit the template.
- **Sell at the counter** (the seat map editor's last tool): staff pick a walk-in customer's seats
  and standing places, type a name (mobile/email optional), and `POST /:id/counter-sale` makes a
  booking paid in cash on the spot (`ticket_bookings.channel = 'counter'`) whose PDF downloads to
  print. It may sell a seat marked **sold or held by hand** — that is how someone who paid at the
  shop before tickets existed gets one — but never a seat a booking holds. A standing area's
  hand-counted *sold* stays out of what the counter can sell; lower it on the map first. It sells
  from the saved map, so it waits while the editor has unsaved changes.

## Christmas (store + as.com.lb + app)

**The app joined on 2026-11-30 (app 1.2.0, owner's call — it was websites-only before).** It reads
the **AS Store's** `settings.christmas` (same switch, same dates, same words) through
`christmasOf()` in [mobile/src/lib/christmas.js](mobile/src/lib/christmas.js): a banner on Home
(full) and above the Shop grid (compact, measured into `getItemLayout`'s offsets), a greeting at
the foot of Home, and lights under the top bar — [mobile/src/components/christmas/](mobile/src/components/christmas/),
Reanimated one clock per piece, still under reduced motion. `openChristmasLink()` follows the
admin's website links inside the app (`/category/x`, `/shop?max=50` — price ranges in dollars
with VAT, applied by CatalogScreen's `rangeMin`/`rangeMax` — `/product/x`, `/search`), anything
else in the browser. The rest of this section describes the websites.

A seasonal dress-up on both websites, approved from a
mockup on 2026-11-23 and seeded **on, 2026-11-23 → 2027-01-07** (through Armenian Christmas on
6 January). Each site has its own switch: **AS Store admin → Settings → Christmas** and
**as.com.lb admin → Site Settings → Christmas**. Both are `settings.christmas` JSONB, seeded
once by the migration that creates the column, like `ticketing_whatsapp_number`.

- **The API decides `active`, never a component.** `christmas.js` in each API
  ([as_store/server/src/christmas.js](as_store/server/src/christmas.js),
  [server/src/christmas.js](server/src/christmas.js), a deliberate pair) normalises the shape,
  fills defaults, whitelists links (a path or http(s) only) and returns
  `active = enabled && start ≤ today ≤ end` on **Beirut's** calendar. Front ends only ask
  `christmasOf(settings|content)`, which is null outside the window, so the season turns itself
  on and off and every piece vanishes together. Deciding from `Date()` in render would break
  as.com.lb's hydration (pre-rendered) and disagree with the store's CDN-held HTML. The PUT
  treats an absent `christmas` as "keep" (COALESCE), so a stale admin tab can't switch it off.
- **Store:** a banner at the top of the homepage
  ([ChristmasHero](as_store/src/components/christmas/ChristmasHero.jsx): headline, a gold
  button, gift-guide quick links), up to six **gift rows** (category + price range, through
  `loadRowProducts({minPrice,maxPrice})`; "See all" carries `?min=`/`?max=`) with a gold star
  ahead of the usual rows, gold stars on the announcement bar, a gold menu link (same href as
  the banner's button), and a greeting band above the footer on every page. The string of
  lights hangs from the **fixed nav itself** (`Nav.jsx`, homepage only): the nav's height
  follows the logo-size settings and the announcement, so lights placed in the page under it
  were hidden on desktop. The popup gained a **`christmas` layout** (drawn artwork, no image);
  the app shows that layout as a text card.
- **as.com.lb:** lights under the header on every page, a seasonal search prompt, the AS Store
  panel wrapped like a present (red ribbon + label, bow), a label and snowflakes on the events
  panel (sm and up — the phone strip is too short), red/gold snow and holly instead of the
  particle network in What We Do, a greeting band above the footer, and the Christmas artwork
  on a popup that has no image. The prerendered HTML carries the build's `active`; the content
  refresh brings today's. While the as-website deploy hook is broken (see the Vercel move),
  pages built during the season keep the decorations in their HTML after it ends, until the
  next deploy — the refresh removes them for visitors a moment after load.
- **Decorations** are markup + inline SVG in `components/christmas/Decor.jsx` (a copy in each
  front end — keep them in step), aria-hidden and `pointer-events-none`. Motion is CSS only
  (`.xmas-*` in `globals.css` / `index.css`, transform/opacity); under reduced motion it stops
  and the snow settles at each flake's `--y`. The snow's "randomness" is a Park–Miller integer
  sequence, exact in every JS engine, so server and browser render the same flakes. Products,
  prices and tiles are never decorated.
- Colours: the season's tone (`evergreen` `#163A2C` default, `red` `#7E1519`, `dark`) behind
  the decorations, gold `#E1BE6A` on it, brand red unchanged — AS red already reads as
  Christmas red, which is why the ground is green.

## Backend

See [server/README.md](server/README.md) for endpoints + full VPS/Vercel deploy steps.

Postgres tables: `settings` (single row, id=1, holds global content + the `published` flag +
`whatsapp_number` — the company WhatsApp — and `ticketing_whatsapp_number`, which event reservation links prefer over it; one `reservationNumber()` in the hub's `lib/events.js` decides;
and `app_store_url`/`play_store_url` — see *App download badges*),
`services`, `events` (each has a `ticket_url` — internal: admin, seat-map readers, never shown to a visitor — plus an
optional `category_id` → `categories`; multi-day events carry a `dates` JSONB array, and
synced rows carry `source`/`external_id` for idempotent re-sync — see **Events sync**),
`categories` (event categories shown as image tiles:
name/slug/image/sort/visible; events filter by them on the site),
`banners` (**retained, no longer rendered** — was the homepage slideshow: image/title/subtitle/link/
active, plus an optional `event_id` → the banner borrowed that event's image/title/link, resolved
client-side in `lib/api.js`),
`sections` (admin-created homepage sections: eyebrow/heading/body/image/button/theme/visible),
`store_banner` (single row, id=1: the homepage AS Store slideshow — enabled/`mode` `random|specific`/
`per_slide`/`count`/`product_ids` JSONB. Settings only: the products themselves are read live from the
AS Store API, never copied here),
`story` + `story_panels` (**retained, no longer rendered** — the image slideshow the store banner
replaced),
`popup` (single row, id=1: a one-time announcement/ad popup —
enabled/title/body/image/link/link_label + `trigger_type` `load|scroll` with
`delay_seconds`/`scroll_percent`; `updated_at` doubles as the version the
frontend stores in localStorage to show it once),
`what_we_do` (single row, id=1: the **Absolute Solution** page copy — about/intro, vision,
mission, divisions JSONB, plus section headings) and `solutions` (the items listed on that page:
slug/title/summary/icon/image/intro/outro + an `items` JSONB array of `{title, description}`,
sort/visible — each renders a homepage "What We Do" card and a `/what-we-do/:slug` detail page),
`predictor` (single row, id=1: the **Guess the Score game** — enabled/title/subtitle/intro/
success_message + prize (`prize_title`/`prize_description`/`prize_image_url`/`prize_amount`) +
`share_url`/`share_message` (the AS Store item players share to enter) + `terms` JSONB (the red
T&C bullets) + optional `deadline` and a `closed` flag), `predictor_matches` (admin-created matches:
two teams each with a name + a club logo in `team_a_flag`/`team_b_flag` — uploaded or pasted, with the
older `team_a_code`/`team_b_code` still resolving a flagcdn.com flag for national teams — plus
stage/kickoff/sort/visible) and `predictions` (public entries: full_name/mobile + a `picks` JSONB array
of `{matchId, teamA, teamB, scoreA, scoreB}` + `share_platform`/`share_item`),
`contact_messages` (the public `/contact` form: name/email/phone/subject/message + a `read` flag —
stored **and** emailed to staff, listed at `/admin/messages`),
`wheel_entries` (the **Lucky Draw** pool: draw_number/full_name + `source` `manual|predictor`,
a `prediction_id` back-link for imported rows, and `wins`/`won_at` recording each spin),
`event_seatmaps` (the seat map + tickets of an AS-hosted event — see *AS-hosted events*),
`ticket_bookings` + `ticket_booking_seats` (bookings made from those maps — 24-hour holds, cash or
Whish; the second table's `(event_id, seat_id)` key is what makes a double booking impossible),
`tickets` (one per admission of a paid booking: printed serial + QR secret, voided on cancel,
`checked_in_at`/`checked_in_gate` once admitted), `event_doors` (an event's door PIN) +
`ticket_scans` (every scan at the door),
`reservations` (legacy/retained, not used by the app). Created by [server/src/migrate.js](server/src/migrate.js);
optional sample content via [server/src/seed.js](server/src/seed.js).

The **Guess the Score** game: when enabled in `/admin/predictor` with ≥1 visible match, an animated
basketball appears in the **middle of the nav bar** ([components/predictor/BasketballButton.jsx](src/components/predictor/BasketballButton.jsx));
tapping it opens a three-step modal ([components/predictor/PredictorModal.jsx](src/components/predictor/PredictorModal.jsx)):
**(1)** guess the exact final score of the featured game (club crests + two big score boxes, gold CTA,
T&C bullets underneath), **(2)** share any item from the AS Store to an Instagram/Facebook story or
WhatsApp status (the chosen platform + item are stored on the entry), **(3)** full name + mobile →
a draw ticket. Open-state is shared via [store/predictor.jsx](src/store/predictor.jsx) (provider in
`Layout.jsx`). Submissions (`POST /api/predictions`) are public but gated by the enabled/closed/deadline
checks and one active entry per mobile; the admin reads/archives/deletes entries and exports them to Excel.

The **Lucky Draw** wheel (`/admin/wheel` → [admin/pages/WheelAdmin.jsx](src/admin/pages/WheelAdmin.jsx))
is an **admin-only** tool — there is no public page and every `/api/wheel-entries*` route is
Bearer-gated. Staff build the pool (type one entry at a time, paste a list, or **Import Guess the
Score** — which pulls every *active*, non-archived `predictions` row with its `draw_number`, keyed on
`prediction_id` so re-running refreshes instead of duplicating), then hit Play:
[components/SpinWheel.jsx](src/admin/components/SpinWheel.jsx) spins a canvas wheel — a live readout of
the name under the pointer, synthesised prize-wheel ticks (WebAudio, no assets) — and
[components/WinnerReveal.jsx](src/admin/components/WinnerReveal.jsx) announces the draw number + full
name over canvas confetti. The winner is drawn **before** the animation via rejection-sampled
`crypto.getRandomValues` and the final rotation is derived from it, so the reveal can never disagree
with the result; that geometry lives in [components/wheelMath.js](src/admin/components/wheelMath.js),
apart from the component so it stays verifiable. Each spin bumps `wins`/`won_at` on the entry
("Reset winners" clears them for a fresh round).

API responses are **camelCase**; DB columns are snake_case (mapped in [server/src/app.js](server/src/app.js)).
Public can read content; everything else needs a Bearer token.

**Contact** (`/contact` → [pages/Contact.jsx](src/pages/Contact.jsx), reached from the nav "Contact" item
and the footer): one-tap WhatsApp / email / Instagram cards next to a message form. `POST /api/contact`
is public — it validates, throttles (5 per IP / 10 min, plus a honeypot field), inserts into
`contact_messages`, then fire-and-forget emails the message to staff via
[server/src/mailer.js](server/src/mailer.js) (`sendContactEmail`, Reply-To = the visitor, so hitting
Reply answers them; needs `SMTP_*`, and lands in **orders@as.com.lb** unless `CONTACT_NOTIFY_TO`
overrides it). Storing first means a mail outage
never loses a lead — staff read them at `/admin/messages`. The channels themselves come from
`settings.contact_*` (Site Settings → Contact); the page copy defaults live in `content/site.js`
(`contact.page`).

## Web scraper

The Python e-commerce scraper in [WebScarping/](WebScarping/) (`scrape.py` + `ecom_scraper/`) is
driven from the admin dashboard, **not** rewritten in Node. [server/src/scraper.js](server/src/scraper.js)
mounts an admin-only `/api/scrape` router that **spawns `scrape.py` as a subprocess** (no shell —
args are passed as an array), writes each run to its own folder under `SCRAPE_DIR`, and serves the
output back for download (`archiver` zips the whole folder, images included).

- Endpoints (all Bearer-auth): `POST /api/scrape` starts a job → `{ id, status, log, files, ... }`;
  `GET /api/scrape/:id` polls status/log; `GET /api/scrape/:id/files/:name` downloads one export
  file; `GET /api/scrape/:id/zip` downloads everything. Jobs are tracked **in memory** (lost on
  restart); only the most recent ~20 run folders are kept.
- The product-scraping **UI was removed** from the admin: [src/admin/pages/ScraperAdmin.jsx](src/admin/pages/ScraperAdmin.jsx)
  now only drives the events sync below. The `POST /api/scrape` endpoints, `scrape.py`, and the
  `startScrape` / `downloadScrapeFile` / `downloadScrapeZip` client helpers are all still in place —
  nothing in the site calls them, so re-adding a page is enough to bring the tool back.
- `scrape.py` gained an `--auto <url>` mode (probe → single product vs. crawl) used by the backend;
  the existing `--url/--urls/--crawl` modes are unchanged.
- **Events sync** (the only tool in the admin page) — see its own section below.
- **VPS prereq:** Python 3 + `pip install -r WebScarping/requirements.txt` (and
  `playwright install chromium` only if the "JavaScript site" / `--render` option is used). Env:
  `PYTHON_BIN` (default `python3`), `SCRAPER_DIR` (default `../WebScarping`), `SCRAPE_DIR`
  (default `server/scrapes`).

## Events sync (four ticketing sites → one events page)

`POST /api/scrape/events` runs [WebScarping/events_sync.py](WebScarping/events_sync.py), which
scrapes **ticketingboxoffice.com**, **tickit.co**, **ihjoz.com** and **antoineticketing.com** into
one `events.json`; [server/src/scraper.js](server/src/scraper.js) then imports it. Driven from
`/admin/scraper` (pick the sites, the country, and whether to clear what the sites have taken down).

- **One module per site** in [WebScarping/event_sources/](WebScarping/event_sources/), each
  exporting `KEY`/`LABEL`/`fetch(fetcher, limit, country)`. Adding another site means writing one
  module and listing it in `SOURCES` — the pipeline, the importer and the admin need nothing new
  beyond its key in `EVENT_SOURCES` (scraper.js) and `SOURCE_INFO` (ScraperAdmin.jsx). `tbo.py`
  parses the homepage's isotope cards, `tickit.py` calls the JSON API tickit.co's own browser
  bundle calls, `ihjoz.py` walks `/events/browse`, `antoine.py` pages through the public Tixity API
  antoineticketing.com's bundle calls (`showSubs=true&extended=true` returns every night and the
  description inline, so the whole calendar is ~8 requests). A newcomer joins `SOURCES` **last**:
  the winner of a cross-listing keeps its row, so a show already on the site keeps its slug and URL.
- **Four sites, one category vocabulary.** Ticketing Box Office has editorial categories, ihjoz an
  event-type dropdown, Antoine a product type, Tick'it only music genres — left alone that is four
  near-duplicate tiles for the same thing. [categories.py](WebScarping/event_sources/categories.py)
  folds every source label into `CANONICAL` **before** it reaches the database, and its names
  deliberately reuse the ones already in Postgres so their admin-set tile images survive. `ALIASES`
  is the tuning point; `BY_SOURCE` holds the few labels whose meaning depends on the site ("dance"
  is club music to Tick'it and a stage performance to Antoine). `refine()` improves a vague
  category from the event's own title, and only a vague one — an editorial tag from the site
  itself always wins over a keyword.
- **Two things look like duplicates and need opposite treatment**
  ([dedupe.py](WebScarping/event_sources/dedupe.py), tested in
  [WebScarping/tests/](WebScarping/tests/test_dedupe.py) — `python -m unittest discover tests`):
  a **run** (one show, many nights — Tick'it published a ten-night stand-up run as ten events) is
  *merged* into one event with ten `dates`, and a **cross-listing** (the same show sold on two
  sites) is *dropped*, keeping whichever source ranks first in `SOURCES` — and any night only the
  dropped listing sells **moves onto the kept one** with its own booking link, so dropping a
  duplicate never loses a date (each `dates[].url` books where that night is sold, which is also
  what the seat map reads). A cross-listing is recognised three ways: same night + near-identical
  title; same night + same venue + the same words in any order, spelling-tolerant ("Rula Korban -
  Chi Tayeb" = "Chi Tayib … by Rula Korban"); or no shared night + same venue + near-identical title
  (one run with its nights split between sites). Every rule needs a shared night or a shared venue
  on top of the title, which is what stops two unrelated events sharing a generic name from being
  welded together; the looser two only join *different* sites, and a touring show (different
  venues) stays several events. Venues match by containment of their telling words ("Theatre
  Tournesol" = "Tournesol Tayouneh"); titles are folded first (case, accents; Arabic survives).
- **Identity is `(source, external_id)`**, and the importer matches on **every** listing id a run
  covers (`mergedIds`), not just today's primary — when the first night sells out and the site
  retires it, the run gets a new primary id, and that is what stops it becoming a second row.
  Hand-made events (`source = ''`) are never touched by any of this.
- **A partial crawl looks exactly like a site emptying its calendar**, so `events_sync.py` only sets
  `complete` when every requested source answered and no `--limit` was given, and the importer only
  clears no-longer-listed events on a complete run, per source, and only for a source that returned
  events. Explicitly-named rows (folded nights, cross-listings, past events) are always cleared —
  the run identified them. Exit codes: 0 complete · 3 partial (imported, nothing pruned) · 1 nothing
  scraped (nothing changed).
- **Categories are the admin's.** The importer upserts by slug and never overwrites a name; the tile
  image is only filled when empty. Rename or re-picture a category at `/admin/categories` and the
  next sync leaves it alone.
- **Empty categories hide themselves**, because a tile leading to "nothing here" is worse on both
  properties than no tile. `categories.auto_hidden_at` is what makes a hide *ours* — the same
  three-state trick as `products.delisted_at` in the store: **hidden + stamped** = the sync hid it
  (restored, stamp cleared, the moment events return), **hidden + no stamp** = a person hid it
  (never touched), **visible + stamped** = a person overrode us (never touched again). "Empty"
  counts *every* event including hand-made ones, and like pruning it only runs on a complete run —
  on a partial crawl a category looks empty merely because its source didn't answer. The admin list
  says when a category was hidden this way, so one vanishing is never a mystery.
- `--country Lebanon` (the default) keeps Tick'it — which also sells in the Gulf and Europe — to what
  AS Company's visitors can actually attend. Past events are dropped unless `--include-past`.
- **It can run itself every morning** (`/admin/scraper` → "Sync automatically every day", default
  07:00 **Beirut time** whatever zone the VPS keeps; ships **off**).
  [server/src/eventSyncSchedule.js](server/src/eventSyncSchedule.js) is a minute ticker inside the
  API, not cron: it claims `event_sync_schedule.next_run_at` and moves it to the next morning in
  **one UPDATE**, so a run fires once even with two API processes, and a run missed while the API
  was down **catches up once** when it is back. The page's sites/country/prune now **save as you
  change them** into that same row and the morning run uses them, so unticking a site keeps it out
  of tomorrow's run too (sites are stored as the ones *left out*, so a new source joins on its own).
  Only one sync runs at a time — `POST /api/scrape/events` hands back the running one.
- **Every run is in `event_sync_runs`** (manual or scheduled: outcome, per-site answers, counts,
  the log's tail; newest 60 kept), shown as **History** on the same page — Success, Partial (a site
  didn't answer, so nothing was delisted) or Failed. A run the API was restarted under is closed
  out as "Interrupted" at the next boot. Endpoints: `GET /api/scrape/events/status`,
  `PUT /api/scrape/events/schedule`, `GET /api/scrape/events/runs[/:id]`.

## Content flow (frontend)

The site never hard-depends on the backend:

1. [src/content/site.js](src/content/site.js) + [src/data/events.js](src/data/events.js) — **static defaults** (also the fallback if the API is down/empty).
2. [src/lib/api.js](src/lib/api.js) — HTTP client: public loader (`loadSite`), `whatsappBookingUrl` (builds the pre-filled event reservation links), `auth` (token in localStorage), and `adminApi` (CRUD + `upload`). Maps API JSON → component shapes.
3. [src/store/content.jsx](src/store/content.jsx) — `ContentProvider` / `useContent()` loads everything once on startup.
4. Components call `useContent()`; they don't import the static files directly.

To add an editable field: add the column (migrate) → map it in `app.js` → surface it in the admin editor → consume it via `useContent()`.

## Pre-rendering & AI search (as.com.lb)

The marketing site is a React SPA, and AI answer-engine crawlers (GPTBot, ClaudeBot,
PerplexityBot…) don't run JavaScript — they used to receive an empty `<div id="root">`. So
`npm run build` now **pre-renders every public route to static HTML**, which the browser then
**hydrates**: `vite build` → `vite build --ssr src/entry-server.jsx` → `node scripts/prerender.mjs`.

- **What it writes into `dist/`**: `index.html`, `what-we-do.html`, `what-we-do/<slug>.html`,
  `contact.html` (served extensionless by `cleanUrls` in [vercel.json](vercel.json)); `spa.html`,
  the plain shell every other URL rewrites to (admin, unknown paths). The rewrite destination is
  **`/spa`, not `/spa.html`**: under `cleanUrls` the file only exists at its extensionless path,
  and `/spa.html` 404'd `/admin` and every other non-prerendered URL from 2026-09-30 to 10-01.
  Also generated: `sitemap.xml`,
  `robots.txt`, `llms.txt`, **generated** from the same content — there are no hand-kept copies
  in `public/` any more. The as-website project already runs `npm run build` into `dist/` by
  default. **Never put build settings (`buildCommand`, `outputDirectory`…) in the root
  `vercel.json`**: the as-store and as_ticketing builds read it too — on 2026-09-30 an
  `outputDirectory: "dist"` there failed both Next.js deploys ("output directory dist was not
  found at as_store/dist").
- **Content comes from the live API at build time** (`VITE_API_URL`). If it can't be reached the
  **build fails on purpose** — Vercel keeps the previous, pre-rendered deployment instead of
  shipping empty shells. `PRERENDER_ALLOW_FALLBACK=1` ships the plain SPA anyway.
- **One head, two writers.** [src/lib/seo.js](src/lib/seo.js) `routeHead()` is the only place
  titles, descriptions, canonicals, OpenGraph and JSON-LD come from; the build writes it between
  the `<!--seo:start-->`/`<!--seo:end-->` markers in `index.html`, and
  [RouteHead](src/components/RouteHead.jsx) applies the same result on client navigation. The
  JSON-LD is an `@graph` whose **Organization `@id` (`https://www.as.com.lb/#organization`) is the
  parent the store's and the ticketing hub's own Organization nodes point at**
  (`parentOrganization`) — that shared id is what makes three domains read as one company.
- **The canonical host is `www.as.com.lb`** (`SITE_URL`, overridable with `VITE_SITE_URL`),
  because that is the one that answers — Vercel's domain settings 308 the bare domain to www. To
  switch, flip that redirect and the env var together (and `NEXT_PUBLIC_COMPANY_URL` on the store
  and hub, which build the parent `@id` from it).
- **Hydration rules** — the first client render must reproduce the build's HTML exactly:
  - The page ships the content it was built from as `window.__AS_DATA__` (`snapshotOf()` in
    [entry-server.jsx](src/entry-server.jsx) — **events, banners and categories are left out**,
    ~120 KB no pre-rendered page shows), and `ContentProvider` starts from it, then refreshes from
    the API. [main.jsx](src/main.jsx) hydrates only when `window.__AS_PATH__` is the current path.
  - Use `useReducedMotion` from [src/lib/motion.js](src/lib/motion.js), **never framer-motion's**:
    theirs reads the media query during hydration, and React does not patch attributes on a
    mismatch, so reduced-motion visitors would keep every Reveal at `opacity: 0`.
  - Nothing browser-only or time/random-dependent in render: `window`, `localStorage`,
    `Math.random()` belong in effects. The footer's `new Date().getFullYear()` carries
    `suppressHydrationWarning` for the built-in-December case.
  - The store slideshow's **random** mode re-samples on every API call, so the refresh keeps the
    pre-rendered first slide and takes the rest fresh (`keepFirstSlide` in `store/content.jsx`) —
    otherwise the products swap under the visitor a moment after load.
- **Freshness**: visitors always get current content (the refresh); crawlers get it at the next
  build. [server/src/rebuild.js](server/src/rebuild.js) calls a **Vercel Deploy Hook**
  (`SITE_REBUILD_HOOK_URL`) after an admin write to pre-rendered content (debounced 120 s) and
  daily for the store products. Unset = pages refresh only on deploy.
- The homepage has a visually hidden `<h1>` (it is three visual panels with no headline) and the
  What We Do typewriter's words as screen-reader text; the slideshow's first slide loads eagerly —
  it is the LCP now that the HTML arrives rendered.
- **`llms.txt` on all three sites** — Markdown briefings for answer engines, each built from what
  that site already publishes: this one from the content ([src/lib/seoFiles.js](src/lib/seoFiles.js)),
  the store's from its checkout settings, return policy and catalog
  ([as_store/src/app/llms.txt/route.js](as_store/src/app/llms.txt/route.js)), the hub's from the
  live listing ([as_ticketing/src/app/llms.txt/route.js](as_ticketing/src/app/llms.txt/route.js)).
  Nothing in them is copy that exists only for machines; the shop's address and hours come from the
  store admin (see *The shop, its hours, and the FAQs*).

## The shop, its hours, and the FAQs (all three sites)

The physical shop — **AS Store, Kferhata, Zgharta, North Lebanon**, open Mon–Fri 9–5 and Sat 9–2
(owner-confirmed 2026-09-30) — is described in **one place**: the AS Store admin, Settings →
**Contact** (address) and **Opening hours** (`settings.opening_hours`, JSONB: one key per day,
`["HH:MM","HH:MM"]` or `null` = closed; schema default = the confirmed week, and a guarded one-time
`UPDATE` in `as_store/db/schema.sql` refined the old "Zgharta, Lebanon"). Everything else reads it:

- **The store** directly (FAQ, contact page, footer, `llms.txt`, and an `ElectronicsStore` node
  `https://store.as.com.lb/#shop` with `openingHoursSpecification`, which the `OnlineStore` points at
  via `hasPOS`).
- **as.com.lb and the ticketing hub** through the site API's **`GET /api/shop`**
  ([server/src/app.js](server/src/app.js)) — a server-to-server relay of the store's settings over
  `STORE_API_URL`, cached 5 min with the last good copy kept, the store-banner pattern. as.com.lb
  declares the **same `#shop` node** and gives the company that address, so the two sites describe
  one place. A change of hours in the store admin reaches the pre-rendered as.com.lb pages at the
  next build (the daily rebuild covers it; the store admin does not fire the site's deploy hook).
- Wording comes from `lib/hours.js`, a **deliberate copy in all three packages** (store, site, hub —
  like `search.js`/`wheel.js`): the same week must read identically everywhere. Tested in
  `as_store/test/hours.test.js`.

**Each site has a `/faq`** whose answers are **assembled from data, never typed**:
[as_store/src/lib/faq.js](as_store/src/lib/faq.js) (delivery fee/threshold/VAT from the checkout's
settings, return window from `returnPolicy.js`, delivery estimate from `ShippingReturns`, payment
methods as `/pages/terms` states them, the wallet only while it is enabled),
[src/lib/faq.js](src/lib/faq.js) (brand, divisions, solutions, shop, channels), and
[as_ticketing/src/lib/faq.js](as_ticketing/src/lib/faq.js) (the Reserve → WhatsApp flow, the
seat-map "request, not a booking" rule, live categories). One list feeds both the page and its
`FAQPage` JSON-LD, because Google requires the markup to match what the page shows. The address and
hours questions simply disappear when the store admin has none to state.

## App download badges (as.com.lb)

The mobile app's two store listings (live since 2026-10-12) are linked from the **footer** (every
page), a card on **`/contact`**, a **"Does AS Company have an app?"** FAQ entry (and its
`FAQPage` markup), and a *Mobile app* section in `llms.txt`.

- **Admin-editable**: Site Settings → **Mobile app** (`settings.app_store_url` /
  `play_store_url`, seeded once by `migrate.js` with the live listings). Empty = that badge,
  its FAQ mention and its llms.txt line all disappear. The PUT treats an *absent* field as
  "keep" (`COALESCE`), like `ticketing_whatsapp_number`, so an admin tab opened before the
  fields existed cannot blank them.
- **One decider**: [src/lib/apps.js](src/lib/apps.js) `appListings()` — the badges
  ([AppBadges.jsx](src/components/AppBadges.jsx)), the FAQ and llms.txt all ask it which
  listings exist, so they cannot disagree.
- **The badges are Apple's and Google's own artwork** (`public/badges/`, unmodified vectors,
  both 135×40 on screen — the same height, which both sets of guidelines ask for). Don't recolour,
  crop or redraw them; that's what the guidelines forbid. `public/app-icon.png` is the app's
  store icon at 128px, for the contact card.
- The Android package (`lb.com.as.company`) and the iOS bundle id (`lb.com.as.store`) differ on
  purpose — see `mobile/APPSTORE.md`. The App Store link uses the numeric Apple ID, not either.

## Publish gate (Coming Soon)

- Driven by `settings.published` (toggled in the admin dashboard).
- `false` → public routes render Coming Soon; `true` → full site.
- `siteConfig.fallbackPublished` in [src/config/site.js](src/config/site.js) is only used if the API is unreachable.
- Preview while unpublished: `?preview=1`.
- `/admin/*` is **never** gated, so you can always log in to publish.

## Structure

```
vercel.json                # cleanUrls, /events 301s, fallback rewrite -> /spa (no build settings — see above)
scripts/prerender.mjs      # build step: public routes -> static HTML + sitemap/robots/llms.txt
WebScarping/               # Python scrapers, spawned by the API:
                           #   scrape.py + ecom_scraper/  (e-commerce products)
                           #   events_sync.py + event_sources/  (ticketing events → DB)
marketing/                 # Remotion studio — the app's Instagram reel (npm run reel)
server/                    # Express + Postgres API (deployed to the VPS)
  src/{index,app,db,auth,migrate,seed}.js
  src/scraper.js           # /api/scrape router — spawns WebScarping/scrape.py, serves output
  src/rebuild.js           # Vercel Deploy Hook on content edits (pre-rendered site freshness)
  README.md                # endpoints + deploy guide
  .env.example             # DATABASE_URL, ADMIN_*, JWT_SECRET, CORS_ORIGIN, PUBLIC_URL
src/
  App.jsx                  # routes: /admin/* (auth) + public site (gated); AppRoutes = router-less table
  main.jsx                 # hydrates a pre-rendered page, else renders from scratch
  entry-server.jsx         # build-time renderer (StaticRouter) — never shipped to the browser
  lib/seo.js               # routeHead(): titles, canonicals, OG, JSON-LD — build + client
  lib/seoFiles.js          # sitemap.xml / robots.txt / llms.txt generators (build only)
  lib/motion.js            # hydration-safe useReducedMotion
  config/site.js           # publish fallback + isPreview()
  content/site.js          # static default copy (+ nav, CTA labels)
  data/events.js           # static default events
  lib/api.js               # HTTP client + mappers + auth + adminApi
  store/content.jsx        # ContentProvider + useContent()
  lib/flags.js              # country list + flagcdn.com flag URLs (national-team rounds)
  store/predictor.jsx       # PredictorUIProvider — shares the game modal's open state
  components/               # Layout, Navbar, Footer, Icon, EventCard, TicketingPanel, EventsLink, CategoryTiles, StoreBanner, StoreSearch, BannerCta, SitePopup
  components/predictor/      # Basketball, BasketballButton (nav), PredictorModal (Guess the Score game)
  pages/                    # ComingSoon, Home, Events (filter by ?category=slug), EventDetail, WhatWeDo, SolutionDetail, Contact, Faq
  door/                     # the ticket scanner at /door: Door.jsx, doorClient.js (API + offline list/queue), camera.js
  admin/
    useAuth.js, RequireAuth.jsx, Login.jsx, AdminLayout.jsx, ui.jsx
    components/             # FocalPicker, SpinWheel + WinnerReveal + wheelMath (Lucky Draw)
    pages/                  # SettingsEditor, BannersAdmin, SectionsAdmin, ServicesAdmin, WhatWeDoAdmin, EventsAdmin, CategoriesAdmin, StoreBannerAdmin, PopupAdmin, PredictorAdmin, WheelAdmin, MessagesAdmin, ScraperAdmin
public/                     # ASCompanyLogo.jpg, as-store-logo.png, app-icon.png, badges/ (App Store + Google Play)
tailwind.config.js          # brand colors, Inter font, animations
```

## Env

- Frontend (Vercel): `VITE_API_URL=https://api.yourdomain.com` — read at **build** time too (pre-rendering).
  Optional: `VITE_SITE_URL` (canonical host, default `https://www.as.com.lb`), `PRERENDER_ALLOW_FALLBACK=1`.
- Backend ([server/.env](server/.env.example)): DB URL, admin email/password, JWT secret, CORS origins, public URL, upload dir. `STORE_API_URL` — where the AS Store API lives, for the homepage store banner's product cards (`http://127.0.0.1:10001` on the VPS, `http://localhost:8081` in dev). `SEATMAP_ENABLED=0` disables the ticketing hub's seat maps; `SEATMAP_SOURCES=tbo,ihjoz` keeps only the sources named. `SITE_REBUILD_HOOK_URL` (+ `SITE_REBUILD_DELAY_SECONDS`, `SITE_REBUILD_EVERY_HOURS`) rebuilds the pre-rendered site on content edits. `HUB_REVALIDATE_URL` + `HUB_REVALIDATE_SECRET` refresh the ticketing hub the moment an event is published or edited (the hub's Vercel project holds the same secret as `REVALIDATE_SECRET`). Scraper (optional): `PYTHON_BIN`, `SCRAPER_DIR`, `SCRAPE_DIR`.

## Routes

Public (gated): `/`, `/what-we-do`, `/what-we-do/:slug`, `/events`, `/events/:id`, `/contact`, `/faq`
Door (not gated, own PIN): `/door` — the ticket scanner, see *AS-hosted events*.
Admin (not gated): `/admin/login`, `/admin` (Settings), `/admin/banners`, `/admin/sections`, `/admin/services`, `/admin/what-we-do`, `/admin/events`, `/admin/events/:id/seatmap` (Seat map & tickets), `/admin/categories`, `/admin/store-banner` (Store Slideshow), `/admin/popup`, `/admin/predictor`, `/admin/wheel` (Lucky Draw), `/admin/messages`, `/admin/scraper`

The **What We Do** page (`/what-we-do`, `what_we_do` + `solutions` tables → `pages/WhatWeDo.jsx`, edited
at `/admin/what-we-do`) presents the **Absolute Solution** division: about copy, the solution tiles
(each opens `pages/SolutionDetail.jsx` at `/what-we-do/:slug`), vision & mission, and the company
divisions. The same solutions populate the homepage **What We Do** card grid (`Home.jsx`), each card
linking to its detail page. Static defaults / offline fallback live in `content/site.js`
(`whatWeDo`, `solutions`).

The homepage's **events panel** ([components/TicketingPanel.jsx](src/components/TicketingPanel.jsx))
shows the **AS Ticketing Hub logo and nothing else**, and opens the ticketing platform. It replaced
an admin-managed carousel of event artwork: once events moved to `ticketing.as.com.lb` the panel's
job changed from "show what's on" to "point at where what's on lives", and a rotating gallery would
have competed with that. The `banners` table and `/admin/banners` are **retained but no longer
rendered** (like `reservations`) — the page carries a warning saying so, and the slideshow can be
restored by putting a carousel back in that panel.

The homepage's **store panel** ([components/StoreBanner.jsx](src/components/StoreBanner.jsx), edited at
`/admin/store-banner`) is a **slideshow of real AS Store products** — two or three cards at a time,
each opening that product on `store.as.com.lb`. The cards carry a brand, a name, a line of copy and
the photo, and **never a price**: prices move (sales, the catalog sync, "call for price" lines), the
store is the one place they are quoted, and a figure printed on the marketing site is a promise this
site would then have to keep true.

The products are **not copied into this site's database**. `store_banner` (singleton) holds only the
choice — `mode` `random` (a fresh sample per visit) or `specific` (`product_ids`, in the admin's
order) plus `per_slide` — and `GET /api/store-banner` fills it in from the AS Store's own API,
server-to-server via **`STORE_API_URL`** (5-minute in-memory cache, last-good copy kept on failure;
`http://127.0.0.1:10001` on the VPS, *not* 8081). Going through this API rather than letting the
browser call the store keeps the site on one origin — no second base URL on Vercel, no cross-domain
CORS entry on the store API. With no products resolvable the panel falls back to the AS Store logo,
which is also what a wrong `STORE_API_URL` looks like — the API logs a warning naming the URL it
tried. `/admin/store-banner` searches the live store catalog to pick products, so there is nothing to
upload and a product renamed or hidden in the store is renamed or gone here too.

The homepage opens with an **AS Store search box** ([components/StoreSearch.jsx](src/components/StoreSearch.jsx)
+ [lib/storeSearch.js](src/lib/storeSearch.js)), the website's twin of the app's home-screen search:
recent searches and the store's departments before you type, then products, categories and brands
suggested as you type, every result opening on `store.as.com.lb` in a new tab.

- **One ranking, three clients.** It asks this API's `GET /api/store-search?q=`, which relays to the
  store's own `/api/search/suggest` (the endpoint the app and the store's search dialog call) over
  `STORE_API_URL`, for the banner's one-origin reason; `/api/store-search/categories` feeds the idle
  panel. `lib/storeSearch.js` is a **deliberate copy** of the store's and the app's `search.js`
  (same `MIN_QUERY`, tokenizer, six recents) — keep the three in step.
- **No prices, on purpose** — the banner's rule. The relay maps products down to
  id/slug/name/brand/category/image before they leave the server, so a price never reaches this
  site at all. A brand opens the store's `/shop?brand=` filter (the app has no brand page and runs
  a search instead).
- The two homepage layouts under it are `relative z-0` stacking layers: the panels' CTA pills are
  `z-30`, and without that floor they paint over the dropdown. The list carries
  `data-lenis-prevent` so it scrolls itself rather than the page. It renders nothing while
  `settings.storeUrl` isn't an http(s) address.

> This replaced the admin-uploaded **image slideshow** (`story` + `story_panels` → `HorizontalStory.jsx`,
> `/admin/story`). The component and its admin page are deleted and the site no longer fetches either
> endpoint; the **tables and their `/api/story*` routes are retained** (like `banners` and
> `reservations`) so the uploaded panels are still there if that idea ever comes back. `/admin/story`
> now redirects to the new page so old bookmarks still work.

## Brand

`tailwind.config.js`: `as-red` `#A41E22` (`.dark` `#82161A`, `.light` `#C53A3F`), `as-charcoal` `#383F41`, `as-gray` `#B6B7B8`. Font **Inter**.

## Conventions

- **Responsive first** — mobile-first Tailwind; verify ~320px → desktop.
- JPG logos on white use `mix-blend-multiply`.
- External links: `target="_blank" rel="noreferrer"`.
- The **AS Store** button is a placeholder until `settings.storeUrl` is set (renders "Coming soon" while empty).
- Event images & logo are absolute URLs returned by the API (`/uploads/...` on the VPS).
