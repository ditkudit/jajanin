import { mkdirSync } from 'node:fs'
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
createServer(openApp(process.env.DB_FILE || 'data/jajanin.sqlite')).listen(port, '127.0.0.1', () => {
  console.log('Jajanin berjalan di http://127.0.0.1:' + port)
})
