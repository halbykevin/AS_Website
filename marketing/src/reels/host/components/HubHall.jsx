// The hall as the ticketing hub draws it on an event page: GridHall in
// as_ticketing/src/components/SeatMap.jsx, same geometry (22px seats on a 26px
// pitch, 34px row-label gutters), same stage and entrance, same "picked" ring,
// scaled to the width it is given. Taps are drawn here because only the hall
// knows where a seat is.

import React from 'react';
import { interpolate } from 'remotion';
import { clamp01 } from '../kit';
import { hall, look } from '../look';

const SEAT = 22;
const GAP = 4;
const ROW = 26;
const LABEL = 34;
const STEP = SEAT + GAP;

export const hallSize = { width: LABEL * 2 + hall.cols * STEP, height: hall.rows * ROW };

const seatKey = s => `${s.r}-${s.c}`;

/** `picked`: seat keys; `taps`: [{ r, c, t }] with t frames since the tap (negative = finger arriving). */
export default function HubHall({ width, picked = new Set(), taps = [] }) {
  const k = width / hallSize.width;
  const box = a => ({
    position: 'absolute',
    left: LABEL + a.c * STEP,
    top: a.r * ROW,
    width: a.w * STEP - GAP,
    height: a.h * ROW - (ROW - SEAT)
  });

  return (
    <div style={{ width, height: hallSize.height * k }}>
      <div style={{ position: 'relative', ...hallSize, transform: `scale(${k})`, transformOrigin: '0 0' }}>
        {hall.rowLabels.map(({ r, label }) => (
          <React.Fragment key={r}>
            {[0, LABEL + hall.cols * STEP + 4].map(left => (
              <span
                key={left}
                style={{
                  position: 'absolute',
                  left,
                  top: r * ROW,
                  width: LABEL - 6,
                  textAlign: left ? 'left' : 'right',
                  lineHeight: `${SEAT}px`,
                  fontSize: 10,
                  fontWeight: 600,
                  color: 'rgba(56,63,65,0.4)'
                }}
              >
                {label}
              </span>
            ))}
          </React.Fragment>
        ))}

        {hall.areas.map(a =>
          a.kind === 'stage' ? (
            <div
              key="stage"
              style={{
                ...box(a),
                borderRadius: 6,
                background: look.ink,
                color: 'rgba(255,255,255,0.8)',
                fontSize: 10,
                fontWeight: 700,
                letterSpacing: '0.3em',
                textTransform: 'uppercase',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              {a.label}
            </div>
          ) : (
            <div
              key="door"
              style={{
                ...box(a),
                borderRadius: 6,
                border: '2px dashed rgba(5,150,105,0.7)',
                background: '#ECFDF5',
                color: '#047857',
                fontSize: 8,
                fontWeight: 700,
                textTransform: 'uppercase',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              {a.label}
            </div>
          )
        )}

        {hall.seats.map(s => {
          const on = picked.has(seatKey(s));
          return (
            <div
              key={seatKey(s)}
              style={{
                position: 'absolute',
                left: LABEL + s.c * STEP,
                top: s.r * ROW,
                width: SEAT,
                height: SEAT,
                borderRadius: 4,
                background: hall.zones[s.zone].color,
                // ring-2 ring-as-charcoal ring-offset-1, as the hub marks a picked seat.
                boxShadow: on ? `0 0 0 1px #fff, 0 0 0 3px ${look.charcoal}` : 'none',
                transform: on ? 'scale(1.06)' : 'none'
              }}
            />
          );
        })}

        {taps.map(({ r, c, t }) => {
          const cx = LABEL + c * STEP + SEAT / 2;
          const cy = r * ROW + SEAT / 2;
          const arrive = interpolate(t, [-8, 0], [0, 1], clamp01);
          const press = t >= 0 && t < 4 ? 0.82 : 1;
          const leave = interpolate(t, [6, 12], [1, 0], clamp01);
          const ring = interpolate(t, [0, 12], [0, 1], clamp01);
          return (
            <React.Fragment key={`${r}-${c}`}>
              {t >= 0 && t < 12 ? (
                <div
                  style={{
                    position: 'absolute',
                    left: cx - 14 - ring * 26,
                    top: cy - 14 - ring * 26,
                    width: 28 + ring * 52,
                    height: 28 + ring * 52,
                    borderRadius: '50%',
                    border: `2px solid rgba(56,63,65,${0.5 * (1 - ring)})`
                  }}
                />
              ) : null}
              <div
                style={{
                  position: 'absolute',
                  left: cx - 17,
                  top: cy - 17,
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  background: 'rgba(255,255,255,0.55)',
                  border: '2px solid rgba(56,63,65,0.35)',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
                  opacity: arrive * leave,
                  transform: `translate(${(1 - arrive) * 18}px, ${(1 - arrive) * 30}px) scale(${press})`
                }}
              />
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
