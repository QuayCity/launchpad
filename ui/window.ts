// The window: the apps on the left; on the right the chosen one, its parts and its release notes.
// Everything is drawn again from the state after each change. Text from GitHub is only ever text.

import type { AppState, Mode, Note, Part, State } from '../src/launchpad.ts'
import type { Bridge } from '../src/preload.ts'

const pad = (window as unknown as { pad: Bridge }).pad
const root = document.getElementById('root')!
let state: State
let chosen = ''
let startup: boolean | undefined

type Props = Record<string, string | boolean | (() => void) | undefined>
function h(tag: string, props: Props = {}, ...children: (Node | string | false | undefined)[]): HTMLElement {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k, v)
    else if (v === true) el.setAttribute(k, '')
    else if (v) el.setAttribute(k, v)
  }
  el.append(...children.filter((c) => c !== false && c !== undefined))
  return el
}

const MODES: [Mode, string][] = [['notify', 'Tell me about updates'], ['auto', 'Update automatically'], ['off', 'Check only when I ask']]
const KINDS = { app: 'Desktop app', cli: 'Command line', extension: 'VS Code extension' }
const updates = (a: AppState) => a.parts.filter((p) => p.version && p.latest && p.state !== 'working')

function draw(): void {
  const focused = document.activeElement?.getAttribute('data-key')
  const [side, main] = [root.querySelector('nav')?.scrollTop ?? 0, root.querySelector('main')?.scrollTop ?? 0]
  const app = state.apps.find((a) => a.id === chosen) ?? state.apps[0]
  const all = state.apps.flatMap((a) => updates(a).map((p) => [a, p] as const))
  root.replaceChildren(
    h('header', {},
      h('h1', {}, 'QuayCity Launchpad'),
      all.length > 0 && h('button', { class: 'primary', 'data-key': 'all', click: () => { for (const [a, p] of all) void pad.install(a.id, p.kind) } }, all.length === 1 ? 'Install 1 update' : `Install ${all.length} updates`),
      h('button', { 'data-key': 'check', disabled: state.checking, click: () => void pad.check() }, state.checking ? 'Checking…' : 'Check now'),
      modes(),
      startup !== undefined && startWithWindows(),
    ),
    h('nav', { 'aria-label': 'Apps' }, ...state.apps.map((a) => {
      const [text, update] = summary(a)
      return h('button', { 'data-key': `app ${a.id}`, 'aria-current': a.id === app.id ? 'true' : undefined, click: () => { chosen = a.id; draw(); root.querySelector('main')!.scrollTop = 0 } },
        logo(a), h('span', {}, a.name, h('small', { class: update ? 'update' : undefined }, text)))
    })),
    h('main', {}, ...details(app)),
  )
  root.querySelector('nav')!.scrollTop = side
  root.querySelector('main')!.scrollTop = main
  if (focused) root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus()
}

function modes(): HTMLElement {
  const select = h('select', { 'aria-label': 'Updates', 'data-key': 'mode' }, ...MODES.map(([m, text]) => h('option', { value: m, selected: m === state.mode }, text))) as HTMLSelectElement
  select.addEventListener('change', () => void pad.setMode(select.value))
  return select
}

function startWithWindows(): HTMLElement {
  const box = h('input', { type: 'checkbox', 'data-key': 'startup', checked: startup }) as HTMLInputElement
  box.addEventListener('change', () => void pad.startup(box.checked).then((on) => { startup = on; draw() }))
  return h('label', {}, box, 'Start with Windows')
}

function logo(a: AppState, big = ''): HTMLElement {
  return a.logo ? h('img', { class: `logo ${big}`, src: `logos/${a.logo}`, alt: ' ' }) : h('span', { class: `logo ${big}`, 'aria-hidden': 'true' }, a.name[0])
}

/** One line for the list, and whether it is about an update. */
function summary(a: AppState): [string, boolean] {
  if (a.parts.some((p) => p.state === 'working')) return ['Installing…', false]
  if (updates(a).length) return [`${a.latest} is available`, true]
  const version = a.parts.find((p) => p.version)?.version
  if (version) return [`Installed: ${version}`, false]
  if (a.error) return ['Could not check', false]
  if (!state.checked) return [state.checking ? 'Checking…' : 'Not checked', false]
  return [a.latest ? 'Not installed' : 'No public release yet', false]
}

function details(a: AppState): (HTMLElement | false)[] {
  const parts = a.parts.filter((p) => p.version || p.latest)
  return [
    h('div', { class: 'title' }, logo(a, 'big'), h('div', {}, h('h2', {}, a.name), h('p', { class: 'muted' }, a.about))),
    !!a.error && h('p', { class: 'message error', role: 'alert' }, a.error),
    parts.length > 0 && h('section', { class: 'parts', 'aria-label': 'Parts' }, ...parts.map((p) => part(a, p))),
    state.checked && !a.error && !a.latest && h('p', { class: 'message muted' }, 'There is no public release yet. It appears here when there is one.'),
    a.notes.length > 0 && h('h3', {}, 'Release notes'),
    ...a.notes.map((n) => note(a, n)),
  ]
}

function part(a: AppState, p: Part): HTMLElement {
  const name = KINDS[p.kind]
  const working = p.state === 'working'
  const status = working ? (p.percent! < 100 ? `Downloading ${p.latest}: ${p.percent}%` : `Installing ${p.latest}`)
    : p.bundled ? `${p.version}, comes with the desktop app`
    : !p.version ? 'Not installed'
    : p.latest ? `${p.version} installed, ${p.latest} is available`
    : p.state === 'done' ? `${p.version} installed${p.kind === 'extension' ? '. Reload open VS Code windows to use it.' : p.kind === 'cli' ? '. Open a new terminal to use it.' : ''}`
    : `${p.version} installed`
  return h('div', { class: 'part', role: 'group', 'aria-label': name },
    h('div', {}, h('strong', {}, name), h('div', { class: p.state === 'done' ? 'good' : 'muted', role: 'status' }, status)),
    h('div', { class: 'actions' },
      p.kind === 'app' && !!p.version && a.id !== 'launchpad' && h('button', { 'data-key': `open ${a.id}`, disabled: working, click: () => void pad.open(a.id) }, 'Open'),
      !!p.latest && h('button', { class: 'primary', 'data-key': `install ${a.id} ${p.kind}`, disabled: working, click: () => void pad.install(a.id, p.kind) },
        working ? 'Busy…' : p.state === 'failed' ? 'Try again' : !p.version ? 'Install' : a.id === 'launchpad' ? 'Update and restart' : 'Update'),
    ),
    !!p.message && h('p', { class: 'error', role: 'alert' }, p.message),
  )
}

function note(a: AppState, n: Note): HTMLElement {
  const installed = a.parts.filter((p) => p.version).map((p) => p.version!)
  const isNew = updates(a).length > 0 && installed.every((v) => v.localeCompare(n.version, 'en', { numeric: true }) < 0)
  return h('article', { class: 'note', 'aria-label': `Version ${n.version}` },
    h('header', {},
      h('h4', {}, n.version), h('span', { class: 'muted' }, n.date),
      isNew && h('span', { class: 'tag' }, 'New for you'), installed.includes(n.version) && h('span', { class: 'tag' }, 'Installed'),
      h('button', { class: 'link', 'data-key': `page ${n.version}`, 'aria-label': `${n.version} on GitHub`, click: () => void pad.page(a.id, n.version) }, 'On GitHub')),
    ...markdown(n.text))
}

/** The little Markdown that release notes use: headings, list items, bold, code, and links as their text. */
function markdown(text: string): HTMLElement[] {
  const out: HTMLElement[] = []
  let list: HTMLElement | undefined
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const item = /^[-*] +(.+)/.exec(line)
    if (item) {
      if (!list) out.push((list = h('ul')))
      list.append(h('li', {}, ...inline(item[1])))
      continue
    }
    list = undefined
    const heading = /^#+ +(.+)/.exec(line)
    if (heading) out.push(h('h5', {}, ...inline(heading[1])))
    else if (line && !/^<!--.*-->$/.test(line)) out.push(h('p', {}, ...inline(line)))
  }
  return out.length ? out : [h('p', { class: 'muted' }, 'No notes for this release.')]
}

function inline(text: string): (Node | string)[] {
  return text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').split(/(\*\*.+?\*\*|`[^`]+`)/).map((s) =>
    /^\*\*.+\*\*$/.test(s) ? h('strong', {}, s.slice(2, -2)) : /^`.+`$/.test(s) ? h('code', {}, s.slice(1, -1)) : s)
}

pad.onState((s) => { state = s; draw() })
void Promise.all([pad.state(), pad.startup()]).then(([s, on]) => { state = s; startup = on; draw() })
