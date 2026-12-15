import {
  Account,
  BuyerForm,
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
  Empty,
  Sticker,
  icons,
  Modal,
  useAction,
  Quantities,
  pick,
  Chat,
  ItemImg,
  Order,
} from './common'
import { categories, services, normalize, price, total, pages, pagePath } from './domain'
import { Access, Merchant } from './merchant'
import { ProductGrid } from './product-grid'
import { Receipt, ReceiptButton } from './reports'
import '@fontsource-variable/nunito'
import '@fontsource-variable/plus-jakarta-sans'
import './style.css'
import './reports.css'

const defaults = { sort: 'sold', area: '', budget: '' }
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
  const [favorites, setFavorites] = useState(() => JSON.parse(localStorage.faves || '[]'))
  const [cat, setCat] = useState('')
  const [term, setTerm] = useState('')
  const [filters, setFilters] = useState(defaults)
  const [all, setAll] = useState(false)
  const [modal, show] = useState(null)
  const [cart, setCart] = useState(null)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const theme = (page === 'Lapak Saya' && data?.owner?.kind) || kind
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.kategori = theme
    document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root)
      .getPropertyValue('--surface')
      .trim()
  }, [theme])
  const timer = useRef()
  const notify = (text) => {
    clearTimeout(timer.current)
    setMessage(text)
    timer.current = setTimeout(() => setMessage(''), 3200)
  }
  const request = useRef(0)
  const refresh = async () => {
    const id = ++request.current
    const v = await api('state')
    if (id === request.current) {
      setData(v)
      setFailed(false)
    }
    return v
  }
  useEffect(() => {
    refresh().catch(() => setFailed(true))
    const onSession = (event) => {
      if (event.key === 'sessionChanged' || event.persisted) location.reload()
    }
    window.addEventListener('storage', onSession)
    window.addEventListener('pageshow', onSession)
    return () => {
      window.removeEventListener('storage', onSession)
      window.removeEventListener('pageshow', onSession)
    }
  }, [])
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible' && !modal) refresh().catch(() => {})
    }, 15000)
    return () => clearInterval(id)
  }, [modal])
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
    const title = route.tab ? route.tab + ' · Lapak Saya' : page === 'Jelajah' ? kind : page
    document.title = title + ' | Jajanin'
  }, [route])
  function go(path, activeKind = kind) {
    if (path !== route.path) history.pushState({ kind: activeKind }, '', path)
    else if (history.state?.kind !== activeKind) history.replaceState({ kind: activeKind }, '', path)
    syncPage()
    if (!pages[path].tab || !route.tab) window.scrollTo(0, 0)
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
  if (!data)
    return (
      <div className="loading">
        <img width="56" src="/logo.svg" alt="Memuat Jajanin" />
      </div>
    )
  const cities = [...new Set(data.shops.map((s) => s.city))]
  const current = city || (cities.includes('Bandung') ? 'Bandung' : cities[0] || 'Bandung')
  const local = data.shops.filter((s) => s.city === current && s.kind === kind)
  const products = data.products.filter((p) => p.available)
  const explore = page === 'Jelajah'
  const favPage = page === 'Favorit'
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
      (!filters.budget || p.price <= Number(filters.budget)) &&
      normalize(term)
        .split(' ')
        .every((w) => terms.includes(w))
    )
  })
  if (filters.sort === 'low' && !favPage) matches.sort((a, b) => a.price - b.price)
  if (filters.sort === 'high' && !favPage) matches.sort((a, b) => b.price - a.price)
  const localShops = local
    .map((shop) => ({ shop, items: storeItems(data, shop) }))
    .filter((l) => l.items.length)
    .sort((a, b) => b.items.reduce((n, p) => n + p.sold, 0) - a.items.reduce((n, p) => n + p.sold, 0))
  const open = (shop, item = null, checkout = false) => {
    const prev = cart?.shop === shop.id ? cart.qty : {}
    const qty = item ? { ...prev, [item.id]: (prev[item.id] || 0) + 1 } : prev
    show({ type: 'order', shop, qty, checkout })
  }
  const toggle = (id) => {
    const next = favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id]
    localStorage.faves = JSON.stringify(next)
    setFavorites(next)
    notify(next.includes(id) ? 'Disimpan di Favorit' : 'Dihapus dari Favorit')
  }
  const cartCount = Object.values(cart?.qty || {}).reduce((a, b) => a + b, 0)
  const close = () => show(null)
  const visible = all || filtered || favPage ? matches : matches.slice(0, 4)
  const dashboard = page === 'Lapak Saya' && data.owner
  const blocked = (route.tab && data.buyer) || (data.owner && ['Akun pembeli', 'Pesanan'].includes(page))
  return (
    <>
      <header>
        <div className="container topbar">
          <button className="brand" onClick={() => go(home)}>
            <span className="brandIcon" aria-hidden="true" />
            Jajanin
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
            {nav.map(([name, Icon, path]) => (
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
            <button
              className={'merchantButton ' + (route.tab ? 'selected' : '')}
              aria-label="Lapak Saya"
              onClick={() => go('/lapak')}
            >
              <Store size={19} />
              <span>Lapak Saya</span>
            </button>
          </div>
        </div>
      </header>
      <main className="container">
        {explore && (
          <>
            <div className="startHead">
              <h1>
                Lagi cari apa<span>?</span>
              </h1>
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
            {visible.length ? (
              <ProductGrid>
                {visible.map((p, i) => {
                  const shop = getShop(data, p.shop),
                    fav = favorites.includes(p.id)
                  return (
                    <article className="card" key={p.id}>
                      <button
                        className="cover"
                        onClick={() => open(shop, p)}
                        aria-label={'Pesan ' + p.name}
                      >
                        <ItemImg p={p} />
                        {!favPage && filters.sort === 'sold' && p.sold > 0 && (
                          <span className="rank" key={i}>
                            <TrendingUp size={16} />#{i + 1}
                          </span>
                        )}
                      </button>
                      <button
                        className={'heart ' + (fav ? 'liked' : '')}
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
                      <div className="cardBody">
                        <button className="product" onClick={() => open(shop, p)}>
                          {p.name}
                        </button>
                        <button className="by" onClick={() => open(shop)}>
                          <Store size={15} />
                          <span>
                            {shop.name} <i>·</i> {favPage ? shop.city : shop.area}
                          </span>
                        </button>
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
                    <strong>{shop.name}</strong>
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
                      confirmation={o.code && shop && <BuyerCode order={o} shop={shop} />}
                    >
                      <div className="row wrap">
                        {data.buyer && o.status === 'Baru' && (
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
        {page === 'Akun pembeli' && !blocked && <Account buyer={data.buyer} done={refresh} go={go} />}
        {route.tab && !data.owner && !blocked && <Access data={data} done={enterShop} />}
        {dashboard && (
          <Merchant {...{ data, go, refresh, notify, home }} section={route.tab} key={data.owner.id} />
        )}
      </main>
      <footer className="container spread wrap">
        <span>Jajanin · {local.some((s) => s.example) ? 'Termasuk data contoh' : 'UMKM lokal'}</span>
        <a href="/credits.txt" target="_blank" rel="noreferrer">
          Kredit foto dan ikon
        </a>
      </footer>
      {modal?.type === 'cancel' && <CancelOrder order={modal.order} close={close} refresh={refresh} />}
      {modal?.type === 'thread' && (
        <Conversation
          side="buyer"
          partner={modal.shop?.name || 'Lapak'}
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
          done={async () => {
            setCart(null)
            go('/pesanan')
            notify(modal.shop.example ? 'Simulasi selesai' : 'Pesanan masuk ke lapak')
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
    </>
  )
  async function enterShop() {
    const v = await refresh()
    setCart(null)
    goCityOnly(v.owner.city)
    go(route.path, v.owner.kind)
  }
  function goCityOnly(c) {
    setCity(c)
    localStorage.city = c
  }
}

function SwitchRole({ owner, done }) {
  const { run, error, busy } = useAction()
  return (
    <div className="stack">
      <h2>{owner ? 'Masuk sebagai pembeli' : 'Masuk ke lapak'}</h2>
      <p>
        {owner
          ? 'Kamu sedang masuk sebagai pelapak di ' + owner.name + '.'
          : 'Kamu sedang masuk sebagai pembeli.'}{' '}
        Keluar dulu untuk berganti peran di browser ini.
      </p>
      {!!owner?.example && <p className="notice">Sesi demo berakhir saat kamu keluar.</p>}
      {error}
      <button
        className="primary"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await api(owner ? 'access' : 'buyer', { mode: 'logout' })
            await done()
          })
        }
      >
        {owner ? 'Keluar dari lapak' : 'Keluar dari akun pembeli'}
      </button>
    </div>
  )
}

function CancelOrder({ order, close, refresh }) {
  const { run, busy, error } = useAction()
  return (
    <Modal title="Batalkan pesanan?" close={close}>
      <div className="stack">
        <p>
          Pesanan #{order.id.slice(0, 6).toUpperCase()} akan dibatalkan. Pesanan yang sudah diproses
          perlu dikonfirmasi langsung ke lapak.
        </p>
        {error}
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await api('cancel', { id: order.id })
              await refresh()
              close()
            })
          }
        >
          Ya, batalkan
        </button>
      </div>
    </Modal>
  )
}

function Filter({ filters, local, apply, close }) {
  const [f, set] = useState(filters)
  return (
    <Modal title="Filter pencarian" close={close}>
      <div className="stack">
        <label>
          Urutkan
          <select value={f.sort} onChange={(e) => set({ ...f, sort: e.target.value })}>
            <option value="sold">Terlaris minggu ini</option>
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
        <label>
          Harga maksimal (Rp)
          <input
            type="number"
            min="0"
            value={f.budget}
            placeholder="Tanpa batas"
            onChange={(e) => set({ ...f, budget: e.target.value })}
          />
        </label>
        <div className="row">
          <button className="secondary" onClick={() => set(defaults)}>
            Reset
          </button>
          <button className="primary grow" onClick={() => apply(f)}>
            Terapkan
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Shop({ data, modal, cart, setCart, close, done, refresh }) {
  const { shop } = modal
  const [qty, set] = useState(modal.qty)
  const [review, setReview] = useState(false)
  const { busy, run, error } = useAction()
  const products = storeItems(data, shop)
  const items = pick(products, qty)
  const other = cart && cart.shop !== shop.id
  const save = () => {
    if (items.length) setCart({ shop: shop.id, qty })
    else if (!other) setCart(null)
    close()
  }
  const submit = (e) => {
    e.preventDefault()
    const values = Object.fromEntries(new FormData(e.currentTarget))
    run(async () => {
      await api('buy', { ...values, shop: shop.id, items })
      await done()
    })
  }
  return (
    <Modal
      title={review ? (data.buyer ? 'Konfirmasi pesanan' : 'Akun pembeli') : shop.name}
      close={close}
    >
      {!review && <Contact shop={shop} />}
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
        <form className="stack top" onSubmit={submit}>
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
            Tidak ada pembayaran di aplikasi.
          </p>
          {error}
          <button className="primary" disabled={busy}>
            Buat pesanan · {price(total(items))}
          </button>
        </form>
      ) : (
        <>
          <p className="hint top">{shop.kind === 'Jasa' ? 'Daftar layanan' : 'Daftar menu'}</p>
          <Quantities {...{ products, qty }} setQty={set} />
          {other && (
            <p className="notice">Melanjutkan pesanan akan mengganti keranjang dari lapak sebelumnya.</p>
          )}
          <div className="row actions">
            <button className="secondary" onClick={save}>
              {items.length ? 'Simpan' : 'Tutup'}
            </button>
            <button className="primary grow" disabled={!items.length} onClick={() => setReview(true)}>
              Pesan · {price(total(items))}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
createRoot(document.getElementById('root')).render(<App />)
