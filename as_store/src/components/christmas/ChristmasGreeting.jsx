import { christmasOf, SNOW } from '@/lib/christmas'
import { AsOrnament, XLink } from './Decor.jsx'

// The season's greeting, a band in the season's colour directly above the
// footer on every page while Christmas is on. The shop's address and hours are
// the footer's job, just below — this says hello and points at the gift edit.
export default function ChristmasGreeting({ settings }) {
  const xmas = christmasOf(settings)
  const g = xmas?.greeting
  if (!g?.enabled || !(g.heading || g.body)) return null
  const h = xmas.hero || {}

  return (
    <section aria-label="Season's greetings" style={{ background: xmas.color, color: SNOW }}>
      <div className="shell-wide flex flex-wrap items-center justify-between gap-5 py-8 sm:py-10">
        <div className="flex min-w-0 items-center gap-4 sm:gap-5">
          <AsOrnament className="h-16 w-12 shrink-0 sm:h-[72px] sm:w-14" />
          <div className="min-w-0">
            {g.heading && <p className="text-xl font-extrabold leading-tight tracking-[-0.02em] sm:text-[28px]">{g.heading}</p>}
            {g.body && (
              <p className="mt-1.5 text-sm leading-relaxed sm:text-[15px]" style={{ color: 'rgba(251,247,240,0.84)' }}>
                {g.body}
              </p>
            )}
          </div>
        </div>
        {h.buttonLabel && h.buttonHref && (
          <XLink
            href={h.buttonHref}
            className="inline-flex h-11 items-center rounded-full border px-5 text-sm font-semibold transition hover:bg-white/10"
            style={{ borderColor: 'rgba(251,247,240,0.5)', color: SNOW }}
          >
            {h.buttonLabel}
          </XLink>
        )}
      </div>
    </section>
  )
}
