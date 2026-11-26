// "The whole retail store, in your pocket": starts inside a wall of real products
// and pulls back until the wall is a phone screen.
//
// The screen follows the real Shop tab: logo, search, department chips, red-edged
// tiles with a red Add to Bag, and the five-tab bar with a blush active pill. If
// the app's chrome changes, re-check this against mobile/src/components.
//
// The count is the live catalogue rounded down, the same rule as `catalogueClaim`.

import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile } from 'remotion';
import { brand, phone, screen } from '../../../brand';
import AppTabBar from '../../../components/AppTabBar';
import Icon from '../../../components/Icon';
import Phone from '../../../components/Phone';
import { catalogueClaim, products } from '../../../lib/catalogue';
import { CUES, Say, clamp01, useReelFrame, useSpringAt } from '../kit';

const ID = 'retail';
const GAP = 12;
const PAD = 14;
const TILE = (screen.width - PAD * 2 - GAP) / 2;

const money = value => `$${Number(value).toLocaleString('en-US')}`;

export function AppTile({ product, width = TILE }) {
  return (
    <div
      style={{
        width,
        boxSizing: 'border-box',
        padding: 12,
        borderRadius: 20,
        border: `2px solid ${brand.red}`,
        background: brand.white,
        flexShrink: 0
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase', color: brand.red, whiteSpace: 'nowrap', overflow: 'hidden' }}>
        {product.brand}
      </div>
      <div
        style={{
          marginTop: 3,
          fontSize: 17,
          lineHeight: 1.22,
          height: 17 * 1.22 * 2,
          fontWeight: 700,
          color: brand.ink,
          overflow: 'hidden',
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical'
        }}
      >
        {product.name}
      </div>
      <div style={{ height: 134, marginTop: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Img src={staticFile(product.image)} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
      </div>
      <div style={{ marginTop: 6, display: 'flex', alignItems: 'baseline', gap: 5 }}>
        <span style={{ fontSize: 24, fontWeight: 800, color: brand.ink, letterSpacing: -0.5 }}>{money(product.price)}</span>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'rgba(21,24,26,0.5)' }}>+ VAT</span>
      </div>
      <div
        style={{
          marginTop: 8,
          height: 40,
          borderRadius: 20,
          background: brand.red,
          color: brand.white,
          fontSize: 15,
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        Add to Bag
      </div>
    </div>
  );
}

function Chip({ label, active }) {
  return (
    <div
      style={{
        flexShrink: 0,
        height: 40,
        padding: '0 18px',
        borderRadius: 20,
        display: 'flex',
        alignItems: 'center',
        fontSize: 16,
        fontWeight: 600,
        background: active ? brand.red : brand.white,
        color: active ? brand.white : brand.ink,
        border: `1.5px solid ${active ? brand.red : 'rgba(21,24,26,0.14)'}`
      }}
    >
      {label}
    </div>
  );
}

export default function Retail() {
  const frame = useReelFrame(ID);
  const [begin, end] = CUES.retailZoom;

  const zoom = interpolate(frame, [begin, end], [2.7, 1], { ...clamp01, easing: Easing.bezier(0.6, 0, 0.16, 1) });
  const scroll = interpolate(frame, [begin - 8, begin + 80], [0, -1180], {
    extrapolateRight: 'clamp',
    extrapolateLeft: 'clamp',
    easing: Easing.bezier(0.2, 0.5, 0.3, 1)
  });
  const chip = useSpringAt(ID, CUES.retailChip, { damping: 10, stiffness: 280, mass: 0.6 });

  const rows = [];
  // Every tile prints a price, so Apple stays off this wall (see Dealer.jsx).
  const shelf = products.filter(p => p.price > 0 && p.brand !== 'Apple');
  for (let i = 0; i < shelf.length; i += 2) rows.push(shelf.slice(i, i + 2));

  return (
    <AbsoluteFill style={{ background: brand.ink, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(80% 50% at 50% 56%, rgba(164,30,34,0.6), rgba(164,30,34,0) 74%)` }} />

      <div
        style={{
          position: 'absolute',
          inset: 0,
          transform: `scale(${zoom})`,
          transformOrigin: `${phone.x + phone.width / 2}px ${phone.y + phone.height * 0.52}px`
        }}
      >
        <Phone enter={1}>
          <div style={{ flexShrink: 0, padding: '6px 18px 10px', background: brand.white }}>
            <Img src={staticFile('brand/as-store-logo.png')} style={{ height: 44, width: 'auto', objectFit: 'contain' }} />
            <div
              style={{
                marginTop: 8,
                height: 48,
                borderRadius: 24,
                background: brand.fog,
                border: '1px solid rgba(21,24,26,0.08)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '0 16px',
                color: 'rgba(21,24,26,0.45)',
                fontSize: 17,
                fontWeight: 500
              }}
            >
              <Icon name="search" size={21} color="rgba(21,24,26,0.45)" />
              Search products, brands...
            </div>
            <div style={{ marginTop: 10, display: 'flex', gap: 8, overflow: 'hidden' }}>
              <Chip label="All" active />
              <Chip label="Computers & Gear" />
              <Chip label="Mobiles" />
            </div>
          </div>
          <div style={{ position: 'relative', flex: 1, overflow: 'hidden', background: brand.white }}>
            <div
              style={{
                padding: PAD,
                display: 'flex',
                flexDirection: 'column',
                gap: GAP,
                transform: `translateY(${scroll}px)`
              }}
            >
              {rows.map(row => (
                <div key={row[0].id} style={{ display: 'flex', gap: GAP }}>
                  {row.map(product => (
                    <AppTile key={product.id} product={product} />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <AppTabBar active="shop" />
        </Phone>
      </div>

      {/* The scrim keeps the headline readable while the wall fills the frame. */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          height: 560,
          background: `linear-gradient(${brand.ink} 66%, rgba(21,24,26,0))`
        }}
      />
      <Say
        line="retail"
        id={ID}
        style={{ left: 66, top: 170 }}
        rows={[
          { n: 4, size: 80, color: brand.white },
          { n: 3, size: 80, color: brand.amber, gap: 2 }
        ]}
      />

      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 1290,
          display: 'flex',
          justifyContent: 'center',
          opacity: interpolate(chip, [0, 0.25], [0, 1], clamp01),
          transform: `scale(${interpolate(chip, [0, 1], [1.6, 1])}) rotate(-3deg)`
        }}
      >
        <div
          style={{
            padding: '18px 44px',
            borderRadius: 999,
            background: brand.amber,
            color: brand.ink,
            fontSize: 66,
            fontWeight: 900,
            letterSpacing: -2,
            boxShadow: '0 26px 60px rgba(0,0,0,0.55)'
          }}
        >
          {catalogueClaim()} products
        </div>
      </div>
    </AbsoluteFill>
  );
}
