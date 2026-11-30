// The 30-second reel's kit: the studio's shared one (src/lib/reelKit.jsx),
// bound to this reel's timeline and voice.
//
// timeline.json is the one source of timing. The picture reads it here, and
// scripts/reel30/music.py reads the same file for the sound effects, so a moved
// cue moves its sound with it. words.json comes from Whisper via voice.py.

import { BEAT, Rays, beatPulse, clamp01, createKit } from '../../lib/reelKit';
import timeline from './timeline.json';
import words from './words.json';

export { BEAT, Rays, beatPulse, clamp01 };

export const WHEEL = timeline.wheel;

export const { FPS, TOTAL, WIPE, SCENES, CUES, sceneOf, useReelFrame, useSpringAt, spokenAt, Say, Scene } =
  createKit(timeline, words);
