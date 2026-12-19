import { randomBytes, randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { openStore } from './database.js'
import { seal, matchStep, base32 } from './admin-auth.js'
import { promoteFirst, hasSuperuser, audit } from './admin-users.js'
import { check } from './market.js'

async function manage(db, action, login) {
  const input = createInterface({ input: process.stdin, output: process.stdout })
  try {
    if (action === 'promote') {
      const accounts = await db.transaction(async (tx) => {
        check(!(await hasSuperuser(tx)), 'Superuser sudah dipilih. Kelola admin lain dari portal.')
        return tx.all(
          'SELECT login FROM operators WHERE NOT EXISTS (SELECT 1 FROM operator_access WHERE operator_access.login=operators.login) ORDER BY login',
        )
      })
      check(accounts.length, 'Tidak ada akun lama. Gunakan create untuk instalasi kosong.')
      console.log('Akun admin lama\n' + accounts.map((a, i) => i + 1 + '. ' + a.login).join('\n'))
      if (!login)
        login = accounts[Number(await input.question('Pilih nomor akun superuser: ')) - 1]?.login
      check(
        accounts.some((a) => a.login === login),
        'Pilihan tidak valid.',
      )
      console.log(
        'Login, kata sandi dan autentikator ' +
          login +
          ' tetap sama. Semua sesi admin akan ditutup. Akun lama lain perlu diberi izin dari portal.',
      )
      check(
        (await input.question('Ketik nama akun ' + login + ' untuk menetapkan superuser: ')) === login,
        'Dibatalkan.',
      )
      await db.transaction((tx) => promoteFirst(tx, login))
      console.log('Superuser aktif. Masuk kembali ke /admin/pengguna dengan akun yang dipilih.')
      return
    }
    const found = await db.transaction((tx) =>
      action === 'create'
        ? tx.one('SELECT login FROM operators LIMIT 1')
        : tx.one('SELECT login FROM operators WHERE login=?', login),
    )
    check(
      action === 'create' ? !found : found,
      found ? 'Sudah ada akun. Gunakan promote atau menu Admin di portal.' : 'Akun tidak ditemukan.',
    )
    let sealed, step
    if (action !== 'create')
      check((await input.question('Ketik ulang nama akun untuk melanjutkan: ')) === login, 'Dibatalkan.')
    if (action !== 'disable') {
      const password = randomBytes(24).toString('base64url')
      const secret = randomBytes(20)
      console.log('Simpan kata sandi ini di pengelola kata sandi pribadi.\n' + password)
      console.log(
        'Masukkan kunci ini secara manual di autentikator. Pilih berdasarkan waktu, 6 digit, SHA-1, 30 detik.\n' +
          base32(secret),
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
      if (action === 'create') {
        check(!(await tx.one('SELECT login FROM operators LIMIT 1')), 'Sudah ada akun. Gunakan promote.')
        await tx.run('INSERT INTO operators(login,sealed,last_step) VALUES(?,?,?)', login, sealed, step)
        await promoteFirst(tx, login)
      } else {
        check(
          await tx.one('SELECT login FROM operators WHERE login=?' + tx.lock, login),
          'Akun tidak ditemukan.',
        )
        if (action === 'rotate') {
          await tx.run('UPDATE operators SET sealed=?,last_step=? WHERE login=?', sealed, step, login)
          if ((await hasSuperuser(tx))?.login === login)
            await tx.run('DELETE FROM operator_invites WHERE issuer=?', login)
        } else {
          check(
            (await hasSuperuser(tx))?.login !== login,
            'Superuser tidak boleh dinonaktifkan. Gunakan rotate untuk pemulihan.',
          )
          await tx.run(
            "INSERT INTO operator_access(login,superuser,permissions,disabled,revision) VALUES(?,0,'[]',?,?) ON CONFLICT(login) DO UPDATE SET disabled=excluded.disabled,revision=excluded.revision",
            login,
            Date.now(),
            randomUUID(),
          )
        }
        await tx.run('DELETE FROM operator_sessions WHERE login=?', login)
      }
      await audit(tx, 'Terminal VM', action, login)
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
    (action === 'promote' && !login) ||
      (['create', 'promote', 'rotate', 'disable'].includes(action) &&
        login &&
        /^[a-z0-9._-]{3,36}$/.test(login)),
    'Gunakan node server/operator.mjs promote atau create|rotate|disable nama-akun',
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
