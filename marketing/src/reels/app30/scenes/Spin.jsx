// 0:00 — the hook. The wheel is already spinning on frame 0, because motion is
// what stops a thumb, and it is the most game-like thing in the app.
//
// The slices, labels, colours and order are the live wheel (src/data/spin.json),
// drawn with the geometry module the app and the CMS share. It is shown huge and
// cropped, so what lands under the pointer fills the top of the frame.
//
// Once it lands, every other slice dims, which puts the eye on the prize.
//
// One label differs from the app. The live "Free Ticketing Box Office" slice names
// a ticketing partner, and it is readable as the wheel slows, so it reads "Free
// Ticketing" here: the advert names no partner (see "No visitor is ever sent to a
// partner" in CLAUDE.md). Drop the entry from ADVERT_LABELS once the slice is renamed.

import React from 'react';
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame } from 'remotion';
import { brand } from '../../../brand';
import { wheel } from '../../../lib/catalogue';
import { labelAngle, readableOn, sliceAngle, slicePath, turnsTo } from '../../../lib/wheel';
import { Say, WHEEL, clamp01, useSpringAt } from '../kit';

const CX = 540;
const CY = 1340;
const R = 880;
const SCALE = R / 366;

const ADVERT_LABELS = { 'Free Ticketing Box Office': 'Free Ticketing' };

const slices = wheel.slices.map(slice => ({ ...slice, label: ADVERT_LABELS[slice.label] ?? slice.label }));
const COUNT = slices.length;
const WINNER = Math.max(0, slices.findIndex(s => s.label === WHEEL.winner));
const TOTAL_TURN = (turnsTo(WINNER, COUNT, { turns: WHEEL.turns, offset: WHEEL.offset }) * 180) / Math.PI;
const ease = Easing.bezier(...WHEEL.bezier);
const LAND = WHEEL.land;

const rotationAt = frame => TOTAL_TURN * ease(Math.min(1, Math.max(0, frame / LAND)));

function Face({ rotation, dim, opacity = 1 }) {
  return (
    <g transform={`rotate(${rotation} ${CX} ${CY})`} opacity={opacity}>
      {slices.map((slice, i) => (
        <path
          key={i}
          d={slicePath(i, COUNT, CX, CY, R)}
          fill={slice.color}
          opacity={i === WINNER ? 1 : 1 - dim * 0.8}
          stroke="rgba(255,255,255,0.24)"
          strokeWidth={4}
        />
      ))}
      {slices.map((slice, i) => {
        // The same fit-to-spoke rule as the app, scaled up with the wheel.
        const size = Math.max(15, Math.min(27, Math.round((27 * 13) / Math.max(13, slice.label.length)))) * SCALE;
        return (
          <g key={i} transform={`rotate(${labelAngle(i, COUNT)} ${CX} ${CY})`}>
            <text
              x={CX + R - 26 * SCALE}
              y={CY}
              textAnchor="end"
              dominantBaseline="middle"
              fill={readableOn(slice.color)}
              opacity={i === WINNER ? 1 : 1 - dim * 0.92}
              style={{ fontSize: size, fontWeight: 800, letterSpacing: -0.4 }}
            >
              {slice.label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/**
 * Real motion blur: the wheel is drawn several times across the arc it covers
 * during half a frame, and the copies average. Each copy's opacity is 1/(i+1),
 * which is what makes stacked layers average rather than brighten.
 */
function BlurredWheel({ frame, dim }) {
  const rotation = rotationAt(frame);
  const arc = Math.abs(rotationAt(frame + 0.5) - rotation);
  const samples = arc < 0.5 ? 1 : Math.min(14, Math.ceil(arc / 1.2));
  if (samples === 1) return <Face rotation={rotation} dim={dim} />;
  return (
    <>
      {Array.from({ length: samples }, (_, i) => (
        <Face key={i} rotation={rotation + (arc * i) / samples} dim={dim} opacity={1 / (i + 1)} />
      ))}
    </>
  );
}

function Confetti({ frame }) {
  const t = frame - LAND;
  if (t < 0) return null;
  const colors = [brand.amber, brand.white, brand.redLight, ...slices.slice(3, 9).map(s => s.color)];
  return (
    <svg width={1080} height={1920} style={{ position: 'absolute', inset: 0 }}>
      {Array.from({ length: 130 }, (_, i) => {
        const angle = -Math.PI / 2 + (random(`a${i}`) - 0.5) * 2.5;
        const speed = 18 + random(`s${i}`) * 34;
        const x = 540 + Math.cos(angle) * speed * t * 0.95;
        const y = 990 + Math.sin(angle) * speed * t * 0.72 + 0.62 * t * t;
        const spin = random(`r${i}`) * 360 + t * (6 + random(`w${i}`) * 16);
        const w = 12 + random(`z${i}`) * 16;
        const fade = interpolate(t, [20, 34], [1, 0], clamp01);
        return (
          <rect
            key={i}
            x={-w / 2}
            y={-w * 0.32}
            width={w}
            height={w * 0.62}
            rx={2}
            fill={colors[i % colors.length]}
            opacity={fade}
            transform={`translate(${x} ${y}) rotate(${spin})`}
          />
        );
      })}
    </svg>
  );
}

export default function Spin() {
  const frame = useCurrentFrame();

  const seg = (sliceAngle(COUNT) * 180) / Math.PI;
  const rotation = rotationAt(frame);
  const speed = Math.abs(rotationAt(frame + 1) - rotation);
  // The pointer is knocked back by each peg and springs home between them.
  const phase = ((rotation % seg) + seg) % seg;
  const flick = frame < LAND ? -Math.min(24, 6 + speed * 1.4) * Math.max(0, 1 - phase / (seg * 0.55)) : 0;

  const dim = interpolate(frame, [LAND, LAND + 7], [0, 1], clamp01);
  const shake = frame >= LAND ? Math.sin((frame - LAND) * 2.4) * Math.max(0, 12 - (frame - LAND) * 1.6) : 0;
  const flash = frame < LAND ? 0 : interpolate(frame, [LAND, LAND + 7], [0.5, 0], clamp01);

  const card = useSpringAt('spin', LAND, { damping: 11, stiffness: 240, mass: 0.7 });

  return (
    <AbsoluteFill style={{ background: brand.ink }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(90% 56% at 50% 72%, rgba(164,30,34,0.72), rgba(164,30,34,0) 72%)`
        }}
      />

      <svg
        width={1080}
        height={1920}
        style={{ position: 'absolute', inset: 0, transform: `translateY(${shake}px)` }}
      >
        <circle cx={CX} cy={CY} r={R + 12} fill="#0A0C0D" />
        <BlurredWheel frame={frame} dim={dim} />
        <circle cx={CX} cy={CY} r={R} fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth={9} />
        {/* A lit top edge, drawn outside the rotating group so the light stays put. */}
        <defs>
          <radialGradient id="sheen" cx="50%" cy="8%" r="75%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.20)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0.24)" />
          </radialGradient>
        </defs>
        <circle cx={CX} cy={CY} r={R} fill="url(#sheen)" />

        <circle cx={CX} cy={CY} r={158} fill={brand.white} stroke="rgba(0,0,0,0.25)" strokeWidth={6} />
        <text
          x={CX}
          y={CY + 4}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={brand.red}
          style={{ fontSize: 72, fontWeight: 900, letterSpacing: 1 }}
        >
          SPIN
        </text>

        {/* The pointer, knocked sideways by the pegs. */}
        <g transform={`rotate(${flick} ${CX} ${CY - R - 26})`}>
          <path
            d={`M ${CX - 52} ${CY - R - 42} L ${CX + 52} ${CY - R - 42} L ${CX} ${CY - R + 60} Z`}
            fill={brand.white}
            stroke={brand.ink}
            strokeWidth={6}
            strokeLinejoin="round"
          />
        </g>
      </svg>

      <AbsoluteFill style={{ background: brand.white, opacity: flash, pointerEvents: 'none' }} />

      <Say
        line="spin"
        style={{ left: 72, top: 170 }}
        rows={[
          { n: 3, size: 110, color: brand.white },
          { n: 3, size: 94, color: brand.amber, gap: 2 }
        ]}
      />

      {/* Behind the card, so the prize is never covered while it is being read. */}
      <Confetti frame={frame} />

      {frame >= LAND ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 800,
            display: 'flex',
            justifyContent: 'center',
            opacity: interpolate(card, [0, 0.3], [0, 1], clamp01),
            transform: `scale(${interpolate(card, [0, 1], [0.5, 1])})`
          }}
        >
          <div
            style={{
              padding: '26px 64px 34px',
              borderRadius: 44,
              background: brand.white,
              textAlign: 'center',
              boxShadow: '0 40px 90px rgba(0,0,0,0.55)'
            }}
          >
            <div style={{ fontSize: 44, fontWeight: 800, color: brand.ink, letterSpacing: -1 }}>Congratulations!</div>
            <div style={{ fontSize: 158, lineHeight: 1.02, fontWeight: 900, color: brand.red, letterSpacing: -7 }}>
              {WHEEL.winner.toUpperCase()}
            </div>
          </div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
}
