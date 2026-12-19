import {
  image,
  submission,
  gateStatus,
  locationChecks,
  settings,
  payment,
  summaryFields,
  orderJoin,
} from './checkout.js'
import { check, str, num, profile, publicShop, authenticate, limiter, chat } from './market.js'
import { localTrends, rankedSale, saveSocial } from './shop.js'
import {
  initializePermits,
  reportShop,
  tickets,
  submitPermit,
  applySafety,
  checkTrade,
  checkMedia,
  checkIdentity,
  listingRisk,
  validate,
  saveStandard,
  risk,
} from './safety.js'
import { openStore } from './database.js'
import { chatEvents } from './chat-events.js'
import { notifications, notify } from './notifications.js'
import { reviews } from './reviews.js'
import {
  enroll,
  member,
  startTrial,
  planInfo,
  savePromo,
  saveLogo,
  decorate,
  saveDetails,
  requirePro,
  freezeCosts,
  settle,
} from './pro.js'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { createHash, randomBytes, randomUUID, randomInt } from 'node:crypto'
import { adminAuth } from './admin-auth.js'
import { adminTools } from './admin.js'
import { seed } from './seed.js'
import pkg from '../package.json' with { type: 'json' }
import { signed, ingest } from './webhook.js'
import {
  cancelReasons,
  validCancelDetail,
  categories,
  services,
  pagePath,
  proTerms,
  orderBlock,
} from '../src/domain.js'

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
// Keep demo paths, but never load every uploaded photo into the catalog JSON.
const catalogFields =
  "id,shop,name,category,price,available,base,keywords,description,unit,duration,CASE WHEN substr(photo,1,5)='data:' THEN 'uploaded' ELSE photo END AS photo"
const parseOrder = (o) => ({ ...o, items: JSON.parse(o.items) })
const token = () => randomBytes(32).toString('hex')

async function checkCancellations(db, buyer, shop, now) {
  const recent = await db.all(
    'SELECT c.created FROM buyer_cancellations c JOIN orders o ON o.id=c.orderId WHERE o.customer=? AND o.shop=? AND o.scope=o.shop AND c.created>? ORDER BY c.created DESC LIMIT 3',
    buyer,
    shop,
    now - 75 * 60000,
  )
  if (recent.length < 3 || recent[0].created - recent[2].created > 3600000) return
  const retryAfter = Math.ceil((recent[0].created + 15 * 60000 - now) / 1000)
  if (retryAfter > 0) {
    const message = `Kamu membatalkan 3 pesanan di lapak ini dalam satu jam. Coba lagi dalam ${Math.ceil(retryAfter / 60)} menit.`
    throw Object.assign(new Error(message), { status: 429, retryAfter })
  }
}

// One process serves the app. A restart, eviction or time window invalidates old
// revisions. Never reuse a response across accounts, roles or endpoints.
function revisions() {
  const versions = new Map()
  let epoch = token()
  return {
    read(route, identity, keys, now) {
      const parts = [
        epoch,
        route,
        identity,
        Math.floor(now / 300000),
        ...keys.map((k) => versions.get(k)),
      ]
      return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
    },
    commit(keys) {
      if (versions.size + keys.size > 20000) {
        versions.clear()
        epoch = token()
      }
      for (const key of keys) versions.set(key, (versions.get(key) || 0) + 1)
    },
  }
}

export async function openApp(file, env = process.env, schema) {
  const accounts = JSON.parse(env.META_ACCOUNTS || '{}')
  const support = /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(env.SUPPORT_EMAIL || '')
    ? env.SUPPORT_EMAIL
    : undefined
  const database = await openStore(file, env, schema)
  try {
    if (env.DEMO !== '0') await database.transaction(seed)
    await database.transaction(async (db) => {
      await initializePermits(db)
      // Older shops need a stable code for tickets even before their next login.
      const legacy = await db.all(
        'SELECT id FROM shops WHERE example=0 AND NOT EXISTS(SELECT 1 FROM memberships WHERE shop=shops.id)',
      )
      for (const shop of legacy) await member(db, shop)
    })
  } catch (err) {
    await database.close()
    throw err
  }
  const versions = revisions()
  const withPhoto = (p) => {
    if (p.photo !== 'uploaded') return p
    const version = versions.read('photo', p.id, ['shop:' + p.shop], 0).slice(0, 16)
    return { ...p, photo: '/api/photo?id=' + encodeURIComponent(p.id) + '&v=' + version }
  }
  const productsFor = async (db, shop, fields = catalogFields) =>
    (await db.all('SELECT ' + fields + ' FROM products WHERE shop=?', shop)).map((p) => ({
      ...withPhoto(p),
      aliases: p.keywords.split(','),
    }))
  const scopeFor = (store, sid) => (store.example ? store.id + '@' + sid : store.id)
  const limit = limiter()
  const gps = locationChecks()
  const operator = adminAuth(database, limit, env.SECURE_COOKIE === '1')
  const events = chatEvents()
  let cleanup = 0
  async function handle(req, res) {
    const send = (value, code = 200, type = 'application/json', cache = 'no-store') => {
      res.writeHead(code, {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': cache,
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'Permissions-Policy': 'geolocation=(self), microphone=(), camera=()',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-src https://www.instagram.com https://www.tiktok.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      })
      res.end(type === 'application/json' ? JSON.stringify(value) : value)
    }
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost')
      const sid = req.headers.cookie?.match(/(?:^|; *)jajan=([a-f0-9]{64})(?:;|$)/)?.[1]
      if (!pathname.startsWith('/api/')) {
        const page = pagePath(pathname)
        if (page === '/mitra/hpp') {
          res.setHeader('Location', '/mitra/pro#hpp')
          return send('', 308, 'text/plain')
        }
        if (page && pathname.startsWith('/lapak')) {
          res.setHeader('Location', page)
          return send('', 308, 'text/plain')
        }
        const path = /^\/admin(?:\/(?:tiket|aktivitas|pengguna|aktivasi))?\/?$/.test(pathname)
          ? '/admin.html'
          : !page
            ? pathname
            : page.startsWith('/mitra')
              ? '/mitra.html'
              : '/index.html'
        if (
          path === '/index.html' &&
          sid &&
          (await database.transaction((db) =>
            db.one(
              'SELECT s.id FROM sessions t JOIN shops s ON s.id=t.owner WHERE t.id=? AND t.expires>? AND t.buyer IS NULL AND (s.example=0 OR ?=1)',
              sid,
              Date.now(),
              env.DEMO === '0' ? 0 : 1,
            ),
          ))
        ) {
          res.setHeader('Location', '/mitra')
          return send('', 302, 'text/plain')
        }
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
      const get = req.method === 'GET'
      if (pathname === '/api/meta') limit('meta:' + ip, 180)
      else limit('api:' + ip, 360)
      if (pathname === '/api/chat/events') limit('streams:' + ip, 60)
      const large = [
        '/api/profile',
        '/api/product',
        '/api/payment',
        '/api/payment-settings',
        '/api/pro/custom',
      ].includes(pathname)
      if (!get && large) limit('upload:' + ip, 40)
      if (
        get &&
        ['/api/state', '/api/mitra', '/api/dashboard', '/api/payment', '/api/payment-settings'].includes(
          pathname,
        )
      )
        limit('read:' + ip, 120)
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        check(
          size < (!get && (large || pathname === '/api/meta') ? 1500000 : 64000),
          'Ukuran data terlalu besar.',
          413,
        )
        chunks.push(chunk)
      }
      const raw = Buffer.concat(chunks)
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
        const shops = await database.transaction((db) =>
          ingest(db, JSON.parse(raw), accounts, (shop) => productsFor(db, shop, 'id,name,keywords')),
        )
        versions.commit(new Set([...shops].map((shop) => 'dash:' + shop)))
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
      if (get && pathname === '/api/health') {
        await database.transaction((db) => db.one('SELECT 1 FROM shops LIMIT 1'))
        return send({ ok: true, database: database.driver, version: pkg.version })
      }
      const changes = new Set()
      if (pathname.startsWith('/api/admin/')) {
        const route = req.method + ' ' + pathname
        const result = await operator({
          req,
          route,
          ip,
          b,
          work: (db, actor) => adminTools({ db, actor, route, b, searchParams, changes }),
        })
        if (result.cookie) res.setHeader('Set-Cookie', result.cookie)
        versions.commit(changes)
        return send(result.data)
      }
      const touch = ({ scope, customer }) => {
        if (scope) changes.add('dash:' + scope)
        if (customer) changes.add('buyer:' + customer)
      }
      const streaming = get && pathname === '/api/chat/events'
      let cookie, notice, deviceCookie
      const announce = (audience, event) => {
        notice = { audience, event }
      }
      const result = await database.transaction(async (db) => {
        const { run, one, all } = db
        const now = Date.now()
        if (now > cleanup) {
          await run('DELETE FROM sessions WHERE expires<=?', now)
          cleanup = now + 3600000
        }
        // Reject legacy sessions that still carry both roles.
        const session =
          sid &&
          (await one(
            'SELECT owner,buyer,guest,expires FROM sessions WHERE id=? AND expires>? AND (owner IS NULL OR buyer IS NULL)' +
              (streaming ? db.lock : ''),
            sid,
            now,
          ))
        const guest = session ? session.guest || sid : null
        async function renew(role, id) {
          const next = token()
          if (session)
            check(
              await run('DELETE FROM sessions WHERE id=?', sid),
              'Sesi berubah. Silakan masuk ulang.',
              401,
            )
          await run(
            'INSERT INTO sessions(id,owner,buyer,guest,expires) VALUES(?,?,?,?,?)',
            next,
            role === 'owner' ? id : null,
            role === 'buyer' ? id : null,
            token(),
            now + 30 * day,
          )
          cookie =
            'jajan=' +
            next +
            '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' +
            (env.SECURE_COOKIE === '1' ? '; Secure' : '')
        }
        const route = req.method + ' ' + pathname
        const buyer = session?.buyer
          ? await one(
              'SELECT id,name,phone FROM buyers WHERE id=?' +
                (['POST /api/buy', 'POST /api/cancel', 'POST /api/location'].includes(route)
                  ? db.lock
                  : ''),
              session.buyer,
            )
          : null
        const visitor = buyer?.id || guest
        const shopById = (id, lock = false) =>
          one(
            'SELECT ' +
              publicShop +
              ' FROM shops WHERE id=? AND (example=0 OR ?=1)' +
              (lock ? db.lock : ''),
            str(id, 64, true),
            env.DEMO === '0' ? 0 : 1,
          )
        const owner =
          session?.owner &&
          (await shopById(
            session.owner,
            [
              '/api/product',
              '/api/profile',
              '/api/social',
              '/api/permit',
              '/api/payment-settings',
              '/api/record',
              '/api/pro/trial',
              '/api/pro/custom',
              '/api/recipe',
            ].includes(pathname) && !get,
          ))
        const scope = owner && scopeFor(owner, visitor)
        if (owner && route === 'GET /api/state') return { redirect: '/mitra' }
        if (route === 'POST /api/report-shop') return reportShop(db, b, buyer, limit, ip, now)
        if (route === 'POST /api/appeal') return reportShop(db, b, null, limit, ip, now, owner)
        if (route === 'GET /api/tickets') return tickets(db, buyer, owner)
        if (route === 'POST /api/permit') {
          check(owner && !owner.example, 'Masuk sebagai pelapak.', 403)
          limit('permit:' + owner.id, 8, 3600000)
          await submitPermit(db, owner.id, b.nib, now)
          changes.add('shop:' + owner.id)
          changes.add('catalog')
          return { ok: true }
        }
        if (route === 'GET /api/trends') {
          check(owner, 'Masuk sebagai pelapak.', 403)
          limit('trends:' + ip, 30)
          return localTrends(db, owner, scope, now - 7 * day)
        }
        if (route === 'POST /api/social') {
          check(owner && !owner.example, 'Masuk dengan akun pemilik lapak.', 403)
          limit('catalog:' + owner.id, 30)
          await saveSocial(db, owner, b)
          changes.add('catalog')
          changes.add('shop:' + owner.id)
          return { ok: true }
        }
        async function registerDevice(shop, referral) {
          const saved = req.headers.cookie?.match(/(?:^|; *)jajan_device=([a-f0-9]{64})(?:;|$)/)?.[1]
          const device = saved || token()
          if (!saved)
            deviceCookie =
              'jajan_device=' +
              device +
              '; Path=/; HttpOnly; SameSite=Lax; Max-Age=15552000' +
              (env.SECURE_COOKIE === '1' ? '; Secure' : '')
          await enroll(db, shop, device, ip, referral)
        }
        async function creditInvitation() {
          const awarded = await settle(db, owner.id)
          if (awarded) {
            touch({ scope: awarded })
            changes.add('shop:' + awarded)
            changes.add('catalog')
          }
        }
        if (pathname === '/api/reviews')
          return reviews({ db, buyer, b, read: get, query: searchParams, limit, ip, changes })
        if (route === 'POST /api/favorites') {
          check(buyer, 'Masuk sebagai pembeli untuk menyimpan favorit.', 401)
          check(b.buyer === buyer.id, 'Akun sudah berubah. Muat ulang halaman.', 409)
          limit('favorites:' + buyer.id, 60)
          const product = str(b.product, 64, true)
          check(typeof b.saved === 'boolean')
          if (b.saved) {
            check(
              await one(
                'SELECT p.id FROM products p JOIN shops s ON s.id=p.shop WHERE p.id=? AND p.available=1 AND (s.example=0 OR ?=1)',
                product,
                env.DEMO === '0' ? 0 : 1,
              ),
              'Item tidak tersedia.',
              404,
            )
            await run(
              'INSERT INTO buyer_favorites(buyer,product) VALUES(?,?) ON CONFLICT DO NOTHING',
              buyer.id,
              product,
            )
          } else await run('DELETE FROM buyer_favorites WHERE buyer=? AND product=?', buyer.id, product)
          changes.add('buyer:' + buyer.id)
          return { ok: true }
        }
        if (route === 'GET /api/gallery') {
          const row = await one(
            'SELECT g.photo,p.shop FROM product_gallery g JOIN products p ON p.id=g.product JOIN memberships m ON m.shop=p.shop WHERE g.product=? AND g.slot=? AND m.ends>? AND (p.available=1 OR p.shop=?)',
            str(searchParams.get('id'), 64, true),
            num(Number(searchParams.get('slot')), 0, 2),
            now,
            owner?.id || null,
          )
          check(row, 'Foto tidak tersedia.', 404)
          await checkMedia(db, row, owner)
          return row
        }
        if (pathname.startsWith('/api/pro/')) {
          check(owner && !owner.example, 'Masuk sebagai pelapak.', 403)
          limit('pro:' + owner.id, 30)
          if (route === 'GET /api/pro/plan') {
            // A merchant can still have a session from before Pro was introduced.
            if (!(await member(db, owner)).device) await registerDevice(owner)
            return planInfo(db, owner)
          }
          if (route === 'POST /api/pro/trial') await startTrial(db, owner, now)
          else if (route === 'POST /api/pro/custom') await savePromo(db, owner, b)
          else check(false, 'Tidak ditemukan.', 404)
          changes.add('catalog')
          changes.add('shop:' + owner.id)
          touch({ scope })
          return { ok: true }
        }
        const recipient = buyer ? 'buyer:' + buyer.id : owner && !owner.example ? 'dash:' + scope : null
        if (pathname === '/api/notifications')
          return notifications({ db, recipient, read: get, b, limit, announce })
        if (streaming) {
          check(recipient, 'Masuk untuk membuka chat.', 401)
          return {
            sid,
            audience: recipient,
            expires: session.expires,
          }
        }
        if (route === 'GET /api/logo') {
          const logo = await one(
            'SELECT l.photo,l.shop FROM shop_logos l JOIN memberships m ON m.shop=l.shop AND m.logo=l.id WHERE l.id=?',
            str(searchParams.get('id'), 64, true),
          )
          check(logo, 'Logo tidak tersedia.', 404)
          await checkMedia(db, logo, owner)
          return logo
        }
        if (route === 'GET /api/photo') {
          const product = await one(
            'SELECT p.photo,p.available,p.shop FROM products p JOIN shops s ON s.id=p.shop WHERE p.id=? AND s.example=0 AND (p.available=1 OR p.shop=?)',
            str(searchParams.get('id'), 64, true),
            owner?.id || null,
          )
          check(product?.photo?.startsWith('data:image/webp;base64,'), 'Foto tidak tersedia.', 404)
          await checkMedia(db, product, owner)
          return product
        }
        let revision
        if (
          route === 'GET /api/state' ||
          (owner && ['GET /api/mitra', 'GET /api/dashboard'].includes(route))
        ) {
          const keys =
            pathname === '/api/dashboard'
              ? ['dash:' + scope]
              : pathname === '/api/mitra'
                ? ['shop:' + owner.id, 'sales:' + scope]
                : ['catalog', 'buyer:' + buyer?.id]
          const expiry =
            pathname === '/api/state'
              ? await one(
                  'SELECT MIN(ends) AS ends FROM (SELECT ends FROM memberships WHERE ends>? UNION ALL SELECT deadline AS ends FROM shop_permits WHERE cleared IS NULL AND paused IS NULL AND deadline>?) expiries',
                  now,
                  now,
                )
              : await one('SELECT ends FROM memberships WHERE shop=? AND ends>?', owner.id, now)
          revision = versions.read(route + '@' + (expiry?.ends || 0), session ? sid : '', keys, now)
          if (searchParams.get('since') === revision) return { unchanged: true }
        }
        if (route === 'POST /api/location') return gps.locate({ db, b, buyer, sid, shopById, limit })
        if (pathname === '/api/payment-settings') {
          const result = await settings({ db, owner, b, limit, ip, route })
          if (!get) await creditInvitation()
          return result
        }
        if (pathname === '/api/payment')
          return payment({ db, b, route, searchParams, buyer, scope, limit, touch })
        if (route === 'GET /api/mitra') {
          if (!owner) {
            const shops =
              buyer || env.DEMO === '0'
                ? []
                : await all('SELECT id,name,city,example FROM shops WHERE example=1')
            return { buyer: !!buyer, owner: null, shops, support }
          }
          const sold = new Map()
          for (const row of await all(
            "SELECT items FROM orders WHERE scope=? AND status='Selesai' AND finished>=?",
            scope,
            now - 7 * day,
          )) {
            for (const item of JSON.parse(row.items))
              sold.set(item.id, (sold.get(item.id) || 0) + item.qty)
          }
          const products = (
            await productsFor(
              db,
              owner.id,
              catalogFields +
                ',COALESCE((SELECT revision FROM stock_versions WHERE product=products.id),0) AS stock_version',
            )
          )
            .map((p) => ({ ...p, sold: p.base + (sold.get(p.id) || 0) }))
            .sort((a, b) => b.sold - a.sold)
          if (!owner.example) {
            await decorate(db, [owner], products, owner.id)
            await applySafety(db, [owner], products, owner.id)
          }
          return { revision, owner, products, support }
        }
        if (route === 'GET /api/state') {
          const shops = await all(
            'SELECT ' + publicShop + ' FROM shops WHERE example=0 OR ?=1',
            env.DEMO === '0' ? 0 : 1,
          )
          const byShop = new Map(shops.map((s) => [s.id, s]))
          const sales = {}
          for (const row of await all(
            `SELECT o.items FROM orders o JOIN shops s ON s.id=o.shop WHERE o.finished>=? AND ((${rankedSale}) OR (s.example=1 AND o.status='Selesai' AND o.scope=o.shop||?))`,
            now - 7 * day,
            '@' + visitor,
          )) {
            for (const { id, qty } of JSON.parse(row.items)) sales[id] = (sales[id] || 0) + qty
          }
          const products = (await all('SELECT ' + catalogFields + ' FROM products WHERE available=1'))
            .filter((p) => byShop.has(p.shop))
            .map(({ base, keywords, ...p }) => ({
              ...withPhoto(p),
              aliases: keywords.split(','),
              sold: (byShop.get(p.shop).example ? base : 0) + (sales[p.id] || 0),
            }))
            .sort((a, b) => b.sold - a.sold)

          await decorate(db, shops, products)
          const visible = await applySafety(db, shops, products)
          const listed = new Set(visible.shops.map((s) => s.id))
          const orders = buyer
            ? (
                await all(
                  "SELECT id,shop,items,created,status,note,(SELECT stars FROM reviews WHERE order_id=orders.id) AS stars,(SELECT reason FROM buyer_cancellations WHERE orderId=orders.id) AS cancel_reason,(SELECT code FROM confirmations WHERE orderId=orders.id) AS code,(SELECT count(*) FROM messages WHERE orderId=orders.id AND side='seller' AND seen=0) AS unread," +
                    summaryFields +
                    orderJoin +
                    "WHERE customer=? ORDER BY CASE WHEN status IN ('Baru','Diproses') THEN 0 ELSE 1 END,created DESC",
                  buyer.id,
                )
              ).map(parseOrder)
            : []
          // A delisted shop is still identifiable on its buyer's orders, without public contact details.
          for (const order of orders) {
            if (listed.has(order.shop)) continue
            const shop = byShop.get(order.shop)
            order.unavailable = true
            order.shopName = shop?.name || 'Lapak tidak tersedia'
            order.shopKind = shop?.kind
          }
          const favorites = buyer
            ? (
                await all(
                  'SELECT f.product FROM buyer_favorites f JOIN products p ON p.id=f.product JOIN shops s ON s.id=p.shop WHERE f.buyer=? AND (s.example=0 OR ?=1)',
                  buyer.id,
                  env.DEMO === '0' ? 0 : 1,
                )
              ).map((row) => row.product)
            : []
          return { revision, ...visible, orders, owner: null, buyer, favorites, support }
        }
        if (route === 'POST /api/buyer') {
          check(!session?.owner, 'Keluar dari lapak sebelum masuk sebagai pembeli.', 403)
          check(!buyer || b.mode === 'logout', 'Keluar dari akun pembeli terlebih dahulu.', 409)
          const id = b.mode === 'logout' ? null : await authenticate({ b, db, limit, ip, buyer: true })
          if (!id && !session) return { ok: true }
          await renew('buyer', id)
          return { ok: true }
        }
        if (route === 'POST /api/access') {
          check(!session?.buyer, 'Keluar dari akun pembeli sebelum masuk ke lapak.', 403)
          check(!owner || b.mode === 'logout', 'Keluar dari lapak terlebih dahulu.', 409)
          let id = null
          if (b.mode === 'demo') {
            limit('demo:' + ip, 12)
            const store = await shopById(b.id)
            check(store?.example, 'Lapak contoh tidak tersedia.')
            id = store.id
          } else if (b.mode !== 'logout') id = await authenticate({ b, db, limit, ip, buyer: false })
          if (!id && !session) return { ok: true }
          if (b.mode === 'register') {
            await checkIdentity(db, await shopById(id))
            await submitPermit(db, id, b.nib, now, true)
            changes.add('catalog')
          }
          if (id && b.mode !== 'demo')
            await registerDevice(await shopById(id), b.mode === 'register' ? b.referral : null)
          await renew('owner', id)
          return { ok: true }
        }
        if (route === 'GET /api/receipt') {
          check(owner || buyer, 'Masuk untuk membuka struk.', 401)
          const order = await one(
            "SELECT o.id,o.shop,o.name,o.items,o.channel,o.finished,r.snapshot,c.method FROM orders o LEFT JOIN order_checkout c ON c.orderId=o.id LEFT JOIN receipt_shops r ON r.orderId=o.id WHERE o.id=? AND o.status='Selesai' AND (o.scope=? OR o.customer=?)",
            str(searchParams.get('id'), 64, true),
            scope || null,
            buyer?.id || null,
          )
          check(order, 'Struk tidak tersedia.', 404)
          const { snapshot, ...details } = order
          const shop = snapshot ? JSON.parse(snapshot) : await shopById(order.shop)
          check(shop, 'Struk tidak tersedia.', 404)
          if (shop.logo)
            shop.logo = (
              await one('SELECT photo FROM shop_logos WHERE id=? AND shop=?', shop.logo, order.shop)
            )?.photo
          return { ...parseOrder(details), shop }
        }
        if (pathname === '/api/chat' || route === 'POST /api/chat/typing')
          return chat({ db, scope, buyer, route, b, query: searchParams, limit, ip, touch, announce })
        if (owner && !get && ['/api/profile', '/api/product'].includes(pathname)) {
          limit('catalog:' + owner.id, 30)
          changes.add('catalog')
          changes.add('shop:' + owner.id)
        }
        if (route === 'POST /api/profile') {
          check(owner && !owner.example, 'Masuk dengan akun pemilik lapak.', 403)
          check(
            b.kind === owner.kind || !(await one('SELECT id FROM products WHERE shop=?', owner.id)),
            'Jenis usaha tidak bisa diubah setelah katalog dibuat.',
          )
          await run(
            'UPDATE shops SET name=?,city=?,area=?,phone=?,province=?,kind=?,address=?,lat=?,lng=?,about=?,hours=? WHERE id=?',
            ...profile(b),
            owner.id,
          )
          if (b.logo !== undefined) await saveLogo(db, owner, b.logo)
          const updated = await shopById(owner.id)
          await checkIdentity(db, updated)
          if (
            ['phone', 'lat', 'lng', 'name', 'address', 'city', 'province', 'kind'].some(
              (field) => updated[field] !== owner[field],
            )
          ) {
            await run('UPDATE shop_permits SET cleared=NULL WHERE shop=?', owner.id)
            await run(
              'UPDATE memberships SET confirmed=CASE WHEN confirmed=? THEN confirmed ELSE NULL END,approved=0 WHERE shop=?',
              updated.phone,
              owner.id,
            )
            await run(
              'UPDATE invitations SET cleared=0 WHERE (invitee=? OR inviter=?) AND awarded IS NULL',
              owner.id,
              owner.id,
            )
          }
          await creditInvitation()
          return { ok: true }
        }
        if (route === 'POST /api/cancel') {
          check(buyer, 'Masuk sebagai pembeli.', 401)
          const id = str(b.id, 64, true)
          check(cancelReasons.includes(b.reason), 'Pilih alasan pembatalan.')
          const other = b.reason === 'Lainnya'
          check(
            !other || validCancelDetail(b.detail),
            'Tulis alasan pembatalan dalam 5 sampai 200 karakter.',
          )
          check(
            await run(
              "UPDATE orders SET status='Batal' WHERE status='Baru' AND customer=? AND id=?",
              buyer.id,
              id,
            ),
            'Status pesanan sudah berubah. Cek Pesanan saya atau hubungi lapak.',
            409,
          )
          const order = await one('SELECT scope,customer,shop FROM orders WHERE id=?', id)
          touch(order)
          await gateStatus(db, id, 'Batal')
          await run(
            'INSERT INTO buyer_cancellations(orderId,reason,created) VALUES(?,?,?)',
            id,
            other ? b.detail.trim() : b.reason,
            now,
          )
          await run('DELETE FROM confirmations WHERE orderId=?', id)
          if (order.scope === order.shop) await notify(db, 'dash:' + order.scope, id, 'buyer_cancel')
          return { ok: true }
        }
        const placing = route === 'POST /api/buy'
        check(placing || owner, 'Masuk ke lapak terlebih dahulu.', 401)
        if (route === 'GET /api/dashboard') {
          const membership = await member(db, owner)
          const orders = (
            await all(
              'SELECT id,name,phone,items,note,status,channel,created,finished,' +
                (membership.active
                  ? '(SELECT costs FROM sale_costs WHERE order_id=orders.id) AS costs,'
                  : '') +
                "(SELECT reason FROM buyer_cancellations WHERE orderId=orders.id) AS cancel_reason,CAST(EXISTS(SELECT 1 FROM buyers WHERE id=orders.customer) AS INTEGER) AS online,CAST(EXISTS(SELECT 1 FROM confirmations WHERE orderId=orders.id) AS INTEGER) AS pending,(SELECT count(*) FROM messages WHERE orderId=orders.id AND side='buyer' AND seen=0) AS unread," +
                summaryFields +
                orderJoin +
                'WHERE scope=? ORDER BY created DESC',
              scope,
            )
          ).map(parseOrder)
          const recipes = (
            await all('SELECT * FROM recipes WHERE scope=? ORDER BY ' + db.recipeOrder + ' DESC', scope)
          ).map((r) => ({ ...JSON.parse(r.data), id: r.id }))
          const inbox = (
            await all('SELECT * FROM inbox WHERE shop=? AND archived=0 ORDER BY created DESC', owner.id)
          ).map((m) => ({ ...m, parsed: JSON.parse(m.parsed) }))
          return {
            revision,
            orders,
            pro: { active: membership.active, trial: membership.trial, ends: membership.ends },
            recipes,
            inbox,
            configured: !!(
              env.META_APP_SECRET &&
              env.META_VERIFY_TOKEN &&
              Object.values(accounts).includes(owner.id)
            ),
          }
        }
        if (placing || route === 'POST /api/record') {
          if (placing) {
            check(buyer, 'Masuk sebagai pembeli untuk memesan.', 401)
            check(b.confirmed === true, 'Konfirmasi pesanan dulu. Muat ulang halaman bila diperlukan.')
          }
          const store = placing ? await shopById(b.shop, true) : owner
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

          const ids = b.items.map((item) => str(item.id, 64, true))
          check(new Set(ids).size === ids.length)
          const attempt = await submission({ db, sid, placing, buyer, store, target, b })
          if (attempt.id || attempt.similar) return attempt
          if (placing) await checkTrade(db, store)
          if (placing) {
            limit('buy:' + buyer.id, 8, 600000)
            limit('orders:' + ip, 32, 600000)
          } else limit('record:' + scope, 40)
          const rows = await db.all(
            'SELECT id,name,price,keywords,description,unit,duration,(SELECT bundle FROM product_details WHERE product=products.id) AS bundle FROM products WHERE shop=? AND available=1 AND id IN (' +
              ids.map(() => '?').join(',') +
              ')',
            store.id,
            ...ids,
          )
          const catalog = new Map(rows.map((p) => [p.id, p]))
          const items = b.items.map((item, i) => {
            const p = catalog.get(ids[i])
            check(p, 'Salah satu menu tidak tersedia. Muat ulang dan pilih lagi.')
            check(p.price === item.price, 'Harga menu berubah. Muat ulang dan periksa ulang pesanan.')
            if (placing) validate(listingRisk(p))
            return { id: p.id, name: p.name, price: p.price, qty: num(item.qty, 1, placing ? 100 : 999) }
          })

          const name = placing ? buyer.name : str(b.name, 80, true)
          const phone = placing ? buyer.phone : str(b.phone || '', 32)
          const note = str(b.note || '', 700)
          let confirm = false
          if (placing && !simulated) {
            await checkCancellations(db, buyer.id, store.id, now)
            const active = await all(
              "SELECT shop FROM orders WHERE customer=? AND scope=shop AND status IN ('Baru','Diproses')",
              buyer.id,
            )
            const blocked = orderBlock(active, store.id)
            check(!blocked, blocked + '. Periksa Pesanan saya.', 409)
            confirm = !(await one(
              "SELECT id FROM orders WHERE customer=? AND shop=? AND status='Selesai'",
              buyer.id,
              store.id,
            ))
          }
          const id = randomUUID()
          if (!placing && b.ref) {
            check(
              await run(
                'UPDATE inbox SET archived=1,body=?,parsed=?,sender=? WHERE shop=? AND ref=? AND archived=0',
                '',
                '{}',
                '',
                owner.id,
                str(b.ref, 512),
              ),
              'Draf sudah diproses.',
            )
          }
          await run(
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
          if (placing) {
            await gps.order({ db, buyer, sid, store, b, id })
            if (!simulated) await notify(db, 'dash:' + target, id, 'incoming')
          }
          await attempt.save(id)
          touch({ scope: target, customer: buyer?.id })
          if (confirm)
            await run(
              'INSERT INTO confirmations(orderId,code) VALUES(?,?)',
              id,
              String(randomInt(100000, 1000000)),
            )
          return { id }
        }
        if (route === 'POST /api/dismiss') {
          touch({ scope })
          await run(
            'UPDATE inbox SET archived=1,body=?,parsed=?,sender=? WHERE shop=? AND ref=?',
            '',
            '{}',
            '',
            owner.id,
            str(b.ref, 512),
          )
          return { ok: true }
        }
        if (route === 'POST /api/status') {
          const id = str(b.id, 64)
          const order = await one(
            'SELECT scope,customer,status FROM orders WHERE id=? AND scope=?' + db.lock,
            id,
            scope,
          )
          const next = { Baru: ['Diproses', 'Batal'], Diproses: ['Selesai', 'Batal'] }
          check(next[order?.status]?.includes(b.status), 'Status pesanan sudah berubah.')
          touch(order)
          await gateStatus(db, id, b.status, b.received)
          if (await one('SELECT 1 FROM confirmations WHERE orderId=?', id)) {
            if (b.status === 'Diproses') {
              limit('code:' + id, 6, 600000)
              check(
                await one(
                  'SELECT 1 FROM confirmations WHERE orderId=? AND code=?',
                  id,
                  str(b.code || '', 6, true),
                ),
                'Kode konfirmasi tidak sesuai.',
              )
            }
            await run('DELETE FROM confirmations WHERE orderId=?', id)
          }
          if (b.status === 'Selesai') {
            const plan = await member(db, owner)
            if (plan.active && !owner.example) await freezeCosts(db, owner.id, id)
            changes.add('sales:' + scope)
            if (!owner.example) changes.add('catalog')
            const { name, address, area, city, province, phone, example } = owner
            await run(
              'INSERT INTO receipt_shops(orderId,snapshot) VALUES(?,?)',
              id,
              JSON.stringify({
                name,
                address,
                area,
                city,
                province,
                phone,
                example,
                ...(plan.active && !example ? { pro: true } : {}),
                ...(plan.logo ? { logo: plan.logo } : {}),
              }),
            )
          }
          await run(
            'UPDATE orders SET status=?,finished=? WHERE id=?',
            b.status,
            b.status === 'Selesai' ? now : null,
            id,
          )
          if (order.customer && !owner.example) {
            await notify(db, 'buyer:' + order.customer, id, b.status)
            if (b.status === 'Selesai') await creditInvitation()
          }
          return { ok: true }
        }
        if (route === 'POST /api/recipe') {
          requirePro(await member(db, owner))
          limit('recipe:' + scope, 20)
          touch({ scope })
          check(Array.isArray(b.ingredients) && b.ingredients.length > 0 && b.ingredients.length <= 100)
          const recipe = {
            name: str(b.name, 80, true),
            ingredients: b.ingredients.map((i) => ({
              label: str(i.label, 80, true),
              cost: num(i.cost),
            })),
            operations: num(b.operations),
            packaging: num(b.packaging),
            portions: num(b.portions, 1, 100000),
            margin: num(b.margin, 0, 99),
          }
          if (b.product) {
            const product = str(b.product, 64, true)
            check(
              await one('SELECT id FROM products WHERE shop=? AND id=?', owner.id, product),
              'Item tidak ditemukan.',
            )
            const recipes = await all('SELECT id,data FROM recipes WHERE scope=?', scope)
            check(
              !recipes.some((row) => row.id !== b.id && JSON.parse(row.data).product === product),
              'Item ini sudah punya HPP. Edit hitungan tersimpan.',
              409,
            )
            recipe.product = product
          }
          if (b.id)
            check(
              await run(
                'UPDATE recipes SET data=? WHERE scope=? AND id=?',
                JSON.stringify(recipe),
                scope,
                str(b.id, 64),
              ),
            )
          else
            await run(
              'INSERT INTO recipes(id,scope,data) VALUES(?,?,?)',
              randomUUID(),
              scope,
              JSON.stringify(recipe),
            )
          return { ok: true }
        }
        if (route === 'POST /api/product') {
          check(!owner.example, 'Daftarkan lapak sendiri untuk mengelola menu.')
          check(b.toggle === undefined, 'Muat ulang halaman untuk memperbarui stok.', 409)
          if (!b.id && !(await member(db, owner)).active)
            check(
              (await one('SELECT COUNT(*) AS n FROM products WHERE shop=?', owner.id)).n <
                proTerms.freeItems,
              'Paket Gratis memuat 15 item. Aktifkan Pro untuk menambah item.',
              403,
            )
          if (b.available !== undefined) {
            check(typeof b.available === 'boolean', 'Pilih status ketersediaan.')
            const item = await one(
              'SELECT available,name,description,keywords,unit,duration,(SELECT bundle FROM product_details WHERE product=products.id) AS bundle FROM products WHERE id=? AND shop=?',
              str(b.id, 64),
              owner.id,
            )
            check(item, 'Produk tidak ditemukan.', 404)
            if (Boolean(item.available) === b.available) return { ok: true }
            const current = await one('SELECT revision FROM stock_versions WHERE product=?', b.id)
            check(
              b.stock_version === (current?.revision || 0),
              'Stok sudah berubah. Periksa lagi sebelum mengubahnya.',
              409,
            )
            if (b.available) validate(listingRisk(item))
            await run(
              'UPDATE products SET available=? WHERE id=? AND shop=?',
              b.available ? 1 : 0,
              str(b.id, 64),
              owner.id,
            )
            await run(
              'INSERT INTO stock_versions(product,revision) VALUES(?,1) ON CONFLICT(product) DO UPDATE SET revision=stock_versions.revision+1',
              b.id,
            )
          } else {
            const photo = b.id && b.photo === undefined ? null : b.photo ? image(b.photo) : ''
            check((owner.kind === 'Jasa' ? services : categories).includes(b.category))
            const name = str(b.name, 72, true)
            check(
              !(await one(
                'SELECT id FROM products WHERE shop=? AND lower(name)=lower(?) AND id<>?',
                owner.id,
                name,
                b.id || '',
              )),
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
            const itemId = b.id ? str(b.id, 64, true) : randomUUID()
            validate(risk(name, ...values.slice(4)))
            if (b.id)
              check(
                await run(
                  'UPDATE products SET name=?,category=?,price=?,photo=COALESCE(?,photo),keywords=?,description=?,unit=?,duration=? WHERE id=? AND shop=?',
                  ...values,
                  str(b.id, 64),
                  owner.id,
                ),
              )
            else
              await run(
                'INSERT INTO products(name,category,price,photo,keywords,description,unit,duration,id,shop) VALUES(?,?,?,?,?,?,?,?,?,?)',
                ...values,
                itemId,
                owner.id,
              )
            await saveDetails(db, owner, itemId, b.details)
            await saveStandard(db, itemId, b)
          }
          await creditInvitation()
          return { ok: true }
        }
        check(false, 'Tidak ditemukan.', 404)
      })
      // No database connection stays open for a stream. Publish only after commit.
      if (streaming) return events.subscribe(result, ip, res)
      if (get && ['/api/photo', '/api/gallery', '/api/logo'].includes(pathname)) {
        return send(
          Buffer.from(result.photo.slice(23), 'base64'),
          200,
          'image/webp',
          result.available ? 'private, max-age=300' : 'no-store',
        )
      }
      versions.commit(changes)
      if (cookie && sid) events.revoke(sid)
      if (cookie || deviceCookie) res.setHeader('Set-Cookie', [cookie, deviceCookie].filter(Boolean))
      if (notice) {
        for (const key of notice.audience) events.publish(key, notice.event)
      } else if (!get && ['/api/status', '/api/cancel', '/api/buy', '/api/payment'].includes(pathname)) {
        for (const key of changes) events.publish(key, { type: 'order', order: result.id || b.id })
      }
      return send(result)
    } catch (e) {
      const status = e.status || (e instanceof SyntaxError ? 400 : 500)
      if (status === 429) res.setHeader('Retry-After', String(e.retryAfter || 60))
      if (status === 500) console.error('Gagal memproses permintaan', e.code || e.name)
      send({ error: e.status ? e.message : 'Permintaan gagal diproses. Silakan coba lagi.' }, status)
    }
  }
  handle.stopStreams = events.stop
  handle.close = () => {
    events.stop()
    gps.close()
    return database.close()
  }
  return handle
}
