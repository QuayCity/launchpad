// The real window, against a stand-in for GitHub: nothing is installed. The computer is the real one,
// so what it has installed can differ; the tests look at what is the same everywhere.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import * as os from 'node:os'
import * as path from 'node:path'
import { after, before, test } from 'node:test'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'lp-window-'))
// A name of its own in the list of what Windows starts, removed again afterwards.
const startup = `QuayCity Launchpad test ${process.pid}`
const RUN = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`
const APPROVED = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run`
const reg = (...args: string[]) => spawnSync('reg.exe', args, { encoding: 'utf8' })
let app: ElectronApplication
let page: Page
const server = http.createServer((req, res) => {
  if (!req.url?.startsWith('/repos/QuayCity/liftoff/')) return void res.writeHead(404).end()
  const release = (v: string, body: string) => ({ tag_name: `v${v}`, html_url: `https://github.com/QuayCity/liftoff/releases/tag/v${v}`, published_at: '2027-01-05T10:00:00Z', assets: [], body })
  res.end(JSON.stringify([release('99.1.0', '### New\n\n- **Bold** and `code` and <img src=x onerror=alert(1)>\n- [A link](https://example.test)'), release('99.0.0', '- Older')]))
})

before(async () => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron') as string, args: [path.join(import.meta.dirname, '..'), ...(process.env.CI ? ['--no-sandbox'] : [])],
    env: { ...process.env, LAUNCHPAD_API: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, LAUNCHPAD_FOLDER: folder, LAUNCHPAD_STARTUP: startup } as Record<string, string>,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(15_000)
  await page.getByRole('button', { name: 'Check now' }).waitFor()
})
after(async () => {
  await app?.close()
  server.close()
  if (process.platform === 'win32') for (const key of [RUN, APPROVED]) reg('delete', key, '/v', startup, '/f')
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
})

test('every app is in the list, and the first one shows its release notes at once', async () => {
  for (const name of ['LiftOff', 'StageTwo', 'FalseColor', 'QuayCity Launchpad']) assert.equal(await page.getByRole('navigation').getByRole('button', { name }).count(), 1, name)
  const note = page.getByRole('article', { name: 'Version 99.1.0' })
  assert.equal(await note.getByRole('listitem').first().innerText(), 'Bold and code and <img src=x onerror=alert(1)>', 'HTML from a release is text')
  assert.equal(await note.locator('img').count(), 0)
  assert.equal(await note.getByRole('listitem').nth(1).innerText(), 'A link')
  assert.equal(await page.getByRole('article').count(), 2)
})

test('an app without a public release says so', async () => {
  await page.getByRole('navigation').getByRole('button', { name: 'FalseColor' }).click()
  await page.getByText('There is no public release yet').waitFor()
  assert.equal(await page.getByRole('article').count(), 0)
})

test('the choice for updates is saved', async () => {
  await page.getByLabel('Updates').selectOption('off')
  await page.waitForFunction(() => (document.querySelector('select') as HTMLSelectElement).value === 'off')
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder, 'settings.json'), 'utf8')), { updates: 'off' })
})

test('starting with Windows is off until it is chosen, and follows what Windows has', async () => {
  const box = page.getByLabel('Start with Windows')
  if (process.platform !== 'win32') return void assert.equal(await box.count(), 0)
  const listed = () => reg('query', RUN, '/v', startup).stdout.trim()
  const set = async (on: boolean) => {
    await box.click()
    await page.waitForFunction((want) => (document.querySelector('input[type=checkbox]') as HTMLInputElement).checked === want, on)
  }
  assert.equal(await box.isChecked(), false)
  assert.equal(listed(), '')
  await set(true)
  assert.match(listed(), /electron\.exe/)
  // What Task Manager writes when someone turns it off there.
  reg('add', APPROVED, '/v', startup, '/t', 'REG_BINARY', '/d', '030000000000000000000000', '/f')
  await page.reload()
  await box.waitFor()
  assert.equal(await box.isChecked(), false)
  await set(true)
  await set(false)
  assert.equal(listed(), '')
})
