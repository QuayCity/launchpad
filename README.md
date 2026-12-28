# QuayCity Launchpad

**Install, update and open every QuayCity app from one window.**

![The window: the apps on the left, and LiftOff with its parts and release notes](docs/launchpad.png)

- **One list.** Every app, what you have of it, and whether there is something newer.
- **Every part.** The desktop app, the command line and the VS Code extension, each with its own button.
- **Release notes.** Choose an app and they are there, for every version. The versions newer than yours are marked.
- **Your choice of updates.** Tell me about updates (the default), update automatically, or check only when I ask.

Windows and Linux, x64. Everything is installed for you only, so it needs no administrator rights.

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
