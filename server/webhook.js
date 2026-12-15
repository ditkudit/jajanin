import { createHmac, timingSafeEqual } from 'node:crypto'
import { extract } from '../src/domain.js'

export function signed(body, signature, secret) {
  if (!secret || !/^sha256=[\da-f]{64}$/.test(signature || '')) return false
  const expected = createHmac('sha256', secret).update(body).digest()
  return timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))
}

export function ingest(db, payload, accounts, productsFor) {
  function receive(account, channel, ref, text, sender, name = '') {
    const shop = accounts[account]
    if (
      !shop ||
      !ref ||
      !text?.trim() ||
      !db.prepare('SELECT 1 FROM shops WHERE id=? AND example=0').get(shop)
    )
      return
    const parsed = extract(text.slice(0, 4000), productsFor(shop))
    // Ignore unrelated conversations. Never confirm an incoming message as an order automatically.
    if (!parsed.items.length && !/\b(pesan|pesen|order|beli|bungkus|pesanan)\b/i.test(text)) return
    parsed.name ||= name
    if (channel === 'WhatsApp') parsed.phone ||= sender
    db.prepare(
      'INSERT OR IGNORE INTO inbox(ref,shop,channel,sender,body,parsed,created) VALUES(?,?,?,?,?,?,?)',
    ).run(
      channel + ':' + account + ':' + ref,
      shop,
      channel,
      sender,
      text.slice(0, 4000),
      JSON.stringify(parsed),
      Date.now(),
    )
  }
  for (const entry of payload.entry || []) {
    if (payload.object === 'whatsapp_business_account') {
      for (const change of entry.changes || []) {
        const value = change.value
        for (const message of value?.messages || []) {
          if (message.type === 'text')
            receive(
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
          receive(entry.id, 'Instagram', e.message.mid, e.message.text, e.sender?.id)
      }
    }
  }
}
