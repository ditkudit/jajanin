import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { openApp } from '../server/app.js'
import { openSQLite, connectPostgres } from '../server/database.js'
import { importDatabase } from '../server/migrate.js'

export const postgresTest = Boolean(process.env.TEST_DATABASE_URL)
export function isolatedTarget() {
  const schema = 'test_' + randomUUID().replaceAll('-', '')
  const env = { DATABASE_URL: process.env.TEST_DATABASE_URL, DB_DRIVER: 'postgres' }
  return {
    env,
    schema,
    async drop() {
      const sql = await connectPostgres(env, schema)
      try {
        await sql`DROP SCHEMA IF EXISTS ${sql(schema)} CASCADE`
      } finally {
        await sql.end()
      }
    },
  }
}

export async function testApp(env, initialize) {
  if (!postgresTest) {
    if (!initialize) return openApp(':memory:', env)
    const dir = mkdtempSync(join(tmpdir(), 'jajanin-test-'))
    const file = join(dir, 'test.sqlite')
    const source = openSQLite(file)
    try {
      await initialize(source)
    } finally {
      source.close()
    }
    const app = await openApp(file, env)
    const close = app.close
    app.close = async () => {
      await close()
      rmSync(dir, { recursive: true, force: true })
    }
    return app
  }
  const target = isolatedTarget()
  const source = openSQLite(':memory:')
  try {
    if (initialize) await initialize(source)
    await importDatabase(source, target.env, target.schema)
  } finally {
    source.close()
  }
  try {
    const handle = await openApp(':memory:', { ...env, ...target.env }, target.schema)
    const close = handle.close
    handle.close = async () => {
      await close()
      await target.drop()
    }
    return handle
  } catch (err) {
    await target.drop()
    throw err
  }
}
