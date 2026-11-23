'use client'

import Link from 'next/link'
import { useRef } from 'react'
import Icon from '@/components/Icon.jsx'
import ProductTile from '@/components/ProductTile.jsx'
import { Star } from '@/components/christmas/Decor.jsx'
import { GOLD_DEEP } from '@/lib/christmas'

// One homepage row: a small category title and the products themselves, on a
// horizontal rail. The rail (rather than a grid) is what lets the homepage be
// several categories deep without turning into an endless scroll — each one
// costs a single line.
//
// The cards are sized by the `.rail` class in globals.css, which divides the
// rail's own width so a whole number of them fits rather than leaving the last
// one sliced in half.
//
// The products are passed in already loaded by the server component, so the row
// is in the HTML: no spinner, no client fetch, and Google sees the products.
// Only the scrolling is client-side.
export default function HomeRow({ title, href, seeAllLabel = 'See all', products = [], festive = false }) {
  const railRef = useRef(null)
  // Mouse drag-to-scroll state (touch uses native overflow scrolling).
  const drag = useRef({ down: false, startX: 0, startScroll: 0, moved: 0 })

  if (!products.length) return null

  const scrollBy = (dir) => {
    const el = railRef.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
  }

  const onPointerDown = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    const el = railRef.current
    drag.current = { down: true, startX: e.clientX, startScroll: el.scrollLeft, moved: 0 }
    // Snapping fights manual scrollLeft updates while dragging.
    el.style.scrollSnapType = 'none'
  }

  const onPointerMove = (e) => {
    const d = drag.current
    if (!d.down) return
    const dx = e.clientX - d.startX
    d.moved = Math.max(d.moved, Math.abs(dx))
    // Once it's clearly a drag, capture the pointer so it survives leaving the
    // rail. (Not on pointerdown — that would retarget normal button clicks.)
    if (d.moved > 6 && !railRef.current.hasPointerCapture(e.pointerId)) {
      railRef.current.setPointerCapture(e.pointerId)
    }
    railRef.current.scrollLeft = d.startScroll - dx
  }

  const endDrag = () => {
    if (!drag.current.down) return
    drag.current.down = false
    railRef.current.style.scrollSnapType = ''
  }

  // After a real drag, swallow the click so cards/buttons underneath don't fire.
  const onClickCapture = (e) => {
    if (drag.current.moved > 6) {
      e.preventDefault()
      e.stopPropagation()
    }
    drag.current.moved = 0
  }

  return (
    <section className="py-6 sm:py-8">
      <div className="shell-wide">
        <div className="mb-3 flex items-center justify-between gap-4">
          {/* Deliberately small: the products are the page, the title only says
              which shelf you are looking at. */}
          <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold uppercase tracking-[0.14em] text-as-ink sm:gap-2.5 sm:text-base sm:tracking-[0.1em]">
            {/* A Christmas row (see ChristmasHero) wears a gold star; the
                products themselves are never decorated. */}
            {festive && <Star className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" color={GOLD_DEEP} />}
            <span className="truncate">{title}</span>
          </h2>
          <div className="flex shrink-0 items-center gap-2">
            {href && (
              <Link
                href={href}
                className="text-xs font-medium text-as-ink/50 transition hover:text-as-red sm:text-sm"
              >
                {seeAllLabel}
              </Link>
            )}
            <div className="hidden items-center gap-1.5 sm:flex">
              <button
                onClick={() => scrollBy(-1)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-as-fog text-as-ink transition hover:bg-as-ink/10"
                aria-label={`Scroll ${title} left`}
              >
                <Icon name="chevronLeft" className="h-4 w-4" />
              </button>
              <button
                onClick={() => scrollBy(1)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-as-fog text-as-ink transition hover:bg-as-ink/10"
                aria-label={`Scroll ${title} right`}
              >
                <Icon name="chevronRight" className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <div
          ref={railRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
          onClickCapture={onClickCapture}
          className="no-scrollbar rail flex cursor-grab snap-x overflow-x-auto px-0.5 py-1 pb-3 active:cursor-grabbing"
        >
          {/* `fluid` hands the sizing to .rail, which measures the cards from
              the rail's own width so a whole number fits (see globals.css). */}
          {products.map((p) => (
            <ProductTile key={p.id} product={p} fluid />
          ))}
        </div>
      </div>
    </section>
  )
}
