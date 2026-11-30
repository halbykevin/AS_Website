// "and scan every guest in at the door."
//
// The door scanner (www.as.com.lb/door, src/door/Door.jsx) as a door phone
// shows it: the event, Online, the "N / M in" count with its bar, the camera
// square with its frame. The ticket's QR comes into the frame, and on "guest"
// the whole screen answers ADMIT in the scanner's own green with the seat as
// the door states it ("Row C · Seat 7"). Then the count runs to the hall's
// real total: every guest in.

import React from 'react';
import { AbsoluteFill, Easing, interpolate } from 'remotion';
import Phone, { STATUS_BAR } from '../../../components/Phone';
import Ticket from '../components/Ticket';
import { hall, look, sampleTicket } from '../look';
import { Say, clamp01, cue, sceneOf, useReelFrame, useSpringAt } from '../kit';

const ID = 'door';
const SCALE = 0.84;
const TOTAL_SEATS = hall.seats.length;
const BEFORE = Math.round(TOTAL_SEATS * 0.71);
const SEAT = hall.seats.find(s => s.row === sampleTicket.row && s.num === sampleTicket.seats[0]);
const ZONE = hall.zones[SEAT.zone].name;

function admittedAt(frame) {
  const admit = cue('admit');
  const full = cue('fullHouse');
  if (frame < admit) return BEFORE;
  const rush = interpolate(frame, [admit + 36, full], [0, 1], { ...clamp01, easing: Easing.inOut(Easing.cubic) });
  return Math.round(BEFORE + 1 + rush * (TOTAL_SEATS - BEFORE - 1));
}

function Camera({ frame }) {
  const admit = cue('admit');
  // The ticket arrives in the frame, hand-held, and holds still to be read.
  const arrive = interpolate(frame, [sceneOf(ID).start + 4, admit - 4], [1, 0], { ...clamp01, easing: Easing.out(Easing.cubic) });
  const sway = Math.sin(frame * 0.23) * 4 * (0.4 + arrive);
  const read = frame >= admit - 3 && frame < admit + 3;
  // Once the count starts to rush, ticket after ticket passes through.
  const rushing = frame > admit + 36 && frame < cue('fullHouse');
  const pass = rushing ? ((frame - admit - 36) * 46) % 520 : 0;
  return (
    <div style={{ position: 'relative', width: 482, height: 482, borderRadius: 36, overflow: 'hidden', background: '#000', boxShadow: '0 0 0 1px rgba(255,255,255,0.1)' }}>
      <div
        style={{
          position: 'absolute',
          // Ticket.jsx's stub QR sits at 158.5..189.5 mm of 200, 11..42 of 80.
          left: 241 - (174 / 200) * 1180 + arrive * 260 - pass + sway,
          top: 241 - (26.5 / 80) * 472 + arrive * 120 + sway * 0.6,
          transform: `rotate(${-6 + arrive * 14 + sway * 0.3}deg)`,
          filter: `brightness(0.92) blur(${rushing ? 1.5 : arrive * 3}px)`
        }}
      >
        <Ticket width={1180} />
      </div>
      <div
        style={{
          position: 'absolute',
          inset: '18%',
          borderRadius: 30,
          border: `5px solid ${read ? '#34D399' : 'rgba(255,255,255,0.7)'}`,
          boxShadow: '0 0 0 999px rgba(0,0,0,0.35)'
        }}
      />
    </div>
  );
}

function DoorScreen({ frame }) {
  const admit = cue('admit');
  const n = admittedAt(frame);
  const pct = Math.round((n / TOTAL_SEATS) * 100);
  const result = interpolate(frame, [admit, admit + 3, admit + 26, admit + 32], [0, 1, 1, 0], clamp01);

  return (
    <div style={{ position: 'relative', flex: 1, background: look.ink, color: '#fff', padding: '18px 26px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: '0.25em', color: 'rgba(255,255,255,0.4)' }}>DOOR · GATE 1</div>
          <div style={{ fontSize: 30, fontWeight: 800, marginTop: 4 }}>{sampleTicket.title}</div>
          <div style={{ fontSize: 16, color: 'rgba(255,255,255,0.5)', marginTop: 2 }}>
            {sampleTicket.date} · {sampleTicket.time} · {sampleTicket.venue}
          </div>
        </div>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, borderRadius: 999, padding: '6px 14px', background: 'rgba(16,185,129,0.15)', color: '#6EE7B7', fontSize: 15, fontWeight: 700 }}>
          <span style={{ width: 10, height: 10, borderRadius: 5, background: '#34D399' }} />
          Online
        </span>
      </div>

      <div style={{ marginTop: 22, borderRadius: 24, background: 'rgba(255,255,255,0.05)', padding: 22 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 60, fontWeight: 800 }}>
            {n}
            <span style={{ fontSize: 30, fontWeight: 700, color: 'rgba(255,255,255,0.4)' }}> / {TOTAL_SEATS}</span>
          </div>
          <div style={{ fontSize: 19, fontWeight: 600, color: 'rgba(255,255,255,0.5)' }}>in · {pct}%</div>
        </div>
        <div style={{ marginTop: 14, height: 10, borderRadius: 5, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
          <div style={{ width: `${pct}%`, height: '100%', borderRadius: 5, background: '#10B981' }} />
        </div>
      </div>

      <div style={{ marginTop: 22 }}>
        <Camera frame={frame} />
      </div>

      {/* The whole screen answers, readable at arm's length in a dark doorway. */}
      {result > 0 ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: -STATUS_BAR,
            bottom: 0,
            background: look.admit,
            opacity: result,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            transform: `scale(${0.97 + 0.03 * result})`
          }}
        >
          <div style={{ fontSize: 96, lineHeight: 1 }}>✓</div>
          <div style={{ fontSize: 80, fontWeight: 900, letterSpacing: -2, marginTop: 14 }}>ADMIT</div>
          <div style={{ fontSize: 44, fontWeight: 800, marginTop: 30 }}>
            Row {SEAT.row} · Seat {SEAT.num}
          </div>
          <div style={{ fontSize: 24, fontWeight: 600, opacity: 0.8, marginTop: 6 }}>{ZONE}</div>
          <div style={{ fontSize: 34, fontWeight: 700, marginTop: 22 }}>{sampleTicket.holder}</div>
          <div style={{ marginTop: 36, borderRadius: 999, background: 'rgba(0,0,0,0.25)', padding: '10px 26px', fontSize: 19, fontWeight: 600 }}>Undo</div>
        </div>
      ) : null}
    </div>
  );
}

export default function Door() {
  const frame = useReelFrame(ID);
  const enter = useSpringAt(ID, sceneOf(ID).start + 2);
  const full = frame >= cue('fullHouse');
  const glow = full ? interpolate(frame, [cue('fullHouse'), cue('fullHouse') + 10], [0, 1], clamp01) : 0;

  return (
    <AbsoluteFill style={{ background: look.ink, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(60% 36% at 50% 66%, rgba(5,150,105,${0.1 + glow * 0.22}), rgba(5,150,105,0) 75%)` }} />

      <Say
        line="door"
        id={ID}
        style={{ left: 76, right: 76, top: 196 }}
        rows={[
          { n: 3, size: 100, color: look.white },
          { n: 2, size: 100, color: look.hot },
          { n: 3, size: 100, color: look.white }
        ]}
      />

      <div style={{ position: 'absolute', left: (1080 - 560 * SCALE) / 2, top: 548 + (1 - enter) * 120, transform: `scale(${SCALE})`, transformOrigin: '0 0' }}>
        <Phone x={0} y={0} enter={enter} background={look.ink} statusTint="#fff">
          <DoorScreen frame={frame} />
        </Phone>
      </div>
    </AbsoluteFill>
  );
}
