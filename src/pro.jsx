import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { QRCodeSVG } from 'qrcode.react'
import {
  ArrowRight,
  Check,
  Circle,
  Copy,
  Crown,
  Gift,
  Printer,
  QrCode,
  Store,
  Calculator,
  LockKeyhole,
} from 'lucide-react'
import { api, useAction, Wordmark } from './common'
import { StoreReviews } from './reviews'
import { price, proTerms } from './domain'
import './pro.css'

const date = (t) => new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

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
      await api('pro/custom', {
        promo: f.get('promo'),
        greeting: f.get('greeting'),
        extra: contacts,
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

export function ProPage({ shop, after, notify, ends, children }) {
  const [plan, setPlan] = useState(null)
  const [hpp, setHpp] = useState(location.hash === '#hpp')
  function selectCalculator(on) {
    history.replaceState(history.state, '', location.pathname + (on ? '#hpp' : ''))
    setHpp(on)
  }
  const { busy, run, error } = useAction()
  async function load() {
    setPlan(await api('pro/plan'))
  }
  useEffect(() => {
    if (!shop.example) run(load)
  }, [ends, shop.phone, shop.verified, shop.lat, shop.lng, shop.hours])
  async function save(text) {
    await Promise.all([load(), after(text)])
  }
  if (shop.example)
    return (
      <section className="proPage">
        <h2>Jajanin Pro · Demo</h2>
        <p className="notice">
          Coba Kalkulator HPP dengan data contoh. Semua hitungan demo terpisah dari lapak asli.
        </p>
        {children}
      </section>
    )
  if (!plan) return error || <p>Memuat paket…</p>
  return (
    <div className="proPage">
      <section className={hpp && plan.active ? 'proHero compactPlan' : 'proHero'}>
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
              ? 'Katalog tanpa batas, kalkulator biaya, laporan laba, dan promosi lapak sudah terbuka.'
              : 'Hitung biaya per item, pantau laba, unduh laporan Excel dan PDF, serta tampilkan katalog tanpa batas.'}
          </p>
          <p className="proTerms">
            Tanpa kartu atau perpanjangan otomatis. Setelah masa aktif berakhir, lapak kembali ke paket
            Gratis.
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
      <div className="proSections" role="group" aria-label="Bagian Jajanin Pro">
        <button aria-pressed={!hpp} onClick={() => selectCalculator(false)}>
          Paket & manfaat
        </button>
        <button aria-pressed={hpp} onClick={() => selectCalculator(true)}>
          {plan.active ? <Calculator size={16} /> : <LockKeyhole size={15} />}Kalkulator HPP
        </button>
      </div>
      {hpp ? (
        children
      ) : (
        <div className="proGrid">
          <div className="stack">
            <section className="panel stack">
              <div className="spread wrap">
                <h3>Bandingkan paket</h3>
                <b className="refStat">{plan.active ? 'Pro aktif' : 'Gratis'}</b>
              </div>
              <p>
                Kedua paket bebas komisi. Pesanan, riwayat, ulasan, CSV, logo di struk, COD, QRIS, dan
                transfer bank tetap tersedia di paket Gratis.
              </p>
              <div className="planTable">
                {[
                  ['Fitur', 'Gratis', 'Pro'],
                  ['Item katalog', String(proTerms.freeItems), 'Tanpa batas'],
                  ['Kalkulator HPP', 'Lihat riwayat', 'Hitung biaya & saran harga'],
                  ['Laporan', 'Omzet & CSV', 'Laba, jam ramai, pembeli berulang, Excel & PDF'],
                  ['Foto per item', '1', '4 + video & isi paket'],
                  ['WhatsApp', '1 nomor', '3 nomor & pesan awal'],
                  ['Tampilan lapak', 'Profil & logo', 'Banner promo, poster QR, slot pilihan'],
                  ['Struk', 'Cetak & PDF', 'Juga bisa dibagikan via WhatsApp'],
                ].map((row) => (
                  <div key={row[0]}>
                    {row.map((v, i) => (
                      <span key={i}>{v}</span>
                    ))}
                  </div>
                ))}
              </div>
              <p className="fine">
                Saat Pro habis, item lama tetap bisa dijual dan diedit. Riwayat HPP tetap bisa dibaca.
                Slot pilihan bergiliran dan tidak mengubah peringkat terlaris. Lencana verifikasi perlu
                pemeriksaan admin.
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
      )}
    </div>
  )
}
