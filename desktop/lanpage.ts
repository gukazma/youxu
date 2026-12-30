/** 局域网窗口的界面。所有文字都用 textContent 写进去，别人发来的内容不会被当成网页执行。 */
import { tr } from './i18n.ts';
import type { Item } from './lanwin.ts';
interface Peer { id: string; name: string; user_id: number; pc: string; online: boolean }
interface State { me: { name: string } | null; error: string; dir: string; peers: Peer[]; log: Item[] }
const lan = (window as any).lan as { ask(n: string, ...a: unknown[]): Promise<any>; dropped(to: string, f: File[]): Promise<void>; on(n: string, fn: (v: any) => void): void };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T, el = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
let s: State | null = null, cur = '', seen: Record<string, number> = {}, speed: Record<string, { at: number; done: number; v: number }> = {};
try { seen = JSON.parse(localStorage.getItem('seen') ?? '{}'); } catch { /* 当都没看过 */ }
const say = (m: string) => { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout((say as any).t); (say as any).t = setTimeout(() => { t.hidden = true; }, 5000); };
const go = (p: Promise<unknown>) => p.catch((e) => say((e as Error).message));
const button = (text: string, fn: () => void, main = false) => { const b = el('button', main ? 'main' : '', text) as HTMLButtonElement; b.onclick = fn; return b; };

/** 传文件时每秒重画十次。没变的部分原样留着，不然鼠标按下到松开之间按钮被换掉，点了就没反应，选中的文字也会丢。 */
let kept = new Map<string, { sig: string; node: HTMLElement }>(), used = new Map<string, { sig: string; node: HTMLElement }>();
const keep = (id: string, sig: unknown[], make: () => HTMLElement): HTMLElement => { const k = JSON.stringify(sig), o = kept.get(id), x = o?.sig === k ? o : { sig: k, node: make() }; used.set(id, x); return x.node; };
const fill = (box: HTMLElement, l: HTMLElement[]) => { const want = new Set<Element>(l); for (const c of [...box.children]) if (!want.has(c)) c.remove(); l.forEach((n, i) => { if (box.children[i] !== n) box.insertBefore(n, box.children[i] ?? null); }); };

function draw(): void { used = new Map(); paint(); kept = used; }
function paint(): void {
  if (!s) return;
  if (!s.peers.some((p) => p.id === cur)) cur = s.peers.find((p) => p.online)?.id ?? s.peers[0]?.id ?? '';
  if (cur && document.hasFocus()) { seen[cur] = Date.now(); localStorage.setItem('seen', JSON.stringify(seen)); }
  fill($('peers'), s.peers.map((p) => { const n = s!.log.filter((i) => i.peer === p.id && !i.mine && i.at > (seen[p.id] ?? 0)).length; return keep(`p${p.id}`, [p.name, p.pc, p.online, p.id === cur, n], () => {
    const b = el('button', `peer${p.id === cur ? ' on' : ''}${p.online ? '' : ' off'}`) as HTMLButtonElement, t = el('span', 'who');
    t.append(el('b', '', p.name), el('small', '', p.online ? p.pc || tr('在线') : tr('不在局域网里'))); b.append(el('span', 'dot'), t); if (n && p.id !== cur) b.append(el('span', 'badge', String(n))); b.onclick = () => { cur = p.id; draw(); $<HTMLTextAreaElement>('text').focus(); }; return b;
  }); }));
  $('empty').hidden = s.peers.length > 0; $('empty').textContent = !s.me ? tr('先在有序主窗口里登录。') : s.error || tr('还没发现同事。对方也要装有序客户端并登录，和你在同一个网络里。Windows 弹出防火墙提示时，要点“允许访问”。');
  const p = s.peers.find((x) => x.id === cur); $('room').hidden = !p; if (!p) { $('log').replaceChildren(); text.value = ''; return; }
  $('name').textContent = p.name; $('state').textContent = p.online ? tr('在同一个局域网里，直接传，不走外网') : tr('现在不在，等他上线才能发'); $('dir').title = s.dir;
  for (const id of ['text', 'file', 'folder', 'post']) ($(id) as HTMLButtonElement).disabled = !p.online;
  const box = $('log'), stick = box.scrollHeight - box.scrollTop - box.clientHeight < 60 || box.dataset.peer !== cur; box.dataset.peer = cur;
  fill(box, s.log.filter((i) => i.peer === cur).map((i) => { const node = keep(`i${i.id}`, [i.mine, i.at, i.text, i.file && [i.file.title, i.file.count, i.file.total, i.file.state, i.file.note, i.file.saved.length]], () => {
    const r = el('div', `item${i.mine ? ' mine' : ''}`), b = el('div', 'bubble');
    if (i.text !== undefined) b.append(el('span', 'words', i.text));
    if (i.file) {
      const f = i.file; b.classList.add('card'); b.append(el('b', '', f.title), el('small', '', `${f.count > 1 ? tr('{0} 个文件，', f.count) : ''}${size(f.total)}`));
      if (f.state === 'going') { const bar = el('div', 'bar'); bar.append(el('div')); b.append(bar, el('small', 'rate')); }
      const act = el('div', 'acts');
      if (f.state === 'ask' && !i.mine) act.append(button(tr('接收'), () => go(lan.ask('answer', i.id, true)), true), button(tr('不要'), () => go(lan.ask('answer', i.id, false)))); else if (f.state === 'ask') b.append(el('small', '', tr('等对方点接收')));
      if (f.state === 'going' || (f.state === 'ask' && i.mine)) act.append(button(tr('取消'), () => go(lan.ask('cancel', i.id))));
      if (f.state === 'ok') { b.append(el('small', 'good', i.mine ? tr('传好了') : tr('收好了'))); if (f.saved.length) act.append(button(tr('在文件夹里看'), () => go(lan.ask('reveal', i.id)))); }
      if (f.state === 'bad') b.append(el('small', 'bad', f.note || tr('没传完'))); if (act.childNodes.length) b.append(act);
    }
    r.append(b, el('time', '', new Date(i.at).toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))); return r;
  });
    // 进度条单独改，不重做整条。
    if (i.file?.state === 'going') { const f = i.file, now = Date.now(), o = speed[i.id]; if (!o || now - o.at > 800) speed[i.id] = { at: now, done: f.done, v: o ? ((f.done - o.done) / (now - o.at)) * 1000 : 0 }; node.querySelector<HTMLElement>('.bar div')!.style.width = `${f.total ? (f.done / f.total) * 100 : 100}%`; node.querySelector('.rate')!.textContent = `${size(f.done)}${speed[i.id].v > 0 ? tr('，每秒 {0}', size(speed[i.id].v)) : ''}`; }
    return node;
  }));
  if (stick) box.scrollTop = box.scrollHeight;
}
const text = $<HTMLTextAreaElement>('text'), post = async () => { const v = text.value.trim(); if (!v || !cur) return; text.value = ''; try { await lan.ask('text', cur, v); } catch (e) { say((e as Error).message); text.value ||= v; } };
$('form').onsubmit = (e) => { e.preventDefault(); void post(); }; text.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void post(); } };
$('file').onclick = () => go(lan.ask('choose', cur, false)); $('folder').onclick = () => go(lan.ask('choose', cur, true)); $('dir').onclick = () => go(lan.ask('dir')); $('clear').onclick = () => go(lan.ask('clear', cur));
document.ondragover = (e) => { e.preventDefault(); document.body.classList.add('over'); }; document.ondragleave = (e) => { if (!e.relatedTarget) document.body.classList.remove('over'); };
document.ondrop = (e) => { e.preventDefault(); document.body.classList.remove('over'); const f = [...(e.dataTransfer?.files ?? [])]; if (!f.length) return; if (!s?.peers.find((p) => p.id === cur)?.online) return say(tr('先选一个在线的同事。')); void go(lan.dropped(cur, f)); };
addEventListener('focus', draw); lan.on('state', (v) => { s = v; draw(); }); lan.on('pick', (id) => { cur = id; draw(); });
void lan.ask('state').then((v) => { s = v; draw(); });
