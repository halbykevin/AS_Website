// The ask: both listings have been live since 2026-10-12.
//
// The badges are Apple's and Google's own artwork, unmodified, at the same height.
// Both sets of guidelines forbid recolouring, cropping or redrawing them, so they
// only fade in: no scale, bounce or tilt, which is why they don't use the spring
// everything else in the reel arrives on. Each one appears as its store is named.
//
// The app's name on both stores is "AS Company", so that is what the card tells
// a viewer to search for, even though the line says "the AS app".

import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile } from 'remotion';
import { brand } from '../../../brand';
import { CUES, Say, beatPulse, clamp01, spokenAt, useReelFrame, useSpringAt } from '../kit';

const ID = 'cta';
const BADGE_HEIGHT = 150;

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

export default function Cta() {
  const frame = useReelFrame(ID);
  const icon = useSpringAt(ID, CUES.ctaIcon, { damping: 11, stiffness: 190, mass: 0.8 });
  const search = useSpringAt(ID, spokenAt('cta', 11) + 10);

  // The icon keeps a slow breath going so the held final frames aren't dead.
  const breath = 1 + 0.012 * Math.sin((frame - CUES.ctaIcon) * 0.11);
  const glow = beatPulse(frame, 30, 20);

  return (
    <AbsoluteFill style={{ background: brand.red, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(84% 44% at 50% 30%, ${brand.redLight}, rgba(197,58,63,0) 78%)` }} />

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 210,
          display: 'flex',
          justifyContent: 'center',
          opacity: interpolate(icon, [0, 0.3], [0, 1], clamp01),
          transform: `scale(${interpolate(icon, [0, 1], [0.45, 1]) * breath})`
        }}
      >
        <Img
          src={staticFile('brand/app-icon.png')}
          style={{
            width: 280,
            height: 280,
            borderRadius: 64,
            boxShadow: `0 40px 90px rgba(60,6,8,${0.5 + glow * 0.14})`
          }}
        />
      </div>

      <Say
        line="cta"
        id={ID}
        style={{ left: 0, right: 0, top: 524, textAlign: 'center' }}
        rows={[
          { n: 3, size: 146, color: brand.white, align: 'center' },
          { n: 3, size: 92, color: brand.amber, align: 'center', gap: 10 }
        ]}
      />

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 824,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 30
        }}
      >
        <Badge src="badges/app-store.svg" alt="Download on the App Store" at={spokenAt('cta', 7)} />
        <Badge src="badges/google-play.svg" alt="Get it on Google Play" at={spokenAt('cta', 10)} />
      </div>

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 1192,
          textAlign: 'center',
          fontSize: 60,
          fontWeight: 800,
          color: brand.white,
          letterSpacing: -0.8,
          opacity: interpolate(search, [0, 0.4], [0, 1], clamp01),
          transform: `translateY(${(1 - search) * 26}px)`
        }}
      >
        Search “AS Company”
      </div>

      <div
        style={{
          position: 'absolute',
          left: 80,
          right: 80,
          top: 1300,
          textAlign: 'center',
          fontSize: 22,
          fontWeight: 500,
          lineHeight: 1.35,
          color: 'rgba(255,255,255,0.62)',
          opacity: interpolate(search, [0, 0.4], [0, 1], clamp01)
        }}
      >
        App Store is a service mark of Apple Inc. Google Play and the Google Play logo are trademarks of Google LLC.
      </div>
    </AbsoluteFill>
  );
}
