import { tr } from '../shared/i18n.ts';
import { insert, run } from './db.ts';

export class AppError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export function fail(status: number, message: string): never { throw new AppError(status, message); }

export type Via = 'web' | 'ai';
export interface Actor { id: number; name: string; perms: Set<string>; via: Via }
export const can = (a: Actor, perm: string) => a.perms.has(perm);
export function need(a: Actor, perm: string, what: string): void {
  if (!a.perms.has(perm)) fail(403, tr('你的角色没有「{0}」权限，需要的话请找管理员开通。', what));
}

export const now = () => new Date().toISOString();
const p2 = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const today = () => ymd(new Date());

const isWorkday = (d: Date) => d.getDay() !== 0 && d.getDay() !== 6;
/** 从 from 当天（或之后第一个工作日）算起的第 n 个工作日，n 从 0 开始。 */
export function workdayAt(from: Date, n: number): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  while (!isWorkday(d)) d.setDate(d.getDate() + 1);
  for (let i = 0; i < n; i++) { do d.setDate(d.getDate() + 1); while (!isWorkday(d)); }
  return ymd(d);
}
/** 两个时刻之间隔了几个工作日（同一天算 0）。 */
export function workdaysBetween(fromIso: string, to = new Date()): number {
  const d = new Date(fromIso);
  d.setHours(0, 0, 0, 0);
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  let n = 0;
  while (d < end) { d.setDate(d.getDate() + 1); if (isWorkday(d)) n++; }
  return n;
}

export type Entity = 'request' | 'task' | 'project' | 'doc' | 'asset' | 'lesson' | 'archive' | 'explore' | 'user' | 'system';
export function logEvent(a: Actor | null, entity: Entity, id: number, action: string, summary: string): void {
  insert('events', { entity, entity_id: id, user_id: a?.id ?? null, action, summary, via: a?.via ?? 'web', created_at: now() });
}
export function notify(userIds: (number | null | undefined)[], title: string, link: string, except?: number): void {
  for (const uid of new Set(userIds)) {
    if (!uid || uid === except) continue;
    insert('notices', { user_id: uid, title, link, created_at: now() });
  }
  run(`DELETE FROM notices WHERE created_at < ? AND read_at IS NOT NULL`, new Date(Date.now() - 60 * 864e5).toISOString());
}
/** Markdown 去掉标记和图片，只留一小段文字，用在列表里。 */
export const plain = (md: string | null | undefined, max = 130): string => (md ?? '').replace(/```[\s\S]*?```|!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*`>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const parseList = (s: string | null | undefined): any[] => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
