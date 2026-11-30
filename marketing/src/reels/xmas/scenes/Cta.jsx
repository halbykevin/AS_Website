// The ask, then the season's greeting.
//
// The badges are Apple's and Google's own artwork (public/badges/, as in the
// 30-second reel), unmodified and the same height. Both sets of guidelines
// forbid recolouring, cropping or redrawing them, so they only fade in, each as
// its store is named. The app is "AS Company" on both stores, so that is what
// the card says to search for.
//
// The small print states the wheel's own rules: one spin per `cooldownHours`
// (from the wheel snapshot), signing in required (POST /api/spin needs a
// customer), and the campaign's dates.

import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile } from 'remotion';
import { campaign, wheel, xmas } from '../campaign';
import { Bauble, Ground, Lights, Snow } from '../decor';
import { Say, beatPulse, clamp01, cue, useReelFrame, useSpringAt } from '../kit';

const ID = 'cta';
const BADGE_HEIGHT = 112;

function Badge({ src, at, alt }) {
  const frame = useReelFrame(ID);
  return (
    <Img
      src={staticFile(src)}
      alt={alt}
      style={{ height: BADGE_HEIGHT, width: 'auto', display: 'block', opacity: interpolate(frame, [at - 2, at + 4], [0, 1], clamp01) }}
    />
  );
}

const spinRule = hours => (hours === 24 ? 'One spin a day' : `One spin every ${hours} hours`);

export default function Cta() {
  const frame = useReelFrame(ID);
  const iconAt = cue('ctaIcon');
  const icon = useSpringAt(ID, iconAt, { damping: 11, stiffness: 190, mass: 0.8 });
  const small = useSpringAt(ID, cue('badgeGoogle') + 8);
  const breath = 1 + 0.012 * Math.sin((frame - iconAt) * 0.11);
  const glow = beatPulse(frame, 30, 20);

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Ground glow="rgba(34,84,63,1)" at="50% 26%" />
      <AbsoluteFill style={{ background: `radial-gradient(50% 18% at 50% 20%, rgba(225,190,106,${0.22 + glow * 0.06}), rgba(225,190,106,0) 80%)` }} />
      <Snow seed="cta" count={70} />
      <Lights y={34} count={9} sag={40} />
      <Bauble x={96} top={-10} length={120} r={44} phase={0.3} />
      <Bauble x={990} top={-10} length={170} r={50} phase={2.1} color={xmas.redDeep} />

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 214,
          display: 'flex',
          justifyContent: 'center',
          opacity: interpolate(icon, [0, 0.3], [0, 1], clamp01),
          transform: `scale(${interpolate(icon, [0, 1], [0.45, 1]) * breath})`
        }}
      >
        <Img
          src={staticFile('brand/app-icon.png')}
          style={{ width: 230, height: 230, borderRadius: 54, boxShadow: '0 34px 80px rgba(0,0,0,0.5)' }}
        />
      </div>

      <Say
        line="cta"
        id={ID}
        style={{ left: 0, right: 0, top: 478, textAlign: 'center' }}
        rows={[
          { n: 1, size: 128, color: xmas.snow, align: 'center' },
          { n: 3, size: 112, color: xmas.gold, align: 'center' },
          { n: 7, size: 54, color: xmas.snow, align: 'center', weight: 800, gap: 16 }
        ]}
      />

      <div style={{ position: 'absolute', left: 0, right: 0, top: 866, display: 'flex', justifyContent: 'center', gap: 28 }}>
        <Badge src="badges/app-store.svg" alt="Download on the App Store" at={cue('badgeApple')} />
        <Badge src="badges/google-play.svg" alt="Get it on Google Play" at={cue('badgeGoogle')} />
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 1012,
          textAlign: 'center',
          fontSize: 54,
          fontWeight: 800,
          color: xmas.snow,
          letterSpacing: -0.8,
          opacity: interpolate(small, [0, 0.4], [0, 1], clamp01),
          transform: `translateY(${(1 - small) * 26}px)`
        }}
      >
        Search “AS Company”
      </div>

      <Say
        line="merry"
        id={ID}
        style={{ left: 0, right: 0, top: 1120, textAlign: 'center' }}
        rows={[{ n: 2, size: 108, color: xmas.gold, align: 'center', style: { textShadow: '0 0 40px rgba(225,190,106,0.45)' } }]}
      />

      <div
        style={{
          position: 'absolute',
          left: 90,
          right: 90,
          top: 1318,
          textAlign: 'center',
          opacity: interpolate(small, [0, 0.4], [0, 1], clamp01)
        }}
      >
        <div style={{ fontSize: 30, fontWeight: 700, color: 'rgba(251,247,240,0.86)', lineHeight: 1.35 }}>
          1–31 December {campaign.year} · {spinRule(wheel.cooldownHours)} · Sign-in required
        </div>
        <div style={{ fontSize: 21, fontWeight: 500, color: 'rgba(251,247,240,0.55)', lineHeight: 1.35, marginTop: 14 }}>
          App Store is a service mark of Apple Inc. Google Play and the Google Play logo are trademarks of Google LLC.
        </div>
      </div>
    </AbsoluteFill>
  );
}
