import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs'
import cp from 'node:child_process'
import { createRequire } from 'node:module'

test(
  'Rilis Linux memakai data lama, melewati versi sama, dan pulih saat restart gagal',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const home = fs.mkdtempSync(os.tmpdir() + '/jajanin-cd-')
    const cwd = home + '/bundle'
    const base = home + '/.local/share/jajanin-cd'
    const original = home + '/jajanin'
    const oldSSH = process.env.GIT_SSH_COMMAND
    t.after(() => {
      if (oldSSH === undefined) delete process.env.GIT_SSH_COMMAND
      else process.env.GIT_SSH_COMMAND = oldSSH
      fs.rmSync(home, { recursive: true, force: true })
    })
    fs.mkdirSync(home + '/.ssh')
    fs.writeFileSync(home + '/.ssh/jajanin_read', 'test')
    fs.mkdirSync(original + '/data', { recursive: true })
    fs.writeFileSync(original + '/data/keep', 'pesanan')
    fs.mkdirSync(cwd + '/dist', { recursive: true })
    fs.mkdirSync(cwd + '/src')
    fs.cpSync('server', cwd + '/server', { recursive: true })
    for (const path of ['package.json', 'src/domain.js']) fs.copyFileSync(path, cwd + '/' + path)
    fs.writeFileSync(cwd + '/dist/index.html', '<title>Jajanin</title>')
    const exec = cp.execFileSync
    const git = (...args) => exec('git', args, { cwd })
    git('init', '-q', '-b', 'deploy')
    const commit = () => {
      git('add', '.')
      git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'test')
    }
    commit()
    t.mock.method(os, 'userInfo', () => ({ homedir: home, username: 'test' }))
    t.mock.method(cp, 'execFileSync', (command, args, options) => {
      assert.notEqual(command, 'sudo')
      const local = args.map((x) => (x === 'git@github.com:ditkudit/jajanin.git' ? 'file://' + cwd : x))
      return exec(command, local, options)
    })
    const { fetchRelease, activate, switchTo } = createRequire(import.meta.url)(
      '../deploy/jajanin-cd.cjs',
    )
    const first = fetchRelease()
    switchTo(original)
    await activate(first, switchTo)
    assert.equal(fs.readFileSync(base + '/current/data/keep', 'utf8'), 'pesanan')
    assert.equal(fs.readlinkSync(base + '/current/.env'), original + '/.env')
    await activate(fetchRelease(), () => assert.fail('Tidak boleh restart'))
    fs.appendFileSync(cwd + '/dist/index.html', 'baru')
    commit()
    const second = fetchRelease()
    assert.notEqual(first, second)
    await assert.rejects(
      activate(second, (target) => {
        switchTo(target)
        if (target === second) throw Error('gagal')
      }),
      /dipulihkan/,
    )
    assert.equal(fs.realpathSync(base + '/current'), first)
    await assert.rejects(activate(second, switchTo), /Rilis gagal sebelumnya/)
    fs.writeFileSync(cwd + '/salah', 'dilarang')
    commit()
    assert.throws(() => fetchRelease(), /Isi rilis/)
    assert.equal(fs.readFileSync(original + '/data/keep', 'utf8'), 'pesanan')
  },
)
