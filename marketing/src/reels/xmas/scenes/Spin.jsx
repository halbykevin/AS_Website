// "Spin the wheel in the AS app for a chance to win a free ticket to any event."
//
// The wheel's slices, labels, colours and order are src/data/xmas-wheel.json,
// drawn with the geometry module the app and the CMS share (src/lib/wheel.js),
// so once that file is the live December wheel (`npm run xmas:wheel`) the wheel
// here is the wheel in the app. The lights are round the stand, never on the
// face: the face is the app's.
//
// It lands on the winner as "a free ticket" is spoken, and the ticket card
// carries those words. Everything else on the wheel dims.

import React from 'react';
import { AbsoluteFill, Easing, interpolate, random } from 'remotion';
import { labelAngle, readableOn, sliceAngle, slicePath, turnsTo } from '../../../lib/wheel';
import { wheel, xmas } from '../campaign';
import { Ground, Snow } from '../decor';
import { Rays, Say, WHEEL, clamp01, cue, sceneOf, useReelFrame, useSpringAt } from '../kit';

const ID = 'spin';
const CX = 540;
const CY = 1500;
const R = 860;
const SCALE = R / 366;

const slices = wheel.slices;
const COUNT = slices.length;
const WINNER = Math.max(0, slices.findIndex(s => s.label === WHEEL.winner));
const TOTAL_TURN = (turnsTo(WINNER, COUNT, { turns: WHEEL.turns, offset: WHEEL.offset }) * 180) / Math.PI;
const ease = Easing.bezier(...WHEEL.bezier);

function Face({ rotation, dim, opacity = 1 }) {
  return (
    <g transform={`rotate(${rotation} ${CX} ${CY})`} opacity={opacity}>
      {slices.map((slice, i) => (
        <path
          key={i}
          d={slicePath(i, COUNT, CX, CY, R)}
          fill={slice.color}
          opacity={i === WINNER ? 1 : 1 - dim * 0.8}
          stroke="rgba(255,255,255,0.3)"
          strokeWidth={4}
        />
      ))}
      {slices.map((slice, i) => {
        // The app's fit-to-spoke rule, scaled up with the wheel.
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

/** Motion blur: copies across the arc covered in half a frame, averaged. */
function BlurredWheel({ rotationAt, frame, dim }) {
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

/** Bulbs round the stand, chasing while it spins and all lit once it lands. */
function StandLights({ frame, landed }) {
  const n = 40;
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const x = CX + Math.cos(a) * (R + 30);
    const y = CY + Math.sin(a) * (R + 30);
    const chase = (i + Math.floor(frame / 2)) % 3 === 0;
    const on = landed ? 0.75 + 0.25 * Math.sin(frame * 0.5 + i) : chase ? 1 : 0.35;
    const color = i % 2 ? xmas.bulbGold : xmas.snow;
    return (
      <g key={i}>
        <circle cx={x} cy={y} r={20} fill={color} opacity={0.25 * on} />
        <circle cx={x} cy={y} r={10} fill={color} opacity={0.4 + 0.6 * on} />
      </g>
    );
  });
}

function Confetti({ t }) {
  if (t < 0) return null;
  const colors = [xmas.gold, xmas.snow, xmas.bulbRed, xmas.gold, xmas.redLight];
  return (
    <svg width={1080} height={1920} style={{ position: 'absolute', inset: 0 }}>
      {Array.from({ length: 120 }, (_, i) => {
        const angle = -Math.PI / 2 + (random(`a${i}`) - 0.5) * 2.6;
        const speed = 18 + random(`s${i}`) * 34;
        const x = 540 + Math.cos(angle) * speed * t * 0.95;
        const y = 1180 + Math.sin(angle) * speed * t * 0.72 + 0.62 * t * t;
        const spin = random(`r${i}`) * 360 + t * (6 + random(`w${i}`) * 16);
        const w = 12 + random(`z${i}`) * 16;
        const fade = interpolate(t, [22, 36], [1, 0], clamp01);
        return i % 4 === 0 ? (
          <circle key={i} cx={x} cy={y} r={w * 0.4} fill={xmas.snow} opacity={fade} />
        ) : (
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

/** A paper ticket: notched sides, a perforation, the prize in the words spoken. */
function Ticket({ land, frame }) {
  const card = useSpringAt(ID, land, { damping: 11, stiffness: 240, mass: 0.7 });
  if (frame < land) return null;
  const notch = 'radial-gradient(circle at 0 50%, transparent 34px, #000 35px) left / 51% 100% no-repeat, radial-gradient(circle at 100% 50%, transparent 34px, #000 35px) right / 51% 100% no-repeat';
  return (
    <div
      style={{
        position: 'absolute',
        left: 70,
        right: 70,
        // Below the winning label, which runs down the slice from the pointer:
        // the wheel's own answer has to stay readable when it lands.
        top: 1170,
        height: 330,
        opacity: interpolate(card, [0, 0.3], [0, 1], clamp01),
        transform: `scale(${interpolate(card, [0, 1], [0.5, 1])}) rotate(${interpolate(card, [0, 1], [-8, -2.5])}deg)`,
        filter: 'drop-shadow(0 40px 60px rgba(0,0,0,0.55))'
      }}
    >
      <div style={{ position: 'absolute', inset: 0, background: xmas.snow, borderRadius: 30, WebkitMask: notch, mask: notch }} />
      <div style={{ position: 'absolute', left: 56, right: 56, top: 34, height: 0, borderTop: `5px dashed ${xmas.gold}` }} />
      <div style={{ position: 'absolute', left: 56, right: 56, bottom: 34, height: 0, borderTop: `5px dashed ${xmas.gold}` }} />
      <Say
        line="win"
        id={ID}
        from={5}
        style={{ left: 0, right: 0, top: 58, textAlign: 'center' }}
        rows={[
          { n: 3, size: 100, color: xmas.red, align: 'center', upper: true },
          { n: 3, size: 82, color: xmas.ink, align: 'center', gap: 14 }
        ]}
      />
    </div>
  );
}

export default function Spin() {
  const frame = useReelFrame(ID);
  const start = sceneOf(ID).start;
  const land = cue('wheelLand');
  const rotationAt = f => TOTAL_TURN * ease(Math.min(1, Math.max(0, (f - start) / (land - start))));

  const seg = (sliceAngle(COUNT) * 180) / Math.PI;
  const rotation = rotationAt(frame);
  const speed = Math.abs(rotationAt(frame + 1) - rotation);
  const phase = ((rotation % seg) + seg) % seg;
  const flick = frame < land ? -Math.min(24, 6 + speed * 1.4) * Math.max(0, 1 - phase / (seg * 0.55)) : 0;

  const dim = interpolate(frame, [land, land + 7], [0, 1], clamp01);
  const shake = frame >= land ? Math.sin((frame - land) * 2.4) * Math.max(0, 12 - (frame - land) * 1.6) : 0;
  const flash = frame < land ? 0 : interpolate(frame, [land, land + 7], [0.45, 0], clamp01);

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Ground glow="rgba(164,30,34,0.62)" at="50% 80%" />
      {frame >= land ? <Rays color={xmas.gold} opacity={0.14 * dim} count={18} speed={0.6} y="47%" /> : null}
      <Snow seed="spin" count={45} opacity={0.8} />

      <svg width={1080} height={1920} style={{ position: 'absolute', inset: 0, transform: `translateY(${shake}px)` }}>
        <circle cx={CX} cy={CY} r={R + 58} fill={xmas.greenDeep} />
        <circle cx={CX} cy={CY} r={R + 58} fill="none" stroke={xmas.gold} strokeWidth={6} />
        <StandLights frame={frame} landed={frame >= land} />
        <circle cx={CX} cy={CY} r={R + 8} fill="#0A0C0D" />
        <BlurredWheel rotationAt={rotationAt} frame={frame} dim={dim} />
        <circle cx={CX} cy={CY} r={R} fill="none" stroke={xmas.gold} strokeWidth={9} />
        <defs>
          <radialGradient id="xmas-sheen" cx="50%" cy="8%" r="75%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.20)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0.24)" />
          </radialGradient>
        </defs>
        <circle cx={CX} cy={CY} r={R} fill="url(#xmas-sheen)" />

        <circle cx={CX} cy={CY} r={158} fill={xmas.snow} stroke={xmas.gold} strokeWidth={8} />
        <text x={CX} y={CY + 4} textAnchor="middle" dominantBaseline="middle" fill={xmas.red} opacity={1 - dim} style={{ fontSize: 72, fontWeight: 900, letterSpacing: 1 }}>
          SPIN
        </text>

        <g transform={`rotate(${flick} ${CX} ${CY - R - 26})`}>
          <path
            d={`M ${CX - 54} ${CY - R - 46} L ${CX + 54} ${CY - R - 46} L ${CX} ${CY - R + 62} Z`}
            fill={xmas.gold}
            stroke={xmas.ink}
            strokeWidth={6}
            strokeLinejoin="round"
          />
        </g>
      </svg>

      <AbsoluteFill style={{ background: xmas.snow, opacity: flash, pointerEvents: 'none' }} />

      <Say
        line="spin"
        id={ID}
        style={{ left: 76, top: 188 }}
        rows={[
          { n: 3, size: 122, color: xmas.snow },
          { n: 4, size: 104, color: xmas.gold, gap: 2 }
        ]}
      />
      <Say line="win" id={ID} style={{ left: 80, top: 446 }} rows={[{ n: 5, size: 62, color: xmas.snow, weight: 800 }]} />

      <Confetti t={frame - land} />
      <Ticket land={land} frame={frame} />
    </AbsoluteFill>
  );
}
