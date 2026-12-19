import { networks } from '../src/domain.js'
import { check, str } from './market.js'
import { listingRisk, shopRisk, isClosed, validate, risk } from './safety.js'

export async function saveSocial(db, owner, body) {
  const handles = {}
  for (const [name, base] of Object.entries(networks)) {
    let value = str(body[name] ?? '', 120)
    if (!value) continue
    const full = value.replace(/^https:\/\/(?!www\.)/i, 'https://www.')
    if (full.toLowerCase().startsWith(base)) value = full.slice(base.length).replace(/\/$/, '')
    value = value.replace(/^@/, '')
    const format = name === 'Facebook' ? /^[a-z0-9.]{5,50}$/i : /^[a-z0-9_.]+$/i
    check(
      format.test(value) &&
        value.length <= (name === 'TikTok' ? 24 : name === 'Instagram' ? 30 : 50) &&
        !/^\p{P}*$|^\.|\.$|\.\.|^(?:share|login|logout|help|accounts|reels?|explore|settings|watch|groups|profile\.php|marketplace|redirect|stories|pages|events|direct|dialog|sharer(?:\.php)?)$/iu.test(
          value,
        ),
      'Gunakan nama pengguna atau tautan profil ' + name + ' tanpa parameter.',
    )
    validate(risk(value))
    handles[name] = value
  }
  if (Object.keys(handles).length)
    await db.run(
      'INSERT INTO shop_social(shop,handles) VALUES(?,?) ON CONFLICT(shop) DO UPDATE SET handles=excluded.handles',
      owner.id,
      JSON.stringify(handles),
    )
  else await db.run('DELETE FROM shop_social WHERE shop=?', owner.id)
}

// One rule for the buyer catalog and Mitra trends. Cashier entries stay in private reports.
export const rankedSale = `s.example=0 AND o.scope=o.shop AND o.channel='Jajanin' AND o.status='Selesai'
  AND EXISTS (SELECT 1 FROM order_checkout c WHERE c.orderId=o.id AND c.paystate='paid')
  AND EXISTS (SELECT 1 FROM buyers b WHERE b.id=o.customer AND b.phone<>s.phone)`

// Only return public weekly counts for currently listed items in the same market.
export async function localTrends(db, owner, scope, since) {
  const params = [owner.city, owner.kind, owner.example]
  const group = 's.city=? AND s.kind=? AND s.example=?'
  const stores = new Map(
    (
      await db.all(
        'SELECT s.id,s.name,s.about,s.hours,s.area,s.address,c.paused,c.deadline,c.cleared FROM shops s LEFT JOIN shop_permits c ON c.shop=s.id WHERE ' +
          group,
        ...params,
      )
    )
      .filter((s) => owner.example || (s.deadline && !isClosed(s) && !shopRisk(s)))
      .map((s) => [s.id, { name: s.name, area: s.area, own: s.id === owner.id, sold: 0, top: null }]),
  )
  const counts = new Map()
  for (const row of await db.all(
    'SELECT o.items FROM orders o JOIN shops s ON s.id=o.shop WHERE ' +
      group +
      " AND o.status='Selesai' AND o.finished>=? AND " +
      (owner.example ? 'o.scope=?' : rankedSale),
    ...params,
    since,
    ...(owner.example ? [scope] : []),
  )) {
    for (const item of JSON.parse(row.items)) counts.set(item.id, (counts.get(item.id) || 0) + item.qty)
  }
  const items = await db.all(
    'SELECT p.id,p.shop,p.name,p.keywords,p.unit,p.duration,p.description,p.base,d.bundle FROM products p JOIN shops s ON s.id=p.shop LEFT JOIN product_details d ON d.product=p.id WHERE p.available=1 AND ' +
      group,
    ...params,
  )
  for (const item of items) {
    const s = stores.get(item.shop)
    if (!s || listingRisk(item)) continue
    const sold = (owner.example ? item.base : 0) + (counts.get(item.id) || 0)
    s.sold += sold
    if (!s.top || s.top.sold < sold) s.top = { name: item.name, sold }
  }
  const sorted = [...stores.values()]
    .filter((s) => s.sold)
    .sort((a, b) => b.sold - a.sold || a.name.localeCompare(b.name, 'id'))
  const position = sorted.findIndex((s) => s.own) + 1
  return { position, entries: sorted.slice(0, 5) }
}
