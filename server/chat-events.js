import { check } from './market.js'

// The stream carries notifications only. The usual authorized, cursor-based
// chat read remains the source of message content, including after reconnects.
export function chatEvents() {
  const audiences = new Map()
  const clients = new Set()
  const byIP = new Map()
  let stopped = false

  function disconnect(client) {
    if (!clients.delete(client)) return
    const { group, audience, ip, res } = client
    group.delete(client)
    if (!group.size) audiences.delete(audience)
    const remaining = byIP.get(ip) - 1
    if (remaining) byIP.set(ip, remaining)
    else byIP.delete(ip)
    if (!res.destroyed) res.end()
  }

  function write(client, frame) {
    const { res, expires } = client
    if (res.destroyed || res.writableEnded || expires <= Date.now()) return disconnect(client)
    // Bound memory for slow connections. EventSource will reconnect and sync.
    if (!res.write(frame)) {
      res.destroy()
      disconnect(client)
    }
  }

  const beat = setInterval(() => {
    for (const client of clients) write(client, 'data: {"type":"ping"}\n\n')
  }, 15000)
  beat.unref()

  return {
    subscribe({ sid, audience, expires }, ip, res) {
      if (res.destroyed) return
      const group = audiences.get(audience) || new Set()
      const count = byIP.get(ip) || 0
      check(!stopped && expires > Date.now(), 'Koneksi berakhir.', 503)
      check(
        clients.size < 2000 &&
          count < 64 &&
          group.size < 12 &&
          [...group].filter((c) => c.sid === sid).length < 4,
        'Terlalu banyak koneksi chat.',
        429,
      )
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'private, no-store, no-transform',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin',
      })
      const client = { sid, audience, expires, ip, res, group }
      clients.add(client)
      audiences.set(audience, group)
      group.add(client)
      byIP.set(ip, count + 1)
      res.once('close', () => disconnect(client))
      write(client, 'retry: 2500\ndata: {"type":"ready"}\n\n')
    },
    publish(audience, event) {
      const group = audiences.get(audience)
      if (!group) return
      const frame = 'data: ' + JSON.stringify(event) + '\n\n'
      for (const client of group) write(client, frame)
    },
    revoke(sid) {
      for (const client of clients) if (client.sid === sid) disconnect(client)
    },
    stop() {
      stopped = true
      clearInterval(beat)
      for (const client of clients) disconnect(client)
    },
  }
}
