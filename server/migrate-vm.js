// Run explicitly from the active Ubuntu release as the service account.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statfsSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { connectPostgres } from './database.js'
import { migrate } from './migrate.js'

const run = (cmd, ...args) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
const admin = (...args) => run('sudo', '-n', ...args)
const service = 'jajanin.service'
const timer = 'jajanin-update.timer'
const property = (unit, key) => run('systemctl', 'show', unit, '-p', key, '--value')
const control = (action, unit = service) => admin('systemctl', action, unit)
function ensure(check, message) {
  if (!check) throw Error(message)
}
function replaceFile(path, text) {
  const temp = path + '.' + randomUUID()
  writeFileSync(temp, text, { flag: 'wx', mode: 0o600 })
  renameSync(temp, path)
}

async function prepareCluster(user) {
  if (!existsSync('/usr/bin/pg_lsclusters') || !run('pg_lsclusters', '--no-header')) {
    console.log('Menyiapkan paket PostgreSQL lokal...')
    admin('apt-get', 'update')
    admin('apt-get', 'install', '-y', '--no-install-recommends', 'postgresql')
    control('start', 'postgresql')
  }
  const host = '/var/run/postgresql'
  const psql = (query) =>
    admin(
      '-u',
      'postgres',
      'psql',
      '-XAt',
      '-h',
      host,
      '-p',
      '5432',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      query,
    )
  ensure(
    psql('SHOW listen_addresses')
      .split(',')
      .every((h) => ['', 'localhost', '::1', '127.0.0.1'].includes(h.trim())),
    'Periksa alamat PostgreSQL. Hanya akses lokal yang diizinkan.',
  )
  const role = psql(
    "SELECT CASE WHEN rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AND NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid) AND shobj_description(oid,'pg_authid')='Jajanin peer' THEN 'owned' ELSE 'other' END FROM pg_roles r WHERE rolname='" +
      user +
      "'",
  )
  ensure(!role || role === 'owned', 'Role PostgreSQL sudah digunakan. Tidak ada hak akses yang diubah.')
  if (!role)
    psql(
      'CREATE ROLE "' +
        user +
        '" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION; COMMENT ON ROLE "' +
        user +
        "\" IS 'Jajanin peer'",
    )
  const database = 'jajanin_' + randomUUID().replaceAll('-', '')
  psql('CREATE DATABASE ' + database + ' OWNER "' + user + "\" TEMPLATE template0 ENCODING 'UTF8'")
  psql('REVOKE ALL ON DATABASE ' + database + ' FROM PUBLIC')
  const target = {
    DB_DRIVER: 'postgres',
    PGHOST: host,
    PGUSER: user,
    PGPORT: '5432',
    PGDATABASE: database,
  }
  const sql = await connectPostgres(target)
  try {
    const [info] =
      await sql`SELECT current_user AS role, current_database() AS db, inet_server_addr() IS NULL AS local`
    ensure(
      info.role === user && info.db === database && info.local,
      'Koneksi socket PostgreSQL tidak sesuai.',
    )
  } finally {
    await sql.end()
  }
  console.log('Database baru', database)
  return target
}

async function health(driver) {
  for (let i = 0; i < 30; i++) {
    try {
      const response = await fetch('http://127.0.0.1:4173/api/health', {
        signal: AbortSignal.timeout(1500),
      })
      const body = await response.json()
      if (response.ok && body.ok && body.database === driver) return
    } catch {}
    await sleep(500)
  }
  throw Error('Pemeriksaan layanan gagal untuk ' + driver)
}

export async function switchDatabase({ envPath, original, updated, gate, stop, start, verify, copy }) {
  writeFileSync(gate, 'maintenance\n', { flag: 'wx', mode: 0o600 })
  let changed = false
  try {
    stop()
    const counts = await copy()
    ensure(
      (existsSync(envPath) ? readFileSync(envPath, 'utf8') : '') === original,
      'Konfigurasi .env berubah saat migrasi',
    )
    replaceFile(envPath, updated)
    changed = true
    start()
    await verify('postgres')
    // Opening the gate is the last reversible step. Never roll back accepted writes.
    unlinkSync(gate)
    return counts
  } catch (err) {
    if (changed) {
      stop()
      replaceFile(envPath, original)
    }
    start()
    await verify('sqlite')
    unlinkSync(gate)
    console.log('Layanan kembali ke SQLite.')
    throw err
  }
}

async function main() {
  process.umask(0o077)
  const { homedir: home, username: user, uid } = userInfo()
  ensure(
    process.platform === 'linux' &&
      uid > 0 &&
      /^[a-z_][a-z0-9_-]{0,62}$/.test(user) &&
      user !== 'postgres',
    'Gunakan akun pemilik layanan di Ubuntu tanpa sudo.',
  )
  ensure(Number(process.versions.node.split('.')[0]) >= 24, 'Gunakan Node 24 atau lebih baru.')
  const base = home + '/.local/share/jajanin-cd'
  const active = base + '/current'
  const envPath = home + '/jajanin/.env'
  const data = home + '/jajanin/data'
  const gate = data + '/.pg-migrating'
  const lock = base + '/migrate.lock'
  ensure(
    property(service, 'User') === user &&
      property(service, 'WorkingDirectory') === active &&
      realpathSync(active) === process.cwd(),
    'Periksa akun dan folder rilis aktif.',
  )
  ensure(
    realpathSync('data') === realpathSync(data) && !existsSync(gate),
    'Periksa folder data atau migrasi sebelumnya.',
  )
  ensure(
    readlinkSync('.env') === envPath && (!existsSync(envPath) || realpathSync(envPath) === envPath),
    'Periksa tautan konfigurasi .env.',
  )
  const original = existsSync(envPath) ? readFileSync(envPath, 'utf8') : ''
  const env = parseEnv(original)
  ensure(
    (env.DB_DRIVER || 'sqlite') === 'sqlite' &&
      !env.DATABASE_URL &&
      !['PGUSER', 'PGDATABASE', 'PGHOST', 'PGPORT'].some((k) => env[k]),
    'Cek konfigurasi database yang sudah ada.',
  )
  const file = realpathSync(env.DB_FILE || 'data/jajanin.sqlite')
  ensure(file.startsWith(realpathSync(data) + '/') && statSync(file).size > 0, 'Periksa sumber SQLite.')
  const stats = statfsSync(data)
  ensure(
    stats.bavail * stats.bsize > 1024 ** 3 + 6 * statSync(file).size,
    'Ruang kosong tidak mencukupi.',
  )
  await health('sqlite')
  const pid = property(service, 'MainPID')
  const fd = '/proc/' + pid + '/fd/'
  ensure(
    realpathSync('/proc/' + pid + '/cwd') === process.cwd() &&
      readdirSync(fd).some((n) => {
        try {
          return readlinkSync(fd + n) === file
        } catch {
          return false
        }
      }),
    'SQLite sumber tidak cocok dengan file yang sedang dipakai layanan.',
  )
  const resume = property(timer, 'ActiveState') === 'active'
  mkdirSync(lock)
  try {
    if (resume) control('stop', timer)
    ensure(
      ['inactive', 'failed'].includes(property('jajanin-update.service', 'ActiveState')) &&
        realpathSync(active) === process.cwd(),
      'Pembaruan sedang berjalan, coba lagi setelah selesai.',
    )
    const target = await prepareCluster(user)
    const folder = join(data, 'backup-' + Date.now())
    console.log('Lokasi cadangan privat', folder)
    // A directory as DB_FILE prevents older, SQLite-only releases from accepting writes.
    const updated =
      original.replace(
        /^[ \t]*(?:export[ \t]+)?(?:DB_DRIVER|DB_FILE|PGUSER|PGDATABASE|PGHOST|PGPORT)[ \t]*=.*$/gm,
        '',
      ) +
      '\nDB_FILE=data\n' +
      Object.entries(target)
        .map(([name, value]) => name + '=' + value)
        .join('\n') +
      '\n'
    ensure(parseEnv(updated).PGDATABASE === target.PGDATABASE, 'Periksa format .env.')
    console.log('Menjeda layanan sementara untuk mencadangkan dan memeriksa setiap baris...')
    const counts = await switchDatabase({
      envPath,
      original,
      updated,
      gate,
      stop: () => control('stop'),
      start: () => control('start'),
      verify: health,
      async copy() {
        const result = await migrate(file, target, folder)
        writeFileSync(join(folder, 'before.env'), original, { flag: 'wx', mode: 0o600 })
        return result
      },
    })
    console.table(counts)
    console.log('PostgreSQL aktif. SQLite asli dan cadangan tetap disimpan.')
    const response = await fetch('http://127.0.0.1:4173/api/state', {
      signal: AbortSignal.timeout(10000),
    })
    const state = await response.json()
    ensure(
      response.ok && Array.isArray(state.shops) && Array.isArray(state.products),
      'PostgreSQL aktif, periksa API katalog.',
    )
    console.log('Katalog berhasil dibaca.')
  } finally {
    rmdirSync(lock)
    if (resume && !existsSync(gate)) control('start', timer)
  }
}
if (import.meta.main)
  main().catch((err) => {
    console.error('Periksa status migrasi VM', err.code || err.message)
    process.exitCode = 1
  })
