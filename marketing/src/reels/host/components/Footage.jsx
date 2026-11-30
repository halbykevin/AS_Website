// One clip of live-action footage, full frame, with the reel's grade on it.
//
// The clips (public/host/footage/, cut by scripts/host/footage.mjs) come from
// four different shoots, so the grade is what makes them one night out: a
// little more contrast, a red cast in the brand's colour, darker at the top
// where the headline sits and at the bottom where Instagram draws its own
// caption. It lives here rather than in ffmpeg so a clip can be re-cut without
// re-deciding its look.

import React from 'react';
import { AbsoluteFill, OffthreadVideo, staticFile, useCurrentFrame } from 'remotion';
import { look } from '../look';

export default function Footage({ id, push = 0.05, dim = 0, blur = 0, tint = 0.28, top = 0.78, punch = 0 }) {
  const frame = useCurrentFrame();
  // A slow push-in, plus a kick on the cut that settles over a few frames.
  const kick = punch * Math.max(0, 1 - frame / 7) ** 2;
  const scale = 1 + push * (frame / 30) + kick + (blur ? 0.06 : 0);
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: look.ink }}>
      <OffthreadVideo
        src={staticFile(`host/footage/${id}.mp4`)}
        muted
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${scale})`,
          filter: `contrast(1.08) saturate(1.06) brightness(${0.94 - dim * 0.5})${blur ? ` blur(${blur}px)` : ''}`
        }}
      />
      <AbsoluteFill style={{ background: look.red, mixBlendMode: 'soft-light', opacity: tint }} />
      <AbsoluteFill
        style={{
          background: `linear-gradient(180deg, rgba(12,13,14,${top}) 0%, rgba(12,13,14,${top * 0.85}) 20%, rgba(12,13,14,${top * 0.4}) 34%, rgba(12,13,14,0) 48%, rgba(12,13,14,0) 66%, rgba(12,13,14,0.62) 100%)`
        }}
      />
      {dim ? <AbsoluteFill style={{ background: look.ink, opacity: dim }} /> : null}
    </AbsoluteFill>
  );
}

/** A white flash on a cut, gone in four frames. */
export function Flash({ strength = 0.55 }) {
  const frame = useCurrentFrame();
  const opacity = strength * Math.max(0, 1 - frame / 4);
  return opacity > 0 ? <AbsoluteFill style={{ background: '#fff', opacity }} /> : null;
}
