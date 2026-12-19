import assert from 'node:assert/strict'
import { authenticatorCode } from './operator.mjs'

async function checkNavigation(admin, url) {
  const link = (name) => admin.getByRole('link', { name, exact: true })
  const ready = admin.locator('main[aria-busy="false"]')
  await ready.getByRole('heading', { name: 'Lapak', exact: true }).waitFor()
  const sidebar = await admin.locator('aside').elementHandle()
  const slow = Promise.withResolvers()
  await admin.route(
    '**/api/admin/history?*',
    async (route) => {
      await slow.promise
      await route.fulfill({ json: { rows: [], more: false } })
    },
    { times: 1 },
  )
  try {
    const loading = admin.waitForRequest('**/api/admin/history?*')
    await link('Aktivitas').click()
    await loading
    await admin.waitForURL(url + '/admin/aktivitas')
    assert.equal(await link('Aktivitas').getAttribute('aria-current'), 'page')
    assert.ok(await admin.locator('main[inert] .card').isVisible())
    assert.equal(await admin.getByText('Memuat…').count(), 0)
    await link('Tiket').click()
    await ready.getByLabel('Status tiket').waitFor()
  } finally {
    slow.resolve()
  }
  const length = await admin.evaluate(() => history.length)
  await link('Tiket').click()
  assert.equal(await admin.evaluate(() => history.length), length)
  assert.equal(await admin.title(), 'Tiket | Jajanin Admin')
  await admin.goBack()
  await ready.getByRole('heading', { name: 'Aktivitas' }).waitFor()
  assert.equal(admin.url(), url + '/admin/aktivitas')
  await admin.goForward()
  await ready.getByLabel('Status tiket').waitFor()
  assert.equal(admin.url(), url + '/admin/tiket')
  assert.ok(await sidebar.evaluate((el) => el === document.querySelector('aside')))
}

export async function checkAdminTeam(browser, admin, url, credentials) {
  await checkNavigation(admin, url)
  await admin.getByRole('link', { name: 'Admin', exact: true }).click()
  await admin.waitForURL(url + '/admin/pengguna')
  await admin.getByText('Superuser · Semua izin').waitFor()
  await admin.getByRole('button', { name: 'Tambah admin' }).click()
  const modal = admin.getByRole('dialog')
  await modal.getByLabel('Nama akun').fill('rani.bantuan')
  await modal.getByLabel('Pilihan peran').selectOption('Bantuan')
  assert.ok(await modal.getByLabel('Jawab dan tutup tiket').isChecked())
  assert.ok(!(await modal.getByLabel('Catat pengembalian dana').isChecked()))
  await modal.getByLabel('Lihat tiket').uncheck()
  assert.ok(!(await modal.getByLabel('Jawab dan tutup tiket').isChecked()))
  await modal.getByLabel('Jawab dan tutup tiket').check()
  assert.ok(await modal.getByLabel('Lihat tiket').isChecked())
  await admin.screenshot({ path: '.work/admin-grants.png' })
  await modal.getByLabel('Kata sandi superuser').fill(credentials.password)
  await modal.getByRole('button', { name: 'Buat undangan' }).click()
  const link = await modal.getByLabel('Tautan aktivasi').inputValue()
  assert.ok(link.startsWith(url + '/admin/aktivasi#'))
  await modal.getByRole('button', { name: 'Selesai' }).click()
  const staff = await browser.newPage({ viewport: { width: 340, height: 780 } })
  staff.setDefaultTimeout(12000)
  try {
    await staff.goto(link)
    await staff.getByRole('heading', { name: 'Buat kata sandi' }).waitFor()
    assert.equal(new URL(staff.url()).hash, '')
    const password = 'lokal-untuk-pengujian-21'
    await staff.getByLabel('Kata sandi baru').fill(password)
    await staff.getByLabel('Ulangi kata sandi').fill(password)
    await staff.getByRole('button', { name: 'Lanjut ke autentikator' }).click()
    await staff.locator('.authQR').waitFor()
    await staff.locator('summary').click()
    const secret = await staff.locator('code').textContent()
    const step = Math.floor(Date.now() / 30000)
    await staff.getByLabel('Kode autentikator').fill(authenticatorCode(secret, step))
    await staff.getByRole('button', { name: 'Aktifkan akun' }).click()
    await staff.getByRole('heading', { name: 'Akun admin aktif' }).waitFor()
    await staff.goto(url + '/admin/pengguna')
    await staff.getByLabel('Nama akun').fill('rani.bantuan')
    await staff.getByLabel('Kata sandi', { exact: true }).fill(password)
    await staff.getByLabel('Kode autentikator').fill(authenticatorCode(secret, step + 1))
    await staff.getByRole('button', { name: 'Masuk' }).click()
    await staff.waitForURL(url + '/admin/tiket')
    await staff.getByRole('heading', { name: 'Tiket', exact: true }).waitFor()
    assert.equal(await staff.locator('nav a').count(), 1)
    const target = admin.getByRole('button', { name: /rani.bantuan/ })
    await admin.getByRole('button', { name: 'Perbarui' }).click()
    await target.getByText('Aktif', { exact: true }).waitFor()
    assert.ok(await admin.evaluate(() => document.body.scrollWidth <= innerWidth))
    await admin.screenshot({ path: '.work/admin-team-mobile.png' })
    await admin.setViewportSize({ width: 1240, height: 840 })
    await admin.screenshot({ path: '.work/admin-team.png' })
    await target.click()
    await modal.getByRole('button', { name: 'Nonaktifkan akun' }).click()
    await modal.getByLabel('Kata sandi superuser').fill(credentials.password)
    await modal.getByRole('button', { name: 'Nonaktifkan akun' }).click()
    await target.getByText('Nonaktif', { exact: true }).waitFor()
    await staff.reload()
    await staff.getByRole('heading', { name: 'Masuk sebagai admin' }).waitFor()
  } finally {
    await staff.close()
  }
}
