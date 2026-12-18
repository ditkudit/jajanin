import test from 'node:test'
import assert from 'node:assert/strict'
import { openStore, openSQLite } from '../server/database.js'
import { importDatabase } from '../server/migrate.js'
import { postgresTest, isolatedTarget } from './database.mjs'
import { enroll, member, settle, planInfo, decorate } from '../server/pro.js'
import { administer } from '../server/pro-admin.mjs'
import { reviewSummary } from '../server/reviews.js'
import {
  reportShop,
  submitPermit,
  checkTrade,
  tickets,
  checkMedia,
  checkIdentity,
} from '../server/safety.js'

const day = 86400000
async function fixture(t) {
  let target
  if (postgresTest) {
    target = isolatedTarget()
    const source = openSQLite(':memory:')
    try {
      await importDatabase(source, target.env, target.schema)
    } finally {
      source.close()
    }
  }
  const store = await openStore(':memory:', target?.env || {}, target?.schema)
  t.after(async () => {
    await store.close()
    await target?.drop()
  })
  return store
}
async function shop(db, n, reference, ip = 'ip-' + n) {
  const row = { id: 'shop-' + n, phone: '62812000000' + n }
  await db.run(
    "INSERT INTO shops(id,phone,hours,lat,lng,name) VALUES(?,?,'09-18',-6,?,?)",
    row.id,
    row.phone,
    105 + n / 100,
    row.id,
  )
  await enroll(db, row, 'device-' + n, ip, reference)
  const { code } = await member(db, row)
  return { ...row, code }
}

test('Pemeriksaan izin, pembekuan dan jawaban tiket dibatasi pada lapak yang ditinjau', async (t) => {
  const store = await fixture(t)
  await store.transaction(async (db) => {
    const a = await shop(db, 1),
      b = await shop(db, 2)
    const now = Date.now()
    await submitPermit(db, a.id, '1234567890123', now, true)
    await submitPermit(db, b.id, '', now, true)
    const result = await reportShop(db, { note: 'Banding' }, null, () => {}, 'ip', now, a)
    assert.equal((await administer(db, 'reports'))[0].id, result.id)
    await assert.rejects(administer(db, 'resolve', b.code, result.id, 'Diperiksa'))
    await administer(db, 'resolve', a.code, result.id, 'Diperiksa')
    assert.equal((await tickets(db, null, a))[0].reply, 'Diperiksa')
    assert.equal((await administer(db, 'reports')).length, 0)
    await assert.rejects(administer(db, 'approve-permit', a.code, '--izin-diperiksa'))
    await administer(db, 'confirm-phone', a.code, a.phone)
    await administer(db, 'approve-permit', a.code, '--izin-diperiksa')
    await db.run('UPDATE shop_permits SET deadline=?', now - 1)
    await checkTrade(db, a)
    await assert.rejects(checkTrade(db, b))
    await administer(db, 'pause', a.code, '--kasus-diperiksa')
    await assert.rejects(checkTrade(db, a))
    await assert.rejects(checkMedia(db, { shop: a.id }, b))
    await assert.rejects(checkIdentity(db, { ...b, phone: a.phone }))
    await checkIdentity(db, b)
    await assert.rejects(submitPermit(db, b.id, '1234567890123', now))
    await administer(db, 'resume', a.code, '--kasus-diperiksa')
    await checkTrade(db, a)
    assert.ok((await administer(db, 'permits')).find((row) => row.code === a.code).cleared)
  })
})

async function sales(db, row, buyers = ['a', 'b', 'a']) {
  for (const i of [0, 1, 2]) {
    await db.run(
      'INSERT INTO products(id,shop,photo) VALUES(?,?,?)',
      row.id + '-' + i,
      row.id,
      'data:image/webp;base64,example' + i,
    )
    const id = row.id + '-' + i
    await db.run(
      "INSERT INTO orders(id,shop,scope,customer,created,finished,status) VALUES(?,?,?,?,?,?,'Selesai')",
      id,
      row.id,
      row.id,
      buyers[i],
      Date.now(),
      Date.now(),
    )
    await db.run(
      "INSERT INTO order_checkout(orderId,method,paystate,delivery,distance) VALUES(?,'COD','paid',0,100)",
      id,
    )
  }
}

test('Bonus referral memerlukan pemeriksaan manual, dua pembeli dan pembayaran berbeda', async (t) => {
  const store = await fixture(t)
  await store.transaction(async (db) => {
    const a = await shop(db, 0)
    const b = await shop(db, 1, a.code, 'ip-0')
    await assert.rejects(administer(db, 'confirm-phone', a.code, b.phone))
    await assert.rejects(administer(db, 'verify-store', a.code, '--usaha-diperiksa'))
    await db.run(
      "INSERT INTO buyers(id,name,phone,password) VALUES('a','A','628123456781','x'),('b','B','628123456782','x'),('own','X',?,'x')",
      a.phone,
    )
    await sales(db, b, ['a', 'a', 'own'])
    await administer(db, 'confirm-phone', a.code, a.phone)
    await administer(db, 'confirm-phone', b.code, b.phone)
    assert.equal((await planInfo(db, b)).progress.customers, 1)
    assert.equal((await planInfo(db, b)).progress.sales, 2)
    await db.run("UPDATE orders SET customer='b' WHERE customer='own'")
    assert.equal((await planInfo(db, b)).progress.location, false)
    await db.run(
      "INSERT INTO shop_checkout(shop,revision,delivery,bank) VALUES(?,'x',0,?),(?,'y',0,?)",
      a.id,
      '{"number":"12345"}',
      b.id,
      '{"number":"12345"}',
    )
    await administer(db, 'clear-location', b.code, '--lokasi-diperiksa')
    assert.equal((await planInfo(db, b)).progress.payment, false)
    assert.equal((await member(db, a)).active, false)
    await db.run('UPDATE shop_checkout SET bank=? WHERE shop=?', '{"number":"23456"}', b.id)
    await db.run("UPDATE order_checkout SET paystate='cod' WHERE orderId=?", b.id + '-0')
    assert.equal(await settle(db, b.id), undefined)
    await db.run("UPDATE order_checkout SET paystate='paid'")
    await administer(db, 'revoke', a.code)
    assert.equal(await settle(db, b.id), undefined)
    assert.equal((await administer(db, 'confirm-phone', a.code, a.phone)).awarded, 1)
    assert.equal(await settle(db, b.id), undefined)
    assert.equal((await planInfo(db, a)).verified, false)
    await administer(db, 'verify-store', a.code, '--usaha-diperiksa')
    assert.equal((await planInfo(db, a)).verified, true)
    assert.equal((await planInfo(db, a)).invites[0].days, 7)
    assert.equal((await planInfo(db, b)).progress.valid, true)
  })
})

test('Moderasi membatasi perubahan ke lapak yang benar dan memperbarui nilai publik', async (t) => {
  const store = await fixture(t)
  await store.transaction(async (db) => {
    const a = await shop(db, 0)
    const b = await shop(db, 1, a.code)
    assert.equal((await administer(db, 'list')).find((row) => row.code === b.code).inviter, a.code)
    await sales(db, b)
    for (const [index, stars] of [3, 4, 4].entries()) {
      await db.run(
        "INSERT INTO reviews(order_id,shop,stars,body,created) VALUES(?,?,?,'Ulasan',?)",
        b.id + '-' + index,
        b.id,
        stars,
        Date.now(),
      )
    }
    const score = async () => (await reviewSummary(db)).get(b.id)
    assert.deepEqual(await score(), { rating: 3.7, reviewCount: 3 })
    await assert.rejects(administer(db, 'hide-review', a.code, b.id + '-0'))
    await administer(db, 'hide-review', b.code, b.id + '-0')
    assert.deepEqual(await score(), { rating: 4, reviewCount: 2 })
    await administer(db, 'show-review', b.code, b.id + '-0')
    assert.deepEqual(await score(), { rating: 3.7, reviewCount: 3 })
  })
})

test('Bonus referral bertingkat diberikan sekali, maksimal 90 hari dalam enam bulan', async (t) => {
  let now = Date.UTC(2026, 0, 1)
  t.mock.method(Date, 'now', () => now)
  const store = await fixture(t)
  const a = await store.transaction(async (db) => {
    const a = await shop(db, 0)
    await administer(db, 'confirm-phone', a.code, a.phone)
    await db.run(
      "INSERT INTO buyers(id,name,phone,password) VALUES('a','A','628123456781','x'),('b','B','628123456782','x')",
    )
    for (let i = 1; i <= 8; i++) {
      const b = await shop(db, i, a.code)
      await administer(db, 'confirm-phone', b.code, b.phone)
      await sales(db, b)
    }
    return a
  })
  const awards = await Promise.all(
    ['shop-1', 'shop-1', 'shop-2'].map((id) => store.transaction((db) => settle(db, id))),
  )
  assert.equal(awards.filter(Boolean).length, 2)
  await store.transaction(async (db) => {
    for (let i = 3; i <= 8; i++) await settle(db, 'shop-' + i)
    const plan = await planInfo(db, a)
    assert.equal(plan.ends, now + 90 * day)
    assert.equal(plan.valid, 8)
    assert.deepEqual(
      plan.invites.map((r) => r.days).sort((a, b) => a - b),
      [0, 7, 7, 13, 14, 14, 14, 21],
    )
    assert.equal(plan.invites.filter((r) => r.voucher).length, 2)
    await decorate(db, [a], [])
    assert.equal(a.pioneer, true)
    const late = await shop(db, 9, a.code)
    await administer(db, 'confirm-phone', late.code, late.phone)
    now += 15 * day
    await sales(db, late)
    assert.equal((await planInfo(db, late)).progress.expired, true)
    assert.equal(await settle(db, late.id), undefined)
    now += 185 * day
    const fresh = await shop(db, 10, a.code)
    await administer(db, 'confirm-phone', fresh.code, fresh.phone)
    await sales(db, fresh)
    await settle(db, fresh.id)
    assert.equal((await planInfo(db, a)).ends, now + 21 * day)
  })
})
