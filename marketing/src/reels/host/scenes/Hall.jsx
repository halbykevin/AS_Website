// "We design your stage and seat map, seat by seat,": plays the hall rendered
// by HyperFrames from hyperframes/hall/index.html. The hall, its seats and
// their timing live there.

import React from 'react';
import { AbsoluteFill, OffthreadVideo, staticFile } from 'remotion';

export default function Hall() {
  return (
    <AbsoluteFill>
      <OffthreadVideo src={staticFile('host/hall.mp4')} muted />
    </AbsoluteFill>
  );
}
