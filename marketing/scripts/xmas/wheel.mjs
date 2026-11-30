// Replace the Christmas reel's wheel with the live one.
//
//   npm run xmas:wheel                       # from https://store-api.as.com.lb
//   npm run xmas:wheel -- --store=http://localhost:8081
//
// The wheel in an advert has to be the wheel in the app, down to which slice
// sits under the pointer at rest (see src/lib/wheel.js). So the reel draws from
// src/data/xmas-wheel.json, and this writes that file from GET /api/spin. It
// refuses, and leaves the file alone, when the live wheel can't carry the
// reel's promise:
//
//   - no slice offers an event ticket (the reel lands on one and says so);
//   - the slice the reel lands on (`wheel.winner` in the timeline) is missing;
//   - a slice names a ticketing partner (the advert names none: CLAUDE.md,
//     "No visitor is ever sent to a partner");
//   - the wheel is switched off.
//
// Then re-run `npm run xmas` and read the frames before posting.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = join(ROOT, 'src', 'data', 'xmas-wheel.json');
const TIMELINE = JSON.parse(readFileSync(join(ROOT, 'src', 'reels', 'xmas', 'timeline.json'), 'utf8'));

const flag = name => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const STORE = (flag('store') || 'https://store-api.as.com.lb').replace(/\/+$/, '');
const PARTNERS = /ticketing\s*box\s*office|antoine|tick'?it|ihjoz/i;

const response = await fetch(`${STORE}/api/spin`, { headers: { accept: 'application/json' } });
if (!response.ok) throw new Error(`${STORE}/api/spin answered ${response.status}`);
const live = await response.json();

const slices = (live.slices || []).map(({ label, type, value, color }) => ({ label, type, value, color }));
const problems = [];
if (!live.enabled) problems.push('the Daily Spin is switched off');
if (!slices.some(s => /ticket/i.test(s.label))) problems.push('no slice offers an event ticket');
if (!slices.some(s => s.label === TIMELINE.wheel.winner)) problems.push(`no slice is labelled "${TIMELINE.wheel.winner}", which the reel lands on (timeline.json -> wheel.winner)`);
for (const s of slices.filter(s => PARTNERS.test(s.label))) problems.push(`"${s.label}" names a ticketing partner`);

console.log(`Live wheel at ${STORE}:`);
for (const s of slices) console.log(`  ${s.color}  ${s.type.padEnd(13)} ${s.label}`);

if (problems.length) {
  console.error(`\nNot replacing the draft:\n${problems.map(p => `  - ${p}`).join('\n')}`);
  process.exit(3);
}

writeFileSync(
  FILE,
  `${JSON.stringify(
    {
      draft: false,
      note: 'The live Daily Spin wheel, written by `npm run xmas:wheel`. Re-run it if the wheel changes in /admin/spin.',
      fetchedAt: new Date().toISOString().slice(0, 10),
      api: STORE,
      cooldownHours: live.cooldownHours,
      slices
    },
    null,
    2
  )}\n`
);
console.log(`\nWrote ${FILE}. Now: npm run xmas`);
