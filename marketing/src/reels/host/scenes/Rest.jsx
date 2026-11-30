// "You bring the show. We handle the rest."
//
// The show is the footage, and it is theirs. On "the rest" the room darkens
// and the list of what AS does lands, one item a beat-fraction apart. Every
// item on it is something the reel has just shown and the platform does: the
// stage on the hall plan, the seat map, online tickets, a QR code per ticket,
// scanning at the door.

import React from 'react';
import { AbsoluteFill, interpolate, spring, useVideoConfig } from 'remotion';
import Footage from '../components/Footage';
import { BAR, look } from '../look';
import { Say, clamp01, cue, useReelFrame } from '../kit';

const ID = 'rest';
const ITEMS = ['Stage & seat map', 'Online tickets', 'QR code entry', 'Door scanning'];
const SHADOW = { textShadow: '0 6px 28px rgba(0,0,0,0.75)' };

function Check({ at, label, index }) {
  const frame = useReelFrame(ID);
  const { fps } = useVideoConfig();
  const p = spring({ frame: frame - at, fps, config: { damping: 14, stiffness: 230, mass: 0.6 } });
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 28,
        marginTop: index ? 30 : 0,
        opacity: interpolate(p, [0, 0.3], [0, 1], clamp01),
        transform: `translateX(${(1 - p) * -60}px)`
      }}
    >
      <div
        style={{
          width: 76,
          height: 76,
          borderRadius: 38,
          background: look.red,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 10px 30px rgba(164,30,34,0.5)',
          transform: `scale(${interpolate(p, [0, 1], [0.4, 1])})`
        }}
      >
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none">
          <path d="M5 12.5l4.2 4.2L19 7" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div style={{ fontSize: 66, fontWeight: 800, letterSpacing: -1.8, color: look.white, ...SHADOW }}>{label}</div>
    </div>
  );
}

export default function Rest() {
  const frame = useReelFrame(ID);
  const restAt = cue('chips') - 4;
  const dark = interpolate(frame, [restAt - 6, restAt + 4], [0, 0.74], clamp01);
  const showOut = interpolate(frame, [restAt - 6, restAt - 2], [1, 0], clamp01);

  return (
    <AbsoluteFill style={{ background: look.ink }}>
      <Footage id="show" push={0.035} dim={dark} top={0.88} />

      <div style={{ opacity: showOut }}>
        <Say
          line="show"
          id={ID}
          style={{ left: 76, right: 76, top: 214 }}
          rows={[
            { n: 2, size: 150, color: look.white, style: SHADOW },
            { n: 2, size: 150, color: look.white, gap: 14, wordStyle: BAR }
          ]}
        />
      </div>
      <Say
        line="rest"
        id={ID}
        style={{ left: 76, right: 76, top: 214 }}
        rows={[
          { n: 2, size: 150, color: look.white, style: SHADOW },
          { n: 2, size: 150, color: look.white, gap: 14, wordStyle: BAR }
        ]}
      />

      <div style={{ position: 'absolute', left: 96, top: 700 }}>
        {ITEMS.map((label, i) => (
          <Check key={label} at={cue('chips') + i * 4} label={label} index={i} />
        ))}
      </div>
    </AbsoluteFill>
  );
}
