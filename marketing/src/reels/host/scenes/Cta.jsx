// "Host your event with AS. Talk to us on WhatsApp."
//
// The hub's lockup (mark + "Ticketing Hub", as its header sets it), the ask,
// and the number: Site Settings' reservations WhatsApp, the one the hub's
// Reserve buttons open, from the src/data/host.json snapshot (refresh it with
// `node scripts/host/snapshot.mjs`). WhatsApp is named in words and the bubble
// is a plain one, not their mark, as in the 30-second reel.

import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile } from 'remotion';
import Footage from '../components/Footage';
import { hubHost, look, phoneNumber } from '../look';
import { Say, beatPulse, clamp01, cue, useReelFrame, useSpringAt } from '../kit';

const ID = 'cta';

function Bubble({ size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path
        d="M12 3.2c-4.9 0-8.8 3.6-8.8 8.1 0 1.9.7 3.6 1.9 5L4.3 20.8l4.4-1.6c1 .4 2.1.6 3.3.6 4.9 0 8.8-3.6 8.8-8.1S16.9 3.2 12 3.2z"
        fill={look.ink}
      />
    </svg>
  );
}

export default function Cta() {
  const frame = useReelFrame(ID);
  const mark = useSpringAt(ID, cue('ctaMark'), { damping: 13, stiffness: 200, mass: 0.7 });
  const pill = useSpringAt(ID, cue('whatsapp'), { damping: 11, stiffness: 240, mass: 0.7 });
  const host = useSpringAt(ID, cue('whatsapp') + 8);
  const glow = beatPulse(frame, 30, 20);

  return (
    <AbsoluteFill style={{ background: look.ink, overflow: 'hidden' }}>
      <Footage id="crowd" push={0.02} blur={18} dim={0.5} top={0.6} />
      <AbsoluteFill style={{ background: `radial-gradient(60% 30% at 50% 48%, rgba(164,30,34,${0.3 + glow * 0.08}), rgba(164,30,34,0) 78%)` }} />

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 300,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 22,
          opacity: interpolate(mark, [0, 0.3], [0, 1], clamp01),
          transform: `scale(${interpolate(mark, [0, 1], [0.7, 1])})`
        }}
      >
        <Img src={staticFile('host/brand/ticketing-mark.png')} style={{ height: 116, filter: 'drop-shadow(0 16px 30px rgba(0,0,0,0.5))' }} />
        <span style={{ fontSize: 66, fontWeight: 900, letterSpacing: -2, color: look.white }}>
          Ticketing<span style={{ color: look.hot }}> Hub</span>
        </span>
      </div>

      <Say
        line="cta"
        id={ID}
        style={{ left: 0, right: 0, top: 520, textAlign: 'center' }}
        rows={[
          { n: 3, size: 122, color: look.white, align: 'center' },
          { n: 2, size: 122, color: look.hot, align: 'center' }
        ]}
      />
      <Say
        line="whatsapp"
        id={ID}
        style={{ left: 0, right: 0, top: 812, textAlign: 'center' }}
        rows={[{ n: 5, size: 60, color: look.white, align: 'center', weight: 800 }]}
      />

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 930,
          display: 'flex',
          justifyContent: 'center',
          opacity: interpolate(pill, [0, 0.25], [0, 1], clamp01),
          transform: `scale(${interpolate(pill, [0, 1], [0.6, 1])})`
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 22,
            borderRadius: 999,
            background: look.whatsapp,
            padding: '24px 46px 24px 34px',
            boxShadow: `0 20px 50px rgba(37,211,102,${0.28 + glow * 0.1})`
          }}
        >
          <Bubble size={70} />
          <span style={{ fontSize: 70, fontWeight: 900, letterSpacing: -1.5, color: look.ink }}>{phoneNumber()}</span>
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 1116,
          textAlign: 'center',
          fontSize: 48,
          fontWeight: 800,
          letterSpacing: -0.8,
          color: 'rgba(255,255,255,0.86)',
          opacity: interpolate(host, [0, 0.4], [0, 1], clamp01),
          transform: `translateY(${(1 - host) * 20}px)`
        }}
      >
        {hubHost}
      </div>
    </AbsoluteFill>
  );
}
