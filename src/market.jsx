import { useConversation } from './chat'
import { ChangelogLink } from './changelog'
import React, { useEffect, useRef, useState } from 'react'
import {
  MapPin,
  LocateFixed,
  ExternalLink,
  Flag,
  TicketCheck,
  MessageCircle,
  Send,
  ChevronRight,
  Check,
  MapPinned,
  ArrowLeft,
  Search,
  Heart,
  ReceiptText,
} from 'lucide-react'
import regions from '../server/regions.json'
import { Modal, api, useAction, Chat } from './common'
import { resizePhoto } from './photos'
import { logoLimit, networks, reportReasons, ticketTopics } from './domain'

export const maps = (s) =>
  'https://www.google.com/maps/search/?api=1&query=' +
  encodeURIComponent(
    s.lat != null && s.lng != null && s.lat !== '' && s.lng !== ''
      ? s.lat + ',' + s.lng
      : [s.address, s.area, s.city, s.province, 'Indonesia'].filter(Boolean).join(', '),
  )

export function ShopFields({ shop = {}, locked = false }) {
  const [province, setProvince] = useState(
    shop.province || Object.keys(regions).find((p) => regions[p].includes(shop.city)) || '',
  )
  const [city, setCity] = useState(shop.city || '')
  const [pin, setPin] = useState({ lat: shop.lat ?? '', lng: shop.lng ?? '' })
  const [hint, setHint] = useState('')
  const locate = () => {
    const fail = () => setHint('Lokasi tidak terbaca. Salin lintang dan bujur dari Google Maps.')
    if (!navigator.geolocation) return fail()
    setHint('Mencari lokasi…')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPin({ lat: coords.latitude.toFixed(6), lng: coords.longitude.toFixed(6) })
        setHint('Periksa titik ini di Google Maps sebelum menyimpan.')
      },
      fail,
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }
  return (
    <>
      <div className="two">
        <label>
          Jenis usaha
          <select name="kind" defaultValue={shop.kind || 'Makanan'}>
            {(locked ? [shop.kind] : ['Makanan', 'Jasa']).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Nama lapak
          <input name="name" defaultValue={shop.name} required maxLength={60} placeholder="Nama usaha" />
        </label>
      </div>
      <label>
        WhatsApp publik lapak
        <input
          name="phone"
          type="tel"
          required
          maxLength={24}
          defaultValue={shop.phone}
          placeholder="08…"
        />
      </label>
      <div className="two">
        <label>
          Provinsi
          <select
            name="province"
            required
            value={province}
            onChange={(e) => {
              setProvince(e.target.value)
              setCity('')
            }}
          >
            <option value="">Pilih provinsi</option>
            {Object.keys(regions).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Kota / kabupaten
          <select
            required
            name="city"
            value={city}
            disabled={!province}
            onChange={(e) => setCity(e.target.value)}
          >
            <option value="">Pilih wilayah</option>
            {regions[province]?.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Kawasan
        <input
          name="area"
          required
          maxLength={60}
          defaultValue={shop.area}
          placeholder="Kecamatan atau kelurahan"
        />
      </label>
      <label>
        Alamat publik
        <input
          name="address"
          required
          maxLength={240}
          defaultValue={shop.address}
          placeholder="Jalan, nomor, atau titik temu pelanggan"
        />
      </label>
      <div className="pinBox stack">
        <div className="spread wrap">
          <b>Titik lapak</b>
          <button type="button" className="link" onClick={locate}>
            <LocateFixed />
            Lokasi saya
          </button>
        </div>
        <p>
          Pakai lokasi saat ini atau masukkan koordinat dari Google Maps. Pilih titik yang boleh dilihat
          publik.
        </p>
        <div className="two">
          {['lat', 'lng'].map((k, i) => (
            <label key={k}>
              {i ? 'Bujur' : 'Lintang'}
              <input
                required
                type="number"
                name={k}
                step="any"
                value={pin[k]}
                min={i ? 94 : -12}
                max={i ? 142 : 7}
                placeholder={i ? '105.2667' : '-5.4294'}
                onChange={(e) => setPin({ ...pin, [k]: e.target.value })}
                onPaste={(e) => {
                  const pair = e.clipboardData.getData('text').trim().split(/,\s*/)
                  if (pair.length === 2 && pair.every((x) => x && Number.isFinite(Number(x)))) {
                    e.preventDefault()
                    setPin({ lat: pair[0], lng: pair[1] })
                  }
                }}
              />
            </label>
          ))}
        </div>
        {hint && <p role="status">{hint}</p>}
        <a href={maps({ ...pin, city, province })} target="_blank" rel="noreferrer" className="link">
          <MapPinned />
          Cek di Google Maps <ExternalLink />
        </a>
      </div>
      <label>
        Jam layanan
        <input
          name="hours"
          defaultValue={shop.hours}
          placeholder="Senin–Sabtu, 08.00–17.00"
          maxLength={120}
        />
      </label>
      <label>
        Tentang usaha
        <textarea
          name="about"
          maxLength={500}
          rows="2"
          defaultValue={shop.about}
          placeholder="Spesialisasi, area layanan, atau cara pemesanan"
        />
      </label>
    </>
  )
}

export function EditShop({ shop, locked, after, close }) {
  const { run, error, busy } = useAction()
  const logoAction = useAction()
  const [logo, setLogo] = useState(undefined)
  const preview = logo === undefined ? shop.logo : logo
  const upload = useRef()
  function choose(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    logoAction.run(async () => {
      if (file.size > logoLimit) throw Error('Logo maksimal 1 MB. Pilih file yang lebih kecil.')
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
        throw Error('Pilih logo PNG, JPG, atau WebP.')
      try {
        setLogo(await resizePhoto(file, 512))
      } catch {
        throw Error('Logo tidak bisa dibaca. Gunakan gambar minimal 32 × 32 piksel.')
      }
    })
  }
  return (
    <Modal title="Profil lapak" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const values = Object.fromEntries(new FormData(e.currentTarget))
          run(async () => {
            await api('profile', { ...values, logo })
            await after('Profil lapak diperbarui')
          })
        }}
      >
        <div className="logoEditor">
          <div className="row">
            {preview ? (
              <img alt="Pratinjau logo lapak" src={preview} />
            ) : (
              <span className="logoPlaceholder">{shop.name[0].toUpperCase()}</span>
            )}
            <div className="grow">
              <b>Logo lapak</b>
              <p>PNG, JPG, atau WebP · Maks. 1 MB</p>
              <div className="row wrap">
                <input
                  hidden
                  ref={upload}
                  aria-label="File logo lapak"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={choose}
                />
                <button
                  className="link"
                  type="button"
                  disabled={busy || logoAction.busy}
                  onClick={() => upload.current.click()}
                >
                  {preview ? 'Ganti logo' : 'Unggah logo'}
                </button>
                {preview && (
                  <button
                    type="button"
                    disabled={busy || logoAction.busy}
                    onClick={() => logoAction.run(() => setLogo(null))}
                  >
                    Hapus logo
                  </button>
                )}
              </div>
            </div>
          </div>
          <p>Logo tampil di profil publik, dashboard, dan struk baru.</p>
          {logoAction.error}
        </div>
        <ShopFields shop={shop} locked={locked} />
        {error}
        <button disabled={busy || logoAction.busy} className="primary">
          Simpan profil
        </button>
      </form>
    </Modal>
  )
}

export function SupportTickets({ seller = false, support, close, order }) {
  const [rows, setRows] = useState(null)
  const { busy, run, error } = useAction()
  async function load() {
    const tickets = await api('tickets')
    setRows(order ? tickets.filter((t) => t.shop === order.shop) : tickets)
  }
  useEffect(() => {
    run(load)
  }, [])
  return (
    <Modal
      title={order ? 'Bantuan pesanan' : seller ? 'Bantuan & tiket' : 'Tiket laporan saya'}
      close={close}
    >
      <div className="stack">
        {order && (
          <p>
            {order.shopName} · #{order.id.slice(0, 6).toUpperCase()}
            <br />
            Jelaskan kendala dan kapan kamu membayar. Cek jawaban admin di Akun pembeli → Tiket laporan
            saya.
          </p>
        )}
        {(seller || order) && rows && !rows.some((r) => !r.resolved) && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const { reason, note } = Object.fromEntries(new FormData(e.currentTarget))
              run(async () => {
                if (order) await api('report-shop', { shop: order.shop, orderId: order.id, note })
                else await api('appeal', { reason, note })
                await load()
              })
            }}
          >
            {seller && (
              <label>
                Jenis kendala
                <select name="reason">
                  {ticketTopics.map((topic) => (
                    <option key={topic}>{topic}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Detail kendala
              <textarea
                name="note"
                required
                maxLength={300}
                placeholder="Tulis langkah, waktu kejadian, dan pesan error. Jangan kirim kata sandi, OTP, atau data pribadi."
              />
            </label>
            <button className="primary" disabled={busy}>
              Kirim tiket
            </button>
          </form>
        )}
        {(seller || order) && rows?.some((r) => !r.resolved) && (
          <p className="notice">
            Tiketmu sedang ditinjau. Kamu bisa membuka tiket baru setelah admin menjawab.
          </p>
        )}
        {!seller && !order && <p>Untuk membuat laporan, buka detail lapak dan pilih Laporkan lapak.</p>}
        {support && (
          <a className="link" href={'mailto:' + support}>
            {support}
          </a>
        )}
        <div className="spread wrap">
          <b>Riwayat tiket</b>
          <button className="link" disabled={busy} onClick={() => run(load)}>
            Perbarui
          </button>
        </div>
        {error}
        {rows?.length === 0 && <p>Belum ada tiket.</p>}
        {rows?.map((row) => (
          <article className="ticketStatus" key={row.id}>
            <div className="spread wrap">
              <b>
                {row.reason}
                {row.order_id && ' #' + row.order_id.slice(0, 6).toUpperCase()}
              </b>
              <small>{row.resolved ? 'Selesai' : 'Menunggu admin'}</small>
            </div>
            <p>
              {row.name} · {new Date(row.created).toLocaleDateString('id-ID')}
            </p>
            <p>{row.note}</p>
            {!!row.refunded && <p>Admin mencatat pengembalian dana penuh.</p>}
            {row.reply && (
              <p>
                <b>Jawaban admin</b>
                <br />
                {row.reply}
              </p>
            )}
            <small>Nomor tiket {row.id}</small>
          </article>
        ))}
      </div>
    </Modal>
  )
}
function ShopReport({ shop, buyer }) {
  const { run, busy, error } = useAction()
  const [id, setId] = useState('')
  return (
    <details className="shopReport">
      <summary>
        <Flag size={14} /> Laporkan lapak
      </summary>
      {id ? (
        <p role="status">
          Laporan diterima. Lihat balasan di Akun pembeli → Tiket laporan saya. Nomor tiket {id}.
        </p>
      ) : buyer ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const fields = Object.fromEntries(new FormData(e.currentTarget))
            run(async () => setId((await api('report-shop', { ...fields, shop: shop.id })).id))
          }}
        >
          <label>
            Alasan laporan
            <select name="reason" required defaultValue="">
              <option value="">Pilih alasan</option>
              {reportReasons.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Catatan untuk admin
            <textarea
              name="note"
              maxLength={300}
              placeholder="Sebutkan nama item dan masalahnya. Hindari data pribadi."
            />
          </label>
          {error}
          <button className="secondary" disabled={busy}>
            Kirim laporan
          </button>
        </form>
      ) : (
        <p>
          <a href="/akun" className="link">
            Masuk sebagai pembeli
          </a>{' '}
          untuk mengirim laporan.
        </p>
      )}
      <a
        className="link"
        href="https://www.kemendag.go.id/s/pengaduankemendag2026"
        rel="noreferrer"
        target="_blank"
      >
        Layanan konsumen Kemendag <ExternalLink size={13} />
      </a>
    </details>
  )
}
export function Contact({ shop, buyer }) {
  return (
    <section className="contact">
      <div className="spread wrap">
        <span className="muted">
          {shop.kind} · {shop.area}, {shop.city}
        </span>
        {!!shop.example && <span className="tag">Lapak contoh</span>}
      </div>
      {shop.about && <p>{shop.about}</p>}
      {shop.promo && <p className="shopPromo">{shop.promo}</p>}
      {shop.hours && <p>{shop.hours}</p>}
      <a className="mapLink" href={maps(shop)} target="_blank" rel="noreferrer">
        <MapPin size={19} />
        <span>
          {shop.address || shop.area}, {shop.city}
          {shop.province ? ', ' + shop.province : ''}
          <small>
            {shop.example
              ? 'Titik simulasi di pusat kota'
              : shop.lat == null
                ? 'Cari kawasan di Google Maps'
                : 'Lihat titik di Google Maps'}
          </small>
        </span>
        <ExternalLink size={16} />
      </a>
      {!!shop.phone && (
        <div className="spread wrap">
          <b>+{shop.phone}</b>
          <Chat
            phone={shop.phone}
            text={
              shop.greeting ||
              'Halo ' +
                shop.name +
                ', saya mau tanya tentang ' +
                (shop.kind === 'Jasa' ? 'layanan' : 'menu') +
                '.'
            }
          />
        </div>
      )}
      {shop.extra?.map(({ name, phone }) => (
        <div className="spread wrap" key={phone}>
          <b>{name}</b>
          <Chat phone={phone} text={shop.greeting || 'Halo ' + shop.name} />
        </div>
      ))}
      {!!shop.social && (
        <div className="shopSocial">
          <small>Media sosial yang dicantumkan pelapak</small>
          <div className="row wrap">
            {Object.entries(networks).map(
              ([name, base]) =>
                shop.social[name] && (
                  <a
                    key={name}
                    href={base + shop.social[name]}
                    aria-label={name + ' @' + shop.social[name]}
                    title={'@' + shop.social[name]}
                    target="_blank"
                    rel="noopener noreferrer nofollow ugc"
                  >
                    {name}
                    <span>@{shop.social[name]}</span> <ExternalLink size={13} />
                  </a>
                ),
            )}
          </div>
        </div>
      )}
      {!shop.example && (
        <>
          <div className="row wrap trustActions">
            <details className="shopTrust">
              <summary>
                {shop.permit?.cleared ? 'Izin usaha diperiksa admin' : 'Dalam Proses Legalisasi'}
              </summary>
              <small>
                {shop.permit?.cleared
                  ? 'Admin telah memeriksa izin usaha lapak.'
                  : 'Pendaftaran sementara. Pemeriksaan izin usaha belum selesai.'}{' '}
                {shop.pro ? 'Pro menandakan paket aktif. ' : ''}
                {shop.social ? 'Kepemilikan akun media sosial belum diperiksa.' : ''}
              </small>
            </details>
            <ShopReport shop={shop} buyer={buyer} />
          </div>
        </>
      )}
    </section>
  )
}

export const cityLabel = (name) => name.replace(/^Kabupaten (Administrasi )?/, '')
const provinceByCity = new Map(
  Object.entries(regions).flatMap(([province, cities]) => cities.map((city) => [city, province])),
)

function locationGroups(shops, current) {
  const groups = new Map(
    Object.entries(regions).map(([province, cities]) => [province, new Set(cities)]),
  )
  const counts = new Map()
  for (const shop of shops) {
    const province = provinceByCity.get(shop.city) || shop.province || 'Wilayah lainnya'
    if (!groups.has(province)) groups.set(province, new Set())
    groups.get(province).add(shop.city)
    counts.set(shop.city, (counts.get(shop.city) || 0) + 1)
  }
  const sort = (a, b) =>
    Number(b.active) - Number(a.active) ||
    Number(!!b.count) - Number(!!a.count) ||
    a.label.localeCompare(b.label, 'id')
  return Array.from(groups, ([name, names]) => {
    const cities = Array.from(names, (city) => ({
      name: city,
      label: cityLabel(city),
      active: city === current,
      count: counts.get(city) || 0,
    })).sort(
      (a, b) =>
        Number(!!b.count) - Number(!!a.count) ||
        Number(b.active) - Number(a.active) ||
        Number(a.name.startsWith('Kabupaten ')) - Number(b.name.startsWith('Kabupaten ')) ||
        a.label.localeCompare(b.label, 'id'),
    )
    return {
      name,
      label: name === 'Daerah Khusus Ibukota Jakarta' ? 'DKI Jakarta' : name,
      cities,
      active: names.has(current),
      count: cities.reduce((n, c) => n + c.count, 0),
    }
  }).sort(sort)
}

export function LocationPicker({ shops, current, choose, close }) {
  const [province, setProvince] = useState('')
  const [query, setQuery] = useState('')
  const [cityQuery, setCityQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const groups = React.useMemo(() => locationGroups(shops, current), [shops, current])
  const group = groups.find((g) => g.name === province)
  const term = group ? cityQuery : query
  const needle = term.trim().toLowerCase()
  const matches = (row) => [row.name, row.label].some((name) => name.toLowerCase().includes(needle))
  const options = group
    ? group.cities.filter(matches)
    : groups.filter((g) => matches(g) || g.cities.some(matches))
  const rows = group || expanded || needle ? options : options.filter((g) => g.count || g.active)
  const list = useRef(null)
  useEffect(() => {
    list.current.scrollTop = 0
  }, [province, term])
  function open(row) {
    if (group) return choose(row.name)
    setCityQuery(matches(row) ? '' : query)
    setProvince(row.name)
  }
  return (
    <Modal close={close} title="Pilih lokasi">
      <div className="regionPicker">
        {group && (
          <button
            className="backProvince"
            aria-label="Kembali ke provinsi"
            onClick={() => setProvince('')}
          >
            <ArrowLeft size={18} />
            {group.label}
          </button>
        )}
        <div className="locationSearch">
          <Search size={18} />
          <input
            type="search"
            aria-label="Cari lokasi"
            placeholder={group ? 'Cari kota atau kabupaten' : 'Cari provinsi, kota, atau kabupaten'}
            value={term}
            onChange={(e) => (group ? setCityQuery : setQuery)(e.target.value)}
          />
        </div>
        <p className="placeLabel">{group ? 'Kota & kabupaten' : 'Provinsi'}</p>
        <div className="places" ref={list}>
          {rows.map((row, index) => {
            const preview =
              !group && needle && !matches(row)
                ? row.cities
                    .filter(matches)
                    .map((c) => c.label)
                    .slice(0, 2)
                    .join(', ')
                : ''
            const hint = !group && (preview || (row.active ? cityLabel(current) : ''))
            const areaType = row.name.startsWith('Kabupaten ') ? 'Kabupaten' : 'Kota'
            return (
              <React.Fragment key={row.name}>
                {group && !row.count && (!index || rows[index - 1].count > 0) && (
                  <p className="sectionDivider">Belum ada lapak</p>
                )}
                <button
                  className={'placeRow' + (row.active ? ' currentPlace' : '')}
                  onClick={() => open(row)}
                  aria-current={row.active ? 'location' : undefined}
                >
                  {row.active && <MapPin size={17} />}
                  <span>
                    {row.label}
                    {hint && <small>{hint}</small>}
                  </span>
                  <small>
                    {row.count ? row.count + ' lapak' : group ? areaType : 'Belum ada lapak'}
                  </small>
                  {!group ? <ChevronRight size={17} /> : row.active && <Check size={17} />}
                </button>
              </React.Fragment>
            )
          })}
          {!rows.length && <p className="locationEmpty">Wilayah tidak ditemukan.</p>}
          {rows.length < options.length && (
            <button className="link morePlaces" onClick={() => setExpanded(true)}>
              Lihat semua provinsi
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function BuyerForm({ done }) {
  const [mode, set] = useState('login')
  const { run, error, busy } = useAction()
  const signup = mode === 'register'
  return (
    <form
      className="stack"
      key={mode}
      onSubmit={(e) => {
        e.preventDefault()
        const values = Object.fromEntries(new FormData(e.currentTarget))
        run(async () => {
          await api('buyer', { mode, ...values })
          await done()
        })
      }}
    >
      <div className="tabs">
        <button type="button" className={signup ? '' : 'on'} onClick={() => set('login')}>
          Masuk
        </button>
        <button type="button" className={signup ? 'on' : ''} onClick={() => set('register')}>
          Daftar pembeli
        </button>
      </div>
      {signup && (
        <label>
          Nama lengkap
          <input name="name" required maxLength="80" autoComplete="name" />
        </label>
      )}
      <label>
        Nomor WhatsApp
        <input name="phone" placeholder="08…" type="tel" autoComplete="tel" required maxLength="24" />
      </label>
      <label>
        Kata sandi
        <input
          name="password"
          type="password"
          autoComplete={signup ? 'new-password' : 'current-password'}
          placeholder="Minimal 10 karakter"
          minLength={10}
          maxLength={128}
          required
        />
      </label>
      <p className="fine">Lapak menerima nama dan nomor WhatsApp kamu saat kamu membuat pesanan.</p>
      {error}
      <button disabled={busy} className="primary">
        {signup ? 'Buat akun pembeli' : 'Masuk sebagai pembeli'}
      </button>
    </form>
  )
}
export function Account({ buyer, go, done, support }) {
  const { run, error, busy } = useAction()
  const [tickets, setTickets] = useState(false)
  return (
    <section className="profilePage panel">
      <h1>Akun pembeli</h1>
      {buyer ? (
        <div className="stack">
          <h3>{buyer.name}</h3>
          <p>+{buyer.phone}</p>
          <div>
            <button className="choice" onClick={() => go('/pesanan')}>
              <ReceiptText />
              Pesanan saya
              <ChevronRight />
            </button>
            <button className="choice" onClick={() => go('/favorit')}>
              <Heart />
              Favorit saya
              <ChevronRight />
            </button>
            <button className="choice" onClick={() => setTickets(true)}>
              <TicketCheck /> Tiket laporan saya <ChevronRight />
            </button>
            <ChangelogLink go={go} />
          </div>
          {tickets && <SupportTickets support={support} close={() => setTickets(false)} />}
          {error}
          <button
            disabled={busy}
            className="secondary"
            onClick={() =>
              run(async () => {
                await api('buyer', { mode: 'logout' })
                await done()
              })
            }
          >
            Keluar dari akun pembeli
          </button>
        </div>
      ) : (
        <BuyerForm done={done} />
      )}
      <p className="fine top">
        <a className="credits" href="/credits.txt" target="_blank" rel="noreferrer">
          Kredit foto dan ikon
        </a>
      </p>
    </section>
  )
}

export function ThreadButton({ order, open }) {
  return (
    <button className="secondary small threadBtn" onClick={open}>
      <MessageCircle />
      Chat{order.unread > 0 && <b>{order.unread}</b>}
    </button>
  )
}
export function Conversation({ order, side, partner, close, channel }) {
  const [text, set] = useState('')
  const { run, busy, error } = useAction()
  const { messages, status, failed, peerTyping, typing, send } = useConversation(order, side, channel)
  const scroll = useRef(null)
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [messages.length])
  return (
    <Modal title={'Chat · ' + partner} close={close}>
      <div className="conversation">
        <div className="threadInfo" role="status">
          {peerTyping ? (
            <span className="typingHint">
              Sedang mengetik
              <span aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </span>
          ) : (
            <>
              #{order.id.slice(0, 6).toUpperCase()} · {order.items[0].name}
            </>
          )}
        </div>
        <div className="transcript" ref={scroll} role="log">
          {!messages.length && !failed && <p className="chatStart">Tanyakan detail pesanan di sini.</p>}
          {messages.map((m) => (
            <div key={m.id} className={'bubble ' + (m.side === side ? 'self' : '')}>
              <span>{m.body}</span>
              <time>
                {new Date(m.created).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
              </time>
            </div>
          ))}
          {failed && <p>Chat belum dapat dimuat. Mencoba lagi…</p>}
        </div>
        {error}
        {['Batal', 'Selesai'].includes(status) ? (
          <p>Percakapan ditutup.</p>
        ) : (
          <form
            className="compose row"
            onSubmit={(e) => {
              e.preventDefault()
              run(async () => {
                if (!text.trim()) return
                await send(text)
                set('')
              })
            }}
          >
            <textarea
              rows="2"
              maxLength="800"
              value={text}
              disabled={busy}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (text.trim()) e.target.form.requestSubmit()
                }
              }}
              onChange={(e) => {
                set(e.target.value)
                typing(!!e.target.value.trim())
              }}
              onBlur={() => typing(false)}
              aria-label="Tulis pesan"
              placeholder="Tulis pesan…"
            />
            <button disabled={busy || !text.trim()} className="primary" aria-label="Kirim pesan">
              <Send />
            </button>
          </form>
        )}
      </div>
    </Modal>
  )
}

export function BuyerCode({ order, shop }) {
  if (!shop)
    return (
      <div className="confirmBox stack">
        <b>Kode konfirmasi · {order.code}</b>
        <p>Simpan kode ini. Jangan bagikan kode selama lapak tidak tersedia.</p>
      </div>
    )
  return (
    <div className="confirmBox stack">
      <b>Kode konfirmasi · {order.code}</b>
      <p>
        Kirim kode ini ke lapak dari nomor WhatsApp yang terdaftar agar pesanan pertama bisa diproses.
      </p>
      <Chat
        phone={shop.phone}
        text={
          'Halo ' +
          shop.name +
          ', konfirmasi pesanan #' +
          order.id.slice(0, 6).toUpperCase() +
          ' dengan kode ' +
          order.code +
          '.'
        }
        label="Kirim kode via WhatsApp"
      />
    </div>
  )
}

export function Verify({ order, close, after }) {
  const { run, error, busy } = useAction()
  return (
    <Modal title="Konfirmasi pembeli" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const code = new FormData(e.currentTarget).get('code')
          run(async () => {
            await api('status', { id: order.id, status: 'Diproses', code })
            await after('Pesanan diproses')
          })
        }}
      >
        <p>
          Pastikan kode dikirim lewat WhatsApp dari nomor <b>+{order.phone}</b> milik {order.name}.
          Abaikan kode dari chat aplikasi atau nomor lain.
        </p>
        <label>
          Kode dari pembeli
          <input
            required
            name="code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            placeholder="6 digit"
            maxLength={6}
          />
        </label>
        {error}
        <button disabled={busy} className="primary">
          Konfirmasi dan proses
        </button>
      </form>
    </Modal>
  )
}

export function SwitchRole({ owner, done }) {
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
