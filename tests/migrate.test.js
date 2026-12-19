import test from 'node:test'
import assert from 'node:assert/strict'
import { scryptSync } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openApp } from '../server/app.js'
import { openSQLite, openStore } from '../server/database.js'
import { importDatabase, migrate } from '../server/migrate.js'
import { switchDatabase } from '../server/migrate-vm.js'
import { isolatedTarget, postgresTest } from './database.mjs'

test('VM hanya membuka akses setelah berhasil atau setelah pulih ke SQLite', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'jajanin-switch-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const envPath = join(dir, '.env'),
    gate = join(dir, 'gate')
  const original = 'DB_DRIVER=sqlite',
    updated = 'DB_DRIVER=postgres'
  writeFileSync(envPath, original)
  for (const failure of ['copy', 'postgres', null]) {
    let running = true
    const run = () =>
      switchDatabase({
        envPath,
        gate,
        original,
        updated,
        stop() {
          running = false
        },
        start() {
          running = true
        },
        async copy() {
          assert.equal(running, false)
          assert.ok(existsSync(gate))
          if (failure === 'copy') throw Error('copy')
          return { shops: 2 }
        },
        async verify(driver) {
          assert.ok(running && existsSync(gate))
          assert.equal(readFileSync(envPath, 'utf8'), 'DB_DRIVER=' + driver)
          if (failure === driver) throw Error('postgres')
        },
      })
    if (failure) await assert.rejects(run(), { message: failure })
    else assert.deepEqual(await run(), { shops: 2 })
    assert.ok(running && !existsSync(gate))
    assert.equal(readFileSync(envPath, 'utf8'), failure ? original : updated)
  }
})

test('Konfigurasi PostgreSQL yang salah tidak mengaktifkan SQLite', async () => {
  await assert.rejects(openApp(':memory:', { DB_DRIVER: 'postgres' }), /belum lengkap/)
  await assert.rejects(openApp(':memory:', { DB_DRIVER: 'typo' }), /tidak dikenal/)
})

test(
  'Salinan dengan WAL mempertahankan semua tabel, login, sesi, struk dan urutan ID',
  { skip: !postgresTest },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'jajanin-test-'))
    const file = join(dir, 'source.sqlite')
    const folder = join(dir, 'private')
    const source = openSQLite(file)
    t.after(() => {
      source.close()
      rmSync(dir, { force: true, recursive: true })
    })
    const sid = 'a'.repeat(64)
    const password = 'test-password'
    source
      .prepare("INSERT INTO buyers VALUES('b','Citra','6281200001234',?)")
      .run(scryptSync(password, 'b', 64).toString('hex'))
    source
      .prepare("INSERT INTO sessions(id,buyer,expires) VALUES(?,'b',?)")
      .run(sid, Date.now() + 600000)
    source.exec(`
    INSERT INTO shops(id,name,lat,lng) VALUES('s','Kedai',-5.123456,105.456789);
    INSERT INTO products(id,shop,price,keywords) VALUES('p','s',12500,'es');
    INSERT INTO buyer_favorites VALUES('b','p');
    INSERT INTO orders(id,customer,shop,scope,status,items,created) VALUES('o','b','s','s','Baru','[]',1700000000123);
    INSERT INTO orders(id,customer,shop,scope,status,items,finished) VALUES('done','b','s','s','Selesai','[]',1700000000123);
    INSERT INTO confirmations VALUES('o','012345');
    INSERT INTO stock_versions VALUES('p',2);
    INSERT INTO shop_reports(id,shop,buyer,reason,note,created) VALUES('t','s','b','Bantuan pesanan','Sudah bayar',1700000000123);
    INSERT INTO order_reports(ticket,order_id) VALUES('t','o');
    INSERT INTO orders(id,customer,shop,scope,status,items,created) VALUES('cancel','b','s','s','Batal','[]',1700000000123);
    INSERT INTO buyer_cancellations VALUES('cancel','Jadwal saya berubah',1700000001123);
    INSERT INTO order_notifications VALUES('n','buyer:b','done','Selesai',1700000000123,0);
    INSERT INTO order_intents VALUES('key',NULL,'details','done',1700000000123);
    INSERT INTO receipt_shops VALUES('done','{"name":"Kedai Lama"}');
    INSERT INTO recipes(rowid,id,scope,data) VALUES(24,'r','s','{}');
    INSERT INTO messages(id,orderId,side,body,created) VALUES(42,'o','seller','Halo ? $1 ''',1700000000123);
    INSERT INTO inbox(ref,shop,body,parsed) VALUES('wa','s','pesan es','{}');`)
    const { env, schema, drop } = isolatedTarget()
    t.after(drop)
    await assert.rejects(openStore(':memory:', env, schema), { code: '42P01' })
    const counts = await migrate(file, env, folder, schema)
    assert.deepEqual(counts, {
      shops: 1,
      products: 1,
      buyers: 1,
      buyer_favorites: 1,
      sessions: 1,
      orders: 3,
      buyer_cancellations: 1,
      shop_checkout: 0,
      order_checkout: 0,
      order_submissions: 0,
      order_intents: 1,
      order_notifications: 1,
      reviews: 0,
      memberships: 0,
      invitations: 0,
      shop_logos: 0,
      shop_social: 0,
      shop_permits: 0,
      item_standards: 0,
      stock_versions: 1,
      shop_reports: 1,
      order_reports: 1,
      operators: 0,
      operator_access: 0,
      operator_invites: 0,
      operator_sessions: 0,
      operator_log: 0,
      sale_costs: 0,
      product_details: 0,
      product_gallery: 0,
      receipt_shops: 1,
      confirmations: 1,
      messages: 1,
      recipes: 1,
      inbox: 1,
    })
    await assert.rejects(importDatabase(source, env, schema), { code: '42P06' })
    const snapshot = new DatabaseSync(join(folder, 'before.sqlite'), { readOnly: true })
    try {
      assert.equal(snapshot.prepare('SELECT id FROM messages').get().id, 42)
    } finally {
      snapshot.close()
    }
    const handle = await openApp(':memory:', { ...env, DEMO: '0' }, schema)
    const server = createServer(handle)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    t.after(async () => {
      await new Promise((resolve) => server.close(resolve))
      await handle.close()
    })
    const url = 'http://127.0.0.1:' + server.address().port + '/api/'
    const get = async (path) => (await fetch(url + path, { headers: { cookie: 'jajan=' + sid } })).json()
    const state = await get('state')
    assert.equal(state.buyer.name, 'Citra')
    assert.equal((await get('notifications'))[0].order_id, 'done')
    assert.equal(state.orders.find((o) => o.id === 'o').code, '012345')
    assert.equal(state.orders.find((o) => o.id === 'cancel').cancel_reason, 'Jadwal saya berubah')
    assert.equal((await get('receipt?id=done')).shop.name, 'Kedai Lama')
    assert.equal((await get('chat?order=o&side=buyer'))[0].body, "Halo ? $1 '")
    const login = await fetch(url + 'buyer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'login', phone: '081200001234', password }),
    })
    assert.equal(login.status, 200)
    const store = await openStore(null, env, schema)
    try {
      await store.transaction(async (db) => {
        assert.equal(
          (
            await db.one(
              "INSERT INTO messages(orderid,side,body,created) VALUES('o','buyer','Siap',1) RETURNING id",
            )
          ).id,
          43,
        )
        assert.equal(
          (await db.one("INSERT INTO recipes(id) VALUES('new') RETURNING sequence_no")).sequence_no,
          25,
        )
      })
    } finally {
      await store.close()
    }
    assert.equal(source.prepare('SELECT count(*) AS n FROM recipes').get().n, 1)
  },
)

test(
  'Kesalahan di tengah impor membatalkan skema dan mengizinkan percobaan ulang',
  { skip: !postgresTest },
  async (t) => {
    const source = openSQLite(':memory:')
    t.after(() => source.close())
    source.exec("INSERT INTO shops(id) VALUES('s'); ALTER TABLE inbox ADD COLUMN extra TEXT")
    const { env, schema, drop } = isolatedTarget()
    t.after(drop)
    await assert.rejects(importDatabase(source, env, schema), /Kolom tidak sesuai/)
    source.exec('ALTER TABLE inbox DROP COLUMN extra')
    assert.equal((await importDatabase(source, env, schema)).shops, 1)
  },
)
