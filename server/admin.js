import { randomUUID } from 'node:crypto'
import { check, str, num } from './market.js'
import { notify } from './notifications.js'
import { total } from '../src/domain.js'
import { allows } from './admin-policy.js'

const shopFields = 's.name,s.city,s.area,s.kind,m.code,m.ends,m.trial,p.deadline,p.cleared,p.paused'
const shops = ' FROM shops s JOIN memberships m ON m.shop=s.id JOIN shop_permits p ON p.shop=s.id '

export async function adminTools({ db, actor, route, b, searchParams, changes }) {
  const { login } = actor
  const required = {
    'GET /api/admin/shops': 'shops',
    'GET /api/admin/tickets': 'tickets',
    'GET /api/admin/history': 'history',
    'POST /api/admin/resolve': b.refund ? 'refund' : 'reply',
    'POST /api/admin/shop': b.action === 'revoke' ? 'revoke' : 'moderate',
  }[route]
  check(required, 'Tidak ditemukan.', 404)
  check(allows(actor, required), 'Akun ini tidak memiliki izin untuk tindakan tersebut.', 403)
  const now = Date.now()
  if (route.startsWith('GET ')) {
    const offset = num(Number(searchParams.get('offset') || 0), 0, 1000000)
    const q =
      '%' +
      str(searchParams.get('q') || '', 60)
        .toLowerCase()
        .replace(/[%_]/g, '') +
      '%'
    const list = async (sql, ...values) => {
      const rows = await db.all(sql + ' LIMIT 21 OFFSET ?', ...values, offset)
      return { rows: rows.slice(0, 20), more: rows.length > 20 }
    }
    if (route === 'GET /api/admin/shops')
      return list(
        'SELECT ' +
          shopFields +
          ', (SELECT COUNT(*) FROM products WHERE shop=s.id AND available=1) AS items, CAST(EXISTS(SELECT 1 FROM shop_checkout WHERE shop=s.id AND qris IS NOT NULL) AS INTEGER) AS qr, CAST(EXISTS(SELECT 1 FROM shop_checkout WHERE shop=s.id AND bank IS NOT NULL) AS INTEGER) AS bank' +
          shops +
          'WHERE s.example=0 AND (lower(s.name) LIKE ? OR lower(m.code) LIKE ? OR lower(s.city) LIKE ?) ORDER BY s.name,m.code',
        q,
        q,
        q,
      )
    if (route === 'GET /api/admin/tickets') {
      const done = searchParams.get('status') === 'done'
      const result = await list(
        'SELECT r.id,r.reason,r.note,r.created,r.resolved,r.reply,s.name,s.city,m.code,CAST(r.buyer IS NULL AS INTEGER) AS merchant,t.order_id,t.refunded,o.status,o.items,c.method,c.paystate FROM shop_reports r JOIN shops s ON s.id=r.shop JOIN memberships m ON m.shop=s.id LEFT JOIN order_reports t ON t.ticket=r.id LEFT JOIN orders o ON o.id=t.order_id LEFT JOIN order_checkout c ON c.orderId=o.id WHERE r.resolved IS ' +
          (done ? 'NOT ' : '') +
          'NULL AND (lower(s.name) LIKE ? OR lower(r.reason) LIKE ? OR lower(r.id) LIKE ? OR lower(m.code) LIKE ?) ORDER BY ' +
          (done ? 'r.resolved DESC' : 'r.created') +
          ',r.id',
        q,
        q,
        q,
        q,
      )
      result.rows = result.rows.map(({ items, ...row }) =>
        items ? { ...row, total: total(JSON.parse(items)) } : row,
      )
      return result
    }
    if (route === 'GET /api/admin/history')
      return list(
        'SELECT * FROM operator_log WHERE lower(target) LIKE ? OR lower(login) LIKE ? ORDER BY created DESC,id',
        q,
        q,
      )
    check(false, 'Tidak ditemukan.', 404)
  }

  const code = str(b.code, 12, true)
  const shop = await db.one(
    'SELECT s.id,' + shopFields + shops + 'WHERE m.code=? AND s.example=0' + db.lock,
    code,
  )
  check(shop, 'Lapak tidak ditemukan.', 404)
  let action, reason
  const stale = 'Status sudah berubah. Muat ulang dan periksa lagi.'
  if (route === 'POST /api/admin/resolve') {
    const id = str(b.id, 64, true)
    const reply = str(b.reply, 500, true)
    check(reply.length >= 5, 'Lengkapi jawaban untuk pelapor.')
    check(
      await db.run(
        'UPDATE shop_reports SET resolved=?,reply=? WHERE shop=? AND id=? AND resolved IS NULL',
        now,
        reply,
        shop.id,
        id,
      ),
      stale,
      409,
    )
    action = 'resolve'
    reason = id
    // Record only a completed, externally verified refund. This never moves money.
    if (b.refund) {
      const order = await db.one(
        'SELECT o.id,o.customer,o.status FROM orders o JOIN order_reports t ON t.order_id=o.id JOIN shop_reports r ON r.id=t.ticket WHERE t.ticket=? AND o.shop=? AND o.customer=r.buyer AND o.scope=o.shop' +
          db.lock,
        id,
        shop.id,
      )
      check(
        order &&
          ['Baru', 'Diproses'].includes(order.status) &&
          b.refund === order.id &&
          b.confirm === order.id.slice(0, 6).toUpperCase(),
        stale,
        409,
      )
      check(
        ['paid', 'review'].includes(b.paystate) &&
          (await db.run(
            "UPDATE order_checkout SET paystate='refunded',address=NULL,lat=NULL,lng=NULL,proof=NULL,destination=NULL WHERE orderId=? AND paystate=? AND method<>'COD'",
            order.id,
            b.paystate,
          )),
        stale,
        409,
      )
      await db.run("UPDATE orders SET status='Batal' WHERE id=?", order.id)
      await db.run('DELETE FROM confirmations WHERE orderId=?', order.id)
      await db.run('UPDATE order_reports SET refunded=? WHERE ticket=?', now, id)
      changes.add('buyer:' + order.customer)
      for (const recipient of ['buyer:' + order.customer, 'dash:' + shop.id])
        await notify(db, recipient, order.id, 'refunded')
      action = 'refund'
      reason = id + ' · ' + order.id
    }
  } else {
    check(
      route === 'POST /api/admin/shop' && ['revoke', 'pause', 'resume'].includes(b.action),
      'Tidak ditemukan.',
      404,
    )
    action = b.action
    reason = str(b.reason, 250, true)
    check(
      reason.length >= 10 && b.confirm === code,
      'Periksa kode lapak dan tulis alasan minimal 10 karakter.',
    )
    if (action === 'revoke') {
      check(shop.ends === b.ends && shop.ends > now, stale, 409)
      await db.run('UPDATE memberships SET ends=? WHERE shop=?', now, shop.id)
    } else {
      check(b.paused === shop.paused && (action === 'pause' ? !shop.paused : !!shop.paused), stale, 409)
      await db.run(
        'UPDATE shop_permits SET paused=? WHERE shop=?',
        action === 'pause' ? now : null,
        shop.id,
      )
    }
    changes.add('catalog')
    changes.add('shop:' + shop.id)
  }
  changes.add('dash:' + shop.id)
  await db.run(
    'INSERT INTO operator_log(id,login,action,target,reason,created) VALUES(?,?,?,?,?,?)',
    randomUUID(),
    login,
    action,
    code,
    reason,
    now,
  )
  return { ok: true }
}
