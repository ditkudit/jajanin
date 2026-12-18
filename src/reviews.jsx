import React, { useEffect, useState } from 'react'
import { Star, ChevronDown, BadgeCheck, Users } from 'lucide-react'
import { api, Modal, useAction } from './common'
import './reviews.css'

const score = (n) => n.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
export function Rating({ shop }) {
  return shop.reviewCount ? (
    <span className="rating">
      <Star size={15} fill="currentColor" />
      <b>{score(shop.rating)}</b> ({shop.reviewCount})
    </span>
  ) : null
}
function Stars({ stars }) {
  return (
    <span className="reviewStars" aria-label={stars + ' dari 5 bintang'}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={15} fill="currentColor" className={n > stars ? 'faint' : ''} />
      ))}
    </span>
  )
}

export function StoreReviews({ shop }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(0)
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!open) return
    let current = true
    setFailed(false)
    setData(null)
    api('reviews?' + new URLSearchParams({ shop: shop.id, offset: page * 10 }))
      .then((result) => {
        if (current) setData(result)
      })
      .catch(() => {
        if (current) setFailed(true)
      })
    return () => {
      current = false
    }
  }, [shop.id, shop.reviewCount, open, page, retry])
  if (shop.example) return null
  const count = data?.counts.reduce((sum, n) => sum + n, 0) || 0
  return (
    <section className="shopReviews">
      <div className="row wrap">
        {shop.verified && (
          <span className="trustLabel">
            <BadgeCheck size={16} />
            Lapak terverifikasi
          </span>
        )}
        {shop.pioneer && (
          <span className="trustLabel">
            <Users size={16} />
            Pelopor Komunitas
          </span>
        )}
      </div>
      <button
        className="reviewToggle"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open)
          setPage(0)
        }}
      >
        <Star size={18} fill="currentColor" />
        {shop.reviewCount
          ? score(shop.rating) + ' · ' + shop.reviewCount + ' ulasan'
          : 'Belum ada ulasan'}
        <span>
          {open ? 'Ringkas' : 'Lihat ulasan'}
          <ChevronDown size={15} />
        </span>
      </button>
      {open && (
        <div className="reviewBox">
          {failed ? (
            <button className="link" onClick={() => setRetry(retry + 1)}>
              Ulasan belum dimuat. Coba lagi
            </button>
          ) : !data ? (
            <p>Memuat ulasan…</p>
          ) : !count ? (
            <p>Pembeli bisa memberi bintang dan menulis ulasan setelah pesanan selesai.</p>
          ) : (
            <>
              <div className="ratingBars">
                {[5, 4, 3, 2, 1].map((n) => (
                  <div key={n}>
                    {n}
                    <Star size={12} fill="currentColor" />
                    <meter min="0" max={count} value={data.counts[n - 1]} aria-label={n + ' bintang'} />
                    {data.counts[n - 1]}
                  </div>
                ))}
              </div>
              <div className="reviewScroll">
                {data.rows.map((r, i) => (
                  <article key={i}>
                    <div className="spread wrap">
                      <Stars stars={r.stars} />
                      <small>
                        {new Date(r.created).toLocaleDateString('id-ID', { dateStyle: 'medium' })}
                      </small>
                    </div>
                    {r.body && <p>{r.body}</p>}
                    <small>Pesanan selesai · Pembeli anonim</small>
                  </article>
                ))}
              </div>
              {count > 10 && (
                <div className="spread">
                  <button className="link" disabled={!page} onClick={() => setPage(page - 1)}>
                    Sebelumnya
                  </button>
                  <small>
                    {page + 1} / {Math.ceil(count / 10)}
                  </small>
                  <button
                    className="link"
                    disabled={(page + 1) * 10 >= count}
                    onClick={() => setPage(page + 1)}
                  >
                    Berikutnya
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  )
}

export function ReviewForm({ order, shop, close, done }) {
  const [stars, setStars] = useState(0)
  const [body, setBody] = useState('')
  const { busy, run, error } = useAction()
  const labels = [
    'Pilih 1 sampai 5 bintang',
    'Sangat mengecewakan',
    'Kurang memuaskan',
    'Cukup',
    'Puas',
    'Sangat puas',
  ]
  return (
    <Modal title="Nilai lapak" close={() => !busy && close()}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          run(async () => {
            await api('reviews', { order: order.id, stars, body })
            await done()
          })
        }}
      >
        <div className="rateHead">
          <h3>{shop.name}</h3>
          <p>{order.items.map((i) => i.name).join(', ')}</p>
          <div className="ratePicker" role="group" aria-label="Nilai lapak">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                type="button"
                key={n}
                aria-label={n + ' bintang'}
                aria-pressed={stars === n}
                onClick={() => setStars(n)}
              >
                <Star
                  size={34}
                  fill={n <= stars ? 'currentColor' : 'none'}
                  className={n <= stars ? '' : 'faint'}
                />
              </button>
            ))}
          </div>
          <b aria-live="polite">{labels[stars]}</b>
        </div>
        <label>
          Ulasan (opsional)
          <textarea
            rows={4}
            maxLength={500}
            placeholder={
              shop.kind === 'Jasa'
                ? 'Bagaimana hasil dan ketepatan waktunya?'
                : 'Bagaimana rasa dan pelayanannya?'
            }
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        <p className="fine">
          Ulasan tampil untuk umum tanpa nama. Hindari data pribadi. Setiap pesanan hanya bisa dinilai
          sekali.
        </p>
        {error}
        <button disabled={!stars || busy} className="primary">
          Kirim ulasan
        </button>
      </form>
    </Modal>
  )
}
