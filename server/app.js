import { upgrade, check, str, num, profile, publicShop, authenticate, limiter, chat } from './market.js'
import { DatabaseSync } from 'node:sqlite'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { randomBytes, randomUUID, randomInt } from 'node:crypto'
import { seed } from './seed.js'
import { signed, ingest } from './webhook.js'
import { categories, services, pagePath } from '../src/domain.js'

const day = 86400000
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
}
const parseOrder = (o) => ({ ...o, items: JSON.parse(o.items) })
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
      'CREATE TABLE IF NOT EXISTS receipt_shops(orderId TEXT PRIMARY KEY REFERENCES orders(id), snapshot TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS recipes(id TEXT PRIMARY KEY, scope TEXT, data TEXT)',
      'CREATE TABLE IF NOT EXISTS inbox(ref TEXT PRIMARY KEY, shop TEXT, channel TEXT, sender TEXT, body TEXT, parsed TEXT, created INTEGER, archived INTEGER DEFAULT 0)',
      'CREATE INDEX IF NOT EXISTS customer_orders ON orders(customer)',
      'CREATE INDEX IF NOT EXISTS shop_orders ON orders(scope)',
      'CREATE INDEX IF NOT EXISTS sales_dates ON orders(finished)',
    ].join(';'),
  )
  upgrade(db, file)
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
  const limit = limiter()
  let cleanup = 0
  return async function handle(req, res) {
    const send = (value, code = 200, type = 'application/json') => {
      res.writeHead(code, {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'Permissions-Policy': 'geolocation=(self), microphone=(), camera=()',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      })
      res.end(type === 'application/json' ? JSON.stringify(value) : value)
    }
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost')
      if (!pathname.startsWith('/api/')) {
        const page = pagePath(pathname)
        if (page && pathname.startsWith('/lapak')) {
          res.setHeader('Location', page)
          return send('', 308, 'text/plain')
        }
        const path = !page ? pathname : page.startsWith('/mitra') ? '/mitra.html' : '/index.html'
        check(
          /^\/[a-zA-Z0-9_./-]+$/.test(path) && !path.includes('..') && types[extname(path)],
          'Tidak ditemukan',
          404,
        )
        const data = await readFile('dist' + path).catch(() => null)
        check(data, 'Tidak ditemukan', 404)
        return send(data, 200, types[extname(path)])
      }
      const ip =
        (env.SECURE_COOKIE === '1' && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) ||
        req.socket.remoteAddress
      if (pathname !== '/api/meta') limit('api:' + ip, 360)
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        check(
          size < (['/api/product', '/api/meta'].includes(pathname) ? 1500000 : 64000),
          'Ukuran data terlalu besar.',
          413,
        )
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
        req.headers['sec-fetch-site'] !== 'cross-site' &&
          (get ||
            (req.method === 'POST' &&
              req.headers['content-type']?.startsWith('application/json') &&
              (!req.headers.origin || new URL(req.headers.origin).host === req.headers.host))),
        'Permintaan ditolak.',
        403,
      )
      const b = get ? {} : JSON.parse(raw)

      check(b && typeof b === 'object' && !Array.isArray(b))
      const now = Date.now()
      if (now > cleanup) {
        run('DELETE FROM sessions WHERE expires<=?', now)
        cleanup = now + 3600000
      }
      const sid = req.headers.cookie?.match(/(?:^|; *)jajan=([a-f0-9]{64})(?:;|$)/)?.[1]
      // Reject legacy sessions that still carry both roles.
      const session =
        sid &&
        one(
          'SELECT owner,buyer,guest FROM sessions WHERE id=? AND expires>? AND (owner IS NULL OR buyer IS NULL)',
          sid,
          now,
        )
      const guest = session ? session.guest || sid : token()
      function renew(role, id) {
        const next = token()
        if (session)
          check(
            run('DELETE FROM sessions WHERE id=?', sid).changes,
            'Sesi berubah. Silakan masuk ulang.',
            401,
          )
        run(
          'INSERT INTO sessions(id,owner,buyer,guest,expires) VALUES(?,?,?,?,?)',
          next,
          role === 'owner' ? id : null,
          role === 'buyer' ? id : null,
          session ? token() : guest,
          now + 30 * day,
        )
        res.setHeader(
          'Set-Cookie',
          'jajan=' +
            next +
            '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' +
            (env.SECURE_COOKIE === '1' ? '; Secure' : ''),
        )
      }
      const buyer = session?.buyer
        ? one('SELECT id,name,phone FROM buyers WHERE id=?', session.buyer)
        : null
      const visitor = buyer?.id || guest
      const shopById = (id) =>
        one(
          'SELECT ' + publicShop + ' FROM shops WHERE id=? AND (example=0 OR ?=1)',
          str(id, 64, true),
          env.DEMO === '0' ? 0 : 1,
        )
      const owner = session?.owner && shopById(session.owner)
      const scope = owner && scopeFor(owner, visitor)
      const route = req.method + ' ' + pathname
      if (route === 'GET /api/mitra') {
        if (!session) renew()
        if (!owner) {
          const shops =
            buyer || env.DEMO === '0'
              ? []
              : all('SELECT id,name,city,example FROM shops WHERE example=1')
          return send({ buyer: !!buyer, owner: null, shops })
        }
        const sold = new Map()
        for (const row of all(
          "SELECT items FROM orders WHERE scope=? AND status='Selesai' AND finished>=?",
          scope,
          now - 7 * day,
        )) {
          for (const item of JSON.parse(row.items))
            sold.set(item.id, (sold.get(item.id) || 0) + item.qty)
        }
        const products = productsFor(owner.id)
          .map((p) => ({ ...p, sold: p.base + (sold.get(p.id) || 0) }))
          .sort((a, b) => b.sold - a.sold)
        return send({ owner, products })
      }
      if (route === 'GET /api/state') {
        if (!session) renew()
        const shops = all(
          'SELECT ' + publicShop + ' FROM shops WHERE example=0 OR ?=1',
          env.DEMO === '0' ? 0 : 1,
        )
        const sales = {}
        for (const row of all(
          'SELECT items FROM orders WHERE finished>=? AND (scope=shop OR scope=shop||?)',
          now - 7 * day,
          '@' + visitor,
        )) {
          for (const { id, qty } of JSON.parse(row.items)) sales[id] = (sales[id] || 0) + qty
        }
        const products = all('SELECT * FROM products WHERE available=1')
          .filter((p) => shops.some((s) => s.id === p.shop))
          .map(({ base, keywords, ...p }) => ({
            ...p,
            aliases: keywords.split(','),
            sold: base + (sales[p.id] || 0),
          }))
          .sort((a, b) => b.sold - a.sold)

        const orders = buyer
          ? all(
              "SELECT id,shop,items,created,status,note,(SELECT code FROM confirmations WHERE orderId=orders.id) AS code,(SELECT count(*) FROM messages WHERE orderId=orders.id AND side='seller' AND seen=0) AS unread FROM orders WHERE customer=? ORDER BY created DESC",
              buyer.id,
            ).map(parseOrder)
          : []
        return send({ shops, products, orders, owner: owner || null, buyer })
      }
      if (route === 'POST /api/buyer') {
        check(!session?.owner, 'Keluar dari lapak sebelum masuk sebagai pembeli.', 403)
        check(!buyer || b.mode === 'logout', 'Keluar dari akun pembeli terlebih dahulu.', 409)
        const id = b.mode === 'logout' ? null : await authenticate({ b, db, limit, ip, buyer: true })
        renew('buyer', id)
        return send({ ok: true })
      }
      if (route === 'POST /api/access') {
        check(!session?.buyer, 'Keluar dari akun pembeli sebelum masuk ke lapak.', 403)
        check(!owner || b.mode === 'logout', 'Keluar dari lapak terlebih dahulu.', 409)
        let id = null
        if (b.mode === 'demo') {
          const store = shopById(b.id)
          check(store?.example, 'Lapak contoh tidak tersedia.')
          id = store.id
        } else if (b.mode !== 'logout') id = await authenticate({ b, db, limit, ip, buyer: false })
        renew('owner', id)
        return send({ ok: true })
      }
      if (route === 'GET /api/receipt') {
        check(owner || buyer, 'Masuk untuk membuka struk.', 401)
        const order = one(
          "SELECT o.id,o.shop,o.name,o.items,o.channel,o.finished,r.snapshot FROM orders o LEFT JOIN receipt_shops r ON r.orderId=o.id WHERE o.id=? AND o.status='Selesai' AND (o.scope=? OR o.customer=?)",
          str(searchParams.get('id'), 64, true),
          scope || null,
          buyer?.id || null,
        )
        check(order, 'Struk tidak tersedia.', 404)
        const { snapshot, ...details } = order
        const shop = snapshot ? JSON.parse(snapshot) : shopById(order.shop)
        check(shop, 'Struk tidak tersedia.', 404)
        return send({ ...parseOrder(details), shop })
      }
      if (pathname === '/api/chat')
        return send(chat({ db, scope, buyer, route, b, query: searchParams, limit, ip }))
      if (route === 'POST /api/profile') {
        check(owner && !owner.example, 'Masuk dengan akun pemilik lapak.', 403)
        check(
          b.kind === owner.kind || !one('SELECT id FROM products WHERE shop=?', owner.id),
          'Jenis usaha tidak bisa diubah setelah katalog dibuat.',
        )
        run(
          'UPDATE shops SET name=?,city=?,area=?,phone=?,province=?,kind=?,address=?,lat=?,lng=?,about=?,hours=? WHERE id=?',
          ...profile(b),
          owner.id,
        )
        return send({ ok: true })
      }
      if (route === 'POST /api/cancel') {
        check(buyer, 'Masuk sebagai pembeli.', 401)
        const id = str(b.id, 64, true)
        check(
          run(
            "UPDATE orders SET status='Batal' WHERE status='Baru' AND customer=? AND id=?",
            buyer.id,
            id,
          ).changes,
          'Pesanan tidak bisa dibatalkan.',
          409,
        )
        run('DELETE FROM confirmations WHERE orderId=?', id)
        return send({ ok: true })
      }
      const placing = route === 'POST /api/buy'
      check(placing || owner, 'Masuk ke lapak terlebih dahulu.', 401)
      if (route === 'GET /api/dashboard') {
        const orders = all(
          "SELECT id,name,phone,items,note,status,channel,created,finished,EXISTS(SELECT 1 FROM buyers WHERE id=orders.customer) AS online,EXISTS(SELECT 1 FROM confirmations WHERE orderId=orders.id) AS pending,(SELECT count(*) FROM messages WHERE orderId=orders.id AND side='buyer' AND seen=0) AS unread FROM orders WHERE scope=? ORDER BY created DESC",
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
        if (placing) {
          check(buyer, 'Masuk sebagai pembeli untuk memesan.', 401)
          limit('buy:' + buyer.id, 8, 600000)
          limit('orders:' + ip, 32, 600000)
        }
        const store = placing ? shopById(b.shop) : owner
        check(store, 'Lapak tidak ditemukan.')
        const target = scopeFor(store, visitor)
        const simulated = placing && store.example
        const channel = placing ? 'Jajanin' : b.channel
        check(placing || ['WhatsApp', 'Instagram', 'Langsung'].includes(channel))
        check(
          Array.isArray(b.items) && b.items.length > 0 && b.items.length <= 80,
          'Pilih minimal satu menu.',
        )
        check(b.items.every((i) => i && typeof i === 'object'))
        check(new Set(b.items.map((i) => i.id)).size === b.items.length)
        const items = b.items.map((item) => {
          const p = one(
            'SELECT id,name,price FROM products WHERE id=? AND shop=? AND available=1',
            str(item.id, 64, true),
            store.id,
          )
          check(p, 'Salah satu menu tidak tersedia. Muat ulang dan pilih lagi.')
          check(p.price === item.price, 'Harga menu berubah. Muat ulang dan periksa ulang pesanan.')
          return { ...p, qty: num(item.qty, 1, placing ? 100 : 999) }
        })

        const name = placing ? buyer.name : str(b.name, 80, true)
        const phone = placing ? buyer.phone : str(b.phone || '', 32)
        const note = str(b.note || '', 700)
        let confirm = false
        if (placing && !simulated) {
          const active = all(
            "SELECT shop,items,created FROM orders WHERE customer=? AND scope=shop AND status IN ('Baru','Diproses')",
            buyer.id,
          )
          check(active.length < 5, 'Selesaikan pesanan aktif dulu.', 429)
          confirm = !one(
            "SELECT id FROM orders WHERE customer=? AND shop=? AND status='Selesai'",
            buyer.id,
            store.id,
          )
          const comparable = (xs) => JSON.stringify(xs.map((i) => [i.id, i.qty]).sort())
          check(
            !active.some(
              (o) =>
                o.shop === store.id &&
                (confirm ||
                  (now - o.created < 120000 && comparable(JSON.parse(o.items)) === comparable(items))),
            ),
            'Pesanan masih aktif. Cek Pesanan sebelum memesan lagi.',
            409,
          )
        }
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
            placing ? buyer.id : null,
            target,
            name,
            phone,
            JSON.stringify(items),
            note,
            channel,
            simulated ? 'Selesai' : 'Baru',
            now,
            simulated ? now : null,
          )
          if (confirm)
            run(
              'INSERT INTO confirmations(orderId,code) VALUES(?,?)',
              id,
              String(randomInt(100000, 1000000)),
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
        if (one('SELECT 1 FROM confirmations WHERE orderId=?', id)) {
          if (b.status === 'Diproses') {
            limit('code:' + id, 6, 600000)
            check(
              one(
                'SELECT 1 FROM confirmations WHERE orderId=? AND code=?',
                id,
                str(b.code || '', 6, true),
              ),
              'Kode konfirmasi tidak sesuai.',
            )
          }
          run('DELETE FROM confirmations WHERE orderId=?', id)
        }
        db.exec('BEGIN IMMEDIATE')
        try {
          if (b.status === 'Selesai') {
            const { name, address, area, city, province, phone, example } = owner
            run(
              'INSERT INTO receipt_shops(orderId,snapshot) VALUES(?,?)',
              id,
              JSON.stringify({ name, address, area, city, province, phone, example }),
            )
          }
          run(
            'UPDATE orders SET status=?,finished=? WHERE id=?',
            b.status,
            b.status === 'Selesai' ? now : null,
            id,
          )
          db.exec('COMMIT')
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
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
          if (photo) {
            const image = Buffer.from(photo.slice(23), 'base64')
            check(
              image.length > 20 &&
                image.toString('ascii', 0, 4) === 'RIFF' &&
                image.toString('ascii', 8, 12) === 'WEBP' &&
                image.readUInt32LE(4) === image.length - 8,
              'Berkas WebP tidak valid.',
            )
          }
          check((owner.kind === 'Jasa' ? services : categories).includes(b.category))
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
            str(b.description ?? '', 500),
            str(b.unit ?? '', 36),
            str(b.duration ?? '', 60),
          ]
          if (b.id)
            check(
              run(
                'UPDATE products SET name=?,category=?,price=?,photo=?,keywords=?,description=?,unit=?,duration=? WHERE id=? AND shop=?',
                ...values,
                str(b.id, 64),
                owner.id,
              ).changes,
            )
          else
            run(
              'INSERT INTO products(name,category,price,photo,keywords,description,unit,duration,id,shop) VALUES(?,?,?,?,?,?,?,?,?,?)',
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
      if (status === 500) console.error('Gagal memproses permintaan', e.code || e.name)
      send({ error: e.status ? e.message : 'Permintaan gagal diproses. Silakan coba lagi.' }, status)
    }
  }
}
