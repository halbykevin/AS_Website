// "Plus every event worth going to": real listings slap down as tickets.
//
// Drawn from the facts (what, when, where). Poster artwork is the promoter's and
// carries partner logos, and the reel names no ticketing partner, so neither
// appears. The line comes from the App Store listing's own description.

import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import { brand } from '../../../brand';
import { events } from '../../../lib/catalogue';
import { CUES, Say, clamp01, useReelFrame, useSpringAt } from '../kit';

const ID = 'events';
const STUBS = [brand.red, brand.amber, '#1D4ED8', brand.white];

const findEvent = (pattern, fallback) => events.find(e => pattern.test(e.title)) || events[fallback];

const part = (iso, options) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });

function Ticket({ event, at, top, tilt, stub, ink }) {
  const slam = useSpringAt(ID, at, { damping: 13, stiffness: 300, mass: 0.6 });
  const frame = useReelFrame(ID);
  if (frame < at - 1) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: 72,
        top,
        width: 846,
        height: 262,
        display: 'flex',
        borderRadius: 34,
        overflow: 'hidden',
        background: brand.white,
        boxShadow: '0 30px 60px rgba(0,0,0,0.55)',
        opacity: interpolate(slam, [0, 0.2], [0, 1], clamp01),
        transform: `rotate(${tilt}deg) scale(${interpolate(slam, [0, 1], [1.5, 1])})`
      }}
    >
      <div
        style={{
          width: 188,
          background: stub,
          color: ink,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0
        }}
      >
        <div style={{ fontSize: 96, lineHeight: 1, fontWeight: 900, letterSpacing: -4 }}>{part(event.date, { day: 'numeric' })}</div>
        <div style={{ marginTop: 4, fontSize: 40, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase' }}>
          {part(event.date, { month: 'short' })}
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0, padding: '24px 28px 0 36px', borderLeft: '6px dashed rgba(21,24,26,0.18)' }}>
        <span
          style={{
            display: 'inline-block',
            padding: '5px 16px',
            borderRadius: 999,
            background: brand.blush,
            color: brand.redDark,
            fontSize: 26,
            fontWeight: 800
          }}
        >
          {event.category}
        </span>
        <div
          style={{
            marginTop: 10,
            fontSize: 50,
            lineHeight: 1.06,
            fontWeight: 900,
            letterSpacing: -1.6,
            color: brand.ink,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis'
          }}
        >
          {event.display || event.title}
        </div>
        <div style={{ marginTop: 10, fontSize: 34, fontWeight: 700, color: 'rgba(21,24,26,0.6)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {event.where}
        </div>
      </div>
    </div>
  );
}

export default function Events() {
  // Names as a poster would set them. The listings carry tour names and team
  // codes, and the sync keeps venues as each source typed them. In date order.
  const list = [
    { ...findEvent(/ragheb alama/i, 0), display: 'Ragheb Alama', where: 'Congress Arena, Zouk Mosbeh' },
    { ...findEvent(/sammy obeid/i, 2), display: 'Sammy Obeid', where: 'awk.word comedy club, Beirut' },
    { ...findEvent(/lebanon \(lbn\)/i, 1), display: 'Lebanon vs Japan', where: 'Stade Nouhad Naufal' }
  ];
  const layout = [
    { top: 640, tilt: -3 },
    { top: 912, tilt: 2.2 },
    { top: 1184, tilt: -1.6 }
  ];

  return (
    <AbsoluteFill style={{ background: brand.ink, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(90% 46% at 50% 58%, rgba(164,30,34,0.62), rgba(164,30,34,0) 76%)` }} />

      <Say
        line="events"
        id={ID}
        style={{ left: 76, top: 180 }}
        rows={[
          { n: 3, size: 114, color: brand.white },
          { n: 3, size: 114, color: brand.amber, gap: 4 }
        ]}
      />

      {list.map((event, i) => (
        <Ticket
          key={event.title}
          event={event}
          at={CUES.eventCards[i]}
          top={layout[i].top}
          tilt={layout[i].tilt}
          stub={STUBS[i]}
          ink={i === 1 ? brand.ink : brand.white}
        />
      ))}
    </AbsoluteFill>
  );
}
