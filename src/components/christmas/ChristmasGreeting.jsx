import { useContent } from '../../store/content.jsx'
import { christmasOf, SNOW } from '../../lib/christmas.js'
import { AsOrnament } from './Decor.jsx'

// The season's greeting: a rounded band in the season's colour (the same
// radius as the homepage panels) directly above the footer on every page,
// while Christmas is on. Its words are the admin's — Site Settings -> Christmas.
export default function ChristmasGreeting() {
  const xmas = christmasOf(useContent())
  const g = xmas?.greeting
  if (!g?.enabled || !(g.heading || g.body)) return null

  return (
    <div className="px-2 pb-3 sm:px-4 sm:pb-5">
      <section
        aria-label="Season's greetings"
        className="rounded-[28px] sm:rounded-[36px]"
        style={{ background: xmas.color, color: SNOW }}
      >
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-7 sm:gap-5 sm:px-9 sm:py-8">
          <AsOrnament className="h-16 w-12 shrink-0 sm:h-[72px] sm:w-14" />
          <div className="min-w-0">
            {g.heading && <p className="text-xl font-extrabold leading-tight tracking-[-0.02em] sm:text-[26px]">{g.heading}</p>}
            {g.body && (
              <p className="mt-1.5 text-sm leading-relaxed sm:text-[15px]" style={{ color: 'rgba(251,247,240,0.84)' }}>
                {g.body}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
