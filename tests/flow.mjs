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
const shot = async (name) => {
  await p.waitForTimeout(800)
  await p.screenshot({ path: '.work/' + name + '.png' })
}
p.setDefaultTimeout(12000)
p.setDefaultNavigationTimeout(30000)
p.on('pageerror', (e) => console.log('pageerror', e))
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
  await click('Favorit Ayam Geprek Sambal Bawang')
  await click('Favorit')
  await click('Tambah Ayam Geprek Sambal Bawang')
  await click('Tambah Es Teh Manis')
  await shot('shop')
  await click('Pesan · Rp23.000')
  await fill('Nama pemesan', 'Coba')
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
  await fill('Kota', 'Bali')
  await fill('Kawasan', 'Sanur')
  await fill('WhatsApp publik lapak', '081234567890')
  await fill('Nama pengguna', 'test')
  await fill('Kata sandi', 'test123456')
  await click('Daftar lapak')
  await click('Menu')
  await click('Tambah menu')
  await fill('Nama menu', 'Nasi Cumi')
  await fill('Harga jual (Rp)', '35000')
  await p.locator('input[type=file]').setInputFiles('public/food/34.webp')
  await p.locator('img.preview').waitFor()
  await click('Simpan menu')
  await click('Jelajah')
  await click('Tambah Nasi Cumi')
  assert.ok((await p.locator('dialog a').getAttribute('href')).startsWith('https://wa.me/6281234567890'))
  await click('Pesan · Rp35.000')
  await fill('Nama pemesan', 'Buyer')
  await fill('WhatsApp untuk konfirmasi', '081234567891')
  await click('Buat pesanan · Rp35.000')
  await p.getByText('Warung Test', { exact: true }).first().waitFor()
  await click('Lapak Saya')
  await p.getByText('Buyer', { exact: true }).waitFor()
  await click('Proses')
  await click('Selesaikan')
  await click('Jelajah')
  await p.getByText('1 terjual', { exact: true }).first().waitFor()
  console.log('FLOW OK')
} catch (e) {
  await shot('failed')
  console.error(e)
  process.exitCode = 1
} finally {
  server.close()
  await browser.close()
}
