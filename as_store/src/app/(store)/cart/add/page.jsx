import { Suspense } from 'react'
import CartAdd from './CartAdd.jsx'

// /cart/add?items=<id>:<qty>,<id>:<qty> — a link that fills the bag and goes
// to checkout. Staff can send one in a WhatsApp chat; anyone may open one.
//
// Never indexed: it is an action, not a page, and every crawl of one would be a
// visit that rewrote someone's bag (in a crawler's browser, but still).
export const metadata = {
  title: 'Adding to your bag',
  robots: { index: false, follow: false },
}

export default function CartAddPage() {
  // useSearchParams needs a Suspense boundary, or the whole segment renders
  // client-side only.
  return (
    <Suspense fallback={<CartAddShell />}>
      <CartAdd />
    </Suspense>
  )
}

function CartAddShell() {
  return (
    <section className="mx-auto max-w-lg px-6 pb-24 pt-32 text-center sm:pt-40">
      <p className="text-as-ink/60">Adding to your bag…</p>
    </section>
  )
}
