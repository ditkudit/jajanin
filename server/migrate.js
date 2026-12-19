import { adminTables } from './admin-auth.js'
import { checkoutTables } from './checkout.js'
import { notificationTables } from './notifications.js'
import { reviewTables } from './reviews.js'
import { proTables } from './pro.js'
import { safetyTables } from './safety.js'
import { backup, DatabaseSync } from 'node:sqlite'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  cancellationTable,
  favoritesTable,
  connectPostgres,
  openSQLite,
  schemaVersion,
} from './database.js'

const tables = [
  'shops',
  'products',
  'buyers',
  'buyer_favorites',
  'sessions',
  'orders',
  'receipt_shops',
  'confirmations',
  'buyer_cancellations',
  'shop_checkout',
  'order_checkout',
  'order_submissions',
  'order_intents',
  'order_notifications',
  'reviews',
  'memberships',
  'invitations',
  'shop_logos',
  'shop_social',
  'shop_permits',
  'item_standards',
  'stock_versions',
  'shop_reports',
  'order_reports',
  'operators',
  'operator_access',
  'operator_invites',
  'operator_sessions',
  'operator_log',
  'sale_costs',
  'product_details',
  'product_gallery',
  'messages',
  'recipes',
  'inbox',
]
const ddl = readFileSync(new URL('./postgres.sql', import.meta.url), 'utf8')

function verifySource(db) {
  if (
    db.prepare('PRAGMA quick_check').get().quick_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    throw new Error('Pemeriksaan integritas SQLite gagal')
  const names = db
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => r.name)
  if (
    names.some((n) => !tables.includes(n)) ||
    !['shops', 'products', 'orders', 'sessions', 'recipes', 'inbox'].every((n) => names.includes(n))
  )
    throw new Error('Isi database sumber tidak sesuai dengan Jajanin')
}

async function copyTable(tx, db, table) {
  const columns = db
    .prepare('PRAGMA table_info(' + table + ')')
    .all()
    .map((c) => c.name)
  if (table === 'recipes') columns.push('sequence_no')
  const names = columns.map((c) => c.toLowerCase())
  const target =
    await tx`SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=${table}`
  if (names.length !== target.length || !target.every((c) => names.includes(c.column_name)))
    throw new Error('Kolom tidak sesuai pada ' + table)
  const insert =
    'INSERT INTO ' +
    table +
    ' (' +
    names.join(',') +
    ') VALUES (' +
    names.map((_, i) => '$' + (i + 1)).join(',') +
    ') RETURNING *'
  const rows = db.prepare(
    'SELECT *' + (table === 'recipes' ? ', rowid AS sequence_no' : '') + ' FROM ' + table,
  )
  let count = 0
  for (const row of rows.iterate()) {
    const values = columns.map((c) => row[c])
    const [saved] = await tx.unsafe(insert, values)
    if (!saved || names.some((n, i) => saved[n] !== values[i]))
      throw new Error('Isi baris berbeda pada ' + table)
    count++
  }
  const [result] = await tx.unsafe('SELECT count(*) AS n FROM ' + table)
  if (result.n !== count || count !== db.prepare('SELECT count(*) AS n FROM ' + table).get().n)
    throw new Error('Jumlah baris berbeda pada ' + table)
  return count
}

export async function importDatabase(db, env, schema = 'jajanin') {
  verifySource(db)
  const sql = await connectPostgres(env, schema)
  try {
    return await sql.begin(async (tx) => {
      // CREATE SCHEMA deliberately refuses an existing target, including a previous import.
      await tx`CREATE SCHEMA ${tx(schema)}`
      await tx`SET LOCAL search_path TO ${tx(schema)}`
      await tx.unsafe(ddl)
      await tx.unsafe(cancellationTable)
      await tx.unsafe(favoritesTable)
      for (const statement of [
        ...checkoutTables,
        ...notificationTables,
        ...reviewTables,
        ...proTables,
        ...safetyTables,
        ...adminTables,
      ])
        await tx.unsafe(statement)
      const counts = {}
      for (const table of tables) counts[table] = await copyTable(tx, db, table)
      await tx`SELECT setval(pg_get_serial_sequence('messages','id'),COALESCE(MAX(id),1),count(*)>0) FROM messages`
      await tx`SELECT setval(pg_get_serial_sequence('recipes','sequence_no'),COALESCE(MAX(sequence_no),1),count(*)>0) FROM recipes`
      await tx`INSERT INTO jajanin_schema VALUES (${schemaVersion})`
      return counts
    })
  } finally {
    await sql.end()
  }
}

export async function migrate(file, env, directory, schema) {
  mkdirSync(directory, { mode: 0o700 })
  const snapshot = join(directory, 'before.sqlite')
  const original = new DatabaseSync(file, { readOnly: true })
  try {
    verifySource(original)
    await backup(original, snapshot)
    chmodSync(snapshot, 0o600)
  } finally {
    original.close()
  }
  const work = mkdtempSync(join(directory, 'work-'))
  try {
    const copy = join(work, 'upgrade.sqlite')
    copyFileSync(snapshot, copy)
    const db = openSQLite(copy)
    try {
      return await importDatabase(db, env, schema)
    } finally {
      db.close()
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const file = resolve(process.env.DB_FILE || 'data/jajanin.sqlite')
  const directory = join(dirname(file), 'backup-' + Date.now())
  try {
    console.log('Cadangan SQLite', directory)
    console.table(await migrate(file, process.env, directory))
  } catch (err) {
    console.error('Migrasi gagal', err.code || err.message)
    process.exitCode = 1
  }
}
