import React, { useState, useEffect } from 'react'
import { ChangelogLink } from './changelog'
import { createPortal } from 'react-dom'
import { QRCodeSVG } from 'qrcode.react'
import {
  Banknote,
  ChevronRight,
  Crown,
  ExternalLink,
  ShieldCheck,
  Share2,
  Store,
  Printer,
  QrCode,
  TrendingUp,
  ArrowRight,
  Copy,
} from 'lucide-react'
import { api, useAction, Wordmark, Modal } from './common'
import { PackageChoice } from './pro'
import { networks } from './domain'
import { SupportTickets } from './market'

const date = (t) =>
  new Date(t).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  })

export function LicenseFields({ permit }) {
  return (
    <>
      <label>
        NIB (Nomor Induk Berusaha)
        <input
          name="nib"
          inputMode="numeric"
          pattern="[0-9]{13}"
          maxLength={13}
          defaultValue={permit?.nib}
          required={!!permit}
          placeholder="13 digit NIB"
        />
      </label>
      <div className="licenseNote">
        <p>
          {permit
            ? 'Nomor hanya dapat dilihat pemilik dan admin. Admin akan memeriksa NIB, bidang usaha dan izin yang sesuai.'
            : 'Belum punya NIB? Kamu bisa mendaftar sementara dengan status “Dalam Proses Legalisasi”. Transaksi baru dihentikan jika izin belum terpenuhi dalam 6 bulan.'}
        </p>
        <a className="link" href="https://oss.go.id/" rel="noreferrer" target="_blank">
          Urus izin di OSS <ExternalLink size={14} />
        </a>
      </div>
    </>
  )
}
function EditSettings({ shop, type, close, after }) {
  const { run, busy, error } = useAction()
  const social = type === 'social'
  const title = social ? 'Media sosial' : 'Perizinan usaha'
  return (
    <Modal title={title} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const values = Object.fromEntries(new FormData(e.currentTarget))
          run(async () => {
            await api(type, values)
            await after(social ? 'Media sosial diperbarui' : 'NIB disimpan untuk pemeriksaan')
          })
        }}
      >
        {social ? (
          <>
            <p>
              Tautkan profil milik lapakmu. Isi nama pengguna atau tautan profil. Kosongkan untuk
              menghapus.
            </p>
            {Object.keys(networks).map((name) => (
              <label key={name}>
                {name}
                <input
                  name={name}
                  maxLength={120}
                  defaultValue={shop.social?.[name]}
                  autoCapitalize="none"
                  autoCorrect="off"
                  placeholder="@namalapak"
                />
              </label>
            ))}
            <p className="fine">
              Tautan tampil di detail lapak. Jangan cantumkan akun pribadi atau tautan pembayaran.
            </p>
          </>
        ) : (
          <>
            <p>{permitStatus(shop.permit)}</p>
            <LicenseFields permit={shop.permit} />
            <p className="fine">
              Siapkan bukti izin yang berlaku, termasuk sertifikat pangan atau kompetensi bila
              diperlukan. Cantumkan nomor sertifikat produk pada item terkait. Jangan kirim KTP, kata
              sandi, atau OTP.
            </p>
          </>
        )}
        {error}
        <button className="primary" disabled={busy || (!social && !!shop.permit?.paused)}>
          {social ? 'Simpan media sosial' : 'Simpan NIB'}
        </button>
      </form>
    </Modal>
  )
}

function permitStatus(p) {
  if (p?.paused) return 'Lapak ditangguhkan. Hubungi admin untuk peninjauan.'
  if (p?.cleared) return 'Izin usaha diperiksa pada ' + date(p.cleared)
  if (p?.deadline <= Date.now()) return 'Transaksi baru dihentikan hingga izin diperiksa.'
  return (
    (p?.nib ? 'NIB menunggu pemeriksaan' : 'Dalam Proses Legalisasi') + ' · Batas ' + date(p.deadline)
  )
}

function Poster({ shop, notify }) {
  const [fallback, setFallback] = useState(false)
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
        <QRCodeSVG value={url} size={104} marginSize={3} style={{ flexShrink: 0 }} />
        <p>Pindai untuk membuka katalog dan ulasan lapak. QR ini tidak menerima pembayaran.</p>
      </div>
      <button className="secondary" onClick={() => setPrint(true)}>
        <Printer size={17} />
        Cetak poster QR
      </button>
      <button
        className="link"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url)
            notify('Tautan lapak disalin')
          } catch {
            setFallback(true)
          }
        }}
      >
        <Copy size={15} />
        Salin tautan lapak
      </button>
      {fallback && (
        <input aria-label="Tautan lapak" readOnly value={url} onFocus={(e) => e.target.select()} />
      )}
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
export function Settings({ shop, plan, go, show, modal, close, after, notify, support, startGuide }) {
  if (shop.example)
    return (
      <div className="panel stack">
        <h2>Pengaturan demo</h2>
        <ChangelogLink go={go} seller />
        <p>Daftar lapak sendiri untuk mengatur profil, pembayaran, QR lapak dan langganan.</p>
      </div>
    )
  const rows = [
    [
      'paymentSettings',
      Banknote,
      'Atur pembayaran & layanan',
      'COD, QRIS, transfer bank dan cara terima pesanan',
    ],
    ['profile', Store, 'Profil lapak', 'Logo, lokasi, WhatsApp dan jam buka'],
    [
      'social',
      Share2,
      'Media sosial',
      Object.keys(shop.social || {}).join(' · ') || 'Instagram, TikTok dan Facebook',
    ],
    ['permit', ShieldCheck, 'Perizinan usaha', permitStatus(shop.permit)],
  ]
  return (
    <section className="settingsPage stack">
      <div className="spread wrap">
        <h1>Pengaturan</h1>
        <button className="link" onClick={startGuide}>
          Mulai panduan <ArrowRight size={16} />
        </button>
      </div>
      <div className="configGrid">
        <div className="stack">
          <section className="panel settingsList">
            <h3>Kelola lapak</h3>
            {rows.map(([type, Icon, name, hint]) => (
              <button key={type} data-guide={type} aria-label={name} onClick={() => show({ type })}>
                <span className="settingsIcon">
                  <Icon size={19} />
                </span>
                <span className="grow">
                  <b>{name}</b>
                  <small>{hint}</small>
                </span>
                <ChevronRight size={17} />
              </button>
            ))}
          </section>
          <section className="panel stack subscription">
            <div className="spread wrap">
              <h3 className="row">
                <Crown size={19} />
                Langganan Jajanin Pro
              </h3>
              <b className="refStat">{plan.active ? 'Pro aktif' : 'Gratis'}</b>
            </div>
            <p>
              {plan.active
                ? 'Aktif sampai ' + date(plan.ends) + '.'
                : plan.trial
                  ? 'Masa aktif Pro sudah berakhir.'
                  : 'Coba Pro gratis selama 14 hari, satu kali per lapak.'}{' '}
              Tidak ada perpanjangan otomatis.
            </p>
            <PackageChoice />
            <div>
              <b>Pembayaran langganan belum dibuka</b>
              <p>
                Belum ada tagihan atau metode pembayaran Pro. QRIS dan rekening lapak hanya untuk pesanan
                pembeli.
              </p>
            </div>
            <button className="link" onClick={() => go('/mitra/pro')}>
              Lihat paket dan manfaat <ArrowRight size={15} />
            </button>
          </section>
        </div>
        <div className="stack">
          <Poster shop={shop} notify={notify} />
          <button data-guide="support" className="secondary" onClick={() => show({ type: 'tickets' })}>
            Bantuan & tiket <ChevronRight size={16} />
          </button>
          <ChangelogLink go={go} seller />
          {support && (
            <a className="link" href={'mailto:' + support}>
              {support}
            </a>
          )}
          <details className="panel helpRules">
            <summary>Aturan jualan di Jajanin</summary>
            <p>
              Jual makanan atau layanan UMKM yang legal dan sesuai izin. Cantumkan asal, komposisi atau
              risiko, serta nomor izin yang diwajibkan untuk tiap produk.
            </p>
            <p>
              Kami menolak narkotika, miras, rokok, vape, senjata, judi, barang palsu dan penipuan.
              Kategori yang memerlukan pemeriksaan khusus seperti obat, layanan medis dan pinjaman belum
              didukung.
            </p>
            <p>
              Kalau penawaran keliru ditolak, minta pemeriksaan admin. Jangan mengubah ejaan untuk
              menghindari filter.
            </p>
          </details>
        </div>
      </div>
      {['social', 'permit'].includes(modal?.type) && (
        <EditSettings type={modal.type} {...{ shop, after, close }} />
      )}
      {modal?.type === 'tickets' && <SupportTickets seller support={support} close={close} />}
    </section>
  )
}
export function Trends({ shop }) {
  const [data, setData] = useState(null)
  const { busy, run, error } = useAction()
  function load() {
    run(async () => setData(await api('trends')))
  }
  useEffect(() => {
    load()
  }, [shop.city, shop.kind])
  return (
    <section className="settingsPage stack">
      <div className="spread wrap">
        <h1>Tren lokal</h1>
        <button className="link" onClick={load} disabled={busy}>
          Perbarui
        </button>
      </div>
      <section className="panel stack trends">
        <div>
          <h3 className="row">
            <TrendingUp size={20} />
            {shop.kind} terlaris di {shop.city}
          </h3>
          <p>
            {shop.example
              ? 'Simulasi · 7 hari terakhir'
              : '7 hari terakhir · Item aktif dari pesanan Jajanin yang selesai dan pembayarannya dikonfirmasi lapak. Catatan kasir dan pesanan dengan nomor lapak sendiri hanya masuk laporan pribadi.'}
          </p>
        </div>
        {error}
        {busy && <p>Memuat peringkat…</p>}
        {data && (
          <>
            <p className="trendSelf">
              {data.position
                ? 'Posisi lapakmu #' + data.position
                : 'Lapakmu belum masuk peringkat minggu ini.'}
            </p>
            {data.entries.length ? (
              data.entries.map((entry, i) => (
                <div className="row trendRow" key={i}>
                  <span className="settingsIcon">{i + 1}</span>
                  <div className="grow">
                    <b>
                      {entry.name}
                      {entry.own ? ' · Kamu' : ''}
                    </b>
                    <p>
                      {entry.area} · {entry.top.name}
                    </p>
                  </div>
                  <b>{entry.sold.toLocaleString('id-ID')} terjual</b>
                </div>
              ))
            ) : (
              <p>Belum ada penjualan yang bisa ditampilkan di kota ini.</p>
            )}
            <small>Menampilkan hingga lima lapak. Langganan Pro tidak memengaruhi urutan.</small>
          </>
        )}
      </section>
    </section>
  )
}
