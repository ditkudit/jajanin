import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline/promises'
import { openStore } from './database.js'
import { check, phoneNumber, str } from './market.js'
import { settle } from './pro.js'

// Operator-only. This module is never imported by the web server.
export async function administer(db, action, code, evidence, reply) {
  if (action === 'reports')
    return db.all(
      'SELECT r.id,m.code,s.name,r.reason,r.note,r.created FROM shop_reports r JOIN shops s ON s.id=r.shop JOIN memberships m ON m.shop=s.id WHERE r.resolved IS NULL ORDER BY r.created',
    )
  if (action === 'permits')
    return db.all(
      'SELECT m.code,s.name,p.nib,p.deadline,p.cleared,p.paused FROM shop_permits p JOIN shops s ON s.id=p.shop JOIN memberships m ON m.shop=p.shop ORDER BY p.deadline',
    )
  if (action === 'list')
    return db.all(
      'SELECT m.code,s.name,s.phone,m.confirmed IS NOT NULL AS confirmed,m.approved,source.code AS inviter,s.lat,s.lng,i.shared_ip,i.cleared,i.awarded FROM memberships m JOIN shops s ON s.id=m.shop LEFT JOIN invitations i ON i.invitee=m.shop LEFT JOIN memberships source ON source.shop=i.inviter ORDER BY s.name',
    )
  const row = await db.one(
    'SELECT s.id,s.phone,m.confirmed FROM shops s JOIN memberships m ON s.id=m.shop WHERE m.code=? AND s.example=0' +
      db.lock,
    str(code, 12, true).toUpperCase(),
  )
  check(row, 'Kode lapak tidak ditemukan.')
  if (action === 'resolve') {
    check(
      await db.run(
        'UPDATE shop_reports SET resolved=?,reply=? WHERE shop=? AND id=? AND resolved IS NULL',
        Date.now(),
        str(reply, 500, true),
        row.id,
        str(evidence, 64, true),
      ),
      'Laporan aktif tidak ditemukan.',
    )
    return { updated: true }
  }
  if (['approve-permit', 'pause', 'resume'].includes(action)) {
    const permit = await db.one('SELECT * FROM shop_permits WHERE shop=?' + db.lock, row.id)
    check(permit, 'Data perizinan tidak ditemukan.')
    if (action === 'approve-permit') {
      check(
        permit.nib && !permit.paused && row.confirmed === row.phone && evidence === '--izin-diperiksa',
        'Konfirmasi WhatsApp dan periksa NIB, KBLI, standar produk dan izin terkait terlebih dahulu.',
      )
      check(
        !(await db.one(
          'SELECT shop FROM shop_permits WHERE shop<>? AND nib=? AND (paused IS NOT NULL OR cleared IS NOT NULL)',
          row.id,
          permit.nib,
        )),
        'NIB perlu ditinjau.',
      )
      await db.run('UPDATE shop_permits SET cleared=? WHERE shop=?', Date.now(), row.id)
    } else {
      check(
        evidence === '--kasus-diperiksa',
        'Periksa laporan, bukti dan identitas lapak terlebih dahulu.',
      )
      await db.run(
        'UPDATE shop_permits SET paused=? WHERE shop=?',
        action === 'pause' ? Date.now() : null,
        row.id,
      )
    }
    return { updated: true }
  }
  if (action === 'reviews')
    return db.all(
      'SELECT order_id,stars,body,hidden FROM reviews WHERE shop=? ORDER BY created DESC',
      row.id,
    )
  if (['hide-review', 'show-review'].includes(action)) {
    check(
      await db.run(
        'UPDATE reviews SET hidden=? WHERE shop=? AND order_id=?',
        action === 'hide-review' ? 1 : 0,
        row.id,
        str(evidence, 64, true),
      ),
      'Ulasan tidak ditemukan.',
    )
    return { updated: true }
  }
  if (action === 'confirm-phone') {
    check(phoneNumber(evidence) === row.phone, 'Nomor berbeda dari profil saat ini.')
    check(
      !(await db.one('SELECT shop FROM memberships WHERE confirmed=? AND shop<>?', row.phone, row.id)),
      'Nomor sudah dikonfirmasi untuk lapak lain.',
    )
    await db.run('UPDATE memberships SET confirmed=? WHERE shop=?', row.phone, row.id)
  } else if (action === 'verify-store') {
    check(
      row.confirmed === row.phone && evidence === '--usaha-diperiksa',
      'Verifikasi nomor dan periksa identitas atau bukti usaha lebih dulu.',
    )
    await db.run('UPDATE memberships SET approved=1 WHERE shop=?', row.id)
    return { updated: true }
  } else if (action === 'clear-location') {
    check(evidence === '--lokasi-diperiksa', 'Periksa kedua usaha terlebih dahulu.')
    check(
      await db.run('UPDATE invitations SET cleared=1 WHERE invitee=? AND awarded IS NULL', row.id),
      'Undangan tidak ditemukan atau sudah diproses.',
    )
  } else if (action === 'revoke') {
    await db.run('UPDATE memberships SET approved=0,confirmed=NULL WHERE shop=?', row.id)
    return { updated: true }
  } else throw Error('Perintah tidak dikenal.')
  let awarded = 0
  const pending = await db.all(
    'SELECT invitee FROM invitations WHERE (inviter=? OR invitee=?) AND awarded IS NULL ORDER BY joined,invitee',
    row.id,
    row.id,
  )
  for (const { invitee } of pending) if (await settle(db, invitee)) awarded++
  return { updated: true, awarded }
}

async function main() {
  const [action, code, arg] = process.argv.slice(2)
  check(
    action,
    'Gunakan list, reports, resolve, permits, approve-permit, pause, resume, confirm-phone, verify-store, clear-location, revoke, reviews, hide-review, atau show-review.',
  )
  try {
    process.loadEnvFile()
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  check(
    process.env.DB_DRIVER || process.env.DATABASE_URL || process.env.DB_FILE,
    'Tentukan konfigurasi database aplikasi terlebih dahulu.',
  )
  let evidence = arg,
    reply
  if (action === 'confirm-phone' || action === 'resolve') {
    const input = createInterface({ input: process.stdin, output: process.stdout })
    try {
      if (action === 'resolve')
        reply = await input.question('Jawaban untuk pelapor tanpa menyertakan data pribadi: ')
      else evidence = await input.question('Nomor WhatsApp yang sudah dibuktikan pemiliknya: ')
    } finally {
      input.close()
    }
  }
  const store = await openStore(process.env.DB_FILE || 'data/jajanin.sqlite', process.env)
  try {
    const result = await store.transaction((db) => administer(db, action, code, evidence, reply))
    console.log(JSON.stringify(result, null, 2))
  } finally {
    await store.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(
      err.status ? err.message : 'Operasi gagal. Periksa perintah, akses database dan konflik nomor.',
    )
    process.exitCode = 1
  })
}
