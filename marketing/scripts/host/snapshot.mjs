// What the hosting reel shows that comes from the live site API, snapshotted
// into src/data/host.json (committed, like products.json: a render must not
// depend on the API being up, and must make the same frames twice).
//
//   node scripts/host/snapshot.mjs [--event <slug>] [--site https://asapi.as.com.lb]
//
// - The hall: a real seat map built in the admin's editor for an AS-hosted
//   event (the default is the first one, at MGC). Geometry only: the grid, the
//   stage, the entrance, each seat's row/number/zone colour. The event's name,
//   its prices and which seats have sold are left out. They are the
//   organiser's, and an advert for hosting has no business publishing them.
// - The reservations WhatsApp number and the hub's address, from Site
//   Settings, so the closing card says what the site says.

import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'src', 'data', 'host.json');

const flag = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const SITE = flag('site', 'https://asapi.as.com.lb').replace(/\/+$/, '');
const EVENT = flag('event', 'al-qarna-al-bayda');

async function getJson(path) {
  const response = await fetch(`${SITE}${path}`);
  if (!response.ok) throw new Error(`${SITE}${path} answered ${response.status}`);
  const body = await response.json();
  return body.data ?? body;
}

const settings = await getJson('/api/settings');
const map = await getJson(`/api/events/${encodeURIComponent(EVENT)}/seatmap`);
if (map.source !== 'as' || !map.grid) throw new Error(`${EVENT} has no AS-built hall (source: ${map.source})`);

const { grid } = map;
const zones = [];
const zoneOf = seat => {
  let index = zones.findIndex(z => z.name === seat.section);
  if (index < 0) index = zones.push({ name: seat.section, color: seat.color }) - 1;
  return index;
};
const seats = grid.seats
  .filter(s => s.state !== 'gap')
  .sort((a, b) => a.r - b.r || a.c - b.c)
  .map(s => ({ r: s.r, c: s.c, row: s.row, num: s.num, zone: zoneOf(s) }));

const number = settings.ticketingWhatsappNumber || settings.whatsappNumber || '';
if (!number) throw new Error('Site Settings has no WhatsApp number to put on the closing card');

const snapshot = {
  api: SITE,
  fetched: new Date().toISOString().slice(0, 10),
  whatsapp: number.replace(/\D/g, ''),
  ticketingUrl: settings.ticketingUrl || 'https://ticketing.as.com.lb',
  hall: {
    cols: grid.cols,
    rows: grid.rows,
    rowLabels: grid.rowLabels,
    areas: grid.areas.filter(a => a.kind === 'stage' || a.kind === 'entrance').map(({ kind, label, r, c, w, h }) => ({ kind, label, r, c, w, h })),
    zones,
    seats
  }
};

// One seat, area or row label per line: readable in a diff, without 2,000 lines of braces.
const compact = JSON.stringify(snapshot, null, 1).replace(/\{\n\s+([^{}[\]]*?)\n\s*\}/g, (_, body) => `{ ${body.replace(/\n\s+/g, ' ')} }`);
writeFileSync(OUT, `${compact}\n`);
console.log(`host.json: ${seats.length} seats in ${zones.length} zones, ${grid.cols}x${grid.rows}; WhatsApp ${snapshot.whatsapp}`);
