// The "New order" summary staff paste into their WhatsApp group, built from an
// order as the admin loads it (GET /api/admin/orders/:id). The wording and
// labels are the owner's (2026-11-23) — keep them as they are; the group reads
// every order in this shape.
//
// Sent by hand from the admin's own WhatsApp (WhatsApp Web), not by the store:
// the admin's order window has "Send on WhatsApp" and "Copy" for it.

import { money, orderTotal } from '@/lib/orders'
import { formatQty } from '@/store/cartSlice'
import { SITE_URL } from '@/lib/seo'

export function orderWhatsAppText(order) {
  const lines = ['New order:']
  lines.push(`name: ${order.fullName || '—'}`)
  lines.push(`phone number: ${order.phone || '—'}`)
  lines.push(`email: ${order.email || order.customerEmail || '—'}`)

  for (const it of order.items || []) {
    const qty = Number(it.qty)
    lines.push(`item: ${qty !== 1 ? `${formatQty(qty)} × ` : ''}${it.name}`)
    if (it.slug) lines.push(`link: ${SITE_URL}/product/${it.slug}`)
  }

  if (order.exclusive) {
    // A licence: nothing ships, so there is no address to give.
    lines.push('Address: No delivery (licence)')
  } else {
    lines.push(`Address: ${order.address || '—'}`)
    if (order.city) lines.push(order.city)
    if (order.notes) lines.push(`“${order.notes}”`)
  }

  lines.push(`Price: ${money(order.subtotal)}`)
  lines.push(`Final price (VAT + Delivery included): ${money(orderTotal(order))}`)
  return lines.join('\n')
}

// WhatsApp Web with the message filled in; it asks which chat to send it to.
export const whatsappWebUrl = (text) => `https://web.whatsapp.com/send?text=${encodeURIComponent(text)}`
