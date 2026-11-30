// What every voiced reel shares: the timeline, the wipe between scenes, and the
// headline whose words appear on the frame they are spoken.
//
// A reel keeps its own timeline.json (the one source of its timing, read by its
// music script too) and words.json (Whisper's word frames, from voice.py), and
// binds them here once, in its own kit.jsx:
//
//   export const { Say, Scene, useReelFrame, ... } = createKit(timeline, words);
//
// So the word-sync rules below are written once for every reel in the studio.

import React from 'react';
import { AbsoluteFill, Easing, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { canvas } from '../brand';

/** 120 BPM at 30 fps: one beat is exactly 15 frames. */
export const BEAT = 15;

export const clamp01 = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };

/** 1 on every kick, falling to 0, for things that breathe with the track. */
export const beatPulse = (reelFrame, every = BEAT, decay = 8) =>
  Math.max(0, 1 - (reelFrame % every) / decay);

/**
 * A word pops in slightly before it is heard. Picture ahead of sound reads as
 * in sync. Sound ahead of picture reads as late.
 */
const WORD_LEAD = 2;

function Word({ text, at, reelFrame, style }) {
  const { fps } = useVideoConfig();
  const t = reelFrame - (at - WORD_LEAD);
  const p = spring({ frame: t, fps, config: { damping: 13, stiffness: 280, mass: 0.5 } });
  return (
    <span
      style={{
        display: 'inline-block',
        marginRight: '0.22em',
        opacity: t < 0 ? 0 : interpolate(p, [0, 0.25], [0, 1], clamp01),
        transform: `translateY(${(1 - p) * 26}px) scale(${1.14 - 0.14 * p})`,
        transformOrigin: 'left bottom',
        ...style
      }}
    >
      {text}
    </span>
  );
}

export function createKit(timeline, words) {
  const { fps: FPS, total: TOTAL, wipe: WIPE, scenes: SCENES, cues: CUES } = timeline;

  const sceneOf = id => {
    const scene = SCENES.find(s => s.id === id);
    if (!scene) throw new Error(`No scene "${id}" in the timeline`);
    return scene;
  };

  /** The reel's own frame number, inside a scene whose local clock starts at 0. */
  const useReelFrame = id => useCurrentFrame() + sceneOf(id).start;

  /** Spring that starts at a reel frame, for use inside a scene. */
  const useSpringAt = (id, at, config = { damping: 15, stiffness: 210, mass: 0.7 }) => {
    const frame = useReelFrame(id);
    const { fps } = useVideoConfig();
    return spring({ frame: frame - at, fps, config });
  };

  /** The frame a word of a voice-over line is spoken on. */
  const spokenAt = (line, index) => words[line][index].f;

  /**
   * The headline of a beat. The voice-over and the words on screen are one
   * script, so a muted viewer gets everything the sound gives.
   *
   * `rows` take the line's words in order: { n: how many, size, color, weight,
   * upper, tracking, lineHeight, align, gap, style, wordStyle }. `from` skips
   * the first words of the line, for a line split across two places on screen.
   * `wordStyle` goes on each word, so a row can be a bar that grows word by
   * word as it is spoken (a background, side padding, no margin).
   */
  function Say({ line, id = line, rows, from = 0, style }) {
    const reelFrame = useReelFrame(id);
    const spoken = words[line];
    let cursor = from;
    return (
      <div style={{ position: 'absolute', ...style }}>
        {rows.map((row, rowIndex) => {
          const taken = spoken.slice(cursor, cursor + row.n);
          cursor += row.n;
          const size = row.size;
          return (
            <div
              key={rowIndex}
              style={{
                fontSize: size,
                lineHeight: row.lineHeight ?? 1.02,
                fontWeight: row.weight ?? 900,
                letterSpacing: row.tracking ?? -size * 0.038,
                color: row.color,
                textAlign: row.align,
                whiteSpace: 'nowrap',
                marginTop: row.gap ?? 0,
                ...row.style
              }}
            >
              {taken.map((word, i) => (
                <Word
                  key={i}
                  text={row.upper ? word.w.toUpperCase() : word.w}
                  at={word.f}
                  reelFrame={reelFrame}
                  style={i === taken.length - 1 ? { ...row.wordStyle, marginRight: 0 } : row.wordStyle}
                />
              ))}
            </div>
          );
        })}
      </div>
    );
  }

  /**
   * Each scene arrives as a diagonal shutter with a band of accent colour on its
   * leading edge. Scenes cut on the beat, so a crossfade would blur the one
   * moment that is meant to hit. The outgoing scene keeps playing under the
   * incoming one for the length of the wipe, so there is never a frame of bare
   * background.
   */
  function Scene({ id, direction, accent, children }) {
    const { start, dur } = sceneOf(id);
    const last = start + dur >= TOTAL;
    return (
      <Sequence from={start} durationInFrames={dur + (last ? 0 : WIPE)} premountFor={45}>
        <Shutter direction={direction} accent={accent} wipe={WIPE}>
          {children}
        </Shutter>
      </Sequence>
    );
  }

  return { FPS, TOTAL, WIPE, SCENES, CUES, sceneOf, useReelFrame, useSpringAt, spokenAt, Say, Scene };
}

// --- the wipe ---------------------------------------------------------------

const W = canvas.width;
const H = canvas.height;
const SKEW = 150;

function polygon(direction, edge) {
  switch (direction) {
    case 'left':
      return `polygon(${edge + SKEW}px 0, ${W + 2 * SKEW}px 0, ${W + 2 * SKEW}px ${H}px, ${edge - SKEW}px ${H}px)`;
    case 'right':
      return `polygon(-${2 * SKEW}px 0, ${edge + SKEW}px 0, ${edge - SKEW}px ${H}px, -${2 * SKEW}px ${H}px)`;
    case 'up':
      return `polygon(0 ${edge + SKEW}px, ${W}px ${edge - SKEW}px, ${W}px ${H + 2 * SKEW}px, 0 ${H + 2 * SKEW}px)`;
    default:
      return `polygon(0 -${2 * SKEW}px, ${W}px -${2 * SKEW}px, ${W}px ${edge - SKEW}px, 0 ${edge + SKEW}px)`;
  }
}

const span = direction => (direction === 'left' || direction === 'right' ? W : H);

function edgeAt(direction, t, lead = 0) {
  const length = span(direction);
  const travelsBack = direction === 'left' || direction === 'up';
  const from = travelsBack ? length + SKEW + lead : -SKEW - lead;
  const to = travelsBack ? -SKEW - lead : length + SKEW + lead;
  // The accent band runs ahead of the scene, on the side the edge travels to.
  const offset = travelsBack ? -lead : lead;
  return interpolate(t, [0, 1], [from, to]) + offset;
}

function Shutter({ direction, accent, wipe, children }) {
  const frame = useCurrentFrame();
  if (!direction || frame >= wipe) return <AbsoluteFill>{children}</AbsoluteFill>;

  const t = interpolate(frame, [0, wipe], [0, 1], { ...clamp01, easing: Easing.bezier(0.72, 0, 0.18, 1) });
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: accent, clipPath: polygon(direction, edgeAt(direction, t, 54)) }} />
      <AbsoluteFill style={{ clipPath: polygon(direction, edgeAt(direction, t)) }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
}

/** Slow rotating sunburst, used behind the moments that are a win. */
export function Rays({ color, opacity = 0.16, count = 16, speed = 0.5, x = '50%', y = '50%' }) {
  const frame = useCurrentFrame();
  const slice = 360 / count;
  return (
    <AbsoluteFill
      style={{
        opacity,
        background: `repeating-conic-gradient(from ${frame * speed}deg at ${x} ${y}, ${color} 0deg ${slice / 2}deg, transparent ${slice / 2}deg ${slice}deg)`
      }}
    />
  );
}
