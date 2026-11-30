// "A concert. A gaming tournament. A big game. Anything you want."
//
// Three hard cuts, each on the first word of its phrase, then four flashes on
// eighth-ish beats for "anything". The footage is all Mixkit Free-licence (see
// src/reels/host/footage.json), chosen with no brand, logo or game screen in
// shot. Only the phrase being spoken is on screen: three captions stacked up
// would be three things to read in four seconds.

import React from 'react';
import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';
import Footage, { Flash } from '../components/Footage';
import { BAR, look } from '../look';
import { Say, WIPE, cue, sceneOf } from '../kit';

const ID = 'hook';
const FLASHES = ['festival', 'match', 'dj', 'disco'];
// The disco balls are near-white; the red under them needs the room darker.
const DIM = { disco: 0.3 };
const SHADOW = { textShadow: '0 6px 28px rgba(0,0,0,0.75)' };

function Shown({ from, to, children }) {
  const frame = useCurrentFrame();
  return frame >= from && frame < to ? children : null;
}

function Cut({ from, to, id, punch = 0.08, flash = 0.35, dim = 0 }) {
  return (
    <Sequence from={from} durationInFrames={to - from}>
      <Footage id={id} punch={punch} top={0.86} dim={dim} />
      <Flash strength={flash} />
    </Sequence>
  );
}

export default function Hook() {
  const tournament = cue('cutTournament');
  const game = cue('cutGame');
  const anything = cue('flashFrom');
  const end = sceneOf(ID).dur + WIPE;
  const step = (sceneOf(ID).dur - anything) / FLASHES.length;
  const text = { left: 76, right: 76, top: 214 };

  return (
    <AbsoluteFill style={{ background: look.ink }}>
      <Cut from={0} to={tournament} id="concert" punch={0.04} flash={0.25} />
      <Cut from={tournament} to={game} id="tournament" />
      <Cut from={game} to={anything} id="game" />
      {FLASHES.map((id, i) => {
        const from = Math.round(anything + i * step);
        const to = i === FLASHES.length - 1 ? end : Math.round(anything + (i + 1) * step);
        return <Cut key={id} from={from} to={to} id={id} punch={0.1} flash={0.3} dim={DIM[id] ?? 0} />;
      })}

      <Shown from={0} to={tournament}>
        <Say line="concert" id={ID} style={text} rows={[{ n: 2, size: 156, color: look.white, style: SHADOW }]} />
      </Shown>
      <Shown from={tournament} to={game}>
        <Say
          line="tournament"
          id={ID}
          style={text}
          rows={[
            { n: 2, size: 156, color: look.white, style: SHADOW },
            { n: 1, size: 138, color: look.white, gap: 14, wordStyle: BAR }
          ]}
        />
      </Shown>
      <Shown from={game} to={anything}>
        <Say line="game" id={ID} style={text} rows={[{ n: 3, size: 156, color: look.white, style: SHADOW }]} />
      </Shown>
      <Shown from={anything} to={end}>
        <Say
          line="anything"
          id={ID}
          style={text}
          rows={[
            { n: 1, size: 156, color: look.white, style: SHADOW },
            { n: 2, size: 156, color: look.white, gap: 14, wordStyle: BAR }
          ]}
        />
      </Shown>
    </AbsoluteFill>
  );
}
