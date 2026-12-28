import { contextBridge, ipcRenderer } from 'electron'
import type { State } from './launchpad.ts'

const pad = {
  state: (): Promise<State> => ipcRenderer.invoke('state'),
  onState: (cb: (state: State) => void) => void ipcRenderer.on('state', (_e, state: State) => cb(state)),
  check: (): Promise<void> => ipcRenderer.invoke('check'),
  setMode: (mode: string): Promise<State> => ipcRenderer.invoke('mode', mode),
  install: (id: string, kind: string): Promise<void> => ipcRenderer.invoke('install', id, kind),
  open: (id: string): Promise<void> => ipcRenderer.invoke('open', id),
  page: (id: string, version: string): Promise<void> => ipcRenderer.invoke('page', id, version),
}
export type Bridge = typeof pad
contextBridge.exposeInMainWorld('pad', pad)
