#!/usr/bin/env node
// Run as the SSH user on the Ubuntu VM: node ~/jajanin-online.cjs
const fs = require('node:fs')
const os = require('node:os')
const { isIPv4 } = require('node:net')
const { spawnSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')

const unitFile = '/etc/systemd/system/jajanin.service'
const siteFile = '/etc/nginx/conf.d/jajanin-ip.conf'
const webroot = '/var/www/jajanin-acme'
const marker = '# Managed by jajanin-online.cjs v1'
const check = (condition, message) => { if (!condition) throw new Error(message) }

function command(args, mode = 'read') {
  const p = spawnSync(args[0], args.slice(1), {
    encoding: 'utf8', stdio: mode === 'live' ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  })
  if (mode === 'try') return p.status === 0 ? p.stdout.trim() : ''
  if (p.error) throw p.error
  check(p.status === 0, p.stderr?.trim() || 'Gagal menjalankan ' + args.join(' '))
  return mode === 'live' ? '' : p.stdout.trim()
}
const root = (...args) => command(['sudo', '-n', ...args], 'live')
const curl = (...args) => command(['curl', '-fsS', '--max-time', '6', '--noproxy', '*', ...args])

function managedFile(path) {
  if (!fs.existsSync(path)) return null
  const text = fs.readFileSync(path, 'utf8')
  check(fs.lstatSync(path).isFile() && text.startsWith(marker + '\n'),
    'File milik konfigurasi lain tidak diubah: ' + path)
  return text
}

function install(path, text) {
  const tmp = fs.mkdtempSync('/tmp/jajanin-')
  const file = tmp + '/config'
  try {
    fs.writeFileSync(file, text, { flag: 'wx', mode: 0o600 })
    root('install', '-o', 'root', '-g', 'root', '-m', '0644', file, path)
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file)
    fs.rmdirSync(tmp)
  }
}

function service(user, dir, node) {
  check(/^[a-z_][a-z0-9_-]*$/.test(user) &&
    [dir, node].every(p => /^\/[a-zA-Z0-9_./-]+$/.test(p)), 'Periksa nama user dan lokasi Node.')
  return `${marker}
[Unit]
Description=Jajanin
After=network.target

[Service]
User=${user}
WorkingDirectory=${dir}
ExecStart=${node} server/index.js
Environment=NODE_ENV=production PORT=4173 SECURE_COOKIE=1
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=full
UMask=0077

[Install]
WantedBy=multi-user.target
`
}

function nginx(ip, tls) {
  check(isIPv4(ip), 'IP eksternal VM tidak valid.')
  const live = '/etc/letsencrypt/live/jajanin-' + ip
  const http = `${marker}
server {
    listen 80;
    server_name ${ip};
    location ^~ /.well-known/acme-challenge/ {
        root ${webroot};
        try_files $uri =404;
    }
    location = /_jajanin_check { return 204; }
    location / { ${tls ? 'return 308 https://' + ip + '$request_uri;' : 'return 503;'} }
}
`
  if (!tls) return http
  return http + `
limit_req_zone $binary_remote_addr zone=jajanin_api:2m rate=8r/s;
limit_req_zone $binary_remote_addr zone=jajanin_login:1m rate=10r/m;
server {
    listen 443 ssl default_server;
    server_name ${ip};
    ssl_certificate ${live}/fullchain.pem;
    ssl_certificate_key ${live}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    if ($host != "${ip}") { return 421; }
    client_max_body_size 1500k;
    limit_req_status 429;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header X-Frame-Options SAMEORIGIN always;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Connection "";
    location = /api/access {
        limit_req zone=jajanin_login burst=6 nodelay;
        proxy_pass http://127.0.0.1:4173;
    }
    location /api/ {
        limit_req zone=jajanin_api burst=24 nodelay;
        proxy_pass http://127.0.0.1:4173;
    }
    location / { proxy_pass http://127.0.0.1:4173; }
}
`
}

function reload() {
  const tested = spawnSync('sudo', ['-n', 'nginx', '-t'], { encoding: 'utf8' })
  check(tested.status === 0 && !/conflicting server name/i.test(tested.stderr), tested.stderr)
  root('systemctl', 'reload', 'nginx')
}

async function startApp() {
  const { username, homedir } = os.userInfo()
  const dir = homedir + '/jajanin'
  check(fs.existsSync(dir + '/dist/index.html') && fs.existsSync(dir + '/server/index.js'),
    'Folder ~/jajanin belum lengkap.')
  const unit = service(username, dir, process.execPath)
  const old = managedFile(unitFile)
  const running = command(['systemctl', 'is-active', 'jajanin.service'], 'try') === 'active'
  if (!old) {
    check(!command(['systemctl', 'show', '-p', 'FragmentPath', '--value', 'jajanin.service'], 'try'),
      'Nama service jajanin sudah digunakan.')
  }
  if (!running) {
    check(!command(['ss', '-Hln', 'sport = :4173']), 'Port 4173 sudah dipakai. Hentikan Jajanin manual dulu.')
  }
  if (old !== unit) {
    install(unitFile, unit)
    root('systemctl', 'daemon-reload')
  }
  root('systemctl', 'enable', '--now', 'jajanin.service')
  if (running && old !== unit) root('systemctl', 'restart', 'jajanin.service')
  for (let i = 0; i < 15; i++) {
    await wait(650)
    if (command(['curl', '-fs', '--noproxy', '*', '--max-time', '2', 'http://127.0.0.1:4173/'], 'try')
      .includes('<title>Jajanin')) {
      console.log('Jajanin aktif di localhost dan otomatis menyala saat boot.')
      return
    }
  }
  throw new Error('Cek log dengan sudo journalctl -u jajanin -n 25 --no-pager')
}

function modern(version) {
  const m = version.match(/(?:^|\s)(\d+)\.(\d+)\./)
  return !!m && (+m[1] > 5 || (+m[1] === 5 && +m[2] >= 4))
}

function prepareCertbot() {
  const apt = '/usr/bin/certbot'
  const snap = '/snap/bin/certbot'
  let bin = [apt, snap].find(path => fs.existsSync(path))
  if (!bin) {
    root('apt-get', 'update')
    const version = command(['apt-cache', 'show', 'certbot'], 'try').match(/^Version: (.+)$/m)?.[1]
    if (modern(version || '')) {
      root('apt-get', 'install', '-y', '--no-install-recommends', 'certbot')
      bin = apt
    } else {
      check(fs.existsSync('/usr/bin/snap'), 'Perlu Certbot 5.4+ dan snap tidak tersedia.')
      root('snap', 'install', 'certbot', '--classic')
      bin = snap
    }
  }
  const version = command(['sudo', '-n', bin, '--version'])
  check(modern(version), version + ' terlalu lama. Perlu Certbot 5.4 atau lebih baru.')
  const timer = bin === apt ? 'certbot.timer' : 'snap.certbot.renew.timer'
  if (bin === apt) root('systemctl', 'enable', '--now', timer)
  check(command(['systemctl', 'is-active', timer], 'try') === 'active',
    'Pembaruan otomatis belum aktif. Cek systemctl status ' + timer)
  console.log(version + ' siap, timer pembaruan aktif.')
  return bin
}

function verify(ip) {
  const args = ['--resolve', ip + ':443:127.0.0.1']
  const url = 'https://' + ip
  check(curl(...args, url + '/').includes('<title>Jajanin'), 'Halaman Jajanin tidak terdeteksi.')
  const state = JSON.parse(curl(...args, url + '/api/state'))
  check(Array.isArray(state.shops) && Array.isArray(state.products), 'API tidak sesuai.')
  check(curl('-o', '/dev/null', '-w', '%{http_code}', '-H', 'Host: ' + ip, 'http://127.0.0.1/') === '308',
    'Pengalihan HTTPS gagal.')
  console.log('HTTPS dan API teruji dari dalam VM. Buka dari HP dengan data seluler: ' + url + '/')
}

async function publish(ip) {
  check(isIPv4(ip), 'VM perlu External IPv4 di Google Cloud.')
  const old = managedFile(siteFile)
  const target = nginx(ip, true)
  const test = nginx(ip, false)
  check(old === null || old === target || old === test, 'Konfigurasi IP berbeda. Cek ' + siteFile)
  check(command(['systemctl', 'is-active', 'nginx'], 'try') === 'active', 'Nginx belum aktif.')
  root('nginx', '-t')
  if (old !== target) {
    check(!command(['ss', '-Hltn', 'sport = :443']), 'Port 443 dipakai layanan lain. Konfigurasi HTTPS dibatalkan.')
    if (!old) {
      const page = curl('-H', 'Host: ' + ip, 'http://127.0.0.1/')
      check(page.includes('<title>Welcome to nginx!</title>'),
        'IP sudah melayani konten selain halaman bawaan Nginx. Situs lama tidak diubah.')
    }
  }
  const bin = prepareCertbot()
  root('install', '-d', '-m', '0755', webroot + '/.well-known/acme-challenge')
  let changed = false
  try {
    if (old !== target) {
      changed = true
      install(siteFile, test)
      reload()
      await wait(800)
    }
    check(curl('-o', '/dev/null', '-w', '%{http_code}', '-H', 'Host: ' + ip,
      'http://127.0.0.1/_jajanin_check') === '204', 'Nginx tidak membaca konfigurasi Jajanin.')
    console.log('Validasi IP dengan Let\'s Encrypt. Ikuti pertanyaan Certbot di terminal.')
    root(bin, 'certonly', '--preferred-profile', 'shortlived', '--webroot', '--webroot-path', webroot,
      '--ip-address', ip, '--cert-name', 'jajanin-' + ip, '--keep-until-expiring',
      '--deploy-hook', '/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx')
    if (old !== target) install(siteFile, target)
    reload()
    await wait(1300)
    verify(ip)
  } catch (err) {
    if (changed) {
      if (old !== null) install(siteFile, old)
      else root('unlink', siteFile)
      reload()
      console.log('Konfigurasi Nginx semula dipulihkan.')
    }
    throw err
  }
}

async function main() {
  check(process.platform === 'linux' && process.getuid() !== 0, 'Jalankan dari akun SSH biasa di VM Ubuntu, tanpa sudo.')
  check(+process.versions.node.split('.')[0] >= 24, 'Jalankan nvm use 24 dulu.')
  require('node:sqlite')
  await startApp()
  const ip = command(['curl', '-fsS', '--noproxy', '*', '--max-time', '5', '-H', 'Metadata-Flavor: Google',
    'http://169.254.169.254/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip'], 'try')
  await publish(ip)
}

if (require.main === module) {
  main().catch(err => {
    console.error('Belum dapat memastikan akses publik. ' + err.message)
    console.error('Pastikan izin TCP 80 dan 443 hanya untuk VM ini. Biarkan port 4173 tetap privat.')
    process.exitCode = 1
  })
}

module.exports = { service, nginx, modern }
