import { randomBytes, createHash } from 'node:crypto'
import { seal, totp } from '../server/admin-auth.js'

export function seedOperator() {
  const login = 'penguji',
    password = randomBytes(24).toString('hex'),
    secret = randomBytes(20)
  return {
    credentials: () => ({ login, password, code: totp(secret, Math.floor(Date.now() / 30000)) }),
    initialize: async (db) => {
      db.prepare('INSERT INTO operators VALUES(?,?,?)').run(
        login,
        await seal(login, password, secret),
        0,
      )
      db.prepare('INSERT INTO operator_sessions VALUES(?,?,?)').run(
        createHash('sha256').update('a'.repeat(64)).digest('hex'),
        login,
        Date.now() - 1000,
      )
    },
  }
}
