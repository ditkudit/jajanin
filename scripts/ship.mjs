import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const [message, ...paths] = process.argv.slice(2)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const stop = (reason) => {
  console.error(reason)
  process.exit(1)
}
if (!message?.trim()) stop('Contoh: npm run ship -- "fix: koreksi total" src/domain.js')
if (git('branch', '--show-current') !== 'main') stop('Jalankan dari main.')
if (
  !/^(https:\/\/github\.com\/|git@github\.com:)ditkudit\/jajanin(\.git)?$/i.test(
    git('remote', 'get-url', '--push', 'origin'),
  )
)
  stop('Tujuan push harus ditkudit/jajanin.')
if (paths.length) {
  if (git('diff', '--cached', '--name-only'))
    stop('Ada perubahan di staging. Periksa git diff --cached dulu.')
  git('--literal-pathspecs', 'add', '--', ...paths)
}
const staged = git('diff', '--cached', '--name-only', '-z').split('\0').filter(Boolean)
if (!staged.length) stop('Pilih file setelah pesan commit, atau gunakan git add terlebih dahulu.')
for (const file of staged) {
  if (file === '.env.example') continue
  if (
    /(^|\/)(\.env(?:\.|$)|data\/|node_modules\/|dist\/|\.work\/|\.npmrc$|\.ssh\/|id_rsa|id_ed25519|credentials.*\.json|service-account.*\.json)|\.(?:pem|p12|key|sqlite.*|db|tar\.gz|zip)$/i.test(
      file,
    )
  )
    stop('File privat atau hasil build terdeteksi: ' + file)
}
function snapshot() {
  git('diff', '--cached', '--check')
  if (git('diff', '--name-only') || git('ls-files', '--others', '--exclude-standard'))
    stop(
      'Masih ada perubahan di luar staging. Pisahkan atau periksa dulu agar yang dites sesuai commit.',
    )
  return git('write-tree')
}
const tree = snapshot()
console.log(staged.join('\n'))
execFileSync(process.execPath, [resolve(process.env.npm_execpath), 'run', 'check'], { stdio: 'inherit' })
if (tree !== snapshot()) stop('Isi staging berubah saat tes. Periksa lagi.')
git('commit', '-m', message.trim())
if (git('rev-parse', 'HEAD^{tree}') !== tree) stop('Isi commit berbeda dari hasil tes. Push dihentikan.')
console.log(git('log', '-1', '--oneline'))
git('push', 'origin', 'HEAD:refs/heads/main')
console.log('Cek hasil CI di https://github.com/ditkudit/jajanin/actions')
