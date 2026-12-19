import React, { useState, useEffect } from 'react'
import {
  ArrowLeft,
  MapPin,
  LocateFixed,
  Banknote,
  QrCode,
  Landmark,
  Store,
  Truck,
  Check,
  ExternalLink,
  Copy,
  Clock,
  ShieldCheck,
  ImagePlus,
} from 'lucide-react'
import { api, Modal, useAction } from './common'
import { maps } from './market'
import { price, total } from './domain'
import './checkout.css'

const methods = { COD: 'COD · Bayar di tempat', QRIS: 'QRIS', Bank: 'Transfer bank' }
const icons = { COD: Banknote, QRIS: QrCode, Bank: Landmark }
const distanceText = (m) =>
  m < 1000 ? m + ' m' : (m / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' km'
const states = {
  cod: 'Bayar saat serah terima',
  unpaid: 'Menunggu pembayaran',
  review: 'Menunggu pengecekan lapak',
  retry: 'Dana belum ditemukan',
  paid: 'Pembayaran diterima',
  refunded: 'Dana dikembalikan',
}
export const canCancel = (o) => o.paystate !== 'review' && o.paystate !== 'paid'
export const canProcess = (o) => !o.method || o.method === 'COD' || o.paystate === 'paid'
export const fulfillmentLabel = (shop, delivery) =>
  shop?.kind === 'Jasa'
    ? delivery
      ? 'Kunjungan ke lokasi'
      : 'Datang ke lapak'
    : delivery
      ? 'Diantar'
      : 'Ambil sendiri'

export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation)
      return reject(
        Error('GPS tidak tersedia. Buka situs lewat HTTPS di perangkat dengan layanan lokasi.'),
      )
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) =>
        resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, timestamp }),
      (e) =>
        reject(
          Error(
            e.code === 1
              ? 'Izinkan akses lokasi untuk situs ini di pengaturan browser, lalu coba lagi.'
              : 'Lokasi belum terbaca. Nyalakan GPS dan coba di area terbuka.',
          ),
        ),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    )
  })
}

function Destination({ method, value, preview = false }) {
  const [copied, copy] = useState(false)
  if (method === 'COD') return <p className="fine">Bayar langsung saat pesanan atau layanan diterima.</p>
  return (
    <div className="paymentDestination">
      {method === 'QRIS' ? (
        <>
          <img className="qrView" src={value} alt="QRIS lapak" />
          {!preview && (
            <a className="link" href={value} download="QRIS-lapak.webp">
              Unduh QRIS
            </a>
          )}
        </>
      ) : (
        <>
          <span>
            {value.name} · {value.holder}
          </span>
          <div className="spread">
            <strong>{value.number}</strong>
            {!preview && navigator.clipboard && (
              <button
                type="button"
                className="link"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(value.number)
                    copy(true)
                  } catch {
                    copy(false)
                  }
                }}
              >
                <Copy size={15} />
                {copied ? 'Disalin' : 'Salin'}
              </button>
            )}
          </div>
        </>
      )}
      <p className="fine">
        {preview
          ? 'Pratinjau saja. Bayar setelah pesanan berhasil dibuat.'
          : 'Cocokkan nama penerima dan nominal sebelum membayar.'}
      </p>
    </div>
  )
}

export function Checkout({ shop, items, value, set, back, next }) {
  const { busy, error, run } = useAction()
  const { fix, method, fulfillment, address } = value
  const delivery = fulfillment === 'delivery'
  const [now, tick] = useState(Date.now)
  const valid = fix && now < fix.expires
  const patch = (change) => set((current) => ({ ...current, ...change }))
  function locate() {
    patch({ fix: null })
    run(async () => {
      const position = await getPosition()
      const data = await api('location', { shop: shop.id, position })
      tick(Date.now())
      patch({
        fix: { ...data, point: position },
        method: (method === 'QRIS' && !data.qris) || (method === 'Bank' && !data.bank) ? 'COD' : method,
        fulfillment: data.delivery ? fulfillment : 'pickup',
      })
    })
  }
  useEffect(() => {
    if (!fix) locate()
    const id = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  return (
    <Modal title={shop.example ? 'Lokasi simulasi' : 'Lokasi & pembayaran'} close={back}>
      <div className="stack checkoutFlow">
        <button className="link" onClick={back}>
          <ArrowLeft size={17} />
          Kembali ke pesanan
        </button>
        <div className="fixPanel row">
          <MapPin />
          <div className="grow">
            <strong>{shop.name}</strong>
            <p>
              {busy
                ? 'Mencari lokasi…'
                : valid
                  ? distanceText(fix.distance) +
                    ' dari kamu · Akurasi ±' +
                    Math.ceil(fix.point.accuracy) +
                    ' m'
                  : fix
                    ? 'Lokasi kedaluwarsa'
                    : 'Batas pemesanan 30 km'}
            </p>
          </div>
          <button
            className="circle"
            aria-label="Perbarui lokasi"
            title="Perbarui lokasi"
            disabled={busy}
            onClick={locate}
          >
            <LocateFixed size={19} />
          </button>
        </div>
        {error}
        {!valid && !busy && (
          <button className="secondary" onClick={locate}>
            Cek lokasi lagi
          </button>
        )}
        {!!shop.example && (
          <>
            <p className="notice">
              Simulasi memakai titik pusat kota {shop.city}. Batasnya tetap 30 km dari GPS kamu. Tidak
              ada pembayaran atau pengiriman.
            </p>
            <button className="primary" disabled={!valid || busy} onClick={next}>
              Buat pesanan · {price(total(items))}
            </button>
          </>
        )}
        {valid && !shop.example && (
          <>
            <div className="checkoutGroup">
              <h3>{shop.kind === 'Jasa' ? 'Lokasi layanan' : 'Cara terima pesanan'}</h3>
              <div className="fulfillChoices">
                {['pickup', ...(fix.delivery ? ['delivery'] : [])].map((key) => (
                  <button
                    key={key}
                    aria-pressed={fulfillment === key}
                    onClick={() => patch({ fulfillment: key })}
                  >
                    {key === 'pickup' ? <Store size={18} /> : <Truck size={18} />}
                    {fulfillmentLabel(shop, key === 'delivery')}
                  </button>
                ))}
              </div>
              {delivery ? (
                <>
                  <label>
                    Alamat lengkap dan patokan
                    <textarea
                      value={address}
                      maxLength={250}
                      rows={2}
                      placeholder="Jalan, nomor rumah, warna pagar…"
                      onChange={(e) => patch({ address: e.target.value })}
                    />
                  </label>
                  <a className="link" href={maps(fix.point)} target="_blank" rel="noreferrer">
                    <ExternalLink size={15} />
                    Cek pin di Google Maps
                  </a>
                  <p className="fine">
                    Pin GPS dan alamat dibagikan ke lapak untuk pesanan ini. Sepakati ongkos perjalanan
                    lewat chat sebelum membayar. Ongkos belum termasuk total.
                  </p>
                </>
              ) : (
                <p className="fine">
                  {shop.address} · {shop.city}. Pin kamu tidak dibagikan.
                </p>
              )}
            </div>
            <div className="checkoutGroup">
              <h3>Metode pembayaran</h3>
              <div className="payChoices">
                {Object.entries(methods)
                  .filter(([key]) => key === 'COD' || (key === 'Bank' ? fix.bank : fix.qris))
                  .map(([key, label]) => {
                    const Icon = icons[key]
                    return (
                      <button
                        key={key}
                        aria-pressed={method === key}
                        onClick={() => patch({ method: key })}
                      >
                        <Icon size={20} />
                        <span className="grow">{label}</span>
                        {method === key && <Check size={18} />}
                      </button>
                    )
                  })}
              </div>
              <Destination method={method} value={method === 'QRIS' ? fix.qris : fix.bank} preview />
            </div>
            <div className="checkoutSubmit">
              <button
                className="primary"
                disabled={delivery && address.trim().length < 5}
                onClick={next}
              >
                Buat pesanan · {price(total(items))}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

function Upload({ guide, label, image, setImage, onBusy }) {
  const [issue, setIssue] = useState('')
  const [reading, setReading] = useState(false)
  async function choose(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setIssue('')
    setReading(true)
    onBusy(true)
    let bitmap
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10000000)
        throw Error('Pilih JPG, PNG, atau WebP hingga 10 MB.')
      bitmap = await createImageBitmap(file)
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      if (Math.min(canvas.width, canvas.height) < 32) throw Error('Gambar terlalu kecil.')
      const ctx = canvas.getContext('2d', { alpha: false })
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      let data = canvas.toDataURL('image/webp', 0.93)
      if (data.length >= 900000) data = canvas.toDataURL('image/webp', 0.78)
      if (data.length >= 900000 || !data.startsWith('data:image/webp;'))
        throw Error('Gambar terlalu besar atau browser belum mendukung WebP.')
      setImage(data)
    } catch (err) {
      setIssue(err.name === 'Error' ? err.message : 'Gambar tidak bisa dibuka. Pilih gambar lain.')
    } finally {
      bitmap?.close()
      setReading(false)
      onBusy(false)
    }
  }
  return (
    <div className="checkoutGroup">
      <label className="photoChoice" data-guide={guide}>
        <ImagePlus size={19} />
        {reading ? 'Menyiapkan gambar…' : label}
        <input
          type="file"
          aria-label={label}
          accept="image/png,image/jpeg,image/webp"
          disabled={reading}
          onChange={choose}
        />
      </label>
      {issue && (
        <p role="alert" className="error">
          {issue}
        </p>
      )}
      {image && (
        <>
          <img className="payPreview" src={image} alt={'Pratinjau ' + label} />
          <button type="button" className="link" onClick={() => setImage(null)}>
            Hapus gambar
          </button>
        </>
      )}
    </div>
  )
}

function useDetails(path) {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    let active = true
    api(path)
      .then((d) => {
        if (active) setData(d)
      })
      .catch((e) => {
        if (active) setFailed(e.message)
      })
    return () => {
      active = false
    }
  }, [path])
  return [
    data,
    setData,
    failed ? (
      <p role="alert" className="error">
        {failed}
      </p>
    ) : (
      <p role="status">Memuat…</p>
    ),
  ]
}

export function PaymentSettings({ close, after, service }) {
  const [data, setData, placeholder] = useDetails('payment-settings')
  const { busy, run, error } = useAction()
  const [reading, setReading] = useState(false)
  function save(e) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    run(async () => {
      const bank =
        fields.name || fields.number || fields.holder
          ? { name: fields.name, number: fields.number, holder: fields.holder }
          : null
      if (bank && (!bank.name || !bank.number || !bank.holder))
        throw Error('Lengkapi ketiga kolom rekening atau kosongkan semuanya.')
      await api('payment-settings', {
        delivery: !!fields.delivery,
        qris: data.qris,
        bank,
        password: fields.password,
      })
      await after('Pengaturan pembayaran disimpan')
    })
  }
  return (
    <Modal close={() => !busy && close()} title="Pembayaran & layanan">
      {!data ? (
        placeholder
      ) : (
        <form className="stack checkoutFlow" onSubmit={save}>
          <label className="row checkDelivery">
            <input type="checkbox" name="delivery" defaultChecked={data.delivery} />
            {service ? 'Terima kunjungan ke lokasi pelanggan' : 'Terima permintaan antar'}
          </label>
          <p className="fine">
            COD selalu tersedia. Ongkos perjalanan disepakati langsung dengan pembeli.
          </p>
          <div className="checkoutGroup">
            <h3>QRIS lapak</h3>
            <p className="fine">
              Unggah QRIS statis resmi lapak. Pastikan kodenya bisa dipindai dan penerimanya benar.
            </p>
            <Upload
              guide="qris"
              label="Unggah QRIS"
              image={data.qris}
              setImage={(qris) => setData((v) => ({ ...v, qris }))}
              onBusy={setReading}
            />
          </div>
          <div className="checkoutGroup">
            <h3>Transfer bank</h3>
            <label>
              Nama bank
              <input
                name="name"
                defaultValue={data.bank?.name}
                maxLength={40}
                placeholder="Contoh, BCA"
              />
            </label>
            <label>
              Nomor rekening
              <input
                name="number"
                defaultValue={data.bank?.number}
                maxLength={24}
                inputMode="numeric"
                pattern="[0-9]{5,24}"
                placeholder="5–24 digit"
              />
            </label>
            <label>
              Nama pemilik rekening
              <input name="holder" defaultValue={data.bank?.holder} maxLength={80} />
            </label>
            <p className="fine">
              Rekening dan QRIS terlihat oleh pembeli saat memesan. Kosongkan metode yang tidak
              digunakan. Pesanan lama tetap memakai tujuan sebelumnya.
            </p>
          </div>
          <label>
            Kata sandi lapak
            <input type="password" autoComplete="current-password" required name="password" />
          </label>
          {error}
          <button className="primary" disabled={busy || reading}>
            Simpan pembayaran
          </button>
        </form>
      )}
    </Modal>
  )
}

export function PaymentDialog({ id, order, seller = false, close, after }) {
  const [data, , placeholder] = useDetails('payment?id=' + encodeURIComponent(id))
  const unavailable = data?.unavailable || order?.unavailable
  const changed = order && data && (order.status !== 'Baru' || order.paystate !== data.paystate)
  const [proof, setProof] = useState(null)
  const [reading, setReading] = useState(false)
  const { run, error, busy } = useAction()
  function send(action) {
    run(async () => {
      await api('payment', { id, action, proof, reported: data.reported })
      await after(
        action === 'report'
          ? 'Menunggu pengecekan lapak'
          : action === 'approve'
            ? 'Dana diterima'
            : 'Pembeli diminta cek ulang',
      )
    })
  }
  return (
    <Modal title={seller ? 'Cek pembayaran' : 'Pembayaran pesanan'} close={() => !busy && close()}>
      {!data ? (
        placeholder
      ) : changed ? (
        <p>Status pesanan berubah. Tutup untuk melihat status terbaru.</p>
      ) : (
        <div className="stack checkoutFlow">
          <div className="decisionSummary spread">
            <div>
              <b>{methods[data.method]}</b>
              <p>#{id.slice(0, 6).toUpperCase()}</p>
            </div>
            <strong>{price(data.total)}</strong>
          </div>
          {seller ? (
            <>
              <p className="notice">
                Cek mutasi rekening atau riwayat QRIS lapak. Cocokkan nominal dan transaksi sebelum
                mengonfirmasi. Gambar bukti saja belum menjamin dana masuk.
              </p>
              {data.method === 'Bank' && (
                <p>
                  Rekening tujuan · {data.destination.name} {data.destination.number} ·{' '}
                  {data.destination.holder}
                </p>
              )}
              {data.reported && (
                <p className="fine">Dilaporkan {new Date(data.reported).toLocaleString('id-ID')}</p>
              )}
            </>
          ) : unavailable ? (
            <p className="notice">
              Lapak sedang tidak tersedia. Jangan kirim uang. Bila sudah membayar, laporkan transaksi
              sebelumnya dan gunakan Bantuan pesanan untuk menghubungi admin.
            </p>
          ) : (
            ['unpaid', 'retry'].includes(data.paystate) && (
              <Destination method={data.method} value={data.destination} />
            )
          )}
          {data.paystate === 'review' ? (
            <>
              {data.proof ? (
                <img className="proofView" alt="Bukti pembayaran" src={data.proof} />
              ) : (
                <p>Pembeli tidak melampirkan bukti.</p>
              )}
              {seller ? (
                <div className="decisionActions">
                  <button className="secondary" disabled={busy} onClick={() => send('reject')}>
                    Belum masuk
                  </button>
                  <button className="primary" disabled={busy} onClick={() => send('approve')}>
                    Dana sudah masuk
                  </button>
                </div>
              ) : (
                <p>Lapak sedang memeriksa pembayaran. Jangan bayar lagi.</p>
              )}
            </>
          ) : !seller && data.paystate !== 'paid' ? (
            <>
              {!unavailable && data.paystate === 'retry' && (
                <p className="notice">
                  Lapak belum menemukan dana. Periksa transaksi dan hubungi lapak sebelum membayar lagi.
                </p>
              )}
              <Upload
                label="Unggah bukti (opsional)"
                image={proof}
                setImage={setProof}
                onBusy={setReading}
              />
              <p className="fine">
                {!unavailable && 'Bayar langsung ke lapak sesuai total. '}Tutupi saldo dan informasi
                pribadi pada bukti. Setelah melapor, pembatalan mandiri dikunci selama pengecekan.
              </p>
              <button className="primary" disabled={busy || reading} onClick={() => send('report')}>
                {unavailable ? 'Laporkan pembayaran sebelumnya' : 'Saya sudah bayar'}
              </button>
            </>
          ) : (
            <p>{states[data.paystate]}</p>
          )}
          {error}
        </div>
      )}
    </Modal>
  )
}

export function CheckoutDetails({ order: o, show, seller = false, shop }) {
  if (!o.method) return null
  const review = o.paystate === 'review'
  const pay = o.method !== 'COD' && o.status === 'Baru' && o.paystate !== 'paid' && (!seller || review)
  return (
    <div className="orderPayment">
      {o.unavailable && (
        <p className="notice">
          Lapak sedang tidak tersedia.{' '}
          {['Baru', 'Diproses'].includes(o.status) &&
            'Jangan kirim uang. Hubungi admin lewat Bantuan pesanan jika sudah membayar.'}
        </p>
      )}
      <div className="row">
        <MapPin size={16} />
        <b>{fulfillmentLabel(shop || { kind: o.shopKind }, o.delivery)}</b>
        <span>· {distanceText(o.distance)}</span>
      </div>
      {o.address && (
        <>
          <p>{o.address}</p>
          <a href={maps(o)} className="link" target="_blank" rel="noreferrer">
            <ExternalLink size={15} />
            Lihat pin pembeli
          </a>
        </>
      )}
      <div className="row">
        {o.paystate === 'paid' ? <ShieldCheck size={16} /> : <Clock size={16} />}
        <b>{o.method === 'Bank' ? 'Transfer bank' : o.method}</b>
        <span>
          {o.paystate === 'refunded'
            ? states.refunded
            : o.status === 'Batal'
              ? 'Batal'
              : review && seller
                ? 'Periksa dana masuk'
                : o.unavailable && canCancel(o)
                  ? 'Pembayaran dijeda'
                  : states[o.paystate]}
        </span>
      </div>
      {pay && (
        <button
          className={seller ? 'primary small' : 'secondary small'}
          onClick={() => show({ type: 'payment', id: o.id })}
        >
          {seller
            ? 'Cek pembayaran'
            : review
              ? 'Lihat laporan pembayaran'
              : o.unavailable
                ? 'Sudah transfer? Laporkan di sini'
                : o.paystate === 'retry'
                  ? 'Cek ulang pembayaran'
                  : 'Lanjut bayar'}
        </button>
      )}
    </div>
  )
}

export function ReceiveCash({ order, after, close }) {
  const { run, busy, error } = useAction()
  return (
    <Modal title="Pembayaran COD" close={() => !busy && close()}>
      <div className="stack">
        <p>
          Sudah menerima <b>{price(total(order.items))}</b> dari {order.name} saat serah terima?
        </p>
        {error}
        <div className="decisionActions">
          <button className="secondary" disabled={busy} onClick={close}>
            Belum
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api('status', { id: order.id, status: 'Selesai', received: true })
                await after('Pembayaran diterima dan pesanan selesai')
              })
            }
          >
            Ya, sudah terima
          </button>
        </div>
      </div>
    </Modal>
  )
}
