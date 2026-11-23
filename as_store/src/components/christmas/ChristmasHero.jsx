import { GOLD, SNOW } from '@/lib/christmas'
import { GiftIcon, Ornaments, Snow, SnowDrift, Star, XLink } from './Decor.jsx'

// The homepage's Christmas banner: the season's colour, falling snow, baubles
// on the right (the string of lights hangs from the nav — see Nav.jsx), and the gift guide — a button to the
// gift edit plus quick links by budget and by person. Every word and link is
// the admin's (/admin/settings -> Christmas); the decorations are switches.
//
// It is the one block above the product rows while Christmas is on, and the
// rows still lead the page on a phone a thumb's scroll later.
export default function ChristmasHero({ xmas }) {
  const h = xmas?.hero
  if (!h?.enabled) return null
  const chips = Array.isArray(h.chips) ? h.chips : []

  return (
    <section aria-label={h.eyebrow || 'Christmas gift guide'} className="relative overflow-hidden" style={{ background: xmas.color }}>
      {xmas.snow && <Snow className="absolute inset-0 z-[1]" />}
      {xmas.ornaments && <Ornaments className="absolute right-[max(1.5rem,5%)] top-0 z-[2] hidden lg:flex" />}

      <div className="shell-wide relative z-[3] pb-24 pt-16 sm:pb-28 sm:pt-20">
        <div className="max-w-xl">
          {h.eyebrow && (
            <p className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.22em] sm:text-[13px]" style={{ color: GOLD }}>
              <Star className="h-3.5 w-3.5 shrink-0" />
              {h.eyebrow}
            </p>
          )}
          {h.heading && (
            <h2 className="mt-4 text-[2.6rem] font-black leading-[1.02] tracking-[-0.035em] sm:text-6xl lg:text-[4.25rem]" style={{ color: SNOW }}>
              {h.heading}
            </h2>
          )}
          {h.body && (
            <p className="mt-4 max-w-md text-base leading-relaxed sm:text-lg" style={{ color: 'rgba(251,247,240,0.84)' }}>
              {h.body}
            </p>
          )}
          {h.buttonLabel && h.buttonHref && (
            <div className="mt-7">
              <XLink
                href={h.buttonHref}
                className="inline-flex h-12 items-center gap-2.5 rounded-full px-6 text-[15px] font-bold text-as-ink shadow-lg shadow-black/20 transition hover:brightness-105 active:scale-[.98]"
                style={{ background: GOLD }}
              >
                <GiftIcon className="h-[18px] w-[18px]" />
                {h.buttonLabel}
              </XLink>
            </div>
          )}
          {chips.length > 0 && (
            <>
              {h.chipsTitle && (
                <p className="mb-2.5 mt-7 text-xs font-semibold uppercase tracking-[0.16em]" style={{ color: 'rgba(251,247,240,0.72)' }}>
                  {h.chipsTitle}
                </p>
              )}
              <ul className={`flex flex-wrap gap-2.5 ${h.chipsTitle ? '' : 'mt-7'}`}>
                {chips.map((c, i) => (
                  <li key={`${c.href}-${i}`}>
                    <XLink
                      href={c.href}
                      className="inline-flex h-11 items-center rounded-full border px-[18px] text-sm font-medium transition hover:bg-white/10"
                      style={{ borderColor: 'rgba(251,247,240,0.45)', color: SNOW }}
                    >
                      {c.label}
                    </XLink>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <SnowDrift className="absolute -bottom-6 -left-3 -right-3 z-[3] h-12" />
    </section>
  )
}
