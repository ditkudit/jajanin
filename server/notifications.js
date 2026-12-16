import { randomUUID } from 'node:crypto'
import { check, str } from './market.js'

export const notificationTables = [
  'CREATE TABLE IF NOT EXISTS order_notifications(id TEXT PRIMARY KEY, recipient TEXT NOT NULL, order_id TEXT NOT NULL REFERENCES orders(id), kind TEXT NOT NULL, created BIGINT NOT NULL, seen INTEGER NOT NULL DEFAULT 0)',
  'CREATE INDEX IF NOT EXISTS recent_notifications ON order_notifications(recipient,created DESC,id DESC)',
]

// Store only references and a predefined event type, in the order transaction.
export async function notify(db, recipient, order, kind) {
  await db.run(
    'INSERT INTO order_notifications(id,recipient,order_id,kind,created) VALUES(?,?,?,?,?)',
    randomUUID(),
    recipient,
    order,
    kind,
    Date.now(),
  )
  await db.run(
    'DELETE FROM order_notifications WHERE id IN (SELECT id FROM order_notifications WHERE recipient=? ORDER BY created DESC,id DESC LIMIT 50 OFFSET 50)',
    recipient,
  )
}

export async function notifications({ db, recipient, read, b, limit, announce }) {
  check(recipient, 'Masuk untuk melihat notifikasi.', 401)
  limit('notifications:' + recipient, 120)
  if (read) {
    return db.all(
      'SELECT id,order_id,kind,created,seen FROM order_notifications WHERE recipient=? ORDER BY created DESC,id DESC LIMIT 50',
      recipient,
    )
  }
  // Mark only the IDs visible at click time. A concurrent arrival stays unread.
  check(Array.isArray(b.ids) && b.ids.length > 0 && b.ids.length <= 50)
  const ids = b.ids.map((id) => str(id, 64, true))
  const changed = await db.run(
    'UPDATE order_notifications SET seen=1 WHERE recipient=? AND seen=0 AND id IN (' +
      ids.map(() => '?').join(',') +
      ')',
    recipient,
    ...ids,
  )
  if (changed) announce([recipient], { type: 'notifications' })
  return { ok: true }
}
