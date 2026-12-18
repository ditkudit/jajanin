import { check, num, str } from './market.js'

export const reviewTables = [
  'CREATE TABLE IF NOT EXISTS reviews(order_id TEXT PRIMARY KEY REFERENCES orders(id), shop TEXT NOT NULL REFERENCES shops(id), stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5), body TEXT NOT NULL, created BIGINT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)',
  'CREATE INDEX IF NOT EXISTS shop_reviews ON reviews(shop,hidden,created DESC,order_id DESC)',
]

export async function reviewSummary(db, shop) {
  const rows = await db.all(
    'SELECT shop,COUNT(*) AS n,SUM(stars) AS points FROM reviews WHERE hidden=0' +
      (shop ? ' AND shop=?' : '') +
      ' GROUP BY shop',
    ...(shop ? [shop] : []),
  )
  return new Map(
    rows.map((row) => [
      row.shop,
      { rating: Math.round((row.points * 10) / row.n) / 10, reviewCount: row.n },
    ]),
  )
}

export async function reviews({ db, buyer, b, read, query, limit, ip, changes }) {
  if (read) {
    limit('reviews:' + ip, 90)
    const shop = str(query.get('shop'), 64, true)
    const offset = num(Number(query.get('offset') || 0), 0, 1000000)
    const counts = [0, 0, 0, 0, 0]
    for (const row of await db.all(
      'SELECT stars,COUNT(*) AS n FROM reviews WHERE shop=? AND hidden=0 GROUP BY stars',
      shop,
    ))
      counts[row.stars - 1] = row.n
    // Public responses never include order IDs, names, phone numbers or payment details.
    const rows = await db.all(
      'SELECT stars,body,created FROM reviews WHERE shop=? AND hidden=0 ORDER BY created DESC,order_id DESC LIMIT 10 OFFSET ?',
      shop,
      offset,
    )
    return { counts, rows }
  }
  check(buyer, 'Masuk sebagai pembeli.', 401)
  limit('review:' + buyer.id, 12)
  const id = str(b.order, 64, true)
  const order = await db.one(
    "SELECT o.shop FROM orders o JOIN shops s ON s.id=o.shop WHERE o.id=? AND o.customer=? AND o.status='Selesai' AND o.scope=o.shop AND s.example=0 AND s.phone<>?",
    id,
    buyer.id,
    buyer.phone,
  )
  check(order, 'Hanya pembeli dari pesanan selesai yang bisa mengulas lapak ini.', 403)
  const stars = num(b.stars, 1, 5)
  const body = str(b.body ?? '', 500)
  check(
    !/(?:\d[\s().+-]*){8}|https?:|www\.|\S+@\S+\.|[\u0000-\u0008\u000b-\u001f\u007f]/iu.test(body),
    'Jangan sertakan nomor pribadi, email, atau tautan dalam ulasan.',
  )
  check(
    await db.run(
      'INSERT INTO reviews(order_id,shop,stars,body,created) VALUES(?,?,?,?,?) ON CONFLICT(order_id) DO NOTHING',
      id,
      order.shop,
      stars,
      body,
      Date.now(),
    ),
    'Pesanan ini sudah dinilai.',
    409,
  )
  changes.add('catalog')
  changes.add('buyer:' + buyer.id)
  changes.add('shop:' + order.shop)
  changes.add('dash:' + order.shop)
  return { ok: true }
}
