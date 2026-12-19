import { createHash, randomUUID } from 'node:crypto'
import { authenticate, check, str, publicShop } from './market.js'
import { notify } from './notifications.js'
import { checkTrade, canTrade } from './safety.js'
import { orderDetails, total } from '../src/domain.js'

// Keep large images and payment instructions off catalog and order-list responses.
export const checkoutTables = [
  'CREATE TABLE IF NOT EXISTS order_submissions(request_key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, orderId TEXT UNIQUE NOT NULL REFERENCES orders(id))',
  'CREATE TABLE IF NOT EXISTS order_intents(intent_key TEXT PRIMARY KEY, draft_key TEXT UNIQUE, fingerprint TEXT NOT NULL, orderId TEXT UNIQUE NOT NULL REFERENCES orders(id), created BIGINT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS recent_intents ON order_intents(fingerprint,created DESC)',
  "CREATE INDEX IF NOT EXISTS active_customer_orders ON orders(customer) WHERE scope=shop AND status IN ('Baru','Diproses')",
  'CREATE TABLE IF NOT EXISTS shop_checkout(shop TEXT PRIMARY KEY REFERENCES shops(id), revision TEXT NOT NULL, delivery INTEGER NOT NULL, bank TEXT, qris TEXT)',
  'CREATE TABLE IF NOT EXISTS order_checkout(orderId TEXT PRIMARY KEY REFERENCES orders(id), method TEXT NOT NULL, paystate TEXT NOT NULL, destination TEXT, proof TEXT, reported BIGINT, verified BIGINT, delivery INTEGER NOT NULL, address TEXT, lat DOUBLE PRECISION, lng DOUBLE PRECISION, distance INTEGER NOT NULL)',
]
export const summaryFields = 'c.method,c.paystate,c.delivery,c.address,c.lat,c.lng,c.distance'
export const orderJoin = ' FROM orders LEFT JOIN order_checkout c ON c.orderId=orders.id '

const hash = (fields) => createHash('sha256').update(JSON.stringify(fields)).digest('hex')

// Keep the original session/ticket mapping for already-open clients and old retries.
function legacySubmission(sid, placing, store, b) {
  const online = placing && !store.example
  const nonce = online ? b.ticket : b.requestId
  if (!nonce) return null
  const key = hash([sid, placing, str(nonce, 64, true)])
  const fingerprint = hash([
    key,
    store.id,
    b.items.map(({ id, price, qty }) => [id, price, qty]),
    b.note,
    ...(online ? [b.method, b.fulfillment, b.address] : []),
    ...(!placing ? [b.name, b.phone, b.channel, b.ref] : []),
  ])
  return { key, fingerprint }
}

// The transaction locks the buyer (buy) or shop (record) before reading these
// keys. Both mappings, the draft archive, and the order commit together.
export async function submission({ db, sid, placing, buyer, store, target, b }) {
  const online = placing && !store.example
  if (!online) check(b.requestId, 'Muat ulang formulir sebelum menyimpan pesanan.')
  const legacy = legacySubmission(sid, placing, store, b)
  const actor = placing ? ['buyer', buyer.id] : ['seller', target]
  const intent = b.requestId == null ? null : hash([...actor, str(b.requestId, 64, true)])
  const draft = !placing && b.ref ? hash([target, str(b.ref, 512, true)]) : null
  const fingerprint = hash([actor, orderDetails(b, placing)])
  const conflict = 'Transaksi ini sudah dikirim dengan detail berbeda. Periksa daftar pesanan.'
  const prior =
    legacy &&
    (await db.one(
      'SELECT orderId AS id,fingerprint FROM order_submissions WHERE request_key=?',
      legacy.key,
    ))
  const matches = intent
    ? await db.all(
        'SELECT orderId AS id,fingerprint FROM order_intents WHERE intent_key=? OR draft_key=?',
        intent,
        draft,
      )
    : []
  if (matches.length) {
    const [match] = matches
    check(
      matches.length === 1 && match.fingerprint === fingerprint && (!prior || prior.id === match.id),
      conflict,
      409,
    )
    return { id: match.id, replayed: true }
  }
  if (prior) {
    check(prior.fingerprint === legacy.fingerprint, conflict, 409)
    return { id: prior.id, replayed: true }
  }

  // Separate till forms can represent two legitimate identical purchases.
  // Only warn about a recent manual entry, never merge them by amount alone.
  if (!placing && !draft) {
    const recent = await db.one(
      "SELECT o.id FROM order_intents i JOIN orders o ON o.id=i.orderId WHERE i.fingerprint=? AND i.created>=? AND o.scope=? AND o.status<>'Batal' ORDER BY i.created DESC,o.id DESC LIMIT 1",
      fingerprint,
      Date.now() - 60000,
      target,
    )
    if (recent && recent.id !== b.repeatOf) {
      // Older clients assume any successful response means an order was saved.
      check(
        b.canConfirmSimilar === true,
        'Pesanan serupa sudah tercatat. Muat ulang dan periksa daftar pesanan.',
        409,
      )
      return { similar: recent.id }
    }
  }
  return {
    async save(id) {
      if (legacy)
        await db.run(
          'INSERT INTO order_submissions(request_key,fingerprint,orderId) VALUES(?,?,?)',
          legacy.key,
          legacy.fingerprint,
          id,
        )
      if (intent)
        await db.run(
          'INSERT INTO order_intents(intent_key,draft_key,fingerprint,orderId,created) VALUES(?,?,?,?,?)',
          intent,
          draft,
          fingerprint,
          id,
          Date.now(),
        )
    },
  }
}

const rad = Math.PI / 180
export function meters(a, b) {
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lng - b.lng) * rad) / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, h)))
}
function withinRange(shop, point) {
  check(Number.isFinite(shop.lat) && Number.isFinite(shop.lng), 'Lapak belum memasang pin lokasi.')
  const distance = meters(shop, point)
  check(
    distance <= 30000,
    'Posisimu lebih dari 30 km dari lapak ini. Pilih lapak yang lebih dekat.',
    403,
  )
  return Math.ceil(distance)
}
export function image(value, maxBytes) {
  check(
    typeof value === 'string' &&
      (maxBytes ? value.length <= 23 + 4 * Math.ceil(maxBytes / 3) : value.length < 900000) &&
      /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(value),
    'Gunakan gambar yang valid.',
  )
  const bytes = Buffer.from(value.slice(23), 'base64')
  if (maxBytes) check(bytes.length <= maxBytes, 'Logo maksimal 1 MB.', 413)
  check(
    bytes.length >= 30 &&
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP' &&
      bytes.readUInt32LE(4) === bytes.length - 8,
    'Gambar rusak.',
  )
  // Browsers may add a VP8X header and color profile. Keep only one static frame.
  let frame
  for (let offset = 12; offset < bytes.length;) {
    check(offset + 8 <= bytes.length, 'Gambar rusak.')
    const size = bytes.readUInt32LE(offset + 4)
    const end = offset + 8 + size + (size % 2)
    check(end <= bytes.length, 'Gambar rusak.')
    const format = bytes.toString('latin1', offset, offset + 4)
    if (format === 'VP8 ' || format === 'VP8L') {
      check(!frame && size >= 10, 'Gambar rusak.')
      frame = bytes.subarray(offset, end)
    } else check(['VP8X', 'ICCP', 'EXIF', 'XMP '].includes(format), 'Gunakan satu gambar statis.')
    offset = end
  }
  check(frame, 'Gambar rusak.')
  let width, height
  if (frame[3] === 32 && frame.readUIntLE(11, 3) === 0x2a019d) {
    width = frame.readUInt16LE(14) & 16383
    height = frame.readUInt16LE(16) & 16383
  } else if (frame[3] === 76 && frame[8] === 47) {
    width = (frame.readUInt32LE(9) & 16383) + 1
    height = ((frame.readUInt32LE(9) >>> 14) & 16383) + 1
  }
  check(width >= 32 && height >= 32 && width <= 1600 && height <= 1600, 'Ukuran gambar tidak valid.')
  const clean = Buffer.concat([Buffer.from('RIFF0000WEBP'), frame])
  clean.writeUInt32LE(clean.length - 8, 4)
  return 'data:image/webp;base64,' + clean.toString('base64')
}

async function options(db, shop) {
  const s = await db.one('SELECT * FROM shop_checkout WHERE shop=?', shop)
  return {
    revision: s?.revision || '',
    delivery: !!s?.delivery,
    bank: s?.bank ? JSON.parse(s.bank) : null,
    qris: s?.qris || null,
  }
}
export async function settings({ db, owner, b, limit, ip, route }) {
  check(owner && !owner.example, 'Masuk sebagai pemilik lapak.', 403)
  if (route === 'GET /api/payment-settings') return options(db, owner.id)
  const { username } = await db.one('SELECT username FROM shops WHERE id=?', owner.id)
  const id = await authenticate({
    db,
    b: { mode: 'login', username, password: b.password },
    limit,
    ip,
    buyer: false,
  })
  check(id === owner.id, 'Kata sandi salah.', 403)
  const bank = b.bank
    ? {
        name: str(b.bank.name, 40, true),
        number: str(b.bank.number, 24, true),
        holder: str(b.bank.holder, 80, true),
      }
    : null
  if (bank) check(/^\d{5,24}$/.test(bank.number), 'Nomor rekening harus 5 hingga 24 digit.')
  const qris = b.qris ? image(b.qris) : null
  await db.run(
    'INSERT INTO shop_checkout(shop,revision,delivery,bank,qris) VALUES(?,?,?,?,?) ON CONFLICT(shop) DO UPDATE SET revision=excluded.revision,delivery=excluded.delivery,bank=excluded.bank,qris=excluded.qris',
    id,
    randomUUID(),
    b.delivery === true ? 1 : 0,
    bank ? JSON.stringify(bank) : null,
    qris,
  )
  return { ok: true }
}

// A short-lived check is bound to a single logged-in buyer, session and shop.
// Browser coordinates remain self-reported, even with a server-issued ticket.
export function locationChecks() {
  const recent = new Map()
  const historyKey = (buyer, shop) => (shop.example ? 'demo:' + buyer.id : buyer.id)
  const expire = setInterval(() => {
    const cutoff = Date.now() - 600000
    for (const [key, value] of recent) if (value.seen < cutoff) recent.delete(key)
  }, 60000)
  expire.unref()
  return {
    close: () => {
      clearInterval(expire)
      recent.clear()
    },
    async locate({ db, b, buyer, sid, shopById, limit }) {
      check(buyer, 'Masuk sebagai pembeli.', 401)
      limit('gps:' + buyer.id, 20)
      const shop = await shopById(b.shop)
      check(shop, 'Lapak tidak tersedia.')
      await checkTrade(db, shop)
      const { lat, lng, accuracy, timestamp } = b.position || {}
      const now = Date.now()
      check(
        [lat, lng, accuracy, timestamp].every(Number.isFinite) &&
          Math.abs(lat) <= 90 &&
          Math.abs(lng) <= 180,
        'Lokasi GPS tidak valid.',
      )
      check(
        accuracy > 0 && accuracy <= 200,
        'Akurasi GPS harus 200 m atau lebih baik. Aktifkan lokasi presisi.',
      )
      check(
        timestamp >= now - 60000 && timestamp <= now + 10000,
        'Lokasi kedaluwarsa. Cek jam perangkat dan perbarui GPS.',
      )
      const point = { lat, lng }
      const history = historyKey(buyer, shop)
      const previous = recent.get(history)
      const fixes = previous?.fixes || new Map()
      const key = sid + ':' + shop.id
      fixes.delete(key)
      if (previous && now - previous.seen < 600000) {
        check(
          meters(point, previous.point) <= 1000 + Math.max(0, now - previous.seen) * 0.06,
          'Perpindahan lokasi tidak wajar. Periksa GPS dan coba lagi nanti.',
          403,
        )
      }
      // An out-of-range fix must still count when checking the next movement.
      recent.set(history, { point, seen: now, fixes })
      const distance = withinRange(shop, point)
      const config = await options(db, shop.id)
      const ticket = randomUUID()
      const expires = timestamp + 120000
      // Two checkout screens can be open at different shops or on two devices.
      if (fixes.size >= 2) fixes.delete(fixes.keys().next().value)
      fixes.set(key, {
        point,
        sid,
        shop: shop.id,
        revision: config.revision,
        seen: now,
        ticket,
        expires,
      })
      return {
        ticket,
        distance,
        expires,
        delivery: config.delivery,
        bank: config.bank,
        qris: config.qris,
      }
    },
    async order({ db, buyer, sid, store, b, id }) {
      const fixes = recent.get(historyKey(buyer, store))?.fixes
      const key = sid + ':' + store.id
      const fix = fixes?.get(key)
      check(
        fix &&
          fix.ticket &&
          fix.ticket === b.ticket &&
          fix.sid === sid &&
          fix.shop === store.id &&
          fix.expires > Date.now(),
        'Perbarui lokasi sebelum memesan.',
        409,
      )
      const distance = withinRange(store, fix.point)
      if (store.example) {
        fixes.delete(key)
        return
      }
      const config = await options(db, store.id)
      check(
        config.revision === fix.revision,
        'Pengaturan lapak berubah. Perbarui lokasi dan cek ulang pembayaran.',
        409,
      )
      const method = b.method
      check(
        method === 'COD' || (method === 'QRIS' && config.qris) || (method === 'Bank' && config.bank),
        'Metode pembayaran tidak tersedia.',
      )
      check(
        b.fulfillment === 'pickup' || (b.fulfillment === 'delivery' && config.delivery),
        'Pilihan pengantaran tidak tersedia.',
      )
      const delivery = b.fulfillment === 'delivery'
      const address = delivery ? str(b.address, 250, true) : null
      check(!delivery || address.length >= 5, 'Lengkapi alamat dan patokan pengantaran.')
      const destination =
        method === 'Bank' ? JSON.stringify(config.bank) : method === 'QRIS' ? config.qris : null
      await db.run(
        'INSERT INTO order_checkout(orderId,method,paystate,destination,delivery,address,lat,lng,distance) VALUES(?,?,?,?,?,?,?,?,?)',
        id,
        method,
        method === 'COD' ? 'cod' : 'unpaid',
        destination,
        delivery ? 1 : 0,
        address,
        delivery ? fix.point.lat : null,
        delivery ? fix.point.lng : null,
        distance,
      )
      fixes.delete(key)
    },
  }
}

export async function payment({ db, b, route, searchParams, buyer, scope, limit, touch }) {
  const read = route === 'GET /api/payment'
  const id = str(read ? searchParams.get('id') : b.id, 64, true)
  check(scope || buyer, 'Masuk dulu.', 401)
  // All writes take the order lock first, just like status transitions.
  const order = await db.one(
    'SELECT customer,scope,shop,items,status FROM orders WHERE id=? AND (customer=? OR scope=?)' +
      (read ? '' : db.lock),
    id,
    buyer?.id || null,
    scope || null,
  )
  check(order, 'Pembayaran tidak tersedia.', 404)
  const row = await db.one('SELECT * FROM order_checkout WHERE orderId=?', id)
  check(row && row.method !== 'COD' && order.status === 'Baru', 'Periksa kembali status pesanan.', 409)
  if (read) {
    const unavailable =
      !!buyer &&
      !(await canTrade(db, await db.one('SELECT ' + publicShop + ' FROM shops WHERE id=?', order.shop)))
    return {
      id,
      method: row.method,
      paystate: row.paystate,
      proof: row.proof,
      total: total(JSON.parse(order.items)),
      unavailable,
      destination: unavailable
        ? null
        : row.method === 'Bank'
          ? JSON.parse(row.destination)
          : row.destination,
      reported: row.reported,
    }
  }
  if (b.action === 'report') {
    check(buyer && buyer.id === order.customer, 'Hanya pembeli yang dapat melaporkan pembayaran.', 403)
    check(['unpaid', 'retry'].includes(row.paystate), 'Pembayaran sudah dilaporkan.', 409)
    limit('proof:' + buyer.id, 10, 600000)
    const proof = b.proof ? image(b.proof) : null
    await db.run(
      "UPDATE order_checkout SET paystate='review', proof=?,reported=? WHERE orderId=?",
      proof,
      Math.max(Date.now(), (row.reported || 0) + 1),
      id,
    )
    await notify(db, 'dash:' + order.scope, id, 'review')
  } else {
    check(scope && scope === order.scope, 'Hanya lapak terkait yang bisa memeriksa dana.', 403)
    check(
      row.paystate === 'review' && b.reported === row.reported,
      'Muat ulang laporan pembayaran.',
      409,
    )
    check(b.action === 'approve' || b.action === 'reject')
    const paid = b.action === 'approve'
    await db.run(
      'UPDATE order_checkout SET paystate=?,verified=?,proof=NULL WHERE orderId=?',
      paid ? 'paid' : 'retry',
      paid ? Date.now() : null,
      id,
    )
    await notify(db, 'buyer:' + order.customer, id, paid ? 'paid' : 'retry')
  }
  touch(order)
  return { ok: true }
}

export async function gateStatus(db, id, status, received) {
  const payment = await db.one('SELECT method,paystate FROM order_checkout WHERE orderId=?', id)
  if (!payment) return
  if (status === 'Batal') {
    check(
      !['review', 'paid'].includes(payment.paystate),
      'Pembayaran sedang diperiksa atau sudah diterima. Hubungi pihak terkait.',
      409,
    )
  } else if (payment.method !== 'COD') {
    check(payment.paystate === 'paid', 'Konfirmasi dana masuk sebelum memproses pesanan.', 409)
  } else if (status === 'Selesai') {
    check(received === true, 'Konfirmasi pembayaran COD saat serah terima.', 409)
    await db.run("UPDATE order_checkout SET paystate='paid',verified=? WHERE orderId=?", Date.now(), id)
  }
  if (status === 'Batal' || status === 'Selesai')
    await db.run(
      'UPDATE order_checkout SET address=NULL,lat=NULL,lng=NULL,proof=NULL,destination=NULL WHERE orderId=?',
      id,
    )
}
