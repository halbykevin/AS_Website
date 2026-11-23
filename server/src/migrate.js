import 'dotenv/config'
import { pool } from './db.js'

// Creates all tables (idempotent) and ensures the single settings row exists.
const schema = `
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  brand_name TEXT DEFAULT '',
  legal_name TEXT DEFAULT '',
  tagline TEXT DEFAULT '',
  logo_url TEXT DEFAULT '',
  logo_size INTEGER DEFAULT 48,
  logo_size_desktop INTEGER DEFAULT 72,
  banner_height NUMERIC(4,1) DEFAULT 6,
  favicon_url TEXT DEFAULT '',
  hero_eyebrow TEXT DEFAULT '',
  hero_title TEXT DEFAULT '',
  hero_subtitle TEXT DEFAULT '',
  about_heading TEXT DEFAULT '',
  about_body JSONB DEFAULT '[]'::jsonb,
  about_stats JSONB DEFAULT '[]'::jsonb,
  contact_email TEXT DEFAULT '',
  contact_whatsapp TEXT DEFAULT '',
  whatsapp_number TEXT DEFAULT '',
  contact_instagram TEXT DEFAULT '',
  contact_instagram_handle TEXT DEFAULT '',
  store_title TEXT DEFAULT '',
  store_eyebrow TEXT DEFAULT '',
  store_description TEXT DEFAULT '',
  store_url TEXT DEFAULT '',
  published BOOLEAN DEFAULT false,
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT settings_singleton CHECK (id = 1)
);

CREATE TABLE IF NOT EXISTS services (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  icon TEXT DEFAULT 'chip',
  sort INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  date DATE,
  time TEXT DEFAULT '',
  venue TEXT DEFAULT '',
  city TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  ticket_url TEXT DEFAULT '',
  status TEXT DEFAULT 'open',
  excerpt TEXT DEFAULT '',
  description TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS banners (
  id SERIAL PRIMARY KEY,
  title TEXT DEFAULT '',
  subtitle TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  link_url TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  active BOOLEAN DEFAULT true,
  focal_x INTEGER DEFAULT 50,
  focal_y INTEGER DEFAULT 50,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sections (
  id SERIAL PRIMARY KEY,
  eyebrow TEXT DEFAULT '',
  heading TEXT DEFAULT '',
  body TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  button_label TEXT DEFAULT '',
  button_url TEXT DEFAULT '',
  theme TEXT DEFAULT 'light',
  sort INTEGER DEFAULT 0,
  visible BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  image_url TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  visible BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS popup (
  id INTEGER PRIMARY KEY DEFAULT 1,
  enabled BOOLEAN DEFAULT false,
  title TEXT DEFAULT '',
  body TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  link_url TEXT DEFAULT '',
  link_label TEXT DEFAULT '',
  trigger_type TEXT DEFAULT 'load',
  delay_seconds INTEGER DEFAULT 3,
  scroll_percent INTEGER DEFAULT 40,
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT popup_singleton CHECK (id = 1)
);

-- AS Store showcase: a singleton row of section copy + the product strip.
CREATE TABLE IF NOT EXISTS store_showcase (
  id INTEGER PRIMARY KEY DEFAULT 1,
  enabled BOOLEAN DEFAULT true,
  eyebrow TEXT DEFAULT '',
  heading TEXT DEFAULT '',
  subheading TEXT DEFAULT '',
  visible_count INTEGER DEFAULT 8,
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT store_showcase_singleton CHECK (id = 1)
);

CREATE TABLE IF NOT EXISTS store_products (
  id SERIAL PRIMARY KEY,
  name TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  link_url TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  visible BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- AS Store banner (the homepage store panel): a singleton row of settings only.
-- The products themselves are NOT copied here — they are read live from the AS
-- Store's own API (STORE_API_URL) so the banner can never advertise a product
-- the store has renamed, repriced or stopped selling. mode = 'random' (a fresh
-- sample of the catalog on every visit) or 'specific' (exactly the products in
-- product_ids, in that order).
CREATE TABLE IF NOT EXISTS store_banner (
  id INTEGER PRIMARY KEY DEFAULT 1,
  enabled BOOLEAN DEFAULT true,
  mode TEXT DEFAULT 'random',
  per_slide INTEGER DEFAULT 3,
  count INTEGER DEFAULT 12,
  product_ids JSONB DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT store_banner_singleton CHECK (id = 1)
);

-- Horizontal scroll-story: a singleton row of section copy + ordered panels
-- (each a heading + image) shown in the pinned horizontal-scroll homepage hero.
CREATE TABLE IF NOT EXISTS story (
  id INTEGER PRIMARY KEY DEFAULT 1,
  enabled BOOLEAN DEFAULT true,
  eyebrow TEXT DEFAULT '',
  heading TEXT DEFAULT '',
  subheading TEXT DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT story_singleton CHECK (id = 1)
);

CREATE TABLE IF NOT EXISTS story_panels (
  id SERIAL PRIMARY KEY,
  heading TEXT DEFAULT '',
  caption TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  accent TEXT DEFAULT '',
  accent2 TEXT DEFAULT '',
  gradient_type TEXT DEFAULT 'linear',
  link_url TEXT DEFAULT '',
  button_enabled BOOLEAN DEFAULT false,
  button_label TEXT DEFAULT 'Explore',
  size TEXT DEFAULT 'md',
  fit TEXT DEFAULT 'cover',
  font_size TEXT DEFAULT 'md',
  sort INTEGER DEFAULT 0,
  visible BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- "What We Do" (Absolute Solution): a singleton row of page copy
-- (about/vision/mission/divisions) + the "solutions" the page lists.
CREATE TABLE IF NOT EXISTS what_we_do (
  id INTEGER PRIMARY KEY DEFAULT 1,
  enabled BOOLEAN DEFAULT true,
  eyebrow TEXT DEFAULT '',
  title TEXT DEFAULT '',
  intro JSONB DEFAULT '[]'::jsonb,
  solutions_heading TEXT DEFAULT '',
  solutions_intro TEXT DEFAULT '',
  vision_heading TEXT DEFAULT '',
  vision TEXT DEFAULT '',
  mission_heading TEXT DEFAULT '',
  mission TEXT DEFAULT '',
  divisions_heading TEXT DEFAULT '',
  divisions_intro TEXT DEFAULT '',
  divisions JSONB DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT what_we_do_singleton CHECK (id = 1)
);

CREATE TABLE IF NOT EXISTS solutions (
  id SERIAL PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  summary TEXT DEFAULT '',
  icon TEXT DEFAULT 'chip',
  image_url TEXT DEFAULT '',
  intro TEXT DEFAULT '',
  outro TEXT DEFAULT '',
  items JSONB DEFAULT '[]'::jsonb,
  sort INTEGER DEFAULT 0,
  visible BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- "Guess the score" game: a singleton row of copy + prize, the admin-created
-- matches (each with two teams + logos), and the public entries (each carrying
-- the exact score the player predicted).
CREATE TABLE IF NOT EXISTS predictor (
  id INTEGER PRIMARY KEY DEFAULT 1,
  enabled BOOLEAN DEFAULT false,
  notify_whatsapp BOOLEAN DEFAULT false,
  title TEXT DEFAULT 'Predict & Win',
  subtitle TEXT DEFAULT '',
  intro TEXT DEFAULT '',
  prize_enabled BOOLEAN DEFAULT true,
  prize_title TEXT DEFAULT '',
  prize_description TEXT DEFAULT '',
  prize_image_url TEXT DEFAULT '',
  deadline TIMESTAMPTZ,
  closed BOOLEAN DEFAULT false,
  success_message TEXT DEFAULT '',
  entry_fee NUMERIC(10,2) DEFAULT 5,
  payment_enabled BOOLEAN DEFAULT true,
  payment_recipient TEXT DEFAULT 'AS Company',
  payment_note TEXT DEFAULT '#as.com.lb',
  payment_instructions TEXT DEFAULT '',
  how_to_win JSONB DEFAULT '[]'::jsonb,
  repost_url TEXT DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT predictor_singleton CHECK (id = 1)
);

CREATE TABLE IF NOT EXISTS predictor_matches (
  id SERIAL PRIMARY KEY,
  stage TEXT DEFAULT '',
  team_a TEXT DEFAULT '',
  team_a_code TEXT DEFAULT '',
  team_a_flag TEXT DEFAULT '',
  team_b TEXT DEFAULT '',
  team_b_code TEXT DEFAULT '',
  team_b_flag TEXT DEFAULT '',
  kickoff TIMESTAMPTZ,
  sort INTEGER DEFAULT 0,
  visible BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS predictions (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  picks JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now()
);
-- Entries can be archived (kept for the record) instead of deleted; archiving an
-- entry frees its mobile number so the same player can enter the next round.
ALTER TABLE predictions ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE predictions ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
-- One ACTIVE entry per mobile number (stored normalised, see app.js). Before adding
-- the unique index, drop any pre-existing duplicate active entries, keeping the
-- earliest (first prediction wins), so the index can be created on existing databases.
DELETE FROM predictions a USING predictions b
  WHERE a.mobile = b.mobile AND a.id > b.id
    AND NOT a.archived AND NOT b.archived;
DROP INDEX IF EXISTS predictions_mobile_unique;
CREATE UNIQUE INDEX IF NOT EXISTS predictions_mobile_active_unique
  ON predictions(mobile) WHERE NOT archived;
-- Every entry gets a unique, sequential draw number (its "ticket"): shown to the
-- player on submit and included in the admin WhatsApp recap. Assigned from a
-- sequence so numbers never repeat, even across rounds. Backfill existing rows.
CREATE SEQUENCE IF NOT EXISTS predictions_draw_number_seq;
ALTER TABLE predictions ADD COLUMN IF NOT EXISTS draw_number INTEGER;
ALTER TABLE predictions ALTER COLUMN draw_number SET DEFAULT nextval('predictions_draw_number_seq');
UPDATE predictions SET draw_number = nextval('predictions_draw_number_seq') WHERE draw_number IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS predictions_draw_number_unique ON predictions(draw_number);
-- Show/hide the prize block independently of the game (idempotent).
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS prize_enabled BOOLEAN DEFAULT true;
-- Admin toggle for the WhatsApp confirmation (off until a real number is live).
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS notify_whatsapp BOOLEAN DEFAULT false;
-- Whish entry-payment gate: pay a small fee to AS Company with a note to enter.
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS entry_fee NUMERIC(10,2) DEFAULT 5;
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS payment_enabled BOOLEAN DEFAULT true;
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS payment_recipient TEXT DEFAULT 'AS Company';
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS payment_note TEXT DEFAULT '#as.com.lb';
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS payment_instructions TEXT DEFAULT '';
-- Editable "How to win" steps (array of strings). Empty = use the built-in default.
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS how_to_win JSONB DEFAULT '[]'::jsonb;
-- Link to the post players must repost to enter (replaces the old "follow us" gate).
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS repost_url TEXT DEFAULT '';
-- Auto-popup: open the game by itself (like an ad popup), on page load after a
-- delay or once the visitor scrolls a set amount. delay_seconds is NUMERIC so a
-- fractional delay like 0.5s is allowed.
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS auto_open BOOLEAN DEFAULT false;
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS trigger_type TEXT DEFAULT 'load';
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS delay_seconds NUMERIC(5,2) DEFAULT 1;
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS scroll_percent INTEGER DEFAULT 40;
-- Basketball "Guess the score" round: players share an AS Store item to their
-- story/status to enter, so the game carries the store link, the headline for
-- the prize amount, and the terms shown at the bottom of the card.
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS share_url TEXT DEFAULT 'https://store.as.com.lb';
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS share_message TEXT DEFAULT '';
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS prize_amount TEXT DEFAULT '';
ALTER TABLE predictor ADD COLUMN IF NOT EXISTS terms JSONB DEFAULT '[]'::jsonb;
-- Which platform the player shared on, and the store item they shared.
ALTER TABLE predictions ADD COLUMN IF NOT EXISTS share_platform TEXT DEFAULT '';
ALTER TABLE predictions ADD COLUMN IF NOT EXISTS share_item TEXT DEFAULT '';

-- Lucky-draw wheel: the pool of names the admin spins at /admin/wheel. Entries
-- are typed in by hand (source 'manual') or imported from the ACTIVE "Guess the
-- Score" entries (source 'predictor'). prediction_id links an imported row back
-- to its entry, so re-importing refreshes it instead of duplicating it; the
-- entry survives (unlinked) if that prediction is later deleted.
CREATE TABLE IF NOT EXISTS wheel_entries (
  id SERIAL PRIMARY KEY,
  draw_number TEXT DEFAULT '',
  full_name TEXT NOT NULL,
  source TEXT DEFAULT 'manual',
  prediction_id INTEGER REFERENCES predictions(id) ON DELETE SET NULL,
  wins INTEGER NOT NULL DEFAULT 0,
  won_at TIMESTAMPTZ,
  sort INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS wheel_entries_prediction_unique
  ON wheel_entries(prediction_id) WHERE prediction_id IS NOT NULL;

-- Upgrades for existing databases (idempotent).
ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_url TEXT DEFAULT '';
ALTER TABLE events DROP COLUMN IF EXISTS price;
ALTER TABLE events DROP COLUMN IF EXISTS category;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS hero_primary_label TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS hero_secondary_label TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS services_heading TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS services_subheading TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS events_heading TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS events_intro TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS contact_heading TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS contact_subheading TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS whatsapp_number TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS favicon_url TEXT DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS logo_size INTEGER DEFAULT 48;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS logo_size_desktop INTEGER DEFAULT 72;
-- Homepage banner height: the shared aspect-ratio denominator (16 : N) for the
-- three homepage strips. Higher = taller. NUMERIC so half-steps like 6.5 work.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS banner_height NUMERIC(4,1) DEFAULT 6;
-- Where the events live. Empty = the /events pages on this site; set it to the
-- ticketing platform's URL and every events link points there instead. The
-- exact twin of store_url, and the switch that hands events over to
-- ticketing.as.com.lb without a code change.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS ticketing_url TEXT DEFAULT '';
-- The WhatsApp number event reservations go to, when it isn't the company's own
-- (whatsapp_number, which as.com.lb's Contact page, FAQ and structured data
-- use). Empty = reservations use whatsapp_number. Seeded once, on the run that
-- creates the column, with the number the owner asked for on 2026-10-05 — never
-- again, so an edit in the admin is never overwritten by a later migrate.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'settings' AND column_name = 'ticketing_whatsapp_number') THEN
    ALTER TABLE settings ADD COLUMN ticketing_whatsapp_number TEXT DEFAULT '';
    UPDATE settings SET ticketing_whatsapp_number = '96176123923' WHERE id = 1;
  END IF;
END $$;
-- The mobile app's store listings, shown as download badges (footer, contact
-- page, FAQ). Empty = that badge is hidden. Seeded once, on the run that
-- creates the columns, with the listings live since 2026-10-12 — never again,
-- so clearing one in the admin stays cleared.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'settings' AND column_name = 'app_store_url') THEN
    ALTER TABLE settings ADD COLUMN app_store_url TEXT DEFAULT '';
    UPDATE settings SET app_store_url = 'https://apps.apple.com/lb/app/as-company/id6813355139' WHERE id = 1;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'settings' AND column_name = 'play_store_url') THEN
    ALTER TABLE settings ADD COLUMN play_store_url TEXT DEFAULT '';
    UPDATE settings SET play_store_url = 'https://play.google.com/store/apps/details?id=lb.com.as.company' WHERE id = 1;
  END IF;
END $$;
-- The Christmas dress-up (lights under the nav, snow, the store panel wrapped
-- like a present, a greeting above the footer): on/off, a date window
-- (Beirut), colour and wording. Shape, defaults and the window check live in
-- src/christmas.js. Seeded once, on the run that creates the column, with the
-- 2026 season the owner approved on 2026-11-23 (live straight away, through
-- Armenian Christmas on 6 January) — never again, so "off" in the admin stays off.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_name = 'settings' AND column_name = 'christmas') THEN
    ALTER TABLE settings ADD COLUMN christmas JSONB DEFAULT '{}'::jsonb;
    UPDATE settings
       SET christmas = '{"enabled": true, "start": "2026-11-23", "end": "2027-01-07",
                         "greeting": {"enabled": true, "heading": "Season’s greetings from AS Company",
                                      "body": "Merry Christmas and a happy 2027 — from all of us at Absolute Solutions SAL."}}'::jsonb
     WHERE id = 1;
  END IF;
END $$;
-- Set when the events sync hides a category because nothing is filed under it
-- any more. It is what makes a hide OURS: the stamp plus the visible flag tell
-- the three states apart, the same way products.delisted_at does in the store.
--   hidden + stamped  = the sync hid it     -> restore it when events return
--   hidden + no stamp = a person hid it     -> never touch
--   visible + stamped = a person un-hid it  -> never touch again
ALTER TABLE categories ADD COLUMN IF NOT EXISTS auto_hidden_at TIMESTAMPTZ;
ALTER TABLE story_panels ADD COLUMN IF NOT EXISTS size TEXT DEFAULT 'md';
ALTER TABLE story_panels ADD COLUMN IF NOT EXISTS font_size TEXT DEFAULT 'md';
ALTER TABLE story_panels ADD COLUMN IF NOT EXISTS accent2 TEXT DEFAULT '';
ALTER TABLE story_panels ADD COLUMN IF NOT EXISTS gradient_type TEXT DEFAULT 'linear';
ALTER TABLE story_panels ADD COLUMN IF NOT EXISTS button_enabled BOOLEAN DEFAULT false;
ALTER TABLE story_panels ADD COLUMN IF NOT EXISTS button_label TEXT DEFAULT 'Explore';
ALTER TABLE story_panels ADD COLUMN IF NOT EXISTS fit TEXT DEFAULT 'cover';
-- Per-slide focal point (%) so the admin controls how the image is cropped.
ALTER TABLE story_panels ADD COLUMN IF NOT EXISTS focal_x INTEGER DEFAULT 50;
ALTER TABLE story_panels ADD COLUMN IF NOT EXISTS focal_y INTEGER DEFAULT 50;
-- Events belong to an (optional) category; banners can be driven by an event.
ALTER TABLE events ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL;
ALTER TABLE banners ADD COLUMN IF NOT EXISTS event_id INTEGER REFERENCES events(id) ON DELETE SET NULL;
-- Per-banner focal point (%) so the admin controls how the image is cropped.
ALTER TABLE banners ADD COLUMN IF NOT EXISTS focal_x INTEGER DEFAULT 50;
ALTER TABLE banners ADD COLUMN IF NOT EXISTS focal_y INTEGER DEFAULT 50;
-- Multi-date events + provenance for the events sync (idempotent upsert):
-- The source column names the ticketing site a row came from; '' = made by hand.
ALTER TABLE events ADD COLUMN IF NOT EXISTS dates JSONB DEFAULT '[]'::jsonb;
ALTER TABLE events ADD COLUMN IF NOT EXISTS source TEXT DEFAULT '';
ALTER TABLE events ADD COLUMN IF NOT EXISTS external_id TEXT DEFAULT '';
-- false = a draft: kept out of every public read (/api/events, /api/events/:slug,
-- the seat map) until someone presses Publish in the admin. Existing rows and
-- synced events default to live; an event made by hand starts as a draft.
ALTER TABLE events ADD COLUMN IF NOT EXISTS published BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX IF NOT EXISTS events_source_ext ON events(source, external_id) WHERE source <> '';

-- The events sync's standing configuration (single row, id=1): which sites it
-- reads, the country filter, whether it prunes, and the daily run. Manual and
-- scheduled runs share it, so unticking a site in the admin keeps it out of the
-- morning run too. Sites are stored as the ones LEFT OUT, so a newly added
-- source joins without anyone ticking it. run_at is HH:MM, Beirut time;
-- next_run_at is the clock the API's minute ticker claims (NULL = off).
CREATE TABLE IF NOT EXISTS event_sync_schedule (
  id INTEGER PRIMARY KEY DEFAULT 1,
  enabled BOOLEAN NOT NULL DEFAULT false,
  run_at TEXT NOT NULL DEFAULT '07:00',
  skipped_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  country TEXT NOT NULL DEFAULT 'Lebanon',
  prune BOOLEAN NOT NULL DEFAULT true,
  next_run_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT event_sync_schedule_singleton CHECK (id = 1)
);
INSERT INTO event_sync_schedule (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Every events sync, manual or scheduled, with its outcome — the admin's
-- history. id is the run's folder under SCRAPE_DIR. status: running | done |
-- error; a done run whose summary says complete=false was partial (a site did
-- not answer, nothing was pruned). The log is the tail of the scraper's output.
CREATE TABLE IF NOT EXISTS event_sync_runs (
  id UUID PRIMARY KEY,
  triggered_by TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'running',
  options JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary JSONB,
  error TEXT,
  log TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS event_sync_runs_started ON event_sync_runs(started_at DESC);

-- The seat map of an event AS Company hosts (events.source = ''), drawn at
-- /admin/events: a grid of seats plus the stage, entrances and standing areas,
-- priced by ticket type, with what is sold. Shape and rules in
-- src/hostedSeatmap.js. published = the hub shows it; a draft stays here.
CREATE TABLE IF NOT EXISTS event_seatmaps (
  event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  published BOOLEAN NOT NULL DEFAULT false,
  layout JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Tickets booked on an AS-hosted event's seat map (src/bookings.js). A booking
-- holds its seats for 24 hours as 'reserved' — paid online (Whish) or in cash
-- at AS Company — and is 'expired' (seats released) if it isn't paid in time.
-- seats/zones are a snapshot of what was booked and at what price; total is
-- the server's figure, never the browser's. token guards the customer's page.
CREATE TABLE IF NOT EXISTS ticket_bookings (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  token TEXT NOT NULL,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  email TEXT NOT NULL,
  seats JSONB NOT NULL DEFAULT '[]'::jsonb,
  zones JSONB NOT NULL DEFAULT '[]'::jsonb,
  quantity INTEGER NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'reserved',
  payment_method TEXT NOT NULL DEFAULT 'cash',
  whish_collect_url TEXT,
  whish_started_at TIMESTAMPTZ,
  needs_attention TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  expiry_emailed_at TIMESTAMPTZ,
  ip TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticket_bookings_event ON ticket_bookings(event_id, status);
CREATE INDEX IF NOT EXISTS ticket_bookings_expiry ON ticket_bookings(expires_at) WHERE status = 'reserved';

-- The seats a live (reserved or paid) booking holds — one row per seat. The
-- primary key is what makes a double booking impossible: two people pressing
-- Reserve on the same seat at the same moment, one INSERT wins and the other
-- is refused. Rows go when a booking expires or is cancelled.
CREATE TABLE IF NOT EXISTS ticket_booking_seats (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  seat_id TEXT NOT NULL,
  booking_id INTEGER NOT NULL REFERENCES ticket_bookings(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, seat_id)
);

-- Where a booking was made: 'online' on the ticketing hub, or 'counter' — sold
-- in person at AS Company by staff, from the seat map in the admin.
ALTER TABLE ticket_bookings ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'online';

-- The online booking fee (src/bookings.js): settings.booking_fee is charged per
-- ticket on online bookings of paid, USD-priced tickets (Site Settings →
-- Events; 0 = off). Each booking snapshots what it was charged in
-- ticket_bookings.fees — already inside its total — so changing the setting
-- never rewrites a booking that exists.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS booking_fee NUMERIC(8,2) NOT NULL DEFAULT 1;
ALTER TABLE ticket_bookings ADD COLUMN IF NOT EXISTS fees NUMERIC(12,2) NOT NULL DEFAULT 0;

-- The tickets sent on WhatsApp once paid (src/ticketsWhatsApp.js): the last
-- attempt's outcome — '' never tried, 'sent' (accepted by WhatsApp) or
-- 'failed' with Meta's reason — and the message id WhatsApp gave it.
ALTER TABLE ticket_bookings ADD COLUMN IF NOT EXISTS whatsapp_status TEXT NOT NULL DEFAULT '';
ALTER TABLE ticket_bookings ADD COLUMN IF NOT EXISTS whatsapp_at TIMESTAMPTZ;
ALTER TABLE ticket_bookings ADD COLUMN IF NOT EXISTS whatsapp_error TEXT NOT NULL DEFAULT '';
ALTER TABLE ticket_bookings ADD COLUMN IF NOT EXISTS whatsapp_message_id TEXT;

-- An event's own touches on its printed ticket: { imageUrl, venueAr } (src/tickets.js).
ALTER TABLE event_seatmaps ADD COLUMN IF NOT EXISTS ticket JSONB NOT NULL DEFAULT '{}'::jsonb;

-- The tickets of a paid booking, one per admission: a seat, or one place in a
-- standing area (src/tickets.js). serial is printed on the ticket; secret is
-- only in its QR code (AST1:<serial>:<secret>), which is what makes a code
-- unforgeable. Issued when the booking is paid; voided, never deleted, when it
-- is cancelled, so a scanner can tell a cancelled ticket from one we never
-- issued. section/row/seat are what was printed — renaming a row later doesn't
-- rewrite a ticket already in someone's hand.
CREATE TABLE IF NOT EXISTS tickets (
  id SERIAL PRIMARY KEY,
  serial TEXT UNIQUE NOT NULL,
  secret TEXT NOT NULL,
  booking_id INTEGER NOT NULL REFERENCES ticket_bookings(id) ON DELETE CASCADE,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  seat_id TEXT,
  zone_id TEXT,
  section TEXT NOT NULL DEFAULT '',
  row_label TEXT NOT NULL DEFAULT '',
  seat_num TEXT NOT NULL DEFAULT '',
  price NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'valid',
  voided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tickets_booking ON tickets(booking_id);
CREATE INDEX IF NOT EXISTS tickets_event ON tickets(event_id, status);

-- Admitted at the door (src/door.js): when, and at which gate. Set by one
-- UPDATE that requires it to be empty, so one ticket lets one person in.
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS checked_in_gate TEXT NOT NULL DEFAULT '';

-- Door access for an event's scanner: a six-digit PIN door staff enter at
-- www.as.com.lb/door. version goes up whenever the PIN changes or access is
-- turned off, which signs out every phone holding a door token for it. Two
-- live doors never share a PIN, because the PIN alone picks the event.
CREATE TABLE IF NOT EXISTS event_doors (
  event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  pin TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  enabled BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS event_doors_live_pin ON event_doors(pin) WHERE enabled;

-- Every scan at the door, whatever it found: admitted | already | void |
-- unknown | other_event | undone | conflict (two offline phones admitted one
-- ticket). method: scan | manual | offline | manual-offline | undo.
-- scanned_at is when it happened at the door — an offline phone's own clock.
CREATE TABLE IF NOT EXISTS ticket_scans (
  id BIGSERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  ticket_id INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
  serial TEXT NOT NULL DEFAULT '',
  result TEXT NOT NULL,
  gate TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT 'scan',
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ticket_scans_event ON ticket_scans(event_id, scanned_at DESC);

-- Contact form submissions from the public /contact page. Emailed to the staff
-- inbox on arrival (see mailer.js) and kept here so nothing is lost if mail fails.
CREATE TABLE IF NOT EXISTS contact_messages (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  subject TEXT DEFAULT '',
  message TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_messages_created ON contact_messages(created_at DESC);

CREATE TABLE IF NOT EXISTS reservations (
  id SERIAL PRIMARY KEY,
  event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  quantity INTEGER DEFAULT 1,
  status TEXT DEFAULT 'new',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Ensure the singleton settings row exists with sensible defaults.
INSERT INTO settings (id, brand_name, legal_name, tagline,
  hero_eyebrow, hero_title, hero_subtitle,
  about_heading, about_body, about_stats,
  contact_email, contact_whatsapp, contact_instagram, contact_instagram_handle,
  store_title, store_eyebrow, store_description, store_url, published)
VALUES (1,
  'AS Company', 'Absolute Solutions SAL',
  'Market leader in telecommunication and electronics in Lebanon since 2008.',
  'Telecommunication & Electronics',
  'Powering connection across Lebanon since 2008.',
  'From the latest technology to unforgettable live events, AS Company brings people together. Discover what we do and reserve your spot at our upcoming events.',
  'About AS Company',
  '["Absolute Solutions SAL (AS Company) has been a market leader in telecommunication and electronics in Lebanon since 2008.","We combine a passion for technology with a commitment to bringing people together — whether through the products we sell or the live events we power."]'::jsonb,
  '[{"value":"2008","label":"Established"},{"value":"15+","label":"Years of experience"},{"value":"Lebanon","label":"Proudly local"}]'::jsonb,
  'info@as.com.lb', 'https://wa.me/message/EHISICDXT6DJC1',
  'https://www.instagram.com/ascompany.lb/', '@ascompany.lb',
  'AS Store', 'Coming soon',
  'Our dedicated online store where you buy the latest tech. Launching soon — stay tuned.',
  'https://store.as.com.lb', false)
ON CONFLICT (id) DO NOTHING;

-- Ensure the singleton popup row exists (disabled by default).
INSERT INTO popup (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Ensure the singleton predictor row exists (disabled by default).
INSERT INTO predictor (id, enabled, title, subtitle, intro, success_message)
VALUES (1, false, 'Guess the Score',
  'Enter the exact final score.',
  'Share any item you like from the AS Store to your story or status, guess the exact final score, and you could be our lucky winner.',
  'You''re in the draw! Good luck — we''ll be in touch on WhatsApp if you win.')
ON CONFLICT (id) DO NOTHING;

-- Ensure the singleton store-showcase row exists with sensible defaults.
INSERT INTO store_showcase (id, enabled, eyebrow, heading, subheading, visible_count)
VALUES (1, true, 'AS Store', 'A glimpse of the AS Store',
  'The latest tech, gadgets and accessories — launching soon.', 8)
ON CONFLICT (id) DO NOTHING;

-- Ensure the singleton store-banner row exists (random mode, 3 across).
INSERT INTO store_banner (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Ensure the singleton story row exists (no panels yet, so it stays hidden).
INSERT INTO story (id, enabled, eyebrow, heading, subheading)
VALUES (1, true, 'AS Company', 'Built for the moment',
  'Keep scrolling to explore what we bring to life.')
ON CONFLICT (id) DO NOTHING;

-- Ensure the singleton "What We Do" row exists with the Absolute Solution copy.
INSERT INTO what_we_do (id, enabled, eyebrow, title, intro,
  solutions_heading, solutions_intro,
  vision_heading, vision, mission_heading, mission,
  divisions_heading, divisions_intro, divisions)
VALUES (1, true, 'Absolute Solution', 'Absolute Solution',
  '["Absolute Solution is the technology and business solutions division under AS SAL.","With years of expertise in Information Technology, Security Systems, Automation, and Business Solutions, Absolute Solution is dedicated to providing comprehensive services to the Lebanese market. Our professional team of consultants, engineers, and specialists assists organizations in optimizing their operations, securing their assets, and enhancing workplace productivity.","At Absolute Solution, we deliver cutting-edge technologies and innovative business solutions that contribute to efficient, secure, and productive business operations."]'::jsonb,
  'Our Solutions',
  'At Absolute Solution, we believe in a dynamic approach that aligns with your business objectives. Your success is a crucial factor in our growth strategy; therefore, we work in synergy with your organization to deliver measurable results and sustainable growth.',
  'Our Vision',
  'We are focused on delivering world-class Technology, Security, Automation, and Business Solutions. Our vision is to modernize and redefine the industry while continuously improving the customer experience to exceed expectations.',
  'Our Mission',
  'Our mission is to deliver comprehensive and affordable solutions that enable SMEs and enterprises to operate efficiently, securely, and productively. We provide businesses with the tools, technologies, and support needed to focus on growth opportunities and long-term success.',
  'Our Divisions',
  'AS SAL now operates through:',
  '[{"name":"Absolute Solution","description":"Technology, Security, Automation, and Business Solutions."},{"name":"AS Store","description":"Telecommunications, Electronics, and Copy Center Services. Ongoing since 2008, AS Store has become a leader in telecommunications and electronics — a one-stop destination for a wide range of electronic products and advanced copy center services designed to simplify everyday needs."}]'::jsonb)
ON CONFLICT (id) DO NOTHING;
`

async function run() {
  await pool.query(schema)
  console.log('✓ Migration complete — tables ready and settings row ensured.')
  await pool.end()
}

run().catch((err) => {
  console.error('Migration failed:', err)
  process.exit(1)
})
