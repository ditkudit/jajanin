import test from 'node:test'
import assert from 'node:assert/strict'
import { shopZone, periodFor, salesInPeriod, salesCsv, summary } from '../src/sales.js'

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
