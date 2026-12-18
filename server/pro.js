import { randomBytes, createHash } from 'node:crypto'
import { check, str, phoneNumber } from './market.js'
import { image, meters } from './checkout.js'
import { calculate, proTerms, logoLimit } from '../src/domain.js'
import { reviewSummary } from './reviews.js'
import { validate, risk, shopRisk } from './safety.js'

const day = 86400000
const hash = (value) => createHash('sha256').update(value).digest('hex')
export const proTables = [
  "CREATE TABLE IF NOT EXISTS memberships(shop TEXT PRIMARY KEY REFERENCES shops(id), code TEXT UNIQUE NOT NULL, trial BIGINT, ends BIGINT NOT NULL DEFAULT 0, confirmed TEXT UNIQUE, device TEXT, network TEXT, approved INTEGER NOT NULL DEFAULT 0, valid_count INTEGER NOT NULL DEFAULT 0, customization TEXT NOT NULL DEFAULT '{}', logo TEXT)",
  'CREATE TABLE IF NOT EXISTS invitations(invitee TEXT PRIMARY KEY REFERENCES shops(id), inviter TEXT NOT NULL REFERENCES shops(id), joined BIGINT NOT NULL, shared_ip INTEGER NOT NULL, cleared INTEGER NOT NULL DEFAULT 0, awarded BIGINT, days INTEGER NOT NULL DEFAULT 0, voucher TEXT UNIQUE, CHECK(invitee<>inviter))',
  'CREATE INDEX IF NOT EXISTS memberships_by_expiry ON memberships(ends)',
  'CREATE INDEX IF NOT EXISTS referrals_by_shop ON invitations(inviter,awarded)',
  'CREATE TABLE IF NOT EXISTS shop_logos(id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id), photo TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS shop_social(shop TEXT PRIMARY KEY REFERENCES shops(id), handles TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sale_costs(order_id TEXT PRIMARY KEY REFERENCES orders(id), costs TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS product_details(product TEXT PRIMARY KEY REFERENCES products(id), bundle TEXT NOT NULL, video TEXT NOT NULL, gallery INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS product_gallery(product TEXT NOT NULL REFERENCES products(id), slot INTEGER NOT NULL, photo TEXT NOT NULL, PRIMARY KEY(product,slot))',
]
const makeCode = () => randomBytes(6).toString('hex').toUpperCase()
export async function enroll(db, shop, device, ip, referral) {
  const fingerprint = hash(device)
  const network = hash('jajanin-network:' + ip)
  await db.run(
    'INSERT INTO memberships(shop,code,device,network) VALUES(?,?,?,?) ON CONFLICT(shop) DO UPDATE SET device=COALESCE(memberships.device,excluded.device),network=COALESCE(memberships.network,excluded.network)',
    shop.id,
    makeCode(),
    fingerprint,
    network,
  )
  if (!referral) return
  const source = await db.one(
    'SELECT m.shop,m.device,m.network,s.phone FROM memberships m JOIN shops s ON s.id=m.shop WHERE m.code=?',
    str(referral, 12, true).toUpperCase(),
  )
  check(source && source.shop !== shop.id, 'Kode undangan tidak ditemukan.')
  check(
    source.device !== fingerprint && source.phone !== shop.phone,
    'Gunakan nomor dan perangkat yang berbeda dengan pengundang.',
  )
  await db.run(
    'INSERT INTO invitations(invitee,inviter,joined,shared_ip) VALUES(?,?,?,?)',
    shop.id,
    source.shop,
    Date.now(),
    source.network === network ? 1 : 0,
  )
}

export async function member(db, shop) {
  if (shop.example) return { active: true, demo: true }
  let row = await db.one('SELECT * FROM memberships WHERE shop=?', shop.id)
  if (!row) {
    await db.run(
      'INSERT INTO memberships(shop,code) VALUES(?,?) ON CONFLICT(shop) DO NOTHING',
      shop.id,
      makeCode(),
    )
    row = await db.one('SELECT * FROM memberships WHERE shop=?', shop.id)
  }
  return { ...row, active: row.ends > Date.now() }
}
export const requirePro = (plan) =>
  check(plan.active, 'Aktifkan Jajanin Pro untuk memakai fitur ini.', 403)

export async function startTrial(db, shop, now = Date.now()) {
  await member(db, shop)
  check(
    await db.run(
      'UPDATE memberships SET trial=?, ends=(CASE WHEN ends>? THEN ends ELSE ? END)+? WHERE shop=? AND trial IS NULL',
      now,
      now,
      now,
      proTerms.trial * day,
      shop.id,
    ),
    'Masa coba sudah pernah diaktifkan.',
    409,
  )
}

async function requirements(db, ref) {
  const [a, b] = await Promise.all(
    [ref.inviter, ref.invitee].map((id) =>
      db.one(
        'SELECT s.id,s.phone,s.hours,s.lat,s.lng,m.confirmed,m.device,c.bank,c.qris FROM shops s JOIN memberships m ON m.shop=s.id LEFT JOIN shop_checkout c ON c.shop=s.id WHERE s.id=?',
        id,
      ),
    ),
  )
  const unique = a.phone !== b.phone && a.device && b.device && a.device !== b.device
  const confirmed = !!(unique && a.confirmed === a.phone && b.confirmed === b.phone)
  const bankNumber = (x) => x && JSON.parse(x).number
  const payment = !(
    (a.bank && b.bank && bankNumber(a.bank) === bankNumber(b.bank)) ||
    (a.qris && a.qris === b.qris)
  )
  const location =
    !!ref.cleared ||
    (!ref.shared_ip && [a.lat, a.lng, b.lat, b.lng].every(Number.isFinite) && meters(a, b) >= 25)
  const { photos } = await db.one(
    "SELECT COUNT(*) AS photos FROM (SELECT DISTINCT photo FROM products WHERE shop=? AND available=1 AND photo LIKE 'data:image/webp%' LIMIT 3) AS gallery",
    b.id,
  )
  const catalog = photos >= 3 && !!b.hours?.trim()
  const { sales, customers } = await db.one(
    "SELECT COUNT(*) AS sales,COUNT(DISTINCT o.customer) AS customers FROM orders o JOIN buyers p ON p.id=o.customer JOIN order_checkout c ON c.orderId=o.id WHERE o.shop=? AND o.scope=o.shop AND o.status='Selesai' AND c.paystate='paid' AND o.created>=? AND o.finished<=? AND p.phone NOT IN (?,?)",
    b.id,
    ref.joined,
    ref.joined + 14 * day,
    a.phone,
    b.phone,
  )
  const activity = sales >= 3 && customers >= 2
  return {
    confirmed,
    payment,
    location,
    catalog,
    activity,
    sales,
    customers,
    expired: !activity && Date.now() > ref.joined + 14 * day,
  }
}

// Lock the inviter's ledger to serialize tier changes and the six-month ceiling.
// No client can set verification flags, awarded days or a membership end date.
export async function settle(db, invitee) {
  const ref = await db.one(
    'SELECT * FROM invitations WHERE invitee=? AND awarded IS NULL' + db.lock,
    invitee,
  )
  if (!ref) return
  const tests = await requirements(db, ref)
  if (!tests.confirmed || !tests.payment || !tests.location || !tests.catalog || !tests.activity) return
  const owner = await db.one(
    'SELECT ends,valid_count FROM memberships WHERE shop=?' + db.lock,
    ref.inviter,
  )
  const now = Date.now()
  const cutoff = new Date(now)
  const currentDay = cutoff.getUTCDate()
  cutoff.setUTCMonth(cutoff.getUTCMonth() - 6, 1)
  cutoff.setUTCDate(
    Math.min(
      currentDay,
      new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0)).getUTCDate(),
    ),
  )
  const { used } = await db.one(
    'SELECT COALESCE(SUM(days),0) AS used FROM invitations WHERE inviter=? AND awarded>?',
    ref.inviter,
    cutoff.getTime(),
  )
  const earned = owner.valid_count < 2 ? 7 : owner.valid_count < 5 ? 14 : 21
  const days = Math.min(earned, Math.max(0, 90 - used))
  await db.run(
    'UPDATE invitations SET awarded=?, days=?, voucher=? WHERE invitee=? AND awarded IS NULL',
    now,
    days,
    days < earned ? makeCode() : null,
    invitee,
  )
  await db.run(
    'UPDATE memberships SET ends=?,valid_count=valid_count+1 WHERE shop=?',
    days ? Math.max(now, owner.ends) + days * day : owner.ends,
    ref.inviter,
  )
  return ref.inviter
}

export async function planInfo(db, shop) {
  const m = await member(db, shop)
  if (m.demo) return m
  const invites = await db.all(
    'SELECT s.name,i.joined,i.awarded,i.days,i.voucher FROM invitations i JOIN shops s ON s.id=i.invitee WHERE i.inviter=? ORDER BY i.joined DESC',
    shop.id,
  )
  const own = await db.one('SELECT * FROM invitations WHERE invitee=?', shop.id)
  const progress =
    own &&
    (own.awarded
      ? { valid: true }
      : { ...(await requirements(db, own)), deadline: own.joined + 14 * day })
  return {
    active: m.active,
    trial: m.trial,
    ends: m.ends,
    code: m.code,
    verified: m.active && !!m.approved,
    confirmed: m.confirmed === shop.phone,
    valid: m.valid_count,
    invites,
    progress,
    custom: JSON.parse(m.customization),
    hasLogo: !!m.logo,
  }
}

export async function savePromo(db, owner, b) {
  const plan = await member(db, owner)
  requirePro(plan)
  const extra = b.extra || []
  check(Array.isArray(extra) && extra.length <= 2)
  const contacts = extra.map((row) => ({
    name: str(row?.name, 35, true),
    phone: phoneNumber(row?.phone),
  }))
  check(
    new Set([owner.phone, ...contacts.map((row) => row.phone)]).size === contacts.length + 1,
    'Nomor kontak harus berbeda.',
  )
  const custom = {
    promo: str(b.promo ?? '', 160),
    greeting: str(b.greeting ?? '', 240),
    extra: contacts,
  }
  validate(shopRisk(custom))
  await db.run('UPDATE memberships SET customization=? WHERE shop=?', JSON.stringify(custom), owner.id)
  // Older clients may still send the logo with the Pro branding form.
  if (b.logo !== undefined) await saveLogo(db, owner, b.logo)
}

export async function saveLogo(db, owner, value) {
  await member(db, owner)
  let logo = null
  if (value !== null) {
    check(
      typeof value === 'string' && value.length <= 23 + 4 * Math.ceil(logoLimit / 3),
      'Logo maksimal 1 MB.',
      413,
    )
    const photo = image(value, logoLimit)
    logo = hash(owner.id + photo)
    await db.run(
      'INSERT INTO shop_logos(id,shop,photo) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING',
      logo,
      owner.id,
      photo,
    )
  }
  await db.run('UPDATE memberships SET logo=? WHERE shop=?', logo, owner.id)
}

export async function decorate(db, shops, products, privateShop = false) {
  const ratings = await reviewSummary(db, privateShop)
  const social = new Map(
    (
      await db.all(
        'SELECT shop, handles FROM shop_social' + (privateShop ? ' WHERE shop=?' : ''),
        ...(privateShop ? [privateShop] : []),
      )
    ).map((row) => [row.shop, JSON.parse(row.handles)]),
  )
  const plans = await db.all(
    'SELECT shop,ends,approved,valid_count,customization,logo FROM memberships WHERE (ends>? OR valid_count>=6 OR logo IS NOT NULL)' +
      (privateShop ? ' AND shop=?' : ''),
    Date.now(),
    ...(privateShop ? [privateShop] : []),
  )
  const members = new Map(plans.map((m) => [m.shop, m]))
  for (const shop of shops) {
    const m = members.get(shop.id)
    Object.assign(shop, ratings.get(shop.id))
    if (social.has(shop.id)) shop.social = social.get(shop.id)
    if (m?.logo) shop.logo = '/api/logo?id=' + m.logo
    if (m?.valid_count >= 6) shop.pioneer = true
    if (m?.ends > Date.now())
      Object.assign(shop, { pro: true, verified: !!m.approved }, JSON.parse(m.customization))
  }
  const extras = await db.all(
    'SELECT d.*,p.shop FROM product_details d JOIN products p ON p.id=d.product JOIN memberships m ON m.shop=p.shop WHERE m.ends>?' +
      (privateShop ? ' AND p.shop=?' : ' AND p.available=1'),
    Date.now(),
    ...(privateShop ? [privateShop] : []),
  )
  const byId = new Map(extras.map((e) => [e.product, e]))
  for (const p of products) {
    const e = byId.get(p.id)
    if (e)
      Object.assign(p, {
        video: e.video,
        bundle: e.bundle,
        gallery: Array.from({ length: e.gallery }, (_, i) => '/api/gallery?id=' + p.id + '&slot=' + i),
      })
  }
}
export async function saveDetails(db, shop, id, details) {
  if (details === undefined) return
  requirePro(await member(db, shop))
  const bundle = str(details?.bundle ?? '', 260)
  validate(risk(bundle))
  const video = str(details?.video ?? '', 240)
  check(
    !video ||
      /^https:\/\/(www\.)?(instagram\.com\/reel\/[A-Za-z0-9_-]+|tiktok\.com\/@[\w.]+\/video\/\d+)\/?$/.test(
        video,
      ),
    'Gunakan tautan Reels atau video TikTok lengkap tanpa parameter.',
  )
  const photos = details?.gallery
  check(Array.isArray(photos) && photos.length <= 3)
  const old = await db.all('SELECT slot,photo FROM product_gallery WHERE product=?', id)
  await db.run('DELETE FROM product_gallery WHERE product=?', id)
  for (const [i, value] of photos.entries()) {
    const original = old.find((r) => value === '/api/gallery?id=' + id + '&slot=' + r.slot)
    const photo = original?.photo || image(value)
    check(photo.length <= 180000, 'Ukuran foto galeri terlalu besar.')
    await db.run('INSERT INTO product_gallery(product,slot,photo) VALUES(?,?,?)', id, i, photo)
  }
  await db.run(
    'INSERT INTO product_details(product,bundle,video,gallery) VALUES(?,?,?,?) ON CONFLICT(product) DO UPDATE SET bundle=excluded.bundle,video=excluded.video,gallery=excluded.gallery',
    id,
    bundle,
    video,
    photos.length,
  )
}

export async function freezeCosts(db, shop, id) {
  const costs = {}
  for (const { data } of await db.all('SELECT data FROM recipes WHERE scope=?', shop)) {
    const r = JSON.parse(data)
    if (r.product) costs[r.product] = calculate(r).hpp
  }
  const { items } = await db.one('SELECT items FROM orders WHERE id=?', id)
  const snapshot = Object.fromEntries(
    JSON.parse(items)
      .filter((i) => Object.hasOwn(costs, i.id))
      .map((i) => [i.id, costs[i.id]]),
  )
  await db.run('INSERT INTO sale_costs(order_id,costs) VALUES(?,?)', id, JSON.stringify(snapshot))
}
