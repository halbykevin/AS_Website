// "Updated daily": a departure board of real prices rolling into place.
//
// The store's own banner says "Prices may change daily", so that is what the
// claim stands on. The rolling is motion and implies nothing about direction:
// every row stops on the product's real current price.

import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile } from 'remotion';
import { brand } from '../../../brand';
import { pick } from '../../../lib/catalogue';
import { CUES, Say, beatPulse, clamp01, useReelFrame, useSpringAt } from '../kit';

const ID = 'daily';
const DIGIT_HEIGHT = 92;

function Digit({ value, column, row }) {
  const frame = useReelFrame(ID);
  const [begin, end] = CUES.dailyRoll;
  const stop = end - 12 + row * 3 + column * 2;
  const t = interpolate(frame, [begin, stop], [0, 1], { ...clamp01, easing: Easing.out(Easing.cubic) });
  const travel = (2 + column) * 10 + value;
  const position = t * travel;
  return (
    <div style={{ height: DIGIT_HEIGHT, overflow: 'hidden', width: '0.62em' }}>
      <div style={{ transform: `translateY(${-(position % 10) * DIGIT_HEIGHT}px)` }}>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((digit, i) => (
          <div key={i} style={{ height: DIGIT_HEIGHT, lineHeight: `${DIGIT_HEIGHT}px`, textAlign: 'center' }}>
            {digit}
          </div>
        ))}
      </div>
    </div>
  );
}

function Price({ value, row }) {
  const text = Number(value).toLocaleString('en-US');
  let column = 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', fontSize: 80, fontWeight: 900, color: brand.amber, letterSpacing: -2 }}>
      <span>$</span>
      {[...text].map((char, i) =>
        /\d/.test(char) ? (
          <Digit key={i} value={Number(char)} column={column++} row={row} />
        ) : (
          <span key={i}>{char}</span>
        )
      )}
    </div>
  );
}

function Row({ product, index }) {
  const enter = useSpringAt(ID, CUES.dailyRoll[0] + index * 3);
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 24,
        height: 148,
        padding: '0 28px 0 18px',
        borderRadius: 30,
        background: brand.inkSoft,
        border: `2px solid ${brand.inkLine}`,
        opacity: interpolate(enter, [0, 0.4], [0, 1], clamp01),
        transform: `translateX(${(1 - enter) * 120}px)`
      }}
    >
      <div
        style={{
          width: 112,
          height: 112,
          flexShrink: 0,
          borderRadius: 22,
          background: brand.white,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden'
        }}
      >
        <Img src={staticFile(product.image)} style={{ width: 96, height: 96, objectFit: 'contain' }} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 44, fontWeight: 800, color: brand.white, letterSpacing: -1 }}>{product.brand}</div>
        <div style={{ fontSize: 28, fontWeight: 700, color: brand.gray }}>+ VAT</div>
      </div>
      <Price value={product.price} row={index} />
    </div>
  );
}

export default function Daily() {
  const frame = useReelFrame(ID);
  const rows = [pick('flip 7'), pick('omen'), pick('yeti orb'), pick('maggo')];
  const pulse = beatPulse(frame);

  return (
    <AbsoluteFill style={{ background: brand.ink, overflow: 'hidden' }}>
      <Say
        line="daily"
        id={ID}
        style={{ left: 76, top: 180 }}
        rows={[
          { n: 1, size: 196, color: brand.white, upper: true, lineHeight: 0.96 },
          { n: 1, size: 196, color: brand.amber, upper: true, lineHeight: 0.96 }
        ]}
      />

      <div style={{ position: 'absolute', left: 80, width: 830, top: 640, display: 'flex', flexDirection: 'column', gap: 18 }}>
        {rows.map((product, i) => (
          <Row key={product.id} product={product} index={i} />
        ))}
      </div>

      <div
        style={{
          position: 'absolute',
          left: 84,
          top: 1330,
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          fontSize: 38,
          fontWeight: 800,
          color: brand.white
        }}
      >
        <div
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            background: brand.whatsapp,
            boxShadow: `0 0 ${10 + pulse * 26}px ${brand.whatsapp}`
          }}
        />
        Live prices in the app
      </div>
    </AbsoluteFill>
  );
}
