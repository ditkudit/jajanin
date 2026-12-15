import { DatabaseSync } from 'node:sqlite'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { seed } from './seed.js'
import { signed, ingest } from './webhook.js'
import { categories } from '../src/domain.js'

const day = 86400000
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
}
function check(valid, message = 'Periksa kembali isianmu.', status = 400) {
  if (!valid) throw Object.assign(new Error(message), { status })
}
function str(value, max, required = false) {
  check(typeof value === 'string' && value.trim().length <= max && (!required || value.trim()))
  return value.trim()
}
function num(value, min = 0, max = 1000000000) {
  check(Number.isInteger(value) && value >= min && value <= max)
  return value
}
const publicShop = 'id,name,city,area,phone,example'
const parseOrder = (o) => ({ ...o, items: JSON.parse(o.items) })
const contact = (phone) => phone.replace(/\D/g, '').replace(/^0/, '62')
const token = () => randomBytes(32).toString('hex')

export function openApp(file, env = process.env) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
  db.exec(
    [
      "CREATE TABLE IF NOT EXISTS shops(id TEXT PRIMARY KEY, name TEXT, city TEXT, area TEXT, phone TEXT DEFAULT '', username TEXT UNIQUE, password TEXT, example INTEGER DEFAULT 0)",
      'CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY, shop TEXT REFERENCES shops(id), name TEXT, category TEXT, price INTEGER, photo TEXT, base INTEGER DEFAULT 0, keywords TEXT, available INTEGER DEFAULT 1)',
      'CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, owner TEXT, expires INTEGER)',
      'CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, shop TEXT REFERENCES shops(id), customer TEXT, scope TEXT, name TEXT, phone TEXT, items TEXT, note TEXT, channel TEXT, status TEXT, created INTEGER, finished INTEGER)',
      'CREATE TABLE IF NOT EXISTS recipes(id TEXT PRIMARY KEY, scope TEXT, data TEXT)',
      'CREATE TABLE IF NOT EXISTS inbox(ref TEXT PRIMARY KEY, shop TEXT, channel TEXT, sender TEXT, body TEXT, parsed TEXT, created INTEGER, archived INTEGER DEFAULT 0)',
      'CREATE INDEX IF NOT EXISTS customer_orders ON orders(customer)',
      'CREATE INDEX IF NOT EXISTS shop_orders ON orders(scope)',
      'CREATE INDEX IF NOT EXISTS sales_dates ON orders(finished)',
    ].join(';'),
  )
  if (env.DEMO !== '0') seed(db)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const one = (sql, ...args) => db.prepare(sql).get(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const accounts = JSON.parse(env.META_ACCOUNTS || '{}')
  const productsFor = (shop) =>
    all('SELECT * FROM products WHERE shop=?', shop).map((p) => ({
      ...p,
      aliases: p.keywords.split(','),
    }))
  const scopeFor = (store, sid) => (store.example ? store.id + '@' + sid : store.id)
  const logins = new Map()
  return async function handle(req, res) {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost')
    const send = (value, code = 200, type = 'application/json') => {
      res.writeHead(code, {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      })
      res.end(type === 'application/json' ? JSON.stringify(value) : value)
    }
    try {
      if (!pathname.startsWith('/api/')) {
        const path = pathname === '/' ? '/index.html' : pathname
        check(
          /^\/[a-zA-Z0-9_./-]+$/.test(path) && !path.includes('..') && types[extname(path)],
          'Tidak ditemukan',
          404,
        )
        const data = await readFile('dist' + path).catch(() => null)
        check(data, 'Tidak ditemukan', 404)
        return send(data, 200, types[extname(path)])
      }
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        check(size < 1500000, 'Ukuran data terlalu besar.', 413)
        chunks.push(chunk)
      }
      const raw = Buffer.concat(chunks)
      const get = req.method === 'GET'
      if (pathname === '/api/meta') {
        if (get) {
          check(
            env.META_VERIFY_TOKEN &&
              searchParams.get('hub.mode') === 'subscribe' &&
              searchParams.get('hub.verify_token') === env.META_VERIFY_TOKEN,
            'Verifikasi gagal',
            403,
          )
          return send(searchParams.get('hub.challenge') || '', 200, 'text/plain')
        }
        check(
          req.method === 'POST' && signed(raw, req.headers['x-hub-signature-256'], env.META_APP_SECRET),
          'Tanda tangan tidak cocok',
          403,
        )
        ingest(db, JSON.parse(raw), accounts, productsFor)
        return send({ ok: true })
      }
      check(
        get ||
          (req.method === 'POST' &&
            req.headers['content-type']?.startsWith('application/json') &&
            (!req.headers.origin || new URL(req.headers.origin).host === req.headers.host)),
        'Permintaan ditolak.',
        403,
      )
      const b = get ? {} : JSON.parse(raw)
      check(b && typeof b === 'object')
      let sid = req.headers.cookie?.match(/(?:^|; *)jajan=([a-f0-9]{64})(?:;|$)/)?.[1]
      const now = Date.now()
      const session = sid && one('SELECT owner FROM sessions WHERE id=? AND expires>?', sid, now)
      if (!session) {
        sid = token()
        run('INSERT INTO sessions(id,expires) VALUES(?,?)', sid, now + 30 * day)
        res.setHeader(
          'Set-Cookie',
          'jajan=' +
            sid +
            '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' +
            (env.SECURE_COOKIE === '1' ? '; Secure' : ''),
        )
      }
      const shopById = (id) =>
        one(
          'SELECT ' + publicShop + ' FROM shops WHERE id=? AND (example=0 OR ?=1)',
          str(id, 64, true),
          env.DEMO === '0' ? 0 : 1,
        )
      const owner = session?.owner && shopById(session.owner)
      const scope = owner && scopeFor(owner, sid)
      const route = req.method + ' ' + pathname
      if (route === 'GET /api/state') {
        const shops = all(
          'SELECT ' + publicShop + ' FROM shops WHERE example=0 OR ?=1',
          env.DEMO === '0' ? 0 : 1,
        )
        const sales = {}
        for (const row of all(
          'SELECT items FROM orders WHERE finished>=? AND (scope=shop OR scope=shop||?)',
          now - 7 * day,
          '@' + sid,
        )) {
          for (const { id, qty } of JSON.parse(row.items)) sales[id] = (sales[id] || 0) + qty
        }
        const products = all('SELECT * FROM products WHERE available=1 OR shop=?', owner?.id || '')
          .filter((p) => shops.some((s) => s.id === p.shop))
          .map(({ base, keywords, ...p }) => ({
            ...p,
            aliases: keywords.split(','),
            sold: base + (sales[p.id] || 0),
          }))
          .sort((a, b) => b.sold - a.sold)
        const orders = all(
          'SELECT id,shop,items,created,status,note FROM orders WHERE customer=? ORDER BY created DESC',
          sid,
        ).map(parseOrder)
        return send({ shops, products, orders, owner: owner || null })
      }
      if (route === 'POST /api/access') {
        let id
        if (b.mode === 'demo') {
          const store = shopById(b.id)
          check(store?.example, 'Lapak contoh tidak tersedia.')
          id = store.id
        } else if (b.mode === 'logout') {
          id = null
        } else {
          const username = str(b.username, 36, true).toLowerCase()
          const password = str(b.password, 128, true)
          check(/^[a-z0-9._-]{3,36}$/.test(username), 'Nama pengguna minimal 3 karakter tanpa spasi.')
          const found = one('SELECT id,password FROM shops WHERE username=?', username)
          if (b.mode === 'register') {
            check(!found, 'Nama pengguna sudah dipakai.')
            check(password.length >= 8, 'Gunakan setidaknya 8 karakter untuk kata sandi.')
            const phone = contact(str(b.phone, 24, true))
            check(/^628\d{7,12}$/.test(phone), 'Gunakan nomor WhatsApp Indonesia yang valid.')
            id = randomUUID()
            const key = scryptSync(password, id, 64).toString('hex')
            let city = str(b.city, 45, true)
              .toLowerCase()
              .replace(/(^|\s)\S/g, (x) => x.toUpperCase())
            run(
              'INSERT INTO shops(id,name,city,area,phone,username,password) VALUES(?,?,?,?,?,?,?)',
              id,
              str(b.name, 60, true),
              city,
              str(b.area, 50, true),
              phone,
              username,
              key,
            )
          } else {
            const attempts = (logins.get(username) || []).filter((t) => t > now - 60000)
            check(attempts.length < 8, 'Terlalu banyak percobaan. Coba lagi sebentar.', 429)
            logins.set(username, [...attempts, now])
            const key = scryptSync(password, found?.id || 'missing', 64)
            check(
              found && timingSafeEqual(key, Buffer.from(found.password, 'hex')),
              'Nama pengguna atau kata sandi salah.',
              401,
            )
            id = found.id
            logins.delete(username)
          }
        }
        run('UPDATE sessions SET owner=? WHERE id=?', id, sid)
        return send({ ok: true })
      }
      const placing = route === 'POST /api/buy'
      check(placing || owner, 'Masuk ke lapak terlebih dahulu.', 401)
      if (route === 'GET /api/dashboard') {
        const orders = all(
          'SELECT id,name,phone,items,note,status,channel,created,finished FROM orders WHERE scope=? ORDER BY created DESC',
          scope,
        ).map(parseOrder)
        const recipes = all('SELECT * FROM recipes WHERE scope=? ORDER BY rowid DESC', scope).map(
          (r) => ({ ...JSON.parse(r.data), id: r.id }),
        )
        const inbox = all(
          'SELECT * FROM inbox WHERE shop=? AND archived=0 ORDER BY created DESC',
          owner.id,
        ).map((m) => ({ ...m, parsed: JSON.parse(m.parsed) }))
        return send({
          orders,
          recipes,
          inbox,
          configured: !!(
            env.META_APP_SECRET &&
            env.META_VERIFY_TOKEN &&
            Object.values(accounts).includes(owner.id)
          ),
        })
      }
      if (placing || route === 'POST /api/record') {
        const store = placing ? shopById(b.shop) : owner
        check(store, 'Lapak tidak ditemukan.')
        const target = scopeFor(store, sid)
        const channel = placing ? 'Jajanin' : b.channel
        check(['Jajanin', 'WhatsApp', 'Instagram', 'Langsung'].includes(channel))
        check(
          Array.isArray(b.items) && b.items.length > 0 && b.items.length <= 80,
          'Pilih minimal satu menu.',
        )
        check(new Set(b.items.map((i) => i.id)).size === b.items.length)
        const items = b.items.map((item) => {
          const p = one(
            'SELECT id,name,price FROM products WHERE id=? AND shop=? AND available=1',
            str(item.id, 64, true),
            store.id,
          )
          check(p, 'Salah satu menu tidak tersedia. Muat ulang dan pilih lagi.')
          check(p.price === item.price, 'Harga menu berubah. Muat ulang dan periksa ulang pesanan.')
          return { ...p, qty: num(item.qty, 1, 999) }
        })
        const name = str(b.name, 80, true),
          phone = str(b.phone || '', 32),
          note = str(b.note || '', 700)
        if (placing && !store.example)
          check(
            /^628\d{7,12}$/.test(contact(phone)),
            'Nomor WhatsApp perlu diisi agar lapak bisa menghubungimu.',
          )
        const id = randomUUID()
        db.exec('BEGIN IMMEDIATE')
        try {
          if (!placing && b.ref) {
            check(
              run(
                'UPDATE inbox SET archived=1,body=?,parsed=?,sender=? WHERE shop=? AND ref=? AND archived=0',
                '',
                '{}',
                '',
                owner.id,
                str(b.ref, 512),
              ).changes,
              'Draf sudah diproses.',
            )
          }
          run(
            'INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
            id,
            store.id,
            placing ? sid : null,
            target,
            name,
            phone,
            JSON.stringify(items),
            note,
            channel,
            'Baru',
            now,
            null,
          )
          db.exec('COMMIT')
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
        return send({ id })
      }
      if (route === 'POST /api/dismiss') {
        run(
          'UPDATE inbox SET archived=1,body=?,parsed=?,sender=? WHERE shop=? AND ref=?',
          '',
          '{}',
          '',
          owner.id,
          str(b.ref, 512),
        )
        return send({ ok: true })
      }
      if (route === 'POST /api/status') {
        const id = str(b.id, 64)
        const order = one('SELECT status FROM orders WHERE id=? AND scope=?', id, scope)
        const next = { Baru: ['Diproses', 'Batal'], Diproses: ['Selesai', 'Batal'] }
        check(next[order?.status]?.includes(b.status), 'Status pesanan sudah berubah.')
        run(
          'UPDATE orders SET status=?,finished=? WHERE id=?',
          b.status,
          b.status === 'Selesai' ? now : null,
          id,
        )
        return send({ ok: true })
      }
      if (route === 'POST /api/recipe') {
        check(Array.isArray(b.ingredients) && b.ingredients.length > 0 && b.ingredients.length <= 100)
        const recipe = {
          name: str(b.name, 80, true),
          ingredients: b.ingredients.map((i) => ({ label: str(i.label, 80, true), cost: num(i.cost) })),
          operations: num(b.operations),
          packaging: num(b.packaging),
          portions: num(b.portions, 1, 100000),
          margin: num(b.margin, 0, 99),
        }
        if (b.id)
          check(
            run(
              'UPDATE recipes SET data=? WHERE scope=? AND id=?',
              JSON.stringify(recipe),
              scope,
              str(b.id, 64),
            ).changes,
          )
        else run('INSERT INTO recipes VALUES(?,?,?)', randomUUID(), scope, JSON.stringify(recipe))
        return send({ ok: true })
      }
      if (route === 'POST /api/product') {
        check(!owner.example, 'Daftarkan lapak sendiri untuk mengelola menu.')
        if (b.toggle) {
          run('UPDATE products SET available=1-available WHERE id=? AND shop=?', str(b.id, 64), owner.id)
        } else {
          const photo = str(b.photo || '', 1000000)
          check(!photo || /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(photo), 'Foto tidak valid.')
          check(categories.includes(b.category))
          const name = str(b.name, 72, true)
          check(
            !one(
              'SELECT id FROM products WHERE shop=? AND name=? COLLATE NOCASE AND id<>?',
              owner.id,
              name,
              b.id || '',
            ),
            'Nama menu sudah ada.',
          )
          const values = [
            name,
            b.category,
            num(b.price, 1, 100000000),
            photo,
            str(b.keywords || '', 240),
          ]
          if (b.id)
            check(
              run(
                'UPDATE products SET name=?,category=?,price=?,photo=?,keywords=? WHERE id=? AND shop=?',
                ...values,
                str(b.id, 64),
                owner.id,
              ).changes,
            )
          else
            run(
              'INSERT INTO products(name,category,price,photo,keywords,id,shop) VALUES(?,?,?,?,?,?,?)',
              ...values,
              randomUUID(),
              owner.id,
            )
        }
        return send({ ok: true })
      }
      send({ error: 'Tidak ditemukan.' }, 404)
    } catch (e) {
      const status = e.status || (e instanceof SyntaxError ? 400 : 500)
      if (status === 500) console.error(e)
      send({ error: e.status ? e.message : 'Permintaan gagal diproses. Silakan coba lagi.' }, status)
    }
  }
}
