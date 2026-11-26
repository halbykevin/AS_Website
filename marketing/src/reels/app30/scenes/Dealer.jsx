// "Shop at dealer prices": three real products at their real prices.
//
// "Dealer price" is the owner's claim about the shop's pricing. Nothing in the
// catalogue records a separate retail price to compare against, so this beat
// never shows a before/after or a percentage saved. A struck-through figure
// would be an invented number, and a price claim is the one thing in an advert
// someone can check. `+ VAT` stays with every price, as it does in the app.

import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile } from 'remotion';
import { brand } from '../../../brand';
import { pick } from '../../../lib/catalogue';
import { CUES, Say, clamp01, useReelFrame, useSpringAt } from '../kit';

const ID = 'dealer';

// No Apple here, or anywhere with a price in this reel: Apple is the line AS may
// not advertise a price on (see "Call for price" in CLAUDE.md), and an advert is
// exactly that, even for a model the API happens to price.
//
// `label` is the product's name as a person would say it. The catalogue's run on
// through specs, and would be cut off mid-spec at this size.
const HEROES = () => [
  { ...pick('zbook firefly'), label: 'HP ZBook Firefly G11' },
  { ...pick('xtreme 3'), label: 'JBL Xtreme 3' },
  { ...pick('quietcomfort'), label: 'Bose QuietComfort SC' }
];

const money = value => `$${Number(value).toLocaleString('en-US')}`;

function Hero({ product, from, until, index }) {
  const frame = useReelFrame(ID);
  const enter = useSpringAt(ID, from, { damping: 17, stiffness: 190, mass: 0.75 });
  const tag = useSpringAt(ID, from + 9, { damping: 10, stiffness: 300, mass: 0.6 });

  if (frame < from - 2 || frame > until + 8) return null;

  const leave = interpolate(frame, [until - 1, until + 6], [0, 1], { ...clamp01, easing: t => t * t });
  const x = (1 - enter) * 900 - leave * 1000;

  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: 690, height: 850, transform: `translateX(${x}px)` }}>
      <div
        style={{
          position: 'absolute',
          left: 96,
          top: 24,
          width: 690,
          height: 690,
          borderRadius: '50%',
          background: index === 1 ? brand.blush : brand.fog
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 56,
          top: 0,
          width: 770,
          height: 640,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        {/* Shot on white, so multiply lets the disc behind show through. */}
        <Img
          src={staticFile(product.image)}
          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', mixBlendMode: 'multiply' }}
        />
      </div>

      <div
        style={{
          position: 'absolute',
          left: 88,
          top: 590,
          opacity: interpolate(tag, [0, 0.25], [0, 1], clamp01),
          transform: `scale(${interpolate(tag, [0, 1], [1.5, 1])}) rotate(-2deg)`,
          transformOrigin: 'left center'
        }}
      >
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'baseline',
            gap: 16,
            padding: '12px 38px 18px',
            borderRadius: 30,
            background: brand.red,
            color: brand.white,
            boxShadow: '0 22px 44px rgba(130,22,26,0.34)'
          }}
        >
          <span style={{ fontSize: 118, lineHeight: 1, fontWeight: 900, letterSpacing: -5 }}>{money(product.price)}</span>
          <span style={{ fontSize: 40, fontWeight: 800 }}>+ VAT</span>
        </div>
        <div
          style={{
            marginTop: 16,
            marginLeft: 6,
            fontSize: 50,
            fontWeight: 800,
            color: brand.ink,
            letterSpacing: -1.2,
            whiteSpace: 'nowrap'
          }}
        >
          {product.label}
        </div>
      </div>
    </div>
  );
}

export default function Dealer() {
  const heroes = HEROES();
  const [first, second, third] = CUES.dealerCards;
  return (
    <AbsoluteFill style={{ background: brand.white, overflow: 'hidden' }}>
      <Hero product={heroes[0]} from={first} until={second} index={0} />
      <Hero product={heroes[1]} from={second} until={third} index={1} />
      <Hero product={heroes[2]} from={third} until={9999} index={2} />

      <Say
        line="dealer"
        id={ID}
        style={{ left: 76, top: 176 }}
        rows={[
          { n: 2, size: 84, color: brand.ink },
          { n: 1, size: 196, color: brand.red, upper: true, lineHeight: 0.96, gap: 4 },
          { n: 1, size: 196, color: brand.red, upper: true, lineHeight: 0.96 }
        ]}
      />
    </AbsoluteFill>
  );
}
