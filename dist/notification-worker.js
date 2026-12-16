self.addEventListener('notificationclick', (event) => {
  const { id, seller } = event.notification.data
  event.notification.close()
  event.waitUntil(openOrder(id, seller))
})

async function openOrder(id, seller) {
  const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const tab = tabs.find((client) => new URL(client.url).pathname.startsWith('/mitra') === seller)
  if (!tab) return self.clients.openWindow(seller ? '/mitra' : '/pesanan')
  await tab.focus()
  tab.postMessage({ type: 'open-notification', id })
}
