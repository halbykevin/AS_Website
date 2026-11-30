// "From December 1st to the 31st, a new item every day": plays the advent
// calendar rendered by HyperFrames from hyperframes/calendar/index.html. The
// doors, the month's layout and their timing live there.

import React from 'react';
import { AbsoluteFill, OffthreadVideo, staticFile } from 'remotion';

export default function Calendar() {
  return (
    <AbsoluteFill>
      <OffthreadVideo src={staticFile('xmas/calendar.mp4')} muted />
    </AbsoluteFill>
  );
}
