// "or a discount on the item of the day." The day's gift, still wrapped, with a
// tag swinging in on "discount".
//
// The tag's figure is the biggest percentage on the wheel (`topPercent`), said as
// "up to", so the advert never promises more than a slice pays. A wheel voucher
// comes off the whole order (see Daily Spin in the root CLAUDE.md), which covers
// the day's item; nothing here claims it is restricted to it.

import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import { topPercent, xmas } from '../campaign';
import { Gift, Snow, Sparkle } from '../decor';
import { Say, beatPulse, clamp01, cue, useReelFrame, useSpringAt } from '../kit';

const ID = 'discount';
const PIVOT = { x: 540, y: 536 };

function Tag({ frame, at }) {
  const drop = useSpringAt(ID, at, { damping: 12, stiffness: 200, mass: 0.7 });
  if (frame < at) return null;
  const t = (frame - at) / 30;
  // A pendulum that settles: big swing in, smaller each way.
  const swing = 24 * Math.exp(-t * 2.3) * Math.cos(t * 7.5);
  return (
    <div
      style={{
        position: 'absolute',
        left: PIVOT.x - 260,
        top: PIVOT.y,
        width: 520,
        height: 520,
        transformOrigin: '260px 0px',
        transform: `translateY(${(1 - drop) * -700}px) rotate(${swing}deg)`
      }}
    >
      <svg width={520} height={120} style={{ position: 'absolute', left: 0, top: 0 }}>
        <line x1={260} y1={0} x2={260} y2={112} stroke={xmas.gold} strokeWidth={5} />
      </svg>
      <div
        style={{
          position: 'absolute',
          left: 40,
          top: 100,
          width: 440,
          height: 360,
          background: xmas.snow,
          clipPath: 'polygon(50% 0, 100% 22%, 100% 100%, 0 100%, 0 22%)',
          borderRadius: 24,
          boxShadow: '0 30px 60px rgba(0,0,0,0.45)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          paddingTop: 60
        }}
      >
        <div style={{ position: 'absolute', left: 202, top: 30, width: 36, height: 36, borderRadius: '50%', background: xmas.red }} />
        <div style={{ fontSize: 50, fontWeight: 900, letterSpacing: 3, color: xmas.ink }}>UP TO</div>
        <div style={{ fontSize: 158, lineHeight: 0.95, fontWeight: 900, letterSpacing: -8, color: xmas.red }}>{topPercent}%</div>
        <div style={{ fontSize: 64, fontWeight: 900, letterSpacing: 2, color: xmas.red }}>OFF</div>
      </div>
    </div>
  );
}

export default function Discount() {
  const frame = useReelFrame(ID);
  const at = cue('tagSwing');
  const glow = beatPulse(frame, 30, 22);

  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: `radial-gradient(85% 50% at 50% 62%, ${xmas.redLight}, rgba(197,58,63,0) 76%), ${xmas.red}` }}>
      <Snow seed="discount" count={55} />

      <Say
        line="discount"
        id={ID}
        style={{ left: 80, top: 190 }}
        rows={[
          { n: 3, size: 124, color: xmas.snow },
          { n: 3, size: 96, color: xmas.gold, gap: 6 },
          { n: 3, size: 96, color: xmas.gold }
        ]}
      />

      {/* The day's item, wrapped: which one is Instagram's to say. */}
      <div style={{ position: 'absolute', inset: 0, filter: `drop-shadow(0 30px 50px rgba(60,6,8,${0.5 + glow * 0.1}))` }}>
        <Gift x={540} y={1230} w={460} h={290} box={xmas.green} ribbon={xmas.gold} />
      </div>
      {[[250, 1180, 0], [830, 1160, 8], [880, 1420, 16]].map(([x, y, delay], i) => {
        const t = frame - at - delay;
        return (
          <Sparkle
            key={i}
            x={x}
            y={y}
            size={54}
            rotate={t * 5}
            opacity={interpolate(t, [0, 5, 20, 30], [0, 1, 1, 0], clamp01)}
            color={xmas.gold}
          />
        );
      })}

      <Tag frame={frame} at={at} />
    </AbsoluteFill>
  );
}
