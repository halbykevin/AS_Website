// "sell your tickets online, each with its own QR code,"
//
// The hub's event page for an AS-hosted event, on a phone: the hall from the
// snapshot, two seats tapped on "tickets" and "online", the bar the hub shows
// once seats are picked, "Book these". On "each" the two tickets those seats
// become fly out of the phone (the real ticket design, see Ticket.jsx), and
// their QR codes draw in on "QR code". The hub's copy is quoted as it is;
// the price it would show is left out (it is the organiser's).

import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile } from 'remotion';
import Phone from '../../../components/Phone';
import HubHall from '../components/HubHall';
import Ticket from '../components/Ticket';
import { hall, look, sampleTicket } from '../look';
import { Say, clamp01, cue, sceneOf, useReelFrame, useSpringAt } from '../kit';

const ID = 'tickets';
const SCALE = 0.84;
const PHONE_TOP = 616;
const TICKET_W = 920;

// Row C, seats 7 and 8: Zone A in the snapshot's hall.
const SEATS = sampleTicket.seats.map(num => hall.seats.find(s => s.row === sampleTicket.row && s.num === num));
const ZONE = hall.zones[SEATS[0].zone].name;

function HubScreen({ frame }) {
  const tapOne = cue('tapOne');
  const tapTwo = cue('tapTwo');
  const book = cue('book');
  const picked = new Set();
  if (frame >= tapOne) picked.add(`${SEATS[0].r}-${SEATS[0].c}`);
  if (frame >= tapTwo) picked.add(`${SEATS[1].r}-${SEATS[1].c}`);
  const count = picked.size;
  const bar = interpolate(frame, [tapOne + 1, tapOne + 8], [0, 1], clamp01);
  const pressed = frame >= book && frame < book + 4;

  return (
    <div style={{ position: 'relative', flex: 1, background: look.fog, display: 'flex', flexDirection: 'column' }}>
      <div style={{ height: 78, background: '#fff', borderBottom: '1px solid rgba(0,0,0,0.06)', display: 'flex', alignItems: 'center', gap: 12, padding: '0 24px' }}>
        <Img src={staticFile('host/brand/ticketing-mark.png')} style={{ height: 36 }} />
        <span style={{ fontSize: 23, fontWeight: 800, color: look.charcoal, letterSpacing: -0.4 }}>
          Ticketing<span style={{ color: look.red }}> Hub</span>
        </span>
      </div>

      <div style={{ padding: '26px 22px 0' }}>
        <div style={{ fontSize: 40, fontWeight: 900, color: look.charcoal, letterSpacing: -1.2 }}>{sampleTicket.title}</div>
        <div style={{ fontSize: 19, fontWeight: 500, color: 'rgba(56,63,65,0.6)', marginTop: 6 }}>
          {sampleTicket.date} · {sampleTicket.time} · {sampleTicket.venue}
        </div>
      </div>

      <div style={{ margin: '22px 16px 0', background: '#fff', borderRadius: 22, boxShadow: '0 2px 6px rgba(0,0,0,0.05), 0 0 0 1px rgba(0,0,0,0.05)', overflow: 'hidden' }}>
        <div style={{ padding: '18px 20px 16px', borderBottom: '1px solid rgba(0,0,0,0.05)' }}>
          <div style={{ fontSize: 24, fontWeight: 800, color: look.charcoal }}>Choose your seats</div>
          <div style={{ fontSize: 16, color: 'rgba(56,63,65,0.55)', marginTop: 4, lineHeight: 1.35 }}>
            Live availability — pick your seats and book them here.
          </div>
        </div>
        <div style={{ padding: '18px 16px 14px' }}>
          <HubHall
            width={470}
            picked={picked}
            taps={[
              { r: SEATS[0].r, c: SEATS[0].c, t: frame - tapOne },
              { r: SEATS[1].r, c: SEATS[1].c, t: frame - tapTwo }
            ]}
          />
          <div style={{ display: 'flex', justifyContent: 'center', gap: 18, marginTop: 16 }}>
            {hall.zones.map(z => (
              <div key={z.name} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 16, fontWeight: 700, color: look.charcoal }}>
                <span style={{ width: 14, height: 14, borderRadius: 4, background: z.color }} />
                {z.name}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* The bar the hub shows once seats are picked. */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          padding: '18px 22px 40px',
          background: '#fff',
          boxShadow: '0 -10px 30px rgba(0,0,0,0.10)',
          transform: `translateY(${(1 - bar) * 100}%)`
        }}
      >
        <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
          {SEATS.slice(0, count).map(s => (
            <span key={s.num} style={{ borderRadius: 999, background: 'rgba(56,63,65,0.07)', padding: '6px 14px', fontSize: 17, fontWeight: 700, color: look.charcoal }}>
              {s.row}{s.num} ×
            </span>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 20, color: 'rgba(56,63,65,0.7)' }}>
            <b style={{ color: look.charcoal }}>{count} {count === 1 ? 'ticket' : 'tickets'}</b> · {ZONE}
          </span>
          <span
            style={{
              borderRadius: 999,
              background: pressed ? '#82161A' : look.red,
              color: '#fff',
              fontSize: 20,
              fontWeight: 700,
              padding: '13px 28px',
              transform: `scale(${pressed ? 0.94 : 1})`,
              boxShadow: pressed ? '0 0 0 8px rgba(164,30,34,0.18)' : 'none'
            }}
          >
            Book these
          </span>
        </div>
      </div>
    </div>
  );
}

export default function Tickets() {
  const frame = useReelFrame(ID);
  const enter = useSpringAt(ID, sceneOf(ID).start + 2);
  const out = cue('ticketOut');
  const fly = useSpringAt(ID, out, { damping: 16, stiffness: 150, mass: 0.8 });
  const flyBack = useSpringAt(ID, out + 4, { damping: 16, stiffness: 150, mass: 0.8 });
  const qr = interpolate(frame, [cue('qrDraw'), cue('qrDraw') + 16], [0, 1], clamp01);
  const shine = interpolate(frame, [cue('qrDraw') + 14, cue('qrDraw') + 34], [0, 1], clamp01);
  const away = interpolate(frame, [out - 2, out + 10], [0, 1], clamp01);

  // Once out, the tickets float rather than sit still for the second they hold.
  const drift = phase => Math.sin((frame - out) * 0.06 + phase);
  const ticketStyle = (p, dx, dy, rotate, phase) => ({
    position: 'absolute',
    left: (1080 - TICKET_W) / 2 + dx * p,
    top: 1040 - (TICKET_W * 0.4) / 2 + dy * p + (1 - p) * 60 + drift(phase) * 8 * p,
    opacity: interpolate(p, [0, 0.2], [0, 1], clamp01),
    transform: `scale(${interpolate(p, [0, 1], [0.22, 1])}) rotate(${interpolate(p, [0, 1], [0, rotate]) + drift(phase + 1.3) * 0.9 * p}deg)`,
    filter: 'drop-shadow(0 34px 50px rgba(0,0,0,0.55))'
  });

  return (
    <AbsoluteFill style={{ background: look.ink, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: 'radial-gradient(70% 40% at 50% 64%, rgba(164,30,34,0.32), rgba(164,30,34,0) 75%)' }} />

      <Say
        line="tickets"
        id={ID}
        style={{ left: 76, right: 76, top: 196 }}
        rows={[
          { n: 3, size: 94, color: look.white },
          { n: 1, size: 94, color: look.hot },
          { n: 4, size: 94, color: look.white },
          { n: 2, size: 94, color: look.hot }
        ]}
      />

      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: 1080,
          height: 1920,
          opacity: interpolate(away, [0, 1], [1, 0.22]),
          transform: `translateY(${away * 140 + (1 - enter) * 120}px) scale(${1 - away * 0.06})`,
          transformOrigin: '540px 1060px'
        }}
      >
        <div style={{ position: 'absolute', left: (1080 - 560 * SCALE) / 2, top: PHONE_TOP, transform: `scale(${SCALE})`, transformOrigin: '0 0' }}>
          <Phone x={0} y={0} enter={enter}>
            <HubScreen frame={frame} />
          </Phone>
        </div>
      </div>

      {frame >= out + 4 ? (
        <div style={ticketStyle(flyBack, 34, 46, 4, 2.2)}>
          <Ticket width={TICKET_W} qr={qr} seat={sampleTicket.seats[1]} section={ZONE} />
        </div>
      ) : null}
      {frame >= out ? (
        <div style={ticketStyle(fly, -10, -20, -3, 0)}>
          <Ticket width={TICKET_W} qr={qr} shine={shine} seat={sampleTicket.seats[0]} section={ZONE} />
        </div>
      ) : null}
    </AbsoluteFill>
  );
}

