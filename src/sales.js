import { total } from './domain.js'

const day = 86400000
export const receiptNumber = (id) => 'JJ-' + id.replaceAll('-', '').slice(0, 12).toUpperCase()
// Indonesia uses three fixed offsets throughout the year.
export function shopZone(province) {
  if (/^(Papua|Maluku)/.test(province)) return { label: 'WIT', offset: 9 }
  if (/^(Bali|Nusa Tenggara|Sulawesi|Gorontalo|Kalimantan (Timur|Selatan|Utara))/.test(province))
    return { label: 'WITA', offset: 8 }
  return { label: 'WIB', offset: 7 }
}
export const localStamp = (ms, zone) => new Date(ms + zone.offset * 3600000).toISOString()
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10)
const shortDate = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const longMonth = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const dateLabel = (stamp) => shortDate.format(Date.parse(stamp.slice(0, 10)))

export function periodFor(date, type, zone) {
  const anchor = new Date(date + 'T00:00:00Z')
  const month = type === 'Bulanan'
  const week = type === 'Mingguan'
  if (month) anchor.setUTCDate(1)
  if (week) anchor.setUTCDate(anchor.getUTCDate() - ((anchor.getUTCDay() + 6) % 7))
  const first = anchor.getTime()
  const shift = (n) =>
    month
      ? Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + n, 1)
      : first + n * (week ? 7 : 1) * day
  const next = shift(1)
  const label = month
    ? longMonth.format(first)
    : shortDate.format(first) + (week ? ' – ' + shortDate.format(next - day) : '')
  return {
    label,
    first: isoDay(first),
    prev: isoDay(shift(-1)),
    next: isoDay(next),
    start: first - zone.offset * 3600000,
    end: next - zone.offset * 3600000,
  }
}

export function salesInPeriod(orders, { start, end }) {
  return orders
    .filter((o) => o.status === 'Selesai' && o.finished >= start && o.finished < end)
    .sort((a, b) => b.finished - a.finished)
}

const count = (o) => o.items.reduce((n, i) => n + i.qty, 0)
export function summary(orders) {
  const omzet = orders.reduce((n, o) => n + total(o.items), 0)
  return {
    omzet,
    average: orders.length ? omzet / orders.length : 0,
    units: orders.reduce((n, o) => n + count(o), 0),
  }
}

function csvCell(value) {
  if (typeof value === 'number') return String(value)
  const text = String(value)
    .replace(/[\x00-\x1f]+/g, ' ')
    .trim()
  const safe = /^[=+\-@＝＋－＠]/u.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function salesCsv(shop, orders, byItem) {
  const zone = shopZone(shop.province)
  const rows = [
    [
      'Lapak',
      'Jenis data',
      'ID transaksi',
      'Nomor struk',
      'Tanggal selesai',
      'Jam selesai',
      'Zona waktu',
      'Sumber',
      ...(byItem
        ? ['Produk / layanan', 'Jumlah', 'Harga satuan (Rp)', 'Subtotal (Rp)']
        : ['Rincian', 'Jumlah item', 'Total (Rp)']),
    ],
  ]
  for (const o of orders) {
    const stamp = localStamp(o.finished, zone)
    const fields = [
      shop.name,
      shop.example ? 'Simulasi' : 'Transaksi',
      o.id,
      receiptNumber(o.id),
      stamp.slice(0, 10),
      stamp.slice(11, 19),
      zone.label,
      o.channel,
    ]
    if (byItem) {
      for (const i of o.items) rows.push([...fields, i.name, i.qty, i.price, i.qty * i.price])
    } else {
      rows.push([
        ...fields,
        o.items.map((i) => i.qty + ' x ' + i.name).join(' | '),
        count(o),
        total(o.items),
      ])
    }
  }
  return '\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
