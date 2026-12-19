import React, { useState, useRef, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Store,
  Tickets,
  History,
  LogOut,
  RefreshCw,
  Search,
  ChevronRight,
  ShieldCheck,
  Users,
  UserPlus,
  X,
} from 'lucide-react'
import '@fontsource-variable/plus-jakarta-sans'
import './admin.css'
import { allows } from '../server/admin-policy.js'
import { Activation, UserList, UserDialog } from './admin-users'

const activating = location.pathname.replace(/\/$/, '') === '/admin/aktivasi'
const activationToken = activating ? location.hash.slice(1) : ''
if (activating) history.replaceState(null, '', '/admin/aktivasi')
const pages = [
  ['/admin', 'Lapak', Store, 'shops', 'Nama lapak, kode atau kota'],
  ['/admin/tiket', 'Tiket', Tickets, 'tickets', 'Nomor tiket, lapak atau kategori'],
  ['/admin/aktivitas', 'Aktivitas', History, 'history', 'Akun admin atau kode lapak'],
  ['/admin/pengguna', 'Admin', Users, 'users', 'Cari nama akun admin'],
]
const currentPage = () => pages.find(([link]) => location.pathname.replace(/\/$/, '') === link)

function readRoute(session) {
  const page = currentPage()
  const allowed = (entry) => allows(session, entry[3])
  const permitted = page && allowed(page)
  return {
    page: permitted ? page : pages.find(allowed),
    q: permitted ? new URLSearchParams(location.search).get('q') || '' : '',
    status: permitted && page[3] === 'tickets' && history.state?.status === 'done' ? 'done' : 'open',
    offset: 0,
  }
}
const actions = {
  revoke: 'Cabut Pro',
  pause: 'Tangguhkan lapak',
  resume: 'Buka penangguhan',
  resolve: 'Jawab tiket',
  refund: 'Catat pengembalian dana',
  create: 'Buat admin',
  rotate: 'Ganti akses admin',
  disable: 'Nonaktifkan admin',
  promote: 'Tetapkan superuser',
  enable: 'Aktifkan kembali admin',
  access: 'Ubah izin admin',
  invite: 'Undang admin',
  activate: 'Aktivasi admin',
  cancel: 'Batalkan undangan',
}
const date = (t) =>
  new Date(t).toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }) + ' WIB'
const isPro = (r) => r.ends > Date.now()
const brand = (
  <div className="brand">
    <svg viewBox="94 42 612 172" aria-label="Jajanin">
      <use href="/jajanin.svg#wordmark" />
    </svg>
    <b>Admin</b>
  </div>
)

async function api(path, body, signal) {
  const res = await fetch('/api/admin/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Jajanin-Admin': '1' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  })
  const data = await res.json()
  if (!res.ok) throw Object.assign(new Error(data.error), { status: res.status })
  return data
}

function Login({ onLogin }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    const form = e.currentTarget
    if (busy) return
    setBusy(true)
    setError('')
    try {
      onLogin(await api('login', Object.fromEntries(new FormData(form))))
    } catch (err) {
      setError(err.message)
      form.elements.code.value = ''
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="center">
      <form onSubmit={submit} className="card login">
        {brand}
        <h1>Masuk sebagai admin</h1>
        <label>
          Nama akun
          <input required autoComplete="username" autoCapitalize="none" name="login" maxLength={36} />
        </label>
        <label>
          Kata sandi
          <input
            required
            name="password"
            type="password"
            autoComplete="current-password"
            maxLength={128}
          />
        </label>
        <label>
          Kode autentikator
          <input
            required
            name="code"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            inputMode="numeric"
            maxLength={6}
            placeholder="6 digit"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="solid" disabled={busy}>
          <ShieldCheck size={18} />
          Masuk
        </button>
      </form>
    </main>
  )
}

function Detail({ row: r, close, save, session, resource, navigate }) {
  const ref = useRef()
  const [action, setAction] = useState(
    resource === 'tickets' && allows(session, 'reply') ? 'resolve' : '',
  )
  const [refund, setRefund] = useState(false)
  const orderCode = r.order_id?.slice(0, 6).toUpperCase()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await save(action === 'resolve' ? 'resolve' : 'shop', {
        code: r.code,
        ends: r.ends,
        paused: r.paused,
        id: r.id,
        action,
        ...(refund ? { refund: r.order_id, paystate: r.paystate } : {}),
        ...Object.fromEntries(new FormData(e.currentTarget)),
      })
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={ref}
      aria-label={r.name}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="line">
        <div>
          <h2>{r.name}</h2>
          <small>
            {r.code} · {r.city}
          </small>
        </div>
        <button aria-label="Tutup" disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {resource === 'tickets' ? (
        <>
          <p>
            {r.merchant ? 'Mitra' : 'Pembeli'} · {date(r.created)}
          </p>
          <h3>{r.reason}</h3>
          {orderCode && (
            <p>
              #{orderCode} · {r.status} · {r.method} · Rp{r.total.toLocaleString('id-ID')} ·{' '}
              {r.refunded
                ? 'Pengembalian dana tercatat'
                : {
                    review: 'Sedang diperiksa',
                    paid: 'Dana diterima',
                    unpaid: 'Belum dibayar',
                    retry: 'Perlu dicek ulang',
                    cod: 'Bayar di tempat',
                  }[r.paystate]}
            </p>
          )}
          <p className="note">{r.note || 'Tanpa catatan'}</p>
          <small>#{r.id}</small>
          {allows(session, 'shops') && (
            <p>
              <a href={'/admin?q=' + encodeURIComponent(r.code)} onClick={navigate}>
                Lihat status lapak →
              </a>
            </p>
          )}
          {r.resolved && (
            <>
              <h3>Jawaban · {date(r.resolved)}</h3>
              <p className="note">{r.reply}</p>
            </>
          )}
        </>
      ) : (
        <>
          <p>
            {r.kind} · {r.items} item tersedia
          </p>
          <p>
            {isPro(r) ? 'Pro sampai ' + date(r.ends) : 'Paket Gratis'} ·{' '}
            {r.trial ? 'Masa coba terpakai' : 'Belum mencoba Pro'}
          </p>
          <p>
            {r.paused
              ? 'Ditangguhkan sejak ' + date(r.paused)
              : r.cleared
                ? 'Izin sudah diperiksa'
                : 'Batas pemeriksaan izin ' + date(r.deadline)}
          </p>
          <p>
            QRIS {r.qr ? 'aktif' : 'belum diatur'} · Transfer {r.bank ? 'aktif' : 'belum diatur'}
          </p>
          {!action && (
            <div className="line">
              {isPro(r) && allows(session, 'revoke') && (
                <button onClick={() => setAction('revoke')}>Cabut Pro</button>
              )}
              {allows(session, 'moderate') && (
                <button onClick={() => setAction(r.paused ? 'resume' : 'pause')}>
                  {r.paused ? actions.resume : actions.pause}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {action && !r.resolved && (
        <form onSubmit={submit}>
          {action === 'resolve' ? (
            <>
              <label>
                Jawaban untuk pelapor
                <textarea
                  name="reply"
                  required
                  minLength={5}
                  maxLength={500}
                  placeholder="Jelaskan hasil pemeriksaan dan langkah berikutnya. Hindari data pribadi."
                />
              </label>
              {allows(session, 'refund') &&
                orderCode &&
                ['Baru', 'Diproses'].includes(r.status) &&
                ['review', 'paid'].includes(r.paystate) &&
                r.method !== 'COD' && (
                  <>
                    <label className="refundCheck">
                      <input
                        type="checkbox"
                        checked={refund}
                        onChange={(e) => setRefund(e.target.checked)}
                      />{' '}
                      Saya sudah memeriksa bukti dan pembeli telah menerima pengembalian penuh.
                    </label>
                    {refund && (
                      <label>
                        Pesanan akan dibatalkan dan kedua pihak diberi tahu. Jajanin tidak mentransfer
                        dana. Ketik {orderCode} untuk mencatat pengembalian.
                        <input
                          name="confirm"
                          pattern={orderCode}
                          required
                          autoComplete="off"
                          maxLength={6}
                        />
                      </label>
                    )}
                  </>
                )}
            </>
          ) : (
            <>
              <h3>{actions[action]}</h3>
              <p>
                {action === 'revoke'
                  ? 'Akses Pro langsung berakhir. Riwayat transaksi dan masa coba tetap tercatat.'
                  : action === 'pause'
                    ? 'Transaksi baru akan dihentikan. Periksa laporan dan bukti sebelum melanjutkan.'
                    : 'Pembatasan izin usaha tetap berlaku. Pastikan masalah sudah ditangani.'}
              </p>
              <label>
                Alasan untuk catatan admin
                <textarea name="reason" required minLength={10} maxLength={250} />
              </label>
              <label>
                Ketik kode lapak {r.code}
                <input name="confirm" required autoComplete="off" maxLength={12} />
              </label>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} className={action === 'resolve' && !refund ? 'solid' : 'danger'}>
            {refund
              ? 'Catat pengembalian & batalkan pesanan'
              : action === 'resolve'
                ? 'Kirim jawaban & selesaikan'
                : 'Konfirmasi tindakan'}
          </button>
        </form>
      )}
    </dialog>
  )
}

function Panel({ session, leave }) {
  const available = pages.filter((entry) => allows(session, entry[3]))
  const [target, request] = useState(() => readRoute(session))
  // Keep the last complete panel visible until the next route and its rows are ready together.
  const [view, show] = useState(null)
  const pending = view?.route !== target
  const { page, q, status, offset } = view?.route || target
  const [href, title, , resource, placeholder] = page
  const data = view?.data
  const team = resource === 'users'
  const tickets = resource === 'tickets',
    historyPage = resource === 'history'
  const [detail, inspect] = useState(null)
  const [error, fail] = useState('')
  const [message, notice] = useState('')
  const navigation = useRef(0)

  function visit() {
    navigation.current++
    inspect(null)
    notice('')
    request(readRoute(session))
  }
  function navigate(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    e.preventDefault()
    const url = e.currentTarget.href
    if (url === location.href) return
    history.pushState(null, '', url)
    visit()
    window.scrollTo(0, 0)
  }
  function update(changes) {
    notice('')
    request({ ...target, ...changes })
  }
  useEffect(() => {
    window.addEventListener('popstate', visit)
    return () => window.removeEventListener('popstate', visit)
  }, [session])
  useEffect(() => {
    const { page, offset, q, status } = target
    if (!available.includes(currentPage())) history.replaceState(null, '', page[0])
    document.title = page[1] + ' | Jajanin Admin'
    const controller = new AbortController()
    fail('')
    api(page[3] + '?' + new URLSearchParams({ offset, q, status }), undefined, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) show({ route: target, data })
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        if (err.status === 401) leave()
        else {
          show({ route: target, data: null })
          fail(err.message)
        }
      })
    return () => controller.abort()
  }, [target])
  async function save(path, body) {
    const started = navigation.current
    let result
    try {
      result = await api(path, { ...body, operator: session.login })
    } catch (e) {
      if (e.status === 401) leave()
      throw e
    }
    if (started !== navigation.current) return result
    if (!result.token) inspect(null)
    request({ ...target, offset: 0 })
    notice(
      team
        ? result.token
          ? 'Undangan dibuat.'
          : 'Akses admin diperbarui.'
        : path === 'resolve'
          ? 'Jawaban terkirim. Tiket sudah selesai.'
          : 'Status lapak diperbarui.',
    )
    return result
  }
  return (
    <div className="layout">
      <aside>
        {brand}
        <nav>
          {available.map(([href, name, Icon]) => (
            <a
              key={name}
              href={href}
              onClick={navigate}
              aria-current={href === target.page[0] ? 'page' : undefined}
            >
              <Icon size={18} />
              {name}
            </a>
          ))}
        </nav>
        <button
          aria-label="Keluar"
          onClick={async () => {
            try {
              await api('logout', {})
              leave()
            } catch {
              fail('Gagal keluar. Coba lagi.')
            }
          }}
        >
          <LogOut size={17} />
          <span>Keluar</span>
        </button>
      </aside>
      {pending && <div className="loadingBar" aria-hidden="true" />}
      <main key={href} aria-busy={pending} inert={page !== target.page}>
        <div className="line">
          <h1>{team ? 'Kelola admin' : title}</h1>
          <small>
            {session.login} · {session.superuser ? 'Superuser' : 'Admin'} · Sesi hingga{' '}
            {date(session.expires)}
          </small>
        </div>
        {session.legacy && (
          <p className="note">
            Superuser belum dipilih. Pemilik dapat memilih akun lama lewat terminal VM untuk mulai
            mengatur izin admin.
          </p>
        )}
        {team && (
          <div className="teamIntro line">
            <div>
              <h3>Tim Jajanin</h3>
              <small>Atur izin per akun. Admin baru memasang kata sandi dan autentikator sendiri.</small>
            </div>
            <button
              className="solid"
              onClick={() => {
                notice('')
                inspect({})
              }}
            >
              <UserPlus size={17} />
              Tambah admin
            </button>
          </div>
        )}
        <div className="tools">
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault()
              update({ q: e.currentTarget.elements.q.value, offset: 0 })
            }}
          >
            <input
              key={q}
              type="search"
              name="q"
              aria-label="Cari"
              defaultValue={q}
              maxLength={60}
              placeholder={placeholder}
            />
            <button className="solid" aria-label="Cari">
              <Search size={18} />
            </button>
          </form>
          {tickets && (
            <select
              aria-label="Status tiket"
              value={page === target.page ? target.status : status}
              onChange={(e) => {
                const status = e.target.value
                history.replaceState({ status }, '')
                update({ status, offset: 0 })
              }}
            >
              <option value="open">Menunggu</option>
              <option value="done">Selesai</option>
            </select>
          )}
          <button onClick={() => update({})} aria-label="Perbarui">
            <RefreshCw size={17} />
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <section className="card" inert={pending}>
          {!data && !error && <p>Memuat…</p>}
          {data?.rows.length === 0 && (
            <p>
              {tickets && !q && status === 'open' ? 'Semua tiket sudah ditangani.' : 'Tidak ada hasil.'}
            </p>
          )}
          {team ? (
            <UserList rows={data?.rows || []} inspect={inspect} />
          ) : (
            data?.rows.map((r) =>
              historyPage ? (
                <article key={r.id}>
                  <strong>
                    {actions[r.action]} · {r.target}
                  </strong>
                  <small>
                    {r.login} · {date(r.created)}
                  </small>
                  {r.reason && <p>{r.reason}</p>}
                </article>
              ) : (
                <button
                  className="record"
                  key={r.id || r.code}
                  onClick={() => {
                    notice('')
                    inspect(r)
                  }}
                >
                  <span>
                    <strong>{tickets ? r.reason : r.name}</strong>
                    <small>{tickets ? r.name + ' · ' + date(r.created) : r.code + ' · ' + r.city}</small>
                  </span>
                  <b className={tickets || isPro(r) ? 'tag active' : 'tag'}>
                    {tickets
                      ? r.merchant
                        ? 'Mitra'
                        : 'Pembeli'
                      : r.paused
                        ? 'Ditangguhkan'
                        : isPro(r)
                          ? 'Pro'
                          : 'Gratis'}
                  </b>
                  <ChevronRight size={17} />
                </button>
              ),
            )
          )}
        </section>
        {(offset > 0 || data?.more) && (
          <div className="line">
            <button disabled={pending || !offset} onClick={() => update({ offset: offset - 20 })}>
              Sebelumnya
            </button>
            <span>{offset / 20 + 1}</span>
            <button disabled={pending || !data?.more} onClick={() => update({ offset: offset + 20 })}>
              Berikutnya
            </button>
          </div>
        )}
        {detail &&
          (team ? (
            <UserDialog
              row={detail}
              close={() => inspect((row) => (row === detail ? null : row))}
              save={save}
            />
          ) : (
            <Detail
              row={detail}
              close={() => inspect(null)}
              save={save}
              session={session}
              resource={resource}
              navigate={navigate}
            />
          ))}
      </main>
    </div>
  )
}

function App() {
  const [session, set] = useState()
  useEffect(() => {
    document.title = (currentPage() || pages[0])[1] + ' | Jajanin Admin'
    api('session')
      .then(set)
      .catch(() => set(null))
    const restore = (e) => {
      if (e.persisted) location.reload()
    }
    window.addEventListener('pageshow', restore)
    return () => window.removeEventListener('pageshow', restore)
  }, [])
  useEffect(() => {
    if (!session) return
    const timer = setTimeout(() => set(null), Math.max(0, session.expires - Date.now()))
    const verify = async () => {
      if (document.hidden) return
      try {
        const current = await api('session')
        if (current.login !== session.login || current.expires !== session.expires) location.reload()
      } catch (e) {
        if (e.status === 401) set(null)
      }
    }
    document.addEventListener('visibilitychange', verify)
    const poll = setInterval(verify, 30000)
    return () => {
      clearInterval(poll)
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [session])
  if (session === undefined) return null
  return session ? <Panel session={session} leave={() => set(null)} /> : <Login onLogin={set} />
}
createRoot(document.getElementById('root')).render(
  activating ? <Activation api={api} brand={brand} token={activationToken} /> : <App />,
)
