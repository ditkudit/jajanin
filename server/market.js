import { randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import regions from './regions.json' with { type: 'json' }

const derive = promisify(scrypt)
export const publicShop = 'id,name,city,area,phone,example,province,kind,address,lat,lng,about,hours'
export function check(valid, message = 'Periksa kembali isianmu.', status = 400) {
  if (!valid) throw Object.assign(new Error(message), { status })
}
export function str(value, max, required = false) {
  check(typeof value === 'string' && value.trim().length <= max && (!required || value.trim()))
  return value.trim()
}
export function num(value, min = 0, max = 1000000000) {
  check(Number.isInteger(value) && value >= min && value <= max)
  return value
}
export function phoneNumber(input) {
  const phone = str(input, 24, true)
    .replace(/[\s()-]/g, '')
    .replace(/^\+62/, '62')
    .replace(/^0/, '62')
  check(/^628\d{7,12}$/.test(phone), 'Gunakan nomor WhatsApp Indonesia yang valid.')
  return phone
}
export function profile(b) {
  const province = str(b.province, 60, true),
    city = str(b.city, 75, true)
  check(
    Object.hasOwn(regions, province) && regions[province].includes(city),
    'Pilih kota atau kabupaten di provinsi tersebut.',
  )
  check(['Makanan', 'Jasa'].includes(b.kind), 'Pilih jenis usaha.')
  const lat = Number(b.lat),
    lng = Number(b.lng)
  check(
    lat >= -12 && lat <= 7 && lng >= 94 && lng <= 142 && String(b.lat ?? '').trim(),
    'Gunakan titik lokasi di Indonesia.',
  )
  return [
    str(b.name, 60, true),
    city,
    str(b.area, 60, true),
    phoneNumber(b.phone),
    province,
    b.kind,
    str(b.address, 240, true),
    Number(lat.toFixed(6)),
    Number(lng.toFixed(6)),
    str(b.about ?? '', 500),
    str(b.hours ?? '', 120),
  ]
}

export function upgrade(db, file) {
  const cols = (table) =>
    db
      .prepare('PRAGMA table_info(' + table + ')')
      .all()
      .map((c) => c.name)
  // Snapshot the pre-marketplace database once, next to the private database and outside dist.
  if (
    file !== ':memory:' &&
    !cols('shops').includes('kind') &&
    db.prepare('SELECT 1 FROM shops LIMIT 1').get()
  ) {
    db.prepare('VACUUM INTO ?').run(file + '.before-market-' + Date.now() + '.bak')
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const [table, fields] of Object.entries({
      shops: {
        province: "TEXT DEFAULT ''",
        kind: "TEXT DEFAULT 'Makanan'",
        address: "TEXT DEFAULT ''",
        lat: 'REAL',
        lng: 'REAL',
        about: "TEXT DEFAULT ''",
        hours: "TEXT DEFAULT ''",
      },
      products: { description: "TEXT DEFAULT ''", unit: "TEXT DEFAULT ''", duration: "TEXT DEFAULT ''" },
      sessions: { buyer: 'TEXT', guest: 'TEXT' },
    })) {
      const keys = cols(table)
      for (const [name, type] of Object.entries(fields))
        if (!keys.includes(name)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + type)
    }
    db.exec(
      [
        'CREATE TABLE IF NOT EXISTS buyers(id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL, password TEXT NOT NULL)',
        'CREATE TABLE IF NOT EXISTS confirmations(orderId TEXT PRIMARY KEY REFERENCES orders(id), code TEXT NOT NULL)',
        'CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, orderId TEXT NOT NULL REFERENCES orders(id), side TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER DEFAULT 0)',
        'CREATE INDEX IF NOT EXISTS thread_order ON messages(orderId,id)',
        'CREATE INDEX IF NOT EXISTS expiration ON sessions(expires)',
        "UPDATE shops SET province=CASE city WHEN 'Bandung' THEN 'Jawa Barat' WHEN 'Surabaya' THEN 'Jawa Timur' WHEN 'Jakarta' THEN 'Daerah Khusus Ibukota Jakarta' ELSE '' END WHERE province='' AND city IN ('Bandung','Jakarta','Surabaya')",
      ].join(';'),
    )
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

// Only use the forwarded address when the app is behind its configured HTTPS proxy.
export function limiter() {
  const buckets = new Map()
  let sweep = 0
  return (key, max, period = 60000) => {
    const now = Date.now()
    if (now > sweep) {
      for (const [k, b] of buckets) if (b.end <= now) buckets.delete(k)
      sweep = now + 60000
    }
    let bucket = buckets.get(key)
    if (!bucket || bucket.end <= now) {
      check(buckets.size < 30000, 'Layanan sibuk. Coba lagi nanti.', 429)
      bucket = { count: 0, end: now + period }
      buckets.set(key, bucket)
    }
    if (++bucket.count > max) {
      const retryAfter = Math.ceil((bucket.end - now) / 1000)
      throw Object.assign(
        new Error('Terlalu banyak percobaan. Coba lagi dalam ' + retryAfter + ' detik.'),
        { status: 429, retryAfter },
      )
    }
  }
}
export async function authenticate({ b, db, limit, ip, buyer }) {
  check(['login', 'register'].includes(b.mode))
  limit('access:' + ip, 18)
  const login = buyer ? phoneNumber(b.phone) : str(b.username, 36, true).toLowerCase()
  if (!buyer) check(/^[a-z0-9._-]{3,36}$/.test(login), 'Nama pengguna minimal 3 karakter tanpa spasi.')
  limit('identity:' + login, 8)
  const password = str(b.password, 128, true)
  const found = await db.one(
    buyer
      ? 'SELECT id,password FROM buyers WHERE phone=?'
      : 'SELECT id,password FROM shops WHERE username=?',
    login,
  )
  if (b.mode === 'login') {
    const key = await derive(password, found?.id || 'missing', 64)
    check(
      found && timingSafeEqual(key, Buffer.from(found.password, 'hex')),
      'Identitas atau kata sandi salah.',
      401,
    )
    return found.id
  }
  limit('register:' + ip, 6, 600000)
  check(password.length >= 10, 'Gunakan setidaknya 10 karakter untuk kata sandi.')
  const fields = buyer ? [str(b.name, 80, true), login] : [...profile(b), login]
  const id = randomUUID()
  const key = (await derive(password, id, 64)).toString('hex')
  const sql = buyer
    ? 'INSERT INTO buyers(id,name,phone,password) VALUES(?,?,?,?)'
    : 'INSERT INTO shops(id,name,city,area,phone,province,kind,address,lat,lng,about,hours,username,password) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  check(
    await db.run(sql + ' ON CONFLICT DO NOTHING', id, ...fields, key),
    'Akun tidak dapat dibuat. Coba masuk jika sudah terdaftar.',
  )
  return id
}

export async function chat({ db, scope, buyer, route, b, query, limit, ip, touch, announce }) {
  const read = route === 'GET /api/chat'
  const typing = route === 'POST /api/chat/typing'
  const side = read ? query.get('side') : b.side
  const orderId = str(read ? query.get('order') : b.order, 64, true)
  check(side === 'buyer' || side === 'seller')
  const row = await db.one(
    'SELECT scope,customer,status FROM orders WHERE id=?' + (read || typing ? '' : db.lock),
    orderId,
  )
  check(
    row?.customer && (side === 'buyer' ? buyer?.id === row.customer : scope === row.scope),
    'Percakapan tidak tersedia.',
    403,
  )
  if (read) {
    const after = num(Number(query.get('after')), 0, Number.MAX_SAFE_INTEGER)
    const messages = await db.all(
      'SELECT id,side,body,created FROM messages WHERE orderId=? AND id>? ORDER BY id',
      orderId,
      after,
    )
    return query.has('after') ? { messages, status: row.status } : messages
  }
  const participants = { buyer: 'buyer:' + row.customer, seller: 'dash:' + row.scope }
  if (typing) {
    check(typeof b.typing === 'boolean')
    check(['Baru', 'Diproses'].includes(row.status), 'Percakapan sudah ditutup.', 409)
    limit('typing:' + side + ':' + orderId, 90)
    const peer = side === 'buyer' ? participants.seller : participants.buyer
    announce([peer], { type: 'typing', order: orderId, typing: b.typing })
    return { ok: true }
  }
  if (b.seen) {
    const changed = await db.run(
      'UPDATE messages SET seen=1 WHERE orderId=? AND side<>? AND id<=? AND seen=0',
      orderId,
      side,
      num(b.seen, 1, Number.MAX_SAFE_INTEGER),
    )
    if (changed) {
      touch(side === 'buyer' ? { customer: row.customer } : { scope: row.scope })
      announce([participants[side]], { type: 'seen', order: orderId })
    }
    return { ok: true }
  }
  limit('chat:' + ip, 45)
  limit('chat:' + side + ':' + orderId, 15)
  check(!['Batal', 'Selesai'].includes(row.status), 'Percakapan sudah ditutup.')
  check(
    (await db.one('SELECT count(*) n FROM messages WHERE orderId=?', orderId)).n < 300,
    'Batas pesan tercapai.',
  )
  await db.run(
    'INSERT INTO messages(orderId,side,body,created) VALUES(?,?,?,?)',
    orderId,
    side,
    str(b.body, 800, true),
    Date.now(),
  )
  touch(side === 'buyer' ? { scope: row.scope } : { customer: row.customer })
  announce(Object.values(participants), { type: 'message', order: orderId, side })
  return { ok: true }
}
