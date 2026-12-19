import { randomUUID } from 'node:crypto'
import { check, str } from './market.js'
import { reportReasons, ticketTopics } from '../src/domain.js'

export const safetyTables = [
  "CREATE TABLE IF NOT EXISTS shop_permits(shop TEXT PRIMARY KEY REFERENCES shops(id), deadline BIGINT NOT NULL, nib TEXT NOT NULL DEFAULT '', cleared BIGINT, paused BIGINT)",
  'CREATE TABLE IF NOT EXISTS item_standards(product TEXT PRIMARY KEY REFERENCES products(id), origin TEXT NOT NULL, certificate TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS stock_versions(product TEXT PRIMARY KEY REFERENCES products(id), revision INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS shop_reports(id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shops(id), buyer TEXT REFERENCES buyers(id), reason TEXT NOT NULL, note TEXT NOT NULL, created BIGINT NOT NULL, resolved BIGINT, reply TEXT)',
  'CREATE TABLE IF NOT EXISTS order_reports(ticket TEXT PRIMARY KEY REFERENCES shop_reports(id), order_id TEXT NOT NULL REFERENCES orders(id), refunded BIGINT)',
  'CREATE UNIQUE INDEX IF NOT EXISTS pending_report ON shop_reports(buyer,shop) WHERE resolved IS NULL',
  'CREATE UNIQUE INDEX IF NOT EXISTS pending_appeal ON shop_reports(shop) WHERE resolved IS NULL AND buyer IS NULL',
  'CREATE UNIQUE INDEX IF NOT EXISTS verified_nib ON shop_permits(nib) WHERE cleared IS NOT NULL',
  'CREATE INDEX IF NOT EXISTS permit_nib ON shop_permits(nib)',
]
export function deadlineFrom(time) {
  const d = new Date(time + 7 * 3600000)
  const day = d.getUTCDate()
  d.setUTCMonth(d.getUTCMonth() + 7, 0)
  d.setUTCDate(Math.min(day, d.getUTCDate()))
  return d.getTime() - 7 * 3600000
}
export async function initializePermits(db) {
  // Pre-launch shops lack a registration timestamp. Never renew a deadline on login.
  const legacy = await db.all(
    'SELECT s.id,MIN(o.created) AS first_sale FROM shops s LEFT JOIN orders o ON o.shop=s.id WHERE s.example=0 AND NOT EXISTS(SELECT 1 FROM shop_permits WHERE shop=s.id) GROUP BY s.id',
  )
  for (const row of legacy)
    await db.run(
      'INSERT INTO shop_permits(shop,deadline) VALUES(?,?) ON CONFLICT DO NOTHING',
      row.id,
      deadlineFrom(row.first_sale || Date.now()),
    )
}
export async function submitPermit(db, id, value, now, register = false) {
  const nib = str(value ?? '', 13)
  check(
    (register && !nib) || (/^\d{13}$/.test(nib) && !/^(\d)\1+$/.test(nib)),
    'NIB harus terdiri dari 13 angka.',
  )
  if (nib)
    check(
      !(await db.one(
        'SELECT shop FROM shop_permits WHERE nib=? AND (paused IS NOT NULL OR (shop<>? AND cleared IS NOT NULL))',
        nib,
        id,
      )),
      'NIB perlu ditinjau admin. Periksa dokumen usaha.',
      409,
    )
  const old = await db.one('SELECT * FROM shop_permits WHERE shop=?', id)
  check(!old?.paused, 'Lapak sedang ditangguhkan.', 403)
  if (old?.nib === nib) return
  if (old) await db.run('UPDATE memberships SET approved=0 WHERE shop=?', id)
  await db.run(
    'INSERT INTO shop_permits(shop,deadline,nib) VALUES(?,?,?) ON CONFLICT(shop) DO UPDATE SET nib=excluded.nib,cleared=NULL',
    id,
    deadlineFrom(now),
    nib,
  )
}
export const isClosed = (row) => !!row?.paused || (!row?.cleared && row?.deadline <= Date.now())

export async function checkIdentity(db, shop) {
  validate(shopRisk(shop))
  check(
    !(await db.one(
      'SELECT s.id FROM shops s JOIN shop_permits p ON p.shop=s.id WHERE p.paused IS NOT NULL AND (s.phone=? OR s.id=?)',
      shop.phone,
      shop.id,
    )),
    'Identitas lapak perlu ditinjau admin.',
    403,
  )
}

// Platform scope is intentionally narrower than the legal exceptions for licensed channels.
const prohibited = [
  'narkoba',
  'narkotika',
  'psikotropika',
  'ganja',
  'marijuana',
  'mariyuana',
  'cannabis',
  'ekstasi',
  'kokain',
  'heroin',
  'sabu',
  'sabusabu',
  'methamphetamine',
  'tramadol',
  'alprazolam',
  'xanax',
  'mdma',
  'putaw',
  'metamfetamin',
  'miras',
  'minuman keras',
  'minuman beralkohol',
  'alkohol',
  'alcohol',
  'beralkohol',
  'minol',
  'vodka',
  'vodca',
  'wiski',
  'whisky',
  'whiskey',
  'tequila',
  'soju',
  'arak',
  'tuak',
  'beer',
  'bir',
  'wine',
  'rum',
  'gin',
  'brandy',
  'ciu',
  'oplosan',
  'champagne',
  'absinthe',
  'bourbon',
  'cognac',
  'liqueur',
  'sake jepang',
  'cocktail',
  'rokok',
  'vape',
  'vaporizer',
  'nikotin',
  'tembakau',
  'pod vape',
  'liquid vape',
  'shisha',
  'cerutu',
  'senjata api',
  'senpi',
  'amunisi',
  'bahan peledak',
  'petasan',
  'satwa dilindungi',
  'judi',
  'slot gacor',
  'togel',
  'jasa aborsi',
  'jual rekening',
  'jual data pribadi',
  'ijazah palsu',
  'dokumen palsu',
  'prostitusi',
  'jasa joki pinjol',
  'uang palsu',
]
const restricted = [
  'obat',
  'obat keras',
  'obat pelangsing',
  'pil pelangsing',
  'antibiotik',
  'apotek',
  'farmasi',
  'suplemen',
  'vitamin dosis tinggi',
  'alat kesehatan',
  'kosmetik',
  'skincare',
  'krim pemutih',
  'suntik',
  'infus',
  'botox',
  'filler wajah',
  'klinik',
  'pijat medis',
  'terapi medis',
  'khitan',
  'dokter',
  'pinjaman online',
  'pinjol',
  'investasi',
  'pestisida',
  'pupuk subsidi',
  'elpiji',
  'lpg',
  'bbm subsidi',
  'jasa instalasi listrik',
  'jasa konstruksi',
]
const banned =
  'Penawaran ini termasuk kategori yang dilarang di Jajanin. Periksa nama dan deskripsi atau minta peninjauan admin.'
const unsupported =
  'Produk atau jasa ini memerlukan pemeriksaan izin khusus dan belum didukung Jajanin. Hubungi admin jika klasifikasinya keliru.'
const pattern = (words) =>
  new RegExp(
    '(?:^| )(?:(?:jual|jasa|toko|agen|paket|menu|promo|beli|order) *)?(?:' +
      words.map((s) => s.replaceAll(' ', '').split('').join(' *')).join('|') +
      ')(?= |$|murah|online|premium|eceran|asli|\\d)',
    'u',
  )
const denied = pattern(prohibited),
  special = pattern(restricted)
export function risk(...values) {
  for (const field of values) {
    if (typeof field !== 'string' || !field) continue
    const norm = field
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[\p{M}\p{Cf}]/gu, '')
    for (const form of [
      norm,
      norm.replace(
        /[013457@$!]/g,
        (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' })[c],
      ),
    ]) {
      const text = form
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(
          /\b(?:bir pletok|bir kotjok|bir kocok|root beer|ginger beer|shabu shabu|kopi wine|(?:tanpa|bebas|non) alkohol)\b/g,
          ' ',
        )
      if (denied.test(text)) return banned
      if (special.test(text)) return unsupported
    }
  }
  return ''
}
export const shopRisk = (s) =>
  risk(
    s.name,
    s.about,
    s.hours,
    s.area?.replace(/\bdokter\b/gi, ''),
    s.address?.replace(/\bdokter\b/gi, ''),
    s.promo,
    s.greeting,
    ...(s.extra || []).map((x) => x.name),
  )
export const listingRisk = (p) =>
  risk(
    p.name,
    p.description,
    p.keywords ?? p.aliases?.join(','),
    p.unit,
    p.duration,
    p.bundle,
    p.certificate,
    p.origin,
  )
export function validate(message) {
  check(!message, message, 422)
}

export async function saveStandard(db, id, b) {
  if (b.origin === undefined && b.certificate === undefined) return
  const origin = str(b.origin ?? '', 60)
  const certificate = str(b.certificate ?? '', 140)
  check(!origin || /^[\p{L} .'-]+$/u.test(origin), 'Isi negara asal dengan benar.')
  check(
    !certificate || /^[a-z0-9 .,/():_-]+$/i.test(certificate),
    'Gunakan jenis izin dan nomor sertifikat.',
  )
  validate(risk(origin, certificate))
  await db.run(
    'INSERT INTO item_standards(product,origin,certificate) VALUES(?,?,?) ON CONFLICT(product) DO UPDATE SET origin=excluded.origin,certificate=excluded.certificate',
    id,
    origin,
    certificate,
  )
}

export async function applySafety(db, shops, products, owner = false) {
  const permissions = new Map(
    (
      await db.all(
        'SELECT shop,deadline,paused,cleared' +
          (owner ? ',nib' : '') +
          ' FROM shop_permits' +
          (owner ? ' WHERE shop=?' : ''),
        ...(owner ? [owner] : []),
      )
    ).map((p) => [p.shop, p]),
  )
  const standards = new Map(
    (
      await db.all(
        'SELECT v.* FROM item_standards v JOIN products p ON p.id=v.product WHERE ' +
          (owner ? 'p.shop=?' : 'p.available=1'),
        ...(owner ? [owner] : []),
      )
    ).map(({ product, ...fields }) => [product, fields]),
  )
  const hidden = new Set()
  for (const s of shops) {
    if (s.example) continue
    const p = permissions.get(s.id)
    if (!owner && (!p || isClosed(p) || shopRisk(s))) hidden.add(s.id)
    else s.permit = owner ? p : { cleared: !!p?.cleared }
  }
  for (const item of products) Object.assign(item, standards.get(item.id))
  if (owner) return
  return {
    shops: shops.filter((s) => !hidden.has(s.id)),
    products: products.filter((p) => !hidden.has(p.shop) && !listingRisk(p)),
  }
}

export async function canTrade(db, shop) {
  if (!shop) return false
  if (shop.example) return true
  const permit = await db.one(
    'SELECT p.deadline,p.paused,p.cleared,m.customization FROM shop_permits p LEFT JOIN memberships m ON m.shop=p.shop AND m.ends>? WHERE p.shop=?',
    Date.now(),
    shop.id,
  )
  return (
    !!permit && !isClosed(permit) && !shopRisk({ ...shop, ...JSON.parse(permit.customization || '{}') })
  )
}

export async function checkTrade(db, shop) {
  check(await canTrade(db, shop), 'Lapak belum bisa menerima transaksi.', 403)
}

export async function checkMedia(db, entity, owner) {
  if (!entity || entity.shop === owner?.id) return
  const permit = await db.one(
    'SELECT deadline,paused,cleared FROM shop_permits WHERE shop=?',
    entity.shop,
  )
  check(permit && !isClosed(permit), 'Gambar tidak tersedia.', 404)
}

export async function tickets(db, buyer, owner) {
  check(buyer || (owner && !owner.example), 'Masuk untuk melihat tiket.', 401)
  return db.all(
    'SELECT r.id,r.shop,s.name,r.reason,r.note,r.created,r.resolved,r.reply,t.order_id,t.refunded FROM shop_reports r JOIN shops s ON s.id=r.shop LEFT JOIN order_reports t ON t.ticket=r.id WHERE ' +
      (buyer ? 'r.buyer=?' : 'r.shop=? AND r.buyer IS NULL') +
      ' ORDER BY CASE WHEN r.resolved IS NULL THEN 0 ELSE 1 END, r.created DESC LIMIT 30',
    buyer?.id || owner.id,
  )
}
export async function reportShop(db, b, buyer, limit, ip, now, owner = null) {
  check(buyer || (owner && !owner.example), 'Masuk untuk melapor.', 401)
  limit('report-user:' + (buyer?.id || owner.id), 6, 3600000)
  limit('report-ip:' + ip, 30, 3600000)
  const shop = owner?.id || str(b.shop, 64, true)
  const orderId = buyer && b.orderId !== undefined ? str(b.orderId, 64, true) : null
  const note = str(b.note ?? '', 300, !!owner || !!orderId)
  const reason = owner ? (b.reason ?? ticketTopics[0]) : orderId ? 'Bantuan pesanan' : b.reason
  if (owner) check(ticketTopics.includes(reason), 'Pilih jenis kendala.')
  if (buyer) {
    if (orderId) {
      check(
        await db.one(
          "SELECT id FROM orders WHERE id=? AND customer=? AND shop=? AND scope=shop AND status IN ('Baru','Diproses')",
          orderId,
          buyer.id,
          shop,
        ),
        'Pesanan aktif tidak ditemukan.',
        404,
      )
    } else check(reportReasons.includes(reason), 'Pilih alasan laporan.')
    check(
      await db.one('SELECT id FROM shops WHERE id=? AND example=0 AND phone<>?', shop, buyer.phone),
      'Lapak tidak tersedia untuk dilaporkan.',
      403,
    )
  }
  const id = randomUUID()
  const added = await db.run(
    'INSERT INTO shop_reports(id,shop,buyer,reason,note,created) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',
    id,
    shop,
    buyer?.id || null,
    reason,
    note,
    now,
  )
  check(added, 'Laporan kamu untuk lapak ini masih dalam pemeriksaan.', 409)
  if (orderId) await db.run('INSERT INTO order_reports(ticket,order_id) VALUES(?,?)', id, orderId)
  return { ok: true, id }
}
