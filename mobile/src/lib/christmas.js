// The app's Christmas dress-up — the same season the AS Store website wears,
// from the same switch: settings.christmas in the AS Store admin (Settings →
// Christmas). The API decides whether it is on (`active` = the switch plus its
// date window on Beirut's calendar, see as_store/server/src/christmas.js); this
// file only answers "what does it look like" and "where does a link go".
// Every Christmas component asks christmasOf() and renders nothing when it
// returns null, so the season turns itself on and off with no app release.
//
// A deliberate copy of the colours in as_store/src/lib/christmas.js: the app
// and the website dress for the season together, in the same colours.

import { router } from 'expo-router';
import { STORE_WEB_URL } from '@/src/config/env';
import { openUrl } from './whatsapp';

// The season's colour behind the decorations. Evergreen by default because AS
// red already reads as Christmas red — on red, the red ornaments would vanish.
export const TONES = {
  evergreen: '#163A2C',
  red: '#7E1519',
  dark: '#15181A'
};

export const GOLD = '#E1BE6A'; // on the season's colour: 7:1+ on evergreen and dark
export const SNOW = '#FBF7F0';
export const SNOW_MUTED = 'rgba(251,247,240,0.84)';
export const SNOW_FAINT = 'rgba(251,247,240,0.45)';
export const BULBS = ['#F0484E', '#E8C46A', SNOW];

export function christmasOf(settings) {
  const c = settings?.christmas;
  if (!c?.active) return null;
  return { ...c, color: TONES[c.tone] || TONES.evergreen };
}

const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? undefined : String(Number(v)));

/**
 * Follow a link the admin typed for the website (a button, a gift-guide chip)
 * inside the app wherever the app has the same page: a category, the whole
 * shop (with its ?min= / ?max= price range), a product, a search. Anything
 * else — a CMS page, an outside address — opens in the browser.
 */
export function openChristmasLink(href) {
  const raw = String(href || '').trim();
  if (!raw) return;
  if (/^https?:\/\//i.test(raw)) return openUrl(raw);
  // Parsed by hand: React Native's URL/URLSearchParams are partial
  // implementations whose searchParams.get() throws on some versions.
  const [pathPart, queryPart = ''] = raw.split('#')[0].split('?');
  const query = {};
  for (const pair of queryPart.split('&')) {
    if (!pair) continue;
    const [k, v = ''] = pair.split('=');
    try {
      query[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
    } catch {
      // A malformed escape: skip that one parameter, keep the rest.
    }
  }
  const q = { get: k => query[k] ?? null };
  const url = { pathname: pathPart.startsWith('/') ? pathPart : `/${pathPart}`, search: queryPart ? `?${queryPart}` : '' };
  // A price range travels as ?min=/?max= (dollars WITH VAT, the money the app
  // shows); CatalogScreen applies it. Empty strings clear a range the Shop tab
  // was opened with before.
  const range = { min: num(q.get('min')) ?? '', max: num(q.get('max')) ?? '' };
  const parts = url.pathname.split('/').filter(Boolean);

  if (parts[0] === 'category' && parts[1]) {
    return router.push({ pathname: '/category/[slug]', params: { slug: parts[1], ...range } });
  }
  if (parts[0] === 'shop' || parts.length === 0) {
    return router.navigate({ pathname: '/shop', params: range });
  }
  if (parts[0] === 'product' && parts[1]) {
    return router.push({ pathname: '/product/[slug]', params: { slug: parts[1] } });
  }
  if (parts[0] === 'search') {
    return router.push({ pathname: '/search', params: { q: q.get('q') || '' } });
  }
  return openUrl(`${STORE_WEB_URL}${url.pathname}${url.search}`);
}
