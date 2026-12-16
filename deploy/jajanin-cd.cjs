#!/usr/bin/env node
// Install once as the account running jajanin.service on Ubuntu.
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const { userInfo } = require('node:os')
const { setTimeout: sleep } = require('node:timers/promises')
const { homedir: home, username: user } = userInfo()
const node = process.execPath
const base = home + '/.local/share/jajanin-cd'
const original = home + '/jajanin'
const releases = base + '/releases'
const active = base + '/current'
const key = home + '/.ssh/jajanin_read'
const origin = 'git@github.com:ditkudit/jajanin.git'
const repo = base + '/cache.git'
const service = 'jajanin.service'
const managed = '# Managed by jajanin-cd.cjs\n'
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()
const admin = (...args) => run('sudo', '-n', ...args)
const git = (...args) => run('git', '--git-dir=' + repo, ...args)
function assert(ok, message) {
  if (!ok) throw new Error(message)
}

function fetchRelease() {
  fs.mkdirSync(releases, { recursive: true, mode: 0o700 })
  assert(
    fs.existsSync(key),
    'Buat dahulu kunci ~/.ssh/jajanin_read dan daftarkan hanya file .pub ke GitHub.',
  )
  fs.writeFileSync(
    base + '/known_hosts',
    'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\n',
  )
  process.env.GIT_SSH_COMMAND = `ssh -F /dev/null -o BatchMode=yes -o ConnectTimeout=10 -o IdentitiesOnly=yes -i ${key} -o StrictHostKeyChecking=yes -o UserKnownHostsFile=${base}/known_hosts`
  if (!fs.existsSync(repo)) run('git', 'init', '-q', '--bare', repo)
  git('fetch', '-q', '--depth=1', '--no-tags', origin, '+refs/heads/deploy:refs/remotes/origin/deploy')
  const id = git('rev-parse', 'FETCH_HEAD')
  assert(/^[0-9a-f]{40}$/.test(id), 'ID rilis tidak dikenal.')
  const tree = git('ls-tree', '-r', id).split('\n')
  assert(
    tree.every((line) =>
      /^100(644|755) blob [a-f0-9]+\t((dist|server)\/.+|src\/domain\.js|package\.json)$/.test(line),
    ),
    'Isi rilis tidak sesuai.',
  )
  const dest = releases + '/' + id
  if (!fs.existsSync(dest)) {
    const tmp = fs.mkdtempSync(releases + '/.next-')
    const bytes = execFileSync('git', ['--git-dir=' + repo, 'archive', id], {
      maxBuffer: 64 * 1024 * 1024,
    })
    execFileSync('tar', ['-xf', '-', '-C', tmp], { input: bytes })
    assert(
      fs.readFileSync(tmp + '/dist/index.html', 'utf8').includes('<title>Jajanin'),
      'Build tidak lengkap.',
    )
    execFileSync(
      node,
      [
        '--input-type=module',
        '-e',
        "import {openApp} from './server/app.js'; await (await openApp(':memory:', {})).close()",
      ],
      { cwd: tmp },
    )
    fs.symlinkSync(original + '/data', tmp + '/data')
    fs.symlinkSync(original + '/.env', tmp + '/.env')
    fs.renameSync(tmp, dest)
  }
  return dest
}

function switchTo(target) {
  const temp = active + '.' + process.pid
  fs.symlinkSync(target, temp)
  fs.renameSync(temp, active)
}

async function restart(target) {
  switchTo(target)
  admin('systemctl', 'restart', service)
  const expected = fs.readFileSync(target + '/dist/index.html', 'utf8')
  for (let i = 0; i < 20; i++) {
    await sleep(500)
    try {
      const pid = run('systemctl', 'show', service, '-p', 'MainPID', '--value')
      if (fs.realpathSync('/proc/' + pid + '/cwd') !== target) continue
      const get = (path) => fetch('http://127.0.0.1:4173' + path, { signal: AbortSignal.timeout(2000) })
      if ((await (await get('/')).text()) !== expected) continue
      const state = await (await get('/api/state')).json()
      if (Array.isArray(state.shops) && Array.isArray(state.products)) return
    } catch {}
  }
  throw new Error('Aplikasi gagal merespons setelah restart.')
}

async function activate(dest, start = restart) {
  const last = fs.realpathSync(active)
  if (last === dest) return
  const failed = base + '/failed'
  if (fs.existsSync(failed) && fs.readFileSync(failed, 'utf8') === dest) {
    throw new Error('Rilis gagal sebelumnya. Tunggu rilis baru atau jalankan retry.')
  }
  try {
    await start(dest)
  } catch (err) {
    await start(last)
    fs.writeFileSync(failed, dest)
    throw new Error('Versi sebelumnya dipulihkan. ' + err.message)
  }
  fs.writeFileSync(base + '/previous', last)
  console.log('Rilis aktif ' + dest)
  for (const item of fs.readdirSync(releases, { withFileTypes: true })) {
    const dir = releases + '/' + item.name
    if (item.isDirectory() && /^[0-9a-f]{40}$/.test(item.name) && ![last, dest].includes(dir))
      fs.rmSync(dir, { recursive: true })
  }
}

function unit(path, content) {
  if (fs.existsSync(path))
    assert(fs.readFileSync(path, 'utf8').startsWith(managed), 'Periksa unit yang sudah ada: ' + path)
  const temp = base + '/unit.' + process.pid
  fs.writeFileSync(temp, managed + content, { flag: 'wx' })
  try {
    admin('install', '-D', '-m', '0644', '-o', 'root', '-g', 'root', temp, path)
  } finally {
    fs.unlinkSync(temp)
  }
}

async function install() {
  const property = (name) => run('systemctl', 'show', service, '-p', name, '--value')
  assert(
    property('User') === user && [original, active].includes(property('WorkingDirectory')),
    'Jalankan dengan akun pemilik jajanin.service dan cek WorkingDirectory.',
  )
  assert(
    property('ExecStart').includes('path=' + node + ' '),
    'Gunakan versi Node yang sama dengan jajanin.service.',
  )
  assert(
    fs.existsSync(original + '/data') && fs.existsSync(original + '/dist/index.html'),
    'Folder awal Jajanin tidak lengkap.',
  )
  admin('systemctl', 'is-active', service)
  if (!fs.existsSync('/usr/bin/git')) {
    admin('apt-get', 'update')
    admin('apt-get', 'install', '-y', '--no-install-recommends', 'git')
  }
  if (!fs.existsSync(key)) {
    fs.mkdirSync(home + '/.ssh', { recursive: true, mode: 0o700 })
    assert(!fs.existsSync(key + '.pub'), 'Kunci publik sudah ada. Periksa pasangan kunci VM.')
    run('ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-C', 'kudit-jajanin-read', '-f', key)
  }
  console.log('Kunci publik untuk akses baca di https://github.com/ditkudit/jajanin/settings/keys')
  console.log(run('ssh-keygen', '-y', '-P', '', '-f', key))
  const dest = fetchRelease()
  if (!fs.existsSync(active)) switchTo(original)
  if (__filename !== base + '/update.cjs') fs.copyFileSync(__filename, base + '/update.cjs')
  unit(
    '/etc/systemd/system/jajanin.service.d/40-release.conf',
    `[Service]
WorkingDirectory=${active}
`,
  )
  unit(
    '/etc/systemd/system/jajanin-update.service',
    `[Unit]
Description=Periksa rilis teruji Jajanin
After=network-online.target

[Service]
Type=oneshot
User=${user}
WorkingDirectory=${base}
ExecStart=${node} ${base}/update.cjs update
UMask=0077
TimeoutStartSec=150
`,
  )
  unit(
    '/etc/systemd/system/jajanin-update.timer',
    `[Unit]
Description=Ambil rilis Jajanin setiap menit

[Timer]
OnBootSec=60
OnUnitInactiveSec=60
AccuracySec=5
Unit=jajanin-update.service

[Install]
WantedBy=timers.target
`,
  )
  admin('systemctl', 'daemon-reload')
  await activate(dest)
  admin('systemctl', 'enable', '--now', 'jajanin-update.timer')
  console.log(
    'Timer ' +
      run('systemctl', 'is-active', 'jajanin-update.timer') +
      '. Folder aktif ' +
      fs.realpathSync(active),
  )
}

async function main(action) {
  assert(process.platform === 'linux' && process.getuid() !== 0, 'Jalankan tanpa sudo pada VM Ubuntu.')
  assert(+process.versions.node.split('.')[0] >= 24, 'Jalankan nvm use 24 dulu.')
  assert(
    /^[a-z_][a-z0-9_-]*$/.test(user) && [home, node].every((s) => /^\/[a-zA-Z0-9_./-]+$/.test(s)),
    'Periksa lokasi home dan Node.',
  )
  process.umask(0o077)
  if (action === 'install') return install()
  if (action === 'rollback') {
    const previous = fs.readFileSync(base + '/previous', 'utf8')
    assert(
      previous === original ||
        (previous.startsWith(releases + '/') &&
          /^[a-f0-9]{40}$/.test(previous.slice(releases.length + 1))),
      'Folder rollback tidak valid.',
    )
    assert(fs.existsSync(previous + '/dist/index.html'), 'Versi sebelumnya tidak tersedia.')
    admin('systemctl', 'stop', 'jajanin-update.timer')
    admin('systemctl', 'stop', 'jajanin-update.service')
    await activate(previous)
    console.log('Pembaruan dijeda. Gunakan install untuk mengaktifkan lagi.')
    return
  }
  if (action === 'retry') fs.rmSync(base + '/failed', { force: true })
  assert(
    ['update', 'retry'].includes(action),
    'Perintah yang tersedia: install, update, retry, rollback.',
  )
  await activate(fetchRelease())
}

if (require.main === module) {
  main(process.argv[2] || 'install').catch((err) => {
    console.error(err.message)
    process.exitCode = 1
  })
}
module.exports = { activate, switchTo, fetchRelease }
