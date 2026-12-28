// Installs LiftOff for real, from GitHub: the release before the latest, then the update to the
// latest. It changes the computer it runs on, so it only runs on a build server (or, for the parts
// named in REAL_PARTS, on a computer whose folders were pointed elsewhere).
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import * as os from 'node:os'
import * as path from 'node:path'
import { APPS, type PartKind } from '../src/apps.ts'
import { thisComputer } from '../src/computer.ts'
import { Launchpad } from '../src/launchpad.ts'

if (!process.env.CI && !process.env.REAL_PARTS) throw new Error('This installs LiftOff on the computer it runs on; it is for a build server')
const kinds = (process.env.REAL_PARTS?.split(',') ?? ['app', 'cli', 'extension']) as PartKind[]

const headers: Record<string, string> = process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}
const all = (await (await fetch('https://api.github.com/repos/QuayCity/liftoff/releases?per_page=5', { headers })).json()) as { tag_name: string }[]
let from = 1
const server = http.createServer((_req, res) => void res.end(JSON.stringify(all.slice(from))))
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
const pad = new Launchpad({
  apps: APPS.filter((a) => a.id === 'liftoff'), api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, agent: 'QuayCity-Launchpad-test',
  folder: fs.mkdtempSync(path.join(os.tmpdir(), 'lp-real-')), computer: thisComputer(), onChange: () => {},
})
for (from of [1, 0]) {
  const version = all[from].tag_name.slice(1)
  await pad.check()
  for (const kind of kinds) {
    const get = () => pad.state().apps[0].parts.find((p) => p.kind === kind)
    if (!get()) { console.log(`- ${kind}: not possible here`); continue }
    const was = get()!.version ?? 'nothing'
    // Once the desktop app is in, its own command line can be the one that is found.
    if (get()!.bundled) { console.log(`- ${kind}: comes with the app`); continue }
    await pad.install('liftoff', kind)
    assert.equal(get()!.message, undefined, `${kind}: ${get()!.message}`)
    assert.equal(get()!.version, version)
    console.log(`✔ ${kind}: ${was} -> ${version}`)
  }
}
server.close()
