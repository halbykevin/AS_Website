// "Delivered all over Lebanon": plays the map clip rendered by HyperFrames from
// hyperframes/delivery/index.html. Timing, cities and the map shape live there.

import React from 'react';
import { AbsoluteFill, OffthreadVideo, staticFile } from 'remotion';

export default function Delivery() {
  return (
    <AbsoluteFill>
      <OffthreadVideo src={staticFile('reel30/delivery.mp4')} muted />
    </AbsoluteFill>
  );
}
