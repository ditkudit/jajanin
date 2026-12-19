import React from 'react'
import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronRight, History, Wrench, Plus } from 'lucide-react'
import { version } from '../package.json'
import './changelog.css'

const releaseDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })
const releases = [
  {
    version: '0.6.1',
    date: '2026-12-19',
    buyer: {
      title: 'Penelusuran tiket pembeli',
      improved: [
        'Saat memeriksa laporanmu, tim bantuan bisa membuka status lapak dari tiket tanpa memuat ulang halaman.',
      ],
    },
    seller: {
      title: 'Pemeriksaan lapak dari tiket',
      fixed: [
        'Halaman admin tidak lagi berkedip saat tim bantuan berpindah dari daftar tiket ke detail lapak. Filter status tiket tetap terpilih saat kembali.',
      ],
    },
  },
  {
    version: '0.6.0',
    date: '2026-12-19',
    buyer: {
      title: 'Akses bantuan lebih terbatas',
      improved: [
        'Hanya petugas yang diberi izin yang bisa membaca atau menjawab tiket pembeli. Pencatatan pengembalian dana memerlukan izin tambahan.',
      ],
    },
    seller: {
      title: 'Pengelolaan lapak oleh tim bantuan',
      improved: [
        'Izin menjawab tiket, menangguhkan lapak, dan mencabut langganan Pro kini diatur terpisah. Kamu tetap bisa menghubungi tim lewat Pengaturan → Bantuan & tiket.',
      ],
    },
  },
  {
    version: '0.5.0',
    date: '2026-12-19',
    buyer: {
      title: 'Pesanan tetap bisa ditelusuri',
      added: [
        'Hubungi admin dari pesanan aktif saat lapak tidak tersedia. Nomor pesanan otomatis disertakan di tiket.',
      ],
      improved: [
        'Peringkat kini menghitung item dari pesanan Jajanin yang selesai dan pembayarannya dikonfirmasi pelapak. Catatan kasir dan pesanan dengan nomor lapak sendiri tidak ikut dihitung.',
      ],
      fixed: [
        'Nama lapak dan kode konfirmasi tetap terlihat saat lapak ditangguhkan. Tujuan pembayaran disembunyikan. Kamu tetap bisa melaporkan transfer yang sudah dilakukan.',
        'Saat katalog diperbarui, item yang habis keluar dari keranjang. Jumlah item lain tetap sama.',
      ],
    },
    seller: {
      title: 'Stok dan pencatatan lebih akurat',
      added: [
        'Pesanan bermasalah bisa ditelusuri lewat tiket pembeli. Kedua pihak mendapat notifikasi saat admin mencatat pengembalian dana.',
      ],
      improved: [
        'Tren lokal memakai pesanan Jajanin yang selesai dan pembayarannya dikonfirmasi. Penjualan manual tetap masuk laporan dan omzet pribadi.',
      ],
      fixed: [
        'Saat dua kasir menandai item yang sama sebagai habis, stok tetap habis.',
        'Draf chat menandai pertanyaan dan pembatalan agar kamu bisa memeriksa ulang item yang dipilih.',
        'Kalkulator HPP membulatkan saran harga dengan tepat. HPP Rp700 dengan margin 30% menghasilkan saran Rp1.000.',
      ],
    },
  },
  {
    version: '0.4.0',
    date: '2026-12-18',
    buyer: {
      title: 'Profil dan pelaporan lapak',
      added: [
        'Buka media sosial lapak, cek status izin usaha dan pantau jawaban admin lewat Tiket laporan saya.',
      ],
      fixed: ['Batas jarak 30 km juga berlaku saat mencoba pesanan simulasi.'],
    },
    seller: {
      title: 'Pengaturan lapak dan bantuan',
      added: [
        'Atur pembayaran, layanan, media sosial dan QR lapak dari Pengaturan. Tersedia panduan awal, tiket bantuan, Tren lokal dan pilihan paket Pro.',
      ],
      improved: ['Portal Mitra tetap terbuka selama kamu masuk sebagai pelapak.'],
    },
  },
  {
    version: '0.3.0',
    date: '2026-12-18',
    buyer: {
      title: 'Ulasan dan pencarian',
      added: [
        'Beri bintang dan tulis ulasan setelah pesanan selesai. Cari menu atau jasa sesuai rentang harga.',
      ],
      fixed: ['Membuka lapak tidak lagi otomatis memilih item pertama. Favorit mengikuti akun pembeli.'],
    },
    seller: {
      title: 'Jajanin Pro dan ulasan',
      added: [
        'Coba Pro, gunakan kalkulator HPP dan bagikan kode referral. Lihat ulasan pembeli dan pasang logo lapak pada struk.',
      ],
    },
  },
  {
    version: '0.2.0',
    date: '2026-12-16',
    buyer: {
      title: 'Pembayaran dan status pesanan',
      added: [
        'Cek jarak lewat GPS, pilih COD, QRIS atau transfer bank sesuai pilihan lapak, lalu ikuti status pesanan lewat chat dan notifikasi.',
      ],
      fixed: ['Mengirim ulang pesanan yang sama tidak membuat nomor transaksi baru.'],
    },
    seller: {
      title: 'Portal Mitra dan grafik penjualan',
      added: [
        'Kelola pesanan di portal terpisah, periksa pembayaran dan baca grafik penjualan per item. Chat dan notifikasi membantu memantau pesanan masuk.',
      ],
      fixed: ['Pengiriman ulang formulir yang sama memakai nomor transaksi yang sudah tercatat.'],
    },
  },
  {
    version: '0.1.0',
    date: '2026-12-15',
    buyer: {
      title: 'Jelajah UMKM di kotamu',
      added: [
        'Pilih makanan atau jasa, cari lapak berdasarkan kota, lalu buka alamat atau hubungi pelapak lewat WhatsApp.',
      ],
    },
    seller: {
      title: 'Katalog dan pencatatan penjualan',
      added: [
        'Buka lapak, kelola menu atau jasa, catat pesanan dari chat, unduh laporan CSV dan cetak struk.',
      ],
    },
  },
]

export function ChangelogLink({ go, seller = false, footer = false }) {
  return (
    <button
      className={footer ? undefined : seller ? 'secondary' : 'choice'}
      onClick={() => go(seller ? '/mitra/changelog' : '/changelog')}
    >
      {!footer && <History size={17} aria-hidden="true" />} Changelog · v{version}{' '}
      {!footer && <ChevronRight size={16} aria-hidden="true" />}
    </button>
  )
}

const sections = [
  ['added', 'Fitur baru', Plus],
  ['improved', 'Peningkatan', ArrowUpRight],
  ['fixed', 'Perbaikan bug', Wrench],
]

export function Changelog({ go, seller = false, buyer }) {
  return (
    <section className="releasePage">
      <button
        className="releaseBack"
        onClick={() => go(seller ? '/mitra/pengaturan' : buyer ? '/akun' : '/')}
      >
        <ArrowLeft size={16} />
        {seller ? 'Pengaturan' : buyer ? 'Akun pembeli' : 'Jelajah'}
      </button>
      <h1>Catatan rilis</h1>
      <p>{seller ? 'Jajanin Mitra' : 'Jajanin untuk pembeli'} · Riwayat pembaruan</p>
      {releases.map((release, index) => {
        const info = release[seller ? 'seller' : 'buyer']
        return (
          <details className="releaseNote" key={release.version} open={index === 0}>
            <summary>
              <span className="releaseMeta">
                <strong>v{release.version}</strong>
                {index === 0 && <span>Terbaru</span>}
                <time dateTime={release.date}>{releaseDate.format(new Date(release.date))}</time>
              </span>
              <span className="releaseTitle">{info.title}</span>
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <div className="releaseBody">
              {sections.map(
                ([key, label, Icon]) =>
                  info[key] && (
                    <div key={key}>
                      <h2>
                        <Icon size={16} aria-hidden="true" />
                        {label}
                      </h2>
                      <ul>
                        {info[key].map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  ),
              )}
            </div>
          </details>
        )
      })}
      <p className="releaseFoot">
        Versi v0.1.0 hingga v0.4.0 dikelompokkan dari riwayat pengembangan sebelum penomoran resmi
        dimulai.
      </p>
    </section>
  )
}
