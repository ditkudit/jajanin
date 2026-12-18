import React, { useState } from 'react'
import { PlayCircle, ChevronRight } from 'lucide-react'
import { Rating } from './reviews'

export function distanceTo(shop, position) {
  if (shop.lat == null || shop.lng == null) return Infinity
  const r = Math.PI / 180
  const h =
    Math.sin(((shop.lat - position.lat) * r) / 2) ** 2 +
    Math.cos(shop.lat * r) *
      Math.cos(position.lat * r) *
      Math.sin(((shop.lng - position.lng) * r) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
}
export function Featured({ shops, open, position }) {
  const entries = shops.filter((row) => row.shop.pro)
  if (!entries.length) return null
  // Rotate equal placements daily, independently of sales rankings.
  entries.sort((a, b) => a.shop.id.localeCompare(b.shop.id))
  const start = Math.floor(Date.now() / 86400000) % entries.length
  const shown = [...entries.slice(start), ...entries.slice(0, start)]
  if (position) shown.sort((a, b) => distanceTo(a.shop, position) - distanceTo(b.shop, position))
  return (
    <section className="featured">
      <div className="spread">
        <h3>Lapak pilihan di sekitarmu</h3>
        <small>Jajanin Pro</small>
      </div>
      <div className="featuredList">
        {shown.slice(0, 3).map(({ shop, items }) => (
          <button className="featuredTile" key={shop.id} onClick={() => open(shop)}>
            <img src={items[0].photo || '/icons/bento_box.webp'} alt="" />
            <span className="grow">
              <b>{shop.name}</b>
              <small>{shop.promo || shop.area}</small>
              <Rating shop={shop} />
            </span>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
    </section>
  )
}

export function Media({ item }) {
  const [view, set] = useState('')
  if (!item.gallery?.length && !item.video && !item.bundle) return null
  const video = item.video
  const src =
    video &&
    (video.includes('instagram.com/')
      ? 'https://www.instagram.com/reel/' + video.split('/reel/')[1].replace('/', '') + '/embed/'
      : 'https://www.tiktok.com/player/v1/' + video.split('/video/')[1].replace('/', ''))
  return (
    <div className="itemMedia">
      {item.bundle && (
        <p>
          <b>Isi paket</b> · {item.bundle}
        </p>
      )}
      <div className="row wrap">
        {item.gallery?.map((url, i) => (
          <button
            type="button"
            aria-label={'Foto ' + (i + 1) + ' ' + item.name}
            key={url}
            onClick={() => set(view === url ? '' : url)}
          >
            <img src={url} loading="lazy" alt="" />
          </button>
        ))}
        {video && (
          <button type="button" className="link" onClick={() => set(view === 'video' ? '' : 'video')}>
            <PlayCircle size={17} />
            Video
          </button>
        )}
      </div>
      {view === 'video' ? (
        <>
          <iframe
            title={item.name}
            src={src}
            loading="lazy"
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-presentation"
          />
          <a href={video} target="_blank" rel="noreferrer" className="link">
            Buka video asli
          </a>
        </>
      ) : (
        view && <img className="mediaZoom" src={view} alt={item.name} />
      )}
    </div>
  )
}
