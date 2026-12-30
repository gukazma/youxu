import { contextBridge, ipcRenderer, webUtils } from 'electron';

const ask = async (name: string, ...a: unknown[]) => { const r = await ipcRenderer.invoke(`lan:${name}`, ...a); if (!r.ok) throw new Error(r.error); return r.value; };
contextBridge.exposeInMainWorld('lan', {
  ask, dropped: (to: string, files: File[]) => ask('send', to, files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
  on: (name: 'state' | 'pick', fn: (v: any) => void) => { ipcRenderer.on(name, (_e, v) => fn(v)); },
});
