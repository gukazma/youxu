/**
 * 经验库：全公司共用一份。每件事办完自动整理成一条，处理的人确认后入库；用一次记一次有没有用，越用越准。
 * 公开部分谁都能看，反馈助手也只看得到这部分；代码位置之类写在“技术备注”，要有看源码的权限才给。
 */
import { tr } from '../shared/i18n.ts';
import { z } from 'zod';
import { aiFor, aiReady, HOUSE, json } from './ai.ts';
import { all, get, insert, run, tx, update } from './db.ts';
import { indexEntity, search, tokenize } from './search.ts';
import { SEEDS } from './seeds.ts';
import { can, fail, logEvent, need, notify, now, parseList, type Actor } from './util.ts';
import { leaks } from '../shared/leaks.ts';

export interface Row { id: number; kind: string; title: string; symptom: string; cause: string; fix: string; signals: string; fixed_version: string; tech_note: string; status: 'draft' | 'ready'; task_id: number | null; request_id: number | null; owner_id: number | null; seed: string | null; hidden: number; created_at: string; updated_at: string; helped: number; missed: number; owner_name: string | null }
const SELECT = `SELECT l.*, u.name AS owner_name, (SELECT count(*) FROM lesson_uses x WHERE x.lesson_id=l.id AND x.ok=1) AS helped, (SELECT count(*) FROM lesson_uses x WHERE x.lesson_id=l.id AND x.ok=0) AS missed FROM lessons l LEFT JOIN users u ON u.id=l.owner_id`;
export const LessonShape = {
  kind: z.enum(['bug', 'request', 'howto']), title: z.string().max(200), symptom: z.string().max(5000), cause: z.string().max(5000), fix: z.string().max(10_000),
  signals: z.array(z.string().max(200)).max(20), fixed_version: z.string().max(50), tech_note: z.string().max(20_000),
};
export type LessonInput = z.infer<z.ZodObject<typeof LessonShape>>;

const show = (a: Actor, r: Row) => { const { tech_note, seed: _s, ...x } = r, tech = can(a, 'asset.view'); return { ...x, signals: parseList(r.signals) as string[], ...(tech ? { tech_note } : {}), has_tech: !!tech_note }; };
const row = (id: number): Row => get<Row>(`${SELECT} WHERE l.id=?`, id) ?? fail(404, tr('没有这条经验。'));
const maySee = (a: Actor, r: Row) => !r.hidden && (r.status === 'ready' || can(a, 'kb.edit') || r.owner_id === a.id) || can(a, 'admin');
export function list(a: Actor, trash = false) {
  return all<Row>(`${SELECT} WHERE l.hidden=? ORDER BY l.status='draft' DESC, l.updated_at DESC`, trash).filter((r) => maySee(a, r)).map((r) => show(a, r));
}
export function detail(a: Actor, id: number) { const r = row(id); if (!maySee(a, r)) fail(404, tr('没有这条经验。')); return show(a, r); }

function check(i: Partial<LessonInput>): void {
  const bad = leaks([i.title, i.symptom, i.cause, i.fix, ...(i.signals ?? [])].filter(Boolean).join('\n'));
  if (bad.length) fail(400, tr('这部分全公司和反馈助手都能看到，下面的内容要移到“技术备注”：{0}', bad.slice(0, 5).map((b) => tr('{0}（{1}）', b.text, b.what)).join(tr('、'))));
}
const values = (i: Partial<LessonInput>) => ({ ...i, title: i.title?.trim(), signals: i.signals && JSON.stringify(i.signals.map((x) => x.trim()).filter(Boolean)) });
export function save(a: Actor, id: number | null, i: Partial<LessonInput>, o: { ready?: boolean; task_id?: number; request_id?: number | null } = {}): number {
  const old = id ? row(id) : null;
  if (!can(a, 'kb.edit') && !(old && old.owner_id === a.id)) need(a, 'kb.edit', tr('编写文档'));
  if (!old && !i.title?.trim() || i.title !== undefined && !i.title.trim()) fail(400, tr('写个标题。'));
  const text = { ...(old ? { title: old.title, symptom: old.symptom, cause: old.cause, fix: old.fix, signals: parseList(old.signals) } : {}), ...i };
  check(text);
  const ready = o.ready ?? (old ? old.status === 'ready' : true);
  if (ready && !text.fix?.trim()) fail(400, tr('写一下怎么解决的，不然别人没法照着做。'));
  return tx(() => {
    if (old) update('lessons', old.id, { ...values(i), status: ready ? 'ready' : 'draft', updated_at: now() });
    else id = insert('lessons', { kind: 'bug', ...values(i), status: ready ? 'ready' : 'draft', owner_id: a.id, task_id: o.task_id, request_id: o.request_id, created_at: now(), updated_at: now() });
    if (ready && old?.status !== 'ready') logEvent(a, 'lesson', id!, 'ready', tr('经验入库：{0}', text.title));
    indexEntity('lesson', id!);
    return id!;
  });
}
export function hide(a: Actor, id: number, hidden: boolean): void {
  const r = row(id);
  if (r.owner_id !== a.id || hidden === false) need(a, hidden ? 'kb.edit' : 'admin', hidden ? tr('编写文档') : tr('管理后台'));
  update('lessons', id, { hidden, updated_at: now() }); indexEntity('lesson', id);
  logEvent(a, 'lesson', id, hidden ? 'hide' : 'restore', tr('{0}经验：{1}', hidden ? tr('lessons.ts|删除') : tr('lessons.ts|恢复'), r.title));
}
/** 照着做有没有解决。同一个人对同一条，一天只算最后一次，免得刷出来。 */
export function used(a: Actor, id: number, ok: boolean): void {
  if (!maySee(a, row(id))) fail(404, tr('没有这条经验。'));
  tx(() => { run('DELETE FROM lesson_uses WHERE lesson_id=? AND user_id=? AND created_at>=?', id, a.id, new Date(Date.now() - 864e5).toISOString()); insert('lesson_uses', { lesson_id: id, user_id: a.id, ok, created_at: now() }); });
}

/* ---------- 找 ---------- */
/** 帮上忙多的往前排，没帮上的往后排。 */
export function find(a: Actor, query: string, limit = 5): Row[] {
  const hits = search(a, query.slice(0, 6000), { kinds: ['lesson'], limit: limit * 3, cut: 0.35 });
  return hits.map((h) => { const r = row(h.id); return { r, s: h.score * (1 + 0.25 * Math.log2(1 + r.helped)) * (r.missed > r.helped ? 0.6 : 1) }; }).sort((x, y) => y.s - x.s).slice(0, limit).map((x) => x.r);
}
export const forTool = (a: Actor, r: Row) => ({ id: r.id, title: r.title, symptom: r.symptom, cause: r.cause, fix: r.fix, fixed_version: r.fixed_version, helped: r.helped, not_helped: r.missed, tech_note: can(a, 'asset.view') ? r.tech_note : undefined, task: r.task_id ? `T-${r.task_id}` : undefined });

/* ---------- 自动积累 ---------- */
export const HarvestSchema = z.object({
  worth: z.boolean().describe(tr('以后别人可能再遇到、照着能省时间的选 true；纯粹的一次性工作选 false')),
  kind: z.enum(['bug', 'request', 'howto']).describe(tr('bug 出错或结果不对；request 要一个功能或改动；howto 用法和配置问题')),
  title: z.string().describe(tr('用遇到问题的人会说的话写，25 字以内')),
  symptom: z.string().describe(tr('现象：看到什么、在什么情况下出现。写通俗话')),
  cause: z.string().describe(tr('原因，用不懂代码的人能看懂的话写；资料里没有就留空')),
  fix: z.string().describe(tr('最快的解决办法，按步骤写。要升级就写明升级到哪一版；资料里没有就留空')),
  signals: z.array(z.string()).describe(tr('能用来认出这个问题的词：错误码、报错原文里的关键句、涉及的功能名。最多 8 个')),
  fixed_version: z.string().describe(tr('在哪个版本修好的，资料里没有就留空')),
  tech_note: z.string().describe(tr('给研发看的：怎么定位的、改在哪里、代码在哪个仓库和提交、下次怎么复用')),
});
const DEV = { id: 0, name: tr('系统'), perms: new Set(['ai.use', 'kb.edit']), via: 'ai' } as Actor;
/** 任务验证通过后调用。提交时已经写了经验的直接入库，没写的由 AI 起草，请做这件事的人确认。 */
export async function harvest(taskId: number): Promise<void> {
  const t = get(`SELECT t.*, r.title AS rtitle, r.detail AS rdetail, r.raw AS rraw, r.kind AS rkind FROM tasks t LEFT JOIN requests r ON r.id=t.request_id WHERE t.id=?`, taskId);
  if (!t || t.status !== 'done') return;
  const had = get<Row>('SELECT * FROM lessons WHERE task_id=? AND hidden=0', taskId);
  if (had) { if (had.status === 'draft' && had.fix.trim()) { update('lessons', had.id, { status: 'ready', updated_at: now() }); indexEntity('lesson', had.id); logEvent(null, 'lesson', had.id, 'ready', tr('经验入库：{0}', had.title)); } return; }
  if (!aiReady()) return;
  const talk = all<{ name: string; body: string }>(`SELECT u.name, c.body FROM comments c JOIN users u ON u.id=c.user_id WHERE (c.entity='task' AND c.entity_id=?) OR (c.entity='request' AND c.entity_id=?) ORDER BY c.id`, taskId, t.request_id ?? 0);
  const r = await json(aiFor(DEV), HarvestSchema, {
    system: tr('{0}\n把办完的一件事整理成一条经验，让全公司下次遇到同样的问题能最快解决。\n除了 tech_note，其他各项客户和销售也会看到：不写源码文件名、函数名、提交号、内网地址、客户名称和人名。资料里没有的就留空，不要编。', HOUSE),
    prompt: tr('<资料>\n任务：{0}\n说明：{1}\n完成说明：{2}\n{3}讨论：\n{4}\n</资料>', t.title, t.detail || tr('无'), t.result_note || tr('无'), t.rtitle ? tr('来源需求（{0}）：{1}\n{2}\n', t.rkind, t.rtitle, String(t.rdetail || t.rraw).slice(0, 6000)) : '', talk.map((x) => tr('{0}：{1}', x.name, x.body)).join('\n').slice(0, 8000) || tr('无')),
  });
  if (!r.worth || get('SELECT 1 FROM lessons WHERE task_id=?', taskId)) return;
  const { worth: _w, ...x } = r, id = insert('lessons', { ...x, title: x.title.slice(0, 200) || t.title, signals: JSON.stringify(x.signals.slice(0, 8)), status: 'draft', owner_id: t.assignee_id, task_id: taskId, request_id: t.request_id, created_at: now(), updated_at: now() });
  notify([t.assignee_id], tr('确认一条经验，入库后全公司都能用：{0}', x.title), `/lesson/${id}`);
}

/** 第一次启动时放进一批对外 FAQ 里的内容打底。改过、删过的不再覆盖。 */
export function seedLessons(): void {
  for (const x of SEEDS) if (!get('SELECT 1 FROM lessons WHERE seed=?', x.key)) { const { key, ...v } = x; const id = insert('lessons', { ...v, signals: JSON.stringify(v.signals), seed: key, status: 'ready', created_at: now(), updated_at: now() }); indexEntity('lesson', id); }
}
export { tokenize };
