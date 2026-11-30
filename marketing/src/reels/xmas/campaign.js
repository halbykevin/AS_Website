// The facts the Christmas reel states, in one place.
//
// The campaign is the owner's (2026-11-26): one item a day from 1 to 31 December,
// announced on AS's Instagram, and the Daily Spin in the app for a chance at a
// free event ticket or a discount on that day's item.
//
// The handle is Site Settings -> Contact (`contactInstagramHandle` on the site
// API). The wheel is src/data/xmas-wheel.json; see `npm run xmas:wheel`.

import wheelData from '../../data/xmas-wheel.json';

export const campaign = {
  year: 2026,
  firstDay: 1,
  lastDay: 31,
  // December 2026 starts on a Tuesday: Monday-first calendars leave one blank.
  firstWeekday: 1,
  instagram: '@ascompany.lb'
};

export const wheel = wheelData;

/** The biggest percentage on the wheel, so "up to" is never more than it pays. */
export const topPercent = Math.max(0, ...wheel.slices.filter(s => s.type === 'percent').map(s => Number(s.value) || 0));

// The season's colours, as the websites wear them (src/lib/christmas.js at the
// repo root): evergreen ground, gold on it, AS red unchanged.
export const xmas = {
  green: '#163A2C',
  greenLight: '#22543F',
  greenDeep: '#0C2219',
  gold: '#E1BE6A',
  goldDeep: '#B8892E',
  snow: '#FBF7F0',
  red: '#A41E22',
  redLight: '#C53A3F',
  redDeep: '#7E1519',
  ink: '#15181A',
  bulbRed: '#F0484E',
  bulbGold: '#E8C46A'
};
