import { useChatEvents } from './chat'
import { useOrderSubmit } from './submit'
import { NotificationBell } from './notifications'
import { Rating, ReviewForm, StoreReviews } from './reviews'
import { Featured, distanceTo } from './showcase'
import {
  Checkout,
  CheckoutDetails,
  PaymentDialog,
  canCancel,
  fulfillmentLabel,
  getPosition,
} from './checkout'
import {
  Account,
  SupportTickets,
  BuyerForm,
  SwitchRole,
  Contact,
  Conversation,
  ThreadButton,
  BuyerCode,
  LocationPicker,
  cityLabel,
} from './market'
import { UserRound, Wrench, WashingMachine, Footprints, Sparkles, Monitor, Boxes } from 'lucide-react'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Check,
  Compass,
  Heart,
  LayoutGrid,
  MapPin,
  ReceiptText,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  TrendingUp,
  X,
  Clock,
  ArrowLeft,
  Utensils,
} from 'lucide-react'
import {
  api,
  ProBadge,
  ShopLogo,
  BrandLoading,
  Wordmark,
  watchSession,
  Empty,
  Sticker,
  icons,
  Modal,
  useAction,
  useRefresh,
  Quantities,
  pick,
  Chat,
  ItemImg,
  Order,
} from './common'
import {
  cancelReasons,
  orderBlock,
  syncCart,
  validCancelDetail,
  categories,
  services,
  normalize,
  price,
  total,
  pages,
  pagePath,
} from './domain'
import { ProductGrid } from './product-grid'
import { BuyerFooter, Guide } from './footer'
import { Changelog } from './changelog'
import { Receipt, ReceiptButton } from './reports'
import '@fontsource-variable/nunito'
import '@fontsource-variable/plus-jakarta-sans'
import './style.css'
import './reports.css'

const defaults = { sort: 'auto', area: '', minPrice: '', maxPrice: '' }
const foodPrompts = ['Mau jajan apa', 'Lagi pengin makan apa', 'Ngidam apa hari ini']
const servicePrompts = ['Butuh jasa apa', 'Mau dibantu apa', 'Mau beresin apa']

function SearchPrompt({ service }) {
  const prompts = service ? servicePrompts : foodPrompts
  const [text, setText] = useState(prompts[0])
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let timer
    function start() {
      clearTimeout(timer)
      setText(prompts[0])
      if (motion.matches || document.hidden) return
      let index = 0
      function next() {
        index = (index + 1) % prompts.length
        const phrase = prompts[index]
        let length = 0
        function type() {
          setText(phrase.slice(0, ++length))
          if (length < phrase.length) timer = setTimeout(type, 54)
          else if (index !== 0) timer = setTimeout(next, 4200)
        }
        type()
      }
      timer = setTimeout(next, 4200)
    }
    start()
    motion.addEventListener('change', start)
    document.addEventListener('visibilitychange', start)
    return () => {
      clearTimeout(timer)
      motion.removeEventListener('change', start)
      document.removeEventListener('visibilitychange', start)
    }
  }, [prompts])
  return (
    <h1 aria-label={prompts[0] + '?'}>
      <span aria-hidden="true" className="typedPrompt">
        {text}
        {prompts.includes(text) ? (
          <span key="question" className="promptMark">
            ?
          </span>
        ) : (
          <span key="cursor" className="typeCursor" />
        )}
      </span>
    </h1>
  )
}
const nav = [
  ['Jelajah', Compass],
  ['Favorit', Heart, '/favorit'],
  ['Pesanan', ReceiptText, '/pesanan'],
]
const getShop = (data, id) => data.shops.find((s) => s.id === id)
const storeItems = (data, store) => data.products.filter((p) => p.shop === store.id && p.available)

const svcIcons = [Footprints, Wrench, Sparkles, WashingMachine, Monitor, Boxes]
function currentRoute() {
  const path = pagePath(location.pathname) || '/'
  const route = pages[path]
  return { ...route, path, kind: route.kind || history.state?.kind || 'Makanan' }
}

function App() {
  const [route, setRoute] = useState(currentRoute)
  const { page, kind } = route
  const service = kind === 'Jasa'
  const home = service ? '/jasa' : '/'
  function changeKind(k) {
    go(k === 'Jasa' ? '/jasa' : '/makanan')
  }
  const [data, setData] = useState(null)
  const [city, setCity] = useState(localStorage.city || '')
  // The former localStorage.faves list has no known owner. Never bind it to a new session.
  const [guestFavorites, setGuestFavorites] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('guestFavorites') || '[]')
      return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : []
    } catch {
      return []
    }
  })
  const lastBuyer = useRef(null)
  const [savingFavorite, setSavingFavorite] = useState('')
  const [cat, setCat] = useState('')
  const [term, setTerm] = useState('')
  const [filters, setFilters] = useState(defaults)
  const [position, setPosition] = useState(null)
  const searching = !!term.trim() || !!cat
  const locationAction = useAction()
  useEffect(() => {
    // A search can reuse a previously granted permission. Ask for new access only on a click.
    if (!searching || filters.sort !== 'auto' || position || !navigator.permissions) return
    let current = true
    navigator.permissions
      .query({ name: 'geolocation' })
      .then(async (permission) => {
        if (permission.state !== 'granted' || !current) return
        const fix = await getPosition()
        if (current) setPosition(fix)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [searching, filters.sort, position])
  const [all, setAll] = useState(false)
  const [modal, show] = useState(null)
  const [cart, setCart] = useState(null)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.kategori = kind
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root)
      .getPropertyValue('--surface')
      .trim()
  }, [kind])
  const timer = useRef()
  const notify = (text) => {
    clearTimeout(timer.current)
    setMessage(text)
    timer.current = setTimeout(() => setMessage(''), 3200)
  }
  const refresh = useRefresh('state', (next) => {
    if (next.redirect === '/mitra') {
      setData(null)
      location.replace('/mitra')
      return
    }
    if (lastBuyer.current && lastBuyer.current !== next.buyer?.id) {
      show(null)
      setCart(null)
      setMessage('')
      setPosition(null)
    }
    if (next.owner || next.buyer) {
      setGuestFavorites([])
      sessionStorage.removeItem('guestFavorites')
    }
    lastBuyer.current = next.buyer?.id
    setData(next)
    setFailed(false)
  })
  const channel = useChatEvents(data?.buyer?.id, refresh, modal)
  useEffect(() => {
    if (!data || !cart) return
    const next = syncCart(cart, data.products)
    if (next === cart) return
    const removed = Object.keys(cart.qty)
      .filter((id) => !next?.qty[id])
      .map((id) => cart.names[id])
    setCart(next)
    notify(
      removed.slice(0, 2).join(', ') +
        (removed.length > 2 ? ' dan item lainnya' : '') +
        ' tidak tersedia lagi. Keranjang diperbarui.',
    )
  }, [data, cart])
  useEffect(() => {
    if (!data) return
    const link = new URL(location.href)
    const id = link.searchParams.get('lapak')
    if (!id) return
    link.searchParams.delete('lapak')
    history.replaceState(history.state, '', link)
    const shop = getShop(data, id)
    if (!shop) return notify('Lapak belum tersedia.')
    setCity(shop.city)
    show({ type: 'order', shop, qty: {} })
  }, [data])
  useEffect(() => {
    refresh().catch(() => setFailed(true))
    return watchSession(refresh)
  }, [])
  useEffect(() => {
    if (modal && !['order', 'payment'].includes(modal.type)) return
    const poll = () => refresh(true).catch(() => {})
    const id = setInterval(poll, 15000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [modal?.type])
  function clear() {
    setTerm('')
    setCat('')
    setFilters(defaults)
    setAll(false)
  }
  function syncPage() {
    setRoute(currentRoute())
    show(null)
    clear()
  }
  useEffect(() => {
    window.addEventListener('popstate', syncPage)
    return () => window.removeEventListener('popstate', syncPage)
  }, [])
  useEffect(() => {
    const title = page === 'Jelajah' ? kind : page
    document.title = title + ' | Jajanin'
  }, [route])
  function go(path, activeKind = kind) {
    if (path !== route.path) history.pushState({ kind: activeKind }, '', path)
    else if (history.state?.kind !== activeKind) history.replaceState({ kind: activeKind }, '', path)
    syncPage()
    window.scrollTo(0, 0)
  }
  function goCity(c) {
    goCityOnly(c)
    go(home)
  }
  if (failed)
    return (
      <Empty title="Aplikasi belum terhubung" text="Pastikan server lokal sedang berjalan.">
        <button className="primary" onClick={() => location.reload()}>
          Coba lagi
        </button>
      </Empty>
    )
  if (!data) return <BrandLoading />
  const cities = [...new Set(data.shops.map((s) => s.city))]
  const current = city || (cities.includes('Bandung') ? 'Bandung' : cities[0] || 'Bandung')
  const local = data.shops.filter((s) => s.city === current && s.kind === kind)
  const products = data.products.filter((p) => p.available)
  const explore = page === 'Jelajah'
  const favPage = page === 'Favorit' && !data.owner
  const favorites = data.owner ? [] : data.buyer ? data.favorites : guestFavorites
  const hasFilters = Object.keys(defaults).some((k) => defaults[k] !== filters[k])
  const filtered = !!(term.trim() || cat || hasFilters)
  const matches = products.filter((p) => {
    if (favPage) return favorites.includes(p.id)
    const s = getShop(data, p.shop)
    const terms = normalize([p.name, s.name, s.area, p.category, p.description, ...p.aliases].join(' '))
    return (
      s.city === current &&
      s.kind === kind &&
      (!cat || p.category === cat) &&
      (!filters.area || s.area === filters.area) &&
      (filters.minPrice === '' || p.price >= Number(filters.minPrice)) &&
      (filters.maxPrice === '' || p.price <= Number(filters.maxPrice)) &&
      normalize(term)
        .split(' ')
        .every((w) => terms.includes(w))
    )
  })
  if (filters.sort === 'low' && !favPage) matches.sort((a, b) => a.price - b.price)
  if (filters.sort === 'high' && !favPage) matches.sort((a, b) => b.price - a.price)
  const nearby =
    position && !favPage && (filters.sort === 'near' || (filters.sort === 'auto' && searching))
  if (nearby)
    matches.sort(
      (a, b) =>
        distanceTo(getShop(data, a.shop), position) - distanceTo(getShop(data, b.shop), position),
    )
  const localShops = local
    .map((shop) => ({ shop, items: storeItems(data, shop) }))
    .filter((l) => l.items.length)
    .sort((a, b) => b.items.reduce((n, p) => n + p.sold, 0) - a.items.reduce((n, p) => n + p.sold, 0))
  const open = (shop, addItem = null) => {
    const prev = cart?.shop === shop.id ? cart.qty : {}
    const qty = addItem ? { ...prev, [addItem.id]: Math.min(100, (prev[addItem.id] || 0) + 1) } : prev
    show({ type: 'order', shop, qty })
  }
  const toggle = async (id) => {
    if (data.owner || savingFavorite) return
    const saved = !favorites.includes(id)
    try {
      if (data.buyer) {
        setSavingFavorite(id)
        await api('favorites', { buyer: data.buyer.id, product: id, saved })
        await refresh()
      } else {
        const next = saved ? [...favorites, id] : favorites.filter((f) => f !== id)
        sessionStorage.setItem('guestFavorites', JSON.stringify(next))
        setGuestFavorites(next)
      }
      notify(saved ? 'Disimpan di Favorit' : 'Dihapus dari Favorit')
    } catch (err) {
      if (err.status === 401 || err.status === 409) await refresh().catch(() => {})
      notify(err.message)
    } finally {
      setSavingFavorite('')
    }
  }
  const cartCount = Object.values(cart?.qty || {}).reduce((a, b) => a + b, 0)
  const close = () => show(null)
  const visible = all || filtered || favPage ? matches : matches.slice(0, 4)
  const blocked = data.owner && ['Akun pembeli', 'Pesanan', 'Favorit'].includes(page)
  return (
    <div className="buyerShell">
      <header>
        <div className="container topbar">
          <button className="brand" aria-label="Jajanin" onClick={() => go(home)}>
            <Wordmark />
          </button>
          <span className="divider" />
          <button
            className="location"
            aria-label={'Pilih lokasi, ' + current}
            onClick={() => show({ type: 'city' })}
          >
            <MapPin size={19} />
            <span title={current}>{cityLabel(current)}</span>
            <ChevronDown size={15} />
          </button>
          <nav>
            {nav
              .filter(([name]) => !data.owner || name !== 'Favorit')
              .map(([name, Icon, path]) => (
                <button
                  key={name}
                  aria-current={page === name ? 'page' : undefined}
                  className={page === name ? 'on' : ''}
                  onClick={() => go(path || home)}
                >
                  <Icon />
                  {name}
                  {name === 'Pesanan' && data.orders.some((o) => o.unread > 0) && (
                    <span className="unreadDot" aria-label="Pesan baru" />
                  )}
                </button>
              ))}
          </nav>
          <div className="row tools">
            {data.buyer && (
              <NotificationBell
                key={data.buyer.id}
                account={'buyer:' + data.buyer.id}
                orders={data.orders}
                {...{ channel, modal, show, refresh, notify }}
                openOrders={() => go('/pesanan')}
              />
            )}
            <button
              title={data.buyer?.name || 'Masuk pembeli'}
              aria-label="Akun pembeli"
              className={'buyerButton ' + (data.buyer ? 'signed' : '')}
              aria-current={page === 'Akun pembeli' ? 'page' : undefined}
              onClick={() => go('/akun')}
            >
              {data.buyer ? data.buyer.name[0].toUpperCase() : <UserRound size={21} />}
            </button>
            <button
              className="basket"
              aria-label="Keranjang"
              onClick={() =>
                cartCount && getShop(data, cart.shop)
                  ? open(getShop(data, cart.shop))
                  : show({ type: 'cart' })
              }
            >
              <ShoppingBag />
              {!!cartCount && <b>{cartCount}</b>}
            </button>
            <a className="merchantButton" href="/mitra" aria-label="Jajanin Mitra">
              <Store size={19} />
              <span>{data.owner ? 'Portal Mitra' : 'Masuk Mitra'}</span>
            </a>
          </div>
        </div>
      </header>
      <main className="container">
        {page === 'Catatan rilis' && <Changelog go={go} buyer={data.buyer} />}
        {explore && (
          <>
            <div className="startHead">
              <SearchPrompt key={kind} service={service} />
              <form
                className="search"
                onSubmit={(e) => {
                  e.preventDefault()
                  setAll(true)
                  document.querySelector('#hasil')?.scrollIntoView({ behavior: 'smooth' })
                }}
              >
                <Search size={20} />
                <input
                  type="search"
                  value={term}
                  placeholder={
                    service ? 'Cari jasa atau nama lapak' : 'Cari makanan, minuman, atau lapak'
                  }
                  aria-label="Cari di katalog"
                  onChange={(e) => {
                    setTerm(e.target.value)
                    setAll(false)
                  }}
                />
                <button className="primary">Cari</button>
              </form>
            </div>
            <div className="startTiles" aria-label="Pilihan usaha">
              {['Makanan', 'Jasa'].map((k, i) => (
                <button
                  key={k}
                  aria-label={k}
                  className={'startTile ' + (i ? 'mint' : 'apricot')}
                  aria-pressed={k === kind}
                  onClick={() => changeKind(k)}
                >
                  <img alt="" src={i ? '/jasa.svg' : '/pasar.svg'} />
                  <span className="tileCopy">
                    <strong>{k}</strong>
                    <small>{i ? 'Rumah, perawatan, servis' : 'Kuliner dan minuman'}</small>
                    <span className="roundArrow">
                      <ArrowRight />
                    </span>
                  </span>
                </button>
              ))}
            </div>
            {!filtered && <Featured shops={localShops} open={open} position={position} />}
            <section className="filters">
              <div className="scroll">
                {['', ...(service ? services : categories)].map((c, i) => (
                  <button
                    key={c}
                    aria-pressed={cat === c}
                    className={'chip ' + (cat === c ? 'active' : '')}
                    onClick={() => {
                      setCat(c)
                      setAll(false)
                      if (!c) clear()
                    }}
                  >
                    {i ? (
                      service ? (
                        React.createElement(svcIcons[i - 1], { size: 18 })
                      ) : (
                        <Sticker name={icons[i - 1]} />
                      )
                    ) : (
                      <LayoutGrid size={18} />
                    )}{' '}
                    {c || 'Semua'}
                  </button>
                ))}
              </div>
              <button
                className={'chip filterButton ' + (hasFilters ? 'active' : '')}
                onClick={() => show({ type: 'filter' })}
              >
                <SlidersHorizontal size={17} />
                Filter
              </button>
            </section>
          </>
        )}
        {(explore || favPage) && (
          <section id="hasil">
            <div className="spread sectionTitle">
              <h2>
                {favPage ? (
                  <>
                    <Heart /> Favorit kamu
                  </>
                ) : filtered ? (
                  <>
                    {service ? <Wrench size={22} /> : <Utensils size={22} />}
                    {term.trim() ? 'Hasil pencarian' : (cat || 'Pilihanmu') + ' di ' + current}
                  </>
                ) : (
                  <>
                    <Sticker name="fire" />
                    {service ? 'Jasa populer' : matches[0]?.sold ? 'Lagi viral' : 'Makanan'} di {current}
                  </>
                )}
              </h2>
              {!favPage &&
                (filtered ? (
                  <button className="link" onClick={clear}>
                    Reset <X />
                  </button>
                ) : (
                  matches.length > 4 && (
                    <button
                      className="link expandProducts"
                      aria-expanded={all}
                      onClick={() => setAll(!all)}
                    >
                      {all ? 'Ringkas' : 'Lihat semua'} <ArrowRight />
                    </button>
                  )
                ))}
            </div>
            {all && !filtered && explore && (
              <p className="hint">
                Urutan berdasarkan jumlah terpesan dari pesanan selesai selama 7 hari terakhir.
              </p>
            )}
            {explore && searching && filters.sort === 'auto' && !position && !!visible.length && (
              <div className="searchDistance">
                <button
                  className="link"
                  disabled={locationAction.busy}
                  onClick={() => locationAction.run(async () => setPosition(await getPosition()))}
                >
                  <MapPin size={16} />
                  {locationAction.busy ? 'Mencari lokasi…' : 'Urutkan dari lokasi saya'}
                </button>
                {locationAction.error}
              </div>
            )}
            {nearby && <p className="hint">Diurutkan dari lokasi terdekat di {current}.</p>}
            {visible.length ? (
              <ProductGrid>
                {visible.map((p, i) => {
                  const shop = getShop(data, p.shop),
                    fav = favorites.includes(p.id)
                  return (
                    <article className="card" key={p.id}>
                      <button
                        className="cover"
                        onClick={() => open(shop)}
                        aria-label={'Lihat ' + p.name + ' di ' + shop.name}
                      >
                        <ItemImg p={p} />
                        {!favPage &&
                          !nearby &&
                          ['auto', 'sold'].includes(filters.sort) &&
                          p.sold > 0 && (
                            <span className="rank" key={i}>
                              <TrendingUp size={16} />#{i + 1}
                            </span>
                          )}
                      </button>
                      {!data.owner && (
                        <button
                          className={'heart ' + (fav ? 'liked' : '')}
                          disabled={!!savingFavorite}
                          aria-busy={savingFavorite === p.id}
                          aria-pressed={fav}
                          aria-label={'Favorit ' + p.name}
                          onClick={(event) => {
                            if (!fav && !matchMedia('(prefers-reduced-motion: reduce)').matches)
                              event.currentTarget
                                .querySelector('svg')
                                .animate?.(
                                  { scale: ['0.8', '1.28', '0.94', '1'] },
                                  { duration: 380, easing: 'ease-out' },
                                )
                            toggle(p.id)
                          }}
                        >
                          <Heart fill={fav ? 'currentColor' : 'none'} />
                        </button>
                      )}
                      <div className="cardBody">
                        <button className="product" onClick={() => open(shop)}>
                          {p.name}
                        </button>
                        <button className="by" onClick={() => open(shop)}>
                          <Store size={15} />
                          <span>
                            {shop.name} <i>·</i> {favPage ? shop.city : shop.area}
                          </span>
                        </button>
                        <div className="row wrap">
                          {shop.pro && <ProBadge />}
                          <Rating shop={shop} />
                          {nearby && Number.isFinite(distanceTo(shop, position)) && (
                            <small>
                              {distanceTo(shop, position).toLocaleString('id-ID', {
                                maximumFractionDigits: 1,
                              })}{' '}
                              km
                            </small>
                          )}
                        </div>
                        {p.unit && (
                          <span className="unitLine">
                            per {p.unit}
                            {p.duration && ' · ' + p.duration}
                          </span>
                        )}
                        <div className="spread cardPrice">
                          <div className="row">
                            <strong>{price(p.price)}</strong>
                            <span className="sold">{p.sold ? p.sold + ' dipesan' : 'Baru'}</span>
                          </div>
                          <button
                            className="add circle"
                            aria-label={'Tambah ' + p.name}
                            onClick={() => open(shop, p)}
                          >
                            <span>+</span>
                          </button>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </ProductGrid>
            ) : (
              <Empty
                Icon={favPage ? Heart : Search}
                title={
                  favPage
                    ? 'Belum ada favorit'
                    : filtered
                      ? 'Belum ada yang cocok'
                      : 'Belum ada lapak ' + kind.toLowerCase() + ' di ' + current
                }
                text={
                  favPage
                    ? 'Ketuk hati di foto untuk menyimpannya di sini.'
                    : filtered
                      ? 'Coba kata kunci lain atau lihat semua kategori.'
                      : 'Pilih wilayah lain atau coba kategori berbeda.'
                }
              >
                <button
                  className="secondary"
                  onClick={() => (favPage ? go(home) : filtered ? clear() : show({ type: 'city' }))}
                >
                  {favPage ? 'Jelajah lapak' : filtered ? 'Reset pencarian' : 'Ganti lokasi'}
                </button>
              </Empty>
            )}
          </section>
        )}
        {explore && !filtered && !!localShops.length && (
          <section>
            <div className="spread sectionTitle">
              <h2>
                <Sticker name="trophy" />
                Lapak terlaris
              </h2>
              <span className="muted row">
                <Clock size={15} />7 hari terakhir
              </span>
            </div>
            <div className="stores">
              {localShops.map(({ shop, items }, i) => (
                <button className="storeTile" key={shop.id} onClick={() => open(shop)}>
                  <span className="index">{String(i + 1).padStart(2, '0')}</span>
                  <ItemImg p={items[0]} />
                  <div className="grow">
                    <div className="shopHeading">
                      <strong>{shop.name}</strong>
                      {shop.pro && <ProBadge />}
                    </div>
                    <Rating shop={shop} />
                    <p>
                      {shop.area} · {items.reduce((a, b) => a + b.sold, 0)} dipesan
                    </p>
                    <small>{items[0].name}</small>
                  </div>
                  <ChevronRight />
                </button>
              ))}
            </div>
          </section>
        )}
        {blocked && (
          <section className="profilePage panel">
            <SwitchRole owner={data.owner} done={refresh} />
          </section>
        )}
        {page === 'Pesanan' && !blocked && (
          <>
            <div className="sectionTitle">
              <h2>
                <ReceiptText />
                Pesanan saya
              </h2>
            </div>
            {data.orders.length ? (
              <div className="orderGrid">
                {data.orders.map((o) => {
                  const shop = getShop(data, o.shop)
                  return (
                    <Order
                      key={o.id}
                      order={o}
                      shop={shop}
                      openShop={() => open(shop)}
                      confirmation={
                        <>
                          <CheckoutDetails order={o} shop={shop} show={show} />
                          {o.code && <BuyerCode order={o} shop={shop} />}
                        </>
                      }
                    >
                      <div className="row wrap">
                        {o.unavailable && ['Baru', 'Diproses'].includes(o.status) && (
                          <button
                            className="secondary small"
                            onClick={() => show({ type: 'support', order: o })}
                          >
                            Bantuan pesanan
                          </button>
                        )}
                        {data.buyer && o.status === 'Baru' && canCancel(o) && (
                          <button className="link" onClick={() => show({ type: 'cancel', order: o })}>
                            Batalkan
                          </button>
                        )}
                        {data.buyer && !shop?.example && (
                          <ThreadButton
                            order={o}
                            open={() => show({ type: 'thread', order: o, shop })}
                          />
                        )}

                        {o.status === 'Selesai' && (
                          <ReceiptButton open={() => show({ type: 'receipt', id: o.id })} />
                        )}
                        {o.status === 'Selesai' &&
                          data.buyer &&
                          shop &&
                          !shop.example &&
                          shop.phone !== data.buyer.phone &&
                          (o.stars ? (
                            <span className="tag">Nilaimu · {o.stars}/5</span>
                          ) : (
                            <button
                              className="primary small"
                              onClick={() => show({ type: 'review', shop, order: o })}
                            >
                              Nilai lapak
                            </button>
                          ))}
                        {shop?.phone && !o.code && (
                          <Chat
                            phone={shop.phone}
                            text={'Halo, mau tanya pesanan #' + o.id.slice(0, 6).toUpperCase()}
                          />
                        )}
                        {!!shop?.example && <span className="tag">Simulasi</span>}
                      </div>
                    </Order>
                  )
                })}
              </div>
            ) : (
              <Empty
                title={data.buyer ? 'Belum ada pesanan' : 'Masuk untuk melihat pesanan'}
                text="Riwayat pesanan dan struk ada di akun pembeli."
              >
                <button className="primary" onClick={() => go(data.buyer ? home : '/akun')}>
                  {data.buyer ? 'Jelajah lapak' : 'Masuk sebagai pembeli'}
                </button>
              </Empty>
            )}
          </>
        )}
        {page === 'Akun pembeli' && !blocked && (
          <Account buyer={data.buyer} done={refresh} go={go} support={data.support} />
        )}
      </main>
      <BuyerFooter go={go} support={data.support} onGuide={(topic) => show({ type: 'guide', topic })} />
      {modal?.type === 'review' && (
        <ReviewForm
          {...modal}
          close={close}
          done={async () => {
            close()
            notify('Terima kasih, ulasanmu sudah terbit')
            await refresh()
          }}
        />
      )}
      {modal?.type === 'guide' && (
        <Guide topic={modal.topic} demo={local.some((shop) => shop.example)} close={close} />
      )}
      {modal?.type === 'support' && (
        <SupportTickets order={modal.order} support={data.support} close={close} />
      )}
      {modal?.type === 'payment' && (
        <PaymentDialog
          id={modal.id}
          order={data.orders.find((o) => o.id === modal.id)}
          close={close}
          after={async (text) => {
            close()
            notify(text)
            await refresh()
          }}
        />
      )}
      {modal?.type === 'cancel' && (
        <CancelOrder
          order={modal.order}
          shop={getShop(data, modal.order.shop)}
          close={close}
          refresh={refresh}
        />
      )}
      {modal?.type === 'thread' && (
        <Conversation
          channel={channel}
          side="buyer"
          partner={modal.shop?.name || modal.order.shopName || 'Lapak'}
          order={modal.order}
          close={() => {
            close()
            refresh().catch(() => {})
          }}
        />
      )}
      {modal?.type === 'city' && (
        <LocationPicker shops={data.shops} choose={goCity} {...{ close, current }} />
      )}
      {modal?.type === 'filter' && (
        <Filter
          setPosition={setPosition}
          {...{ filters, local, close }}
          apply={(f) => {
            setFilters(f)
            close()
          }}
        />
      )}
      {modal?.type === 'cart' && (
        <Modal close={close} title="Keranjang">
          <Empty title="Keranjang masih kosong" text="Pilih menu yang ingin dipesan dari satu lapak.">
            <button className="secondary" onClick={() => go(home)}>
              Jelajah lapak
            </button>
          </Empty>
        </Modal>
      )}
      {modal?.type === 'order' && (
        <Shop
          {...{ data, cart, setCart, modal, close, refresh }}
          seeOrders={() => {
            go('/pesanan')
            refresh().catch(() => {})
          }}
          done={async (paymentId, replayed) => {
            setCart(null)
            go('/pesanan')
            if (paymentId && !replayed) show({ type: 'payment', id: paymentId })
            notify(
              replayed
                ? 'Pesanan sudah tercatat. Cek statusnya di sini.'
                : modal.shop.example
                  ? 'Simulasi selesai'
                  : 'Pesanan masuk ke lapak',
            )
            await refresh()
          }}
        />
      )}
      {modal?.type === 'receipt' && data.buyer && <Receipt id={modal.id} close={close} />}
      {message && (
        <div role="status" className="toast">
          <Check />
          {message}
        </div>
      )}
    </div>
  )
  function goCityOnly(c) {
    setCity(c)
    localStorage.city = c
  }
}

function CancelOrder({ order, shop, close, refresh }) {
  const { run, busy, error } = useAction()
  const [reason, setReason] = useState('')
  const [detail, setDetail] = useState('')
  const other = reason === 'Lainnya'
  const ready = reason && (!other || validCancelDetail(detail))
  function submit(e) {
    e.preventDefault()
    if (!ready || busy) return
    run(async () => {
      await api('cancel', { id: order.id, reason, detail: other ? detail.trim() : undefined })
      close()
      await refresh()
    })
  }
  return (
    <Modal title="Batalkan pesanan?" close={() => !busy && close()}>
      <form className="stack" onSubmit={submit}>
        <div className="spread decisionSummary">
          <div>
            <b>{shop?.name || order.shopName}</b>
            <p>#{order.id.slice(0, 6).toUpperCase()}</p>
          </div>
          <strong>{price(total(order.items))}</strong>
        </div>
        <fieldset className="cancelOptions" disabled={busy}>
          <legend>Kenapa kamu ingin membatalkan?</legend>
          <p>Alasan ini akan dilihat oleh penjual.</p>
          {cancelReasons.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="reason"
                value={option}
                required
                checked={reason === option}
                onChange={() => setReason(option)}
              />
              {option}
            </label>
          ))}
        </fieldset>
        {other && (
          <label>
            Alasan lain
            <input
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              disabled={busy}
              placeholder="Tulis alasan singkat"
              minLength={5}
              maxLength={200}
              required
            />
            <span className="muted fine">5–200 karakter. Hindari mencantumkan data pribadi.</span>
          </label>
        )}
        <p className="fine">
          Jika kamu membatalkan 3 kali dalam satu jam, kamu perlu menunggu 15 menit untuk memesan lagi di
          lapak ini.
        </p>
        {error}
        <div className="decisionActions">
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            Tetap pesan
          </button>
          <button className="primary cancelSubmit" disabled={busy || !ready}>
            {busy ? 'Membatalkan…' : 'Ya, batalkan'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Filter({ filters, local, apply, close, setPosition }) {
  const [f, set] = useState(filters)
  const { busy, run, error } = useAction()
  const invalid = f.minPrice !== '' && f.maxPrice !== '' && Number(f.minPrice) > Number(f.maxPrice)
  return (
    <Modal title="Filter pencarian" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (invalid) return
          run(async () => {
            if (f.sort === 'near') setPosition(await getPosition())
            apply(f)
          })
        }}
      >
        <label>
          Urutkan
          <select value={f.sort} onChange={(e) => set({ ...f, sort: e.target.value })}>
            <option value="auto">Otomatis · Terdekat saat mencari</option>
            <option value="sold">Terlaris minggu ini</option>
            <option value="near">Terdekat dari lokasi saya</option>
            <option value="low">Harga terendah</option>
            <option value="high">Harga tertinggi</option>
          </select>
        </label>
        <label>
          Kawasan
          <select value={f.area} onChange={(e) => set({ ...f, area: e.target.value })}>
            <option value="">Semua kawasan</option>
            {[...new Set(local.map((s) => s.area))].sort().map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <fieldset className="priceRange">
          <legend>Rentang harga (Rp)</legend>
          <div className="two">
            <label>
              Minimum
              <input
                type="number"
                inputMode="numeric"
                min="0"
                max="100000000"
                aria-label="Harga minimal (Rp)"
                placeholder="0"
                value={f.minPrice}
                onChange={(e) => set({ ...f, minPrice: e.target.value })}
              />
            </label>
            <label>
              Maksimum
              <input
                type="number"
                inputMode="numeric"
                min="0"
                max="100000000"
                aria-label="Harga maksimal (Rp)"
                placeholder="Tanpa batas"
                value={f.maxPrice}
                onChange={(e) => set({ ...f, maxPrice: e.target.value })}
              />
            </label>
          </div>
          {invalid && (
            <p className="error" role="alert">
              Harga minimum tidak boleh melebihi maksimum.
            </p>
          )}
          <div className="row wrap">
            {[
              [0, 20000, '≤ 20 ribu'],
              [20000, 50000, '20–50 ribu'],
              [50000, 100000, '50–100 ribu'],
              [100000, '', '≥ 100 ribu'],
            ].map(([low, high, label]) => {
              const selected = f.minPrice === String(low) && f.maxPrice === String(high)
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    set({
                      ...f,
                      minPrice: selected ? '' : String(low),
                      maxPrice: selected ? '' : String(high),
                    })
                  }
                >
                  {label}
                </button>
              )
            })}
          </div>
        </fieldset>
        <div className="row">
          <button type="button" className="secondary" onClick={() => set(defaults)}>
            Reset
          </button>
          <button className="primary grow" disabled={busy || invalid}>
            Terapkan
          </button>
        </div>
        {error}
      </form>
    </Modal>
  )
}

function Shop({ data, modal, cart, setCart, close, done, refresh, seeOrders }) {
  const shop = getShop(data, modal.shop.id)
  const submit = useOrderSubmit('buy', data.buyer?.id)
  const [qty, set] = useState(modal.qty)
  const [review, setReview] = useState(false)
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [checkout, setCheckout] = useState({
    fix: null,
    method: 'COD',
    fulfillment: 'pickup',
    address: '',
  })
  const [paying, setPaying] = useState(false)
  const products = shop ? storeItems(data, shop) : []
  const items = pick(products, qty)
  const previous = useRef(data.products)
  const [change, setChange] = useState('')
  useLayoutEffect(() => {
    if (!shop || data.products === previous.current) return
    const changed = previous.current.filter(
      (p) =>
        qty[p.id] > 0 &&
        !products.some((item) => item.id === p.id && item.price === p.price && item.name === p.name),
    )
    previous.current = data.products
    if (!changed.length) return
    setChange(
      'Stok atau harga berubah untuk ' +
        changed.map((p) => p.name).join(', ') +
        '. Periksa pilihanmu lagi.',
    )
    set(Object.fromEntries(items.map((i) => [i.id, i.qty])))
    setReview(false)
    setPaying(false)
    setConfirming(false)
    setCheckout((c) => ({ ...c, fix: null }))
  }, [data.products, shop, qty])
  if (!shop)
    return (
      <Modal title="Lapak tidak tersedia" close={close}>
        <p>Lapak ini belum bisa menerima pesanan. Jangan kirim pembayaran.</p>
      </Modal>
    )
  const other = cart && cart.shop !== shop.id
  const save = () => {
    if (items.length)
      setCart({
        shop: shop.id,
        qty: Object.fromEntries(items.map((i) => [i.id, i.qty])),
        names: Object.fromEntries(items.map((i) => [i.id, i.name])),
      })
    else if (!other) setCart(null)
    close()
  }
  const active = data.orders.filter(
    (o) => ['Baru', 'Diproses'].includes(o.status) && !getShop(data, o.shop)?.example,
  )
  const blocked = !shop.example && orderBlock(active, shop.id)
  const here = active.filter((o) => o.shop === shop.id)
  const notice = blocked && (
    <div className="activeNotice stack" role="status">
      <div>
        <b>{blocked}</b>
        {(here.length ? here : active).map((o) => (
          <p key={o.id}>
            {getShop(data, o.shop)?.name || o.shopName} · #{o.id.slice(0, 6).toUpperCase()} · {o.status}
          </p>
        ))}
      </div>
      <p>
        {here.length
          ? 'Tunggu sampai pesanan di sini selesai atau dibatalkan.'
          : 'Tunggu sampai salah satu pesanan selesai atau dibatalkan.'}
      </p>
      <button className="primary" onClick={seeOrders}>
        Lihat pesanan aktif <ArrowRight size={17} />
      </button>
    </div>
  )
  if (notice && review)
    return (
      <Modal title={shop.name} close={close}>
        {notice}
      </Modal>
    )
  if (confirming && data.buyer)
    return (
      <ConfirmOrder
        {...{ shop, items, note, done, checkout, refresh, submit }}
        back={() => setConfirming(false)}
      />
    )
  if (paying && data.buyer)
    return (
      <Checkout
        shop={shop}
        items={items}
        value={checkout}
        set={setCheckout}
        back={() => setPaying(false)}
        next={() => setConfirming(true)}
      />
    )
  return (
    <Modal
      label={!review ? shop.name : undefined}
      title={
        review ? (
          data.buyer ? (
            'Periksa pesanan'
          ) : (
            'Akun pembeli'
          )
        ) : (
          <span className="shopTitle">
            {shop.logo && <ShopLogo shop={shop} />}
            <span className="shopHeading">
              {shop.name}
              {shop.pro && <ProBadge />}
            </span>
          </span>
        )
      }
      close={close}
    >
      {!review && (
        <>
          <Contact shop={shop} buyer={data.buyer} />
          <StoreReviews shop={shop} />
        </>
      )}
      {review && data.owner ? (
        <SwitchRole owner={data.owner} done={refresh} />
      ) : review && !data.buyer ? (
        <div className="stack">
          <p>Masuk atau daftar untuk melanjutkan. Pilihanmu di {shop.name} tetap tersimpan.</p>
          <BuyerForm done={refresh} />
          <button className="link" onClick={() => setReview(false)}>
            <ArrowLeft />
            Kembali
          </button>
        </div>
      ) : review ? (
        <div className="stack top">
          <button type="button" className="link" onClick={() => setReview(false)}>
            <ArrowLeft /> Ubah pesanan di {shop.name}
          </button>
          {items.map((i) => (
            <div key={i.id} className="spread">
              <span>
                {i.qty} × {i.name}
              </span>
              <b>{price(i.price * i.qty)}</b>
            </div>
          ))}
          <div className="accountLine">
            <b>{data.buyer?.name}</b>
            <p>+{data.buyer?.phone}</p>
          </div>
          <label>
            Catatan untuk lapak
            <textarea
              name="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows="2"
              maxLength={700}
              placeholder={
                shop.kind === 'Jasa'
                  ? 'Jadwal yang diinginkan dan kebutuhan khusus'
                  : 'Contoh, sambal dipisah, ambil jam 12'
              }
            />
          </label>
          <p className="notice">
            {shop.example
              ? 'Simulasi di lapak contoh langsung selesai. Pesanan tidak dikirim ke penjual.'
              : 'Untuk pesanan pertama, kirim kode konfirmasi ke lapak lewat WhatsApp setelah memesan.'}{' '}
            Aktifkan lokasi presisi untuk memeriksa batas 30 km.
          </p>
          <button
            type="button"
            className="primary"
            disabled={!items.length}
            onClick={() => setPaying(true)}
          >
            {shop.example ? 'Periksa lokasi' : 'Lanjut ke pembayaran'} · {price(total(items))}
          </button>
        </div>
      ) : (
        <>
          {notice}
          {change && (
            <p className="notice" role="status">
              {change}
            </p>
          )}
          <p className="hint top">{shop.kind === 'Jasa' ? 'Daftar layanan' : 'Daftar menu'}</p>
          <Quantities {...{ products, qty }} setQty={set} />
          {other && !blocked && (
            <p className="notice">Melanjutkan pesanan akan mengganti keranjang dari lapak sebelumnya.</p>
          )}
          <div className="row actions">
            <button className="secondary" onClick={save}>
              {items.length ? (blocked ? 'Simpan di keranjang' : 'Simpan') : 'Tutup'}
            </button>
            {!blocked && (
              <button className="primary grow" disabled={!items.length} onClick={() => setReview(true)}>
                Pesan · {price(total(items))}
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}

function ConfirmOrder({ shop, items, note, back, done, checkout, refresh, submit }) {
  const { busy, run, error } = useAction()
  const count = items.reduce((n, item) => n + item.qty, 0)
  function confirm(event) {
    if (event.detail > 1 || busy) return
    run(async () => {
      const { method, fulfillment, fix, address } = checkout
      const { id, replayed } = await submit({
        shop: shop.id,
        items,
        note,
        confirmed: true,
        method,
        fulfillment,
        ticket: fix?.ticket,
        address: fulfillment === 'delivery' ? address : undefined,
      }).catch(async (err) => {
        if ([400, 403, 409].includes(err.status)) await refresh().catch(() => {})
        throw err
      })
      await done(!shop.example && method !== 'COD' ? id : null, replayed)
    })
  }
  return (
    <Modal
      title={shop.example ? 'Buat pesanan simulasi?' : 'Kirim pesanan sekarang?'}
      close={() => !busy && back()}
    >
      <div className="stack">
        <div className="decisionSummary">
          <div className="row">
            <Store size={19} />
            <b>{shop.name}</b>
          </div>
          <div className="decisionItems">
            {items.map((item) => (
              <div key={item.id} className="spread">
                <span>
                  {item.qty} × {item.name}
                </span>
                <span>{price(item.price * item.qty)}</span>
              </div>
            ))}
            {!shop.example && (
              <div>
                <b>
                  {fulfillmentLabel(shop, checkout.fulfillment === 'delivery')} ·{' '}
                  {checkout.method === 'Bank' ? 'Transfer bank' : checkout.method}
                </b>
                {checkout.fulfillment === 'delivery' && (
                  <p>{checkout.address} · Ongkos perjalanan terpisah</p>
                )}
              </div>
            )}
            {note.trim() && <p>“{note.trim()}”</p>}
          </div>
          <div className="spread">
            <b>Total · {count} item</b>
            <strong>{price(total(items))}</strong>
          </div>
        </div>
        <p>
          {shop.example
            ? 'Ini hanya simulasi. Pesanan langsung selesai dan tidak dikirim ke penjual.'
            : checkout.method === 'COD'
              ? 'Bayar saat serah terima. Pesanan bisa dibatalkan selama statusnya masih Baru.'
              : 'Setelah pesanan dibuat, lanjutkan pembayaran langsung ke lapak. Penjual perlu mengecek dana sebelum memproses pesanan.'}
        </p>
        {error}
        <div className="decisionActions">
          <button className="secondary" disabled={busy} onClick={back}>
            Tidak, kembali
          </button>
          <button className="primary" disabled={busy} onClick={confirm}>
            {busy ? 'Memproses…' : 'Ya, pesan'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
createRoot(document.getElementById('root')).render(<App />)
