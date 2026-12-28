import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { after, test } from 'node:test'
import { APPS, fileName, type App } from '../src/apps.ts'
import { newer } from '../src/github.ts'
import { Launchpad } from '../src/launchpad.ts'
import { fakeComputer, fakeGitHub } from './fake.ts'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-test-'))
after(() => fs.rmSync(root, { recursive: true, force: true }))

const APP: App = { id: 'demo', name: 'Demo', about: 'A demo', repo: 'QuayCity/demo', app: { product: 'Demo', file: 'Demo' }, cli: 'demo', extension: 'quay.demo' }

async function setup(o: { win?: boolean; installed?: Partial<Parameters<typeof fakeComputer>[1]>; digest?: string; apps?: App[]; settings?: object } = {}) {
  const dir = fs.mkdtempSync(path.join(root, 'pc-'))
  const pc = fakeComputer(dir, { win: process.platform === 'win32', ...o.installed })
  const hub = await fakeGitHub(o.digest)
  const folder = path.join(dir, 'config')
  if (o.settings) {
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder, 'settings.json'), JSON.stringify(o.settings))
  }
  const pad = new Launchpad({ apps: o.apps ?? [APP], api: hub.url, agent: 'test', folder, computer: pc.computer, onChange: () => {} })
  const parts = () => Object.fromEntries(pad.state().apps[0].parts.map((p) => [p.kind, [p.version, p.latest, p.state]]))
  return { pad, pc, hub, parts }
}

test('nothing installed: every part can be installed, and the notes are there', async () => {
  const { pad, hub, parts } = await setup()
  await pad.check()
  assert.deepEqual(parts(), { app: [undefined, '0.2.0', 'idle'], cli: [undefined, '0.2.0', 'idle'], extension: [undefined, '0.2.0', 'idle'] })
  assert.deepEqual(pad.state().apps[0].notes.map((n) => [n.version, n.text]), [['0.2.0', '### New\n\n- Second'], ['0.1.0', '- First']], 'newest first, without drafts and previews')
  assert.equal(hub.downloads(), 0)
  hub.close()
})

test('install and then update: each part ends on the release, with nothing left behind', async () => {
  const { pad, pc, hub, parts } = await setup({ installed: { app: '0.1.0', cli: '0.1.0' } })
  await pad.check()
  assert.deepEqual(parts(), { app: ['0.1.0', '0.2.0', 'idle'], cli: ['0.1.0', '0.2.0', 'idle'], extension: [undefined, '0.2.0', 'idle'] })
  for (const kind of ['app', 'cli', 'extension'] as const) await pad.install('demo', kind)
  assert.deepEqual(parts(), { app: ['0.2.0', undefined, 'done'], cli: ['0.2.0', undefined, 'done'], extension: ['0.2.0', undefined, 'done'] })
  assert.deepEqual(pc.leftovers(), [])
  hub.close()
})

test('a command-line program installed for the first time goes in its own folder', async () => {
  const { pad, pc, hub, parts } = await setup()
  await pad.check()
  await pad.install('demo', 'cli')
  assert.deepEqual(parts().cli, ['0.2.0', undefined, 'done'])
  assert.equal(pc.pathChanged(), process.platform === 'win32')
  hub.close()
})

test('the program that comes with the desktop app is not offered on its own', async () => {
  const { pad, hub, parts } = await setup({ installed: { app: '0.1.0', cli: '0.1.0', bundled: true } })
  await pad.check()
  assert.equal(parts().cli[1], undefined)
  assert.equal(pad.state().apps[0].parts.find((p) => p.kind === 'cli')!.bundled, true)
  hub.close()
})

test('without VS Code there is no extension to install', async () => {
  const { pad, hub, parts } = await setup({ installed: { code: false } })
  await pad.check()
  assert.deepEqual(Object.keys(parts()), ['app', 'cli'])
  hub.close()
})

test('a wrong checksum: the old version stays, and the message says so', async () => {
  const { pad, pc, hub, parts } = await setup({ digest: '0'.repeat(64), installed: { app: '0.1.0', cli: '0.1.0', extension: '0.1.0' } })
  await pad.check()
  for (const kind of ['app', 'cli', 'extension'] as const) {
    await pad.install('demo', kind)
    assert.deepEqual(parts()[kind], ['0.1.0', '0.2.0', 'failed'])
    assert.match(pad.state().apps[0].parts.find((p) => p.kind === kind)!.message!, /does not match its checksum/)
  }
  assert.deepEqual(pc.leftovers(), [])
  hub.close()
})

test('automatic: what is installed is updated, what is not is left alone', async () => {
  const { pad, hub, parts } = await setup({ installed: { cli: '0.1.0' }, settings: { updates: 'auto' } })
  await pad.check()
  assert.deepEqual(parts(), { app: [undefined, '0.2.0', 'idle'], cli: ['0.2.0', undefined, 'done'], extension: [undefined, '0.2.0', 'idle'] })
  hub.close()
})

test('a private repository, or one without releases: said so, and the rest goes on', async () => {
  const { pad, hub } = await setup({ apps: [{ ...APP, id: 'later', repo: 'QuayCity/later' }, APP] })
  await pad.check()
  const [later, demo] = pad.state().apps
  assert.deepEqual([later.latest, later.notes, later.error], [undefined, [], undefined])
  assert.equal(demo.latest, '0.2.0')
  hub.close()
})

test('no network: a message, and what is installed still shows', async () => {
  const { pad, hub, parts } = await setup({ installed: { cli: '0.1.0' } })
  hub.close()
  await pad.check()
  assert.match(pad.state().apps[0].error!, /Could not reach GitHub/)
  assert.equal(parts().cli[0], '0.1.0')
})

test('the choice for updates is kept', async () => {
  const { pad, hub } = await setup({ settings: { updates: 'nonsense' } })
  assert.equal(pad.state().mode, 'notify')
  pad.setMode('off')
  assert.equal(pad.state().mode, 'off')
  hub.close()
})

test('newer compares numbers, not text', () => {
  assert.equal(newer('0.10.0', '0.9.9'), true)
  assert.equal(newer('v0.1.0', '0.1.0'), false)
})

test('LiftOff: the files its releases really have', () => {
  const app = APPS.find((a) => a.id === 'liftoff')!
  assert.deepEqual((['app', 'cli', 'extension'] as const).flatMap((k) => [fileName(app, k, '0.10.2', true), fileName(app, k, '0.10.2', false)]), [
    'LiftOff-Setup-0.10.2.exe', 'LiftOff-0.10.2-x86_64.AppImage', 'liftoff-win-x64.exe', 'liftoff-linux-x64', 'liftoff-vscode-win32-x64.vsix', 'liftoff-vscode-linux-x64.vsix',
  ])
})

test('every app has an id of its own, and its logo is there', () => {
  assert.equal(new Set(APPS.map((a) => a.id)).size, APPS.length)
  for (const a of APPS) if (a.logo) assert.ok(fs.existsSync(path.join(import.meta.dirname, '../ui/logos', a.logo)), a.logo)
})
