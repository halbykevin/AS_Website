// The event-hosting reel: 30 seconds on a 120 BPM grid, seven beats on wipes.
//
// AS Company now hosts events (a concert, a gaming tournament, a big game,
// anything), and builds the digital side of them: the stage and seat map, the
// tickets sold online with a QR code each, the scanning at the door.
//
// The live action is Mixkit Free-licence footage fetched by yt-dlp and cut to
// 9:16 by ffmpeg (src/reels/host/footage.json, scripts/host/footage.mjs). The
// hall beat is HyperFrames (hyperframes/hall/), the voice is Kokoro timed by
// Whisper, the music is synthesized (scripts/host/music.py), and everything else
// is drawn here, from the product's own designs.

import React from 'react';
import { AbsoluteFill, Audio, staticFile } from 'remotion';
import { baseText } from '../../lib/fonts';
import { look } from './look';
import { Scene } from './kit';
import Hook from './scenes/Hook';
import Host from './scenes/Host';
import Hall from './scenes/Hall';
import Tickets from './scenes/Tickets';
import Door from './scenes/Door';
import Rest from './scenes/Rest';
import Cta from './scenes/Cta';

export default function HostReel() {
  return (
    <AbsoluteFill style={{ ...baseText, background: look.ink }}>
      <Scene id="hook">
        <Hook />
      </Scene>
      <Scene id="host" direction="up" accent={look.red}>
        <Host />
      </Scene>
      <Scene id="hall" direction="left" accent={look.hot}>
        <Hall />
      </Scene>
      <Scene id="tickets" direction="up" accent={look.red}>
        <Tickets />
      </Scene>
      <Scene id="door" direction="right" accent={look.admit}>
        <Door />
      </Scene>
      <Scene id="rest" direction="up" accent={look.red}>
        <Rest />
      </Scene>
      <Scene id="cta" direction="left" accent={look.whatsapp}>
        <Cta />
      </Scene>

      <Audio src={staticFile('host/mix.wav')} />
    </AbsoluteFill>
  );
}
