/** 有序 Windows 客户端：窗口里就是线上的网页，另外给它几样网页做不到的事。 */
import { tr } from './i18n.ts';
import { app, BrowserWindow, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeImage, Notification, powerMonitor, screen, shell, Tray, type IpcMainInvokeEvent, type NativeImage } from 'electron';
import electronUpdater from 'electron-updater';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as collect from './collect.ts';
import { LanWindow } from './lanwin.ts';
import type { LocalFile } from '../shared/bridge.ts';

declare const __DESKTOP_VERSION__: string;
// 换地址只给开发和测试用；正式安装包不认这个变量。
const SITE = (!app.isPackaged && process.env.YOUXU_SITE) || 'https://pm.example.com', ORIGIN = new URL(SITE).origin;
const HOTKEY = 'Ctrl+Alt+F', ICON = path.join(import.meta.dirname, 'icon.png');
app.setAppUserModelId('app.youxu.client');
if (process.env.YOUXU_PROFILE && !app.isPackaged) app.setPath('userData', process.env.YOUXU_PROFILE);

let win: BrowserWindow | null = null, tray: Tray | null = null, quitting = false, hotkeyOk = false, lan: LanWindow | null = null;
let ready = '', asking = false, checking = false, checked = 0, big = false;

function show(link?: string): void {
  if (!win) return create(link);
  if (win.isMinimized()) win.restore();
  if (big) { big = false; win.maximize(); }
  win.show(); win.focus();
  if (link) void win.webContents.executeJavaScript(`location.pathname + location.search === ${JSON.stringify(link)} || (history.pushState(null, '', ${JSON.stringify(link)}), dispatchEvent(new PopStateEvent('popstate')))`).catch(() => {});
}
function open(what: 'assist' | 'shot'): void { const ready = !!win; show(what === 'assist' ? '/assist' : undefined); if (what === 'shot') { const go = () => win?.webContents.send('open', 'shot'); show('/assist'); setTimeout(go, ready ? 300 : 3000); } }

const boundsFile = () => path.join(app.getPath('userData'), 'window.json');
function create(link = '/', hidden = false): void {
  let b: { width: number; height: number; x?: number; y?: number; max?: boolean } = { width: 1320, height: 880 };
  try { const s = JSON.parse(readFileSync(boundsFile(), 'utf8')); if (screen.getAllDisplays().some((d) => s.x < d.workArea.x + d.workArea.width - 80 && s.x + s.width > d.workArea.x + 80 && s.y >= d.workArea.y - 10 && s.y < d.workArea.y + d.workArea.height - 80)) b = s; } catch { /* 第一次打开，用默认大小 */ }
  win = new BrowserWindow({ ...b, show: !hidden, minWidth: 420, minHeight: 560, title: tr('有序'), icon: ICON, backgroundColor: '#f5f5f6', autoHideMenuBar: true, webPreferences: { preload: path.join(import.meta.dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } });
  // 最大化会让窗口露出来，藏在托盘里时先记着，打开时再放大。
  if (b.max) { if (hidden) big = true; else win.maximize(); }
  const w = win, c = w.webContents;
  c.session.setPermissionRequestHandler((_c, p, done, d) => done(new URL(d.requestingUrl).origin === ORIGIN && ['clipboard-sanitized-write', 'fullscreen'].includes(p)));
  // 只在这个窗口里开自己的网站，别的链接交给浏览器。
  c.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  c.on('will-navigate', (e) => { if (new URL(e.url).origin !== ORIGIN) { e.preventDefault(); outside(e.url); } });
  c.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3) void w.loadFile(path.join(import.meta.dirname, 'offline.html')); });
  w.on('close', (e) => {
    try { writeFileSync(boundsFile(), JSON.stringify({ ...w.getNormalBounds(), max: big || w.isMaximized() })); } catch { /* 记不住大小不要紧 */ }
    if (!quitting) { e.preventDefault(); w.hide(); }
  });
  w.on('closed', () => { win = null; });
  void w.loadURL(SITE + link).catch(() => {});
}
function outside(url: string): void { if (/^https:\/\//.test(url) || new URL(url).origin === ORIGIN) void shell.openExternal(url); }

/* ---------- 截图 ---------- */
async function screenshot(): Promise<LocalFile | null> {
  const was = win?.isVisible(); win?.hide(); await new Promise((r) => setTimeout(r, 260));
  try {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
    const src = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size })), img = (src.find((x) => x.display_id === String(d.id)) ?? src[0])?.thumbnail;
    if (!img || img.isEmpty()) return null;
    const r = await region(d.bounds, img); if (!r) return null;
    const s = img.getSize(), k = s.width / d.bounds.width, cut = img.crop({ x: Math.round(r.x * k), y: Math.round(r.y * k), width: Math.max(1, Math.round(r.width * k)), height: Math.max(1, Math.round(r.height * k)) });
    const t = new Date(), p = (n: number) => String(n).padStart(2, '0');
    return { name: tr('截图-{0}{1}{2}.png', p(t.getHours()), p(t.getMinutes()), p(t.getSeconds())), mime: 'image/png', data: new Uint8Array(cut.toPNG()) };
  } finally { if (was) show(); }
}
function region(bounds: Electron.Rectangle, img: NativeImage): Promise<Electron.Rectangle | null> {
  return new Promise((ok) => {
    const o = new BrowserWindow({ ...bounds, frame: false, resizable: false, movable: false, skipTaskbar: true, alwaysOnTop: true, enableLargerThanScreen: true, show: false, backgroundColor: '#000', webPreferences: { preload: path.join(import.meta.dirname, 'region.cjs'), contextIsolation: true, sandbox: true } });
    let done = false; const end = (r: Electron.Rectangle | null) => { if (done) return; done = true; ipcMain.removeAllListeners('region'); if (!o.isDestroyed()) o.destroy(); ok(r); };
    ipcMain.on('region', (e, r) => { if (e.sender !== o.webContents) return; end(r && r.width > 4 && r.height > 4 ? r : null); });
    o.on('closed', () => end(null)); o.setAlwaysOnTop(true, 'screen-saver');
    void o.loadFile(path.join(import.meta.dirname, 'region.html')).then(() => { o.webContents.send('image', img.toDataURL()); o.setBounds(bounds); o.show(); o.focus(); });
  });
}

/* ---------- 给网页的接口 ---------- */
const handle = (name: string, fn: (...a: any[]) => unknown) => ipcMain.handle(name, (e: IpcMainInvokeEvent, ...a) => {
  // 只认自己网站的主页面，别的来源一概不理。
  if (!e.senderFrame || e.senderFrame !== win?.webContents.mainFrame || new URL(e.senderFrame.url).origin !== ORIGIN) throw new Error(tr('来源不对'));
  return fn(...a);
});
function api(): void {
  handle('info', () => ({ version: __DESKTOP_VERSION__, hotkey: 'Ctrl + Alt + F', hotkeyOk }));
  handle('pc', () => collect.pc()); handle('software', () => collect.software()); handle('log', () => collect.log()); handle('screenshot', () => screenshot());
  handle('lan', () => lan?.show());
  handle('notify', (title: string, link: string) => {
    if (win?.isFocused() || !Notification.isSupported()) return;
    const n = new Notification({ title: tr('有序'), body: String(title).slice(0, 200), icon: ICON }); n.on('click', () => show(/^\/[\w/?=&-]*$/.test(link) ? link : undefined)); n.show();
  });
}

function menu(): void {
  const at = app.getLoginItemSettings().openAtLogin;
  tray!.setContextMenu(Menu.buildFromTemplate([
    { label: tr('打开有序'), click: () => show() }, { label: tr('反馈问题'), accelerator: HOTKEY, registerAccelerator: false, click: () => open('assist') }, { label: tr('截图反馈'), click: () => open('shot') }, { label: tr('局域网传输'), click: () => lan?.show() }, { type: 'separator' },
    { label: tr('开机自动启动'), type: 'checkbox', checked: at, enabled: app.isPackaged, click: () => { app.setLoginItemSettings({ openAtLogin: !at, args: ['--hidden'] }); menu(); } },
    ready ? { label: tr('重启并更新到 {0}', ready), click: () => void restart(ready) } : { label: tr('版本 {0}', __DESKTOP_VERSION__), enabled: false }, { label: tr('退出'), click: () => { quitting = true; app.quit(); } },
  ]));
}
/** 从托盘菜单里点了更新。系统通知的点击事件不可靠，没人点也可能触发，所以更新的通知不接点击。 */
async function restart(version: string): Promise<void> {
  if (asking) return; asking = true;
  try {
    show(); const r = await dialog.showMessageBox(win!, { type: 'question', message: tr('现在重启，更新到 {0}？', version), detail: tr('不急的话先不管它，等你不用电脑时会自动装好。'), buttons: [tr('重启并更新'), tr('以后再说')], defaultId: 1, cancelId: 1, noLink: true });
    if (r.response === 0) { quitting = true; electronUpdater.autoUpdater.quitAndInstall(true, true); }
  } finally { asking = false; }
}
/** 客户端平时缩在托盘里不退出，光等退出会一直装不上：窗口都收着、没在传文件、也没有写到一半的内容，而且电脑 10 分钟没人动，就自己装好，再回到托盘。 */
const IDLE = 600, quietFile = () => path.join(app.getPath('userData'), 'quiet-update');
const idle = () => !asking && (!win?.isVisible() || win.isMinimized()) && !lan?.busy() && powerMonitor.getSystemIdleTime() >= IDLE;
async function quiet(): Promise<void> {
  if (!ready || !idle()) return;
  const typing = await win?.webContents.executeJavaScript(`[...document.querySelectorAll('textarea, main input:not([type=checkbox]):not([type=radio]):not([type=search])')].some((e) => e.value.trim()) || Object.keys(sessionStorage).some((k) => k.startsWith('assist-') && !/"msgs":\\[\\]/.test(sessionStorage.getItem(k)))`).catch(() => false);
  if (typing || !idle()) return;
  try { writeFileSync(quietFile(), win?.isMinimized() ? 'min' : 'tray'); } catch { /* 记不下来只是更新后窗口会露出来 */ }
  quitting = true; electronUpdater.autoUpdater.quitAndInstall(true, true);
}
/** 有新版就在后台下好，趁空闲或退出时装上；安装包要登录才能下，所以带上网页的登录状态。 */
async function update(): Promise<void> {
  if (!app.isPackaged || ready || checking) return; checking = true;
  try {
    const { autoUpdater: u } = electronUpdater, cookie = (await win?.webContents.session.cookies.get({ url: ORIGIN, name: 'pm_sid' }))?.[0];
    if (!cookie || Date.now() - checked < 10 * 60_000) return; checked = Date.now();
    u.setFeedURL({ provider: 'generic', url: `${ORIGIN}/download` }); u.requestHeaders = { cookie: `pm_sid=${cookie.value}` }; u.autoInstallOnAppQuit = true;
    u.removeAllListeners('update-downloaded').on('update-downloaded', (i) => { ready = i.version; menu(); new Notification({ title: tr('有序客户端 {0} 下载好了', i.version), body: tr('不用管它，等你不用电脑时自动装好。想现在更新，右键点右下角的有序图标。'), icon: ICON }).show(); });
    await (await u.checkForUpdates())?.downloadPromise;
  } catch (e) { console.error(tr('检查更新失败'), (e as Error).message); } finally { checking = false; }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => show());
  app.on('before-quit', () => { quitting = true; lan?.stop(); });
  app.on('window-all-closed', () => { /* 关窗口后留在托盘里收通知 */ });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null); api();
    // 自己更新完重新打开的，原来在哪就回到哪，不弹到眼前。
    let back = ''; try { back = readFileSync(quietFile(), 'utf8'); unlinkSync(quietFile()); } catch { /* 平常打开 */ }
    create('/', !!back || process.argv.includes('--hidden')); if (back === 'min') win!.minimize();
    tray = new Tray(existsSync(ICON) ? nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }) : nativeImage.createEmpty()); tray.setToolTip(tr('有序')); tray.on('click', () => show());
    try { hotkeyOk = globalShortcut.register(HOTKEY, () => open('assist')); } catch { hotkeyOk = false; }
    // 登录、退出登录时马上跟着变，平时每 5 分钟更新一次同事名单。
    lan = new LanWindow(ORIGIN, ICON); const ses = win!.webContents.session, sync = () => void lan!.sync(ses).catch((e) => console.error(tr('局域网'), e.message));
    let wait: NodeJS.Timeout | null = null; ses.cookies.on('changed', (_e, c) => { if (c.name === 'pm_sid') { if (wait) clearTimeout(wait); wait = setTimeout(() => { sync(); void update(); }, 800); } }); setTimeout(sync, 1500); setInterval(sync, 5 * 60_000);
    menu(); setTimeout(update, 20_000); setInterval(update, 3600_000); setInterval(quiet, 60_000);
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
