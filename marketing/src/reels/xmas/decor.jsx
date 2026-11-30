// The season's decorations, redrawn for video from the websites' own
// (src/components/christmas/Decor.jsx at the repo root): the string of lights,
// the AS bauble, snow on evergreen. Same shapes and colours, so the reel looks
// like the season on as.com.lb and the store.
//
// The sites animate in CSS. A render must produce the same frame twice, so here
// every flake, twinkle and sway is a function of the frame number and Remotion's
// seeded random(), and nothing reads the clock or Math.random().

import React from 'react';
import { AbsoluteFill, random, useCurrentFrame } from 'remotion';
import { xmas } from './campaign';

/** The evergreen ground every scene but the discount stands on. */
export function Ground({ glow = 'rgba(34,84,63,0.95)', at = '50% 40%', base = xmas.green }) {
  return (
    <AbsoluteFill style={{ background: `radial-gradient(95% 60% at ${at}, ${glow}, rgba(22,58,44,0) 75%), ${base}` }} />
  );
}

/**
 * Falling snow. Flakes are spread over the whole frame on frame 0, so a scene
 * opens in snow rather than under a curtain about to fall. Bigger flakes fall
 * faster and nearer, which is what gives it depth.
 */
export function Snow({ count = 70, seed = 'snow', speed = 1, color = xmas.snow, opacity = 1 }) {
  const frame = useCurrentFrame();
  return (
    <svg width={1080} height={1920} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity }}>
      <defs>
        <radialGradient id={`flake-${seed}`}>
          <stop offset="0%" stopColor={color} stopOpacity="1" />
          <stop offset="55%" stopColor={color} stopOpacity="0.85" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      {Array.from({ length: count }, (_, i) => {
        const depth = random(`${seed}-d${i}`);
        const r = 3 + depth * 9;
        const fall = (1.1 + depth * 3.2) * speed;
        const x0 = random(`${seed}-x${i}`) * 1080;
        const y0 = random(`${seed}-y${i}`) * 1960;
        const y = ((y0 + frame * fall) % 1960) - 20;
        const x = x0 + Math.sin(frame * (0.02 + depth * 0.03) + random(`${seed}-p${i}`) * 6.28) * (10 + depth * 26);
        return <circle key={i} cx={x} cy={y} r={r} fill={`url(#flake-${seed})`} opacity={0.35 + depth * 0.6} />;
      })}
    </svg>
  );
}

const BULBS = [xmas.bulbRed, xmas.bulbGold, xmas.snow];

/**
 * A string of lights across the frame: a sagging wire per span with a bulb
 * hanging at its low point, each twinkling on its own phase.
 */
export function Lights({ y = 70, count = 9, sag = 44, size = 1, wire = 'rgba(0,0,0,0.6)' }) {
  const frame = useCurrentFrame();
  const span = 1080 / count;
  const points = Array.from({ length: count + 1 }, (_, i) => i * span);
  const path = points
    .slice(0, -1)
    .map((x, i) => `${i === 0 ? `M ${x - 20} ${y}` : ''} Q ${x + span / 2} ${y + sag * 2} ${x + span} ${y}`)
    .join(' ');
  return (
    <svg width={1080} height={y + sag + 90 * size} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
      <path d={path} fill="none" stroke={wire} strokeWidth={4} />
      {points.slice(0, -1).map((x, i) => {
        const cx = x + span / 2;
        const cy = y + sag;
        const color = BULBS[i % BULBS.length];
        const twinkle = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(frame * 0.17 + i * 2.1));
        return (
          <g key={i} transform={`translate(${cx} ${cy}) scale(${size})`}>
            <circle cx={0} cy={30} r={44} fill={color} opacity={0.22 * twinkle} />
            <circle cx={0} cy={30} r={26} fill={color} opacity={0.3 * twinkle} />
            <rect x={-8} y={-2} width={16} height={14} rx={3} fill="#2B2B2B" />
            <ellipse cx={0} cy={30} rx={14} ry={20} fill={color} opacity={0.55 + 0.45 * twinkle} />
            <ellipse cx={-4} cy={22} rx={4} ry={7} fill="#FFFFFF" opacity={0.55 * twinkle} />
          </g>
        );
      })}
    </svg>
  );
}

/** The AS bauble, hung on a gold thread from (x, top), swaying. */
export function Bauble({ x, top = 0, length = 180, r = 62, phase = 0, color = xmas.red }) {
  const frame = useCurrentFrame();
  const angle = Math.sin(frame * 0.06 + phase) * 5;
  return (
    <svg
      width={r * 2 + 40}
      height={length + r * 2 + 30}
      style={{
        position: 'absolute',
        left: x - r - 20,
        top,
        overflow: 'visible',
        transform: `rotate(${angle}deg)`,
        transformOrigin: `${r + 20}px 0px`,
        pointerEvents: 'none'
      }}
    >
      <line x1={r + 20} y1={0} x2={r + 20} y2={length} stroke={xmas.gold} strokeWidth={3} />
      <rect x={r + 20 - r * 0.2} y={length - 6} width={r * 0.4} height={r * 0.28} rx={4} fill={xmas.goldDeep} />
      <circle cx={r + 20} cy={length + r} r={r} fill={color} />
      <circle cx={r + 20} cy={length + r} r={r} fill="none" stroke={xmas.gold} strokeWidth={3} />
      <ellipse cx={r + 20 - r * 0.38} cy={length + r * 0.55} rx={r * 0.24} ry={r * 0.16} fill="#FFFFFF" opacity={0.25} />
      <text
        x={r + 20}
        y={length + r + r * 0.33}
        textAnchor="middle"
        fill="#FFFFFF"
        style={{ fontSize: r * 0.9, fontWeight: 900, letterSpacing: -r * 0.05 }}
      >
        AS
      </text>
    </svg>
  );
}

/**
 * A wrapped gift, drawn at (x, y) = the centre of the box's top edge. `lift`
 * raises the lid (px) and `tilt` turns it, for the moment it is opened.
 */
export function Gift({ x, y, w = 200, h = 150, box = xmas.red, ribbon = xmas.gold, lift = 0, tilt = 0, lidOpacity = 1, style }) {
  const lidH = h * 0.26;
  const lidW = w * 1.1;
  const band = w * 0.16;
  return (
    <svg
      width={lidW + 40}
      height={h + lidH + w * 0.5 + Math.abs(lift) + 20}
      viewBox={`${-lidW / 2 - 20} ${-lidH - w * 0.42 - Math.abs(lift) - 10} ${lidW + 40} ${h + lidH + w * 0.5 + Math.abs(lift) + 20}`}
      style={{ position: 'absolute', left: x - lidW / 2 - 20, top: y - lidH - w * 0.42 - Math.abs(lift) - 10, overflow: 'visible', ...style }}
    >
      {/* Box */}
      <rect x={-w / 2} y={0} width={w} height={h} rx={w * 0.03} fill={box} />
      <rect x={-w / 2} y={0} width={w} height={h * 0.12} fill="rgba(0,0,0,0.22)" />
      <rect x={-band / 2} y={0} width={band} height={h} fill={ribbon} />
      {/* Lid, bow and all */}
      <g transform={`translate(0 ${-lift}) rotate(${tilt})`} opacity={lidOpacity}>
        <path
          d={`M 0 ${-lidH} C ${-w * 0.38} ${-lidH - w * 0.42}, ${-w * 0.5} ${-lidH - w * 0.05}, 0 ${-lidH} C ${w * 0.5} ${-lidH - w * 0.05}, ${w * 0.38} ${-lidH - w * 0.42}, 0 ${-lidH} Z`}
          fill={ribbon}
          stroke="rgba(0,0,0,0.18)"
          strokeWidth={3}
        />
        <rect x={-lidW / 2} y={-lidH} width={lidW} height={lidH} rx={w * 0.03} fill={box} />
        <rect x={-lidW / 2} y={-lidH} width={lidW} height={lidH} rx={w * 0.03} fill="rgba(255,255,255,0.10)" />
        <rect x={-band / 2} y={-lidH} width={band} height={lidH} fill={ribbon} />
        <circle cx={0} cy={-lidH} r={band * 0.42} fill={ribbon} stroke="rgba(0,0,0,0.18)" strokeWidth={3} />
      </g>
    </svg>
  );
}

/** A four-point sparkle. */
export function Sparkle({ x, y, size = 40, color = xmas.gold, opacity = 1, rotate = 0 }) {
  const s = size / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${-s} ${-s} ${size} ${size}`}
      style={{ position: 'absolute', left: x - s, top: y - s, opacity, transform: `rotate(${rotate}deg)`, overflow: 'visible' }}
    >
      <path d={`M 0 ${-s} Q ${s * 0.16} ${-s * 0.16} ${s} 0 Q ${s * 0.16} ${s * 0.16} 0 ${s} Q ${-s * 0.16} ${s * 0.16} ${-s} 0 Q ${-s * 0.16} ${-s * 0.16} 0 ${-s} Z`} fill={color} />
    </svg>
  );
}
