import React from 'react'
import { ArrowUp, ArrowUpRight } from 'lucide-react'
import { Modal, Wordmark } from './common'
import { ChangelogLink } from './changelog'

const guides = {
  order: {
    title: 'Cara pesan',
    steps: [
      'Pilih lokasi, lalu buka lapak makanan atau jasa yang kamu inginkan.',
      'Pilih item dan jumlahnya. Masuk atau daftar sebagai pembeli, lalu aktifkan GPS. Untuk lapak terdaftar, jarak maksimal 30 km. Pilih layanan dan metode pembayaran.',
      'Untuk pesanan pertama di lapak itu, buka Pesanan dan kirim kode lewat WhatsApp dari nomor yang kamu daftarkan.',
    ],
    note: 'Bayar COD saat serah terima. Untuk QRIS atau transfer bank, bayar langsung ke lapak dan pilih Saya sudah bayar. Lapak memeriksa dana sebelum memproses pesanan.',
  },
  ranking: {
    title: 'Tentang peringkat',
    text: [
      'Jajanin mengurutkan lapak di wilayah dan kategori pilihanmu berdasarkan jumlah item terjual dalam 7 hari terakhir.',
      'Hanya pesanan lewat Jajanin yang selesai dan pembayarannya dikonfirmasi pelapak yang dihitung. Catatan manual dan pesanan dengan nomor WhatsApp lapak sendiri tidak ikut dihitung.',
      'Tiga porsi bakso dihitung sebagai tiga item terjual. Peringkat menjumlahkan penjualan semua menu atau layanan yang masih tersedia.',
      'Pro berarti paket berlangganan aktif, termasuk masa coba dan bonus. Paket tidak menambah peringkat atau nilai ulasan. Lencana verifikasi usaha memerlukan pemeriksaan terpisah oleh admin.',
    ],
  },
  shop: {
    title: 'Cara buka lapak',
    steps: [
      'Buka Jajanin Mitra dan pilih Daftar. Jika kamu sedang masuk sebagai pembeli, keluar dulu dari akun pembeli.',
      'Pilih jenis usaha dan wilayah. Isi nama lapak, alamat, titik lokasi, dan nomor WhatsApp yang boleh dilihat pelanggan.',
      'Buat nama pengguna dan kata sandi, lalu pilih Daftar lapak. Tambahkan menu atau layanan beserta foto, harga, dan deskripsi.',
    ],
  },
}

export function Guide({ topic, demo, close }) {
  const guide = guides[topic]
  return (
    <Modal title={guide.title} close={close}>
      <div className="stack">
        {guide.steps ? (
          <ol className="guideSteps stack">
            {guide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        ) : (
          guide.text.map((line) => <p key={line}>{line}</p>)
        )}
        {guide.note && <p className="notice">{guide.note}</p>}
        {topic === 'order' && demo && (
          <p>Simulasi lapak contoh juga memerlukan GPS dalam 30 km dari titik contoh di kota lapak.</p>
        )}
        {topic === 'ranking' && demo && (
          <p className="notice">Angka awal pada lapak contoh adalah data simulasi.</p>
        )}
        {topic === 'shop' && (
          <a className="primary" href="/mitra">
            Buka Jajanin Mitra <ArrowUpRight />
          </a>
        )}
      </div>
    </Modal>
  )
}

function backToTop() {
  document.querySelector('header .brand')?.focus({ preventScroll: true })
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.scrollTo({ top: 0, behavior: reduce ? 'instant' : 'smooth' })
}

export function BuyerFooter({ onGuide, support, go }) {
  return (
    <footer className="buyerFooter">
      <div className="container">
        <div className="footerMain">
          <div className="footerBrand">
            <Wordmark compact />
            <p>Temukan kuliner dan jasa dari UMKM di sekitarmu.</p>
          </div>
          <div className="footerLinks">
            <h2>Panduan</h2>
            <button onClick={() => onGuide('order')}>{guides.order.title}</button>
            <button onClick={() => onGuide('ranking')}>{guides.ranking.title}</button>
            <ChangelogLink go={go} footer />
            {support && <a href={'mailto:' + support}>Pengaduan · {support}</a>}
            <a
              href="https://www.kemendag.go.id/s/pengaduankemendag2026"
              rel="noreferrer"
              target="_blank"
            >
              Pengaduan Kemendag <ArrowUpRight size={15} />
            </a>
          </div>
          <div className="footerLinks">
            <h2>Untuk pelapak</h2>
            <button onClick={() => onGuide('shop')}>{guides.shop.title}</button>
            <a href="/mitra">
              Buka Jajanin Mitra <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </div>
          <img className="footerArt" src="/kampung.svg" width="300" height="144" alt="" />
        </div>
        <div className="footerBase spread">
          <span>&copy; {new Date().getFullYear()} Jajanin</span>
          <button onClick={backToTop}>
            Kembali ke atas <ArrowUp size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </footer>
  )
}
