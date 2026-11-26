// "Every order pays your wallet back": coins fall into the real AS Wallet deal.
//
// The figure is `earnPercent` from GET /api/wallet (5) on a round example, the
// same "spend $1,000, get $50 back" the store quotes. "Money back on every order"
// is the wallet's own subtitle in the CMS.
//
// AS Wallet must be switched on (store admin, /admin/wallet) before this runs. It
// was off when this was cut (`enabled: false`), and the app hides the wallet
// while it is off, so a viewer who installed would find nothing.

import React from 'react';
import { AbsoluteFill, Easing, interpolate, random } from 'remotion';
import { brand } from '../../../brand';
import { claims } from '../../../config';
import Icon from '../../../components/Icon';
import { CUES, Say, clamp01, sceneOf, useReelFrame, useSpringAt } from '../kit';

const ID = 'wallet';
const earned = (claims.walletExampleSpend * claims.walletEarnPercent) / 100;
const CARD_TOP = 640;

function Coin({ hit, index }) {
  const frame = useReelFrame(ID);
  const t = frame - (hit - 13);
  if (t < 0 || t > 16) return null;
  const startX = 180 + random(`cx${index}`) * 680;
  const progress = t / 13;
  const x = startX + (540 - startX) * progress;
  const y = -120 + (CARD_TOP + 120 + 170) * progress * progress;
  const fade = interpolate(t, [13, 16], [1, 0], clamp01);
  return (
    <div
      style={{
        position: 'absolute',
        left: x - 56,
        top: y - 56,
        width: 112,
        height: 112,
        borderRadius: 56,
        background: `radial-gradient(circle at 34% 30%, #FFE2A6, ${brand.amber} 62%, #C9831B)`,
        border: '5px solid #C9831B',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 66,
        fontWeight: 900,
        color: '#8A5608',
        opacity: fade,
        transform: `rotateY(${t * 42}deg)`
      }}
    >
      $
    </div>
  );
}

export default function Wallet() {
  const frame = useReelFrame(ID);
  const card = useSpringAt(ID, sceneOf(ID).start + 2, { damping: 16, stiffness: 170, mass: 0.8 });
  const row = useSpringAt(ID, CUES.walletCoins[CUES.walletCoins.length - 1] + 3);

  const coins = CUES.walletCoins;
  const first = coins[0];
  const final = coins[coins.length - 1];
  const balance = interpolate(frame, [first, final + 3], [0, earned], {
    ...clamp01,
    easing: Easing.out(Easing.quad)
  });

  const sinceHit = Math.min(...coins.map(hit => (frame >= hit ? frame - hit : 99)));
  const bump = sinceHit < 6 ? (1 - sinceHit / 6) * 0.018 : 0;

  return (
    <AbsoluteFill style={{ background: brand.red, overflow: 'hidden' }}>
      <AbsoluteFill
        style={{ background: `radial-gradient(90% 50% at 50% 48%, ${brand.redLight}, rgba(197,58,63,0) 76%)` }}
      />

      <div
        style={{
          position: 'absolute',
          left: 80,
          right: 80,
          top: CARD_TOP,
          padding: '44px 50px 50px',
          borderRadius: 52,
          background: `linear-gradient(145deg, ${brand.inkSoft}, ${brand.ink} 66%)`,
          boxShadow: '0 50px 100px rgba(60,6,8,0.6)',
          opacity: interpolate(card, [0, 0.35], [0, 1], clamp01),
          transform: `translateY(${(1 - card) * 240}px) scale(${1 + bump})`
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 40, fontWeight: 800, letterSpacing: 5, textTransform: 'uppercase', color: 'rgba(255,255,255,0.72)' }}>
            AS Wallet
          </span>
          <Icon name="wallet" size={74} color={brand.amber} strokeWidth={1.9} />
        </div>
        <div style={{ marginTop: 22, fontSize: 216, lineHeight: 1, fontWeight: 900, letterSpacing: -10, color: brand.white }}>
          ${balance.toFixed(2)}
        </div>
        <div style={{ marginTop: 14, fontSize: 40, fontWeight: 700, color: 'rgba(255,255,255,0.68)' }}>
          Store credit, spend it like cash
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: 80,
          width: 830,
          top: 1170,
          padding: '28px 40px',
          borderRadius: 34,
          background: brand.white,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          opacity: interpolate(row, [0, 0.3], [0, 1], clamp01),
          transform: `scale(${interpolate(row, [0, 1], [1.2, 1])})`
        }}
      >
        <span style={{ fontSize: 50, fontWeight: 800, color: brand.ink, letterSpacing: -1 }}>
          Spend ${claims.walletExampleSpend.toLocaleString('en-US')}
        </span>
        <span style={{ fontSize: 60, fontWeight: 900, color: brand.red, letterSpacing: -1.5 }}>Get ${earned} back</span>
      </div>

      {coins.map((hit, i) => (
        <Coin key={hit} hit={hit} index={i} />
      ))}

      {/* Over the coins, which fall past it on their way to the card. */}
      <Say
        line="wallet"
        id={ID}
        style={{ left: 76, top: 180 }}
        rows={[
          { n: 3, size: 112, color: brand.white },
          { n: 3, size: 112, color: brand.amber, gap: 4 }
        ]}
      />
    </AbsoluteFill>
  );
}
