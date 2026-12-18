import { randomUUID } from 'node:crypto'
import { check, str, num } from './market.js'

const shopFields = 's.name,s.city,s.area,s.kind,m.code,m.ends,m.trial,p.deadline,p.cleared,p.paused'
const shops = ' FROM shops s JOIN memberships m ON m.shop=s.id JOIN shop_permits p ON p.shop=s.id '

export async function adminTools({ db, login, route, b, searchParams, changes }) {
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
      return list(
        'SELECT r.id,r.reason,r.note,r.created,r.resolved,r.reply,s.name,s.city,m.code,CAST(r.buyer IS NULL AS INTEGER) AS merchant FROM shop_reports r JOIN shops s ON s.id=r.shop JOIN memberships m ON m.shop=s.id WHERE r.resolved IS ' +
          (done ? 'NOT ' : '') +
          'NULL AND (lower(s.name) LIKE ? OR lower(r.reason) LIKE ? OR lower(r.id) LIKE ? OR lower(m.code) LIKE ?) ORDER BY ' +
          (done ? 'r.resolved DESC' : 'r.created') +
          ',r.id',
        q,
        q,
        q,
        q,
      )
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
