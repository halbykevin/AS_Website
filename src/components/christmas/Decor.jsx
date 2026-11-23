import { Link } from 'react-router-dom'
import { SNOW } from '../../lib/christmas.js'

// The Christmas decorations, as plain markup and inline SVG — no hooks, no
// images, nothing fetched — so they render on the server and in the browser
// alike and cost no requests. Motion is CSS only (the .xmas-* classes in
// index.css), stops for anyone who asked their system for reduced motion,
// and every piece is aria-hidden and ignores the pointer: a decoration must
// never be read aloud or swallow a tap meant for what is under it.
//
// A deliberate copy of the store's (as_store/src/components/christmas/Decor.jsx),
// plus the pieces only this site uses (the bow, holly, a snowflake). Nothing in
// here may read the clock or Math.random(): it is pre-rendered and hydrated.

// Park–Miller: integer arithmetic that stays exact in every JS engine, so the
// "random" snow the server renders is the snow the browser hydrates onto.
function sequence(n, seed) {
  const out = []
  let s = seed
  for (let i = 0; i < n; i++) {
    s = (s * 16807) % 2147483647
    out.push(s / 2147483647)
  }
  return out
}

export function Star({ className = '', color = 'currentColor' }) {
  return (
    <svg viewBox="0 0 24 24" fill={color} aria-hidden="true" className={className}>
      <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" />
    </svg>
  )
}

export function GiftIcon({ className = '' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13" />
      <path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </svg>
  )
}

// A router <Link> for a path on this site and a new tab for anything else.
export function XLink({ href, className, style, children }) {
  if (/^\/(?!\/)/.test(href || '')) {
    return (
      <Link to={href} className={className} style={style}>
        {children}
      </Link>
    )
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className} style={style}>
      {children}
    </a>
  )
}

// Falling snow over whatever it is placed in (give the parent `relative
// overflow-hidden`). Negative delays start every flake mid-fall, so the first
// frame already looks like snow rather than a curtain about to drop.
const FLAKE_RANDOM = sequence(48 * 6, 7)
export function Snow({ count = 48, colors = [SNOW], className = '' }) {
  const n = Math.min(count, 48)
  return (
    <div aria-hidden="true" className={`pointer-events-none ${className}`}>
      {Array.from({ length: n }, (_, i) => {
        const r = FLAKE_RANDOM.slice(i * 6, i * 6 + 6)
        const size = 2 + Math.round(r[1] * 4)
        return (
          <span
            key={i}
            className={`xmas-flake ${i % 3 === 2 ? 'hidden sm:block' : ''}`}
            style={{
              left: `${(r[0] * 100).toFixed(2)}%`,
              width: size,
              height: size,
              background: colors[i % colors.length],
              opacity: (0.35 + r[2] * 0.55).toFixed(2),
              animationDuration: `${(8 + r[3] * 8).toFixed(1)}s`,
              animationDelay: `${(-r[4] * 16).toFixed(1)}s`,
              // Where it rests when motion is reduced (see globals.css).
              '--y': `${(r[5] * 92).toFixed(1)}%`,
            }}
          />
        )
      })}
    </div>
  )
}

// A string of lights: a sagging wire per segment with a bulb at its lowest
// point. Every other bulb drops out on a phone, or the string is a solid bar.
export function Lights({
  count = 30,
  colors = ['#F0484E', '#E8C46A', SNOW],
  wire = 'rgba(0,0,0,0.55)',
  small = false,
  className = '',
}) {
  const bulb = small ? { w: 8, h: 11, top: 11, cap: 8 } : { w: 9, h: 13, top: 14, cap: 10 }
  return (
    <div aria-hidden="true" className={`pointer-events-none flex ${className}`}>
      {Array.from({ length: count }, (_, i) => {
        const c = colors[i % colors.length]
        return (
          <div key={i} className={`relative min-w-0 flex-1 ${i % 2 ? 'hidden sm:block' : ''}`} style={{ height: bulb.top }}>
            <svg viewBox="0 0 100 14" preserveAspectRatio="none" className="absolute inset-x-0 top-0 w-full overflow-visible" style={{ height: bulb.top }}>
              <path d="M0 1 Q50 24 100 1" fill="none" stroke={wire} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            </svg>
            <span className="absolute left-1/2 h-[5px] w-[5px] rounded-[1px] bg-[#2B2B2B]" style={{ top: bulb.cap - 1, marginLeft: -2.5 }} />
            <span
              className="xmas-bulb absolute left-1/2"
              style={{
                top: bulb.top,
                width: bulb.w,
                height: bulb.h,
                marginLeft: -bulb.w / 2,
                background: c,
                boxShadow: `0 0 12px 3px ${c}88`,
                borderRadius: '50% 50% 50% 50% / 40% 40% 60% 60%',
                animationDelay: `${((i % 5) * 0.45).toFixed(2)}s`,
              }}
            />
          </div>
        )
      })}
    </div>
  )
}

// The scalloped white edge that ends a dark Christmas band in "snow". Place it
// at the band's bottom edge; the band's overflow-hidden cuts the lower halves.
const DRIFT = [46, 38, 52, 42, 48, 36]
export function SnowDrift({ color = '#FFFFFF', className = '' }) {
  return (
    <div aria-hidden="true" className={`pointer-events-none flex overflow-hidden ${className}`}>
      {Array.from({ length: 72 }, (_, i) => {
        const s = DRIFT[i % DRIFT.length]
        return (
          <span
            key={i}
            className="shrink-0 rounded-full"
            style={{ width: s, height: s, marginTop: (48 - s) / 2, marginRight: -14, background: color }}
          />
        )
      })}
    </div>
  )
}

// The AS bauble: AS red, a gold rim, the letters in white.
export function AsOrnament({ className = '' }) {
  return (
    <svg viewBox="0 0 56 72" aria-hidden="true" className={className}>
      <rect x="20" y="0" width="16" height="11" rx="2" fill="#C9A24B" />
      <circle cx="28" cy="42" r="28" fill="#A41E22" />
      <circle cx="28" cy="42" r="28" fill="none" stroke="#D9B565" strokeWidth="1.5" />
      <text x="28" y="52" textAnchor="middle" fontFamily="Inter, system-ui, sans-serif" fontSize="25" fontWeight="900" letterSpacing="-1.5" fill="#FFFFFF">
        AS
      </text>
    </svg>
  )
}

// Five baubles on strings, hung from the top edge of their parent, each
// swaying on its own beat. `compact` is the trio used on the popup.
export function Ornaments({ compact = false, className = '' }) {
  const star = (
    <svg width="70" height="170" viewBox="0 0 70 170">
      <line x1="35" y1="0" x2="35" y2="112" stroke="#D9B565" strokeWidth="1.5" />
      <path d="M35 112L41.47 129.1L59.73 129.97L45.46 141.4L50.28 159.03L35 149L19.72 159.03L24.54 141.4L10.27 129.97L28.53 129.1Z" fill="#D9B565" />
    </svg>
  )
  const gold = (
    <svg width="90" height="200" viewBox="0 0 90 200">
      <line x1="45" y1="0" x2="45" y2="110" stroke="#D9B565" strokeWidth="1.5" />
      <rect x="37" y="106" width="16" height="11" rx="2" fill="#B88F3A" />
      <circle cx="45" cy="150" r="34" fill="#D9B565" />
      <ellipse cx="45" cy="150" rx="34" ry="7" fill="none" stroke={SNOW} strokeWidth="3" />
      <circle cx="33" cy="137" r="7" fill="#FFFFFF" opacity="0.35" />
    </svg>
  )
  const as = (h) => (
    <svg width="140" height={h} viewBox={`0 0 140 ${h}`}>
      <line x1="70" y1="0" x2="70" y2={h - 134} stroke="#D9B565" strokeWidth="1.5" />
      <rect x="58" y={h - 140} width="24" height="15" rx="3" fill="#C9A24B" />
      <circle cx="70" cy={h - 66} r="62" fill="#A41E22" />
      <circle cx="70" cy={h - 66} r="62" fill="none" stroke="#D9B565" strokeWidth="2" />
      <ellipse cx="46" cy={h - 94} rx="14" ry="10" fill="#FFFFFF" opacity="0.22" />
      <text x="70" y={h - 46} textAnchor="middle" fontFamily="Inter, system-ui, sans-serif" fontSize="54" fontWeight="900" letterSpacing="-3" fill="#FFFFFF">
        AS
      </text>
    </svg>
  )
  const cream = (
    <svg width="76" height="170" viewBox="0 0 76 170">
      <line x1="38" y1="0" x2="38" y2="104" stroke="#D9B565" strokeWidth="1.5" />
      <rect x="31" y="100" width="14" height="10" rx="2" fill="#B88F3A" />
      <circle cx="38" cy="138" r="28" fill={SNOW} />
      {[
        [28, 128],
        [46, 132],
        [34, 146],
        [52, 148],
        [22, 144],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="3.5" fill="#A41E22" />
      ))}
    </svg>
  )
  const red = (
    <svg width="100" height="290" viewBox="0 0 100 290">
      <line x1="50" y1="0" x2="50" y2="194" stroke="#D9B565" strokeWidth="1.5" />
      <rect x="41" y="190" width="18" height="12" rx="2" fill="#B88F3A" />
      <circle cx="50" cy="240" r="40" fill="#82161A" />
      <polyline points="12,240 22,232 32,240 42,232 52,240 62,232 72,240 82,232 88,237" fill="none" stroke="#D9B565" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="36" cy="226" r="7" fill="#FFFFFF" opacity="0.25" />
    </svg>
  )

  const hang = (node, duration, key) => (
    <div key={key} className="xmas-sway" style={{ animationDuration: duration }}>
      {node}
    </div>
  )

  return (
    <div aria-hidden="true" className={`pointer-events-none items-start ${compact ? 'gap-6' : 'gap-5'} ${className}`}>
      {compact
        ? [hang(star, '6.5s', 's'), hang(as(250), '8s', 'a'), hang(cream, '5.5s', 'c')]
        : [hang(star, '7s', 's'), hang(gold, '6s', 'g'), hang(as(330), '8s', 'a'), hang(cream, '5.5s', 'c'), hang(red, '7.5s', 'r')]}
    </div>
  )
}

// The bow that wraps the store panel like a present.
export function Bow({ className = '' }) {
  return (
    <svg viewBox="0 0 132 104" aria-hidden="true" className={`pointer-events-none ${className}`}>
      <path d="M60 50 L40 98 L52 92 L58 102 L66 56Z" fill="#82161A" stroke="#D9B565" strokeWidth="2" strokeLinejoin="round" />
      <path d="M72 50 L92 98 L80 92 L74 102 L66 56Z" fill="#82161A" stroke="#D9B565" strokeWidth="2" strokeLinejoin="round" />
      <path d="M60 46 C30 6 0 20 10 44 C18 62 44 56 60 46Z" fill="#A41E22" stroke="#D9B565" strokeWidth="2" />
      <path d="M72 46 C102 6 132 20 122 44 C114 62 88 56 72 46Z" fill="#A41E22" stroke="#D9B565" strokeWidth="2" />
      <path d="M56 44 C40 26 24 28 22 40" fill="none" stroke="#82161A" strokeWidth="3" strokeLinecap="round" />
      <path d="M76 44 C92 26 108 28 110 40" fill="none" stroke="#82161A" strokeWidth="3" strokeLinecap="round" />
      <rect x="56" y="37" width="20" height="19" rx="6" fill="#A41E22" stroke="#D9B565" strokeWidth="2" />
    </svg>
  )
}

// A sprig of holly: two leaves, three berries.
export function Holly({ className = '' }) {
  return (
    <svg viewBox="0 0 92 64" aria-hidden="true" className={`pointer-events-none ${className}`}>
      <path d="M44 40 C36 22 18 14 4 18 C10 22 8 28 14 30 C10 34 14 40 20 38 C22 44 30 44 32 40 C36 44 42 44 44 40Z" fill="#1F4D3A" />
      <path d="M48 40 C56 22 74 14 88 18 C82 22 84 28 78 30 C82 34 78 40 72 38 C70 44 62 44 60 40 C56 44 50 44 48 40Z" fill="#2E6A4F" />
      <circle cx="40" cy="46" r="6" fill="#A41E22" />
      <circle cx="52" cy="46" r="6" fill="#C53A3F" />
      <circle cx="46" cy="55" r="6" fill="#A41E22" />
      <circle cx="38" cy="44" r="1.6" fill="#FFFFFF" opacity="0.6" />
    </svg>
  )
}

export function Snowflake({ className = '', color = '#D9B565' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" className={`pointer-events-none ${className}`}>
      <path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7" />
      <path d="m9 3.5 3 2 3-2M9 20.5l3-2 3 2" />
    </svg>
  )
}
