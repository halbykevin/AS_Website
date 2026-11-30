// The Christmas reel: 24 seconds on a 120 BPM grid, six beats on wipes.
//
// One item a day through December on Instagram, and the Daily Spin in the app
// for a chance at a free event ticket or a discount on the day's item.
//
// Everything is drawn here except the advent calendar, a HyperFrames clip
// rendered by scripts/xmas/build.mjs and played back as video. The soundtrack
// (an original arrangement of Jingle Bells, synthesized) comes from
// scripts/xmas/music.py and is mastered to public/xmas/mix.wav.

import React from 'react';
import { AbsoluteFill, Audio, staticFile } from 'remotion';
import { baseText } from '../../lib/fonts';
import { xmas } from './campaign';
import { Scene } from './kit';
import Hook from './scenes/Hook';
import Calendar from './scenes/Calendar';
import Reveal from './scenes/Reveal';
import Spin from './scenes/Spin';
import Discount from './scenes/Discount';
import Cta from './scenes/Cta';

export default function ChristmasReel() {
  return (
    <AbsoluteFill style={{ ...baseText, background: xmas.green }}>
      <Scene id="hook">
        <Hook />
      </Scene>
      <Scene id="calendar" direction="up" accent={xmas.gold}>
        <Calendar />
      </Scene>
      <Scene id="reveal" direction="left" accent={xmas.red}>
        <Reveal />
      </Scene>
      <Scene id="spin" direction="up" accent={xmas.snow}>
        <Spin />
      </Scene>
      <Scene id="discount" direction="right" accent={xmas.gold}>
        <Discount />
      </Scene>
      <Scene id="cta" direction="up" accent={xmas.red}>
        <Cta />
      </Scene>

      <Audio src={staticFile('xmas/mix.wav')} />
    </AbsoluteFill>
  );
}
