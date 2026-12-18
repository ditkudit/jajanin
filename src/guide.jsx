import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, ArrowLeft } from 'lucide-react'

const settings = '/mitra/pengaturan',
  reports = '/mitra/laporan'
const steps = [
  [
    settings,
    'paymentSettings',
    'Mulai dari pembayaran',
    'Di sini kamu bisa mengatur cara pembeli membayar dan menerima pesanan. COD selalu tersedia.',
    'Buka pembayaran',
  ],
  [
    settings,
    'qris',
    'Pasang QRIS lapak',
    'Gunakan QRIS resmi dari penyedia pembayaranmu. Unggah gambar, cek nama penerima, lalu simpan dengan kata sandi lapak. Panduan ini tidak mengubah apa pun.',
    'Lihat laporan',
  ],
  [
    reports,
    'period',
    'Pantau penjualan',
    'Pilih harian, mingguan, bulanan, atau tahunan. Gunakan panah untuk membandingkan periode dan filter item untuk melihat penjualan per produk.',
    'Lihat ekspor',
  ],
  [
    reports,
    'csv',
    'Unduh laporan CSV',
    'Setelah ada transaksi selesai dalam periode yang dipilih, tekan Ekspor CSV dan pilih jenis laporan. Untuk mencetak struk, buka transaksi di bawah grafik.',
    'Lihat bantuan',
  ],
  [
    settings,
    'support',
    'Butuh bantuan?',
    'Laporkan bug atau kendala lapak lewat tiket. Buka lagi menu ini untuk membaca jawaban admin. Kamu bisa mengulang panduan kapan saja di Pengaturan.',
    'Selesai',
  ],
]

export function MerchantGuide({ go, show, finish }) {
  const [step, setStep] = useState(0)
  const [path, target, title, body, next] = steps[step]
  function change(i) {
    show(null)
    if (i === steps.length) return finish()
    const [to, name] = steps[i]
    if (to !== path) go(to)
    if (name === 'qris') show({ type: 'paymentSettings' })
    setStep(i)
  }
  useEffect(() => {
    if (location.pathname !== settings) go(settings)
    const stop = () => {
      show(null)
      finish()
    }
    window.addEventListener('popstate', stop)
    return () => window.removeEventListener('popstate', stop)
  }, [])
  return createPortal(
    <Focus key={target} {...{ step, target, title, body, next, change }} />,
    document.body,
  )
}

function Focus({ step, target, title, body, next, change }) {
  const ref = useRef(),
    card = useRef(),
    ring = useRef()
  const [missing, missingTarget] = useState(false)
  const close = () => change(steps.length)
  useEffect(() => {
    let frame, el
    const dialog = ref.current
    const start = performance.now()
    function position() {
      if (!el) return
      const box = el.getBoundingClientRect()
      const left = Math.min(
        innerWidth - card.current.offsetWidth - 12,
        Math.max(12, box.left + box.width / 2 - card.current.offsetWidth / 2),
      )
      const height = card.current.scrollHeight
      const below = innerHeight - box.bottom,
        above = box.top
      const under = below >= height + 30 || below >= above
      const available = Math.max(95, (under ? below : above) - 30)
      card.current.style.maxHeight = available + 'px'
      const top = under ? box.bottom + 18 : Math.max(12, box.top - Math.min(height, available) - 18)
      Object.assign(card.current.style, { left: left + 'px', top: top + 'px' })
      Object.assign(ring.current.style, {
        left: box.left - 5 + 'px',
        top: box.top - 5 + 'px',
        width: box.width + 10 + 'px',
        height: box.height + 10 + 'px',
      })
    }
    function open() {
      el = document.querySelector('[data-guide="' + target + '"]')
      if (
        (!el ||
          el
            .closest('dialog')
            ?.getAnimations()
            .some((a) => a.playState === 'running')) &&
        performance.now() - start < 3000
      ) {
        frame = requestAnimationFrame(open)
        return
      }
      if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' })
      else missingTarget(true)
      dialog.showModal()
      position()
    }
    frame = requestAnimationFrame(open)
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    const observer = new ResizeObserver(position)
    observer.observe(card.current)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      observer.disconnect()
      dialog.close()
    }
  }, [])
  return (
    <dialog
      className="guide"
      ref={ref}
      aria-label="Panduan Mitra"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="guideRing" ref={ring} />
      <section className="guideCard stack" ref={card}>
        <div className="spread">
          <b>
            Langkah {step + 1} dari {steps.length}
          </b>
          <button className="link" onClick={close}>
            Tutup panduan
          </button>
        </div>
        <div>
          <h3>{title}</h3>
          <p>
            {missing
              ? 'Bagian ini belum termuat. Coba lagi nanti atau lanjut ke langkah berikutnya.'
              : body}
          </p>
        </div>
        <div className="spread">
          {step > 0 ? (
            <button className="link" onClick={() => change(step - 1)}>
              <ArrowLeft size={15} />
              Kembali
            </button>
          ) : (
            <span />
          )}
          <button className="primary" onClick={() => change(step + 1)}>
            {next}
            <ArrowRight size={16} />
          </button>
        </div>
      </section>
    </dialog>
  )
}
