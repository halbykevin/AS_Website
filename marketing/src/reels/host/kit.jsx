// The hosting reel's kit: the studio's shared one (src/lib/reelKit.jsx), bound
// to this reel's timeline and voice, plus `cue()`.
//
// A cue in timeline.json is either a frame or { line, word, offset }: "the frame
// this word is spoken, plus offset". So when the voice is re-recorded, every
// moment pinned to a word moves with it. scripts/host/music.py and
// scripts/host/build.mjs (which times the HyperFrames hall) resolve cues the
// same way, so the sound and the hall move too.

import { BEAT, Rays, beatPulse, clamp01, createKit } from '../../lib/reelKit';
import timeline from './timeline.json';
import words from './words.json';

export { BEAT, Rays, beatPulse, clamp01 };

export const { FPS, TOTAL, WIPE, SCENES, CUES, sceneOf, useReelFrame, useSpringAt, spokenAt, Say, Scene } =
  createKit(timeline, words);

export function cue(name) {
  const value = timeline.cues[name];
  if (value === undefined) throw new Error(`No cue "${name}" in the timeline`);
  if (typeof value === 'number') return value;
  return Math.round(words[value.line][value.word].f + (value.offset ?? 0));
}
