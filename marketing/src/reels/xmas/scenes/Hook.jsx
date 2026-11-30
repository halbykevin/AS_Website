// 0:00 — the hook. A tear-off December calendar is already racing from 1 to 31 on
// frame 0, because motion is what stops a thumb. It lands on 31 as the second
// "thirty-one" is spoken, and six gifts pop out around it on "items".
//
// The date follows a cubic ease-out from `flipFrom` to `flipLand`, which
// scripts/xmas/music.py repeats exactly to put a flap on every change of day.

import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { campaign, xmas } from '../campaign';
import { Bauble, Gift, Ground, Lights, Snow } from '../decor';
import { Rays, Say, clamp01, cue, useReelFrame, useSpringAt } from '../kit';

const ID = 'hook';

export const dayAt = (frame, from, land) => {
  const p = Math.min(1, Math.max(0, (frame - from) / (land - from)));
  const eased = 1 - (1 - p) ** 3;
  return { day: campaign.firstDay + Math.floor((campaign.lastDay - campaign.firstDay) * eased + 1e-9), eased };
};

// Around the calendar, clear of the headline and of the reel's bottom overlay.
const GIFTS = [
  { x: 168, y: 1150, w: 170, h: 130, box: xmas.red, ribbon: xmas.gold, tilt: -8 },
  { x: 910, y: 1140, w: 160, h: 125, box: xmas.gold, ribbon: xmas.red, tilt: 7 },
  { x: 300, y: 1330, w: 150, h: 110, box: xmas.snow, ribbon: xmas.red, tilt: 4 },
  { x: 780, y: 1330, w: 175, h: 120, box: xmas.redDeep, ribbon: xmas.gold, tilt: -5 },
  { x: 120, y: 900, w: 120, h: 95, box: xmas.greenLight, ribbon: xmas.gold, tilt: 10 },
  { x: 960, y: 880, w: 120, h: 95, box: xmas.red, ribbon: xmas.snow, tilt: -10 }
];

function Calendar({ frame }) {
  const from = cue('flipFrom');
  const land = cue('flipLand');
  const { day } = dayAt(frame, from, land);
  const prev = dayAt(frame - 1, from, land).day;
  // Each new day drops in from above; while they come faster than a frame
  // apart, the number simply changes.
  const changed = day !== prev && frame > from;
  const drop = changed ? -34 : 0;
  const stamp = useSpringAt(ID, land, { damping: 9, stiffness: 260, mass: 0.6 });
  const pop = frame >= land ? interpolate(stamp, [0, 1], [1.14, 1]) : 1;

  return (
    <div
      style={{
        position: 'absolute',
        left: 280,
        top: 600,
        width: 520,
        height: 560,
        transform: `scale(${pop}) rotate(-2deg)`,
        transformOrigin: '50% 60%'
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 44,
          background: xmas.snow,
          overflow: 'hidden',
          boxShadow: '0 50px 110px rgba(0,0,0,0.5)'
        }}
      >
        <div
          style={{
            height: 148,
            background: xmas.red,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            paddingTop: 22
          }}
        >
          <div style={{ fontSize: 66, fontWeight: 900, letterSpacing: 6, color: xmas.snow }}>DECEMBER</div>
        </div>
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 148,
            bottom: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 330,
            fontWeight: 900,
            letterSpacing: -16,
            color: frame >= land ? xmas.red : xmas.ink,
            transform: `translateY(${drop}px)`
          }}
        >
          {day}
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 34, textAlign: 'center', fontSize: 34, fontWeight: 800, color: xmas.goldDeep, letterSpacing: 4 }}>
          {campaign.year}
        </div>
      </div>
      {/* Binder rings */}
      {[150, 370].map(x => (
        <div
          key={x}
          style={{ position: 'absolute', left: x - 14, top: -34, width: 28, height: 78, borderRadius: 14, background: '#2B2B2B', boxShadow: 'inset 0 3px 0 rgba(255,255,255,0.25)' }}
        />
      ))}
    </div>
  );
}

function PoppingGift({ gift, at }) {
  const p = useSpringAt(ID, at, { damping: 10, stiffness: 230, mass: 0.6 });
  const frame = useReelFrame(ID);
  if (frame < at) return null;
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        transform: `scale(${p})`,
        transformOrigin: `${gift.x}px ${gift.y + gift.h / 2}px`
      }}
    >
      <div style={{ position: 'absolute', inset: 0, transform: `rotate(${gift.tilt}deg)`, transformOrigin: `${gift.x}px ${gift.y}px` }}>
        <Gift {...gift} tilt={0} />
      </div>
    </div>
  );
}

export default function Hook() {
  const frame = useReelFrame(ID);
  const local = useCurrentFrame();
  const land = cue('flipLand');
  const gifts = cue('gifts');
  const rays = interpolate(frame, [land, land + 8], [0, 0.18], clamp01);
  const flash = frame < land ? 0 : interpolate(frame, [land, land + 6], [0.35, 0], clamp01);

  return (
    <AbsoluteFill>
      <Ground at="50% 48%" />
      {rays > 0 ? <Rays color={xmas.gold} opacity={rays} count={18} speed={0.6} y="46%" /> : null}
      <Snow seed="hook" count={60} />
      <Lights y={34} count={9} sag={40} />
      <Bauble x={1000} top={-10} length={150 + Math.sin(local * 0.05) * 4} r={46} phase={1.2} />

      <Say
        line="hook"
        id={ID}
        style={{ left: 80, top: 196 }}
        rows={[
          { n: 2, size: 156, color: xmas.snow },
          { n: 2, size: 156, color: xmas.gold, gap: 4 }
        ]}
      />

      {GIFTS.map((gift, i) => (
        <PoppingGift key={i} gift={gift} at={gifts + i * 3} />
      ))}
      <Calendar frame={frame} />

      <AbsoluteFill style={{ background: xmas.snow, opacity: flash, pointerEvents: 'none' }} />
    </AbsoluteFill>
  );
}
