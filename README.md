# QuayCity Launchpad

**Install, update and open every QuayCity app from one window.**

![The window: the apps on the left, and LiftOff with its parts and release notes](docs/launchpad.png)

- **One list.** Every app, what you have of it, and whether there is something newer.
- **Every part.** The desktop app, the command line and the VS Code extension, each with its own button.
- **Release notes.** Choose an app and they are there, for every version. The versions newer than yours are marked.
- **Your choice of updates.** Tell me about updates (the default), update automatically, or check only when I ask.
- **Start with Windows.** Off unless you turn it on, in the setup or in the window.

Windows and Linux, x64. Everything is installed for you only, so it needs no administrator rights.

### On a Mac

There is no Launchpad for macOS for now, and no desktop version of the other apps either: a Mac blocks
an app that Apple has not signed. These parts do work on a Mac with Apple silicon. Download them from
the latest release of the app, and look there for newer versions:

| app | command line | VS Code extension |
| --- | --- | --- |
| [LiftOff](https://github.com/QuayCity/liftoff/releases/latest) | `liftoff-macos-arm64` | `liftoff-vscode-darwin-arm64.vsix` |
| [StageTwo](https://github.com/QuayCity/stagetwo/releases/latest) | `stagetwo-macos-arm64` | none |

For the command line, in the folder with the download:

```
chmod +x liftoff-macos-arm64
xattr -d com.apple.quarantine liftoff-macos-arm64
sudo mkdir -p /usr/local/bin
sudo mv liftoff-macos-arm64 /usr/local/bin/liftoff
```

The second line lets the Mac run a program that Apple has not signed; it is not needed (and gives an
error) when you downloaded the file with `curl` or `gh`. For the extension:
`code --install-extension liftoff-vscode-darwin-arm64.vsix`.

## How it works

Launchpad reads the releases of each app from its GitHub repository and installs the files published
there. Every file is checked against the SHA-256 that GitHub publishes before it is used. A program
that is running is not replaced on Windows, and when something fails the version you had stays.

| part | Windows | Linux |
| --- | --- | --- |
| Desktop app | its own setup, run silently | the AppImage, in `~/Applications`, with a menu entry |
| Command line | `%LOCALAPPDATA%\Programs\QuayCity\bin`, added to your PATH | `~/.local/bin` |
| VS Code extension | through VS Code's own command line | the same |

An app or program you installed yourself is found too, and updated where it is.
The command line that comes with a desktop app is updated with that app.

Launchpad connects to GitHub only: `api.github.com` for the releases and GitHub's download servers
for the files. Nothing about you or your computer is sent. To remove an app, use
**Settings > Apps** on Windows; on Linux, delete the file.

## Adding an app

Add an entry to [src/apps.ts](src/apps.ts) and a logo to `ui/logos`. The top of that file says how
the files of a release have to be named. An app without a public release shows as such, and appears
by itself once there is one.

## Working on it

```
npm ci
npm start              # build and open the window
npm run check          # types
npm test               # the logic, against a stand-in for GitHub and the computer
npm run test:window    # the real window
npm run dist           # the installer, in release/
```

`test/real.ts` installs LiftOff for real; it runs on the build servers only.

MIT licence.
