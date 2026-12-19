import { randomBytes, createHash } from 'node:crypto'
import { seal, totp } from '../server/admin-auth.js'

export function authenticatorCode(base32, step = Math.floor(Date.now() / 30000)) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...base32].map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('')
  return totp(Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))), step)
}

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
      db.prepare(
        "INSERT INTO operator_access(login,superuser,permissions,revision) VALUES(?,1,'[]','test')",
      ).run(login)
      db.prepare('INSERT INTO operator_sessions VALUES(?,?,?)').run(
        createHash('sha256').update('a'.repeat(64)).digest('hex'),
        login,
        Date.now() - 1000,
      )
    },
  }
}
