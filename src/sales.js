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
  const year = type === 'Tahunan'
  if (year) anchor.setUTCMonth(0, 1)
  if (month) anchor.setUTCDate(1)
  if (week) anchor.setUTCDate(anchor.getUTCDate() - ((anchor.getUTCDay() + 6) % 7))
  const first = anchor.getTime()
  const shift = (n) =>
    year
      ? Date.UTC(anchor.getUTCFullYear() + n, 0, 1)
      : month
        ? Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + n, 1)
        : first + n * (week ? 7 : 1) * day
  const next = shift(1)
  const label = year
    ? String(anchor.getUTCFullYear())
    : month
      ? longMonth.format(first)
      : shortDate.format(first) + (week ? ' – ' + shortDate.format(next - day) : '')
  return {
    type,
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

// Keep the original order intact for receipts. A product view counts only its own lines.
export function itemSales(orders, id) {
  if (!id) return orders
  return orders.flatMap((order) => {
    const items = order.items.filter((item) => item.id === id)
    return items.length ? [{ ...order, items }] : []
  })
}

export function productTotals(orders, products) {
  const totals = new Map(products.map(({ id, name }) => [id, { id, name, units: 0, omzet: 0 }]))
  for (const { items } of orders) {
    for (const { id, name, qty, price } of items) {
      if (!totals.has(id)) totals.set(id, { id, name, units: 0, omzet: 0 })
      const product = totals.get(id)
      product.units += qty
      product.omzet += price * qty
    }
  }
  return Array.from(totals.values()).sort((a, b) => b.units - a.units || b.omzet - a.omzet)
}

const hours = 3600000
const dayNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

// start and end already include the shop's UTC offset, with end exclusive.
export function salesSeries(orders, { first, start, end, type }) {
  const hourly = type === 'Harian'
  const annual = type === 'Tahunan'
  const interval = hourly ? hours : day
  const base = Date.parse(first)
  const buckets = Array.from({ length: annual ? 12 : (end - start) / interval }, (_, i) => {
    const label = annual
      ? monthNames[i]
      : hourly
        ? String(i).padStart(2, '0')
        : type === 'Mingguan'
          ? dayNames[i]
          : String(i + 1)
    const title = annual
      ? label + ' ' + first.slice(0, 4)
      : hourly
        ? label + '.00 - ' + label + '.59'
        : dateLabel(isoDay(base + i * day))
    return { label, title, omzet: 0, units: 0, transactions: 0 }
  })
  for (const order of orders) {
    if (order.status !== 'Selesai' || order.finished < start || order.finished >= end) continue
    const elapsed = order.finished - start
    const index = annual ? new Date(base + elapsed).getUTCMonth() : Math.floor(elapsed / interval)
    const point = buckets[index]
    point.omzet += total(order.items)
    point.units += count(order)
    point.transactions++
  }
  return buckets
}

const count = (o) => o.items.reduce((n, i) => n + i.qty, 0)
export function salesInsights(rows, zone) {
  const hours = new Map(),
    buyers = new Map()
  let covered = 0,
    revenue = 0,
    cost = 0
  for (const row of rows) {
    const hour = localStamp(row.created, zone).slice(11, 13)
    hours.set(hour, (hours.get(hour) || 0) + 1)
    if (row.online && row.phone) {
      const previous = buyers.get(row.phone)
      buyers.set(row.phone, { name: previous?.name || row.name, orders: (previous?.orders || 0) + 1 })
    }
    const costs = JSON.parse(row.costs || '{}')
    for (const item of row.items) {
      if (!Object.hasOwn(costs, item.id)) continue
      revenue += item.price * item.qty
      covered += item.qty
      cost += costs[item.id] * item.qty
    }
  }
  return {
    covered,
    revenue,
    cost,
    profit: revenue - cost,
    peak: Array.from(hours).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0],
    loyal: Array.from(buyers.values())
      .filter((r) => r.orders >= 2)
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 3),
  }
}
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
