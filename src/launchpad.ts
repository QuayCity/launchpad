// What the window shows and does: the apps with their releases, and installing or updating a part.
// No Electron here, so the tests run in plain Node.

import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileName, LAUNCHPAD, type App, type PartKind } from './apps.ts'
import { discard, downloadTo, find, free, possible, put, type Computer, type Found } from './computer.ts'
import { download, newer, releases, versionOf, type Release } from './github.ts'

/** notify: only say so. auto: update what is installed. off: ask GitHub only on Check now. */
export type Mode = 'notify' | 'auto' | 'off'
export type Note = { version: string; date: string; text: string; page: string }
export type Part = {
  kind: PartKind
  state: 'idle' | 'working' | 'done' | 'failed'
  /** the installed version */
  version?: string
  /** the version it can be installed as, or updated to */
  latest?: string
  percent?: number
  message?: string
  bundled?: boolean
}
export type AppState = { id: string; name: string; about: string; logo?: string; repo: string; latest?: string; error?: string; notes: Note[]; parts: Part[] }
export type State = { mode: Mode; checking: boolean; checked: boolean; self: string; apps: AppState[] }

type Options = {
  apps: App[]
  api: string
  agent: string
  /** where the settings are kept */
  folder: string
  computer: Computer
  onChange: (state: State) => void
  /** this program: its version, and (installed) its file and how it starts again as the new version */
  self?: { version: string; file?: string; restart?: (file: string) => void }
}
const MODES: Mode[] = ['notify', 'auto', 'off']
const KINDS: PartKind[] = ['app', 'cli', 'extension']

export class Launchpad {
  private readonly o: Options
  private readonly releases = new Map<string, Release[]>()
  private readonly found = new Map<string, Found>()
  private readonly current: State
  private busy?: Promise<void>
  /** Installing goes one at a time: two setups at once get in each other's way. */
  private queue: Promise<void> = Promise.resolve()

  constructor(o: Options) {
    this.o = o
    this.current = {
      mode: readMode(this.settingsFile), checking: false, checked: false, self: o.self?.version ?? '',
      apps: o.apps.map(({ id, name, about, logo, repo }) => ({ id, name, about, repo, notes: [], parts: [], ...(logo && { logo }) })),
    }
  }

  private get settingsFile() {
    return path.join(this.o.folder, 'settings.json')
  }

  state(): State {
    return structuredClone(this.current)
  }

  setMode(mode: Mode): State {
    if (MODES.includes(mode)) {
      this.current.mode = mode
      fs.mkdirSync(this.o.folder, { recursive: true })
      fs.writeFileSync(this.settingsFile, JSON.stringify({ updates: mode }, null, 2))
      this.changed()
    }
    return this.state()
  }

  /** What is installed; with `ask`, also what GitHub has, and in automatic mode the updates. */
  check(ask = true): Promise<void> {
    return (this.busy ??= this.look(ask).finally(() => (this.busy = undefined)))
  }

  private async look(ask: boolean): Promise<void> {
    this.current.checking = true
    this.changed()
    await Promise.all(this.o.apps.map(async (app, i) => {
      const s = this.current.apps[i]
      const asked = ask ? releases(this.o.api, app.repo, this.o.agent).then(
        (list) => {
          this.releases.set(app.id, list)
          delete s.error
          delete s.latest
          if (list[0]) s.latest = versionOf(list[0])
          s.notes = list.map((r) => ({ version: versionOf(r), date: (r.published_at ?? '').slice(0, 10), text: notesOf(r), page: r.html_url }))
        },
        (e: Error) => { s.error = e.message.startsWith('GitHub') ? e.message : `Could not reach GitHub: ${e.message}` },
      ) : undefined
      await Promise.all([asked, ...KINDS.filter((k) => app[k]).map((k) => this.lookAt(app, k))])
      this.offer(app, s)
      this.changed()
    }))
    this.current.checking = false
    if (ask) this.current.checked = true
    this.changed()
    if (ask && this.current.mode === 'auto') {
      for (const a of this.o.apps) for (const p of this.current.apps.find((s) => s.id === a.id)!.parts) if (p.version && p.latest) await this.install(a.id, p.kind)
    }
  }

  private async lookAt(app: App, kind: PartKind): Promise<void> {
    const self = app.id === LAUNCHPAD ? this.o.self : undefined
    const found = self ? { version: self.version, ...(self.file && { file: self.file }) } : await find(this.o.computer, app, kind)
    if (found) this.found.set(`${app.id} ${kind}`, found)
    else this.found.delete(`${app.id} ${kind}`)
  }

  /** The parts to show, each with the version it can go to. */
  private offer(app: App, s: AppState): void {
    s.parts = KINDS.filter((k) => app[k] && possible(this.o.computer, k)).map((kind) => {
      const before = s.parts.find((p) => p.kind === kind)
      if (before?.state === 'working') return before
      const found = this.found.get(`${app.id} ${kind}`)
      const part: Part = { kind, state: 'idle', ...(found && { version: found.version }), ...(found?.bundled && { bundled: true }) }
      const fixed = found?.bundled || (app.id === LAUNCHPAD && !this.o.self?.restart)
      if (s.latest && !fixed && this.asset(app, kind) && (!found || newer(s.latest, found.version))) part.latest = s.latest
      // What happened to it before stays shown, as long as it is still so.
      return before && before.version === part.version && before.latest === part.latest ? before : part
    })
  }

  private asset(app: App, kind: PartKind) {
    const release = this.releases.get(app.id)?.[0]
    return release?.assets.find((a) => a.name === fileName(app, kind, versionOf(release), this.o.computer.win))
  }

  /** Installs or updates one part. A failure leaves what was there in place. */
  install(id: string, kind: PartKind): Promise<void> {
    const app = this.o.apps.find((a) => a.id === id)
    const part = this.part(id, kind)
    if (!app || !part?.latest || part.state === 'working') return Promise.resolve()
    Object.assign(part, { state: 'working', percent: 0 })
    delete part.message
    this.changed()
    return (this.queue = this.queue.then(() => this.work(app, kind, part.latest!)))
  }

  private async work(app: App, kind: PartKind, version: string): Promise<void> {
    const part = this.part(app.id, kind)!
    const found = this.found.get(`${app.id} ${kind}`)
    const self = app.id === LAUNCHPAD ? this.o.self : undefined
    const c = this.o.computer
    let file: string | undefined
    try {
      const asset = this.asset(app, kind)
      if (!asset) throw new Error(`Release ${version} has no file for this computer`)
      if (!self) free(c, found)
      file = downloadTo(c, app, kind, asset.name, found)
      await download(asset, file, this.o.agent, (percent) => {
        part.percent = percent
        this.changed()
      })
      part.percent = 100
      this.changed()
      // On Windows the setup replaces this program once it has closed.
      if (self && c.win) return self.restart!(file)
      if (!self) free(c, found) // it may have been opened during the download
      await put(c, app, kind, file, version, found)
      if (self) return self.restart!(found!.file!)
      await this.lookAt(app, kind)
      if (this.found.get(`${app.id} ${kind}`)?.version !== version) throw new Error(`The installation did not finish. Try again, or install ${asset.name} from the release page.`)
      Object.assign(part, { state: 'done', version })
      delete part.latest
    } catch (e) {
      if (file) discard(file)
      Object.assign(part, { state: 'failed', message: e instanceof Error ? e.message : String(e) })
    }
    delete part.percent
    // The desktop app brings its own command-line program.
    if (kind === 'app' && app.cli) await this.lookAt(app, 'cli')
    this.offer(app, this.current.apps.find((s) => s.id === app.id)!)
    this.changed()
  }

  /** The desktop app's program, to open it. */
  file(id: string): string | undefined {
    return this.found.get(`${id} app`)?.file
  }

  /** The web page of one of an app's releases; only what GitHub itself named. */
  page(id: string, version: string): string | undefined {
    const url = this.releases.get(id)?.find((r) => versionOf(r) === version)?.html_url
    return url?.startsWith('https://github.com/') ? url : undefined
  }

  private part(id: string, kind: PartKind): Part | undefined {
    return this.current.apps.find((a) => a.id === id)?.parts.find((p) => p.kind === kind)
  }

  private changed(): void {
    this.o.onChange(this.state())
  }
}

/** The notes people wrote; GitHub's own list of pull requests after them only when there is nothing else. */
function notesOf(r: Release): string {
  const body = (r.body ?? '').trim()
  return body.split(/^## What's Changed\s*$/m)[0].trim() || body
}

function readMode(file: string): Mode {
  try {
    const mode = (JSON.parse(fs.readFileSync(file, 'utf8')) as { updates?: Mode }).updates
    return mode && MODES.includes(mode) ? mode : 'notify'
  } catch {
    return 'notify'
  }
}
