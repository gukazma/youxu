/**
 * 待发版：做完、代码进了主线，只等版本发出去的任务。
 * 填了产品和版本，而且版本页里正好有一个对得上的公测版或稳定版，才自动转成“已发布”；其余只提示，由人点一下，不猜。
 */
import { tr, UI } from '../shared/i18n.ts';
import { all } from './db.ts';
import * as lessons from './lessons.ts';
import { BRAND_KEYS, setOnSynced, view } from './releases.ts';
import { taskScope } from './scope.ts';
import * as tasks from './tasks.ts';
import { can, fail, notify, type Actor } from './util.ts';
import { label, squash, type Brand, type Product, type Rel } from '../shared/releases.ts';

const key = (b: Brand, p: Product) => `${b}|${p.family}`;
const shown = (p: Product, r: Rel) => `${p.name} ${label(r, UI)}`;
/** 能选的产品和它们最近公开的几版。 */
export const products = () => BRAND_KEYS.flatMap((b) => view(b, { lang: UI }).products.map((p) => ({ key: key(b, p), name: p.name, versions: p.releases.filter((r) => r.online).slice(0, 6).map((r) => label(r, UI)) })));
/** 产品可以填列表里的编号，也可以填名字；对不上就说清楚有哪些。 */
export function productKey(text: string | null | undefined): string | null {
  const q = text?.trim(); if (!q) return null; const l = products();
  return l.find((p) => p.key === q || squash(p.name) === squash(q))?.key ?? fail(400, tr('没有「{0}」这个产品。{1}', q, l.length ? tr('可以填：{0}。', l.map((p) => p.name).join(tr('、'))) : tr('版本清单还没读到，先不填。')));
}

type Plan = Pick<tasks.TaskRow, 'release_product' | 'release_to' | 'ready_at'>;
type Views = Map<string, Product>;
const views = (brands = BRAND_KEYS): Views => new Map(brands.flatMap((b) => view(b, { lang: UI }).products.map((p): [string, Product] => [key(b, p), p])));
function exact(t: Plan, p: Product): Rel | null {
  const q = squash(t.release_to), l = q ? p.releases.filter((r) => r.online && [r.name, r.codename, ...r.aka, r.semver, r.build, label(r, UI)].some((n) => n && squash(n) === q)) : [];
  return l.length === 1 ? l[0] : null;
}
/** 安装包的构建号是北京时间。比做完还早构建的包，里面不会有这次的改动。 */
const stamp = (iso: string) => new Date(Date.parse(iso) + 8 * 3600_000).toISOString().replace(/\D/g, '').slice(0, 14);
const firstAfter = (t: Plan, p: Product): Rel | null => (t.ready_at ? p.releases.filter((r) => r.online && r.build > stamp(t.ready_at!)).at(-1) ?? null : null);
function decorate<T extends Plan>(list: T[]): (T & { release_name: string | null; release_hint: string | null })[] {
  if (!list.length) return [];
  const v = views();
  return list.map((t) => { const p = t.release_product ? v.get(t.release_product) : undefined, r = p && (exact(t, p) ?? firstAfter(t, p)); return { ...t, release_name: p?.name ?? null, release_hint: r ? shown(p!, r) : null }; });
}
const waiting = (where: string, ...ps: number[]) => decorate(all<any>(`${tasks.TASK_SELECT} WHERE t.status='ready' AND ${where} ORDER BY t.ready_at, t.id`, ...ps));
export const mine = (a: Actor) => waiting('t.assignee_id=?', a.id);
export const board = (a: Actor) => ({ ...tasks.board(a), ready: waiting(taskScope(a)).map((t) => ({ ...tasks.hideRequest(a, t), can_release: t.assignee_id === a.id || can(a, 'queue.manage') })) });
export function taskDetail(a: Actor, id: number) { const t = tasks.taskDetail(a, id); return t.status === 'ready' ? decorate([t as typeof t & Plan])[0] : t; }

export interface ReadyInput { note?: string; product?: string | null; version?: string }
export function ready(a: Actor, id: number, i: ReadyInput): void { tasks.markReady(a, id, { note: i.note, product: i.product === undefined ? undefined : productKey(i.product), version: i.version }); }
/** 发布了：转成已发布，写上版本号，提需求的人收到一次通知，经验入库。 */
export function release(a: Actor | null, ids: number[], version: string): void {
  tasks.releaseTasks(a, ids, version);
  for (const id of ids) void lessons.harvest(id).catch((e) => console.error(tr('整理经验失败'), e.message));
}

/** 每次核对完版本清单后调用。fresh 是这次新出现的公测版和稳定版。 */
function settle(brand: Brand, fresh: string[]): void {
  const list = all<tasks.TaskRow>(`SELECT * FROM tasks WHERE status='ready' AND release_product LIKE ? ORDER BY id`, `${brand}|%`); if (!list.length) return;
  const v = views([brand]), out = new Map<string, number[]>();
  for (const t of list) {
    const p = v.get(t.release_product!); if (!p) continue;
    const hit = exact(t, p), next = firstAfter(t, p);
    if (hit) { const k = shown(p, hit); out.set(k, [...(out.get(k) ?? []), t.id]); } else if (next && fresh.some((f) => f.startsWith(`${p.family}|${next.build}|`))) notify([t.assignee_id ?? t.created_by], tr('{0} 发布了，确认一下这件是不是随它发的：{1}', shown(p, next), t.title), `/task/${t.id}`);
  }
  for (const [version, ids] of out) release(null, ids, version);
}
setOnSynced(settle);
