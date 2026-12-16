import { useEffect, useState } from 'react'

const supported =
  window.isSecureContext &&
  'Notification' in window &&
  'serviceWorker' in navigator &&
  'ServiceWorkerRegistration' in window &&
  'showNotification' in ServiceWorkerRegistration.prototype

// This worker only handles notification clicks. It does not control app pages or cache requests.
const scope = '/notifications/'
function register() {
  return navigator.serviceWorker.register('/notification-worker.js', { scope })
}

export async function alertBrowser(item, title, seller) {
  const worker = await navigator.serviceWorker.getRegistration(scope)
  if (!worker?.active || Notification.permission !== 'granted') return
  await worker.showNotification(title, {
    body: seller ? 'Lihat pesanan di Jajanin Mitra.' : 'Lihat pesanan di Jajanin.',
    icon: '/apple-touch-icon.png',
    tag: 'jajanin-' + item.id,
    data: { id: item.id, seller },
  })
}

export function useBrowserAlerts(account, channel) {
  const key = 'orderAlerts:' + account
  const [permission, setPermission] = useState(supported && Notification.permission)
  const [optedIn, setOptedIn] = useState(() => localStorage.getItem(key) === '1')
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const enabled = optedIn && permission === 'granted'

  useEffect(() => {
    if (!supported) return
    // Renew the click handler on later visits, including after a browser storage cleanup.
    if (Notification.permission === 'granted' && localStorage.getItem(key) === '1') {
      register().catch(() => {
        setError(true)
        localStorage.removeItem(key)
        setOptedIn(false)
      })
    }
    function sync() {
      setPermission(Notification.permission)
      setOptedIn(localStorage.getItem(key) === '1')
    }
    window.addEventListener('storage', sync)
    window.addEventListener('focus', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('focus', sync)
    }
  }, [key])

  useEffect(() => {
    channel.background = enabled
    channel.visibility?.()
    return () => {
      channel.background = false
    }
  }, [channel, enabled])

  async function toggle() {
    setBusy(true)
    setError(false)
    try {
      if (!enabled) {
        const result = await Notification.requestPermission()
        setPermission(result)
        if (result !== 'granted') return
        await register()
        localStorage.setItem(key, '1')
      } else localStorage.removeItem(key)
      setOptedIn(!enabled)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return { permission, enabled, busy, toggle, error }
}
