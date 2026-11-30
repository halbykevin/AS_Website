// The hosting reel's palette and type.
//
// The AS brand (src/brand.js) on the dark ink of the ticketing hub's header,
// plus the colours of the things the reel shows as they really are: the printed
// ticket's red and greys (server/src/ticketPdf.js), the door scanner's green
// (src/door/Door.jsx, Tailwind emerald-600), and WhatsApp's own green where the
// reel hands over to WhatsApp.

import { loadFont as loadOutfit } from '@remotion/google-fonts/Outfit';
import { loadFont as loadCairo } from '@remotion/google-fonts/Cairo';
import { brand } from '../../brand';
import snapshot from '../../data/host.json';

export const look = {
  ink: brand.ink,
  inkSoft: brand.inkSoft,
  red: brand.red,
  // AS red is too dark to read as type on ink, so headlines use this lift of it.
  hot: '#E0464C',
  white: brand.white,
  fog: brand.fog,
  charcoal: brand.charcoal,
  whatsapp: brand.whatsapp,
  admit: '#059669',
  // The printed ticket.
  ticketRed: '#D8192C',
  ticketDark: '#1C1C1C',
  ticketGray: '#737373',
  ticketLine: '#E1E1E1'
};

// The ticket is set in Outfit, as the PDF is. Its Arabic face (Janna LT) is a
// licensed font the server embeds in tickets; the advert uses Cairo (OFL) instead.
export const OUTFIT = loadOutfit('normal', { weights: ['400', '700'], subsets: ['latin'] }).fontFamily;
export const CAIRO = loadCairo('normal', { weights: ['700'], subsets: ['arabic'] }).fontFamily;

/**
 * A headline row over footage, as a red bar that grows a word at a time (the
 * kit's `wordStyle`). Red type alone washes out over stage lights.
 */
export const BAR = {
  background: brand.red,
  padding: '0.02em 0.11em 0.08em',
  marginRight: 0,
  boxShadow: '0 12px 30px rgba(0,0,0,0.35)'
};

export const hall = snapshot.hall;

/** "96176123923" -> "+961 76 123 923", the way the site writes it. */
export function phoneNumber(digits = snapshot.whatsapp) {
  const m = /^961(\d{1,2})(\d{3})(\d{3})$/.exec(digits);
  return m ? `+961 ${m[1]} ${m[2]} ${m[3]}` : `+${digits}`;
}

export const hubHost = snapshot.ticketingUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
export const hubUrl = snapshot.ticketingUrl;

// The sample ticket. It is a template on purpose: the advert sells hosting
// *your* event, so the ticket is made out to yours. The seat is a real one in
// the snapshot's hall (row C is in Zone A there), and the QR code opens the hub.
export const sampleTicket = {
  title: 'YOUR EVENT',
  date: 'Your date',
  time: '8:00 PM',
  venue: 'Your venue',
  city: 'Lebanon',
  holder: 'Your guest',
  serial: 'AST-K7M2QX4P',
  row: 'C',
  seats: ['7', '8']
};
