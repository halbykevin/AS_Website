// The 30-second app reel: ten beats on a 120 BPM grid, each arriving on a wipe.
//
// Everything is drawn here except the delivery map, a HyperFrames clip rendered
// by scripts/reel30/build.mjs and played back as video. The soundtrack comes from
// scripts/reel30/music.py and is mastered to public/reel30/mix.wav.

import React from 'react';
import { AbsoluteFill, Audio, staticFile } from 'remotion';
import { brand } from '../../brand';
import { baseText } from '../../lib/fonts';
import { Scene } from './kit';
import Spin from './scenes/Spin';
import Spot from './scenes/Spot';
import Dealer from './scenes/Dealer';
import Daily from './scenes/Daily';
import Wallet from './scenes/Wallet';
import Retail from './scenes/Retail';
import Agent from './scenes/Agent';
import Delivery from './scenes/Delivery';
import Events from './scenes/Events';
import Cta from './scenes/Cta';

export default function AppReel30() {
  return (
    <AbsoluteFill style={{ ...baseText, background: brand.ink }}>
      <Scene id="spin">
        <Spin />
      </Scene>
      <Scene id="spot" direction="up" accent={brand.white}>
        <Spot />
      </Scene>
      <Scene id="dealer" direction="left" accent={brand.red}>
        <Dealer />
      </Scene>
      <Scene id="daily" direction="up" accent={brand.amber}>
        <Daily />
      </Scene>
      <Scene id="wallet" direction="right" accent={brand.amber}>
        <Wallet />
      </Scene>
      <Scene id="retail" direction="left" accent={brand.white}>
        <Retail />
      </Scene>
      <Scene id="agent" direction="up" accent={brand.red}>
        <Agent />
      </Scene>
      <Scene id="delivery" direction="right" accent={brand.ink}>
        <Delivery />
      </Scene>
      <Scene id="events" direction="left" accent={brand.amber}>
        <Events />
      </Scene>
      <Scene id="cta" direction="up" accent={brand.white}>
        <Cta />
      </Scene>

      <Audio src={staticFile('reel30/mix.wav')} />
    </AbsoluteFill>
  );
}
