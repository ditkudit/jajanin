import { createHmac, timingSafeEqual } from 'node:crypto'
import { extract } from '../src/domain.js'

export function signed(body, signature, secret) {
  if (!secret || !/^sha256=[\da-f]{64}$/.test(signature || '')) return false
  const expected = createHmac('sha256', secret).update(body).digest()
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))
}

export async function ingest(db, payload, accounts, productsFor) {
  const menus = new Map()
  const changed = new Set()
  async function receive(account, channel, ref, text, sender, name = '') {
    const shop = accounts[account]
    if (!shop || !ref || !text?.trim()) return
    const key = channel + ':' + account + ':' + ref
    if (await db.one('SELECT 1 FROM inbox WHERE ref=?', key)) return
    if (!menus.has(shop)) {
      if (!(await db.one('SELECT 1 FROM shops WHERE id=? AND example=0', shop))) return
      menus.set(shop, await productsFor(shop))
    }
    const parsed = extract(text.slice(0, 4000), menus.get(shop))
    // Ignore unrelated conversations. Never confirm an incoming message as an order automatically.
    if (!parsed.items.length && !/\b(pesan|pesen|order|beli|bungkus|pesanan)\b/i.test(text)) return
    parsed.name ||= name
    if (channel === 'WhatsApp') parsed.phone ||= sender
    const inserted = await db.run(
      'INSERT INTO inbox(ref,shop,channel,sender,body,parsed,created) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',
      key,
      shop,
      channel,
      sender,
      text.slice(0, 4000),
      JSON.stringify(parsed),
      Date.now(),
    )
    if (inserted) changed.add(shop)
  }
  for (const entry of payload.entry || []) {
    if (payload.object === 'whatsapp_business_account') {
      for (const change of entry.changes || []) {
        const value = change.value
        for (const message of value?.messages || []) {
          if (message.type === 'text')
            await receive(
              value.metadata?.phone_number_id,
              'WhatsApp',
              message.id,
              message.text?.body,
              message.from,
              value.contacts?.find((c) => c.wa_id === message.from)?.profile?.name,
            )
        }
      }
    }
    if (payload.object === 'instagram') {
      for (const e of entry.messaging || []) {
        if (e.message && !e.message.is_echo && e.sender?.id !== entry.id)
          await receive(entry.id, 'Instagram', e.message.mid, e.message.text, e.sender?.id)
      }
    }
  }
  return changed
}
