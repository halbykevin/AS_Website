// "Revealed on our Instagram." A gift's lid blows off on "revealed", a gold
// question mark rises out of it (still a mystery: the advert never says which
// items they are), and the handle lands on "Instagram".
//
// No Instagram logo or interface is drawn: the reel is already playing on
// Instagram, and the handle is all a viewer needs to follow.

import React from 'react';
import { AbsoluteFill, interpolate, random } from 'remotion';
import { campaign, xmas } from '../campaign';
import { Gift, Ground, Snow, Sparkle } from '../decor';
import { Rays, Say, clamp01, cue, useReelFrame, useSpringAt } from '../kit';

const ID = 'reveal';
const BOX = { x: 540, y: 1000, w: 500, h: 330 };

export default function Reveal() {
  const frame = useReelFrame(ID);
  const lidAt = cue('lidPop');
  const handleAt = cue('handle');

  const lid = useSpringAt(ID, lidAt, { damping: 14, stiffness: 120, mass: 0.9 });
  const rise = useSpringAt(ID, lidAt + 3, { damping: 11, stiffness: 170, mass: 0.8 });
  const pill = useSpringAt(ID, handleAt, { damping: 11, stiffness: 240, mass: 0.6 });
  const opened = frame >= lidAt;
  // A shiver before it opens: something in there wants out.
  const shiver = opened ? 0 : Math.sin(frame * 1.9) * interpolate(frame, [lidAt - 14, lidAt], [0, 5], clamp01);

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Ground glow="rgba(164,30,34,0.55)" at="50% 55%" />
      {opened ? <Rays color={xmas.gold} opacity={interpolate(lid, [0, 1], [0, 0.2])} count={20} speed={0.7} y="52%" /> : null}
      <Snow seed="reveal" count={55} />

      <Say
        line="insta"
        id={ID}
        style={{ left: 80, top: 196 }}
        rows={[
          { n: 2, size: 136, color: xmas.snow },
          { n: 2, size: 118, color: xmas.gold, gap: 4 }
        ]}
      />

      {/* The mystery item rises from the box, behind its front face. */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: interpolate(rise, [0, 1], [BOX.y + 40, BOX.y - 330]),
          textAlign: 'center',
          fontSize: 300,
          fontWeight: 900,
          color: xmas.gold,
          textShadow: '0 0 60px rgba(225,190,106,0.75)',
          opacity: opened ? interpolate(rise, [0, 0.2], [0, 1], clamp01) : 0,
          transform: `scale(${interpolate(rise, [0, 1], [0.4, 1])}) rotate(${Math.sin(frame * 0.12) * 4}deg)`
        }}
      >
        ?
      </div>

      <div style={{ position: 'absolute', inset: 0, transform: `translateX(${shiver}px)` }}>
        <Gift
          {...BOX}
          box={xmas.red}
          ribbon={xmas.gold}
          lift={opened ? interpolate(lid, [0, 1], [0, 760]) : 0}
          tilt={opened ? interpolate(lid, [0, 1], [0, -34]) : 0}
          lidOpacity={opened ? interpolate(lid, [0.6, 1], [1, 0], clamp01) : 1}
        />
      </div>

      {opened
        ? Array.from({ length: 14 }, (_, i) => {
            const t = frame - lidAt - i * 1.5;
            if (t < 0) return null;
            const x = BOX.x + (random(`sx${i}`) - 0.5) * BOX.w * 1.3;
            const y = BOX.y - 40 - t * (7 + random(`sv${i}`) * 9);
            return (
              <Sparkle
                key={i}
                x={x}
                y={y}
                size={26 + random(`ss${i}`) * 40}
                rotate={t * 6}
                opacity={interpolate(t, [0, 4, 22, 32], [0, 1, 1, 0], clamp01)}
                color={i % 3 ? xmas.gold : xmas.snow}
              />
            );
          })
        : null}

      {frame >= handleAt ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 1370,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 18,
            opacity: interpolate(pill, [0, 0.3], [0, 1], clamp01),
            transform: `translateY(${(1 - pill) * 40}px) scale(${interpolate(pill, [0, 1], [0.7, 1])})`
          }}
        >
          <div
            style={{
              padding: '14px 46px 20px',
              borderRadius: 999,
              background: xmas.snow,
              color: xmas.red,
              fontSize: 76,
              fontWeight: 900,
              letterSpacing: -2,
              boxShadow: '0 24px 60px rgba(0,0,0,0.45)'
            }}
          >
            {campaign.instagram}
          </div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
}
