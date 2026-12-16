import test from 'node:test'
import assert from 'node:assert/strict'
import {
  shopZone,
  periodFor,
  salesInPeriod,
  salesCsv,
  summary,
  salesSeries,
  itemSales,
  productTotals,
} from '../src/sales.js'

const shop = { name: 'Kedai "Uji", Bali', province: 'Bali' }
const order = {
  status: 'Selesai',
  id: 'a',
  name: 'Rahasia',
  phone: '08123',
  note: 'catatan pribadi',
  channel: 'Instagram',
  finished: Date.parse('2026-01-31T16:00:00Z'),
  items: [
    { qty: 2, name: 'Mie, "goreng"', price: 9000 },
    { qty: 1, name: '\t=1+2', price: 3000 },
  ],
}

test('Laporan memakai batas kalender lokal dan waktu selesai, Senin sampai Minggu', () => {
  const wib = shopZone('Lampung'),
    wita = shopZone('Bali'),
    wit = shopZone('Papua Selatan')
  assert.equal(periodFor('2026-02-01', 'Harian', wit).start, Date.parse('2026-01-31T15:00:00Z'))
  assert.equal(periodFor('2026-02-01', 'Bulanan', wita).start, order.finished)
  assert.equal(periodFor('2026-02-01', 'Mingguan', wib).first, '2026-01-26')
  assert.equal(periodFor('2026-02-01', 'Mingguan', wib).next, '2026-02-02')
  assert.equal(periodFor('2024-02-29', 'Bulanan', wib).next, '2024-03-01')
  assert.equal(periodFor('2026-01-01', 'Bulanan', wib).prev, '2025-12-01')
  const period = periodFor('2026-02-01', 'Harian', wita)
  const orders = [
    order,
    { ...order, status: 'Batal' },
    { ...order, status: 'Diproses' },
    { ...order, finished: period.end },
    { ...order, finished: period.start - 1 },
  ]
  assert.deepEqual(salesInPeriod(orders, period), [order])
  assert.deepEqual(salesInPeriod([order], periodFor('2026-02-01', 'Harian', wib)), [])
  assert.deepEqual(summary([order]), { omzet: 21000, units: 3, average: 21000 })
  assert.equal(summary([]).average, 0)
})

test('CSV menjaga data pribadi, harga numerik, kutipan, batas baris dan teks mirip rumus', () => {
  const csv = salesCsv(shop, [order], false)
  assert.ok(csv.startsWith('\ufeff'))
  assert.ok(csv.includes('"Kedai ""Uji"", Bali"'))
  assert.ok(csv.includes('"2026-02-01","00:00:00","WITA"'))
  assert.ok(csv.endsWith(',3,21000\r\n'))
  assert.doesNotMatch(csv, /Rahasia|08123|catatan pribadi/)
  const detail = salesCsv(shop, [order], true)
  assert.ok(detail.includes('"Mie, ""goreng""",2,9000,18000\r\n'))
  assert.ok(detail.includes('"\'=1+2",1,3000,3000\r\n'))
  assert.equal(detail.trim().split('\r\n').length, 3)
})

test('Grafik tahunan mengikuti pergantian tahun lokal, rekap per produk memakai harga pesanan', () => {
  const zone = shopZone('Maluku')
  const year = periodFor('2024-07-18', 'Tahunan', zone)
  assert.equal(year.prev, '2023-01-01')
  assert.equal(year.next, '2025-01-01')
  assert.equal(year.start, Date.parse('2023-12-31T15:00Z'))
  assert.equal(year.end, Date.parse('2024-12-31T15:00Z'))
  const first = {
    ...order,
    finished: year.start,
    items: [
      { id: 'a', name: 'Mie', price: 9000, qty: 2 },
      { id: 'b', name: 'Teh', price: 3000, qty: 1 },
    ],
  }
  const last = {
    ...first,
    id: 'b',
    finished: year.end - 1,
    items: [{ id: 'a', name: 'Mi', price: 10000, qty: 1 }],
  }
  const sales = salesInPeriod(
    [first, last, { ...first, finished: year.end }, { ...first, status: 'Batal' }],
    year,
  )
  const totals = productTotals(sales, [
    { id: 'a', name: 'Mi baru' },
    { id: 'c', name: 'Belum terjual' },
  ])
  assert.deepEqual(
    totals.map((t) => [t.id, t.units, t.omzet]),
    [
      ['a', 3, 28000],
      ['b', 1, 3000],
      ['c', 0, 0],
    ],
  )
  const series = salesSeries(sales, year)
  assert.equal(series.length, 12)
  assert.equal(series[0].units, 3)
  assert.equal(series[1].omzet, 0)
  assert.equal(series[11].omzet, 10000)
  const filtered = itemSales(sales, 'a')
  assert.deepEqual(summary(filtered), { units: 3, omzet: 28000, average: 14000 })
  assert.equal(salesSeries(filtered, year)[0].omzet, 18000)
  assert.equal(salesSeries(filtered, year)[0].transactions, 1)
  assert.equal(salesCsv(shop, filtered, true).includes('Teh'), false)
  assert.equal(first.items.length, 2)
  assert.equal(summary(sales).omzet, 31000)
  assert.deepEqual(itemSales(sales, 'c'), [])
})

test('Grafik per jam dan hari konsisten di tanggal kabisat, Senin sampai Minggu', () => {
  const zone = shopZone('Lampung')
  const period = (type) => periodFor('2024-02-29', type, zone)
  const orders = [{ ...order, finished: Date.parse('2024-02-29T16:59:59Z') }]
  const byHour = salesSeries(orders, period('Harian'))
  assert.equal(byHour[23].units, 3)
  assert.equal(salesSeries(orders, period('Mingguan'))[3].omzet, 21000)
  const month = salesSeries(orders, period('Bulanan'))
  assert.equal(month.length, 29)
  assert.equal(month[28].transactions, 1)
})
