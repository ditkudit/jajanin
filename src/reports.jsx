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
import { Modal, api, useAction } from './common'
import { SalesChart, BestItems } from './sales-chart'
import { price, total } from './domain'
import {
  shopZone,
  periodFor,
  localStamp,
  dateLabel,
  salesInPeriod,
  productTotals,
  itemSales,
  summary,
  salesCsv,
  salesInsights,
  receiptNumber,
} from './sales'

function ExportOptions({ shop, rows, period, type, selected, close }) {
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
        ...(selected ? ['item-' + selected.id.slice(0, 8)] : []),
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
      {selected && <p className="notice">Hanya subtotal {selected.name} yang masuk CSV.</p>}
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

function Insights({ rows, zone, units, shop, period, selected }) {
  const { peak, loyal, covered, revenue, cost, profit } = salesInsights(rows, zone)
  const { busy, run, error } = useAction()
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    if (printing) {
      window.print()
      setPrinting(false)
    }
  }, [printing])
  const heading = [
    'Waktu selesai (' + zone.label + ')',
    'No. struk',
    'Sumber',
    'Item',
    'Jumlah',
    'Harga (Rp)',
    'Subtotal (Rp)',
    'HPP total (Rp)',
    'Laba (Rp)',
  ]
  const lines = () =>
    rows.flatMap((o) => {
      const stamp = localStamp(o.finished, zone).slice(0, 19).replace('T', ' ')
      const costs = JSON.parse(o.costs || '{}')
      return o.items.map((i) => {
        const amount = i.qty * i.price
        const hpp = Object.hasOwn(costs, i.id) ? costs[i.id] * i.qty : null
        return [
          stamp,
          receiptNumber(o.id),
          o.channel,
          i.name,
          i.qty,
          i.price,
          amount,
          hpp,
          hpp === null ? null : amount - hpp,
        ]
      })
    })
  async function download() {
    const { default: writeExcelFile } = await import('write-excel-file/universal-single-thread')
    const data = [
      heading.map((value) => ({ value, fontWeight: 'bold' })),
      ...lines().map((row) =>
        row.map((value) =>
          value === null ? null : { value, type: typeof value === 'number' ? Number : String },
        ),
      ),
    ]
    const blob = await writeExcelFile(data, {
      columns: [25, 22, 18, 38, 12, 18, 18, 20, 18].map((width) => ({ width })),
    }).toBlob()
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download =
      'Jajanin-' +
      period.type +
      '-' +
      period.first +
      (selected ? '-' + selected.id.slice(0, 8) : '') +
      '.xlsx'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  return (
    <section className="panel insightPanel">
      <div className="spread wrap">
        <h3>Analisis penjualan</h3>
        <div className="row">
          <button className="secondary small" disabled={busy} onClick={() => run(download)}>
            <Download />
            Excel
          </button>
          <button className="secondary small" onClick={() => setPrinting(true)}>
            <Printer />
            Cetak / PDF
          </button>
        </div>
      </div>
      {error}
      <div className="insights">
        <div>
          <p>Estimasi laba kotor</p>
          <strong>{covered ? price(profit) : 'HPP belum tersedia'}</strong>
          <small>
            {covered
              ? price(revenue) + ' omzet dikurangi ' + price(cost) + ' biaya.'
              : 'Hubungkan item di Jajanin Pro → Kalkulator HPP sebelum pesanan selesai.'}
          </small>
        </div>
        <div>
          <p>Jam teramai</p>
          <strong>
            {peak[0]}.00 – {peak[0]}.59 {zone.label}
          </strong>
          <small>{peak[1]} pesanan masuk</small>
        </div>
        <div>
          <p>Pembeli berulang</p>
          {loyal.length ? (
            loyal.map((b, i) => (
              <div key={i}>
                {b.name} · {b.orders}×
              </div>
            ))
          ) : (
            <small>Belum ada pembeli online yang kembali pada periode ini.</small>
          )}
        </div>
      </div>
      <p className="fine">
        HPP tersedia untuk {covered} dari {units} item terjual. Item tanpa HPP saat transaksi selesai
        tidak masuk hitungan laba.
      </p>
      {printing &&
        createPortal(
          <article className="printSlip printReport">
            <h1>{shop.name}</h1>
            <h2>
              {period.label} · {selected?.name || 'Semua item'}
            </h2>
            <p>
              {rows.length} transaksi · Omzet {price(summary(rows).omzet)} · Estimasi laba{' '}
              {covered ? price(profit) : '—'} ({covered}/{units} item dengan HPP)
            </p>
            <table>
              <thead>
                <tr>
                  {heading.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines().map((row, i) => (
                  <tr key={i}>
                    {row.map((v, j) => (
                      <td key={j}>{v?.toLocaleString('id-ID') ?? '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </article>,
          document.body,
        )}
    </section>
  )
}

// Local preview for demo shops. Use the same sample for each date across all four periods.
function sampleSales(products, period) {
  const rows = []
  const day = 86400000
  for (let date = period.start; date < period.end; date += day) {
    const index = Math.floor(date / day)
    for (let hour = 8; hour <= 20; hour++) {
      const value = Math.abs(Math.floor(Math.sin(index * 24 + hour) * 10000))
      if (value < 2000) continue
      const { id, name, price } = products[value % products.length]
      const qty = 1 + (Math.floor(value / 10) % 4)
      rows.push({
        status: 'Selesai',
        finished: date + hour * 3600000,
        items: [{ id, name, price, qty }],
      })
    }
  }
  return rows
}

export function Reports({ shop, orders, products, open, pro }) {
  const zone = shopZone(shop.province)
  const now = Date.now()
  const today = localStamp(now, zone).slice(0, 10)
  const [type, setType] = useState('Bulanan')
  const [date, setDate] = useState(today)
  const [previewDate, setPreviewDate] = useState('')
  const preview = !!(shop.example && products.length && previewDate)
  const yesterday = localStamp(now - 86400000, zone).slice(0, 10)
  const latest = preview ? yesterday : today
  const [page, setPage] = useState(0)
  const [item, setItem] = useState('')
  function chooseItem(id) {
    setItem(id)
    setPage(0)
  }
  const [exporting, setExporting] = useState(false)
  const period = periodFor(preview ? previewDate : date, type, zone)
  const sales = preview
    ? sampleSales(products, {
        start: period.start,
        end: Math.min(period.end, periodFor(today, 'Harian', zone).start),
      })
    : salesInPeriod(orders, period)
  const ranking = productTotals(sales, products)
  const selected = ranking.find((p) => p.id === item)
  const rows = itemSales(sales, item)
  const { omzet, average, units } = summary(rows)
  const pages = Math.ceil(rows.length / pageSize)
  const current = period.next > latest
  function choose(d) {
    if (!/^\d{4}-\d\d-\d\d$/.test(d) || d < '1900-01-01' || d > latest) return
    if (preview) setPreviewDate(d)
    else setDate(d)
    setPage(0)
  }
  return (
    <section className="reports">
      <div className="spread wrap heading">
        <h2>{preview ? 'Contoh grafik' : 'Laporan transaksi'}</h2>
        {preview ? (
          <button
            className="secondary"
            onClick={() => {
              setPreviewDate('')
              chooseItem('')
            }}
          >
            Tutup contoh
          </button>
        ) : (
          <button
            className="primary"
            data-guide="csv"
            disabled={!rows.length}
            onClick={() => setExporting(true)}
          >
            <Download />
            Ekspor CSV
          </button>
        )}
      </div>
      {!!shop.example && !!products.length && (
        <div className="spread wrap notice sampleNotice">
          {preview ? (
            <span>Data fiktif untuk mencoba grafik. Angka ini tidak disimpan atau diekspor.</span>
          ) : (
            <>
              <span>Ingin mencoba grafik dengan data fiktif?</span>
              <button
                className="link"
                onClick={() => {
                  setPreviewDate(Number(today.slice(0, 4)) - 1 + '-12-31')
                  chooseItem('')
                }}
              >
                Lihat contoh grafik
              </button>
            </>
          )}
        </div>
      )}
      <div className="reportFilters spread wrap">
        <div className="periodToggle" data-guide="period" role="group" aria-label="Periode laporan">
          {['Harian', 'Mingguan', 'Bulanan', 'Tahunan'].map((t) => (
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
              value={preview ? previewDate : date}
              min="1900-01-01"
              max={latest}
              onChange={(e) => choose(e.target.value)}
              onClick={(e) => e.currentTarget.showPicker?.()}
            />
          </label>
          <button
            aria-label="Periode berikutnya"
            disabled={current}
            onClick={() =>
              choose(period.next === periodFor(latest, type, zone).first ? latest : period.next)
            }
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      {selected && (
        <div className="selectedProduct spread wrap">
          <b>{selected.name}</b>
          <button className="link" onClick={() => chooseItem('')}>
            Tampilkan semua item
          </button>
        </div>
      )}
      <div className="reportSummary">
        <div>
          <p>Omzet</p>
          <strong>{price(omzet)}</strong>
        </div>
        <div>
          <p>Transaksi</p>
          <strong>{rows.length.toLocaleString('id-ID')}</strong>
        </div>
        <div>
          <p>Item terjual</p>
          <strong>{units.toLocaleString('id-ID')}</strong>
        </div>
        <div>
          <p>Rata-rata per transaksi</p>
          <strong>{price(average)}</strong>
        </div>
      </div>
      <div className="spread wrap reportNote">
        <p>
          {!!shop.example && 'Simulasi · '}Berdasarkan waktu pesanan selesai ({zone.label})
          {type === 'Mingguan' ? ' · Senin–Minggu' : ''}.
        </p>
        {!current && (
          <button className="link" onClick={() => choose(latest)}>
            {preview ? 'Ke contoh terbaru' : 'Kembali ke periode ini'}
          </button>
        )}
      </div>
      {pro && !!rows.length && <Insights {...{ rows, zone, units, shop, period, selected }} />}
      <div className="analytics">
        <SalesChart {...{ rows, period, item, chooseItem }} products={ranking} />
        <BestItems products={ranking} chooseItem={chooseItem} selected={item} />
      </div>
      {!preview && rows.length > 0 && (
        <div className="salesList panel">
          <h3>Rincian transaksi</h3>
          {selected && (
            <p>Subtotal hanya mencakup item terpilih. Struk tetap mencakup seluruh pesanan.</p>
          )}
          <div className="saleRow saleHead">
            <span>Waktu selesai</span>
            <span>Pesanan</span>
            <span>Sumber</span>
            <span>{item ? 'Subtotal' : 'Total'}</span>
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
      )}
      {!preview && exporting && (
        <ExportOptions {...{ shop, rows, period, type, selected }} close={() => setExporting(false)} />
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

function Slip({ order, currentLogo }) {
  const { shop } = order
  const zone = shopZone(shop.province)
  const stamp = localStamp(order.finished, zone)
  return (
    <article className="slip">
      {!!shop.example && <div className="demoMark">SIMULASI · TIDAK BERLAKU UNTUK KLAIM</div>}
      {(shop.logo || currentLogo) && (
        <img className="receiptLogo" alt="Logo lapak" src={shop.logo || currentLogo} />
      )}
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
        {order.method && (
          <div>
            Pembayaran · {order.method === 'Bank' ? 'Transfer bank' : order.method} · Dikonfirmasi lapak
          </div>
        )}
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

export function Receipt({ id, close, currentLogo }) {
  const [addLogo, setAddLogo] = useState(false)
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
          {currentLogo && !order.shop.logo && (
            <label className="row">
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                checked={addLogo}
                onChange={(e) => setAddLogo(e.target.checked)}
              />
              Pakai logo sekarang untuk cetak ulang
            </label>
          )}
          <Slip order={order} currentLogo={addLogo && currentLogo} />
          {order.shop.pro && (
            <a
              className="secondary"
              target="_blank"
              rel="noreferrer"
              href={
                'https://wa.me/?text=' +
                encodeURIComponent(
                  [
                    order.shop.name + ' · ' + receiptNumber(order.id),
                    dateLabel(localStamp(order.finished, shopZone(order.shop.province))),
                    ...order.items.map((i) => i.qty + ' × ' + i.name + ' · ' + price(i.qty * i.price)),
                    'Total ' + price(total(order.items)),
                    'Selesai · Jajanin',
                  ].join('\n'),
                )
              }
            >
              Bagikan struk via WhatsApp
            </a>
          )}
          <button className="primary" onClick={() => window.print()}>
            <Printer />
            Cetak atau simpan PDF
          </button>
          {createPortal(
            <div className="printSlip" aria-hidden="true">
              <Slip order={order} currentLogo={addLogo && currentLogo} />
            </div>,
            document.body,
          )}
        </div>
      )}
    </Modal>
  )
}
