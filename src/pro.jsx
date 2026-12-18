import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { QRCodeSVG } from 'qrcode.react'
import { ArrowRight, Check, Circle, Copy, Crown, Gift, Printer, QrCode, Store } from 'lucide-react'
import { api, useAction, Wordmark } from './common'
import { StoreReviews } from './reviews'
import { price, proTerms } from './domain'
import './pro.css'

const date = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
export async function resizePhoto(file, edge = 920, limit = 900000) {
  if (file.size > 10000000) throw Error('Ukuran maksimum foto 10 MB.')
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, edge / Math.max(image.width, image.height))
    canvas.width = image.width * scale
    canvas.height = image.height * scale
    if (Math.min(canvas.width, canvas.height) < 32) throw Error('Foto terlalu kecil.')
    const ctx = canvas.getContext('2d', { alpha: false })
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const photo = canvas.toDataURL('image/webp', 0.8)
    if (!photo.startsWith('data:image/webp;') || photo.length >= limit)
      throw Error('Foto terlalu besar atau browser belum mendukung WebP.')
    return photo
  } finally {
    image.close()
  }
}

function Invitations({ plan, notify }) {
  const link = location.origin + '/mitra?ref=' + plan.code
  const [fallback, setFallback] = useState(false)
  const p = plan.progress
  return (
    <section className="panel stack">
      <div className="spread wrap">
        <h3 className="row">
          <Gift size={20} />
          Undang teman
        </h3>
        <b className="refStat">{plan.valid} valid</b>
      </div>
      <p>
        Bagikan tautan sebelum temanmu daftar lapak. Setiap undangan yang lolos menambah masa aktif Pro
        kamu.
      </p>
      <div className="refCode spread wrap">
        <code>{plan.code}</code>
        <button
          className="link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link)
              notify('Tautan undangan disalin')
            } catch {
              setFallback(true)
            }
          }}
        >
          <Copy size={16} />
          Salin tautan
        </button>
      </div>
      {fallback && (
        <input aria-label="Tautan undangan" readOnly onFocus={(e) => e.target.select()} value={link} />
      )}
      <div className="refLevels">
        {['Ke-1 & 2', 'Ke-3–5', 'Ke-6 dst.'].map((tier, i) => (
          <div
            key={tier}
            className={(plan.valid < 2 ? 0 : plan.valid < 5 ? 1 : 2) === i ? 'nextTier' : ''}
          >
            <small>{tier}</small>
            <b>+{(i + 1) * 7} hari</b>
          </div>
        ))}
      </div>
      <p className="fine">
        Maksimal 90 hari bonus dalam 6 bulan. Jika melewati batas, kamu dapat voucher 50% untuk dipakai
        saat langganan dibuka. Enam undangan valid memberi lencana Pelopor Komunitas.
      </p>
      <details>
        <summary>Syarat undangan valid</summary>
        <p>
          Nomor WhatsApp kedua lapak harus berbeda dan dikonfirmasi admin. Gunakan perangkat dan rekening
          atau QRIS yang berbeda. Jaringan yang sama atau jarak kurang dari 25 meter perlu diperiksa
          admin.
        </p>
        <p>
          Lapak baru wajib mencantumkan jam buka dan 3 item aktif dengan foto berbeda. Dalam 14 hari
          sejak daftar, selesaikan 3 pesanan lunas dari minimal 2 pembeli lain melalui Jajanin.
        </p>
      </details>
      {p &&
        (p.valid ? (
          <p className="notice">Undanganmu sudah valid. Bonus masuk ke pengundang.</p>
        ) : (
          <div className="refSteps">
            <b>Progres sebagai lapak undangan</b>
            <p>
              {p.expired ? 'Batas waktu transaksi terlewat.' : 'Batas transaksi ' + date(p.deadline)}
            </p>
            {[
              [p.confirmed, 'Verifikasi kedua nomor dan perangkat'],
              [p.payment, 'Rekening dan QRIS berbeda'],
              [p.location, 'Pemeriksaan jaringan dan lokasi'],
              [p.catalog, 'Jam buka dan 3 item berfoto'],
              [p.activity, p.sales + ' pesanan lunas dari ' + p.customers + ' pembeli'],
            ].map(([ok, text]) => (
              <div key={text} className="row">
                {ok ? <Check size={16} /> : <Circle size={14} />}
                {text}
              </div>
            ))}
          </div>
        ))}
      {!!plan.invites.length && (
        <div className="refHistory">
          {plan.invites.map((item, i) => (
            <div className="spread wrap" key={i}>
              <span>
                {item.name}
                <small>{date(item.joined)}</small>
              </span>
              <b>
                {item.awarded ? (item.days ? '+' + item.days + ' hari' : 'Valid') : 'Menunggu'}
                {item.voucher && <small>Voucher 50% · {item.voucher}</small>}
              </b>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function Branding({ plan, save }) {
  const { busy, run, error } = useAction()
  const { promo, greeting, extra = [] } = plan.custom
  function submit(event) {
    event.preventDefault()
    const f = new FormData(event.currentTarget)
    const contacts = [0, 1]
      .map((i) => ({ name: f.get('cs' + i).trim(), phone: f.get('phone' + i).trim() }))
      .filter((r) => r.name || r.phone)
    run(async () => {
      if (contacts.some((r) => !r.name || !r.phone))
        throw Error('Lengkapi nama dan nomor WhatsApp kontak tambahan.')
      const file = f.get('logo')
      const logo = file?.size ? await resizePhoto(file, 380, 200000) : f.has('clear') ? null : undefined
      await api('pro/custom', {
        promo: f.get('promo'),
        greeting: f.get('greeting'),
        extra: contacts,
        logo,
      })
      await save('Tampilan lapak disimpan')
    })
  }
  return (
    <form className="panel stack" onSubmit={submit}>
      <h3 className="row">
        <Store size={20} />
        Tampilan lapak
      </h3>
      <label>
        Banner promo
        <textarea
          name="promo"
          placeholder="Contoh, gratis es teh setiap Jumat"
          maxLength={160}
          defaultValue={promo}
        />
      </label>
      <label>
        Pesan awal dari pembeli di WhatsApp
        <textarea
          name="greeting"
          maxLength={240}
          placeholder="Halo, saya mau tanya soal paket keluarga."
          defaultValue={greeting}
        />
      </label>
      <b>WhatsApp tambahan (opsional)</b>
      {[0, 1].map((i) => (
        <div className="two" key={i}>
          <label>
            Nama kontak {i + 1}
            <input name={'cs' + i} defaultValue={extra[i]?.name} placeholder="Admin" maxLength={35} />
          </label>
          <label>
            WhatsApp {i + 1}
            <input
              name={'phone' + i}
              type="tel"
              placeholder="08…"
              defaultValue={extra[i]?.phone}
              maxLength={24}
            />
          </label>
        </div>
      ))}
      <label>
        Logo untuk struk baru
        <input type="file" name="logo" accept="image/jpeg,image/png,image/webp" />
      </label>
      {plan.hasLogo && (
        <label className="row">
          <input type="checkbox" name="clear" style={{ width: 'auto' }} />
          Hapus logo aktif dari struk berikutnya
        </label>
      )}
      {error}
      <button className="primary" disabled={busy}>
        Simpan tampilan
      </button>
    </form>
  )
}

function Poster({ shop }) {
  const [print, setPrint] = useState(false)
  const url = location.origin + (shop.kind === 'Jasa' ? '/jasa' : '/makanan') + '?lapak=' + shop.id
  useEffect(() => {
    if (print) {
      window.print()
      setPrint(false)
    }
  }, [print])
  return (
    <section className="panel stack">
      <h3 className="row">
        <QrCode size={20} />
        QR lapak
      </h3>
      <div className="row">
        <QRCodeSVG value={url} size={96} style={{ flexShrink: 0 }} />
        <p>Pajang di kasir supaya pelanggan bisa langsung melihat katalog dan ulasan.</p>
      </div>
      <button className="secondary" onClick={() => setPrint(true)}>
        <Printer size={17} />
        Cetak poster QR
      </button>
      {print &&
        createPortal(
          <div className="printSlip poster">
            <Wordmark compact />
            <h1>{shop.name}</h1>
            <p>
              {shop.area} · {shop.city}
            </p>
            <QRCodeSVG value={url} size={300} marginSize={4} />
            <h2>Pindai untuk pesan</h2>
          </div>,
          document.body,
        )}
    </section>
  )
}

export function ProPage({ shop, after, notify, go, ends }) {
  const [plan, setPlan] = useState(null)
  const { busy, run, error } = useAction()
  async function load() {
    setPlan(await api('pro/plan'))
  }
  useEffect(() => {
    run(load)
  }, [ends, shop.phone, shop.verified, shop.lat, shop.lng, shop.hours])
  async function save(text) {
    await Promise.all([load(), after(text)])
  }
  if (!plan) return error || <p>Memuat paket…</p>
  return (
    <div className="proPage">
      <section className="proHero">
        <div>
          <div className="row">
            <Crown size={22} />
            <h1>Jajanin Pro</h1>
          </div>
          <h2>
            {plan.active
              ? 'Pro aktif hingga ' + date(plan.ends)
              : plan.trial
                ? 'Masa aktif Pro telah berakhir'
                : 'Coba gratis ' + proTerms.trial + ' hari'}
          </h2>
          <p>
            {plan.active
              ? 'Lihat laba dari HPP yang kamu simpan dan atur tampilan lapakmu.'
              : 'Hitung modal, pantau laba, dan tambah item tanpa batas.'}{' '}
            Tanpa perpanjangan otomatis.
          </p>
          {!plan.trial ? (
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api('pro/trial', {})
                  await save('Masa coba 14 hari aktif')
                })
              }
            >
              {plan.active ? 'Tambah 14 hari gratis' : 'Aktifkan gratis 14 hari'}
              <ArrowRight size={17} />
            </button>
          ) : plan.active ? (
            <button className="primary" onClick={() => go('/mitra/hpp')}>
              Hitung HPP <ArrowRight size={17} />
            </button>
          ) : null}
        </div>
        <div className="proPrices">
          <span>
            <strong>{price(proTerms.monthly)}</strong> / bulan
          </span>
          <span>
            <strong>{price(proTerms.yearly)}</strong> / tahun
          </span>
          <small>Pembayaran belum dibuka</small>
        </div>
      </section>
      {error}
      <div className="proGrid">
        <div className="stack">
          <section className="panel stack">
            <div className="spread wrap">
              <h3>Paket lapak</h3>
              <b className="refStat">{plan.active ? 'Pro aktif' : 'Gratis'}</b>
            </div>
            <p>
              Semua paket bebas komisi dengan pesanan dan riwayat tanpa batas, ulasan, CSV, struk, COD,
              QRIS, dan transfer bank.
            </p>
            <div className="planTable">
              {[
                ['Fitur', 'Gratis', 'Pro'],
                ['Item katalog', '15', 'Tanpa batas'],
                ['Laporan', 'Dasar', 'Laba, Excel & PDF'],
                ['Kalkulator HPP', 'Lihat riwayat', 'Hitung & simpan'],
                ['Foto per item', '1', '4 + video'],
                ['Promo & QR lapak', '—', 'Termasuk'],
              ].map((row) => (
                <div key={row[0]}>
                  {row.map((v, i) => (
                    <span key={i}>{v}</span>
                  ))}
                </div>
              ))}
            </div>
            <p className="fine">
              Setelah Pro berakhir, semua item lama tetap bisa dijual dan diedit. Tambah item tersedia
              jika jumlahnya di bawah 15.
            </p>
          </section>
          {plan.active && <Branding plan={plan} save={save} />}
          <section className="panel stack">
            <h3>Kepercayaan pembeli</h3>
            <p>
              {plan.confirmed
                ? 'Nomor WhatsApp sudah dikonfirmasi admin.'
                : 'Minta admin Jajanin memeriksa nomor WhatsApp lapak secara manual untuk bonus undangan.'}{' '}
              {plan.verified
                ? ''
                : 'Lencana terverifikasi tampil selama Pro aktif setelah usaha lolos pemeriksaan admin.'}
            </p>
            <StoreReviews shop={shop} />
          </section>
        </div>
        <div className="stack">
          <Invitations {...{ plan, notify }} />
          {plan.active && <Poster shop={shop} />}
        </div>
      </div>
    </div>
  )
}
