// "On the spot": the prize from the wheel lands as a voucher.
//
// True to the app: POST /api/spin mints the voucher in the same transaction that
// draws the prize, before the wheel has finished animating. "Your reward code"
// and "saved to your account" are the app's wording (mobile/app/spin.jsx). The
// code is the real SPIN- format, and an unredeemable sample, because vouchers are
// bound to the account that won them.

import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import { brand } from '../../../brand';
import Icon from '../../../components/Icon';
import { CUES, Rays, Say, WHEEL, clamp01, useReelFrame, useSpringAt } from '../kit';

const ID = 'spot';

function Notch({ top }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: 244,
        top,
        width: 44,
        height: 44,
        borderRadius: 22,
        background: brand.amber
      }}
    />
  );
}

export default function Spot() {
  const frame = useReelFrame(ID);
  const ticket = useSpringAt(ID, CUES.spotTicket, { damping: 12, stiffness: 170, mass: 0.8 });
  const stamp = useSpringAt(ID, CUES.spotStamp, { damping: 10, stiffness: 300, mass: 0.6 });

  const hit = frame - CUES.spotTicket;
  const shake = hit >= 6 && hit < 16 ? Math.sin(hit * 2.6) * (16 - hit) * 0.9 : 0;

  return (
    <AbsoluteFill style={{ background: brand.amber, overflow: 'hidden' }}>
      <Rays color={brand.white} opacity={0.2} x="50%" y="66%" speed={0.7} />

      <Say
        line="spot"
        id={ID}
        style={{ left: 80, top: 176 }}
        rows={[
          { n: 2, size: 96, color: brand.ink },
          { n: 2, size: 232, color: brand.ink, upper: true, lineHeight: 0.96, gap: 12 },
          { n: 1, size: 232, color: brand.red, upper: true, lineHeight: 0.96 }
        ]}
      />

      <div
        style={{
          position: 'absolute',
          left: 74,
          top: 930,
          width: 860,
          height: 420,
          opacity: interpolate(ticket, [0, 0.2], [0, 1], clamp01),
          transform: `translateY(${(1 - ticket) * 880 + shake}px) rotate(${interpolate(ticket, [0, 1], [10, -4])}deg)`,
          filter: 'drop-shadow(0 34px 44px rgba(90,50,0,0.42))'
        }}
      >
        <div style={{ position: 'absolute', inset: 0, borderRadius: 40, overflow: 'hidden', display: 'flex', background: brand.white }}>
          <div
            style={{
              width: 266,
              background: brand.red,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <div
              style={{
                transform: 'rotate(-90deg)',
                whiteSpace: 'nowrap',
                fontSize: 64,
                fontWeight: 900,
                letterSpacing: 5,
                color: brand.white
              }}
            >
              REWARD
            </div>
          </div>
          <div style={{ flex: 1, padding: '38px 20px 0 56px' }}>
            <div style={{ fontSize: 142, lineHeight: 1, fontWeight: 900, letterSpacing: -6, color: brand.red, whiteSpace: 'nowrap' }}>
              {WHEEL.winner.split(' ')[0]}
              <span style={{ fontSize: 76, letterSpacing: -2 }}> OFF</span>
            </div>
            <div style={{ marginTop: 22, fontSize: 34, fontWeight: 700, color: 'rgba(21,24,26,0.55)' }}>Your reward code</div>
            <div style={{ marginTop: 4, fontSize: 58, fontWeight: 800, color: brand.ink, letterSpacing: 2 }}>SPIN-7KQ2XM</div>
          </div>
        </div>
        <Notch top={-22} />
        <Notch top={398} />
      </div>

      {/* The stamp lands on the last word of the line. */}
      <div
        style={{
          position: 'absolute',
          left: 92,
          top: 1370,
          display: 'flex',
          alignItems: 'center',
          gap: 18,
          padding: '20px 36px 20px 22px',
          borderRadius: 999,
          background: brand.ink,
          color: brand.white,
          fontSize: 44,
          fontWeight: 800,
          letterSpacing: -0.8,
          opacity: interpolate(stamp, [0, 0.25], [0, 1], clamp01),
          transform: `scale(${interpolate(stamp, [0, 1], [1.7, 1])}) rotate(-4deg)`
        }}
      >
        <div
          style={{
            width: 62,
            height: 62,
            borderRadius: 31,
            background: brand.whatsapp,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <Icon name="check" size={42} color={brand.white} strokeWidth={3.4} />
        </div>
        Saved to your account
      </div>
    </AbsoluteFill>
  );
}
