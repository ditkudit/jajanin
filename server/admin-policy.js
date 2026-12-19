// Shared vocabulary for the server and the admin UI. Managing accounts is never delegable.
export const adminPermissions = [
  ['tickets', 'Lihat tiket'],
  ['reply', 'Jawab dan tutup tiket', 'tickets'],
  ['refund', 'Catat pengembalian dana', 'reply'],
  ['shops', 'Lihat lapak'],
  ['moderate', 'Tangguhkan atau buka lapak', 'shops'],
  ['revoke', 'Cabut langganan Pro', 'shops'],
  ['history', 'Lihat aktivitas admin'],
]

export const presets = [
  ['Bantuan', ['tickets', 'reply']],
  ['Moderasi', ['shops', 'moderate', 'tickets']],
  ['Langganan', ['shops', 'revoke']],
  ['Keuangan', ['tickets', 'reply', 'refund']],
  ['Auditor', ['history']],
]
export const keys = adminPermissions.map(([key]) => key)
export const validLogin = (login) =>
  typeof login === 'string' && /^[a-z0-9._-]{3,36}$/.test(login) && /[a-z0-9]/.test(login)
export const validGrants = (grants) =>
  Array.isArray(grants) &&
  grants.length > 0 &&
  grants.length <= keys.length &&
  new Set(grants).size === grants.length &&
  grants.every((g) => keys.includes(g)) &&
  adminPermissions.every(
    ([key, , parent]) => !parent || !grants.includes(key) || grants.includes(parent),
  )
export const allows = (session, key) =>
  key === 'users' ? session.superuser === true : session.permissions.includes(key)
export const permissionLabels = (grants) =>
  adminPermissions
    .filter(([key]) => grants.includes(key))
    .map(([, label]) => label)
    .join(', ')
