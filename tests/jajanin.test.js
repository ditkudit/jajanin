import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { seedOperator, authenticatorCode } from './operator.mjs'
import { promoteFirst, accessFor } from '../server/admin-users.js'
import { totp } from '../server/admin-auth.js'
import { createHmac } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { meters, submission } from '../server/checkout.js'
import { limiter } from '../server/market.js'
import { openSQLite, sqliteQueries } from '../server/database.js'
import { notify } from '../server/notifications.js'
import { ingest } from '../server/webhook.js'
import { calculate, extract, syncCart } from '../src/domain.js'
import pkg from '../package.json' with { type: 'json' }
import { testApp } from './database.mjs'
import { salesInsights, shopZone } from '../src/sales.js'
import { risk, deadlineFrom } from '../server/safety.js'

const menu = [
  { id: 'a', name: 'Mie Ayam Bakso', aliases: ['mie ayam'] },
  { id: 'b', name: 'Bakso' },
  { id: 'c', name: 'Es Teh Manis', aliases: ['es teh'] },
]
const recipe = {
  name: 'Rahasia',
  portions: 10,
  packaging: 5000,
  operations: 5000,
  margin: 30,
  ingredients: [{ label: 'Bahan', cost: 30000 }],
}

test('Ekstraksi chat, nama, telepon, catatan dan nama menu terpanjang', () => {
  const actual = extract(
    'Nama: Dina\nKak mau dua mi ayam bakso, es teh 3 gelas\n0812 3456 7890\nCatatan: pisah es teh',
    menu,
  )
  assert.deepEqual(actual, {
    name: 'Dina',
    phone: '081234567890',
    note: 'pisah es teh',
    items: [
      { id: 'a', qty: 2 },
      { id: 'c', qty: 3 },
    ],
  })
  assert.deepEqual(extract('pesan 2x mie ayam dan 1 bakso, tambah 3 mie ayam', menu).items, [
    { id: 'a', qty: 5 },
    { id: 'b', qty: 1 },
  ])
  assert.equal(extract('jam buka?', menu).items.length, 0)
  assert.equal(
    extract('pesan bakso\nAlamat: Jl. Merdeka 2\nKirim jam 12\nCatatan: tanpa sambal', menu).note,
    'Alamat: Jl. Merdeka 2 · Kirim jam 12 · tanpa sambal',
  )
})

test('Draf tidak memilih menu yang dibatalkan, dikecualikan atau ditanyakan', () => {
  const list = [...menu, { id: 'd', name: 'Ayam Geprek' }]
  for (const text of [
    '2 ayam geprek, batal es teh',
    '2 ayam geprek tanpa es teh',
    '2 ayam geprek, es teh nggak jadi',
    '2 ayam geprek, jangan pakai es teh',
    'es teh 1, 2 ayam geprek, es teh batal',
  ]) {
    const draft = extract(text, list)
    assert.equal(draft.needsReview, true)
    assert.deepEqual(draft.items, [{ id: 'd', qty: 2 }], text)
  }
  for (const text of ['Kak, es teh masih ada?', 'ada es teh?', 'es teh ready', 'berapa harga es teh'])
    assert.deepEqual(extract(text, list).items, [])
  assert.deepEqual(extract('Kak pesan 2 ayam geprek dan 3 es teh ya', list).items, [
    { id: 'd', qty: 2 },
    { id: 'c', qty: 3 },
  ])
  assert.deepEqual(extract('2 ayam geprek. Es teh masih ada?', list).items, [{ id: 'd', qty: 2 }])
  assert.deepEqual(extract('1 bakso\nNo. HP: 081234567890', list).items, [{ id: 'b', qty: 1 }])
})

test('Keranjang mempertahankan jumlah dari lapak yang sama dan kosong bila semua habis', () => {
  const cart = { shop: 's', qty: { a: 2, b: 1 } }
  const a = { id: 'a', available: 1, shop: 's' },
    b = { ...a, id: 'b' }
  assert.equal(syncCart(cart, [a, b]), cart)
  assert.deepEqual(syncCart(cart, [a, { ...b, available: 0 }]).qty, { a: 2 })
  assert.equal(syncCart(cart, [{ ...a, shop: 'lain' }]), null)
  assert.equal(syncCart(cart, []), null)
})

test('HPP per porsi, margin dan pembulatan harga', () => {
  assert.deepEqual(calculate(recipe), { batch: 40000, hpp: 4000, suggested: 6000, profit: 2000 })
  const suggest = (cost, margin) =>
    calculate({ portions: 1, ingredients: [{ cost }], packaging: 0, operations: 0, margin }).suggested
  assert.deepEqual(
    [699, 700, 701].map((cost) => suggest(cost, 30)),
    [1000, 1000, 1500],
  )
  for (let cost = 500; cost <= 30000; cost += 100)
    for (let margin = 10; margin <= 90; margin += 5) {
      const price = suggest(cost, margin)
      assert.equal(price % 500, 0)
      assert.ok(price * (100 - margin) >= cost * 100)
      assert.ok((price - 500) * (100 - margin) < cost * 100)
    }
})

async function* events(response) {
  let buffer = ''
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (line.startsWith('data: ')) yield JSON.parse(line.slice(6))
    }
  }
}

async function setup(t, env = {}, initialize) {
  const handle = await testApp(env, initialize)
  const server = createServer(handle)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    handle.stopStreams()
    await new Promise((resolve) => server.close(resolve))
    await handle.close()
  })
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/'
  return () => {
    let cookie = ''
    return async (path, body, code = 200, headers = {}) => {
      const res = await fetch(endpoint + path, {
        signal: path === 'chat/events' ? AbortSignal.timeout(10000) : undefined,
        headers: { cookie, 'Content-Type': 'application/json', ...headers },
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
      })
      if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
      if (res.status === 429) assert.ok(Number(res.headers.get('retry-after')) > 0)
      if (path === 'chat/events' && res.ok) {
        assert.equal(res.status, code)
        assert.match(res.headers.get('content-type'), /^text\/event-stream/)
        assert.equal(res.headers.get('x-accel-buffering'), 'no')
        const stream = events(res)
        assert.deepEqual((await stream.next()).value, { type: 'ready' })
        return async () => (await stream.next()).value
      }
      if (res.headers.get('content-type') === 'image/webp') {
        assert.equal(res.status, code)
        return Buffer.from(await res.arrayBuffer())
      }
      const data = await res.json()
      if (code === null) return res.status
      assert.equal(res.status, code, JSON.stringify(data).slice(0, 140))
      return data
    }
  }
}
const credentials = {
  mode: 'register',
  name: 'Warung Siti',
  city: 'Bandung',
  province: 'Jawa Barat',
  kind: 'Makanan',
  lat: -6.9,
  lng: 107.62,
  address: 'Jl. Uji 1',
  area: 'Dago',
  username: 'siti',
  password: 'sangataman',
  phone: '081234567890',
}
const locationAtShop = (shop) => ({
  shop,
  position: { lat: credentials.lat, lng: credentials.lng, accuracy: 18, timestamp: Date.now() },
})
async function pickup(buyer, shop) {
  const { ticket } = await buyer('location', locationAtShop(shop))
  return { ticket, method: 'COD', fulfillment: 'pickup' }
}
const prod = { name: 'Es Teh', category: 'Minuman', price: 6000 }

test('Batas aktivitas terpisah dan pulih setelah jeda', (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const limit = limiter()
  limit('a', 1)
  now += 14000
  assert.throws(() => limit('a', 1), { status: 429, retryAfter: 46 })
  limit('b', 1)
  now += 46000
  limit('a', 1)
})

test('Katalog mengirim tautan foto, foto habis hanya bisa dimuat pemilik', async (t) => {
  const client = await setup(t, { DEMO: '0' })
  const guest = client(),
    owner = client()
  await owner('access', credentials)
  const bytes = readFileSync('public/food/34.webp')
  await owner('product', { ...prod, photo: 'data:image/webp;base64,' + bytes.toString('base64') })
  const state = await guest('state')
  const p = state.products[0]
  assert.match(p.photo, /^\/api\/photo\?id=/)
  assert.ok(JSON.stringify(state).length < 4096)
  assert.equal((await owner('mitra')).products[0].photo, p.photo)
  const path = p.photo.slice(5)
  const image = await guest(path)
  assert.equal(image.toString('ascii', 8, 12), 'WEBP')
  await owner('product', { ...prod, id: p.id, unit: 'gelas' })
  const changed = (await guest('state?since=' + state.revision)).products[0]
  assert.deepEqual(await guest(changed.photo.slice(5)), image)
  await owner('product', { id: p.id, available: false, stock_version: 0 })
  await guest(path, undefined, 404)
  assert.deepEqual(await owner(path), image)
})

async function checkoutFixture(t) {
  const client = await setup(t, { DEMO: '0' })
  const seller = client(),
    buyer = client(),
    other = client()
  await seller('access', credentials)
  await seller('product', prod)
  await buyer('buyer', {
    mode: 'register',
    phone: '081200003456',
    name: 'Citra',
    password: 'contoh12345',
  })
  const {
    products: [p],
  } = await buyer('state')
  return {
    seller,
    buyer,
    other,
    shop: p.shop,
    request: {
      shop: p.shop,
      confirmed: true,
      fulfillment: 'pickup',
      method: 'COD',
      items: [{ id: p.id, price: p.price, qty: 1 }],
    },
  }
}
test('Dua kasir memilih stok tujuan yang sama, kiriman lawas tidak membalik status terbaru', async (t) => {
  const { seller, other, buyer, request } = await checkoutFixture(t)
  await other('access', { ...credentials, mode: 'login' })
  const id = request.items[0].id
  await seller('product', { id, toggle: true }, 409)
  await seller('product', { id, available: 'false' }, 400)
  for (const [stock_version, available] of [
    [0, false],
    [1, true],
  ]) {
    const update = { id, stock_version, available }
    await Promise.all([seller('product', update), other('product', update)])
    assert.equal((await buyer('state')).products.length, available ? 1 : 0)
    assert.equal((await seller('mitra')).products[0].stock_version, stock_version + 1)
  }
  await seller('product', { id, stock_version: 0, available: false }, 409)
  assert.equal((await buyer('state')).products.length, 1)
})

test('Favorit terikat ke pembeli meski sesi kedaluwarsa, atau berganti ke demo dan akun lain', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const client = await setup(t)
  const user = client(),
    other = client()
  const buyer = { mode: 'register', name: 'Ani', phone: '081200003456', password: 'contoh12345' }
  await user('buyer', buyer)
  const state = await user('state')
  const demo = { mode: 'demo', id: 'contoh-1' }
  const row = { buyer: state.buyer.id, product: state.products[0].id, saved: true }
  await user('favorites', row)
  await user('favorites', row)
  await other('favorites', row, 401)
  await other('buyer', { ...buyer, phone: '081200003457' })
  await other('favorites', row, 409)
  assert.deepEqual((await other('state')).favorites, [])
  now += 5 * 86400000
  await user('access', demo, 403)
  await user('access', credentials, 403)
  assert.deepEqual((await user('state?since=' + state.revision)).favorites, [row.product])
  now += 26 * 86400000
  const expired = await user('state')
  assert.equal(expired.buyer, null)
  assert.deepEqual(expired.favorites, [])
  await user('access', demo)
  assert.deepEqual(await user('state'), { redirect: '/mitra' })
  await user('favorites', row, 401)
  await user('access', { mode: 'logout' })
  await user('access', credentials)
  assert.deepEqual(await user('state'), { redirect: '/mitra' })
  await user('favorites', row, 401)
  await user('access', { mode: 'logout' })
  await user('buyer', { ...buyer, mode: 'login' })
  assert.deepEqual((await user('state')).favorites, [row.product])
  await user('favorites', { ...row, saved: false })
  assert.deepEqual((await user('state')).favorites, [])
})

test('Logo lapak gratis divalidasi, bisa diganti dan tetap tersimpan di struk lama', async (t) => {
  const { seller, buyer, shop, request, other } = await checkoutFixture(t)
  const prefix = 'data:image/webp;base64,'
  const logo = prefix + readFileSync('public/food/34.webp').toString('base64')
  await buyer('profile', { ...credentials, logo }, 403)
  await seller(
    'profile',
    { ...credentials, logo: prefix + Buffer.alloc(1048577).toString('base64') },
    413,
  )
  await seller('profile', { ...credentials, logo: prefix + 'AAAA' }, 400)
  assert.equal((await seller('mitra')).owner.logo, undefined)
  await seller('profile', { ...credentials, logo })
  const url = (await seller('mitra')).owner.logo
  assert.match(url, /^\/api\/logo\?id=/)
  assert.equal((await other('state')).shops[0].logo, url)
  const bytes = await other(url.slice(5))
  const { id } = await buyer('buy', { ...request, ...(await pickup(buyer, shop)) })
  const { code } = (await buyer('state')).orders[0]
  await seller('status', { id, status: 'Diproses', code })
  await seller('status', { id, status: 'Selesai', received: true })
  await seller('profile', { ...credentials, name: 'Baru' })
  assert.equal((await seller('mitra')).owner.logo, url)
  await seller('profile', { ...credentials, logo: null })
  assert.equal((await other('state')).shops[0].logo, undefined)
  await other(url.slice(5), undefined, 404)
  assert.equal((await buyer('receipt?id=' + id)).shop.logo, prefix + bytes.toString('base64'))
  assert.equal((await seller('pro/plan')).active, false)
})

test('Filter penawaran membedakan minuman tradisional dari barang berisiko', () => {
  for (const item of [
    'Miras murah',
    'V0dka 700ml',
    'g.a.n.j.a',
    'sab\u200bu',
    'jualvape',
    'M I N U M A N  K E R A S',
    'rokok elektrik',
    'jasa suntik',
    'Tramadol',
    'S4BU',
  ])
    assert.ok(risk(item), item)
  for (const item of [
    'Bir pletok',
    'Bir Kocok Bogor',
    'Es teh',
    'Nasi goreng',
    'Shabu-shabu',
    'Cuci sepatu',
    'Servis HP',
    'Bengkel panggilan',
    'Roti sobek',
    'Sabun cuci',
    'Seblak rumahan',
  ])
    assert.equal(risk(item), '', item)
  assert.equal(
    deadlineFrom(Date.parse('2026-08-31T10:00:00+07:00')),
    Date.parse('2027-02-28T10:00:00+07:00'),
  )
})
test('Filter berlaku untuk usaha, menu, kata kunci dan promo Pro. Laporan tersimpan sekali tanpa memblokir otomatis', async (t) => {
  const { seller, buyer, shop, other } = await checkoutFixture(t)
  await other('access', { ...credentials, name: 'Toko miras', username: 'dita' }, 422)
  await seller('profile', { ...credentials, about: 'Jual narkotika' }, 422)
  await seller('product', { ...prod, name: 'G.a.n.j.a' }, 422)
  await seller('product', { ...prod, name: 'Jus', keywords: 'sabu' }, 422)
  await seller('product', { ...prod, name: 'Urut', description: 'Suntik vitamin' }, 422)
  await seller('pro/trial', {})
  await seller('pro/custom', { promo: 'Diskon minuman keras' }, 422)
  await seller('product', { ...prod, name: 'Jus', details: { bundle: 'vape', gallery: [] } }, 422)
  await seller('product', { ...prod, name: 'Bir Pletok', origin: 'Indonesia', certificate: 'P-IRT 123' })
  const report = { shop, reason: 'Barang atau jasa terlarang', note: 'Contoh laporan' }
  await other('report-shop', report, 401)
  await seller('report-shop', report, 401)
  await buyer('report-shop', { ...report, reason: 'Tidak kenal' }, 400)
  await buyer('report-shop', report)
  await buyer('report-shop', report, 409)
  await other('tickets', undefined, 401)
  await buyer('appeal', { note: 'Banding' }, 401)
  await seller('appeal', { shop: 'lain', note: 'Nama menu saya keliru ditolak' })
  const sellerTickets = await seller('tickets')
  const buyerTickets = await buyer('tickets')
  assert.equal(sellerTickets.length, 1)
  assert.equal(buyerTickets.length, 1)
  assert.notEqual(sellerTickets[0].id, buyerTickets[0].id)
  assert.equal(sellerTickets[0].name, credentials.name)
  assert.equal(buyerTickets[0].note, report.note)
  assert.ok(!JSON.stringify(sellerTickets).includes(report.note))
  const visible = await other('state')
  assert.equal(visible.shops.length, 1)
  assert.equal(visible.products.length, 2)
  assert.ok(visible.products.some((p) => p.certificate === 'P-IRT 123'))
  assert.ok(!JSON.stringify(await seller('mitra')).includes(report.note))
})
test('Media sosial khusus pemilik, hanya alamat profil resmi dan bisa dihapus. Tren memakai angka publik tanpa data pribadi', async (t) => {
  const { seller, buyer, shop, other, request } = await checkoutFixture(t)
  await buyer('social', { Instagram: '@warung' }, 403)
  for (const bad of [
    'https://instagram.com.example.org/warung',
    'https://others.example.org',
    'javascript:alert(1)',
    '../foo',
    'login',
    '@test?q=a',
    'a/redirect',
  ])
    await seller('social', { Instagram: bad }, 400)
  await seller('social', {
    Instagram: 'https://instagram.com/warung.test/',
    TikTok: '@warung_test',
    Facebook: 'warung.test',
  })
  assert.deepEqual((await other('state')).shops[0].social, {
    Instagram: 'warung.test',
    TikTok: 'warung_test',
    Facebook: 'warung.test',
  })
  await seller('social', {})
  assert.equal((await other('state')).shops[0].social, undefined)
  await other('trends', undefined, 403)
  await buyer('trends', undefined, 403)
  const manual = await seller('record', {
    channel: 'Langsung',
    name: 'Kasir',
    items: request.items,
    requestId: 'kasir-tren',
  })
  await seller('status', { id: manual.id, status: 'Diproses' })
  await seller('status', { id: manual.id, status: 'Selesai' })
  assert.equal((await seller('mitra')).products[0].sold, 1)
  assert.equal((await buyer('state')).products[0].sold, 0)
  assert.deepEqual(await seller('trends'), { position: 0, entries: [] })
  const { id } = await buyer('buy', { ...request, ...(await pickup(buyer, shop)) })
  const { code } = (await buyer('state')).orders[0]
  await seller('status', { id, status: 'Diproses', code })
  await seller('status', { id, status: 'Selesai', received: true })
  assert.equal((await seller('mitra')).products[0].sold, 2)
  assert.equal((await buyer('state')).products[0].sold, 1)
  assert.deepEqual(await seller('trends'), {
    position: 1,
    entries: [
      { name: credentials.name, area: 'Dago', own: true, sold: 1, top: { name: prod.name, sold: 1 } },
    ],
  })
})
test('NIB privat, batas enam bulan tidak bergeser setelah pengajuan atau login dan transaksi lama tidak hilang', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { seller, buyer, other, request, shop } = await checkoutFixture(t)
  const nib = '1234567890123'
  await buyer('permit', { nib }, 403)
  await seller('permit', { nib: '12' }, 400)
  const deadline = (await seller('mitra')).owner.permit.deadline
  const { id } = await buyer('buy', { ...request, ...(await pickup(buyer, shop)) })
  now = deadline - 1000
  await seller('access', { ...credentials, mode: 'login' })
  await seller('permit', { nib, cleared: now })
  assert.equal((await seller('mitra')).owner.permit.deadline, deadline)
  const state = await other('state')
  assert.deepEqual(state.shops[0].permit, { cleared: false })
  assert.ok(!JSON.stringify(state).includes(nib))
  await buyer('buyer', { mode: 'login', phone: '081200003456', password: 'contoh12345' })
  const stale = await pickup(buyer, shop)
  const beforeExpiry = await buyer('state')
  now = deadline + 100
  const expired = await buyer('state?since=' + beforeExpiry.revision)
  assert.equal(expired.shops.length, 0)
  assert.equal(expired.orders[0].code, beforeExpiry.orders[0].code)
  assert.equal(expired.orders[0].shopName, credentials.name)
  assert.equal((await other('state')).products.length, 0)
  assert.equal((await buyer('state')).orders[0].id, id)
  await buyer('location', locationAtShop(shop), 403)
  await buyer(
    'buy',
    { ...request, ...stale, note: 'order berbeda', items: [{ ...request.items[0], qty: 2 }] },
    403,
  )
})
test('Ulasan publik anonim hanya sekali per pesanan selesai milik pembeli', async (t) => {
  const { seller, buyer, other, shop, request } = await checkoutFixture(t)
  const { id } = await buyer('buy', { ...request, ...(await pickup(buyer, shop)) })
  const review = { order: id, stars: 4, body: 'Teh segar' }
  await other('reviews', review, 401)
  await seller('reviews', review, 401)
  await buyer('reviews', review, 403)
  const { code } = (await buyer('state')).orders[0]
  await seller('status', { id, status: 'Diproses', code })
  await seller('status', { id, status: 'Selesai', received: true })
  await buyer('reviews', { ...review, body: 'WA 0812 1111 9999' }, 400)
  await buyer('reviews', { ...review, stars: 6 }, 400)
  await buyer('reviews', { ...review, stars: 1.5 }, 400)
  assert.deepEqual(
    (await Promise.all([buyer('reviews', review, null), buyer('reviews', review, null)])).sort(),
    [200, 409],
  )
  const listing = await other('reviews?shop=' + shop)
  assert.deepEqual(listing.counts, [0, 0, 0, 1, 0])
  assert.deepEqual(listing.rows, [{ stars: 4, body: 'Teh segar', created: listing.rows[0].created }])
  assert.equal((await other('state')).shops[0].rating, 4)
  assert.equal((await seller('mitra')).owner.reviewCount, 1)
  assert.equal((await buyer('state')).orders[0].stars, 4)
  await other('buyer', { mode: 'register', name: 'Budi', phone: '081266665555', password: 'pass123456' })
  await other('reviews', review, 403)
  const next = await buyer('buy', { ...request, ...(await pickup(buyer, shop)) })
  await seller('status', { id: next.id, status: 'Batal' })
  await buyer('reviews', { ...review, order: next.id }, 403)
  const manual = await seller('record', {
    name: 'Citra',
    channel: 'Langsung',
    requestId: 'manual',
    items: request.items,
  })
  await seller('status', { id: manual.id, status: 'Diproses' })
  await seller('status', { id: manual.id, status: 'Selesai' })
  await buyer('reviews', { ...review, order: manual.id }, 403)
})

test('Pro sekali klik, batas katalog dan histori biaya tidak berubah saat trial habis', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { seller, buyer, other, shop, request } = await checkoutFixture(t)
  await buyer('pro/trial', {}, 403)
  await other('pro/plan', undefined, 403)
  const free = await seller('pro/plan')
  assert.equal(free.active, false)
  assert.equal(free.trial, null)
  await seller('recipe', recipe, 403)
  await seller('pro/custom', {}, 403)
  const item = request.items[0].id
  const image = 'data:image/webp;base64,' + readFileSync('public/food/34.webp').toString('base64')
  const details = { bundle: 'Dua gelas', video: 'https://www.instagram.com/reel/tes/', gallery: [image] }
  await seller('product', { ...prod, id: item, details }, 403)
  for (let i = 1; i < 15; i++) await seller('product', { ...prod, name: 'Menu ' + i })
  await seller('product', { ...prod, name: 'Menu 15' }, 403)
  assert.deepEqual(
    (await Promise.all([seller('pro/trial', {}, null), seller('pro/trial', {}, null)])).sort(),
    [200, 409],
  )
  const trial = await seller('pro/plan')
  assert.equal(trial.ends, now + 14 * 86400000)
  assert.equal(trial.verified, false)
  assert.equal(trial.confirmed, false)
  await seller('product', { ...prod, name: 'Menu 15' })
  await seller(
    'product',
    { ...prod, id: item, details: { ...details, video: 'https://example.org/reel/a' } },
    400,
  )
  await seller('product', { ...prod, id: item, details })
  await seller('pro/custom', {
    promo: 'Promo Jumat',
    greeting: 'Halo',
    logo: image,
    approved: 1,
    extra: [{ name: 'CS', phone: '081222222222' }],
  })
  const state = await other('state')
  const p = state.products.find((p) => p.id === item)
  assert.equal(p.bundle, details.bundle)
  assert.equal(state.shops[0].promo, 'Promo Jumat')
  assert.equal(state.shops[0].verified, false)
  assert.ok(!JSON.stringify(state).includes(trial.code))
  await other(p.gallery[0].slice(5))
  await seller('recipe', { ...recipe, product: item })
  await seller('recipe', { ...recipe, product: item }, 409)
  const { id } = await buyer('buy', { ...request, ...(await pickup(buyer, shop)) })
  const { code } = (await buyer('state')).orders[0]
  await seller('status', { id, status: 'Diproses', code })
  await seller('status', { id, status: 'Selesai', received: true })
  const r = (await seller('dashboard')).recipes[0]
  await seller('recipe', { ...r, operations: 10000 })
  const dash = await seller('dashboard')
  assert.equal(JSON.parse(dash.orders[0].costs)[item], 4000)
  assert.equal(salesInsights(dash.orders, shopZone('Bali')).profit, 2000)
  assert.equal((await buyer('state')).orders[0].costs, undefined)
  now = trial.ends
  assert.equal((await seller('pro/plan')).active, false)
  await seller('pro/trial', {}, 409)
  await seller('product', { ...prod, name: 'Menu 16' }, 403)
  await seller('product', { ...prod, id: item, price: 7000 })
  await seller('recipe', recipe, 403)
  assert.equal((await seller('dashboard')).recipes.length, 1)
  assert.equal((await seller('dashboard')).orders[0].costs, undefined)
  assert.equal((await other('state')).shops[0].promo, undefined)
  assert.equal((await other('state')).products.length, 16)
  await other(p.gallery[0].slice(5), undefined, 404)
  assert.ok((await buyer('receipt?id=' + id)).shop.logo.startsWith('data:image/webp;base64,'))
})

test('Kode referral saat daftar mengikat dua lapak tanpa membuka data privat', async (t) => {
  const client = await setup(t, { DEMO: '0' })
  const seller = client(),
    other = client()
  const device = { cookie: 'jajan_device=' + 'b'.repeat(64) }
  await seller('access', credentials, 200, device)
  const { code } = await seller('pro/plan')
  const next = { ...credentials, username: 'undangan', referral: code }
  await other('access', next, 400)
  next.phone = '081255551111'
  await other('access', next, 400, device)
  await other('access', { ...next, referral: 'BAD' }, 400)
  await other('access', next)
  const { progress } = await other('pro/plan')
  assert.equal(progress.confirmed, false)
  assert.equal(progress.activity, false)
  assert.equal(progress.location, false)
  const { invites, valid } = await seller('pro/plan')
  assert.equal(valid, 0)
  assert.equal(invites.length, 1)
  assert.equal(invites[0].awarded, null)
  assert.equal(invites[0].phone, undefined)
})

test('Riwayat menyimpan 50 notifikasi terbaru tanpa menghapus milik penerima lain', async (t) => {
  const store = openSQLite(':memory:')
  t.after(() => store.close())
  const db = sqliteQueries(store)
  let now = Date.now()
  t.mock.method(Date, 'now', () => ++now)
  for (let i = 0; i < 52; i++) {
    db.run('INSERT INTO orders(id) VALUES(?)', String(i))
    await notify(db, 'dash:a', String(i), 'incoming')
    if (i === 0) await notify(db, 'dash:b', '0', 'incoming')
  }
  const rows = db.all('SELECT recipient,order_id FROM order_notifications ORDER BY created')
  assert.equal(rows.length, 51)
  assert.equal(rows[0].recipient, 'dash:b')
  assert.equal(rows[1].order_id, '2')
  assert.equal(rows.at(-1).order_id, '51')
})

test('Notifikasi hanya untuk penerima, tahan kirim ulang dan sinkron setelah dibaca', async (t) => {
  const { seller, buyer, other, shop, request } = await checkoutFixture(t)
  await other('notifications', undefined, 401)
  await other('notifications', { ids: ['x'] }, 401)
  await other('access', { ...credentials, username: 'tetangga' })
  const payload = { ...request, ...(await pickup(buyer, shop)) }
  const { id } = await buyer('buy', payload)
  assert.equal((await buyer('buy', payload)).replayed, true)
  const rows = await seller('notifications')
  assert.equal(rows.length, 1)
  const [incoming] = rows
  assert.deepEqual(Object.keys(incoming).sort(), ['created', 'id', 'kind', 'order_id', 'seen'])
  assert.equal(incoming.order_id, id)
  assert.equal(incoming.kind, 'incoming')
  assert.deepEqual(await other('notifications'), [])
  assert.deepEqual(await buyer('notifications'), [])
  const seen = { ids: [incoming.id] }
  await other('notifications', seen)
  await buyer('notifications', seen)
  assert.equal((await seller('notifications'))[0].seen, 0)
  await seller('notifications', { ids: [] }, 400)
  await seller('notifications', { ids: Array(51).fill(incoming.id) }, 400)
  await buyer('cancel', { id, reason: 'Jadwal saya berubah' })
  const stream = await seller('chat/events')
  await seller('notifications', seen)
  assert.deepEqual(await stream(), { type: 'notifications' })
  await seller('notifications', seen)
  const history = await seller('notifications')
  assert.equal(history.length, 2)
  assert.equal(history.find((i) => i.kind === 'buyer_cancel').seen, 0)
  assert.equal(history.find((i) => i.id === incoming.id).seen, 1)
  await seller('access', { mode: 'logout' })
  assert.equal(await stream(), undefined)
  await seller('notifications', undefined, 401)
  await seller('access', { ...credentials, mode: 'login' })
  assert.deepEqual(await seller('notifications'), history)
  const next = await buyer('buy', { ...request, ...(await pickup(buyer, shop)) })
  await seller('status', { id: next.id, status: 'Batal' })
  assert.deepEqual(
    (await buyer('notifications')).map((i) => i.kind),
    ['Batal'],
  )
})

test('Notifikasi chat privat, status mengetik sementara, dan koneksi berakhir saat keluar', async (t) => {
  const { seller, buyer, other, shop, request } = await checkoutFixture(t)
  await other('chat/events', undefined, 401)
  await other('buyer', {
    mode: 'register',
    phone: '081200004444',
    password: 'contoh12345',
    name: 'Tamu',
  })
  const outsider = await other('chat/events')
  const partner = await seller('chat/events')
  const { id: order } = await buyer('buy', { ...request, ...(await pickup(buyer, shop)) })
  assert.deepEqual(await partner(), { type: 'order', order })
  const customer = await buyer('chat/events')
  const indicator = { order, side: 'buyer', typing: true }
  await other('chat/typing', indicator, 403)
  await seller('chat/typing', indicator, 403)
  await buyer('chat/typing', { ...indicator, typing: 'yes' }, 400)
  await buyer('chat/typing', indicator)
  assert.deepEqual(await partner(), { type: 'typing', order, typing: true })
  await buyer('chat/typing', { ...indicator, typing: false })
  assert.deepEqual(await partner(), { type: 'typing', order, typing: false })
  const path = 'chat?order=' + order + '&side=seller&after=0'
  assert.deepEqual((await seller(path)).messages, [])
  assert.equal((await seller('dashboard')).orders[0].unread, 0)
  await seller('chat/typing', { ...indicator, side: 'seller' })
  assert.deepEqual(await customer(), { type: 'typing', order, typing: true })
  await buyer('chat', { order, side: 'buyer', body: 'Pesan pribadi' })
  for (const next of [partner, customer])
    assert.deepEqual(await next(), { type: 'message', order, side: 'buyer' })
  const [message] = (await seller(path)).messages
  assert.equal(message.body, 'Pesan pribadi')
  await seller('chat', { side: 'seller', order, seen: message.id })
  assert.deepEqual(await partner(), { type: 'seen', order })
  await seller('status', { id: order, status: 'Batal' })
  for (const next of [partner, customer]) assert.deepEqual(await next(), { type: 'order', order })
  await buyer('chat/typing', indicator, 409)
  await other('buyer', { mode: 'logout' })
  assert.equal(await outsider(), undefined)
  await buyer('buyer', { mode: 'logout' })
  assert.equal(await customer(), undefined)
  await seller('access', { mode: 'logout' })
  assert.equal(await partner(), undefined)
})

test('Batas 30 km, posisi GPS segar, akurasi, perubahan lokasi, sesi dan masa berlaku', async (t) => {
  const { seller, buyer, other, shop, request } = await checkoutFixture(t)
  const here = locationAtShop(shop)
  const at = (position, code) =>
    buyer('location', { shop, position: { ...here.position, ...position } }, code)
  assert.ok(
    Math.abs(meters({ lat: 0, lng: 0 }, { lat: 0, lng: ((30 / 6371) * 180) / Math.PI }) - 30000) < 0.01,
  )
  await other('location', here, 401)
  await buyer('buy', request, 409)
  await at({ lat: -6.63 }, 403)
  assert.match((await at({}, 403)).error, /Perpindahan/)
  await at({ accuracy: 201 }, 400)
  await at({ timestamp: Date.now() - 62000 }, 400)
  await at({ timestamp: Date.now() + 12000 }, 400)
  await at({ lat: null }, 400)
  const old = await at({ lat: -6.631 }, 200)
  await at({}, 403)
  await buyer('buy', { ...request, ticket: old.ticket }, 409)
  const { ticket } = await at({ lat: -6.631 }, 200)
  await other('buyer', {
    mode: 'register',
    phone: '081200003457',
    name: 'Lain',
    password: 'contoh12345',
  })
  await other('buy', { ...request, ticket }, 409)
  await buyer('buy', { ...request, ticket, method: 'Bank' }, 400)
  await buyer('buy', { ...request, ticket, fulfillment: 'delivery', address: 'Jalan Mawar' }, 400)
  const later = Date.now() + 121000
  t.mock.method(Date, 'now', () => later)
  await buyer('buy', { ...request, ticket }, 409)
  assert.equal((await seller('dashboard')).orders.length, 0)
})

test('Perubahan tujuan pembayaran atau pin mewajibkan cek ulang sebelum pesanan tercatat', async (t) => {
  const { seller, buyer, request, shop } = await checkoutFixture(t)
  const fix = await pickup(buyer, shop)
  await seller('payment-settings', {
    password: credentials.password,
    bank: { name: 'Bank Uji', number: '00012121', holder: 'Siti' },
  })
  await buyer('buy', { ...request, ...fix }, 409)
  const fresh = await pickup(buyer, shop)
  await seller('profile', { ...credentials, lat: -7.5 })
  await buyer('buy', { ...request, ...fresh }, 403)
  assert.equal((await seller('dashboard')).orders.length, 0)
})

test('QRIS per lapak, persetujuan dana, verifikasi pemilik dan privasi pengantaran', async (t) => {
  const { seller, buyer, other, shop, request } = await checkoutFixture(t)
  const qris = 'data:image/webp;base64,' + readFileSync('public/food/34.webp').toString('base64')
  const settings = {
    password: credentials.password,
    delivery: true,
    qris,
    bank: { name: 'Bank Uji', number: '000999121', holder: 'Siti' },
  }
  await other('access', { ...credentials, username: 'lain' })
  await buyer('payment-settings', settings, 403)
  await seller('payment-settings', { ...settings, password: 'tidakbenar' }, 401)
  await seller('payment-settings', { ...settings, qris: 'data:image/svg+xml;base64,AAAA' }, 400)
  await seller('payment-settings', settings)
  const fix = await buyer('location', locationAtShop(shop))
  assert.equal(fix.qris, qris)
  const order = {
    ...request,
    ticket: fix.ticket,
    method: 'QRIS',
    fulfillment: 'delivery',
    address: 'Jalan Coba 12',
    paystate: 'paid',
  }
  await buyer('buy', { ...order, address: '' }, 400)
  const { id } = await buyer('buy', order)
  const read = 'payment?id=' + id
  const dashboard = async () => (await seller('dashboard')).orders[0]
  const fresh = await dashboard()
  assert.equal(fresh.paystate, 'unpaid')
  assert.equal(fresh.lat, credentials.lat)
  assert.equal(fresh.address, order.address)
  assert.equal((await other('dashboard')).orders.length, 0)
  await other(read, undefined, 404)
  await seller('payment-settings', { password: credentials.password, delivery: false })
  assert.equal((await buyer(read)).destination, qris)
  const code = (await buyer('state')).orders[0].code
  const process = { id, status: 'Diproses', code }
  await seller('status', process, 409)
  await buyer('payment', { id, action: 'report', proof: 'bad' }, 400)
  await buyer('payment', { id, action: 'report' })
  await seller('status', process, 409)
  await buyer('cancel', { id, reason: 'Jadwal saya berubah' }, 409)
  const { reported } = await seller(read)
  await buyer('payment', { id, action: 'approve', reported }, 403)
  await other('payment', { id, action: 'approve', reported }, 404)
  await seller('payment', { id, action: 'reject', reported })
  await buyer('payment', { id, action: 'report', proof: qris })
  const review = await seller(read)
  assert.equal(review.proof, qris)
  assert.ok(!Object.hasOwn(await dashboard(), 'proof'))
  await seller('payment', { id, action: 'approve', reported: reported - 1 }, 409)
  const approve = () => seller('payment', { id, action: 'approve', reported: review.reported }, null)
  assert.deepEqual((await Promise.all([approve(), approve()])).sort(), [200, 409])
  await seller('status', { id, status: 'Batal' }, 409)
  assert.equal((await dashboard()).pending, 1)
  await seller('status', process)
  await seller('status', { id, status: 'Selesai' })
  assert.equal((await dashboard()).lat, null)
  assert.equal((await dashboard()).address, null)
  assert.equal((await buyer('receipt?id=' + id)).method, 'QRIS')
  assert.deepEqual((await seller('notifications')).map((i) => i.kind).sort(), [
    'incoming',
    'review',
    'review',
  ])
  assert.deepEqual((await buyer('notifications')).map((i) => i.kind).sort(), [
    'Diproses',
    'Selesai',
    'paid',
    'retry',
  ])
  assert.deepEqual(await other('notifications'), [])
})

test('Dua pesanan dan perubahan status bersamaan hanya diproses sekali', async (t) => {
  const client = await setup(t, { DEMO: '0' })
  const seller = client(),
    buyer = client()
  assert.deepEqual(await buyer('health'), {
    ok: true,
    version: pkg.version,
    database: process.env.TEST_DATABASE_URL ? 'postgres' : 'sqlite',
  })
  await seller('access', credentials)
  await seller('product', prod)
  await buyer('buyer', {
    mode: 'register',
    name: 'Citra',
    phone: '081200003456',
    password: 'contoh12345',
  })
  const {
    products: [p],
  } = await buyer('state')
  const fix = await pickup(buyer, p.shop)
  const payload = {
    ...fix,
    confirmed: true,
    shop: p.shop,
    items: [{ id: p.id, price: p.price, qty: 1 }],
  }
  const place = () => buyer('buy', payload)
  const [first, retry] = await Promise.all([place(), place()])
  assert.equal(first.id, retry.id)
  assert.equal([first, retry].filter((r) => r.replayed).length, 1)
  await buyer('buy', { ...payload, note: 'Detail berbeda' }, 409)
  const { orders } = await buyer('state')
  assert.equal(orders.length, 1)
  const { id, code } = orders[0]
  await seller('status', { id, code, status: 'Diproses' })
  const finish = () => seller('status', { id, status: 'Selesai', received: true }, null)
  assert.deepEqual((await Promise.all([finish(), finish()])).sort(), [200, 400])
  assert.equal((await buyer('receipt?id=' + id)).items.length, 1)
  assert.deepEqual(await place(), { id: first.id, replayed: true })
  assert.equal((await buyer('state')).orders.length, 1)
})

test('Satu transaksi pembeli di dua sesi dan tiket GPS baru tetap punya satu nomor', async (t) => {
  const { seller, buyer, other, shop, request } = await checkoutFixture(t)
  await other('buyer', { mode: 'login', phone: '081200003456', password: 'contoh12345' })
  const body = { ...request, requestId: 'checkout-a' }
  const left = { ...body, ...(await pickup(buyer, shop)) }
  const right = { ...body, ...(await pickup(other, shop)) }
  const results = await Promise.all([buyer('buy', left), other('buy', right), buyer('buy', left)])
  const { id } = results[0]
  assert.ok(id && results.every((row) => row.id === id))
  assert.equal(results.filter((row) => row.replayed).length, 2)
  assert.equal((await seller('notifications')).length, 1)
  const { orders } = await buyer('state')
  assert.equal(orders.length, 1)
  await seller('status', { id, status: 'Diproses', code: orders[0].code })
  await seller('status', { id, status: 'Selesai', received: true })
  const fresh = { ...body, ...(await pickup(other, shop)) }
  assert.deepEqual(await other('buy', fresh), { id, replayed: true })
  await other('buy', { ...fresh, note: 'Berbeda' }, 409)
  await other('buy', { ...fresh, method: 'Bank' }, 409)
  assert.equal((await seller('dashboard')).orders.length, 1)
  assert.equal((await buyer('receipt?id=' + id)).id, id)
  const next = await other('buy', { ...body, requestId: 'checkout-b', ...(await pickup(other, shop)) })
  assert.notEqual(next.id, id)
  assert.equal((await seller('dashboard')).orders.length, 2)
})

test('Transaksi gagal tidak menghabiskan kunci, dan tiket lama tetap hanya bisa dipakai sekali', async (t) => {
  const { seller, buyer, request, shop } = await checkoutFixture(t)
  const body = { ...request, ...(await pickup(buyer, shop)), requestId: 'retry' }
  await buyer('buy', { ...body, method: 'Bank' }, 400)
  assert.deepEqual((await seller('dashboard')).orders, [])
  const { id } = await buyer('buy', body)
  await buyer('buy', { ...body, items: [{ ...body.items[0], price: 1 }] }, 409)
  assert.deepEqual(await buyer('buy', { ...body, requestId: 'other-key' }), { id, replayed: true })
  assert.deepEqual(await buyer('buy', { ...body, requestId: undefined }), { id, replayed: true })
  assert.equal((await seller('dashboard')).orders.length, 1)
})

test('Satu pesanan aktif per lapak lintas perangkat, termasuk pelanggan lama', async (t) => {
  const { seller, buyer, other, request, shop } = await checkoutFixture(t)
  await other('buyer', { mode: 'login', phone: '081200003456', password: 'contoh12345' })
  const order = { ...request, ...(await pickup(buyer, shop)) }
  const { id } = await buyer('buy', order)
  const code = (await other('state')).orders[0].code
  assert.match((await other('buy', order, 409)).error, /aktif/)
  await seller('status', { id, status: 'Diproses', code })
  await buyer('buy', { ...request, ...(await pickup(buyer, shop)) }, 409)
  await seller('status', { id, status: 'Selesai', received: true })
  const next = { ...request, ...(await pickup(other, shop)) }
  const repeat = await other('buy', next)
  assert.notEqual(id, repeat.id)
  const edited = [{ ...request.items[0], qty: 2 }]
  await buyer('buy', { ...request, items: edited, ...(await pickup(buyer, shop)) }, 409)
  await seller('access', { mode: 'logout' })
  await seller('access', { ...credentials, username: 'second' })
  await seller('product', { ...prod, name: 'Kopi' })
  const p = (await buyer('state')).products.find((i) => i.name === 'Kopi')
  const across = {
    ...request,
    shop: p.shop,
    items: [{ id: p.id, price: p.price, qty: 1 }],
    ...(await pickup(buyer, p.shop)),
  }
  const second = await buyer('buy', across)
  assert.equal((await other('state')).orders.filter((o) => o.status === 'Baru').length, 2)
  await other('cancel', { id: repeat.id, reason: 'Jadwal saya berubah' })
  assert.deepEqual(await other('buy', next), { ...repeat, replayed: true })
  const remaining = (await other('state')).orders.filter((o) => o.status === 'Baru')
  assert.deepEqual(
    remaining.map((o) => o.id),
    [second.id],
  )
})

test('Dua sesi berebut slot terakhir di lapak berbeda, kemudian slot terbuka lagi', async (t) => {
  const client = await setup(t, { DEMO: '0' })
  const first = client(),
    second = client()
  const account = { mode: 'register', phone: '081200003456', password: 'contoh12345', name: 'Pembeli' }
  await first('buyer', account)
  await second('buyer', { ...account, mode: 'login' })
  for (const username of ['satu', 'dua', 'tiga']) {
    const shop = client()
    await shop('access', { ...credentials, username })
    await shop('product', prod)
  }
  const {
    products: [a, b, c],
  } = await first('state')
  const prepare = async (buyer, p) => ({
    shop: p.shop,
    ...(await pickup(buyer, p.shop)),
    confirmed: true,
    items: [{ id: p.id, price: p.price, qty: 1 }],
  })
  const initial = await first('buy', await prepare(first, a))
  const [left, right] = await Promise.all([prepare(first, b), prepare(second, c)])
  const results = await Promise.all([first('buy', left, null), second('buy', right, null)])
  assert.deepEqual([...results].sort(), [200, 409])
  const [retry, payload] = results[0] === 409 ? [first, left] : [second, right]
  assert.match((await retry('buy', payload, 409)).error, /dua lapak/)
  assert.equal((await first('state')).orders.length, 2)
  await first('cancel', { id: initial.id, reason: 'Jadwal saya berubah' })
  await retry('buy', payload)
  assert.equal((await first('state')).orders.filter((o) => o.status === 'Baru').length, 2)
})

test('Pencatatan kasir boleh beruntun, kiriman sama memakai nomor yang sama', async (t) => {
  const { seller, request } = await checkoutFixture(t)
  const data = { channel: 'Langsung', name: 'Kasir', items: request.items, requestId: 'form-a' }
  await seller('record', { ...data, requestId: undefined }, 400)
  const [a, b] = await Promise.all([seller('record', data), seller('record', data)])
  assert.equal(a.id, b.id)
  await seller('record', { ...data, name: 'Nama berubah' }, 409)
  await seller('record', { ...data, requestId: 'form-b' }, 409)
  const next = await seller('record', { ...data, requestId: 'form-b', repeatOf: a.id })
  assert.notEqual(next.id, a.id)
  assert.equal((await seller('dashboard')).orders.length, 2)
  assert.deepEqual(await seller('notifications'), [])
})

test('Dua kasir, satu kunci, peringatan formulir serupa dan konfirmasi penjualan berbeda', async (t) => {
  const { seller, other, request } = await checkoutFixture(t)
  await other('access', { ...credentials, mode: 'login' })
  await seller('product', { ...prod, name: 'Kopi' })
  const products = (await seller('mitra')).products
  const items = products.map(({ id, price }) => ({ id, price, qty: 1 }))
  const body = {
    channel: 'Langsung',
    name: 'Pelanggan',
    items,
    requestId: 'kasir-a',
    canConfirmSimilar: true,
  }
  const [a, b] = await Promise.all([
    seller('record', body),
    other('record', { ...body, items: [...items].reverse() }),
  ])
  assert.ok(a.id && a.id === b.id)
  assert.equal([a, b].filter((row) => row.replayed).length, 1)
  await other('record', { ...body, items: request.items }, 409)
  const next = { ...body, requestId: 'kasir-b' }
  assert.deepEqual(await other('record', next), { similar: a.id })
  assert.equal((await seller('dashboard')).orders.length, 1)
  const confirm = { ...next, repeatOf: a.id }
  const [c, d] = await Promise.all([seller('record', confirm), other('record', confirm)])
  assert.ok(c.id && c.id !== a.id && c.id === d.id)
  assert.equal((await seller('dashboard')).orders.length, 2)
  await seller('access', { mode: 'logout' })
  await seller('access', { ...credentials, mode: 'login' })
  assert.deepEqual(await seller('record', body), { id: a.id, replayed: true })
})

test('Formulir berbeda dari dua kasir meminta konfirmasi sebelum menyimpan pesanan identik', async (t) => {
  let clock = Date.now()
  t.mock.method(Date, 'now', () => clock)
  const { seller, other, request } = await checkoutFixture(t)
  await other('access', { ...credentials, mode: 'login' })
  const data = { name: 'Pelanggan', channel: 'Langsung', items: request.items, canConfirmSimilar: true }
  const results = await Promise.all([
    seller('record', { ...data, requestId: 'a' }),
    other('record', { ...data, requestId: 'b' }),
  ])
  const { orders } = await seller('dashboard')
  assert.equal(orders.length, 1)
  assert.deepEqual(
    results.find((row) => row.similar),
    { similar: orders[0].id },
  )
  const third = await seller('record', { ...data, requestId: 'c', name: 'Tamu' })
  assert.ok(third.id && third.id !== orders[0].id)
  clock += 61000
  const next = await other('record', { ...data, requestId: 'd' })
  assert.ok(next.id && next.id !== orders[0].id)
})

test('Draf chat yang sama tetap mengarah ke satu pesanan walau dibuka dari dua formulir', async (t) => {
  const store = openSQLite(':memory:')
  t.after(() => store.close())
  const db = sqliteQueries(store)
  const draft = {
    channel: 'WhatsApp',
    name: 'Pelanggan',
    items: [{ id: 'a', qty: 1, price: 10000 }],
    ref: 'WhatsApp:uji:1',
  }
  const attempt = (sid, details) =>
    submission({ db, sid, store: { id: 's' }, target: 's', placing: false, b: { ...draft, ...details } })
  const first = await attempt('one', { requestId: 'first' })
  db.run("INSERT INTO orders(id) VALUES('original')")
  await first.save('original')
  assert.deepEqual(await attempt('two', { requestId: 'second' }), { id: 'original', replayed: true })
  await assert.rejects(attempt('three', { requestId: 'third', note: 'beda' }), { status: 409 })
})

test('Pembaruan ringan sesuai akun, status, katalog dan pesan baru', async (t) => {
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { seller, buyer, other, request, shop } = await checkoutFixture(t)
  const unchanged = { unchanged: true }
  const poll = (path, row) => path + '?since=' + row.revision
  const state = await buyer('state'),
    dash = await seller('dashboard'),
    mitra = await seller('mitra')
  assert.deepEqual(await buyer(poll('state', state)), unchanged)
  assert.deepEqual(await seller(poll('dashboard', dash)), unchanged)
  assert.deepEqual(await seller(poll('mitra', mitra)), unchanged)
  assert.equal((await other(poll('state', state))).buyer, null)
  await buyer(poll('dashboard', dash), undefined, 401)
  const { id } = await buyer('buy', { ...request, ...(await pickup(buyer, shop)) })
  const orders = await buyer(poll('state', state))
  assert.equal(orders.orders[0].id, id)
  assert.equal((await seller(poll('dashboard', dash))).orders[0].id, id)
  const path = 'chat?side=buyer&order=' + id + '&after='
  await seller('chat', { order: id, side: 'seller', body: 'Halo' })
  const first = await buyer(path + 0)
  assert.equal(first.messages.length, 1)
  const last = first.messages[0].id
  assert.deepEqual(await buyer(path + last), { messages: [], status: 'Baru' })
  await other(path + last, undefined, 403)
  const unread = await buyer(poll('state', orders))
  assert.equal(unread.orders[0].unread, 1)
  await buyer('chat', { order: id, side: 'buyer', seen: last })
  assert.equal((await buyer(poll('state', unread))).orders[0].unread, 0)
  await seller('chat', { order: id, side: 'seller', body: 'Baru' })
  await seller('status', { id, status: 'Batal' })
  const tail = await buyer(path + last)
  assert.equal(tail.status, 'Batal')
  assert.deepEqual(
    tail.messages.map((m) => m.body),
    ['Baru'],
  )
  assert.deepEqual(await seller(poll('mitra', mitra)), unchanged)
  await seller('product', { ...prod, name: 'Kedua' })
  assert.equal((await seller(poll('mitra', mitra))).products.length, 2)
  const fresh = await buyer('state')
  await buyer('buyer', { mode: 'logout' })
  assert.deepEqual((await buyer(poll('state', fresh))).orders, [])
})

test('Jeda per lapak hanya untuk pembatalan pembeli dan berakhir setelah 15 menit', async (t) => {
  const client = await setup(t, { DEMO: '0' })
  const seller = client(),
    buyer = client(),
    other = client()
  await seller('access', credentials)
  await seller('product', prod)
  await other('access', { ...credentials, username: 'tokolain' })
  await other('product', { ...prod, name: 'Kopi' })
  await buyer('buyer', {
    mode: 'register',
    name: 'Citra',
    phone: '081200003456',
    password: 'contoh12345',
  })
  const { products } = await buyer('state')
  const place = async (name, code = 200) => {
    const p = products.find((i) => i.name === name)
    return buyer(
      'buy',
      {
        ...(await pickup(buyer, p.shop)),
        confirmed: true,
        shop: p.shop,
        items: [{ id: p.id, price: p.price, qty: 1 }],
        note: 'Tanpa es',
      },
      code,
    )
  }
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const first = await place('Es Teh')
  await seller('status', { id: first.id, status: 'Batal' })
  for (let i = 0; i < 3; i++) {
    now += 60000
    const { id } = await place('Es Teh')
    const cancel = () => buyer('cancel', { id, reason: 'Jadwal saya berubah' }, null)
    assert.deepEqual((await Promise.all([cancel(), cancel()])).sort(), [200, 409])
    const order = (await seller('dashboard')).orders[0]
    assert.equal(order.cancel_reason, 'Jadwal saya berubah')
    assert.equal(order.pending, 0)
    assert.equal(order.note, 'Tanpa es')
  }
  assert.match((await place('Es Teh', 429)).error, /15 menit/)
  const coffee = await place('Kopi')
  await other('status', { id: coffee.id, status: 'Batal' })
  now += 14 * 60000
  assert.match((await place('Es Teh', 429)).error, /1 menit/)
  now += 60000
  await place('Es Teh')
})

test('Pesanan pelanggan diterima lapak yang tepat dan baru dihitung setelah selesai', async (t) => {
  const client = await setup(t, { DEMO: '0' })
  const seller = client(),
    buyer = client(),
    other = client()
  await seller('access', credentials)
  await seller('product', prod)
  const {
    products: [p],
    shops: [s],
  } = await buyer('state')
  const payload = {
    confirmed: true,
    name: 'Pembeli',
    shop: s.id,
    phone: '081200003456',
    items: [{ id: p.id, qty: 2, price: p.price }],
  }
  await buyer('buy', payload, 401)
  const account = { mode: 'register', phone: '081200003456', name: 'Citra', password: 'contoh12345' }
  await buyer('buyer', account)
  await buyer('buy', { ...payload, confirmed: false }, 400)
  assert.equal((await seller('dashboard')).orders.length, 0)
  await buyer('buy', { ...payload, items: [{ ...payload.items[0], price: 1 }] }, 400)
  const { id } = await buyer('buy', {
    ...payload,
    ...(await pickup(buyer, s.id)),
    name: 'Nama lain',
    phone: '081200003400',
  })
  await buyer('buy', payload, 409)
  const code = (await buyer('state')).orders[0].code
  assert.match(code, /^\d{6}$/)
  const entry = (await seller('dashboard')).orders[0]
  const receipt = 'receipt?id=' + id
  await seller(receipt, undefined, 404)
  await buyer(receipt, undefined, 404)
  assert.equal(entry.name, 'Citra')
  assert.equal(entry.phone, '6281200003456')
  assert.equal(entry.pending, 1)
  assert.ok(!Object.hasOwn(entry, 'code'))
  await seller('status', { id, status: 'Diproses', code: '000000' }, 400)
  await buyer('chat', { order: id, side: 'buyer', body: 'Halo' })
  await other('chat?order=' + id + '&side=seller', undefined, 403)
  await other('chat', { order: id, side: 'buyer', body: 'Halo' }, 403)
  await buyer('chat?order=' + id + '&side=seller', undefined, 403)
  assert.equal((await seller('dashboard')).orders[0].unread, 1)
  assert.equal((await seller('chat?order=' + id + '&side=seller'))[0].body, 'Halo')
  await seller('chat', { order: id, side: 'seller', body: 'Selamat pagi' })
  assert.equal((await buyer('state')).orders[0].unread, 1)
  await buyer('buyer', { mode: 'logout' })
  assert.equal((await buyer('state')).orders.length, 0)
  await buyer('buyer', { ...account, mode: 'login' })
  assert.equal((await buyer('state')).products[0].sold, 0)
  assert.equal((await seller('dashboard')).orders[0].id, id)
  await seller('pro/trial', {})
  await seller('recipe', recipe)
  await buyer('dashboard', undefined, 401)
  await other('access', { ...credentials, username: 'yuli' })
  assert.equal((await other('dashboard')).recipes.length, 0)
  assert.equal((await other('dashboard')).orders.length, 0)
  assert.deepEqual(await other('state'), { redirect: '/mitra' })
  await other('status', { id, status: 'Diproses' }, 400)
  await seller('status', { id, status: 'Diproses', code })
  await buyer('cancel', { id, reason: 'Jadwal saya berubah' }, 409)
  await seller('status', { id, status: 'Selesai' }, 409)
  await seller('status', { id, status: 'Selesai', received: true })
  await seller('status', { id, status: 'Selesai' }, 400)
  await seller('profile', { ...credentials, name: 'Nama baru' })
  const slip = await seller(receipt)
  assert.equal(slip.shop.name, credentials.name)
  assert.equal(slip.items[0].price, 6000)
  assert.equal(slip.name, 'Citra')
  assert.equal(slip.phone, undefined)
  assert.deepEqual(await buyer(receipt), slip)
  await other(receipt, undefined, 404)
  await client()(receipt, undefined, 401)
  const stranger = client()
  await stranger('buyer', { ...account, phone: '081200009876' })
  await stranger(receipt, undefined, 404)
  assert.equal((await buyer('state')).orders[0].status, 'Selesai')
  assert.equal((await buyer('state')).products[0].sold, 2)
  await buyer('chat', { order: id, side: 'buyer', body: 'Sudah' }, 400)
  const repeat = await buyer('buy', { ...payload, ...(await pickup(buyer, s.id)) })
  assert.equal((await buyer('state')).orders[0].code, null)
  await other('cancel', { id: repeat.id }, 401)
  await stranger('cancel', { id: repeat.id, reason: 'Jadwal saya berubah' }, 409)
  await buyer('cancel', { id: repeat.id }, 400)
  await buyer('cancel', { id: repeat.id, reason: 'Lainnya', detail: '    ' }, 400)
  await buyer('cancel', { id: repeat.id, reason: 'Lainnya', detail: 'a'.repeat(201) }, 400)
  await buyer('cancel', { id: repeat.id, reason: 'Lainnya', detail: '  Saya harus pergi  ' })
  await buyer('cancel', { id: repeat.id, reason: 'Jadwal saya berubah' }, 409)
  assert.equal((await seller('dashboard')).orders[0].cancel_reason, 'Saya harus pergi')
  assert.equal((await buyer('state')).orders[0].cancel_reason, 'Saya harus pergi')
  assert.equal((await other('dashboard')).orders.length, 0)
  await buyer('receipt?id=' + repeat.id, undefined, 404)
  assert.equal((await buyer('state')).orders[0].status, 'Batal')
  await seller('access', { mode: 'logout' })
  await seller('dashboard', undefined, 401)
  await seller('access', { ...credentials, mode: 'login' })
  assert.equal((await seller('dashboard')).recipes[0].name, recipe.name)
})

test('Lapak ditangguhkan menyembunyikan tujuan transfer, mempertahankan kode dan menyediakan tiket pengembalian', async (t) => {
  const operator = seedOperator(),
    client = await setup(t, { DEMO: '0' }, operator.initialize)
  const seller = client(),
    buyer = client(),
    other = client(),
    admin = client()
  const tool = (path, body, status = 200) =>
    admin('admin/' + path, body, status, { 'X-Jajanin-Admin': '1' })
  const login = operator.credentials()
  await tool('login', login)
  await seller('access', credentials)
  await seller('product', prod)
  const bank = { name: 'Bank Uji', number: '000999121', holder: 'Siti' }
  await seller('payment-settings', { password: credentials.password, delivery: false, bank })
  for (const [user, phone] of [
    [buyer, '081200003456'],
    [other, '081200003457'],
  ])
    await user('buyer', { mode: 'register', phone, name: 'Citra', password: 'contoh12345' })
  const { id: product, shop, price } = (await buyer('state')).products[0]
  const { id } = await buyer('buy', {
    shop,
    confirmed: true,
    ...(await pickup(buyer, shop)),
    method: 'Bank',
    items: [{ id: product, qty: 1, price }],
  })
  const read = 'payment?id=' + id
  const before = await buyer('state')
  assert.deepEqual((await buyer(read)).destination, bank)
  const { code } = (await tool('shops')).rows[0]
  const operatorAction = { operator: login.login, code }
  await tool('shop', {
    ...operatorAction,
    confirm: code,
    action: 'pause',
    paused: null,
    reason: 'Pemeriksaan transaksi',
  })
  const hidden = await buyer('state?since=' + before.revision)
  assert.equal(hidden.shops.length, 0)
  assert.equal(hidden.orders[0].unavailable, true)
  assert.equal(hidden.orders[0].shopName, credentials.name)
  assert.ok(before.orders[0].code)
  assert.equal(hidden.orders[0].code, before.orders[0].code)
  assert.equal((await buyer(read)).destination, null)
  assert.equal((await buyer(read)).unavailable, true)
  await buyer('payment', { id, action: 'report' })
  const report = { shop, orderId: id, note: 'Dana sudah dikirim sebelum penangguhan.' }
  await other('report-shop', report, 404)
  const ticket = await buyer('report-shop', report)
  await buyer('report-shop', report, 409)
  assert.equal((await tool('tickets')).rows[0].order_id, id)
  assert.deepEqual(await seller('tickets'), [])
  const { reported, destination } = await seller(read)
  assert.deepEqual(destination, bank)
  await seller('payment', { id, action: 'approve', reported })
  await seller('status', { id, status: 'Batal' }, 409)
  await seller('status', { id, status: 'Diproses', code: 'wrong' }, 400)
  const paid = (await buyer('state')).orders[0]
  assert.equal(paid.paystate, 'paid')
  assert.equal(paid.code, before.orders[0].code)
  const resolve = {
    ...operatorAction,
    id: ticket.id,
    reply: 'Pengembalian diverifikasi.',
    refund: id,
    confirm: id.slice(0, 6).toUpperCase(),
    paystate: 'paid',
  }
  await tool('resolve', { ...resolve, confirm: '' }, 409)
  await tool('resolve', { ...resolve, paystate: 'review' }, 409)
  assert.equal((await buyer('tickets'))[0].resolved, null)
  await tool('resolve', resolve)
  await tool('resolve', resolve, 409)
  assert.ok((await buyer('tickets'))[0].refunded)
  const refunded = (await buyer('state')).orders[0]
  assert.equal(refunded.status, 'Batal')
  assert.equal(refunded.code, null)
  assert.equal((await seller('dashboard')).orders[0].paystate, 'refunded')
  assert.equal((await tool('history')).rows[0].action, 'refund')
  await buyer(read, undefined, 409)
})

test('Pemilik memilih satu admin lama lewat server tanpa mengganti kata sandi, TOTP atau membuka hak akun lain', async () => {
  const raw = openSQLite(':memory:')
  try {
    const db = sqliteQueries(raw)
    const seed = seedOperator()
    await seed.initialize(raw)
    raw.exec("DELETE FROM operator_access; INSERT INTO operators VALUES('staf','legacy',0)")
    const before = db.one('SELECT * FROM operators WHERE login=?', 'penguji')
    assert.equal((await accessFor(db, 'penguji')).superuser, false)
    await assert.rejects(promoteFirst(db, 'hilang'), { status: 404 })
    await promoteFirst(db, 'penguji')
    assert.deepEqual(db.one('SELECT * FROM operators WHERE login=?', 'penguji'), before)
    assert.equal(db.one('SELECT COUNT(*) AS n FROM operator_sessions').n, 0)
    assert.equal((await accessFor(db, 'penguji')).superuser, true)
    assert.equal(await accessFor(db, 'staf'), null)
    await assert.rejects(promoteFirst(db, 'staf'), { status: 409 })
    assert.equal(db.one('SELECT action FROM operator_log').action, 'promote')
  } finally {
    raw.close()
  }
})

const adminClient =
  (client) =>
  (path, body, status = 200) =>
    client('admin/' + path, body, status, { 'X-Jajanin-Admin': '1' })
test('Undangan admin sekali pakai, izin per tindakan, perubahan izin dan akhir sesi staf', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const root = seedOperator(),
    client = await setup(t, { DEMO: '0' }, root.initialize)
  const admin = adminClient(client()),
    staff = adminClient(client()),
    visitor = adminClient(client())
  const auth = root.credentials()
  assert.equal((await admin('login', auth)).superuser, true)
  const manage = (fields, status) =>
    admin('users', { operator: auth.login, password: auth.password, ...fields }, status)
  const login = 'rani',
    password = 'Test panjang untuk staf 21!',
    invite = { action: 'invite', login, permissions: ['tickets', 'reply'] }
  await visitor('users', undefined, 401)
  await manage({ ...invite, login: auth.login }, 403)
  await manage({ ...invite, password: 'salah' }, 403)
  await manage({ ...invite, permissions: ['users'] }, 400)
  await manage({ ...invite, permissions: ['refund'] }, 400)
  await manage({ ...invite, superuser: true }, 403)
  const { token } = await manage(invite)
  await manage(invite, 409)
  const find = async () => (await admin('users?q=rani')).rows[0]
  const issued = await find()
  assert.equal(issued.status, 'invited')
  assert.equal(issued.token, undefined)
  await staff('enroll', { token, password: 'pendek' }, 400)
  const { secret } = await staff('enroll', { token, password })
  await staff('activate', { token, password, code: 'invalid' }, 400)
  const activate = { token, password, code: authenticatorCode(secret) }
  const responses = await Promise.all([
    staff('activate', activate, null),
    visitor('activate', activate, null),
  ])
  assert.deepEqual(responses.sort(), [200, 410])
  await visitor('enroll', { token, password }, 410)
  await staff('login', { login, password, code: activate.code }, 401)
  const enter = async (status = 200) => {
    now += 31000
    return staff('login', { login, password, code: authenticatorCode(secret) }, status)
  }
  const actor = await enter()
  assert.deepEqual(actor.permissions, ['tickets', 'reply'])
  assert.equal(actor.superuser, false)
  for (const page of ['shops', 'history', 'users']) await staff(page, undefined, 403)
  await staff('users', { operator: login, login, action: 'access', permissions: ['shops'] }, 403)
  await staff('shop', { operator: login, action: 'revoke' }, 403)
  await staff('shop', { operator: login, action: 'pause' }, 403)
  await staff('resolve', { operator: login, refund: 'o' }, 403)
  const seller = client()
  await seller('access', credentials)
  await seller('appeal', { reason: 'Bug atau error', note: 'Butuh bantuan penggunaan aplikasi' })
  const {
    rows: [ticket],
  } = await staff('tickets')
  await staff('resolve', {
    operator: login,
    code: ticket.code,
    id: ticket.id,
    reply: 'Silakan lihat panduan.',
  })
  const revision = (await find()).revision
  await manage({ login, action: 'access', revision, permissions: ['shops'] })
  await staff('session', undefined, 401)
  await manage({ login, action: 'disable', revision }, 409)
  await enter()
  await staff('tickets', undefined, 403)
  await staff('shops')
  await staff('shop', { operator: login, action: 'pause' }, 403)
  await manage({ login, action: 'disable', revision: (await find()).revision })
  await staff('shops', undefined, 401)
  await enter(403)
  await manage({ login, action: 'enable', revision: (await find()).revision })
  assert.deepEqual((await enter()).permissions, ['shops'])
  const log = await admin('history')
  for (const action of ['invite', 'activate', 'access', 'disable', 'enable'])
    assert.ok(log.rows.some((r) => r.action === action))
  const publicData = JSON.stringify([await admin('users'), log])
  for (const sensitive of [token, secret, password, auth.password, 'pending', 'sealed', 'digest'])
    assert.ok(!publicData.includes(sensitive))
})

test('Pembatalan dan kedaluwarsa undangan admin berlaku sampai langkah terakhir aktivasi', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const root = seedOperator(),
    client = await setup(t, { DEMO: '0' }, root.initialize)
  const admin = adminClient(client()),
    recipient = adminClient(client()),
    auth = root.credentials()
  await admin('login', auth)
  const login = 'admin-baru',
    password = 'test-activation-permissions-1!'
  const manage = (fields) =>
    admin('users', { operator: auth.login, password: auth.password, login, ...fields })
  const invite = () => manage({ action: 'invite', permissions: ['history'] })
  const first = await invite()
  const { secret } = await recipient('enroll', { token: first.token, password })
  const row = (await admin('users?q=baru')).rows[0]
  await manage({ action: 'cancel', revision: row.revision })
  await recipient('activate', { token: first.token, password, code: authenticatorCode(secret) }, 410)
  const next = await invite()
  assert.notEqual(next.token, first.token)
  now = next.expires + 1
  await recipient('enroll', { token: next.token, password }, 410)
})

test('Admin terpisah, TOTP sekali pakai, tiket, penangguhan dan pencabutan Pro tercatat', async (t) => {
  assert.equal(totp(Buffer.from('12345678901234567890'), 1), '287082')
  const operator = seedOperator(),
    client = await setup(t, { DEMO: '0' }, operator.initialize)
  const seller = client(),
    admin = client(),
    buyer = client()
  await seller('access', credentials)
  await seller('pro/trial', {})
  await buyer('buyer', {
    mode: 'register',
    name: 'Dewi',
    phone: '081211111111',
    password: 'buyer123456',
  })
  const headers = { 'X-Jajanin-Admin': '1' }
  const tool = (path, body, code = 200) => admin('admin/' + path, body, code, headers)
  await seller('admin/shops', undefined, 401, headers)
  await buyer('admin/tickets', undefined, 401, headers)
  await admin('admin/session', undefined, 401, { ...headers, cookie: 'jajan_admin=' + 'a'.repeat(64) })
  await admin('admin/login', operator.credentials(), 403)
  await admin('admin/login', operator.credentials(), 403, {
    ...headers,
    origin: 'https://other.invalid',
  })
  const auth = operator.credentials()
  await tool('login', { ...auth, password: 'invalid' }, 401)
  await tool('login', { ...auth, code: 'invalid' }, 401)
  await tool('login', auth)
  await tool('login', auth, 401)
  await admin('dashboard', undefined, 401)
  assert.equal((await tool('session')).login, auth.login)
  const {
    rows: [shop],
  } = await tool('shops?q=warung')
  assert.ok(shop.ends > Date.now())
  assert.equal(shop.phone, undefined)
  const { ends, code } = shop
  await seller('appeal', { reason: 'unknown', note: 'test' }, 400)
  const { id } = await seller('appeal', { reason: 'Bug atau error', note: 'CSV tidak bisa dibuka' })
  const {
    rows: [ticket],
  } = await tool('tickets')
  assert.equal(ticket.id, id)
  assert.equal(ticket.merchant, 1)
  const answer = { operator: auth.login, code, id, reply: 'Coba unduh ulang laporan CSV.' }
  await tool('resolve', { ...answer, id: 'wrong' }, 409)
  await tool('resolve', answer)
  await tool('resolve', answer, 409)
  assert.equal((await seller('tickets'))[0].reply, answer.reply)
  assert.deepEqual(await buyer('tickets'), [])
  assert.equal((await tool('tickets?status=done')).rows.length, 1)
  const revoke = {
    operator: auth.login,
    code,
    action: 'revoke',
    confirm: code,
    ends,
    reason: 'Atas permintaan pelapak',
  }
  await tool('shop', { ...revoke, operator: 'akun-lain' }, 401)
  await tool('shop', { ...revoke, confirm: '' }, 400)
  await tool('shop', { ...revoke, ends: 0 }, 409)
  await tool('shop', revoke)
  await tool('shop', revoke, 409)
  assert.equal((await seller('dashboard')).pro.active, false)
  await seller('pro/trial', {}, 409)
  await seller('recipe', recipe, 403)
  await tool('shop', { ...revoke, action: 'pause', paused: null })
  const paused = (await tool('shops')).rows[0].paused
  assert.ok(paused)
  await tool('shop', { ...revoke, action: 'resume', paused })
  assert.equal((await tool('history')).rows.length, 4)
  await tool('logout', {})
  await tool('shops', undefined, 401)
})

test('Satu peran per sesi termasuk demo, tanpa akses silang riwayat dan struk', async (t) => {
  const client = await setup(t)
  const call = client()
  const account = { mode: 'register', phone: '081200003456', name: 'Citra', password: 'contoh12345' }
  const demo = { mode: 'demo', id: 'contoh-1' }
  await call('buyer', account)
  assert.deepEqual(await call('mitra'), { buyer: true, owner: null, shops: [] })
  await call('access', demo, 403)
  await call('access', credentials, 403)
  await call('dashboard', undefined, 401)
  const product = (await call('state')).products.find((p) => p.shop === demo.id)
  const payload = {
    confirmed: true,
    shop: demo.id,
    requestId: 'demo-buy',
    items: [{ id: product.id, qty: 1, price: product.price }],
  }
  await call('buy', { ...payload, requestId: undefined }, 400)
  await call('buy', payload, 409)
  const fromMetro = (shop) => ({
    shop,
    position: { lat: -5.113, lng: 105.307, accuracy: 17, timestamp: Date.now() },
  })
  const other = client()
  await other('buyer', { ...account, phone: '081211114444' })
  for (const shop of ['contoh-9', 'jasa-Jakarta-0'])
    assert.match((await other('location', fromMetro(shop), 403)).error, /30 km/)
  payload.ticket = (await call('location', locationAtShop(demo.id))).ticket
  const simulated = await call('buy', payload)
  await call('buy', { ...payload, requestId: 'another-demo' }, 409)
  await call('reviews', { order: simulated.id, stars: 5 }, 403)
  assert.deepEqual(await call('buy', payload), { ...simulated, replayed: true })
  const receipt = 'receipt?id=' + simulated.id
  assert.equal((await call(receipt)).shop.example, 1)
  await call('buyer', { mode: 'logout' })
  await call('access', demo)
  await call('pro/trial', {}, 403)
  await call('notifications', undefined, 401)
  const portal = await call('mitra')
  assert.equal(portal.owner.id, demo.id)
  assert.ok(portal.products.length > 0 && portal.products.every((p) => p.shop === demo.id))
  assert.equal(portal.orders, undefined)
  const login = { ...account, mode: 'login' }
  await call('buyer', login, 403)
  await call('buyer', account, 403)
  await call('buy', payload, 401)
  await call(receipt, undefined, 404)
  assert.equal((await call('dashboard')).orders.length, 0)
  await call('recipe', recipe)
  await call('access', { mode: 'logout' })
  await call('access', demo)
  assert.equal((await call('dashboard')).recipes.length, 0)
  await call('access', { mode: 'logout' })
  await call('access', credentials)
  await call('buyer', login, 403)
  await call('buy', payload, 401)
  await call('access', demo, 409)
  assert.deepEqual(await call('state'), { redirect: '/mitra' })
  await call('access', { mode: 'logout' })
  await call('buyer', login)
  await call('access', { ...credentials, mode: 'login' }, 403)
  assert.equal((await call('state')).owner, null)
  assert.equal((await call('state')).orders[0].id, simulated.id)
})

test('Verifikasi webhook dan penolakan akun yang tidak terdaftar', async (t) => {
  const secret = 'secret'
  const client = await setup(t, {
    META_APP_SECRET: secret,
    DEMO: '0',
    META_VERIFY_TOKEN: 'token',
    META_ACCOUNTS: JSON.stringify({ wa: 'test', ig: 'test' }),
  })
  const seller = client()
  await seller('access', credentials)
  await seller('product', prod)
  const wa = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: 'wa' },
              messages: [
                { from: '6281212345678', id: '1', type: 'text', text: { body: 'pesan 2 es teh' } },
              ],
            },
          },
        ],
      },
    ],
  }
  await seller('meta', wa, 403)
  const post = (body) =>
    seller('meta', body, 200, {
      'x-hub-signature-256':
        'sha256=' + createHmac('sha256', secret).update(JSON.stringify(body)).digest('hex'),
    })
  await post(wa)
  assert.equal((await seller('dashboard')).inbox.length, 0)
  assert.equal(await seller('meta?hub.mode=subscribe&hub.verify_token=token&hub.challenge=123'), 123)
})

test('Draf dari kedua saluran masuk satu kali per pesan', async () => {
  const db = new DatabaseSync(':memory:')
  db.exec(
    "CREATE TABLE shops(id TEXT,example INTEGER); INSERT INTO shops VALUES('shopA',0),('shopB',0);CREATE TABLE inbox(ref TEXT PRIMARY KEY,shop TEXT,channel TEXT,sender TEXT,body TEXT,parsed TEXT,created INTEGER)",
  )
  const accounts = { wa: 'shopA', ig: 'shopB' }
  const wa = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: 'wa' },
              contacts: [{ wa_id: '628129999999', profile: { name: 'Rini' } }],
              messages: [
                { from: '628129999999', id: '1', type: 'text', text: { body: 'pesan 2 es teh' } },
              ],
            },
          },
        ],
      },
    ],
  }
  const ig = {
    object: 'instagram',
    entry: [
      {
        id: 'ig',
        messaging: [
          { sender: { id: 'buLia' }, message: { mid: '1', text: 'Mau bakso 3' } },
          { sender: { id: 'ig' }, message: { is_echo: true, mid: '2', text: 'bakso' } },
          { sender: { id: 'Lia' }, message: { mid: '3', text: 'Halo' } },
        ],
      },
    ],
  }
  for (const m of [wa, wa, ig, ig]) await ingest(sqliteQueries(db), m, accounts, () => menu)
  const rows = db.prepare('SELECT * FROM inbox ORDER BY shop').all()
  assert.equal(rows.length, 2)
  assert.deepEqual(JSON.parse(rows[0].parsed), {
    name: 'Rini',
    phone: '628129999999',
    items: [{ id: 'c', qty: 2 }],
    note: '',
  })
  assert.deepEqual(JSON.parse(rows[1].parsed).items, [{ id: 'b', qty: 3 }])
  assert.equal(rows[1].channel, 'Instagram')
  db.close()
})

test('Data contoh terpisah per sesi', async (t) => {
  const client = await setup(t)
  const a = client(),
    b = client()
  for (const call of [a, b]) await call('access', { mode: 'demo', id: 'contoh-1' })
  await a('recipe', recipe)
  assert.equal((await b('dashboard')).recipes.length, 0)
  const x = await a('mitra')
  const p = x.products[0]
  const { id } = await a('record', {
    requestId: 'demo-record',
    channel: 'Langsung',
    name: 'Contoh',
    items: [{ ...p, qty: 4 }],
  })
  await a('status', { id, status: 'Batal' })
  assert.equal((await a('mitra')).products[0].sold, p.sold)
  assert.equal((await b('dashboard')).orders.length, 0)
})
test('Validasi katalog jasa, lokasi, profil dan batas akses', async (t) => {
  const client = await setup(t, { DEMO: '0' })
  const merchant = client()
  const profile = { ...credentials, province: 'Lampung', kind: 'Jasa', lat: -5.41, lng: 105.2 }
  await merchant('access', profile, 400)
  await merchant('access', { ...profile, city: 'Metro', lat: 78 }, 400)
  await merchant('access', { ...profile, city: 'Metro' })
  await merchant('product', prod, 400)
  const item = {
    name: 'Cuci sepatu',
    price: 35000,
    category: 'Cuci sepatu',
    unit: 'pasang',
    duration: '2 hari',
    description: 'Cuci dan kering',
  }
  await merchant('product', { ...item, photo: 'data:image/webp;base64,ZWVl' }, 400)
  await merchant('product', item)
  await merchant('profile', { ...profile, city: 'Bandar Lampung' })
  const state = await client()('state')
  assert.equal(state.shops[0].city, 'Bandar Lampung')
  assert.equal(state.products[0].description, item.description)
  await client()('profile', { ...profile, city: 'Metro' }, 403)
  await merchant('profile', { ...profile, city: 'Metro', kind: 'Makanan' }, 400)
  await merchant('profile', { ...profile, city: 'Metro' }, 403, {
    origin: 'https://bukan-situs.invalid',
  })
})
