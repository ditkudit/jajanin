import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Minus, Plus, X, Store, ShoppingBag, Check, MessageCircle, Crown } from 'lucide-react'
import { price, total } from './domain'
import { Media } from './showcase'

export function ShopLogo({ shop }) {
  const [zoom, setZoom] = useState(false)
  const label = 'Logo ' + shop.name
  return (
    <>
      <button
        type="button"
        className="zoomLogo"
        aria-label={'Perbesar logo ' + shop.name}
        onClick={() => setZoom(true)}
      >
        <img className="shopLogo" alt={label} src={shop.logo} />
      </button>
      {zoom &&
        createPortal(
          <Modal title={label} close={() => setZoom(false)}>
            <img className="fullLogo" alt={label} src={shop.logo} />
          </Modal>,
          document.body,
        )}
    </>
  )
}
export function ProBadge() {
  return (
    <span
      className="proBadge"
      title="Langganan Jajanin Pro aktif"
      aria-label="Langganan Jajanin Pro aktif"
    >
      <Crown size={13} strokeWidth={2.3} />
      Pro
    </span>
  )
}
export function Wordmark({ compact = false }) {
  return (
    <svg className="wordmark" viewBox="94 42 612 172" fill="currentColor" aria-hidden="true">
      <use href="/jajanin.svg#wordmark" />
      {!compact && <use className="wordmarkTagline" href="/jajanin.svg#tagline" />}
    </svg>
  )
}

export function BrandLoading({ mitra = false }) {
  return (
    <div
      className="loading"
      role="status"
      aria-label={mitra ? 'Memuat Jajanin Mitra' : 'Memuat Jajanin'}
    >
      <Wordmark />
    </div>
  )
}

export async function api(path, body, signal) {
  const res = await fetch(
    '/api/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal,
        }
      : {},
  )
  const response = await res.json()
  if (!res.ok) throw Object.assign(new Error(response.error), { status: res.status })
  if (body && (path === 'access' || path === 'buyer')) {
    // Notify other tabs without copying tokens or personal data to browser storage.
    sessionStorage.removeItem('guestFavorites')
    localStorage.setItem('sessionChanged', formKey())
  }
  return response
}
// User actions may supersede a poll, but a slow poll must never overwrite them.
export function useRefresh(path, apply) {
  const request = useRef(0)
  const pending = useRef(false)
  const revision = useRef('')
  return async function refresh(background = false) {
    if (background && (pending.current || document.visibilityState !== 'visible')) return
    const id = ++request.current
    pending.current = true
    try {
      const data = await api(path + (background && revision.current ? '?since=' + revision.current : ''))
      if (request.current === id && !data.unchanged) {
        revision.current = data.revision
        apply(data)
      }
    } finally {
      if (request.current === id) pending.current = false
    }
  }
}
export function formKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
}
export function useAction() {
  const pending = useRef(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(action) {
    if (pending.current) return
    pending.current = true
    setError('')
    setBusy(true)
    try {
      await action()
    } catch (e) {
      setError(e.message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return {
    busy,
    run,
    error: error ? (
      <p className="error" role="alert">
        {error}
      </p>
    ) : null,
  }
}
export const icons = [
  'cooked_rice',
  'steaming_bowl',
  'poultry_leg',
  'dumpling',
  'bubble_tea',
  'doughnut',
  'bento_box',
]
export const Sticker = ({ name }) => <img className="sticker" src={'/icons/' + name + '.webp'} alt="" />
export function Modal({ title, label, children, close, wide = false }) {
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={ref}
      aria-label={label || (typeof title === 'string' ? title : undefined)}
      onCancel={(e) => {
        e.stopPropagation()
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <div className="spread modalHead">
          <h2>{title}</h2>
          <button aria-label="Tutup" className="circle" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Empty({ title, text, children, Icon = ShoppingBag }) {
  return (
    <section className="empty">
      <Icon />
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </section>
  )
}
export const ItemImg = ({ p }) => (
  <img
    className={'foodImg' + (!p.photo ? ' blankPhoto' : '')}
    loading={p.photo?.startsWith('/api/photo?') ? 'lazy' : undefined}
    src={p.photo || '/icons/bento_box.webp'}
    alt={p.name}
  />
)
export const Chat = ({ phone, text = 'Halo, boleh tanya soal pesanan?', label = 'WhatsApp' }) => (
  <a
    href={
      'https://wa.me/' +
      phone.replace(/\D/g, '').replace(/^0/, '62') +
      '?text=' +
      encodeURIComponent(text)
    }
    className="secondary small"
    target="_blank"
    rel="noreferrer"
  >
    <MessageCircle size={17} />
    {label}
  </a>
)
export function Quantities({ products, qty, setQty, editable }) {
  function change(id, n) {
    setQty({ ...qty, [id]: Math.min(editable ? 999 : 100, Math.max(0, Number(n) || 0)) })
  }
  return (
    <div className="menuList">
      {products.map((p, i) => (
        <div key={p.id} className="row menuLine">
          <ItemImg p={p} />
          <div className="grow">
            {!editable && i === 0 && p.sold > 0 && <span className="best">Terlaris di lapak</span>}
            <b>{p.name}</b>
            {p.description && <p className="detail">{p.description}</p>}
            {(p.origin || p.certificate) && (
              <p className="detail muted">
                {[p.origin, p.certificate && 'Keterangan pelapak · ' + p.certificate]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {p.duration && <span className="muted">{p.duration}</span>}
            {!editable && <Media item={p} />}
            <p>
              {price(p.price)}
              {p.unit && ' / ' + p.unit}
              {!editable && p.sold > 0 && ' · ' + p.sold + ' terjual'}
            </p>
          </div>
          {qty[p.id] ? (
            <div className="stepper row">
              <button
                aria-label={'Kurangi ' + p.name}
                type="button"
                onClick={() => change(p.id, qty[p.id] - 1)}
              >
                <Minus />
              </button>
              <input
                aria-label={'Jumlah ' + p.name}
                type="number"
                value={qty[p.id]}
                onChange={(e) => change(p.id, Math.floor(e.target.value))}
              />
              <button
                aria-label={'Tambah ' + p.name}
                type="button"
                onClick={() => change(p.id, qty[p.id] + 1)}
              >
                <Plus />
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="circle add"
              aria-label={'Tambah ' + p.name}
              onClick={() => change(p.id, 1)}
            >
              <Plus />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
export const pick = (products, qty) =>
  products
    .filter((p) => qty[p.id] > 0)
    .map((p) => ({ id: p.id, name: p.name, price: p.price, qty: qty[p.id] }))
export function Order({ order, shop, children, confirmation, openShop }) {
  const date = new Date(order.created).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <article className="panel order" id={'order-' + order.id} tabIndex={-1}>
      <div className="spread">
        <h3>
          {shop ? (
            <>
              <button onClick={openShop}>
                <Store size={18} />
                {shop.name}
              </button>
            </>
          ) : (
            order.shopName || order.name
          )}
        </h3>
        <span className={'status ' + order.status}>{order.status}</span>
      </div>
      <p>
        #{order.id.slice(0, 6).toUpperCase()} · {order.channel || 'Jajanin'} · {date}
      </p>
      {order.phone && <p>{order.phone}</p>}
      <div className="lines">
        {order.items.map((i) => (
          <div className="spread" key={i.id}>
            <span>
              {i.qty} × {i.name}
            </span>
            <b>{price(i.price * i.qty)}</b>
          </div>
        ))}
      </div>
      {order.note && <p>“{order.note}”</p>}
      {order.cancel_reason && (
        <div className="cancelReason">
          <b>{openShop ? 'Alasan pembatalanmu' : 'Dibatalkan oleh pembeli'}</b>
          <p>{order.cancel_reason}</p>
        </div>
      )}
      {confirmation}
      <div className="spread wrap orderFooter">
        <b>Total {price(total(order.items))}</b>
        {children}
      </div>
    </article>
  )
}

export function watchSession(refresh) {
  let hiddenAt = 0
  function recheck() {
    if (document.hidden) hiddenAt = Date.now()
    else if (hiddenAt && Date.now() - hiddenAt > 30000) {
      hiddenAt = 0
      refresh(true).catch(() => {})
    }
  }
  const onSession = (event) => {
    if (event.key === 'sessionChanged' || event.persisted) {
      sessionStorage.removeItem('guestFavorites')
      location.reload()
    }
  }
  document.addEventListener('visibilitychange', recheck)
  window.addEventListener('storage', onSession)
  window.addEventListener('pageshow', onSession)
  return () => {
    document.removeEventListener('visibilitychange', recheck)
    window.removeEventListener('storage', onSession)
    window.removeEventListener('pageshow', onSession)
  }
}
