// A stand-in for GitHub (a local server) and for a computer (folders, and answers to the programs
// the launchpad runs), so the tests change nothing on the real one.
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import * as path from 'node:path'
import type { Computer } from '../src/computer.ts'

const win = process.platform === 'win32'
/** The right first bytes, then the version it reports. */
const program = (version: string) => Buffer.from(`${win ? 'MZ' : '\x7fELF'}demo ${version}`, 'latin1')

/** QuayCity/demo has 0.1.0 and 0.2.0, a draft and a preview; any other repository is not there. */
export async function fakeGitHub(digest?: string) {
  let downloads = 0
  const files: Record<string, Buffer> = {}
  for (const n of ['Demo-Setup-0.2.0.exe', 'Demo-0.2.0-x86_64.AppImage', 'demo-win-x64.exe', 'demo-linux-x64']) files[n] = program('0.2.0')
  for (const n of ['demo-vscode-win32-x64.vsix', 'demo-vscode-linux-x64.vsix']) files[n] = Buffer.from('extension 0.2.0')
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    if (req.url?.startsWith('/repos/QuayCity/demo/releases')) {
      const assets = Object.entries(files).map(([name, b]) => ({ name, size: b.length, browser_download_url: `${base}/file/${name}`, digest: `sha256:${digest ?? createHash('sha256').update(b).digest('hex')}` }))
      const release = (v: string, body: string, more = {}) => ({ tag_name: `v${v}`, html_url: `https://github.com/QuayCity/demo/releases/tag/v${v}`, published_at: '2026-12-01T10:00:00Z', body, assets, ...more })
      res.end(JSON.stringify([release('0.1.0', '- First'), release('0.4.0', 'draft', { draft: true }), release('0.3.0', 'preview', { prerelease: true }), release('0.2.0', "### New\n\n- Second\n\n## What's Changed\n* A pull request")]))
    } else if (req.url?.startsWith('/file/')) {
      downloads++
      res.end(files[req.url.slice(6)])
    } else res.writeHead(404).end()
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, downloads: () => downloads, close: () => { server.close(); server.closeAllConnections() } }
}

export function fakeComputer(dir: string, o: { win: boolean; app?: string; cli?: string; extension?: string; bundled?: boolean; code?: boolean }) {
  const local = path.join(dir, 'local')
  const bin = path.join(dir, 'tools', 'bin')
  const exe = path.join(dir, 'Demo', 'Demo.exe')
  const image = path.join(dir, 'Applications', 'Demo.AppImage')
  const code = o.win ? path.join(local, 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd') : path.join(bin, 'code')
  const write = (file: string, content: string | Buffer) => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content, { mode: 0o755 })
  }
  fs.mkdirSync(bin, { recursive: true })
  if (o.app) write(o.win ? exe : image, program(o.app))
  if (o.cli) write(path.join(bin, o.win ? 'demo.exe' : 'demo'), program(o.cli))
  if (o.bundled) write(path.join(dir, 'tools', 'app.asar'), '')
  if (o.code !== false) write(code, '')
  let extension = o.extension
  let pathChanged = false
  const read = (file: string) => fs.readFileSync(file, 'latin1').replace(/^(MZ|\x7fELF)/, '')
  const versionOf = (file: string) => read(file).split(' ')[1]

  const computer: Computer = {
    win: o.win, home: dir, env: { PATH: ['', '.', bin].join(path.delimiter), LOCALAPPDATA: local },
    run: async (file, args) => {
      if (file === 'reg.exe') return fs.existsSync(exe) ? `\r\nHKEY_CURRENT_USER\\Software\\X\\1\r\n    DisplayName    REG_SZ    Demo ${versionOf(exe)}\r\n    DisplayIcon    REG_SZ    ${exe},0\r\n    DisplayVersion    REG_SZ    ${versionOf(exe)}\r\n\r\n` : ''
      if (file === 'powershell.exe') return (pathChanged = true), ''
      if (file === 'sh') { // --appimage-extract
        write(path.join(args[3], 'squashfs-root', 'demo.desktop'), `[Desktop Entry]\nX-AppImage-Version=${versionOf(args[4])}\n`)
        return ''
      }
      if (file === code) {
        if (args[0] === '--install-extension') return (extension = versionOf(args[1])), ''
        return `ms-python.python@1.0.0\n${extension ? `quay.demo@${extension}\n` : ''}`
      }
      if (args[0] === '/S') return write(exe, fs.readFileSync(file)), ''
      return read(file)
    },
  }
  const leftovers = () => (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.includes('.new'))
  return { computer, leftovers, pathChanged: () => pathChanged }
}
