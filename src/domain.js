// Shared by the browser and the server so a bookmarked page also works after reload.
export const pages = {
  '/': { page: 'Jelajah', kind: 'Makanan' },
  '/makanan': { page: 'Jelajah', kind: 'Makanan' },
  '/jasa': { page: 'Jelajah', kind: 'Jasa' },
  '/favorit': { page: 'Favorit' },
  '/pesanan': { page: 'Pesanan' },
  '/akun': { page: 'Akun pembeli' },
  '/changelog': { page: 'Catatan rilis' },
  '/mitra': { page: 'Jajanin Mitra', tab: 'Pesanan' },
  '/mitra/laporan': { page: 'Jajanin Mitra', tab: 'Laporan' },
  '/mitra/chat': { page: 'Jajanin Mitra', tab: 'Chat masuk' },
  '/mitra/katalog': { page: 'Jajanin Mitra', tab: 'Katalog' },
  '/mitra/hpp': { page: 'Jajanin Mitra', tab: 'Jajanin Pro' },
  '/mitra/pro': { page: 'Jajanin Mitra', tab: 'Jajanin Pro' },
  '/mitra/pengaturan': { page: 'Jajanin Mitra', tab: 'Pengaturan' },
  '/mitra/tren': { page: 'Jajanin Mitra', tab: 'Tren lokal' },
  '/mitra/changelog': { page: 'Jajanin Mitra', tab: 'Catatan rilis' },
}
export const networks = {
  Instagram: 'https://www.instagram.com/',
  TikTok: 'https://www.tiktok.com/@',
  Facebook: 'https://www.facebook.com/',
}
export const proTerms = { trial: 14, monthly: 19000, halfYear: 99000, yearly: 150000, freeItems: 15 }
export const logoLimit = 1024 * 1024
export const ticketTopics = [
  'Peninjauan lapak',
  'Bug atau error',
  'Pembayaran & QRIS',
  'Pesanan & laporan',
  'Langganan Pro',
  'Akun & akses',
  'Kendala lainnya',
]
export const reportReasons = [
  'Barang atau jasa terlarang',
  'Izin atau sertifikat meragukan',
  'Penipuan atau peniruan lapak',
  'Informasi menyesatkan',
  'Lainnya',
]

export function pagePath(pathname) {
  const path = pathname.replace(/^\/lapak(?=\/|$)/, '/mitra').replace(/\/$/, '') || '/'
  return Object.hasOwn(pages, path) ? path : null
}

// A GPS refresh or a different catalog sort order doesn't change the purchase.
export function orderDetails(body, placing) {
  const items = body.items.map(({ id, price, qty }) => [id, price, qty])
  items.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return [
    items,
    body.note || '',
    ...(placing
      ? [body.shop, body.method, body.fulfillment, body.address || '']
      : [body.name, body.phone || '', body.channel, body.ref || '']),
  ]
}

// Only count online orders that still require action from the buyer or seller.
export function orderBlock(active, shop) {
  const shops = new Set(active.map((o) => o.shop))
  if (shops.has(shop)) return 'Masih ada pesanan aktif di lapak ini'
  if (shops.size >= 2) return 'Sudah ada pesanan aktif di dua lapak'
  return null
}

export const services = ['Cuci sepatu', 'Bengkel', 'Kebersihan', 'Laundry', 'Elektronik', 'Lainnya']
export const categories = ['Nasi', 'Mi & Bakso', 'Ayam', 'Camilan', 'Minuman', 'Manis', 'Lainnya']
export const cancelReasons = [
  'Salah pilih item atau jumlah',
  'Pesanan terbuat dua kali',
  'Jadwal saya berubah',
  'Lapak belum merespons',
  'Lainnya',
]
export function validCancelDetail(value) {
  return (
    typeof value === 'string' &&
    value.trim().length >= 5 &&
    value.length <= 200 &&
    !/[\p{Cc}\p{Cf}]/u.test(value) &&
    /\p{L}/u.test(value)
  )
}
export const price = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID')
export const total = (items) => items.reduce((sum, item) => sum + item.price * item.qty, 0)
// Only keep quantities that can still be ordered from this shop.
export function syncCart(cart, products) {
  if (!cart) return null
  const available = new Set(products.filter((p) => p.shop === cart.shop && p.available).map((p) => p.id))
  const entries = Object.entries(cart.qty).filter(([id, n]) => n > 0 && available.has(id))
  if (!entries.length) return null
  return entries.length === Object.keys(cart.qty).length
    ? cart
    : { ...cart, qty: Object.fromEntries(entries) }
}
export const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/\bmie\b/g, 'mi')
    .replace(/\b(geprek|goreng)nya\b/g, '$1')
    .replace(/[^\p{L}\d]+/gu, ' ')
    .trim()

export function calculate(recipe) {
  const batch =
    recipe.ingredients.reduce((sum, row) => sum + Number(row.cost), 0) +
    Number(recipe.operations) +
    Number(recipe.packaging)
  const portions = Math.max(1, Number(recipe.portions))
  const hpp = batch / portions
  // Keep the numerator and denominator integral until the final division.
  const suggested =
    Math.ceil((batch * 100) / (portions * (100 - Math.min(99, recipe.margin)) * 500)) * 500
  return { batch, hpp, suggested, profit: suggested - hpp }
}

const numbers = {
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
}
const quantity = '(\\d{1,3}|' + Object.keys(numbers).join('|') + ')'
const unit = '(?:porsi|bungkus|pcs|buah|biji|gelas|cup|kotak|paket|pack|x)'
const before = new RegExp('(?:^| )' + quantity + ' *(?:' + unit + ' *)?$')
const after = new RegExp('^ *(?:x *)?' + quantity + '(?= |$|' + unit + '\\b)(?: *' + unit + '\\b)?')

// Parse only against this shop's menu. A person confirms the proposed items before sale.
export function extract(text, products) {
  const name = text
    .match(
      /(?:\bnama(?:\s+pemesan)?\b|\batas nama\b|\ba\.?n\.?(?=\s|:))\s*[:=-]?\s*([\p{L}][\p{L} .'’-]{0,48})/iu,
    )?.[1]
    ?.split(/\b(?:pesan|pesen|mau|order|alamat|no|ambil|tolong|kirim)\b/i)[0]
    ?.trim()
  const phone = text.match(/(?:\+?62|0)8(?:[\d -]{7,16}\d)/)?.[0]?.replace(/\D/g, '') || ''
  const instructions = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) =>
      /^(?:alamat|pengiriman|lokasi|ambil|diambil|kirim|antar|waktu|jam|catatan|notes?|pesan tambahan|tolong|tanpa)\b/i.test(
        s,
      ),
    )
    .map((s) => s.replace(/^(?:catatan|notes?|pesan tambahan)\s*[:=-]\s*/i, ''))
  const note = (
    instructions.join(' · ') ||
    text.match(/(?:catatan|notes?|pesan tambahan)\s*[:=-]\s*([^\n]+)/i)?.[1]?.trim() ||
    ''
  ).slice(0, 700)
  const aliases = products
    .flatMap((p) => [p.name, ...(p.aliases || [])].map((a) => ({ id: p.id, alias: normalize(a) })))
    .filter((a) => a.alias)
    .sort((a, b) => b.alias.length - a.alias.length)
  const items = new Map()
  let needsReview = false
  const excluded =
    /\b(?:tanpa|batal(?:kan)?|tidak|jangan|gak|ga|nggak|ngga|enggak|gajadi|hapus|kecuali|skip)\b/
  const question =
    /\b(?:masih ada|ada stok|tersedia|berapa|apakah|kah|habis|ready|bisa pesan|bisa pesen)\b/
  for (const line of text.split(/[\n,;!]+|\.(?=\s|$)/)) {
    if (/^\s*(alamat|catatan|notes?|no\.? hp|telepon)\s*[:=-]/i.test(line)) continue
    const body = ' ' + normalize(line.replace(/(\d+)x\b/gi, '$1 x').replace(/\bx(\d+)/gi, 'x $1')) + ' '
    const matches = []
    for (const { id, alias } of aliases) {
      let i = -1
      while ((i = body.indexOf(' ' + alias + ' ', i + 1)) !== -1) {
        const end = i + 1 + alias.length
        if (!matches.some((m) => i < m.end && end > m.i)) matches.push({ i, end, id })
      }
    }
    matches.sort((a, b) => a.i - b.i)
    if (matches.length && (line.includes('?') || question.test(body))) {
      needsReview = true
      continue
    }
    let cursor = 0
    let skip = false
    for (let k = 0; k < matches.length; k++) {
      const { i, end, id } = matches[k]
      const lead = body.slice(cursor, i)
      const tail = body.slice(end, matches[k + 1]?.i)
      const prefix = lead.match(before)
      const suffix = tail.match(after)
      const value = prefix?.[1] || suffix?.[1] || 1
      cursor = end + (!prefix && suffix ? suffix[0].length : 0)
      if (/\b(?:tapi|pesan|pesen|tambah|mau|ganti)\b/.test(lead)) skip = false
      if (excluded.test(lead)) skip = true
      const withdrawn =
        /^\s*(?:nya\s+)?(?:batal(?:kan)?|gajadi|(?:tidak|gak|ga|nggak|ngga|enggak) (?:jadi|usah))\s*(?:ya|aja)?\s*$/.test(
          tail,
        ) && k === matches.length - 1
      if (skip || withdrawn) {
        needsReview = true
        items.delete(id)
        continue
      }
      const count = numbers[value] || Number(value)
      if (count > 0) items.set(id, Math.min(999, (items.get(id) || 0) + count))
    }
  }
  return {
    name: name || '',
    phone,
    note,
    items: [...items].map(([id, qty]) => ({ id, qty })),
    ...(needsReview ? { needsReview: true } : {}),
  }
}
