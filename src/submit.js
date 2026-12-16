import { useRef } from 'react'
import { api, formKey } from './common'
import { orderDetails } from './domain'

// Only remember an unresolved submission in this tab. Never persist the cart,
// contact details, address, payment instructions, or GPS ticket.
async function pendingKey(path, account, body) {
  if (!crypto.subtle) return null
  const fields = [path, account, orderDetails(body, path === 'buy')]
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(fields)))
  return (
    'pendingOrder:' + Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
  )
}

export function useOrderSubmit(path, account) {
  const key = useRef(null)
  return async function submit(body) {
    const slot = await pendingKey(path, account, body)
    try {
      const pending = slot && JSON.parse(sessionStorage.getItem(slot))
      if (pending?.expires > Date.now() && /^[a-f0-9]{32}$/.test(pending.id)) key.current = pending.id
    } catch {
      // Storage can be disabled. The form still has a stable in-memory key.
    }
    const requestId = (key.current ||= formKey())
    const payload = { ...body, requestId }
    const saved = JSON.stringify({ id: requestId, expires: Date.now() + 86400000 })
    try {
      if (slot) sessionStorage.setItem(slot, saved)
    } catch {
      /* Storage is optional. */
    }
    function clear() {
      try {
        if (slot && sessionStorage.getItem(slot) === saved) sessionStorage.removeItem(slot)
      } catch {
        /* Storage is optional. */
      }
    }
    // A timeout doesn't tell us whether the database committed. Retry once with
    // the exact same request, never with a new number or a fresh GPS ticket.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await api(path, payload, AbortSignal.timeout?.(15000))
        clear()
        return result
      } catch (err) {
        if (err.status && err.status < 500) {
          clear()
          throw err
        }
        if (attempt || !navigator.onLine)
          throw Error(
            'Belum ada konfirmasi dari server. Periksa daftar pesanan atau coba lagi dengan rincian yang sama.',
          )
      }
    }
  }
}
