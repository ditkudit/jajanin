import { adminTables } from './admin-auth.js'
import { checkoutTables } from './checkout.js'
import { notificationTables } from './notifications.js'
import { reviewTables } from './reviews.js'
import { proTables } from './pro.js'
import { safetyTables } from './safety.js'
import { DatabaseSync } from 'node:sqlite'
import { upgrade } from './market.js'

// Additive to v1. Older releases can still read orders without knowing about cancellations.
export const cancellationTable =
  'CREATE TABLE IF NOT EXISTS buyer_cancellations(orderId TEXT PRIMARY KEY REFERENCES orders(id), reason TEXT NOT NULL, created BIGINT NOT NULL)'
export const favoritesTable =
  'CREATE TABLE IF NOT EXISTS buyer_favorites(buyer TEXT NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,product TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE, PRIMARY KEY(buyer,product))'

export function openSQLite(file) {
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
  db.exec(cancellationTable)
  db.exec(favoritesTable)
  for (const ddl of [
    ...checkoutTables,
    ...notificationTables,
    ...reviewTables,
    ...proTables,
    ...safetyTables,
    ...adminTables,
  ])
    db.exec(ddl)

  return db
}

export function sqliteQueries(db) {
  return {
    all: (sql, ...args) => db.prepare(sql).all(...args),
    one: (sql, ...args) => db.prepare(sql).get(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args).changes,
    lock: '',
    recipeOrder: 'rowid',
  }
}

// Keep whole requests together on the single SQLite connection, even across awaits.
function sqliteStore(file) {
  const db = openSQLite(file)
  const queries = sqliteQueries(db)
  let tail = Promise.resolve()
  return {
    driver: 'sqlite',
    transaction(work) {
      const task = tail.then(async () => {
        db.exec('BEGIN IMMEDIATE')
        try {
          const result = await work(queries)
          db.exec('COMMIT')
          return result
        } catch (err) {
          db.exec('ROLLBACK')
          throw err
        }
      })
      tail = task.catch(() => {})
      return task
    },
    close: async () => {
      await tail
      db.close()
    },
  }
}

function pgQueries(tx) {
  // The shared statements use positional ? parameters. Values never enter the SQL text.
  const query = (statement, args) => {
    let index = 0
    const sql = statement.replaceAll('?', () => '$' + ++index)
    if (index !== args.length) throw new Error('Jumlah parameter SQL salah')
    return tx.unsafe(sql, args)
  }
  return {
    all: async (sql, ...args) => Array.from(await query(sql, args)),
    one: async (sql, ...args) => (await query(sql, args))[0],
    run: async (sql, ...args) => (await query(sql, args)).count,
    lock: ' FOR UPDATE',
    recipeOrder: 'sequence_no',
  }
}

export async function connectPostgres(env, schema = 'jajanin') {
  if (!/^[a-z][a-z0-9_]{0,60}$/.test(schema)) throw new Error('Nama skema tidak valid')
  if (!env.DATABASE_URL && !(env.PGHOST && env.PGDATABASE && env.PGUSER))
    throw new Error('Konfigurasi PostgreSQL belum lengkap')
  const { default: postgres } = await import('postgres')
  const options = {
    max: 6,
    connect_timeout: 5,
    idle_timeout: 30,
    connection: {
      search_path: schema,
      application_name: 'jajanin',
      lock_timeout: '5000',
      statement_timeout: '30000',
    },
    types: {
      int8: {
        to: 20,
        from: [20],
        serialize: String,
        parse: (value) => {
          const n = Number(value)
          if (!Number.isSafeInteger(n)) throw new Error('Bilangan PostgreSQL terlalu besar')
          return n
        },
      },
    },
    onnotice: () => {},
  }
  return env.DATABASE_URL
    ? postgres(env.DATABASE_URL, options)
    : postgres({
        ...options,
        host: env.PGHOST,
        database: env.PGDATABASE,
        user: env.PGUSER,
        port: Number(env.PGPORT || 5432),
      })
}

export const schemaVersion = 1
export async function openStore(file, env, schema) {
  const driver = env.DB_DRIVER || (env.DATABASE_URL ? 'postgres' : 'sqlite')
  if (driver === 'sqlite') return sqliteStore(file)
  if (driver !== 'postgres') throw new Error('DB_DRIVER tidak dikenal')
  const sql = await connectPostgres(env, schema)
  try {
    const [meta] = await sql`SELECT version FROM jajanin_schema`
    if (meta?.version !== schemaVersion) throw new Error('Versi skema PostgreSQL tidak sesuai')
    await sql.unsafe(cancellationTable)
    await sql.unsafe(favoritesTable)
    for (const ddl of [
      ...checkoutTables,
      ...notificationTables,
      ...reviewTables,
      ...proTables,
      ...safetyTables,
      ...adminTables,
    ])
      await sql.unsafe(ddl)
    return {
      driver: 'postgres',
      transaction: (work) => sql.begin((tx) => work(pgQueries(tx))),
      close: () => sql.end(),
    }
  } catch (err) {
    await sql.end()
    throw err
  }
}
