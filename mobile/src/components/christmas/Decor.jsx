// The app's Christmas decorations — the website's (as_store/src/components/
// christmas/Decor.jsx) redrawn for React Native: falling snow, a string of
// lights, the AS bauble and the snowy edge that ends a band. All of it is
// decoration only: pointerEvents="none" so nothing swallows a tap meant for
// what is under it, hidden from screen readers, and still — not removed — for
// anyone whose phone asks for reduced motion.
//
// Motion is Reanimated on the UI thread, one clock per piece rather than one
// animation per flake, so a screenful of snow costs a single running timer.

import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { BULBS, GOLD, SNOW } from '@/src/lib/christmas';

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' };

// Park–Miller: the same "random" snow on every render and every device, like
// the website's (where it has to match the server's HTML).
function sequence(n, seed) {
  const out = [];
  let s = seed;
  for (let i = 0; i < n; i++) {
    s = (s * 16807) % 2147483647;
    out.push(s / 2147483647);
  }
  return out;
}

// A clock from 0 to 1 that loops for as long as the piece is on screen, or
// stays put under reduced motion.
function useLoop(duration, { reverse = false, easing = Easing.linear } = {}) {
  const reduce = useReducedMotion();
  const clock = useSharedValue(0);
  useEffect(() => {
    if (reduce) return undefined;
    clock.value = withRepeat(withTiming(1, { duration, easing }), -1, reverse);
    return () => cancelAnimation(clock);
  }, [reduce, duration, reverse, easing, clock]);
  return { clock, still: reduce };
}

/* ---- Snow ----------------------------------------------------------------- */

const FLAKES = sequence(32 * 5, 7);
const FALL_MS = 16000;

function Flake({ r, height, clock, still, color }) {
  const size = 2 + Math.round(r[1] * 4);
  // One or two falls per clock lap (8–16 s each); a whole number of laps keeps
  // the fall seamless where the clock wraps from 1 back to 0.
  const laps = 1 + Math.round(r[3]);
  const phase = r[4];
  const animated = useAnimatedStyle(() => {
    const p = still ? r[4] : (clock.value * laps + phase) % 1;
    return {
      transform: [{ translateY: -8 + p * (height + 16) }, { translateX: Math.sin(p * Math.PI * 4) * 5 }]
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          top: 0,
          left: `${(r[0] * 100).toFixed(2)}%`,
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          opacity: 0.35 + r[2] * 0.55
        },
        animated
      ]}
    />
  );
}

/** Falling snow over whatever it is placed in (give the parent overflow: hidden). */
export function Snow({ count = 20, color = SNOW, style }) {
  const [height, setHeight] = useState(0);
  const { clock, still } = useLoop(FALL_MS);
  const n = Math.min(count, 32);
  return (
    <View pointerEvents="none" {...hidden} style={[StyleSheet.absoluteFill, style]} onLayout={e => setHeight(e.nativeEvent.layout.height)}>
      {height > 0
        ? Array.from({ length: n }, (_, i) => (
            <Flake key={i} r={FLAKES.slice(i * 5, i * 5 + 5)} height={height} clock={clock} still={still} color={color} />
          ))
        : null}
    </View>
  );
}

/* ---- Lights --------------------------------------------------------------- */

export const LIGHTS_HEIGHT = 24;

function Bulb({ i, clock, still, wire }) {
  const color = BULBS[i % BULBS.length];
  const group = i % 3;
  const animated = useAnimatedStyle(() => {
    if (still) return { opacity: 1 };
    const v = group === 1 ? 1 - clock.value : clock.value;
    return { opacity: group === 2 ? 0.75 + 0.25 * v : 0.4 + 0.6 * v };
  });
  return (
    <View style={{ flex: 1, height: LIGHTS_HEIGHT }}>
      <Svg width="100%" height={12} viewBox="0 0 100 12" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
        <Path d="M0 1 Q50 20 100 1" fill="none" stroke={wire} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </Svg>
      <View style={{ position: 'absolute', left: '50%', marginLeft: -2.5, top: 8, width: 5, height: 4, borderRadius: 1, backgroundColor: '#2B2B2B' }} />
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: '50%',
            marginLeft: -4.5,
            top: 11,
            width: 9,
            height: 12,
            borderTopLeftRadius: 4.5,
            borderTopRightRadius: 4.5,
            borderBottomLeftRadius: 5,
            borderBottomRightRadius: 5,
            backgroundColor: color,
            shadowColor: color,
            shadowOpacity: 0.9,
            shadowRadius: 5,
            shadowOffset: { width: 0, height: 0 }
          },
          animated
        ]}
      />
    </View>
  );
}

/** A string of lights across the full width, twinkling in three groups. */
export function Lights({ count = 14, wire = 'rgba(0,0,0,0.5)', style }) {
  const { clock, still } = useLoop(1400, { reverse: true, easing: Easing.inOut(Easing.quad) });
  return (
    <View pointerEvents="none" {...hidden} style={[{ flexDirection: 'row', height: LIGHTS_HEIGHT }, style]}>
      {Array.from({ length: count }, (_, i) => (
        <Bulb key={i} i={i} clock={clock} still={still} wire={wire} />
      ))}
    </View>
  );
}

/* ---- Star, bauble, snow edge --------------------------------------------- */

export function Star({ size = 14, color = GOLD }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...hidden}>
      <Path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill={color} />
    </Svg>
  );
}

/**
 * The AS bauble: AS red, a gold rim, the letters in white — on a string that
 * hangs from the top of its parent and sways (`hanging`), or on its own.
 */
export function AsOrnament({ hanging = false, size = 56, style }) {
  const { clock, still } = useLoop(2600, { reverse: true, easing: Easing.inOut(Easing.sin) });
  const sway = useAnimatedStyle(() => ({ transform: [{ rotate: `${still ? 0 : (clock.value - 0.5) * 8}deg` }] }));
  const w = size;
  const string = hanging ? Math.round(size * 0.8) : 0;
  const h = string + size * 1.3;
  const cy = string + size * 0.18 + size * 0.5 + 4;
  const r = size / 2 - 1;
  const bauble = (
    <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} {...hidden}>
      {hanging ? <Line x1={w / 2} y1={0} x2={w / 2} y2={string + 2} stroke="#D9B565" strokeWidth={1.5} /> : null}
      <Rect x={w / 2 - size * 0.15} y={string} width={size * 0.3} height={size * 0.2} rx={2} fill="#C9A24B" />
      <Circle cx={w / 2} cy={cy} r={r} fill="#A41E22" stroke="#D9B565" strokeWidth={1.5} />
      <Ellipse cx={w / 2 - r * 0.4} cy={cy - r * 0.45} rx={r * 0.24} ry={r * 0.16} fill="#FFFFFF" opacity={0.25} />
      <SvgText x={w / 2} y={cy + size * 0.16} textAnchor="middle" fontSize={size * 0.43} fontWeight="900" letterSpacing={-1.5} fill="#FFFFFF">
        AS
      </SvgText>
    </Svg>
  );
  if (!hanging) return <View style={style}>{bauble}</View>;
  return (
    <Animated.View pointerEvents="none" style={[{ transformOrigin: 'top' }, sway, style]}>
      {bauble}
    </Animated.View>
  );
}

const DRIFT = [40, 32, 46, 36, 42, 30];

/** The scalloped snowy edge that ends a band in the colour of the page under it. */
export function SnowDrift({ color = '#FFFFFF', style }) {
  return (
    <View pointerEvents="none" {...hidden} style={[{ position: 'absolute', left: -10, right: -10, bottom: -22, height: 44, flexDirection: 'row', overflow: 'hidden' }, style]}>
      {Array.from({ length: 40 }, (_, i) => {
        const s = DRIFT[i % DRIFT.length];
        return <View key={i} style={{ width: s, height: s, borderRadius: s / 2, marginTop: (44 - s) / 2, marginRight: -12, backgroundColor: color }} />;
      })}
    </View>
  );
}
