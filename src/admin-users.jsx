import React, { useState, useEffect, useRef } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  X,
  Clipboard,
  ChevronRight,
  ShieldCheck,
  KeyRound,
  Check,
  UserRound,
  UserPlus,
} from 'lucide-react'
import { adminPermissions, presets, validGrants, permissionLabels } from '../server/admin-policy.js'

const labels = {
  active: 'Aktif',
  disabled: 'Nonaktif',
  invited: 'Diundang',
  expired: 'Kedaluwarsa',
  unassigned: 'Belum ada izin',
}
const actions = {
  invite: 'Buat undangan',
  access: 'Simpan izin',
  cancel: 'Batalkan undangan',
  disable: 'Nonaktifkan akun',
  enable: 'Aktifkan kembali',
}
const profile = (grants) =>
  presets.find(
    ([, values]) => values.length === grants.length && values.every((v) => grants.includes(v)),
  )?.[0] || 'Khusus'
const time = (t) =>
  new Date(t).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }) + ' WIB'

export function UserList({ rows, inspect }) {
  return rows.map((r) => {
    const Icon = r.superuser ? ShieldCheck : r.expires ? UserPlus : UserRound
    const Wrapper = r.superuser ? 'div' : 'button'
    return (
      <Wrapper
        key={r.login}
        className="record userRow"
        onClick={r.superuser ? undefined : () => inspect(r)}
      >
        <i>
          <Icon size={19} />
        </i>
        <span>
          <strong>{r.login}</strong>
          <small>
            {r.superuser
              ? 'Superuser · Semua izin'
              : r.expires
                ? 'Undangan · ' + time(r.expires)
                : r.permissions.length
                  ? profile(r.permissions) + ' · ' + r.permissions.length + ' izin'
                  : 'Tetapkan izin untuk masuk'}
          </small>
        </span>
        <b
          className={
            'tag ' + (r.status === 'active' ? 'active' : r.status === 'invited' ? 'pending' : '')
          }
        >
          {labels[r.status]}
        </b>
        {!r.superuser && <ChevronRight size={17} />}
      </Wrapper>
    )
  })
}

function GrantPicker({ value, set }) {
  function toggle(key, on) {
    const next = new Set(value)
    if (on) {
      while (key) {
        next.add(key)
        key = adminPermissions.find(([k]) => k === key)?.[2]
      }
    } else {
      next.delete(key)
      for (const [k, , parent] of adminPermissions) if (parent && !next.has(parent)) next.delete(k)
    }
    set([...next])
  }
  return (
    <div className="grantPicker">
      <label>
        Pilihan peran
        <select
          value={profile(value)}
          onChange={(e) => set(presets.find(([name]) => name === e.target.value)?.[1] || [])}
        >
          <option value="Khusus">Pilih izin sendiri</option>
          {presets.map(([name]) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Hak akses · {value.length} dipilih</legend>
        {adminPermissions.map(([key, label, parent]) => (
          <label key={key} className={parent ? 'subGrant' : ''}>
            <input
              type="checkbox"
              checked={value.includes(key)}
              onChange={(e) => toggle(key, e.target.checked)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <small>Izin yang diperlukan ikut dipilih. Hanya superuser yang bisa mengelola admin.</small>
    </div>
  )
}

export function UserDialog({ row, close, save }) {
  const dialog = useRef(null)
  const [action, change] = useState(
    !row.login ? 'invite' : row.expires ? 'cancel' : row.status === 'disabled' ? 'enable' : 'access',
  )
  const [grants, setGrants] = useState(row.permissions || [])
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [result, show] = useState(null)
  const [copied, copy] = useState(false)
  const editable =
    ['invite', 'access'].includes(action) || (action === 'enable' && !row.permissions.length)
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    wait(true)
    fail('')
    try {
      const data = await save('users', {
        ...fields,
        login: row.login || fields.login,
        action,
        revision: row.revision,
        ...(editable ? { permissions: grants } : {}),
      })
      if (data.token) show(data)
      else close()
    } catch (err) {
      fail(err.message)
    } finally {
      wait(false)
    }
  }
  const link = result ? location.origin + '/admin/aktivasi#' + result.token : ''
  return (
    <dialog
      ref={dialog}
      aria-label={row.login || 'Tambah admin'}
      className="userDialog"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="line">
        <h2>{result ? 'Undangan siap' : row.login || 'Tambah admin'}</h2>
        <button type="button" aria-label="Tutup" disabled={busy} onClick={close}>
          <X size={18} />
        </button>
      </div>
      {result ? (
        <div className="inviteReady">
          <p>
            Kirim tautan ini secara pribadi ke <b>{result.login}</b>. Siapa pun yang memegangnya bisa
            mengaktifkan akun.
          </p>
          <p className="note">
            Sekali pakai · Berlaku sampai {time(result.expires)}. Tautan hanya muncul di sini.
          </p>
          <label>
            Tautan aktivasi
            <input readOnly value={link} onFocus={(e) => e.target.select()} />
          </label>
          <button
            className="solid"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link)
                copy(true)
              } catch {
                fail('Pilih tautan di atas lalu salin secara manual.')
              }
            }}
          >
            {copied ? <Check size={17} /> : <Clipboard size={17} />}
            {copied ? 'Tersalin' : 'Salin tautan'}
          </button>
          {error && <p role="alert">{error}</p>}
          <button onClick={close}>Selesai</button>
        </div>
      ) : (
        <form onSubmit={submit} key={action}>
          {action === 'invite' && (
            <label>
              Nama akun
              <input
                required
                autoCapitalize="none"
                autoComplete="off"
                name="login"
                placeholder="misalnya rani.bantuan"
                pattern="[a-z0-9._\-]{3,36}"
                maxLength={36}
                minLength={3}
              />
              <small>
                3–36 karakter. Gunakan huruf kecil, angka, titik, garis bawah atau tanda hubung.
              </small>
            </label>
          )}
          {editable ? (
            <GrantPicker value={grants} set={setGrants} />
          ) : (
            <p className="note">{permissionLabels(grants)}</p>
          )}
          {action === 'access' && (
            <small>Perubahan izin menutup sesi aktif. Admin perlu masuk kembali.</small>
          )}
          {action === 'cancel' && (
            <p>
              Tautan tidak dapat digunakan setelah dibatalkan. Buat undangan baru untuk menggantinya.
            </p>
          )}
          {action === 'enable' && (
            <p>Akun dapat masuk lagi dengan kata sandi dan autentikator sebelumnya.</p>
          )}
          {action === 'disable' && (
            <p>Semua sesi akun ini akan berakhir. Riwayat aktivitas tetap tersimpan.</p>
          )}
          <label>
            Kata sandi superuser
            <input
              name="password"
              autoComplete="current-password"
              type="password"
              maxLength={128}
              required
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button
            type="submit"
            className={['cancel', 'disable'].includes(action) ? 'danger' : 'solid'}
            disabled={busy || (editable && !validGrants(grants))}
          >
            {busy ? 'Memproses…' : actions[action]}
          </button>
          {row.status === 'active' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setGrants(row.permissions)
                fail('')
                change(action === 'access' ? 'disable' : 'access')
              }}
            >
              {action === 'access' ? 'Nonaktifkan akun' : 'Kembali ke pengaturan izin'}
            </button>
          )}
        </form>
      )}
    </dialog>
  )
}

export function Activation({ api, brand, token }) {
  const password = useRef('')
  const [setup, setSetup] = useState(null)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [done, finish] = useState(false)
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    wait(true)
    fail('')
    const form = e.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    try {
      if (!setup) {
        if (fields.password !== fields.confirm) throw Error('Kedua kata sandi harus sama.')
        const data = await api('enroll', { token, password: fields.password })
        password.current = fields.password
        setSetup(data)
      } else {
        await api('activate', { token, password: password.current, code: fields.code })
        password.current = ''
        setSetup(null)
        finish(true)
      }
    } catch (err) {
      fail(err.message)
    } finally {
      wait(false)
    }
  }
  const uri = setup
    ? 'otpauth://totp/Jajanin:' +
      encodeURIComponent(setup.login) +
      '?secret=' +
      setup.secret +
      '&issuer=Jajanin&algorithm=SHA1&digits=6&period=30'
    : ''
  return (
    <main className="center">
      <div className="card login activation">
        {brand}
        {done ? (
          <>
            <h1>Akun admin aktif</h1>
            <p>Tunggu kode berikutnya di autentikator, lalu masuk dengan akun barumu.</p>
            <a href="/admin">Masuk ke portal admin →</a>
          </>
        ) : !token ? (
          <>
            <h1>Tautan tidak lengkap</h1>
            <p>Buka kembali tautan asli dari superuser atau minta undangan baru.</p>
          </>
        ) : (
          <form key={setup ? 'code' : 'password'} onSubmit={submit}>
            <small>Aktivasi admin · Langkah {setup ? 2 : 1} dari 2</small>
            {!setup ? (
              <>
                <h1>Buat kata sandi</h1>
                <p>
                  Gunakan kata sandi unik, minimal 16 karakter. Setelah ini kamu perlu aplikasi
                  autentikator.
                </p>
                <label>
                  Kata sandi baru
                  <input
                    required
                    type="password"
                    name="password"
                    minLength={16}
                    maxLength={128}
                    autoComplete="new-password"
                  />
                </label>
                <label>
                  Ulangi kata sandi
                  <input
                    required
                    type="password"
                    name="confirm"
                    minLength={16}
                    maxLength={128}
                    autoComplete="new-password"
                  />
                </label>
              </>
            ) : (
              <>
                <h1>Pasang autentikator</h1>
                <p>
                  Pindai QR untuk akun <b>{setup.login}</b>. Rahasiakan QR dan kunci ini.
                </p>
                <QRCodeSVG className="authQR" value={uri} size={176} marginSize={4} />
                <details>
                  <summary>Masukkan kunci secara manual</summary>
                  <code>{setup.secret}</code>
                  <small>Berbasis waktu · SHA-1 · 6 digit · 30 detik</small>
                </details>
                <label>
                  Kode autentikator
                  <input
                    required
                    name="code"
                    pattern="[0-9]{6}"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                  />
                </label>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="solid" disabled={busy}>
              {setup ? <ShieldCheck size={17} /> : <KeyRound size={17} />}
              {setup ? 'Aktifkan akun' : 'Lanjut ke autentikator'}
            </button>
          </form>
        )}
      </div>
    </main>
  )
}
