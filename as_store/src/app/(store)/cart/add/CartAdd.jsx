'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useDispatch } from 'react-redux'
import { addItem, clearCart, removeItem } from '@/store/cartSlice'
import { parseCartItems, planCartAdd, cartLineOf, utmQuery } from '@/lib/cartLink'

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8081'

async function fetchProduct(id) {
  try {
    // Never cached: the price in the bag must be today's.
    const res = await fetch(`${API}/api/products/id/${id}`, { cache: 'no-store' })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

export default function CartAdd() {
  const params = useSearchParams()
  const router = useRouter()
  const dispatch = useDispatch()
  const ran = useRef(false)
  const [state, setState] = useState({ status: 'working', notes: [], added: 0 })
  const checkoutHref = `/checkout${utmQuery(params)}`

  useEffect(() => {
    // Strict mode runs effects twice in development; a bag must be filled once.
    if (ran.current) return
    ran.current = true

    const requests = parseCartItems(params.get('items'))
    if (!requests.length) {
      setState({ status: 'empty', notes: [], added: 0 })
      return
    }

    ;(async () => {
      const found = await Promise.all(requests.map((r) => fetchProduct(r.id)))
      const products = new Map(requests.map((r, i) => [r.id, found[i]]))
      const { lines, replaceBag, notes } = planCartAdd(requests, products)

      // The saved bag is restored by Providers in an effect that has long run
      // by the time these requests come back, so this lands on top of it
      // rather than being overwritten by it.
      if (replaceBag) dispatch(clearCart())
      for (const { product, qty } of lines) {
        // Remove first so the line holds exactly what the link says: opening
        // the same link twice must not double the quantity, and the price and
        // bounds come fresh from the API rather than from an old bag.
        dispatch(removeItem(product.id))
        dispatch(addItem(cartLineOf(product, qty)))
      }

      if (lines.length && !notes.length) {
        router.replace(checkoutHref)
        return
      }
      setState({ status: 'done', notes, added: lines.length })
    })()
  }, [params, dispatch, router, checkoutHref])

  return (
    <section className="mx-auto max-w-lg px-6 pb-24 pt-32 text-center sm:pt-40">
      {state.status === 'working' && <p className="text-as-ink/60">Adding to your bag…</p>}

      {state.status === 'empty' && (
        <>
          <h1 className="text-2xl font-semibold text-as-ink">This link has no products in it</h1>
          <p className="mt-3 text-as-ink/60">Ask us again on WhatsApp, or browse the store.</p>
          <Link href="/shop" className="pill mt-8 inline-flex justify-center">
            Browse the store
          </Link>
        </>
      )}

      {state.status === 'done' && (
        <>
          <h1 className="text-2xl font-semibold text-as-ink">
            {state.added ? 'Added to your bag' : 'Nothing could be added'}
          </h1>
          <ul className="mt-5 space-y-2 text-left text-sm text-as-ink/70">
            {state.notes.map((n) => (
              <li key={n} className="rounded-xl bg-as-fog px-4 py-3">
                {n}
              </li>
            ))}
          </ul>
          {state.added ? (
            <Link href={checkoutHref} className="pill mt-8 inline-flex justify-center">
              Continue to checkout
            </Link>
          ) : (
            <Link href="/shop" className="pill mt-8 inline-flex justify-center">
              Browse the store
            </Link>
          )}
        </>
      )}
    </section>
  )
}
