// "Now, AS Company hosts your event."
//
// The footage stops dead and the brand takes the frame: the AS Ticketing mark
// (the ticketing hub's own artwork, as_ticketing/public) stamps down on
// "hosts", with "Ticketing Hub" set beside it as the hub's header does, in
// live type rather than the stacked lockup, whose wordmark is drawn for a
// white card.

import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile } from 'remotion';
import { look } from '../look';
import { Rays, Say, beatPulse, clamp01, cue, useReelFrame, useSpringAt } from '../kit';

const ID = 'host';

export default function Host() {
  const frame = useReelFrame(ID);
  const at = cue('hostMark');
  const stamp = useSpringAt(ID, at, { damping: 12, stiffness: 260, mass: 0.7 });
  const words = useSpringAt(ID, at + 7);
  const ring = Math.max(0, frame - at);
  const glow = beatPulse(frame, 30, 18);

  return (
    <AbsoluteFill style={{ background: look.ink, overflow: 'hidden' }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(60% 34% at 50% 58%, rgba(164,30,34,${0.42 + glow * 0.1}), rgba(164,30,34,0) 78%)`
        }}
      />
      <div style={{ position: 'absolute', inset: 0, opacity: interpolate(stamp, [0, 1], [0, 1], clamp01) }}>
        <Rays color="rgba(224,70,76,0.7)" opacity={0.12} count={18} speed={0.35} y="56%" />
      </div>

      <Say
        line="host"
        id={ID}
        style={{ left: 76, right: 76, top: 214 }}
        rows={[
          { n: 1, size: 120, color: look.hot },
          { n: 2, size: 150, color: look.white },
          { n: 1, size: 120, color: look.white },
          { n: 2, size: 120, color: look.white }
        ]}
      />

      {/* The shockwave the stamp leaves. */}
      {ring > 0 && ring < 22 ? (
        <div
          style={{
            position: 'absolute',
            left: 540 - (80 + ring * 30),
            top: 1040 - (80 + ring * 30),
            width: 2 * (80 + ring * 30),
            height: 2 * (80 + ring * 30),
            borderRadius: '50%',
            border: `${Math.max(2, 14 - ring * 0.6)}px solid rgba(224,70,76,${0.6 * (1 - ring / 22)})`
          }}
        />
      ) : null}

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 900,
          display: 'flex',
          justifyContent: 'center',
          opacity: interpolate(stamp, [0, 0.25], [0, 1], clamp01),
          transform: `scale(${interpolate(stamp, [0, 1], [2.1, 1])}) rotate(${interpolate(stamp, [0, 1], [-11, -3])}deg)`
        }}
      >
        <Img src={staticFile('host/brand/ticketing-mark.png')} style={{ width: 600, filter: 'drop-shadow(0 30px 60px rgba(0,0,0,0.55))' }} />
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 1222,
          textAlign: 'center',
          fontSize: 70,
          fontWeight: 900,
          letterSpacing: -2,
          color: look.white,
          opacity: interpolate(words, [0, 0.4], [0, 1], clamp01),
          transform: `translateY(${(1 - words) * 30}px)`
        }}
      >
        Ticketing<span style={{ color: look.hot }}> Hub</span>
      </div>
    </AbsoluteFill>
  );
}
