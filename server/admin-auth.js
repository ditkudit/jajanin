import {
  randomBytes,
  createHash,
  createHmac,
  createCipheriv,
  createDecipheriv,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'
import { promisify } from 'node:util'
import { check } from './market.js'

export const adminTables = [
  'CREATE TABLE IF NOT EXISTS operators(login TEXT PRIMARY KEY, sealed TEXT NOT NULL, last_step BIGINT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS operator_sessions(digest TEXT PRIMARY KEY, login TEXT NOT NULL UNIQUE REFERENCES operators(login) ON DELETE CASCADE, expires BIGINT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS operator_log(id TEXT PRIMARY KEY, login TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, reason TEXT NOT NULL, created BIGINT NOT NULL)',
  'CREATE INDEX IF NOT EXISTS operator_recent ON operator_log(created DESC)',
]
const derive = promisify(scrypt)
const key = (password, salt) =>
  derive(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
const digest = (value) => createHash('sha256').update(value).digest('hex')
const lifetime = 1800

// RFC 6238, six digits, SHA-1, 30 seconds. A step can only be consumed once.
export function totp(secret, step) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', secret).update(counter).digest()
  const value = mac.readUInt32BE(mac[19] & 15) & 0x7fffffff
  return String(value % 1000000).padStart(6, '0')
}
export function matchStep(secret, code, now) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return -1
  const step = Math.floor(now / 30000)
  let match = -1
  for (const i of [step - 1, step, step + 1]) {
    if (timingSafeEqual(Buffer.from(totp(secret, i)), Buffer.from(code))) match = i
  }
  return match
}

// A randomly generated password protects the authenticator seed even in backups.
// The authenticated ciphertext also acts as the password verifier.
export async function seal(login, password, secret) {
  const salt = randomBytes(16),
    iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', await key(password, salt), iv)
  cipher.setAAD(Buffer.from(login))
  return Buffer.concat([salt, iv, cipher.update(secret), cipher.final(), cipher.getAuthTag()]).toString(
    'base64',
  )
}
async function unlock(login, password, sealed) {
  const data = sealed ? Buffer.from(sealed, 'base64') : Buffer.alloc(64)
  const cipher = createDecipheriv(
    'aes-256-gcm',
    await key(password, data.subarray(0, 16)),
    data.subarray(16, 28),
  )
  cipher.setAAD(Buffer.from(login))
  cipher.setAuthTag(data.subarray(-16))
  try {
    return Buffer.concat([cipher.update(data.subarray(28, -16)), cipher.final()])
  } catch {
    return null
  }
}

export function adminAuth(database, limit, secure) {
  let pending = 0
  function cookie(value) {
    return (
      'jajan_admin=' +
      value +
      '; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=' +
      (value ? lifetime : 0) +
      (secure ? '; Secure' : '')
    )
  }
  return async ({ req, route, ip, b, work }) => {
    check(
      req.headers['x-jajanin-admin'] === '1' &&
        (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin'),
      'Permintaan ditolak.',
      403,
    )
    const sid = req.headers.cookie?.match(/(?:^|; *)jajan_admin=([a-f0-9]{64})(?:;|$)/)?.[1]
    if (route === 'POST /api/admin/login') {
      limit('operator-login:' + ip, 6, 300000)
      limit('operator-login', 36, 60000)
      check(pending < 2, 'Coba lagi sebentar.', 429)
      const { login, password, code } = b
      const error = 'Nama akun, kata sandi, atau kode autentikator tidak sesuai. Gunakan kode terbaru.'
      check(
        typeof login === 'string' &&
          /^[a-z0-9._-]{3,36}$/.test(login) &&
          typeof password === 'string' &&
          password.length <= 128,
        error,
        401,
      )
      pending++
      try {
        const account = await database.transaction((db) =>
          db.one('SELECT sealed FROM operators WHERE login=?', login),
        )
        const secret = await unlock(login, password, account?.sealed)
        const now = Date.now()
        const step = matchStep(secret || Buffer.alloc(20), code, now)
        check(secret && step >= 0, error, 401)
        const next = randomBytes(32).toString('hex')
        const expires = now + lifetime * 1000
        await database.transaction(async (db) => {
          check(
            await db.run(
              'UPDATE operators SET last_step=? WHERE login=? AND sealed=? AND last_step<?',
              step,
              login,
              account.sealed,
              step,
            ),
            error,
            401,
          )
          await db.run('DELETE FROM operator_sessions WHERE login=? OR expires<=?', login, now)
          await db.run(
            'INSERT INTO operator_sessions(digest,login,expires) VALUES(?,?,?)',
            digest(next),
            login,
            expires,
          )
        })
        return { cookie: cookie(next), data: { login, expires } }
      } finally {
        pending--
      }
    }
    if (route === 'POST /api/admin/logout') {
      if (sid)
        await database.transaction((db) =>
          db.run('DELETE FROM operator_sessions WHERE digest=?', digest(sid)),
        )
      return { cookie: cookie(''), data: { ok: true } }
    }
    const message = 'Masuk lagi sebagai admin.'
    check(sid, message, 401)
    return {
      data: await database.transaction(async (db) => {
        const session = await db.one(
          'SELECT login,expires FROM operator_sessions WHERE digest=? AND expires>?' + db.lock,
          digest(sid),
          Date.now(),
        )
        check(session, message, 401)
        if (route === 'GET /api/admin/session') return session
        if (req.method === 'POST')
          check(b.operator === session.login, 'Sesi admin berubah. Masuk lagi.', 401)
        limit('operator:' + session.login, 100)
        return work(db, session.login)
      }),
    }
  }
}
