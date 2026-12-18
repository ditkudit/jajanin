import { randomBytes, randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { openStore } from './database.js'
import { seal, matchStep } from './admin-auth.js'
import { check } from './market.js'

async function manage(db, action, login) {
  const found = await db.transaction((tx) => tx.one('SELECT login FROM operators WHERE login=?', login))
  check(action === 'create' ? !found : found, found ? 'Akun sudah ada.' : 'Akun tidak ditemukan.')
  const input = createInterface({ input: process.stdin, output: process.stdout })
  try {
    let sealed, step
    if (action !== 'create')
      check((await input.question('Ketik ulang nama akun untuk melanjutkan: ')) === login, 'Dibatalkan.')
    if (action !== 'disable') {
      const password = randomBytes(24).toString('base64url')
      const secret = randomBytes(20)
      const bits = Array.from(secret, (n) => n.toString(2).padStart(8, '0')).join('')
      const base32 = bits
        .match(/.{5}/g)
        .map((part) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(part, 2)])
        .join('')
      console.log('Simpan kata sandi ini di pengelola kata sandi pribadi.\n' + password)
      console.log(
        'Masukkan kunci ini secara manual di autentikator. Pilih berdasarkan waktu, 6 digit, SHA-1, 30 detik.\n' +
          base32,
      )
      step = matchStep(
        secret,
        (await input.question('Kode autentikator untuk verifikasi: ')).trim(),
        Date.now(),
      )
      check(step >= 0, 'Kode tidak sesuai. Akun tidak diubah.')
      sealed = await seal(login, password, secret)
    }
    await db.transaction(async (tx) => {
      if (action !== 'create')
        check(await tx.run('DELETE FROM operators WHERE login=?', login), 'Akun tidak ditemukan.')
      if (action !== 'disable')
        await tx.run('INSERT INTO operators(login,sealed,last_step) VALUES(?,?,?)', login, sealed, step)
      await tx.run(
        'INSERT INTO operator_log VALUES(?,?,?,?,?,?)',
        randomUUID(),
        'Terminal VM',
        action,
        login,
        '',
        Date.now(),
      )
    })
    console.log(
      action === 'disable'
        ? 'Akses admin dinonaktifkan.'
        : 'Akun siap. Tunggu kode berikutnya untuk masuk ke /admin.',
    )
  } finally {
    input.close()
  }
}

async function main() {
  const [action, login] = process.argv.slice(2)
  check(
    ['create', 'rotate', 'disable'].includes(action) && login && /^[a-z0-9._-]{3,36}$/.test(login),
    'Gunakan node server/operator.mjs create|rotate|disable nama-akun',
  )
  check(
    process.stdin.isTTY && process.stdout.isTTY,
    'Gunakan terminal privat, tanpa pengalihan keluaran.',
  )
  check(
    process.env.DB_FILE || process.env.DB_DRIVER || process.env.DATABASE_URL,
    'Muat konfigurasi database terlebih dahulu.',
  )
  const store = await openStore(process.env.DB_FILE || 'data/jajanin.sqlite', process.env)
  try {
    await manage(store, action, login)
  } finally {
    await store.close()
  }
}
main().catch((err) => {
  console.error(err.status ? err.message : 'Gagal mengelola akun. Periksa akses database.')
  process.exitCode = 1
})
