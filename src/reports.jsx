import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  ReceiptText,
  ListOrdered,
  Table2,
} from 'lucide-react'
import { Modal, Empty, api } from './common'
import { price, total } from './domain'
import {
  shopZone,
  periodFor,
  localStamp,
  dateLabel,
  salesInPeriod,
  summary,
  salesCsv,
  receiptNumber,
} from './sales'

function ExportOptions({ shop, rows, period, type, close }) {
  function download(byItem) {
    const data = salesCsv(shop, rows, byItem)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }))
    const name =
      shop.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'lapak'
    link.download =
      [
        shop.example ? 'demo' : 'jajanin',
        name,
        byItem ? 'produk' : 'transaksi',
        type.toLowerCase(),
        period.first,
      ].join('-') + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    close()
  }
  return (
    <Modal title="Ekspor CSV" close={close}>
      <p>
        {period.label} · {rows.length} transaksi selesai
      </p>
      {[
        [Table2, 'Per transaksi', 'Satu baris per pesanan, termasuk rincian dan total.'],
        [
          ListOrdered,
          'Per produk',
          'Jumlah terjual, harga satuan, dan subtotal tiap produk atau layanan.',
        ],
      ].map(([Icon, name, hint], i) => (
        <button key={name} className="choice exportChoice" onClick={() => download(!!i)}>
          <Icon />
          <span>
            {name}
            <small>{hint}</small>
          </span>
          <Download />
        </button>
      ))}
      <p className="fine top">Nama, nomor telepon, dan catatan pembeli tidak disertakan.</p>
    </Modal>
  )
}

const pageSize = 20
export function Reports({ shop, orders, open }) {
  const zone = shopZone(shop.province)
  const today = localStamp(Date.now(), zone).slice(0, 10)
  const [type, setType] = useState('Bulanan')
  const [date, setDate] = useState(today)
  const [page, setPage] = useState(0)
  const [exporting, setExporting] = useState(false)
  const period = periodFor(date, type, zone)
  const rows = salesInPeriod(orders, period)
  const { omzet, average, units } = summary(rows)
  const pages = Math.ceil(rows.length / pageSize)
  const current = period.next > today
  function choose(d) {
    if (!/^\d{4}-\d\d-\d\d$/.test(d) || d < '1900-01-01' || d > today) return
    setDate(d)
    setPage(0)
  }
  return (
    <section className="reports">
      <div className="spread wrap heading">
        <h2>Laporan transaksi</h2>
        <button className="primary" disabled={!rows.length} onClick={() => setExporting(true)}>
          <Download />
          Ekspor CSV
        </button>
      </div>
      <div className="reportFilters spread wrap">
        <div className="periodToggle" role="group" aria-label="Periode laporan">
          {['Harian', 'Mingguan', 'Bulanan'].map((t) => (
            <button
              key={t}
              aria-pressed={t === type}
              onClick={() => {
                setType(t)
                setPage(0)
              }}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="dateNav">
          <button
            aria-label="Periode sebelumnya"
            disabled={period.prev < '1900-01-01'}
            onClick={() => choose(period.prev)}
          >
            <ChevronLeft />
          </button>
          <label>
            <CalendarDays size={17} />
            {period.label}
            <input
              aria-label="Pilih tanggal laporan"
              type="date"
              value={date}
              min="1900-01-01"
              max={today}
              onChange={(e) => choose(e.target.value)}
              onClick={(e) => e.currentTarget.showPicker?.()}
            />
          </label>
          <button
            aria-label="Periode berikutnya"
            disabled={current}
            onClick={() =>
              choose(period.next === periodFor(today, type, zone).first ? today : period.next)
            }
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="reportSummary">
        <div>
          <p>Omzet</p>
          <strong>{price(omzet)}</strong>
        </div>
        <div>
          <p>Transaksi</p>
          <strong>{rows.length}</strong>
        </div>
        <div>
          <p>Item terjual</p>
          <strong>{units}</strong>
        </div>
        <div>
          <p>Rata-rata transaksi</p>
          <strong>{price(average)}</strong>
        </div>
      </div>
      <div className="spread wrap reportNote">
        <p>
          {!!shop.example && 'Simulasi · '}Berdasarkan waktu pesanan selesai ({zone.label})
          {type === 'Mingguan' ? ' · Senin–Minggu' : ''}.
        </p>
        {!current && (
          <button className="link" onClick={() => choose(today)}>
            Kembali ke periode ini
          </button>
        )}
      </div>
      {rows.length ? (
        <div className="salesList">
          <div className="saleRow saleHead">
            <span>Waktu selesai</span>
            <span>Pesanan</span>
            <span>Sumber</span>
            <span>Total</span>
            <span>Struk</span>
          </div>
          {rows.slice(page * pageSize, (page + 1) * pageSize).map((o) => {
            const stamp = localStamp(o.finished, zone)
            return (
              <article key={o.id} className="saleRow">
                <div className="saleDate">
                  {dateLabel(stamp)} · {stamp.slice(11, 16)}
                </div>
                <div className="saleItems">
                  <b>#{o.id.slice(0, 6).toUpperCase()}</b>
                  <p>{o.items.map((i) => i.qty + ' × ' + i.name).join(', ')}</p>
                </div>
                <span className="saleChannel">{o.channel}</span>
                <strong>{price(total(o.items))}</strong>
                <ReceiptButton open={() => open(o.id)} />
              </article>
            )
          })}
          {pages > 1 && (
            <div className="spread top">
              <button className="link" disabled={!page} onClick={() => setPage(page - 1)}>
                Sebelumnya
              </button>
              <p>
                {page + 1} / {pages}
              </p>
              <button className="link" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
                Berikutnya
              </button>
            </div>
          )}
        </div>
      ) : (
        <Empty
          Icon={ReceiptText}
          title="Belum ada transaksi selesai"
          text="Pilih periode lain atau selesaikan pesanan di tab Pesanan."
        />
      )}
      {exporting && (
        <ExportOptions {...{ shop, rows, period, type }} close={() => setExporting(false)} />
      )}
    </section>
  )
}

export function ReceiptButton({ open }) {
  return (
    <button className="secondary small" onClick={open}>
      <ReceiptText />
      Struk
    </button>
  )
}

function Slip({ order }) {
  const { shop } = order
  const zone = shopZone(shop.province)
  const stamp = localStamp(order.finished, zone)
  return (
    <article className="slip">
      {!!shop.example && <div className="demoMark">SIMULASI · TIDAK BERLAKU UNTUK KLAIM</div>}
      <h2>{shop.name}</h2>
      <p>{[shop.address, shop.area, shop.city, shop.province].filter(Boolean).join(', ')}</p>
      {shop.phone && <p>WhatsApp +{shop.phone}</p>}
      <div className="slipMeta">
        <b>Struk transaksi · Selesai</b>
        <div>No. {receiptNumber(order.id)}</div>
        <div>
          {dateLabel(stamp)} · {stamp.slice(11, 19)} {zone.label} · {order.channel}
        </div>
        <div>Pembeli · {order.name}</div>
      </div>
      {order.items.map((i) => (
        <div className="spread slipLine" key={i.id}>
          <div>
            {i.name}
            <p>
              {i.qty} × {price(i.price)}
            </p>
          </div>
          <b>{price(i.price * i.qty)}</b>
        </div>
      ))}
      <div className="spread slipTotal">
        <b>Total</b>
        <b>{price(total(order.items))}</b>
      </div>
      <p>
        Dicatat melalui Jajanin. Pembayaran dilakukan di luar aplikasi dan tidak diverifikasi oleh
        Jajanin.
      </p>
    </article>
  )
}

export function Receipt({ id, close }) {
  const [order, setOrder] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api('receipt?id=' + encodeURIComponent(id))
      .then((v) => {
        if (active) setOrder(v)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [id])
  return (
    <Modal title="Struk transaksi" close={close}>
      {error ? (
        <p role="alert">{error}</p>
      ) : !order ? (
        <p>Memuat struk…</p>
      ) : (
        <div className="stack">
          <Slip order={order} />
          <button className="primary" onClick={() => window.print()}>
            <Printer />
            Cetak atau simpan PDF
          </button>
          {createPortal(
            <div className="printSlip" aria-hidden="true">
              <Slip order={order} />
            </div>,
            document.body,
          )}
        </div>
      )}
    </Modal>
  )
}
