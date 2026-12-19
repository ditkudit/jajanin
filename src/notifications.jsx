import React, { useEffect, useEffectEvent, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, CheckCheck, CircleCheck, CircleX, Clock, ShoppingBag, Wallet, X } from 'lucide-react'
import { api, Modal } from './common'
import { alertBrowser, useBrowserAlerts } from './browser-notifications'
import './notifications.css'

const kinds = {
  incoming: ['Pesanan baru masuk', ShoppingBag],
  buyer_cancel: ['Pembeli membatalkan pesanan', CircleX],
  review: ['Periksa pembayaran', Wallet],
  paid: ['Pembayaran diterima', CircleCheck],
  refunded: ['Admin mencatat dana telah dikembalikan', CircleCheck],
  retry: ['Pembayaran perlu dicek ulang', Wallet],
  Diproses: ['Pesanan sedang diproses', Clock],
  Selesai: ['Pesanan selesai', CircleCheck],
  Batal: ['Lapak membatalkan pesanan', CircleX],
}
const time = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

function Entry({ item, order, open, compact }) {
  const [title, Icon] = kinds[item.kind] || ['Kabar pesanan', Bell]
  return (
    <button className="noticeEntry" data-unread={!item.seen} onClick={() => open(item)}>
      <span className="noticeIcon">
        <Icon size={19} />
      </span>
      <span className="grow">
        <strong>{title}</strong>
        <span>
          #{item.order_id.slice(0, 6).toUpperCase()}
          {order?.items[0] && ' · ' + order.items[0].name}
        </span>
        {!compact && <small>{time.format(item.created)}</small>}
      </span>
      {!compact && !item.seen && <i aria-label="Belum dibaca" />}
    </button>
  )
}

function BrowserOption({ alerts }) {
  const { permission, enabled, toggle, busy, error } = alerts
  if (!permission) return null
  const denied = permission === 'denied'
  return (
    <div className="browserOption spread">
      <div>
        <strong>Notifikasi browser</strong>
        <p>
          {denied
            ? 'Izinkan notifikasi di pengaturan situs.'
            : error
              ? 'Gagal mengaktifkan. Coba lagi.'
              : 'Saat tab Jajanin terbuka di latar belakang.'}
        </p>
      </div>
      <button
        role="switch"
        aria-label="Notifikasi browser"
        aria-checked={enabled}
        disabled={denied || busy}
        onClick={toggle}
      >
        <span />
      </button>
    </div>
  )
}

export function NotificationBell({
  account,
  channel,
  orders,
  modal,
  show,
  refresh,
  openOrders,
  notify,
}) {
  const [items, setItems] = useState(null)
  const [banner, setBanner] = useState(null)
  const [failed, setFailed] = useState(false)
  const [target, setTarget] = useState(null)
  const alerts = useBrowserAlerts(account, channel)
  const visible = modal?.type === 'notifications'
  const unread = items?.filter((item) => !item.seen) || []
  const generation = useRef(0)

  const announce = useEffectEvent((item) => {
    if (document.hidden) {
      if (channel.background) {
        const title = kinds[item.kind]?.[0] || 'Kabar pesanan'
        alertBrowser(item, title, account.startsWith('seller:')).catch(() => {})
      }
    } else if (!modal) setBanner(item)
  })

  // Coalesce reconnects and events during a fetch. Never replay old alerts on sign-in.
  useEffect(() => {
    let previous,
      pending = false,
      queued = false,
      disposed = false,
      retry = false
    async function load() {
      if (disposed || (document.hidden && !channel.background)) return
      if (pending) {
        queued = true
        return
      }
      pending = true
      const version = generation.current
      try {
        const next = await api('notifications')
        if (disposed) return
        if (generation.current !== version) {
          queued = true
          return
        }
        const fresh = previous && next.find((item) => !item.seen && !previous.has(item.id))
        previous = new Set(next.map((item) => item.id))
        setItems(next)
        setFailed(false)
        retry = false
        setBanner((old) => (old && next.some((i) => i.id === old.id && !i.seen) ? old : null))
        if (fresh) announce(fresh)
      } catch {
        retry = true
        if (!disposed) setFailed(true)
      } finally {
        pending = false
        if (queued) {
          queued = false
          load()
        }
      }
    }
    channel.notifications = load
    load()
    const timer = setInterval(() => {
      if (retry || !channel.live) load()
    }, 15000)
    function resume() {
      if (!document.hidden && !channel.live) load()
    }
    document.addEventListener('visibilitychange', resume)
    return () => {
      disposed = true
      channel.notifications = null
      clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [channel])

  useEffect(() => {
    if (!banner) return
    if (modal) setBanner(null)
    const timer = setTimeout(() => setBanner(null), 6500)
    return () => clearTimeout(timer)
  }, [banner, modal])

  async function mark(list) {
    const ids = list.filter((i) => !i.seen).map((i) => i.id)
    if (!ids.length) return
    try {
      await api('notifications', { ids })
      generation.current++
      setItems((current) => current.map((i) => (ids.includes(i.id) ? { ...i, seen: 1 } : i)))
    } catch {
      notify('Gagal menandai notifikasi. Coba lagi.')
    }
  }
  function open(item) {
    setBanner(null)
    mark([item])
    openOrders()
    setTarget(item.order_id)
    refresh().catch(() => notify('Gagal memperbarui pesanan. Coba lagi.'))
  }
  useEffect(() => {
    if (!target) return
    const row = document.getElementById('order-' + target)
    if (row) {
      row.focus({ preventScroll: true })
      row.scrollIntoView({ block: 'center' })
      setTarget(null)
      return
    }
    const timer = setTimeout(() => setTarget(null), 8000)
    return () => clearTimeout(timer)
  }, [target, orders])

  const onClick = useEffectEvent(({ data }) => {
    if (data?.type !== 'open-notification' || (modal && !visible)) return
    const item = items?.find((i) => i.id === data.id)
    if (item) open(item)
  })
  useEffect(() => {
    navigator.serviceWorker?.addEventListener('message', onClick)
    return () => navigator.serviceWorker?.removeEventListener('message', onClick)
  }, [])

  const entry = (item, compact = false) => (
    <Entry
      key={item.id}
      item={item}
      order={orders.find((o) => o.id === item.order_id)}
      open={open}
      compact={compact}
    />
  )
  return (
    <>
      <button
        className="noticeBell"
        aria-label={unread.length ? 'Notifikasi, ' + unread.length + ' belum dibaca' : 'Notifikasi'}
        title="Notifikasi"
        aria-haspopup="dialog"
        onClick={() => {
          show({ type: 'notifications' })
          channel.notifications?.()
        }}
      >
        <Bell size={22} />
        {unread.length > 0 && <b>{unread.length > 9 ? '9+' : unread.length}</b>}
      </button>
      {createPortal(
        <>
          {banner && !modal && (
            <div className="noticeBanner row" role="status">
              {entry(banner, true)}
              <button
                className="circle"
                aria-label="Sembunyikan notifikasi"
                onClick={() => setBanner(null)}
              >
                <X />
              </button>
            </div>
          )}
          {visible && (
            <Modal title="Notifikasi" close={() => show(null)}>
              <BrowserOption alerts={alerts} />
              {failed && (
                <p role="alert">
                  Notifikasi belum diperbarui.{' '}
                  <button className="link" onClick={() => channel.notifications?.()}>
                    Coba lagi
                  </button>
                </p>
              )}
              {!failed && !items && <p role="status">Memuat notifikasi…</p>}
              {!failed && items?.length === 0 && (
                <div className="noticeEmpty">
                  <Bell />
                  <h3>Belum ada notifikasi</h3>
                  <p>Kabar pesanan dan pembayaran akan muncul di sini.</p>
                </div>
              )}
              {items?.length > 0 && (
                <>
                  <div className="noticeSummary spread">
                    <span>{unread.length ? unread.length + ' belum dibaca' : 'Semua sudah dibaca'}</span>
                    {!!unread.length && (
                      <button className="link" onClick={() => mark(unread)}>
                        <CheckCheck size={16} />
                        Tandai semua dibaca
                      </button>
                    )}
                  </div>
                  <div className="noticeList">{items.map((item) => entry(item))}</div>
                </>
              )}
            </Modal>
          )}
        </>,
        document.body,
      )}
    </>
  )
}
