import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge } from '../shared/bridge.ts';

const ask = (name: string) => (...a: unknown[]) => ipcRenderer.invoke(name, ...a);
const bridge = {
  ...Object.fromEntries(['info', 'pc', 'software', 'projects', 'pickProject', 'project', 'log', 'screenshot', 'notify', 'lan'].map((n) => [n, ask(n)])),
  onOpen: (fn: (what: any) => void) => { const h = (_e: unknown, what: unknown) => fn(what); ipcRenderer.on('open', h); return () => ipcRenderer.off('open', h); },
} as unknown as Bridge;
contextBridge.exposeInMainWorld('youxu', bridge);
