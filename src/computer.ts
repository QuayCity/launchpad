// This computer: which parts of the apps are on it, and how a downloaded file goes in. Everything
// is installed for the signed-in user only, so nothing needs administrator rights.

import { execFile, spawn } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import type { App, PartKind } from './apps.ts'

/** `file`: the program to open or replace. `bundled`: it came with the desktop app, which updates it. */
export type Found = { version: string; file?: string; bundled?: boolean }
export type Run = (file: string, args: string[]) => Promise<string>
export type Computer = { win: boolean; env: NodeJS.ProcessEnv; home: string; run: Run }

export const thisComputer = (): Computer => ({ win: process.platform === 'win32', env: process.env, home: os.homedir(), run })

const isFile = (f: string) => fs.statSync(f, { throwIfNoEntry: false })?.isFile() ?? false
const isDir = (f: string) => fs.statSync(f, { throwIfNoEntry: false })?.isDirectory() ?? false

/** What is installed of a part; undefined: nothing. */
export async function find(c: Computer, app: App, kind: PartKind): Promise<Found | undefined> {
  try {
    if (kind === 'app') return c.win ? await windowsApp(c, app) : await appImage(c, app)
    if (kind === 'cli') return await cli(c, app)
    return await extension(c, app)
  } catch {
    return undefined // something that does not answer is not an installed part
  }
}

/** Whether a part can be installed here at all: an extension needs VS Code. */
export const possible = (c: Computer, kind: PartKind) => kind !== 'extension' || !!code(c)

/* ---------- the desktop app ---------- */

/** Windows' own list of installed apps. */
async function windowsApp(c: Computer, app: App): Promise<Found | undefined> {
  const out = await c.run('reg.exe', ['query', String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall`, '/s'])
  const product = app.app!.product
  for (const key of out.split(/\r?\n(?=HKEY_)/)) {
    const value = (name: string) => new RegExp(String.raw`^\s+${name}\s+REG_\w+\s+(.+?)\s*$`, 'm').exec(key)?.[1]
    const version = value('DisplayVersion')
    const file = value('DisplayIcon')?.replace(/,\d+$/, '').replaceAll('"', '')
    if (version && file && value('DisplayName') === `${product} ${version}` && isFile(file)) return { version, file }
  }
  return undefined
}

const appImageFile = (c: Computer, app: App) => path.join(c.home, 'Applications', `${app.app!.file}.AppImage`)

async function appImage(c: Computer, app: App): Promise<Found | undefined> {
  const file = appImageFile(c, app)
  if (!isFile(file)) return undefined
  // Asked of the file itself: an app that updates itself replaces it.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quaycity-'))
  try {
    await c.run('sh', ['-c', 'cd "$1" && "$2" --appimage-extract "*.desktop" >/dev/null', 'sh', dir, file])
    const root = path.join(dir, 'squashfs-root')
    const desktop = fs.readdirSync(root).find((f) => f.endsWith('.desktop'))!
    const version = /^X-AppImage-Version=(\d+\.\d+\.\d+)/m.exec(fs.readFileSync(path.join(root, desktop), 'utf8'))?.[1]
    return version ? { version, file } : undefined
  } finally {
    remove(dir)
  }
}

/* ---------- the command-line program ---------- */

/** Where Launchpad puts command-line programs. */
export const binFolder = (c: Computer) =>
  c.win ? path.join(c.env.LOCALAPPDATA ?? path.join(c.home, 'AppData', 'Local'), 'Programs', 'QuayCity', 'bin') : path.join(c.home, '.local', 'bin')

/** The folders on the PATH; a relative one means something else in every folder, so it is skipped. */
const folders = (env: NodeJS.ProcessEnv) => (env.PATH ?? env.Path ?? '').split(path.delimiter).filter((d) => path.isAbsolute(d))

/** The first one that is a program: not a script or a link to the source. */
async function cli(c: Computer, app: App): Promise<Found | undefined> {
  for (const dir of [...folders(c.env), binFolder(c)]) {
    const at = path.join(dir, c.win ? `${app.cli}.exe` : app.cli!)
    if (!isFile(at)) continue
    const file = fs.realpathSync(at)
    if (!isProgram(file, c.win)) continue
    const version = await versionOfCli(c, app, file)
    // existsSync: inside Electron an .asar file looks like a folder.
    if (version) return { version, file, ...(fs.existsSync(path.join(path.dirname(file), '..', 'app.asar')) && { bundled: true }) }
  }
  return undefined
}

async function versionOfCli(c: Computer, app: App, file: string): Promise<string | undefined> {
  const [name, version] = (await c.run(file, ['--version']).catch(() => '')).trim().split(/\s+/)
  return name === app.cli && /^\d+\.\d+\.\d+/.test(version ?? '') ? version : undefined
}

function isProgram(file: string, win: boolean): boolean {
  const start = Buffer.alloc(4)
  const fd = fs.openSync(file, 'r')
  fs.readSync(fd, start, 0, 4, 0)
  fs.closeSync(fd)
  return start.toString('latin1').startsWith(win ? 'MZ' : '\x7fELF')
}

/* ---------- the VS Code extension ---------- */

/** VS Code's own command line. On Windows from where its setup puts it: `code` on the PATH can be the window, or another editor. */
function code(c: Computer): string | undefined {
  const files = c.win
    ? [c.env.LOCALAPPDATA && path.join(c.env.LOCALAPPDATA, 'Programs'), c.env.ProgramFiles].filter((d) => !!d).map((d) => path.join(d!, 'Microsoft VS Code', 'bin', 'code.cmd'))
    : folders(c.env).map((d) => path.join(d, 'code'))
  return files.find(isFile)
}

async function extension(c: Computer, app: App): Promise<Found | undefined> {
  const program = code(c)
  if (!program) return undefined
  const start = `${app.extension}@`.toLowerCase()
  const line = (await c.run(program, ['--list-extensions', '--show-versions'])).split(/\r?\n/).find((l) => l.toLowerCase().startsWith(start))
  return line ? { version: line.slice(start.length).trim() } : undefined
}

/* ---------- installing ---------- */

/** Where to download to: beside what it replaces when it is moved in one step, otherwise a folder of its own. */
export function downloadTo(c: Computer, app: App, kind: PartKind, name: string, found?: Found): string {
  if (kind === 'extension' || (kind === 'app' && c.win)) return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'quaycity-')), name)
  const target = targetOf(c, app, kind, found)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  return target.replace(/(\.exe|\.AppImage)?$/, '.new$1')
}

const targetOf = (c: Computer, app: App, kind: PartKind, found?: Found) =>
  found?.file ?? (kind === 'app' ? appImageFile(c, app) : path.join(binFolder(c), c.win ? `${app.cli}.exe` : app.cli!))

/** Throws when a part cannot be replaced now, so that is known before a download. */
export function free(c: Computer, found?: Found): void {
  // Linux replaces a program that runs without trouble; Windows refuses to open it for writing.
  if (!c.win || !found?.file) return
  const bin = path.join(path.dirname(found.file), 'resources', 'bin')
  const files = [found.file, ...(isDir(bin) ? fs.readdirSync(bin).filter((f) => f.endsWith('.exe')).map((f) => path.join(bin, f)) : [])]
  for (const file of files) {
    try {
      fs.closeSync(fs.openSync(file, 'r+'))
    } catch (e) {
      const busy = (e as NodeJS.ErrnoException).code === 'EBUSY'
      throw new Error(busy ? `${path.basename(file)} is running. Close it and try again.` : `${file} cannot be replaced: you may not write there.`)
    }
  }
}

/** Puts a downloaded, checked file in its place. What was installed stays when it fails. */
export async function put(c: Computer, app: App, kind: PartKind, file: string, version: string, found?: Found): Promise<void> {
  try {
    if (kind === 'extension') await c.run(code(c)!, ['--install-extension', file, '--force'])
    else if (kind === 'app' && c.win) await c.run(file, ['/S', ...(found ? ['--updated'] : [])])
    else {
      const target = targetOf(c, app, kind, found)
      fs.chmodSync(file, 0o755)
      if (kind === 'cli' && (await versionOfCli(c, app, file)) !== version) throw new Error(`${app.cli} ${version} does not run on this computer`)
      fs.renameSync(file, target)
      if (kind === 'app') menuEntry(c, app, target)
      else if (c.win && !found) await onPath(c, path.dirname(target))
    }
  } finally {
    discard(file)
  }
}

/** Removes a download, with its folder when it had one of its own. */
export function discard(file: string): void {
  remove(path.dirname(path.dirname(file)) === path.resolve(os.tmpdir()) ? path.dirname(file) : file)
}

/** Puts a folder on the user's PATH, for new terminals. Parts with %VARIABLES% stay as they are. */
async function onPath(c: Computer, dir: string): Promise<void> {
  const script = String.raw`
$dir = '${dir.replaceAll("'", "''")}'
$path = (Get-Item 'HKCU:\Environment').GetValue('Path', '', 'DoNotExpandEnvironmentNames')
$parts = @($path -split ';' | Where-Object { $_ })
if ($parts -notcontains $dir) {
  Set-ItemProperty 'HKCU:\Environment' -Name Path -Type ExpandString -Value (($parts + $dir) -join ';')
  # Setting any variable this way tells running programs that the environment changed.
  [Environment]::SetEnvironmentVariable('QUAYCITY_LAUNCHPAD', $null, 'User')
}`
  await c.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')])
}

/** An entry in the desktop's menu for an AppImage. */
function menuEntry(c: Computer, app: App, file: string): void {
  const dir = path.join(c.home, '.local', 'share', 'applications')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `quaycity-${app.id}.desktop`), `[Desktop Entry]\nType=Application\nName=${app.name}\nComment=${app.about}\nExec="${file}"\nTerminal=false\nCategories=Development;\n`)
}

/** Starts a desktop app, on its own: it stays open when Launchpad closes. */
export function openApp(file: string, args: string[] = []): void {
  spawn(file, args, { detached: true, stdio: 'ignore' }).unref()
}

/** Windows can hold a file that was just closed for a moment (a virus scanner): retry, never throw. */
function remove(file: string): void {
  try {
    fs.rmSync(file, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch {
    /* left in the temp folder */
  }
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((ok, fail) => {
    const options = { windowsHide: true, timeout: 10 * 60_000, maxBuffer: 64 * 1024 * 1024 }
    const done = (e: Error | null, out: string, err: string) => (e ? fail(new Error(err.trim() || e.message)) : ok(out))
    // Windows runs a .cmd through cmd; with /s it drops the outer quotes and keeps the inner ones.
    if (file.endsWith('.cmd')) execFile('cmd.exe', ['/d', '/s', '/c', `"${[file, ...args].map((a) => `"${a}"`).join(' ')}"`], { ...options, windowsVerbatimArguments: true }, done)
    else execFile(file, args, options, done)
  })
}
