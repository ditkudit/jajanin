import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { check, str, num } from './market.js'
import { keys, validLogin, validGrants, permissionLabels } from './admin-policy.js'

export const userTables = [
  'CREATE TABLE IF NOT EXISTS operator_access(login TEXT PRIMARY KEY REFERENCES operators(login) ON DELETE CASCADE, superuser INTEGER NOT NULL CHECK(superuser IN (0,1)), permissions TEXT NOT NULL, disabled BIGINT, revision TEXT NOT NULL, CHECK(superuser=0 OR disabled IS NULL))',
  'CREATE UNIQUE INDEX IF NOT EXISTS only_superuser ON operator_access(superuser) WHERE superuser=1',
  'CREATE TABLE IF NOT EXISTS operator_invites(login TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, permissions TEXT NOT NULL, expires BIGINT NOT NULL, issuer TEXT NOT NULL REFERENCES operators(login), revision TEXT NOT NULL, pending TEXT)',
]

export const hashToken = (value) => createHash('sha256').update(value).digest('hex')
export const hasSuperuser = (db) => db.one('SELECT login FROM operator_access WHERE superuser=1')
export const audit = (db, actor, action, target, reason = '') =>
  db.run(
    'INSERT INTO operator_log(id,login,action,target,reason,created) VALUES(?,?,?,?,?,?)',
    randomUUID(),
    actor,
    action,
    target,
    reason,
    Date.now(),
  )

// Called only by the private terminal tool. A unique partial index arbitrates concurrent attempts.
export async function promoteFirst(db, login) {
  check(!(await hasSuperuser(db)), 'Superuser sudah dipilih.', 409)
  check(
    await db.one('SELECT login FROM operators WHERE login=?' + db.lock, login),
    'Akun lama tidak ditemukan.',
    404,
  )
  check(
    !(await db.one('SELECT login FROM operator_access WHERE login=?', login)),
    'Pilih akun lama yang belum diberi peran.',
    409,
  )
  check(
    await db.run(
      "INSERT INTO operator_access(login,superuser,permissions,revision) VALUES(?,1,'[]',?) ON CONFLICT DO NOTHING",
      login,
      randomUUID(),
    ),
    'Superuser sudah dipilih.',
    409,
  )
  await db.run('DELETE FROM operator_sessions')
  await audit(db, 'Terminal VM', 'promote', login)
}

// Old installations keep the existing operational screens only until the owner selects a superuser.
// Afterwards, unassigned legacy accounts need an explicit grant, including for read-only requests.
export async function accessFor(db, login) {
  const row = await db.one(
    'SELECT superuser,permissions,disabled FROM operator_access WHERE login=?',
    login,
  )
  if (!row)
    return (await hasSuperuser(db)) ? null : { superuser: false, permissions: keys, legacy: true }
  if (row.disabled !== null) return null
  if (row.superuser === 1) return { superuser: true, permissions: keys }
  const permissions = JSON.parse(row.permissions)
  return validGrants(permissions) ? { superuser: false, permissions } : null
}

const stale = 'Data akun berubah. Perbarui daftar dan coba lagi.'
const serialize = (permissions) => {
  check(validGrants(permissions), 'Pilih izin yang sesuai, termasuk akses melihat data.')
  return JSON.stringify(keys.filter((k) => permissions.includes(k)))
}

export async function users(db, actor, route, b, query) {
  check(actor.superuser, 'Hanya superuser yang bisa mengelola admin.', 403)
  if (route === 'GET /api/admin/users') {
    const q =
      '%' +
      str(query.get('q') || '', 60)
        .toLowerCase()
        .replace(/[%_]/g, '') +
      '%'
    const offset = num(Number(query.get('offset') || 0), 0, 1000000)
    const found = await db.all(
      `SELECT * FROM (
      SELECT o.login,COALESCE(a.superuser,0) AS superuser,a.permissions,a.revision,a.disabled,NULL AS expires FROM operators o LEFT JOIN operator_access a ON a.login=o.login
      UNION ALL SELECT login,0,permissions,revision,NULL,expires FROM operator_invites
      ) accounts WHERE login LIKE ? ORDER BY superuser DESC,login LIMIT 21 OFFSET ?`,
      q,
      offset,
    )
    const rows = found.slice(0, 20).map((r) => ({
      login: r.login,
      revision: r.revision,
      superuser: !!r.superuser,
      permissions: r.superuser ? keys : JSON.parse(r.permissions || '[]'),
      expires: r.expires,
      status: r.expires
        ? r.expires <= Date.now()
          ? 'expired'
          : 'invited'
        : r.disabled
          ? 'disabled'
          : r.revision
            ? 'active'
            : 'unassigned',
    }))
    return { rows, more: found.length > 20 }
  }
  const { login, action } = b
  check(
    validLogin(login) ||
      (action !== 'invite' && typeof login === 'string' && /^[a-z0-9._-]{3,36}$/.test(login)),
    'Gunakan 3–36 karakter berupa huruf kecil, angka, titik, garis bawah atau tanda hubung.',
  )
  check(
    login !== actor.login && b.superuser === undefined && b.role === undefined,
    'Superuser hanya dapat ditetapkan lewat server.',
    403,
  )
  const revision = randomUUID()
  if (action === 'invite') {
    const permissions = serialize(b.permissions)
    check(
      !(await db.one('SELECT login FROM operators WHERE login=?', login)),
      'Nama akun sudah digunakan.',
      409,
    )
    const token = randomBytes(32).toString('hex')
    const expires = Date.now() + 30 * 60 * 1000
    check(
      await db.run(
        'INSERT INTO operator_invites(login,digest,permissions,expires,issuer,revision) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',
        login,
        hashToken(token),
        permissions,
        expires,
        actor.login,
        revision,
      ),
      'Undangan sudah ada. Batalkan dahulu untuk menggantinya.',
      409,
    )
    check(
      !(await db.one('SELECT login FROM operators WHERE login=?', login)),
      'Nama akun sudah digunakan.',
      409,
    )
    await audit(db, actor.login, action, login, permissionLabels(b.permissions))
    return { login, token, expires }
  }
  if (action === 'cancel') {
    check(
      await db.run(
        'DELETE FROM operator_invites WHERE login=? AND revision=?',
        login,
        str(b.revision, 64, true),
      ),
      stale,
      409,
    )
    await audit(db, actor.login, action, login)
    return { ok: true }
  }
  check(['access', 'disable', 'enable'].includes(action), 'Tindakan tidak dikenal.')
  check(await db.one('SELECT login FROM operators WHERE login=?' + db.lock, login), stale, 409)
  const current = await db.one('SELECT * FROM operator_access WHERE login=?', login)
  check(!current?.superuser, 'Superuser tidak bisa diubah lewat portal.', 403)
  check(b.revision === (current?.revision ?? null), stale, 409)
  if (action === 'access') {
    const permissions = serialize(b.permissions)
    check(!current?.disabled, stale, 409)
    await db.run(
      'INSERT INTO operator_access(login,superuser,permissions,revision) VALUES(?,0,?,?) ON CONFLICT(login) DO UPDATE SET permissions=excluded.permissions,revision=excluded.revision',
      login,
      permissions,
      revision,
    )
  } else {
    check(current && Boolean(current.disabled) === (action === 'enable'), stale, 409)
    if (action === 'enable' && !validGrants(JSON.parse(current.permissions)))
      await db.run(
        'UPDATE operator_access SET permissions=? WHERE login=?',
        serialize(b.permissions),
        login,
      )
    await db.run(
      'UPDATE operator_access SET disabled=?,revision=? WHERE login=?',
      action === 'disable' ? Date.now() : null,
      revision,
      login,
    )
  }
  await db.run('DELETE FROM operator_sessions WHERE login=?', login)
  await audit(db, actor.login, action, login, action === 'access' ? permissionLabels(b.permissions) : '')
  return { ok: true }
}
