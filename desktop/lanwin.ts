/** 局域网窗口：界面和名单都在本机，断了外网也能用。 */
import { tr } from './i18n.ts';
import { app, BrowserWindow, dialog, ipcMain, Notification, safeStorage, shell, type IpcMainInvokeEvent, type Session } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expand, Lan, newKey, type Device, type Offer } from './lan.ts';

export interface Item { id: string; peer: string; user_id: number; name: string; mine: boolean; at: number; text?: string; file?: { title: string; count: number; total: number; done: number; state: 'ask' | 'going' | 'ok' | 'bad'; note: string; saved: string[] } }
interface Store { id: string; priv: string; pub: string; me: { user_id: number; name: string } | null; devices: Device[]; dir: string; log: Item[] }
const FILE = () => path.join(app.getPath('userData'), 'lan.json');

export class LanWindow {
  private s: Store; private lan: Lan | null = null; private win: BrowserWindow | null = null; private origin: string; private icon: string; private error = ''; private dirty: NodeJS.Timeout | null = null;
  constructor(origin: string, icon: string) {
    this.origin = origin; this.icon = icon;
    let old: Partial<Store> = {}; try { old = JSON.parse(readFileSync(FILE(), 'utf8')); } catch { /* 第一次用 */ }
    if (!old.id || !old.priv || !old.pub || !this.open(old.priv)) { const k = newKey(); old = { ...old, id: randomUUID(), priv: this.seal(k.priv), pub: k.pub, me: null, devices: [] }; }
    this.s = { me: null, devices: [], dir: path.join(app.getPath('downloads'), tr('有序收到的文件')), log: [], ...old } as Store;
    // 上次没传完的，重开后都算断了。
    for (const i of this.s.log) if (i.file && ['ask', 'going'].includes(i.file.state)) i.file = { ...i.file, state: 'bad', note: tr('客户端关掉了，没传完') };
    this.api();
  }
  /** 私钥用 Windows 自带的加密存，换个 Windows 账号就解不开。 */
  private seal(p: string) { return safeStorage.isEncryptionAvailable() ? `e:${safeStorage.encryptString(p).toString('base64')}` : `p:${p}`; }
  private open(p: string): string { try { return p.startsWith('e:') ? safeStorage.decryptString(Buffer.from(p.slice(2), 'base64')) : p.slice(2); } catch { return ''; } }
  private save(): void { if (this.dirty) return; this.dirty = setTimeout(() => { this.dirty = null; this.flush(); }, 500); }
  flush(): void { this.s.log = this.s.log.slice(-3000); try { writeFileSync(`${FILE()}.new`, JSON.stringify(this.s)); renameSync(`${FILE()}.new`, FILE()); } catch (e) { console.error(tr('局域网记录没存下来'), (e as Error).message); } }

  /** 登录后登记本机公钥，取回同事的名单。连不上服务器就用上次的名单。 */
  private session: Session | null = null; private asked = 0;
  async sync(session: Session): Promise<void> {
    this.session = session;
    const signed = (await session.cookies.get({ url: this.origin, name: 'pm_sid' })).length > 0;
    if (!signed) return this.leave();
    try {
      const boot: any = await (await session.fetch(`${this.origin}/api/boot`, { credentials: 'include' })).json();
      if (!boot.me) return this.leave();
      const r = await session.fetch(`${this.origin}/api/lan/devices`, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: this.s.id, pub: this.s.pub }) }); if (!r.ok) throw new Error(tr('登记没成功（{0}）', r.status));
      const list = (await (await session.fetch(`${this.origin}/api/lan/devices`, { credentials: 'include' })).json()) as Device[]; if (!Array.isArray(list)) throw new Error(tr('名单不对'));
      const more = list.length !== this.s.devices.length; this.s.me = { user_id: boot.me.id, name: boot.me.name }; this.s.devices = list; this.save(); if (more) this.lan?.refresh();
    } catch (e) { console.error(tr('局域网名单没更新'), (e as Error).message); }
    if (this.s.me) await this.start(); this.push();
  }
  /** 退出登录后就不再在局域网里露面。聊天记录留在本机，换人登录看不到别人的。 */
  private leave(): void { this.lan?.stop(); this.lan = null; if (this.s.me) { this.s.me = null; this.s.devices = []; this.save(); } this.push(); }
  private async start(): Promise<void> {
    if (this.lan) return;
    const l = new Lan({ id: this.s.id, priv: this.open(this.s.priv), devices: () => this.s.devices, dir: () => this.s.dir });
    // 局域网里可能有不是同事的客户端，一直不认识也别一直去问。
    l.on('unknown', () => { if (Date.now() - this.asked < 15_000 || !this.session) return; this.asked = Date.now(); void this.sync(this.session); });
    l.on('peers', () => this.push()); l.on('refused', (m) => console.error(tr('局域网：拒绝了一个连接'), m));
    l.on('message', (from: Device, text: string, at: number) => { this.add({ id: randomUUID(), peer: from.id, user_id: from.user_id, name: from.name, mine: false, at, text }); this.tell(tr('{0}：{1}', from.name, text.slice(0, 100)), from.id); });
    l.on('offer', (o: Offer) => { this.add({ id: o.id, peer: o.from.id, user_id: o.from.user_id, name: o.from.name, mine: false, at: Date.now(), file: { title: titleOf(o.entries.map((e) => e.path)), count: o.entries.length, total: o.total, done: 0, state: 'ask', note: '', saved: [] } }); this.tell(tr('{0} 要传给你 {1}', o.from.name, titleOf(o.entries.map((e) => e.path))), o.from.id); });
    l.on('progress', (p: { id: string; done: number }) => this.patch(p.id, { done: p.done, state: 'going' }, false));
    l.on('done', (d: { id: string; ok: boolean; files: string[]; error: string }) => { const i = this.s.log.find((x) => x.id === d.id); this.patch(d.id, { state: d.ok ? 'ok' : 'bad', note: d.error, saved: d.files, ...(d.ok && i?.file ? { done: i.file.total } : {}) }); if (d.ok && i && !i.mine) this.tell(tr('{0} 传来的文件收好了', i.name), i.peer); });
    try { await l.start(); this.lan = l; this.error = ''; } catch (e) { this.error = tr('局域网功能没开起来：{0}', (e as Error).message); }
  }
  stop(): void { this.lan?.stop(); this.lan = null; if (this.dirty) clearTimeout(this.dirty); this.flush(); }

  /** 窗口开着，或者有文件在传、在等人接收。这时候不能自动更新。 */
  busy(): boolean { return !!this.win?.isVisible() || (!!this.lan && this.s.log.some((i) => i.file && ['ask', 'going'].includes(i.file.state))); }

  private mineLog = () => this.s.log.filter((i) => (i as any).owner === this.s.me?.user_id);
  private add(i: Item): void { this.s.log.push({ ...i, owner: this.s.me?.user_id } as Item); this.save(); this.push(); }
  private patch(id: string, f: Partial<NonNullable<Item['file']>>, keep = true): void { const i = this.s.log.find((x) => x.id === id); if (!i?.file) return; i.file = { ...i.file, ...f }; if (keep) this.save(); this.push(); }
  private state() {
    const on = this.lan?.list() ?? [], log = this.mineLog(), names = new Map(this.s.devices.map((d) => [d.id, d]));
    const old = [...new Set(log.map((i) => i.peer))].filter((id) => !on.some((p) => p.id === id)).map((id) => { const d = names.get(id), i = log.findLast((x) => x.peer === id)!; return { id, name: d?.name ?? i.name, user_id: i.user_id, pc: '', online: false }; });
    return { me: this.s.me, error: this.error, dir: this.s.dir, peers: [...on.map((p) => ({ id: p.id, name: p.user_id === this.s.me?.user_id ? tr('{0}（我的另一台）', p.name) : p.name, user_id: p.user_id, pc: p.pc, online: true })), ...old], log };
  }
  private last = 0; private later: NodeJS.Timeout | null = null;
  private push(): void { if (!this.win || this.later) return; this.later = setTimeout(() => { this.later = null; this.last = Date.now(); this.win?.webContents.send('state', this.state()); }, Math.max(0, 100 - (Date.now() - this.last))); }
  private tell(body: string, peer: string): void { if (this.win?.isFocused() || !Notification.isSupported()) return; const n = new Notification({ title: tr('有序 · 局域网'), body, icon: this.icon }); n.on('click', () => { this.show(); this.win?.webContents.send('pick', peer); }); n.show(); }

  show(): void {
    if (this.win) { if (this.win.isMinimized()) this.win.restore(); this.win.show(); this.win.focus(); return; }
    const w = this.win = new BrowserWindow({ width: 900, height: 640, minWidth: 560, minHeight: 420, title: tr('局域网传输'), icon: this.icon, autoHideMenuBar: true, backgroundColor: '#f5f5f6', webPreferences: { preload: path.join(import.meta.dirname, 'lanpre.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.on('closed', () => { this.win = null; }); void w.loadFile(path.join(import.meta.dirname, 'lan.html'));
  }
  private api(): void {
    const on = (name: string, fn: (...a: any[]) => unknown) => ipcMain.handle(`lan:${name}`, async (e: IpcMainInvokeEvent, ...a) => { if (e.sender !== this.win?.webContents) throw new Error(tr('来源不对')); try { return { ok: true, value: await fn(...a) }; } catch (x) { return { ok: false, error: (x as Error).message }; } });
    const need = () => this.lan ?? (() => { throw new Error(tr('先在有序里登录')); })(), who = (id: string) => this.s.devices.find((d) => d.id === id);
    on('state', () => this.state()); on('retry', () => this.start());
    on('text', async (to: string, text: string) => { if (!text.trim()) return; await need().text(to, text.trim()); const d = who(to)!; this.add({ id: randomUUID(), peer: to, user_id: d.user_id, name: d.name, mine: true, at: Date.now(), text: text.trim() }); });
    const send = async (to: string, files: string[]) => { const d = who(to)!, l = await expand(files), id = await need().send(to, files); this.add({ id, peer: to, user_id: d.user_id, name: d.name, mine: true, at: Date.now(), file: { title: titleOf(l.map((x) => x.path)), count: l.length, total: l.reduce((n, x) => n + x.size, 0), done: 0, state: 'ask', note: '', saved: [] } }); };
    on('send', send); on('choose', async (to: string, folder: boolean) => { const r = await dialog.showOpenDialog(this.win!, { title: folder ? tr('选文件夹') : tr('选文件'), properties: folder ? ['openDirectory', 'multiSelections'] : ['openFile', 'multiSelections'] }); if (r.filePaths.length) await send(to, r.filePaths); });
    on('answer', (id: string, ok: boolean) => need().answer(id, ok)); on('cancel', (id: string) => need().cancel(id));
    // 只在资源管理器里指出来，不直接打开别人传来的文件。
    on('reveal', (id: string) => { const f = this.mineLog().find((x) => x.id === id)?.file?.saved.find((x) => existsSync(x)); if (!f) throw new Error(tr('文件已经不在原来的位置了')); shell.showItemInFolder(f); });
    on('dir', async () => { const r = await dialog.showOpenDialog(this.win!, { title: tr('收到的文件存在哪'), defaultPath: this.s.dir, properties: ['openDirectory', 'createDirectory'] }); if (r.filePaths[0]) { this.s.dir = r.filePaths[0]; this.save(); this.push(); } });
    on('clear', (peer: string) => { this.s.log = this.s.log.filter((i) => !(i.peer === peer && (i as any).owner === this.s.me?.user_id && !['ask', 'going'].includes(i.file?.state ?? ''))); this.save(); this.push(); });
  }
}
const titleOf = (paths: string[]): string => { const top = [...new Set(paths.map((p) => p.split(/[\\/]/)[0]))]; return top.length > 1 ? tr('{0} 等 {1} 项', top[0], top.length) : top[0] ?? ''; };
