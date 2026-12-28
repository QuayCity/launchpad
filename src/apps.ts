// Every app Launchpad knows. A new app is an entry here and a logo in ui/logos.
//
// The files of a release are found by name, so an app has to name them as the others do:
//   app        <file>-Setup-<version>.exe (electron-builder's NSIS setup, per user) and
//              <file>-<version>-x86_64.AppImage
//   cli        <program>-win-x64.exe and <program>-linux-x64; `<program> --version` prints
//              "<program> <version>"
//   extension  <program>-vscode-win32-x64.vsix and <program>-vscode-linux-x64.vsix

export type PartKind = 'app' | 'cli' | 'extension'
export type App = {
  id: string
  name: string
  about: string
  /** on GitHub: owner/name */
  repo: string
  /** a file in ui/logos */
  logo?: string
  /** the desktop app: its product name, and what its files start with */
  app?: { product: string; file: string }
  /** the command-line program */
  cli?: string
  /** the VS Code extension: publisher.name */
  extension?: string
}

export const LAUNCHPAD = 'launchpad'

export const APPS: App[] = [
  {
    id: 'liftoff', name: 'LiftOff', repo: 'QuayCity/liftoff', logo: 'liftoff.svg',
    about: 'Plain-SQL database migrations, written from your dev database',
    app: { product: 'LiftOff', file: 'LiftOff' }, cli: 'liftoff', extension: 'liftoff.liftoff',
  },
  {
    id: 'stagetwo', name: 'StageTwo', repo: 'QuayCity/stagetwo', logo: 'stagetwo.svg',
    about: 'Move your pipelines off Jenkins and TeamCity',
    app: { product: 'StageTwo', file: 'StageTwo' }, cli: 'stagetwo',
  },
  {
    id: 'falsecolor', name: 'FalseColor', repo: 'QuayCity/falsecolor', logo: 'falsecolor.svg',
    about: 'A small, safe test database from a production one',
    cli: 'falsecolor',
  },
  {
    id: LAUNCHPAD, name: 'QuayCity Launchpad', repo: 'QuayCity/launchpad', logo: 'quaycity.png',
    about: 'This window: install, update and open every QuayCity app',
    app: { product: 'QuayCity Launchpad', file: 'QuayCity-Launchpad' },
  },
]

/** The file of a release that installs a part on this kind of computer. */
export function fileName(app: App, kind: PartKind, version: string, win: boolean): string {
  if (kind === 'app') return win ? `${app.app!.file}-Setup-${version}.exe` : `${app.app!.file}-${version}-x86_64.AppImage`
  if (kind === 'cli') return win ? `${app.cli}-win-x64.exe` : `${app.cli}-linux-x64`
  return `${app.cli ?? app.id}-vscode-${win ? 'win32' : 'linux'}-x64.vsix`
}
