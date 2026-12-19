import { MerchantGuide } from './guide'
import { useChatEvents } from './chat'
import { useOrderSubmit } from './submit'
import { NotificationBell } from './notifications'
import {
  PaymentSettings,
  PaymentDialog,
  ReceiveCash,
  CheckoutDetails,
  canProcess,
  canCancel,
} from './checkout'
import { ShopFields, EditShop, Verify, ThreadButton, Conversation } from './market'
import { Reports, ReceiptButton, Receipt } from './reports'
import { ProPage } from './pro'
import { Settings, Trends, LicenseFields } from './settings'
import { Changelog } from './changelog'
import { resizePhoto } from './photos'
import React, { useState, useEffect } from 'react'
import {
  Settings as SettingsIcon,
  TrendingUp,
  Crown,
  Plus,
  ChartColumn,
  LockKeyhole,
  ClipboardList,
  BookOpen,
  LogOut,
  Store,
  Trash2,
  ChevronRight,
  PenLine,
  ReceiptText,
  ArrowRight,
  MessageCircle,
} from 'lucide-react'
import {
  Modal,
  ProBadge,
  ShopLogo,
  api,
  Empty,
  useAction,
  useRefresh,
  Order,
  Chat,
  Quantities,
  pick,
  ItemImg,
  Wordmark,
} from './common'
import { extract, price, total, calculate, categories, services, proTerms } from './domain'

export function Access({ data, done }) {
  const demo = data.shops.filter((s) => s.example)
  const referral = new URLSearchParams(location.search).get('ref') || ''
  const [mode, setMode] = useState(referral ? 'register' : 'login')
  const { run, busy, error } = useAction()
  function submit(e) {
    e.preventDefault()
    const values = Object.fromEntries(new FormData(e.currentTarget))
    run(async () => {
      await api('access', { mode, ...values })
      if (referral) history.replaceState(null, '', location.pathname)
      await done()
    })
  }
  const form = (
    <>
      <div className="tabs">
        {[
          ['login', 'Masuk'],
          ['register', 'Daftar'],
          ...(demo.length ? [['demo', 'Coba demo']] : []),
        ].map(([k, v]) => (
          <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>
            {v}
          </button>
        ))}
      </div>
      <form key={mode} className="stack top" onSubmit={submit}>
        {mode === 'demo' ? (
          <>
            <p>Coba catat pesanan, lihat menu terlaris, dan hitung modal dengan lapak contoh.</p>
            <label>
              Pilih lapak contoh
              <select name="id">
                {demo.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.city}
                  </option>
                ))}
              </select>
            </label>
            <p className="notice">
              Simulasi terpisah dari akun pembeli dan berakhir saat kamu keluar. Gunakan data fiktif.
            </p>
          </>
        ) : (
          <>
            {mode === 'register' && <ShopFields />}
            {mode === 'register' && (
              <>
                <LicenseFields />
                <p className="fine">
                  Hanya untuk makanan dan jasa UMKM yang sah. Narkotika, alkohol, rokok, vape, obat dan
                  layanan yang memerlukan pemeriksaan khusus tidak didukung.
                </p>
              </>
            )}
            {mode === 'register' && (
              <label>
                Kode undangan (opsional)
                <input name="referral" maxLength={12} defaultValue={referral} autoComplete="off" />
              </label>
            )}
            <label>
              Nama pengguna
              <input
                name="username"
                required
                autoComplete="username"
                placeholder="Tanpa spasi"
                maxLength={36}
              />
            </label>
            <label>
              Kata sandi
              <input
                name="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                type="password"
                required
                minLength={mode === 'login' ? 8 : 10}
                maxLength={128}
                placeholder={mode === 'login' ? 'Kata sandi' : 'Minimal 10 karakter'}
              />
            </label>
          </>
        )}
        {error}
        <button className="primary" disabled={busy}>
          {mode === 'demo' ? 'Buka lapak contoh' : mode === 'login' ? 'Masuk ke lapak' : 'Daftar lapak'}{' '}
          <ArrowRight size={18} />
        </button>
      </form>
    </>
  )
  return (
    <section className="profilePage panel">
      <h1>Kelola lapak</h1>
      {form}
    </section>
  )
}

export function MitraBrand() {
  return (
    <a className="brand partnerBrand" href="/mitra" aria-label="Jajanin Mitra">
      <Wordmark compact />
      <small>Mitra</small>
    </a>
  )
}

export function Merchant({ data, go, refresh, notify, section }) {
  const shop = data.owner
  const service = shop.kind === 'Jasa'
  const catalog = service ? 'Layanan' : 'Menu'
  const [guide, setGuide] = useState(false)
  const startGuide = () => setGuide(true)
  const [dash, setDash] = useState(null)
  const tab = section === 'Katalog' ? catalog : section
  const [modal, show] = useState(null)
  const [filter, setFilter] = useState('Semua')
  const { run, error, busy } = useAction()
  const products = data.products.filter((p) => p.shop === shop.id)
  const active = products.filter((p) => p.available)
  const load = useRefresh('dashboard', setDash)
  const channel = useChatEvents(!shop.example && shop.id, load, modal)
  useEffect(() => {
    run(load)
    const timer = setInterval(() => {
      load(true).catch(() => {})
    }, 12000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!guide) show(null)
  }, [section])
  const close = () => show(null)
  const after = async (text) => {
    await Promise.all([load(), refresh()])
    close()
    notify(text)
  }
  function update(path, body, text) {
    run(async () => {
      await api(path, body).catch(async (err) => {
        if (err.status === 409) await refresh().catch(() => {})
        throw err
      })
      await after(text)
    })
  }
  const logout = () =>
    run(async () => {
      await api('access', { mode: 'logout' })
      await refresh()
      go('/mitra')
    })
  if (!dash) return error || <p className="top">Memuat lapak…</p>
  const pro = dash.pro.active
  const full = !pro && products.length >= proTerms.freeItems
  const chats = dash.orders.filter((o) => o.online).sort((a, b) => b.unread - a.unread)
  const unread = chats.reduce((n, o) => n + o.unread, 0) + dash.inbox.length
  const open = dash.orders.filter((o) => ['Baru', 'Diproses'].includes(o.status))
  const completed = dash.orders.filter((o) => o.finished >= Date.now() - 7 * 86400000)
  const shown = dash.orders.filter((o) => filter === 'Semua' || o.status === filter)
  const record = () => (active.length ? show({ type: 'record' }) : go('/mitra/katalog'))
  return (
    <div className="partnerFrame">
      {guide && <MerchantGuide go={go} show={show} finish={() => setGuide(false)} />}
      <aside className="partnerSide">
        <MitraBrand />
        <div className="partnerNav" role="navigation" aria-label="Menu mitra">
          {[
            ['Pesanan', ClipboardList, '/mitra'],
            ['Laporan', ChartColumn, '/mitra/laporan'],
            ['Chat masuk', MessageCircle, '/mitra/chat', 'Chat'],
            [catalog, BookOpen, '/mitra/katalog'],
            ['Jajanin Pro', Crown, '/mitra/pro', 'Pro'],
          ].map(([name, Icon, path, short]) => (
            <a
              href={path}
              key={name}
              aria-label={name}
              aria-current={name === tab ? 'page' : undefined}
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault()
                  go(path)
                }
              }}
            >
              <Icon />
              <span>{name}</span>
              <small>{short || name}</small>
              {name === 'Chat masuk' && !!unread && <b>{unread}</b>}
            </a>
          ))}
        </div>
        <div className="partnerLinks">
          {[
            ['Tren lokal', TrendingUp, '/mitra/tren'],
            ['Pengaturan', SettingsIcon, '/mitra/pengaturan'],
          ].map(([name, Icon, path]) => (
            <a
              key={name}
              aria-label={name}
              title={name}
              href={path}
              aria-current={section === name ? 'page' : undefined}
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                  e.preventDefault()
                  go(path)
                }
              }}
            >
              <Icon />
              <span>{name}</span>
            </a>
          ))}
          <button aria-label="Keluar" title="Keluar" onClick={logout} disabled={busy}>
            <LogOut />
            <span>Keluar</span>
          </button>
        </div>
      </aside>
      <main className="dashboard">
        <div className="partnerTop spread">
          <div className="row grow">
            {shop.logo ? (
              <ShopLogo shop={shop} />
            ) : (
              <span className="shopMark">
                <Store size={22} />
              </span>
            )}
            <div className="grow">
              <div className="shopHeading">
                <h2>{shop.name}</h2>
                {pro && !shop.example && <ProBadge />}
              </div>
              <p>
                {shop.kind} &middot; {shop.city}
                {shop.example ? ' (Demo)' : ''}
              </p>
            </div>
            {!shop.example && (
              <button
                aria-label="Profil lapak"
                title="Profil lapak"
                className="circle"
                onClick={() => show({ type: 'profile' })}
              >
                <PenLine />
              </button>
            )}
          </div>
          {!shop.example && (
            <NotificationBell
              account={'seller:' + shop.id}
              orders={dash.orders}
              {...{ channel, modal, show, notify }}
              refresh={load}
              openOrders={() => {
                close()
                setFilter('Semua')
                go('/mitra')
              }}
            />
          )}
          <button className="primary" aria-label="Catat pesanan" onClick={record}>
            <Plus />
            <span className="recordShort">Catat</span>
            <span> pesanan</span>
          </button>
        </div>
        {tab === 'Pesanan' && !shop.example && !products.length && (
          <div className="notice spread wrap">
            <b>Baru buka lapak? Kenali pembayaran dan laporan.</b>
            <button className="link" onClick={startGuide}>
              Mulai panduan <ArrowRight size={15} />
            </button>
          </div>
        )}
        {tab === 'Pesanan' && (
          <div className="stats">
            <div>
              <p>Pesanan aktif</p>
              <h2>{open.length}</h2>
            </div>
            <div>
              <p>Omzet 7 hari</p>
              <h2>{price(completed.reduce((n, o) => n + total(o.items), 0))}</h2>
            </div>
            <div>
              <p>{catalog} terlaris</p>
              <h3>{products[0]?.sold ? products[0].name : 'Belum ada'}</h3>
            </div>
          </div>
        )}
        {tab === 'Pengaturan' && (
          <Settings
            plan={dash.pro}
            support={data.support}
            {...{ shop, go, show, modal, close, after, notify, startGuide }}
          />
        )}
        {tab === 'Tren lokal' && <Trends shop={shop} />}
        {tab === 'Catatan rilis' && <Changelog go={go} seller />}
        {tab === 'Pesanan' &&
          shop.permit &&
          (!!shop.permit.paused || (!shop.permit.cleared && shop.permit.deadline <= Date.now())) && (
            <p className="notice">
              Transaksi baru dihentikan.{' '}
              <button className="link" onClick={() => go('/mitra/pengaturan')}>
                Lihat perizinan usaha
              </button>
            </p>
          )}
        {modal?.type === 'paymentSettings' && <PaymentSettings {...{ close, after, service }} />}
        {modal?.type === 'payment' && <PaymentDialog seller id={modal.id} {...{ close, after }} />}
        {modal?.type === 'cash' && <ReceiveCash order={modal.order} {...{ after, close }} />}
        {error}
        {tab === 'Laporan' && (
          <Reports
            pro={pro && !shop.example}
            products={products}
            shop={shop}
            orders={dash.orders}
            open={(id) => show({ type: 'receipt', id })}
          />
        )}
        {modal?.type === 'receipt' && <Receipt id={modal.id} close={close} currentLogo={shop.logo} />}
        {tab === 'Pesanan' && (
          <>
            <div className="spread wrap heading">
              <h3>Catatan pesanan</h3>
              <select
                aria-label="Status pesanan"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                {['Semua', 'Baru', 'Diproses', 'Selesai', 'Batal'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            {shown.length ? (
              <div className="orderGrid">
                {shown.map((o) => (
                  <Order
                    key={o.id}
                    order={o}
                    confirmation={<CheckoutDetails seller order={o} shop={shop} show={show} />}
                  >
                    <div className="row wrap">
                      {o.status === 'Selesai' && (
                        <ReceiptButton open={() => show({ type: 'receipt', id: o.id })} />
                      )}
                      {!!o.online && (
                        <ThreadButton order={o} open={() => show({ type: 'thread', order: o })} />
                      )}
                      {o.phone && !shop.example && (
                        <Chat
                          phone={o.phone}
                          text={
                            'Halo ' +
                            o.name +
                            ', terkait pesanan #' +
                            o.id.slice(0, 6).toUpperCase() +
                            '.'
                          }
                        />
                      )}

                      {['Baru', 'Diproses'].includes(o.status) && (
                        <>
                          {canCancel(o) && (
                            <button
                              disabled={busy}
                              className="link"
                              onClick={() => show({ type: 'cancel', order: o })}
                            >
                              Batalkan
                            </button>
                          )}
                          {canProcess(o) && (
                            <button
                              disabled={busy}
                              className="primary small"
                              onClick={() =>
                                o.pending
                                  ? show({ type: 'verify', order: o })
                                  : o.status === 'Diproses' && o.method === 'COD'
                                    ? show({ type: 'cash', order: o })
                                    : update(
                                        'status',
                                        {
                                          id: o.id,
                                          status: o.status === 'Baru' ? 'Diproses' : 'Selesai',
                                        },
                                        'Status diperbarui',
                                      )
                              }
                            >
                              {o.pending ? 'Cek kode' : o.status === 'Baru' ? 'Proses' : 'Selesaikan'}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </Order>
                ))}
              </div>
            ) : (
              <Empty
                Icon={ReceiptText}
                title={filter === 'Semua' ? 'Belum ada pesanan' : 'Belum ada pesanan dengan status ini'}
                text={
                  active.length
                    ? 'Tempel chat WhatsApp atau Instagram untuk mengisi pesanan otomatis.'
                    : 'Tambahkan katalog yang bisa dipesan pelanggan.'
                }
              >
                <button className="primary" onClick={record}>
                  {active.length ? 'Catat pesanan' : 'Kelola ' + catalog.toLowerCase()}
                </button>
              </Empty>
            )}
          </>
        )}
        {tab === 'Chat masuk' && (
          <>
            <div className="spread heading wrap">
              <h3>Chat pembeli</h3>
              <button className="secondary" onClick={record}>
                <Plus />
                Tempel chat
              </button>
            </div>
            {chats.length ? (
              chats.map((o) => (
                <button
                  key={o.id}
                  className="choice chatRow"
                  onClick={() => show({ type: 'thread', order: o })}
                >
                  <MessageCircle />
                  <span className="grow">
                    {o.name}
                    <small>
                      #{o.id.slice(0, 6).toUpperCase()} · {o.items[0].name} · {o.status}
                    </small>
                  </span>
                  {o.unread > 0 && <b>{o.unread} baru</b>}
                  <ChevronRight />
                </button>
              ))
            ) : (
              <p>Chat muncul di sini saat pembeli memesan lewat Jajanin.</p>
            )}
            <h3 className="heading">Draf WhatsApp dan Instagram</h3>
            <p className="notice">
              {dash.configured
                ? 'Konfigurasi webhook Meta terpasang. Periksa isi draf sebelum menyimpannya.'
                : 'WhatsApp dan Instagram belum terhubung. Tempel chat untuk mengisi pesanan secara otomatis.'}
              {!shop.example && (
                <>
                  <br />
                  ID lapak untuk pengaturan Meta <code>{shop.id}</code>
                </>
              )}
            </p>
            {dash.inbox.map((m) => (
              <div className="panel top stack" key={m.ref}>
                <b>
                  {m.channel} · {m.sender}
                </b>
                <p>{m.body}</p>
                <div className="row">
                  <button className="primary small" onClick={() => show({ type: 'record', message: m })}>
                    Periksa draf
                  </button>
                  <button
                    className="secondary small"
                    onClick={() => update('dismiss', { ref: m.ref }, 'Draf diabaikan')}
                  >
                    Abaikan
                  </button>
                </div>
              </div>
            ))}
          </>
        )}
        {tab === catalog && (
          <>
            <div className="spread wrap heading">
              <div>
                <h3>{catalog} lapak</h3>
                <p>Diurutkan dari pesanan selesai selama 7 hari.</p>
              </div>
              {!shop.example &&
                (full ? (
                  <button className="secondary" onClick={() => go('/mitra/pro')}>
                    <Crown />
                    Lihat manfaat Pro
                  </button>
                ) : (
                  <button className="primary" onClick={() => show({ type: 'product' })}>
                    <Plus />
                    Tambah {service ? 'layanan' : 'menu'}
                  </button>
                ))}
            </div>
            {shop.example ? (
              <p className="notice">
                Katalog contoh tetap. Keluar dari demo dan daftar lapak untuk membuat katalog sendiri.
              </p>
            ) : null}
            {!pro && (
              <p className="fine">
                Paket Gratis · {products.length} dari {proTerms.freeItems} item.{' '}
                {full &&
                  'Item lama tetap bisa dijual dan diedit. Pro membuka katalog tanpa batas, galeri foto, dan laporan laba.'}
              </p>
            )}
            {products.map((p, i) => (
              <article key={p.id} className="row menuLine wrap">
                <b>#{i + 1}</b>
                <ItemImg p={p} />
                <div className="grow">
                  <b>{p.name}</b>
                  <p>
                    {price(p.price)}
                    {p.unit && ' / ' + p.unit} · {p.sold} terjual dari semua kanal
                  </p>
                </div>
                {!shop.example ? (
                  <div className="row">
                    <button
                      className="secondary small"
                      onClick={() => show({ type: 'product', product: p })}
                    >
                      Edit
                    </button>
                    <button
                      className="secondary small"
                      disabled={busy}
                      onClick={() =>
                        update(
                          'product',
                          { id: p.id, available: !p.available, stock_version: p.stock_version },
                          p.available ? 'Ditandai habis' : 'Tersedia kembali',
                        )
                      }
                    >
                      {p.available ? 'Tandai habis' : 'Aktifkan'}
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          </>
        )}
        {tab === 'Jajanin Pro' && (
          <ProPage {...{ shop, after, notify, go }} ends={pro ? dash.pro.ends : 0}>
            <CalculatorTab recipes={dash.recipes} {...{ after, products, pro }} />
          </ProPage>
        )}
        {modal?.type === 'thread' && (
          <Conversation
            channel={channel}
            order={modal.order}
            side="seller"
            partner={modal.order.name}
            close={() => {
              close()
              run(load)
            }}
          />
        )}
        {modal?.type === 'verify' && <Verify order={modal.order} {...{ close, after }} />}
        {modal?.type === 'profile' && (
          <EditShop locked={!!products.length} {...{ shop, close, after }} />
        )}
        {modal?.type === 'record' && (
          <Record {...{ close, after }} shop={shop.id} products={active} message={modal.message} />
        )}
        {modal?.type === 'product' && (
          <Product {...{ close, after, service, pro }} product={modal.product} />
        )}
        {modal?.type === 'cancel' && (
          <Modal title="Batalkan pesanan?" close={close}>
            <div className="stack">
              <p>Pesanan {modal.order.name} tidak bisa diproses kembali setelah dibatalkan.</p>
              <button
                className="primary"
                onClick={() =>
                  update('status', { id: modal.order.id, status: 'Batal' }, 'Pesanan dibatalkan')
                }
              >
                Ya, batalkan
              </button>
            </div>
          </Modal>
        )}
      </main>
    </div>
  )
}

function Record({ shop, products, message, close, after }) {
  const submit = useOrderSubmit('record', shop)
  const [similar, setSimilar] = useState(null)
  const [channel, setChannel] = useState(message?.channel || 'WhatsApp')
  const [raw, setRaw] = useState(message?.body || '')
  const [form, setForm] = useState(() => {
    if (!message) return { name: '', phone: '', note: '' }
    // Recheck drafts received before the current parser, keeping sender details from Meta.
    const parsed = extract(message.body, products)
    return { ...message.parsed, items: parsed.items, needsReview: parsed.needsReview }
  })
  const [qty, setQty] = useState(Object.fromEntries((form.items || []).map((i) => [i.id, i.qty])))
  const [review, setReview] = useState(!!message)
  const { busy, run, error } = useAction()
  const items = pick(products, qty)
  const input = (name, label, placeholder, max) => (
    <label>
      {label}
      <input
        value={form[name] || ''}
        placeholder={placeholder}
        maxLength={max}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
      />
    </label>
  )
  const parse = (text) => {
    setRaw(text)
    const result = extract(text, products)
    setForm(result)
    setQty(Object.fromEntries(result.items.map((i) => [i.id, i.qty])))
    setReview(true)
  }
  const save = (repeatOf) =>
    run(async () => {
      const result = await submit({
        ...form,
        canConfirmSimilar: true,
        repeatOf,
        name: form.name.trim() || 'Pelanggan',
        channel,
        items,
        ref: message?.ref,
      })
      if (result.similar) return setSimilar(result.similar)
      await after(result.replayed ? 'Pesanan ini sudah tercatat' : 'Pesanan berhasil dicatat')
    })
  if (similar)
    return (
      <Modal title="Pesanan serupa sudah tercatat" close={() => !busy && setSimilar(null)}>
        <div className="stack">
          <div className="decisionSummary">
            <b>
              #{similar.slice(0, 6).toUpperCase()} · {form.name.trim() || 'Pelanggan'}
            </b>
            <div className="decisionItems">
              {items.map((item) => (
                <p key={item.id}>
                  {item.qty} × {item.name}
                </p>
              ))}
            </div>
            <b>Total {price(total(items))}</b>
          </div>
          <p>
            Rincian yang sama tersimpan kurang dari satu menit lalu. Buat transaksi baru hanya jika ini
            penjualan lain.
          </p>
          {error}
          <button
            className="primary"
            disabled={busy}
            onClick={() => run(() => after('Transaksi sebelumnya tetap dipakai'))}
          >
            Pakai transaksi sebelumnya
          </button>
          <button
            className="secondary"
            disabled={busy}
            onClick={(event) => {
              if (event.detail <= 1) save(similar)
            }}
          >
            Catat sebagai transaksi baru
          </button>
        </div>
      </Modal>
    )
  return (
    <Modal title="Catat pesanan" close={() => !busy && close()}>
      <div className="stack">
        {!message && (
          <div className="tabs">
            {['WhatsApp', 'Instagram', 'Langsung'].map((c) => (
              <button key={c} className={channel === c ? 'on' : ''} onClick={() => setChannel(c)}>
                {c}
              </button>
            ))}
          </div>
        )}
        {channel !== 'Langsung' && (
          <>
            <label>
              {message ? 'Pesan ' + channel : 'Tempel chat ' + channel}
              <textarea
                placeholder="Kak, saya mau pesan 2 ayam geprek dan 1 es teh..."
                rows="4"
                value={raw}
                maxLength={4000}
                onChange={(e) => parse(e.target.value)}
              />
            </label>
            {!message && (
              <button
                className="link"
                onClick={() =>
                  parse(
                    'Nama: Rara\nKak pesan ' +
                      products
                        .slice(0, 2)
                        .map((p, i) => 2 - i + ' ' + p.name)
                        .join(' dan ') +
                      '.\nCatatan: Ambil jam 12 siang',
                  )
                }
              >
                Pakai contoh chat
              </button>
            )}
            {review && (
              <p className="notice">
                {form.needsReview
                  ? 'Ada pertanyaan atau perubahan pesanan. Item yang meragukan tidak dipilih otomatis. Cocokkan lagi dengan chat.'
                  : items.length
                    ? items.length + ' menu dikenali. Cek jumlah, nama, dan catatan sebelum menyimpan.'
                    : 'Tidak ada menu yang cocok. Pilih menu secara manual di bawah.'}
              </p>
            )}
          </>
        )}
        <div className="two">
          {input('name', 'Nama pemesan', 'Pelanggan', 80)}
          {input('phone', 'WhatsApp', 'Opsional', 32)}
        </div>
        {input('note', 'Catatan', 'Permintaan khusus, alamat, atau waktu ambil', 700)}
        <Quantities {...{ products, qty, setQty }} editable />
        {error}
        <button className="primary" disabled={busy || !items.length} onClick={() => save()}>
          {busy ? 'Menyimpan…' : 'Simpan pesanan · ' + price(total(items))}
        </button>
      </div>
    </Modal>
  )
}

const newRecipe = () => ({
  name: '',
  ingredients: [{ label: '', cost: '' }],
  operations: '',
  packaging: '',
  portions: 1,
  margin: 30,
})
function CalculatorTab({ recipes, after, products, pro }) {
  const [form, set] = useState(newRecipe)
  const { busy, run, error } = useAction()
  const result = calculate(form)
  if (!pro)
    return (
      <section className="panel stack proReadOnly">
        <h3>Hitungan HPP tersimpan</h3>
        <p>
          Riwayat modal tetap bisa dibaca. Aktifkan Pro untuk menghitung harga baru dan menghubungkan HPP
          ke laporan laba.
        </p>
        {recipes.map((r) => (
          <details key={r.id}>
            <summary>
              {r.name} · {price(calculate(r).hpp)} per porsi
            </summary>
            {r.ingredients.map((i, j) => (
              <p key={j}>
                {i.label} · {price(i.cost)}
              </p>
            ))}
            <p>
              Kemasan {price(r.packaging)} · Operasional {price(r.operations)} · {r.portions} porsi
            </p>
            <p>
              Margin {r.margin}% · Saran harga {price(calculate(r).suggested)}
            </p>
          </details>
        ))}
      </section>
    )
  const stored = new Map(
    recipes
      .slice()
      .reverse()
      .flatMap((r) => r.ingredients.map((i) => [i.label, i.cost])),
  )
  const number = (prop, label, min = 0, max = 1e9) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        placeholder="0"
        required={min > 0}
        value={form[prop]}
        onChange={(e) => set({ ...form, [prop]: e.target.value })}
      />
    </label>
  )
  const change = (i, value) =>
    set({
      ...form,
      ingredients: form.ingredients.map((row, j) => (i === j ? { ...row, ...value } : row)),
    })
  const save = (e) => {
    e.preventDefault()
    run(async () => {
      await api('recipe', {
        ...form,
        ingredients: form.ingredients.map((row) => ({ ...row, cost: +row.cost })),
        operations: +form.operations,
        packaging: +form.packaging,
        portions: +form.portions,
        margin: +form.margin,
      })
      await after('Hitungan tersimpan di lapak')
      set(newRecipe())
    })
  }
  return (
    <section className="calc top">
      <form className="panel stack" onSubmit={save}>
        <div className="spread">
          <h3>Hitung biaya per item</h3>
          <button type="button" className="link" onClick={() => set(newRecipe())}>
            <Plus />
            Baru
          </button>
        </div>
        <p>Masukkan total biaya untuk sekali produksi dalam rupiah.</p>
        <label>
          Hubungkan ke katalog (opsional)
          <select
            value={form.product || ''}
            onChange={(e) => {
              const product = e.target.value
              set({
                ...form,
                product,
                name: form.name || products.find((p) => p.id === product)?.name || '',
              })
            }}
          >
            <option value="">Simulasi saja</option>
            {products.map((p) => (
              <option
                key={p.id}
                value={p.id}
                disabled={recipes.some((r) => r.id !== form.id && r.product === p.id)}
              >
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <p className="fine">
          Laba dihitung dari HPP saat pesanan selesai. Edit hitungan tersimpan untuk item yang sudah
          terhubung.
        </p>
        {!!recipes.length && (
          <label>
            Salin bahan, kemasan, dan operasional
            <select
              value=""
              onChange={(e) => {
                const r = recipes.find((v) => v.id === e.target.value)
                if (r)
                  set({
                    ...form,
                    ingredients: r.ingredients,
                    operations: r.operations,
                    packaging: r.packaging,
                    portions: r.portions,
                  })
              }}
            >
              <option value="">Pilih hitungan tersimpan</option>
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Nama menu
          <input
            required
            placeholder="Contoh, risol mayo"
            maxLength={80}
            value={form.name}
            onChange={(e) => set({ ...form, name: e.target.value })}
          />
        </label>
        <b>Bahan baku</b>
        <datalist id="storedCosts">
          {Array.from(stored, ([label, cost]) => (
            <option key={label} value={label}>
              {price(cost)}
            </option>
          ))}
        </datalist>
        {form.ingredients.map((r, i) => (
          <div className="row" key={i}>
            <input
              aria-label={'Bahan ' + (i + 1)}
              value={r.label}
              required
              placeholder="Nama bahan"
              maxLength={80}
              list="storedCosts"
              onChange={(e) =>
                change(i, { label: e.target.value, cost: stored.get(e.target.value) ?? r.cost })
              }
            />
            <input
              type="number"
              min="0"
              max="1000000000"
              placeholder="Biaya (Rp)"
              aria-label={'Biaya ' + (i + 1)}
              value={r.cost}
              onChange={(e) => change(i, { cost: e.target.value })}
              required
            />
            <button
              type="button"
              className="circle"
              disabled={form.ingredients.length === 1}
              aria-label="Hapus bahan"
              onClick={() => set({ ...form, ingredients: form.ingredients.filter((_, j) => i !== j) })}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <button
          className="link"
          type="button"
          onClick={() => set({ ...form, ingredients: [...form.ingredients, { label: '', cost: '' }] })}
        >
          <Plus />
          Tambah bahan
        </button>
        <div className="two">
          {number('packaging', 'Total kemasan')}
          {number('operations', 'Upah, gas, biaya lain')}
          {number('portions', 'Jumlah porsi', 1, 100000)}
          {number('margin', 'Target margin (%)', 0, 99)}
        </div>
        {error}
        <button className="primary" disabled={busy || !result.batch}>
          Simpan hitungan
        </button>
      </form>
      <div className="stack">
        <div className="panel stack estimate">
          <div className="row">
            <LockKeyhole size={18} />
            Pribadi · Khusus pemilik lapak
          </div>
          <div className="spread">
            Modal produksi<b>{price(result.batch)}</b>
          </div>
          <div className="spread">
            HPP per porsi<b>{price(result.hpp)}</b>
          </div>
          <div>
            <p>Saran harga jual per porsi</p>
            <h2>{price(result.suggested)}</h2>
          </div>
          <div className="spread">
            Estimasi laba per porsi<b>{price(result.profit)}</b>
          </div>
          <p>Harga memakai margin dari harga jual dan dibulatkan naik ke kelipatan Rp500.</p>
        </div>
        <div className="panel">
          <h3>Hitungan tersimpan</h3>
          {recipes.map((r) => (
            <button className="choice" key={r.id} onClick={() => set(r)}>
              {r.name}
              <ChevronRight />
            </button>
          ))}
          {!recipes.length && <p className="top">Hitungan yang kamu simpan muncul di sini.</p>}
        </div>
      </div>
    </section>
  )
}

function Product({ product, close, after, service, pro }) {
  const item = service ? 'layanan' : 'menu'
  const { busy, run, error } = useAction()
  const [photo, setPhoto] = useState(product?.photo || '')
  const [gallery, setGallery] = useState(product?.gallery || [])
  function choose(e) {
    const file = e.target.files[0]
    if (!file) return
    run(async () => setPhoto(await resizePhoto(file)))
  }
  const submit = (e) => {
    e.preventDefault()
    const values = Object.fromEntries(new FormData(e.currentTarget))
    run(async () => {
      const { bundle, video, ...fields } = values
      await api('product', {
        ...fields,
        details: pro ? { bundle, video: video.split(/[?#]/)[0], gallery } : undefined,
        id: product?.id,
        price: Number(values.price),
        photo: photo === product?.photo ? undefined : photo,
      })
      await after(service ? 'Layanan disimpan' : 'Menu disimpan')
    })
  }
  return (
    <Modal title={(product ? 'Edit ' : 'Tambah ') + item} close={close}>
      <form className="stack" onSubmit={submit}>
        <label>
          Nama {item}
          <input required maxLength={72} name="name" defaultValue={product?.name} />
        </label>
        <details className="helpRules">
          <summary>Asal dan izin {item}</summary>
          <label>
            Negara asal
            <input name="origin" maxLength={60} defaultValue={product?.origin ?? 'Indonesia'} />
          </label>
          <label>
            Izin atau sertifikat yang berlaku
            <input
              name="certificate"
              maxLength={140}
              defaultValue={product?.certificate}
              placeholder={
                service
                  ? 'Jenis dan nomor sertifikat kompetensi'
                  : 'Contoh, P-IRT, BPOM, halal atau nonhalal'
              }
            />
          </label>
          <p>
            Wajib diisi bila dipersyaratkan. Informasi ini tampil di katalog. Jangan masukkan NIK atau
            NIB. Produk terlarang dan layanan berisiko tinggi ditolak.
          </p>
        </details>
        <div className="two">
          <label>
            Harga jual (Rp)
            <input
              required
              type="number"
              name="price"
              min={1}
              max={100000000}
              defaultValue={product?.price}
            />
          </label>
          <label>
            Kategori
            <select name="category" defaultValue={product?.category}>
              {(service ? services : categories).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Deskripsi {item}
          <textarea
            name="description"
            maxLength={500}
            defaultValue={product?.description}
            placeholder={
              service ? 'Cakupan pekerjaan dan syarat layanan' : 'Bahan, ukuran, dan pilihan rasa'
            }
          />
        </label>
        <div className="two">
          <label>
            Satuan harga
            <input
              maxLength={36}
              name="unit"
              defaultValue={product?.unit}
              placeholder={service ? 'pasang, jam, kunjungan' : 'porsi, kotak'}
            />
          </label>
          <label>
            Estimasi waktu
            <input
              maxLength={60}
              name="duration"
              defaultValue={product?.duration}
              placeholder={service ? '2 hari' : '15 menit'}
            />
          </label>
        </div>
        <label>
          Sebutan lain di chat
          <input
            name="keywords"
            maxLength={240}
            placeholder={service ? 'Contoh, cuci sneakers' : 'Contoh, nasgor, nasi goreng'}
            defaultValue={product?.aliases.join(',')}
          />
        </label>
        <label>
          Foto {item}
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={choose} />
        </label>
        {photo && <img className="preview" alt="Pratinjau menu" src={photo} />}
        {pro && (
          <div className="proExtras">
            <b>Jajanin Pro · Opsional</b>
            <label>
              Isi paket
              <textarea
                name="bundle"
                defaultValue={product?.bundle}
                maxLength={260}
                placeholder="Harga di atas sudah termasuk…"
              />
            </label>
            <label>
              Tautan Reels atau TikTok
              <input
                name="video"
                type="url"
                defaultValue={product?.video}
                maxLength={500}
                placeholder="https://www.instagram.com/reel/…"
              />
            </label>
            <label>
              Foto tambahan ({gallery.length}/3)
              <input
                type="file"
                multiple
                disabled={busy || gallery.length >= 3}
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const files = Array.from(e.target.files)
                  e.target.value = ''
                  run(async () => {
                    if (files.length + gallery.length > 3) throw Error('Maksimal tiga foto tambahan.')
                    const photos = [...gallery]
                    for (const f of files) photos.push(await resizePhoto(f, 480, 180000))
                    setGallery(photos)
                  })
                }}
              />
            </label>
            {!!gallery.length && (
              <div className="row wrap">
                {gallery.map((url, i) => (
                  <button
                    type="button"
                    key={i}
                    disabled={busy}
                    onClick={() => setGallery(gallery.filter((_, j) => i !== j))}
                  >
                    <img src={url} alt={'Foto ' + (i + 1)} />
                    Hapus
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {error}
        <button className="primary" disabled={busy}>
          Simpan {item}
        </button>
      </form>
    </Modal>
  )
}
