import EventsLink, { eventsHref } from './EventsLink.jsx'
import BannerCta from './BannerCta.jsx'
import { useContent } from '../store/content.jsx'
import { christmasOf } from '../lib/christmas.js'
import { Snowflake } from './christmas/Decor.jsx'

// The events panel on the homepage: the AS Ticketing Hub logo, and nothing
// else. Tapping it opens the ticketing platform (settings.ticketingUrl, or
// /events while that is empty) — see EventsLink.
//
// This replaced an admin-managed carousel of event artwork. Events moved to
// ticketing.as.com.lb, so the panel's job changed from "show what's on" to
// "point at where what's on now lives", and a rotating gallery of individual
// events would have competed with that rather than served it.
//
// Keeps the geometry of the two panels beside it: the same admin-set 16:N
// aspect ratio, the same corner radius and shadow, and `fill` to stretch to the
// desktop bento cell's height instead of imposing its own ratio.
export default function TicketingPanel({ height, fill = false }) {
  const ratio = Number(height) > 0 ? Number(height) : 6
  const content = useContent()
  const { ticketingUrl } = content
  // Christmas: a label in the season's colour and two gold snowflakes.
  const xmas = christmasOf(content)

  return (
    <section aria-label="Events" className={`relative w-full ${fill ? 'h-full' : ''}`}>
      <EventsLink
        className={`group relative flex w-full items-center justify-center overflow-hidden rounded-[28px] bg-white shadow-2xl shadow-black/10 ring-1 ring-black/[0.04] transition-shadow duration-500 hover:shadow-black/20 motion-safe:animate-pulse-soft hover:[animation-play-state:paused] sm:rounded-[36px] ${
          fill ? 'h-full' : ''
        }`}
        style={
          fill
            ? { animationDelay: '-1.3s' }
            : { animationDelay: '-1.3s', aspectRatio: `16 / ${ratio}` }
        }
      >
        <img
          src="/as-ticketing-hub-logo.png"
          alt="AS Ticketing Hub"
          // The panel is short and wide, the lockup is tall — so height is what
          // constrains it. Cap both so it never touches the rounded corners —
          // and a little lower at Christmas, so the label clears it.
          className={`${xmas?.eventsLabel ? 'max-h-[72%] sm:max-h-[62%]' : 'max-h-[72%]'} w-auto max-w-[62%] object-contain transition-transform duration-500 group-hover:scale-[1.03]`}
          // It is the largest thing above the fold on the homepage.
          fetchpriority="high"
        />
        {xmas && (
          <>
            <Snowflake className="absolute bottom-4 left-5 h-7 w-7 sm:bottom-6 sm:left-6 sm:h-10 sm:w-10" />
            <Snowflake className="absolute bottom-6 right-6 hidden h-6 w-6 sm:block" />
            {/* Phones: the strip is too short to carry a label beside the logo. */}
            {xmas.eventsLabel && (
              <span
                className="absolute left-5 top-5 hidden rounded-full px-3 py-1.5 text-xs font-semibold sm:inline-flex"
                style={{ background: xmas.color, color: '#FBF7F0' }}
              >
                {xmas.eventsLabel}
              </span>
            )}
          </>
        )}
      </EventsLink>

      {/* Says outright where the panel goes — the twin of the store banner's
          "Visit store". A sibling of the panel link, never a child: an <a>
          inside an <a> is invalid and the browser un-nests it. Same tab, like
          every other events link (see EventsLink). */}
      <BannerCta href={eventsHref(ticketingUrl)} label="View events" newTab={false} />
    </section>
  )
}
