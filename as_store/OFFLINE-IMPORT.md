# Importing a catalog when the shop blocks the server

The admin **Import products** page runs the scraper *on the VPS*. When the source
shop blocks that IP, the run comes back empty and there is nothing the admin UI can
do about it. The answer is to **scrape from a machine that is not blocked (your
laptop) and push the result to production.**

## One command

```powershell
cd as_store
npm run sync-catalog
```

[`scripts/sync-catalog.mjs`](scripts/sync-catalog.mjs) does the whole thing: scrapes
every shop in [`scripts/catalog-sources.json`](scripts/catalog-sources.json),
downloads the photos, sends up only the ones the server doesn't already have, backs
the live database up, shows you a dry run, asks, then imports, hides whatever a shop
has stopped selling, and clears the storefront cache. It reads the VPS target from
`deploy.env`, the same file `npm run deploy` uses.

```
--source <keys> only these shops (default: every enabled one in catalog-sources.json)
--url <url>     one shop by address instead
--list          show the configured shops
--local         import into a LOCAL database instead of the live store (see below)
--mode <mode>   site | auto | crawl | single   (default site = whole catalog)
--limit <n>     stop after n products per shop
--reuse <dir>   skip the scrape, use a run folder you already have
--no-delist     keep products a shop no longer sells (default: hide them)
--dry-run       stop after showing what would change
--yes           don't ask before writing
--deploy        ship the import tool to the VPS first, if it isn't there yet
```

### Try it locally first: `--local`

```powershell
npm run sync-catalog -- --local --source pacmax,961souq --limit 60 --dry-run
```

`--local` runs every step against a database on this machine — `DATABASE_URL` if
set, else `as_store/server/.env` — and copies the photos into that API's
`UPLOAD_DIR`. Nothing is sent to the VPS. It takes a `pg_dump` first when it can
find one. Point `DATABASE_URL` at a scratch copy to keep your dev data as it is:

```powershell
psql -d postgres -c "CREATE DATABASE as_store_synctest TEMPLATE as_store"
$env:DATABASE_URL = "postgres://postgres:…@127.0.0.1:5432/as_store_synctest"
npm run sync-catalog -- --local --reuse <a run folder> --yes
```

## Several shops, one catalog

The shops are listed in [`scripts/catalog-sources.json`](scripts/catalog-sources.json)
— today pacmax.me and 961souq.com. Adding one is an entry there, then a
`--local --dry-run`.

**A product two shops sell is one product.** The import recognises it by the
manufacturer's **part number or barcode**, or by an identical title from the same
brand that names a number (a capacity, a size, a model) — never by a looser title,
because two configs of one laptop differ by a single word and a title match would
sell one at the other's price. The rules are in
[`server/src/catalogMatch.js`](server/src/catalogMatch.js) (tested in
`server/test/catalog-match.test.js`): a shared code only counts if the brands agree,
and a weak code (letters-only, a long number that isn't a barcode, a title) needs the
same brand named on both sides.

**The cheapest shop sets it** (the owner's call). Every listing of every shop is
resolved first; then, per product, the cheapest priced offer sets the price, name and
description, so the order shops are imported in cannot change the answer:

| Situation | What happens |
|---|---|
| Another shop lists a product cheaper | it now sets the product (its price, its copy); the product keeps its category and photos |
| Another shop lists it dearer, or at the same price | not used — nothing written |
| A shop drops a product that another shop still sells | the other shop's listing takes it over the same run — never hidden |
| A shop isn't scraped today, or its scrape is partial | its **last-known price** still competes (only for shops in the config) |
| A listing has no price | never wins, never revives a product |
| The product was hidden by a person, or made by hand in the admin | left alone — never duplicated, never touched |
| One code matches several products | a part number beats a title, one live product beats its hidden twin; otherwise left alone and listed |

The order in the config only breaks ties (same price: the shop already listing it,
then the first in the list).

**Categories from the title.** A shop whose pages name no category —
`"categories": "classify"`, 961souq — is filed into the store's own categories by
[`server/src/catalogCategories.js`](server/src/catalogCategories.js) (tested in
`server/test/catalog-categories.test.js`), which also files any listing that arrives
without one. Its rules follow pacmax's conventions (monitors under PC Components,
networking under Components & Storage, printers under Peripherals); their **order** is
the design — "Case for iPhone 16" is a case, "PS5 Slim with 2 Controllers" a console.

**Only what AS sells.** `"exclude": ["Home & Lifestyle"]` leaves out everything the
classifier files there — cosmetics, appliances, LEGO and toys, smart home, scooters —
and anything it cannot identify. Those products are never imported (one imported
before is delisted like anything else the shop stopped offering). The sync prints how
many it kept and what it left out.

**Review lists, never acted on automatically**, in the dry run and the import's
`--report` JSON (`import-report.json` in the run folder):

- *possible duplicates* — new products that read like one another shop supplies (same
  brand, same numbers, most of the same words), but no code proves it;
- *code collisions* — a shared code the guards refused (different brands, nothing in
  common), which is how a bad SKU shows itself;
- *not filed* — new products no rule could categorise (from a shop that isn't
  classified and excluded): they import hidden until someone gives them a category.

**A shop's own SKU convention** goes in its entry. 961souq sells Lenovo's
`83N30010US` as `83N30010US-R1-M`; `skuSuffix` (a regex) strips the shop's codes to
recover the part number other shops use. `maxImages` caps photos per product, and
`workers` sets how hard the scrape leans on that shop.

**Bot walls.** Before scraping, each shop is asked for one page by the scraper itself
(`scrape.py --probe` — same client, same headers, same robots.txt check). A shop
answering with a bot challenge is skipped with that reason, and a scrape that starts
being challenged stops and exports nothing. The scraper never tries to get past one:
that is the business saying no, and the way in is a product feed or an allowlist
from them. (Ask with the scraper's client, not curl or a browser — bot walls sort
clients by fingerprint: 961souq challenges curl but serves the scraper normally.)
The scraper also honours a `Crawl-delay` that robots.txt sets for it.

**The very first run needs `--deploy`**, because the VPS only ever gets code by
pulling the branch:

```powershell
npm run sync-catalog -- --deploy
```

That commits the tooling files (it lists them and asks first — never a blanket
`git add -A`), pushes, and runs the store deploy. After that one time,
`npm run sync-catalog` is the whole job.

Under it sits the same ingest the admin tool uses
([`server/src/scraper.js`](server/src/scraper.js) → `ingestProducts`), driven by
[`server/src/import-scrape.js`](server/src/import-scrape.js) — which you can also run
by hand; see [Doing it step by step](#doing-it-step-by-step).

## What it will and will not touch

The import **never deletes a product**. It inserts what is missing, updates the
fields the scrape owns, and — on a whole-catalog run — hides what the shop has
dropped (see [Delisting](#delisting-what-the-shop-stopped-selling)):

| Live data | What the import does |
|---|---|
| **Category & subcategory images** (`categories.image_url`) | **Never written**, and verified afterwards — see the safety net below. A category is matched by slug; a slug that already exists keeps its image, its name, its tagline, sort order, visibility and nav flag. Only a genuinely new slug is inserted (with an empty image). |
| Existing product images | Kept. New photos are added to the gallery, duplicates are ignored (`ON CONFLICT DO NOTHING`) — nothing is replaced. The **one** deletion the import performs is placeholder images; see below. |
| Products, brands | Matched on `source_url`, then the shop's SKU, then (across shops) part number / barcode — so a re-run, a re-slugged page or a second shop selling the same thing updates instead of duplicating. Name, tagline, description, specs and price are overwritten from the owning shop's scrape. |
| Product category | **Overwritten** when the scrape has one. This is the single manual edit a re-import can undo — if you re-filed a product by hand in the admin, it moves back. |
| Products the scrape didn't find | **Hidden** on a whole-catalog run (`--delist`, on by default in `sync-catalog`), never deleted. Scoped to the shop that was scraped. |
| Products you added by hand | Untouched, always. They have no `source_url`, so delisting cannot see them. Same for anything imported from a different shop. |
| Orders, customers, settings, homepage | Untouched. |

### Delisting: what the shop stopped selling

The upsert on its own is additive, so the catalog only ever grew: a product pacmax
dropped kept selling here, at a price nobody honours any more. A full-site sync now
**mirrors** the shop — anything it no longer lists is hidden here too.

**Hidden, not deleted.** `visible = false` takes the product off the storefront, the
app, search and the sitemap, which is what "removed" means to a customer, while the
row, its photos and the link from every past order survive. If the shop lists it
again, the next sync brings it back.

The rule is `products.delisted_at`: a stamp saying *we* hid this row, which is how a
person's decision survives every later sync.

| State | Means | What a sync does |
|---|---|---|
| hidden + stamped | the sync hid it | un-hides it if the shop lists it again |
| hidden, no stamp | a person hid it | nothing, ever — never auto-restored |
| visible + stamped | a person un-hid what the sync hid | nothing — they want it sold anyway |

**The guard that matters.** A scrape that dies halfway, gets rate-limited, or is run
with `--limit` produces a short file that looks *exactly* like a mass delisting. So
delisting only runs on a `--mode site` scrape with no `--limit`, and then only if the
file covers at least **50%** (`--delist-floor`) of what we already hold from that
shop. Below that it hides nothing, says so loudly, and exits 3 — the products still
import. Raise the floor for a stricter check, lower it only when you genuinely meant
to drop that much of the catalog.

`--dry-run` names every product it would hide before anything is written.

To keep selling something the shop dropped, just un-hide it in `/admin/products` —
that is the "visible + stamped" row above, and no later sync will touch it again.

### The category safety net

Because those hand-uploaded category images are the thing that cannot be re-made,
the import does not rely on good intentions. Every run:

1. **snapshots** every category (name, slug, image, tagline, sort, visibility, nav
   flag, parent) and writes `categories-backup-<timestamp>.sql` next to your
   `products.json` — a one-command restore: `psql "$DATABASE_URL" -f <that file>`;
2. **re-reads** them afterwards and **puts back** any field that changed, naming
   each one in the output;
3. prints `N with an image (was N) — none lost` as the last line.

There is one field this legitimately catches: a category you created as a
top-level department, which the source shop files as a subcategory, would have its
parent set. The guard restores that too, so your menu structure stays yours.

### Placeholder images

A shop with no photo for a product shows its **own logo** instead — pacmax.me
serves `PACMAC.png` that way, on 11 products. Importing that would put a
competitor's logo on AS Store product pages, so the import:

- **never stores** an image whose URL matches a placeholder pattern (and never
  wastes bandwidth downloading one), and
- **deletes** any such row an earlier import already saved — matching both the
  source URL and its localized `scrape-<hash>` copy. This is the only `DELETE`
  in the whole import, and it can only ever hit a row whose url is a known
  placeholder.

The patterns live in [`server/src/scraper.js`](server/src/scraper.js)
(`isPlaceholderImage`): the pacmax logo, `woocommerce-placeholder`, `placeholder`,
`no-image`, `coming-soon`, `default-product`. Add site-specific ones without
touching code via `PLACEHOLDER_IMAGE_PATTERNS` in the API's `.env` (comma-separated
regexes).

A product left with no photo renders the **AS Store mark** instead
([`src/lib/productImage.js`](src/lib/productImage.js)) — necessary, not cosmetic:
`next/image` throws on an empty `src`, so the shop and category pages would fail
to render without it.

> **Do not do this by restoring a database dump.** Loading a local `as_store` dump
> over production replaces every table — that is exactly how the category images you
> uploaded (and the orders, and the customers) would be lost. Ship the scrape's
> `products.json` instead; that is what the steps below do.

`--dry-run` prints the same accounting for your actual file before anything is written.

## Doing it step by step

Everything below is what `npm run sync-catalog` runs for you — useful when a step
fails, or when you want to drive it yourself.

### One-time: get the script onto the VPS

```powershell
git add -A ; git commit -m "offline catalog import" ; git push
npm run deploy:store     # from the repo root
```

### 1. Scrape — on your laptop

```powershell
cd as_store\scraper
pip install -r requirements.txt          # first time only
python scrape.py --site https://pacmax.me --out ..\..\run --name products --format json
```

`--site` walks the whole catalog. The other modes match the admin page's dropdown:
`--auto <url>` (detect), `--crawl <url>` (one category), `--url <url>` (one product).
Add `--limit 20` for a trial run, `--render` for a JavaScript-only shop.

You end up with `run\products.json` — the only file that matters.

### 2. Download the photos — on your laptop

```powershell
cd ..\server
node src/import-scrape.js ..\..\run\products.json --stage-images ..\..\run\stage
```

This is the step that makes the whole thing work: it saves every product photo under
the exact content-addressed name the ingest looks for (`scrape-<hash>.<ext>`), so on
the VPS the images are already on disk and the blocked shop is never contacted.
Re-run it to retry anything that failed — finished files are skipped.

### 3. Upload both to the VPS

```powershell
$key = "C:\Users\Admin\.ssh\id_ed25519"
$vps = "root@173.212.247.80"

tar -czf run\stage.tar.gz -C run\stage .
scp -i $key run\stage.tar.gz run\products.json "${vps}:/tmp/"
```

Then connect (`ssh -i $key $vps`) and unpack into the uploads folder the API actually
serves — read it from the `.env` rather than assuming, it does not live next to the code:

```bash
cd /opt/as-company/as_store/server
grep UPLOAD_DIR .env                     # e.g. /var/www/.../store-api.as.com.lb/uploads
tar -xzf /tmp/stage.tar.gz -C "$(grep -oP '(?<=^UPLOAD_DIR=).*' .env)"
```

### 4. Import — on the VPS

Take a backup first; it costs seconds and it is the only real undo:

```bash
cd /opt/as-company/as_store/server
pg_dump "$(grep -oP '(?<=^DATABASE_URL=).*' .env)" > /tmp/as_store-before-import.sql

node src/import-scrape.js /tmp/products.json --delist --dry-run   # what it would change
node src/import-scrape.js /tmp/products.json --delist --purge     # do it
```

Drop `--delist` if the file is only part of the catalog — without it the import is
purely additive, and products missing from the file are left alone.

`--purge` clears the storefront's SSR cache so the new products appear immediately;
without it they can take up to an hour (or until the next admin save) to show up.

### Options for import-scrape.js

```
node src/import-scrape.js <products.json | run-dir> [options]

  --stage-images <dir>  Only download the photos, into <dir>. Never touches the DB.
  --dry-run             Report what the import would change. Read-only.
  --purge               Purge the storefront cache after a successful import.
  --delist              Hide the products this file does not contain, per shop.
                        Whole-catalog scrapes only; refuses to run alongside --limit.
  --delist-floor <0-1>  Coverage --delist demands of each shop before it trusts
                        the file (0.5).
  --delist-skip <hosts> Shops --delist must leave alone (their scrape was partial).
  --priority <hosts>    Shops in priority order, highest first (see above).
  --report <file>       Write the full summary, review lists included, as JSON.
  --workers <n>         Parallel image downloads (default 6).
  --limit <n>           Only handle the first n products of the file.
```

`--dry-run` walks the same in-memory catalog through the same decisions as the real
run with every write switched off, so its numbers are exact, not estimates.

A previous run's folder works as the argument too — `server/scrapes/<job-id>` is where
the admin tool leaves its `products.json`.
