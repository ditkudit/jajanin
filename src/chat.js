import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { api } from './common'

// Share one connection for orders, notifications and the open conversation.
export function useChatEvents(account, refresh, modal) {
  const channel = useMemo(() => ({ live: false, receive: null }), [account])
  const viewing = useEffectEvent((order) => modal?.type === 'thread' && modal.order.id === order)
  const syncList = useEffectEvent(() => {
    if (!modal || modal.type === 'thread') refresh(true).catch(() => {})
  })
  useEffect(() => {
    if (!account || !window.EventSource) return
    let source, watchdog, retry, update
    let delay = 2000
    function disconnect() {
      clearTimeout(retry)
      clearTimeout(watchdog)
      source?.close()
      source = null
      channel.live = false
      channel.receive?.({ type: 'offline' })
    }
    function reconnect() {
      disconnect()
      retry = setTimeout(connect, delay)
      delay = Math.min(delay * 2, 30000)
    }
    function connect() {
      if ((document.hidden && !channel.background) || source || !navigator.onLine) return
      const stream = new EventSource('/api/chat/events')
      source = stream
      watchdog = setTimeout(reconnect, 35000)
      stream.onerror = () => {
        if (source === stream) reconnect()
      }
      stream.onmessage = ({ data }) => {
        if (source !== stream) return
        clearTimeout(watchdog)
        watchdog = setTimeout(reconnect, 35000)
        delay = 2000
        channel.live = true
        const event = JSON.parse(data)
        if (event.type === 'ping') return
        if (['ready', 'order', 'notifications'].includes(event.type)) channel.notifications?.()
        if (event.type === 'notifications') return
        channel.receive?.(event)
        // Closing the open thread already refreshes its read receipts.
        if (event.type !== 'typing' && !viewing(event.order)) {
          clearTimeout(update)
          update = setTimeout(syncList, 100)
        }
      }
    }
    function visibility() {
      if (!document.hidden && channel.live) syncList()
      if (!document.hidden || channel.background) connect()
      else disconnect()
    }
    channel.visibility = visibility
    connect()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', disconnect)
    window.addEventListener('pageshow', connect)
    window.addEventListener('online', connect)
    window.addEventListener('offline', disconnect)
    return () => {
      channel.visibility = null
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', disconnect)
      window.removeEventListener('pageshow', connect)
      window.removeEventListener('online', connect)
      window.removeEventListener('offline', disconnect)
      disconnect()
      clearTimeout(update)
    }
  }, [account, channel])
  return channel
}

// Serialize start/stop so a late request cannot revive a stopped indicator.
// Only the boolean and thread identifiers leave this device.
function typingSignal(order, side) {
  let current = false,
    sent = false,
    busy = false,
    last = 0,
    idle
  async function publish() {
    if (busy || (current === sent && (!current || Date.now() - last < 1500))) return
    busy = true
    sent = current
    last = Date.now()
    try {
      await api('chat/typing', { order, side, typing: sent })
    } catch {
      // Ephemeral only. Delivery and reading messages must keep working.
    } finally {
      busy = false
      if (current !== sent) publish()
    }
  }
  return function typing(value) {
    clearTimeout(idle)
    current = value
    if (value) idle = setTimeout(() => typing(false), 2400)
    publish()
  }
}

export function useConversation(order, side, channel) {
  const [messages, setMessages] = useState([])
  const [status, setStatus] = useState(order.status)
  const [failed, setFailed] = useState(false)
  const [peerTyping, setPeerTyping] = useState(false)
  const typing = useMemo(() => typingSignal(order.id, side), [order.id, side])
  const reload = useRef()
  useEffect(() => {
    const thread = { order: order.id, side }
    let disposed = false,
      closed = false,
      pending = false,
      queued = false
    let cursor = 0,
      unread = 0,
      lastSync = 0,
      expiry,
      timer,
      scheduled
    function indicate(active) {
      clearTimeout(expiry)
      setPeerTyping(active)
      if (active) expiry = setTimeout(() => setPeerTyping(false), 4000)
    }
    async function load() {
      if (disposed || closed || document.visibilityState !== 'visible') return
      if (pending) {
        queued = true
        return
      }
      pending = true
      try {
        const { messages: rows, status: next } = await api(
          'chat?' + new URLSearchParams({ ...thread, after: cursor }),
        )
        if (disposed) return
        setStatus(next)
        if (rows.length) {
          setMessages((previous) => [...previous, ...rows])
          cursor = rows.at(-1).id
          if (rows.some((m) => m.side !== side)) unread = cursor
        }
        const ended = ['Selesai', 'Batal'].includes(next)
        if (ended) {
          indicate(false)
          typing(false)
        }
        if (unread && document.visibilityState === 'visible') {
          await api('chat', { ...thread, seen: unread })
          unread = 0
        }
        if (disposed) return
        lastSync = Date.now()
        setFailed(false)
        if (ended && !unread) {
          closed = true
          clearInterval(timer)
        }
      } catch {
        lastSync = 0
        if (!disposed) setFailed(true)
      } finally {
        pending = false
        if (queued) {
          queued = false
          load()
        }
      }
    }
    // Coalesce a successful POST and its matching server notification.
    function schedule() {
      if (disposed || closed) return
      clearTimeout(scheduled)
      scheduled = setTimeout(load, 25)
    }
    reload.current = schedule
    channel.receive = (event) => {
      if (event.type === 'offline') {
        indicate(false)
        return
      }
      if (closed || (event.order && event.order !== order.id)) return
      if (event.type === 'typing') return indicate(event.typing)
      if (event.type === 'message' && event.side !== side) indicate(false)
      if (['ready', 'message', 'order'].includes(event.type)) schedule()
    }
    function visibility() {
      if (document.visibilityState === 'visible') schedule()
      else {
        typing(false)
        indicate(false)
      }
    }
    document.addEventListener('visibilitychange', visibility)
    load()
    timer = setInterval(() => {
      if (!channel.live || Date.now() - lastSync >= 30000) load()
    }, 4000)
    return () => {
      disposed = true
      channel.receive = null
      reload.current = null
      document.removeEventListener('visibilitychange', visibility)
      clearInterval(timer)
      clearTimeout(expiry)
      clearTimeout(scheduled)
      typing(false)
    }
  }, [order.id, side, channel, typing])
  async function send(body) {
    typing(false)
    await api('chat', { order: order.id, side, body })
    reload.current?.()
  }
  return { messages, status, failed, peerTyping, typing, send }
}
