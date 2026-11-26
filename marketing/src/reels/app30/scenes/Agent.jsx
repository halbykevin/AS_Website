// "AS Agent helps you out": the assistant screen, drawn from mobile/app/assistant.jsx.
//
// The customer's words sit in brand red, the answer on a neutral card, "Looking…"
// while it works, products in a horizontal rail of real tiles, and the composer's
// real placeholder. The header reads "Assistant" because that is what the app
// calls it, whatever the headline calls it. Answers are grounded, so a tile here
// is a real row at its real price, and both are under the budget asked for.
//
// The phone is enlarged and runs off the bottom of the frame with the keyboard up,
// which is what this screen looks like mid-question. That puts the composer above
// Instagram's caption overlay, and makes the thread big enough to read on a phone.

import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import { brand } from '../../../brand';
import Icon from '../../../components/Icon';
import Phone from '../../../components/Phone';
import { pick } from '../../../lib/catalogue';
import { CUES, Say, clamp01, sceneOf, useReelFrame, useSpringAt } from '../kit';
import { AppTile } from './Retail';

const ID = 'agent';
const QUESTION = 'I need a laptop under $800 for work';
const SCALE = 1.28;
const PHONE_TOP = 372;
// Unscaled height of the thread, so the composer's bottom edge lands at y≈1530.
const THREAD = 672;

const KEY_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

function Bubble({ mine, children, muted, at }) {
  const enter = useSpringAt(ID, at, { damping: 15, stiffness: 240, mass: 0.6 });
  return (
    <div
      style={{
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: '86%',
        padding: '14px 20px',
        borderRadius: 26,
        borderBottomRightRadius: mine ? 8 : 26,
        borderBottomLeftRadius: mine ? 26 : 8,
        background: mine ? brand.red : '#ECEEF0',
        color: mine ? brand.white : muted ? 'rgba(21,24,26,0.5)' : brand.ink,
        fontSize: 30,
        lineHeight: 1.26,
        fontWeight: 600,
        opacity: interpolate(enter, [0, 0.4], [0, 1], clamp01),
        transform: `translateY(${(1 - enter) * 22}px) scale(${interpolate(enter, [0, 1], [0.92, 1])})`,
        transformOrigin: mine ? 'right bottom' : 'left bottom'
      }}
    >
      {children}
    </div>
  );
}

function Rail({ at, tiles }) {
  const first = useSpringAt(ID, at[0], { damping: 15, stiffness: 220, mass: 0.6 });
  const second = useSpringAt(ID, at[1], { damping: 15, stiffness: 220, mass: 0.6 });
  const styles = [first, second].map(p => ({
    opacity: interpolate(p, [0, 0.4], [0, 1], clamp01),
    transform: `translateX(${(1 - p) * 70}px)`
  }));
  return (
    <div style={{ display: 'flex', gap: 12, marginRight: -30 }}>
      {tiles.map((product, i) => (
        <div key={product.id} style={styles[i]}>
          <AppTile product={product} width={252} />
        </div>
      ))}
    </div>
  );
}

function Keyboard({ pressed }) {
  return (
    <div style={{ flex: 1, background: '#D5D8DD', padding: '12px 6px 0' }}>
      {KEY_ROWS.map(row => (
        <div key={row} style={{ display: 'flex', justifyContent: 'center', gap: 6, marginBottom: 10 }}>
          {[...row].map(letter => (
            <div
              key={letter}
              style={{
                width: 45,
                height: 58,
                borderRadius: 8,
                background: letter === pressed ? brand.gray : brand.white,
                boxShadow: '0 1px 0 rgba(0,0,0,0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 24,
                fontWeight: 500,
                color: brand.ink
              }}
            >
              {letter}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function Agent() {
  const frame = useReelFrame(ID);
  const body = useSpringAt(ID, sceneOf(ID).start + 1, { damping: 18, stiffness: 150, mass: 0.9 });
  const [typeFrom, typeTo] = CUES.agentTyping;

  const typed = Math.round(interpolate(frame, [typeFrom, typeTo], [0, QUESTION.length], clamp01));
  const sent = frame >= CUES.agentSend;
  const answered = frame >= CUES.agentReply;
  const typing = !sent && typed > 0;
  const pressed = typing && typed < QUESTION.length ? QUESTION[typed].toUpperCase() : null;

  const tiles = [pick('omnibook 16z'), pick('zbook firefly')];

  return (
    <AbsoluteFill style={{ background: brand.fog, overflow: 'hidden' }}>
      <AbsoluteFill style={{ background: `radial-gradient(90% 40% at 50% 62%, rgba(164,30,34,0.14), rgba(164,30,34,0) 74%)` }} />

      <Say
        line="agent"
        id={ID}
        style={{ left: 70, top: 172 }}
        rows={[
          { n: 5, size: 78, color: brand.ink },
          { n: 5, size: 82, color: brand.red, gap: 2 }
        ]}
      />

      <div style={{ position: 'absolute', inset: 0, transform: `scale(${SCALE})`, transformOrigin: `540px ${PHONE_TOP}px` }}>
        <Phone enter={body} y={PHONE_TOP} statusTint={brand.white} background={brand.ink}>
          <div
            style={{
              flexShrink: 0,
              height: 74,
              background: brand.ink,
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              padding: '0 18px'
            }}
          >
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke={brand.white} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 5l-7 7 7 7" />
            </svg>
            <span style={{ flex: 1, fontSize: 28, fontWeight: 700, color: brand.white, letterSpacing: -0.4 }}>Assistant</span>
            <Icon name="bag" size={30} color={brand.white} />
          </div>

          <div
            style={{
              flexShrink: 0,
              height: THREAD,
              background: brand.white,
              padding: '16px 18px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              gap: 12,
              overflow: 'hidden'
            }}
          >
            {sent ? (
              <Bubble mine at={CUES.agentSend}>
                {QUESTION}
              </Bubble>
            ) : null}
            {sent && !answered ? (
              <Bubble muted at={CUES.agentSend + 4}>
                Looking…
              </Bubble>
            ) : null}
            {answered ? <Bubble at={CUES.agentReply}>Two that fit your budget:</Bubble> : null}
            {answered ? <Rail at={CUES.agentTiles} tiles={tiles} /> : null}
          </div>

          <div
            style={{
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 14px',
              background: brand.white,
              borderTop: '1px solid rgba(21,24,26,0.1)'
            }}
          >
            <div
              style={{
                flex: 1,
                minWidth: 0,
                height: 56,
                borderRadius: 20,
                border: '1.5px solid rgba(21,24,26,0.14)',
                display: 'flex',
                alignItems: 'center',
                padding: '0 14px',
                fontSize: 21,
                fontWeight: 500,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                color: typing ? brand.ink : 'rgba(21,24,26,0.42)'
              }}
            >
              {typing ? QUESTION.slice(0, typed) : 'Ask about a product, a budget…'}
            </div>
            <div
              style={{
                width: 56,
                height: 56,
                flexShrink: 0,
                borderRadius: 28,
                background: typing ? brand.red : '#ECEEF0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Icon name="arrowRight" size={28} color={typing ? brand.white : 'rgba(21,24,26,0.4)'} strokeWidth={2.4} />
            </div>
          </div>

          <Keyboard pressed={pressed} />
        </Phone>
      </div>
    </AbsoluteFill>
  );
}
