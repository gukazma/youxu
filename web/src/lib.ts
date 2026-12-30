import { tr, LOCALE } from '../../shared/i18n.ts';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { createContext, useContext, useState } from 'react';

export class ApiError extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status; } }
export async function api<T = any>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown): Promise<T> {
  let r: Response;
  const form = body instanceof FormData;
  try {
    r = await fetch(`/api${url}`, { method, headers: body !== undefined && !form ? { 'content-type': 'application/json' } : {}, body: form ? body : body !== undefined ? JSON.stringify(body) : undefined });
  } catch { throw new ApiError(0, tr('连不上服务器，请检查网络。')); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && url !== '/login') void qc.invalidateQueries({ queryKey: ['/boot'] });
    throw new ApiError(r.status, data.error || tr('请求失败，请再试一次。'));
  }
  return data as T;
}
export const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: (n, e) => n < 1 && !(e instanceof ApiError && e.status >= 400 && e.status < 500), refetchOnWindowFocus: true } } });
export const useApi = <T = any>(url: string | null, every?: number) => useQuery<T>({ queryKey: [url], queryFn: () => api<T>('GET', url!), enabled: !!url, refetchInterval: every });

export interface Person { id: number; name: string; title: string; active: number }
export interface Me { id: number; username: string; name: string; title: string; must_change: boolean; perms: string[]; roles: string[] }
export interface Boot { version: string; needs_setup: boolean; team: string; demo: boolean; me: Me | null; ai: boolean; wip_limit: number; strict_order: boolean; doc_categories: Record<string, string>; asset_kinds: Record<string, string>; people: Person[]; workers: number[] }
export const BootCtx = createContext<Boot & { me: Me }>(null as any);
export const useBoot = () => useContext(BootCtx);
export const useCan = () => { const { me } = useBoot(); return (p: string) => me.perms.includes(p); };

export interface Task {
  id: number; title: string; detail: string; status: 'queued' | 'doing' | 'paused' | 'review' | 'ready' | 'done' | 'cancelled'; project_id: number | null; project_name: string | null; request_id: number | null; request_title: string | null;
  assignee_id: number | null; assignee_name: string | null; priority: number; estimate_days: number | null; estimate_note: string; spent_days: number; due_date: string | null; blocked_reason: string | null; result_note: string; inserted: number;
  progress: number; reported_at: string | null; last_note: string | null; position?: number | null; eta_start?: string | null; eta_end?: string | null; late?: boolean; pending_interrupt: number; submitted_at: string | null; done_at: string | null; created_at: string; started_at: string | null;
  ready_at: string | null; release_product: string | null; release_to: string; released_in: string; release_name?: string | null; release_hint?: string | null;
}
export interface Req {
  id: number; title: string; kind: string; source: string; customer_name: string | null; project_id: number | null; project_name: string | null; submitter_id: number; submitter_name: string; urgency: string; urgency_reason: string;
  expected_date: string | null; status: string; priority: number | null; acceptance: string[]; questions: string[]; decision_note: string; decider_name: string | null; task_total: number; task_done: number; created_at: string; updated_at: string;
  progress: number | null; ready: boolean; blocked: string | null; last_note: string; last_note_at: string | null; last_note_by: string | null; last_note_via: string | null;
}
export interface Hit { kind: 'archive' | 'lesson' | 'doc' | 'asset' | 'project' | 'request' | 'task' | 'explore'; id: number; title: string; snippet: string; meta: string }

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
/* ---------- 名词 ---------- */
export type Tone = 'plain' | 'brand' | 'jump' | 'bad' | 'info';
export const REQ_STATUS: Record<string, [string, Tone]> = { new: [tr('待评审'), 'info'], clarify: [tr('待补充'), 'jump'], planned: [tr('已排期'), 'plain'], doing: [tr('进行中'), 'brand'], accept: [tr('待验收'), 'info'], done: [tr('已完成'), 'plain'], later: [tr('暂缓'), 'plain'], rejected: [tr('不做'), 'plain'] };
export const KIND: Record<string, string> = { feature: tr('新功能'), bug: tr('缺陷'), change: tr('修改'), delivery: tr('部署交付'), consult: tr('咨询支持') };
export const SOURCE: Record<string, string> = { customer: tr('客户'), sales: tr('销售'), leader: tr('领导'), internal: tr('内部') };
export const URGENCY: Record<string, string> = { low: tr('不急'), normal: tr('正常'), urgent: tr('紧急') };
export const PRIORITY = [tr('P0 最高'), tr('P1 高'), tr('P2 普通'), tr('P3 低')];
export const PROJECT_STATUS: Record<string, string> = { active: tr('进行中'), maintain: tr('维护中'), archived: tr('已归档') };
export const HIT_KIND: Record<Hit['kind'], string> = { archive: tr('档案'), lesson: tr('经验'), doc: tr('文档'), asset: tr('源码与交付物'), project: tr('项目'), request: tr('需求'), task: tr('任务'), explore: tr('探索') };
export const hitLink = (h: Pick<Hit, 'kind' | 'id'>) => (h.kind === 'asset' ? `/kb?tab=assets&id=${h.id}` : `/${h.kind}/${h.id}`);
export const READY = tr('已完成 · 待发版');
export function taskStatus(t: Pick<Task, 'status' | 'blocked_reason'> & { released_in?: string }): [string, Tone] {
  if (t.status === 'done' && t.released_in) return [tr('已发布'), 'plain'];
  if (t.blocked_reason && ['queued', 'paused'].includes(t.status)) return [tr('卡住'), 'bad'];
  return ({ queued: [tr('排队'), 'plain'], doing: [tr('正在做'), 'brand'], paused: [tr('暂停'), 'jump'], review: [tr('待验证'), 'info'], ready: [READY, 'plain'], done: [tr('已完成'), 'plain'], cancelled: [tr('已取消'), 'plain'] } as Record<string, [string, Tone]>)[t.status];
}

/* ---------- 时间 ---------- */
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
export const today = () => { const d = today0(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export function day(s: string | null | undefined): string {
  if (!s) return '';
  const d = new Date(`${s.slice(0, 10)}T00:00:00`), diff = Math.round((d.getTime() - today0().getTime()) / 864e5);
  if (diff === 0) return tr('今天'); if (diff === 1) return tr('明天'); if (diff === -1) return tr('昨天');
  return tr('{0}{1}月{2}日', d.getFullYear() !== new Date().getFullYear() ? tr('{0}年', d.getFullYear()) : '', d.getMonth() + 1, d.getDate());
}
export function ago(iso: string | null | undefined): string {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return tr('刚刚'); if (s < 3600) return tr('{0} 分钟前', Math.floor(s / 60)); if (s < 86400) return tr('{0} 小时前', Math.floor(s / 3600)); if (s < 86400 * 7) return tr('{0} 天前', Math.floor(s / 86400));
  const d = new Date(iso); return tr('{0}{1}月{2}日', d.getFullYear() !== new Date().getFullYear() ? tr('{0}年', d.getFullYear()) : '', d.getMonth() + 1, d.getDate());
}
export const full = (iso: string) => new Date(iso).toLocaleString(LOCALE, { hour12: false });
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

/* ---------- 提示条 ---------- */
export interface Toast { id: number; text: string; bad: boolean }
let push: (t: Toast) => void = () => {};
export const onToast = (fn: (t: Toast) => void) => { push = fn; };
export const toast = (text: string, bad = false) => push({ id: Math.random(), text, bad });

/** 执行一次写操作：失败弹提示，成功刷新页面数据。 */
export function useAct() {
  const [busy, setBusy] = useState(false);
  const act = async <T,>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> => {
    setBusy(true);
    try { const r = await fn(); if (okText) toast(okText); await qc.invalidateQueries(); return r ?? (true as T); } catch (e) { toast((e as Error).message, true); return undefined; } finally { setBusy(false); }
  };
  return { act, busy };
}
/** 读 AI 的流式回答。 */
export async function stream(url: string, body: object, on: (e: { t?: string; refs?: Hit[]; error?: string }) => void, signal: AbortSignal): Promise<void> {
  const r = await fetch(`/api${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!r.ok || !r.body) throw new Error((await r.json().catch(() => ({}))).error || tr('请求失败，请再试一次。'));
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let buf = ''; ;) {
    const { done, value } = await reader.read();
    if (done) return;
    buf += value;
    const parts = buf.split('\n\n'); buf = parts.pop()!;
    for (const p of parts) { const e = JSON.parse(p.slice(6)); if (e.error) throw new Error(e.error); on(e); }
  }
}
export async function copy(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); } catch {
    // 局域网 http 页面不能用剪贴板接口，退回旧方法。
    const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
    (document.querySelector('dialog[open]') ?? document.body).append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast(tr('已复制'));
}
