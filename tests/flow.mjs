import { mkdirSync } from 'node:fs'
mkdirSync('.work', { recursive: true })
import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { openApp } from '../server/app.js'
import assert from 'node:assert/strict'
const server = createServer(openApp(':memory:', {}))
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const p = await browser.newPage()
const url = 'http://127.0.0.1:' + server.address().port
const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
const fill = (name, s) => p.getByLabel(name, { exact: true }).first().fill(s)
async function checkTheme(accent) {
  const colors = await p.evaluate(async () => {
    const primary = document.querySelector('.search .primary')
    const style = getComputedStyle(primary)
    await Promise.all(primary.getAnimations().map((animation) => animation.finished))
    return [
      style.backgroundColor,
      getComputedStyle(document.querySelector('.brand')).color,
      getComputedStyle(document.querySelector('.chip.active')).backgroundColor,
    ]
  })
  assert.deepEqual(colors, [accent, accent, accent])
}
const shot = async (name) => {
  await p.waitForTimeout(800)
  await p.screenshot({ path: '.work/' + name + '.png' })
}
p.setDefaultTimeout(12000)
p.setDefaultNavigationTimeout(30000)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('response', (r) => {
  if (!r.ok()) console.log('HTTP', r.url(), r.status())
})
try {
  for (const width of [1440, 390, 1024, 768, 1280, 320, 540]) {
    await p.setViewportSize({ width, height: width < 600 ? 852 : 940 })
    await p.goto(url, { waitUntil: 'load' })
    await p.locator('.card').first().waitFor()
    await shot('p' + width)
    assert.ok(
      await p.evaluate(
        () =>
          document.body.scrollWidth <= innerWidth &&
          Array.from(document.images).every((i) => i.naturalWidth > 0),
      ),
      'Layout atau aset gagal pada ' + width,
    )
  }
  await p.setViewportSize({ width: 1280, height: 880 })
  await checkTheme('rgb(251, 87, 35)')
  await click('Jasa')
  await shot('services')
  await checkTheme('rgb(20, 127, 108)')
  await click('Tambah Cuci Sepatu Premium')
  await p.getByText('Daftar layanan', { exact: true }).waitFor()
  await p.getByRole('button', { name: 'Tutup', exact: true }).first().click()
  await click('Makanan')
  await checkTheme('rgb(251, 87, 35)')
  await click('Favorit Ayam Geprek Sambal Bawang')
  await click('Favorit')
  await click('Tambah Ayam Geprek Sambal Bawang')
  await click('Tambah Es Teh Manis')
  await shot('shop')
  await click('Pesan · Rp23.000')
  await click('Daftar pembeli')
  await fill('Nama lengkap', 'Buyer')
  await fill('Nomor WhatsApp', '081234567891')
  await fill('Kata sandi', 'test123456')
  await click('Buat akun pembeli')
  await click('Buat pesanan · Rp23.000')
  await click('Buka lapak contoh')
  await p.locator('dialog .primary').click()
  await click('Proses')
  await click('Selesaikan')
  await click('Catat pesanan')
  await click('Instagram')
  await click('Pakai contoh chat')
  await shot('chat')
  await click('Simpan pesanan · Rp57.000')
  await p.getByText('Rara', { exact: true }).waitFor()
  await shot('lapak')
  await click('Kalkulator HPP')
  await fill('Nama menu', 'Bakpao')
  await fill('Bahan 1', 'Tepung')
  await fill('Biaya 1', '25000')
  await fill('Jumlah porsi', '10')
  await click('Simpan hitungan')
  await p.getByText('Bakpao', { exact: true }).waitFor()
  await shot('hpp')
  await click('Keluar')
  await click('Lapak Saya')
  await click('Daftar')
  await fill('Nama lapak', 'Warung Test')
  await p.locator('select[name=province]').selectOption({ label: 'Bali' })
  await p.locator('select[name=city]').selectOption({ label: 'Denpasar' })
  await fill('Alamat publik', 'Jalan Uji 42')
  await fill('Lintang', '-8.65')
  await fill('Bujur', '115.2')
  await fill('Kawasan', 'Sanur')
  await fill('WhatsApp publik lapak', '081234567890')
  await fill('Nama pengguna', 'test')
  await fill('Kata sandi', 'test123456')
  await click('Daftar lapak')
  await click('Menu')
  await click('Tambah menu')
  await fill('Nama menu', 'Nasi Cumi')
  await fill('Harga jual (Rp)', '35000')
  await fill('Deskripsi menu', 'Nasi cumi dan sambal matah')
  await p.locator('input[type=file]').setInputFiles('public/food/34.webp')
  await p.locator('img.preview').waitFor()
  await click('Simpan menu')
  await click('Jelajah')
  await click('Tambah Nasi Cumi')
  assert.ok(
    (await p.locator('dialog a[href^="https://wa.me/"]').getAttribute('href')).startsWith(
      'https://wa.me/6281234567890',
    ),
  )
  assert.ok((await p.locator('.mapLink').getAttribute('href')).endsWith('-8.65%2C115.2'))
  await p.getByText('Nasi cumi dan sambal matah').waitFor()
  await click('Pesan · Rp35.000')

  await click('Buat pesanan · Rp35.000')
  await p.getByText('Warung Test', { exact: true }).first().waitFor()
  const code = (await p.locator('.confirmBox b').innerText()).match(/[0-9]{6}/)[0]
  await click('Chat')
  await fill('Tulis pesan', 'Bisa ambil jam dua?')
  await click('Kirim pesan')
  await p.locator('.bubble.self').waitFor()
  await click('Tutup')
  await click('Lapak Saya')
  await p.getByText('Buyer', { exact: true }).waitFor()
  await p.locator('.threadBtn').click()
  await p.getByText('Bisa ambil jam dua?').waitFor()
  await fill('Tulis pesan', 'Bisa, kak')
  await click('Kirim pesan')
  await p.locator('.bubble.self').waitFor()
  await p.setViewportSize({ width: 390, height: 790 })
  await shot('mobilechat')
  await click('Tutup')
  await click('Cek kode')
  await fill('Kode dari pembeli', code)
  await click('Konfirmasi dan proses')
  await click('Selesaikan')
  await click('Jelajah')
  await p.getByText('1 dipesan', { exact: true }).first().waitFor()
  assert.deepEqual(errors, [])
  console.log('FLOW OK')
} catch (e) {
  await shot('failed')
  console.error(e)
  process.exitCode = 1
} finally {
  server.close()
  await browser.close()
}
