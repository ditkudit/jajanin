import { existsSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { openApp } from './app.js'

if (process.env.NODE_ENV !== 'test') {
  try {
    process.loadEnvFile()
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}
mkdirSync('data', { recursive: true })
const port = Number(process.env.PORT || 4173)
const handle = await openApp(process.env.DB_FILE || 'data/jajanin.sqlite')
const server = createServer((req, res) => {
  if (req.url !== '/api/health' && existsSync('data/.pg-migrating')) {
    res.writeHead(503, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Retry-After': '30',
    })
    return res.end(JSON.stringify({ error: 'Pemeliharaan database. Coba lagi sebentar.' }))
  }
  return handle(req, res)
})
server.listen(port, '127.0.0.1', () => {
  console.log('Jajanin berjalan di http://127.0.0.1:' + port)
})

for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    handle.stopStreams()
    server.close(() => handle.close())
  })
