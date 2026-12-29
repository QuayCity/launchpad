import { app, BrowserWindow, ipcMain, shell } from 'electron'
import * as path from 'node:path'
import { APPS, type PartKind } from './apps.ts'
import { openApp, thisComputer } from './computer.ts'
import { Launchpad, type Mode } from './launchpad.ts'

const EVERY = 6 * 60 * 60 * 1000
// The name in Windows' list of what it starts; the setup (installer.nsh) uses the same one.
// Run from the source there is no such setting, except in the tests, under a name of their own.
const STARTUP = process.platform !== 'win32' ? undefined : app.isPackaged ? 'QuayCity Launchpad' : process.env.LAUNCHPAD_STARTUP

if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start)

function start(): void {
  const win = new BrowserWindow({
    title: 'QuayCity Launchpad', width: 1040, height: 720, minWidth: 720, minHeight: 480, show: false,
    icon: path.join(import.meta.dirname, '..', 'ui', 'logos', 'quaycity.png'),
    webPreferences: { preload: path.join(import.meta.dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  win.removeMenu()
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  app.on('second-instance', () => {
    if (win.isMinimized()) win.restore()
    win.focus()
  })
  app.on('window-all-closed', () => app.quit())

  // Installed: the file that a newer version replaces. Run from the source it does not update itself.
  const image = process.env.APPIMAGE
  const file = app.isPackaged ? (process.platform === 'win32' ? process.execPath : image) : undefined
  const pad = new Launchpad({
    apps: APPS,
    // Tests point these somewhere else; an installed Launchpad does not look at them.
    api: (!app.isPackaged && process.env.LAUNCHPAD_API) || 'https://api.github.com',
    folder: (!app.isPackaged && process.env.LAUNCHPAD_FOLDER) || app.getPath('userData'),
    agent: `QuayCity-Launchpad/${app.getVersion()}`,
    computer: thisComputer(),
    onChange: (state) => {
      if (!win.isDestroyed()) win.webContents.send('state', state)
    },
    self: {
      version: app.getVersion(),
      ...(file && {
        file,
        restart: (fresh: string) => {
          // Windows: the setup runs silently, and starts the new version when it is done.
          if (process.platform === 'win32') openApp(fresh, ['/S', '--updated', '--force-run'])
          else app.relaunch({ execPath: fresh })
          app.quit()
        },
      }),
    },
  })

  ipcMain.handle('state', () => pad.state())
  ipcMain.handle('check', () => pad.check())
  ipcMain.handle('mode', (_e, mode: Mode) => pad.setMode(mode))
  // Windows keeps this one, not the settings file: Task Manager can change it too.
  ipcMain.handle('startup', (_e, on?: boolean) => {
    if (!STARTUP) return undefined
    if (typeof on === 'boolean') app.setLoginItemSettings({ openAtLogin: on, name: STARTUP })
    return app.getLoginItemSettings().executableWillLaunchAtLogin
  })
  ipcMain.handle('install', (_e, id: string, kind: PartKind) => pad.install(id, kind))
  ipcMain.handle('open', (_e, id: string) => {
    const program = pad.file(id)
    if (program) openApp(program)
  })
  ipcMain.handle('page', (_e, id: string, version: string) => {
    const url = pad.page(id, version)
    if (url) return shell.openExternal(url)
  })

  void win.loadFile(path.join(import.meta.dirname, '..', 'ui', 'index.html'))
  void pad.check(pad.state().mode !== 'off')
  setInterval(() => {
    if (pad.state().mode !== 'off') void pad.check()
  }, EVERY)
}
