/**
 * 谁能看到哪些需求、任务和项目。网页、搜索、问 AI、附件和编程工具都走这一份，别处不另写。
 *   领导和管理员：全部。
 *   任务：负责人、派它的人、提它来源需求的人、它所在项目的负责人，和被指定的人。
 *   需求：提出人、正在做它的人、它所在项目的负责人，和被指定的人。
 *   项目：负责人、建它的人、被指定的人；在里面有任务或需求的人也能打开，但只看到自己的那部分。
 */
import { tr } from '../shared/i18n.ts';
import { all, get, insert, run, tx } from './db.ts';
import { can, fail, logEvent, notify, now, type Actor } from './util.ts';

export type Shared = 'task' | 'request' | 'project';
export const seesAll = (a: Actor) => ['request.view_all', 'request.triage', 'queue.manage', 'project.manage'].some((p) => can(a, p));
const invited = (me: number, entity: Shared, col: string) => `EXISTS(SELECT 1 FROM viewers v WHERE v.entity='${entity}' AND v.entity_id=${col} AND v.user_id=${me})`;
const ownProjects = (me: number) => `(SELECT p0.id FROM projects p0 WHERE p0.lead_id=${me} OR p0.created_by=${me} OR ${invited(me, 'project', 'p0.id')})`;
/** 拼进查询的条件，表的别名固定：任务 t、需求 r、项目 p。编号来自登录的人，不是用户填的。 */
export const taskScope = (a: Actor, me = Number(a.id)) => (seesAll(a) ? '1=1' : `(t.assignee_id=${me} OR t.created_by=${me} OR ${invited(me, 'task', 't.id')} OR t.request_id IN (SELECT r0.id FROM requests r0 WHERE r0.submitter_id=${me} OR ${invited(me, 'request', 'r0.id')}) OR t.project_id IN ${ownProjects(me)})`);
export const requestScope = (a: Actor, me = Number(a.id)) => (seesAll(a) ? '1=1' : `(r.submitter_id=${me} OR ${invited(me, 'request', 'r.id')} OR r.project_id IN ${ownProjects(me)} OR EXISTS(SELECT 1 FROM tasks t0 WHERE t0.request_id=r.id AND t0.assignee_id=${me}))`);
export const projectScope = (a: Actor, me = Number(a.id)) => (seesAll(a) ? '1=1' : `(p.id IN ${ownProjects(me)} OR EXISTS(SELECT 1 FROM tasks t0 WHERE t0.project_id=p.id AND t0.assignee_id=${me}) OR EXISTS(SELECT 1 FROM requests r0 WHERE r0.project_id=p.id AND r0.submitter_id=${me}))`);

const FROM: Record<Shared, [string, (a: Actor) => string, string]> = { task: ['tasks t WHERE t.id=?', taskScope, tr('没有这件任务，或者没有给你看的权限。')], request: ['requests r WHERE r.id=?', requestScope, tr('没有这个需求，或者没有给你看的权限。')], project: ['projects p WHERE p.id=?', projectScope, tr('没有这个项目，或者没有给你看的权限。')] };
export const sees = (a: Actor, entity: Shared, id: number): boolean => !!get(`SELECT 1 FROM ${FROM[entity][0]} AND ${FROM[entity][1](a)}`, id);
/** 不存在和没权限说同一句话，免得靠编号试出有没有。 */
export function mustSee(a: Actor, entity: Shared, id: number): void { if (!sees(a, entity, id)) fail(404, FROM[entity][2]); }
/** 只因为自己在做其中一件才看得到这个需求的人，看不到别人那几件的情况。 */
export const wholeRequest = (a: Actor, id: number, me = Number(a.id)): boolean => seesAll(a) || !!get(`SELECT 1 FROM requests r WHERE r.id=? AND (r.submitter_id=${me} OR ${invited(me, 'request', 'r.id')} OR r.project_id IN ${ownProjects(me)})`, id);
/** 文档、源码登记和档案全公司共用，但挂在哪个项目下，只告诉看得到那个项目的人。编号留着，保存时不会把它弄丢。 */
export function maskProject<T extends { project_id?: number | null; project_name?: string | null }>(a: Actor, list: T[]): T[] {
  if (seesAll(a) || !list.length) return list;
  const mine = new Set(all<{ id: number }>(`SELECT p.id FROM projects p WHERE ${projectScope(a)}`).map((p) => p.id));
  return list.map((x) => (x.project_id && !mine.has(x.project_id) ? { ...x, project_name: tr('你看不到的项目') } : x));
}

/* ---------- 指定谁能看 ---------- */
const OWNER: Record<Shared, string> = { task: `SELECT t.title, t.assignee_id AS x, t.created_by AS y FROM tasks t WHERE t.id=?`, request: `SELECT r.title, r.submitter_id AS x, NULL AS y FROM requests r WHERE r.id=?`, project: `SELECT p.name AS title, p.lead_id AS x, p.created_by AS y FROM projects p WHERE p.id=?` };
const WORD: Record<Shared, string> = { task: tr('一件任务'), request: tr('一个需求'), project: tr('一个项目') };
const owner = (entity: Shared, id: number) => get<{ title: string; x: number | null; y: number | null }>(OWNER[entity], id) ?? fail(404, FROM[entity][2]);
export const canShare = (a: Actor, entity: Shared, id: number): boolean => { const o = owner(entity, id); return seesAll(a) || o.x === a.id || o.y === a.id; };
export const viewers = (entity: Shared, id: number) => all<{ id: number; name: string }>('SELECT u.id, u.name FROM viewers v JOIN users u ON u.id=v.user_id WHERE v.entity=? AND v.entity_id=? AND u.active=1 ORDER BY v.created_at, u.id', entity, id);
export const sharing = (a: Actor, entity: Shared, id: number) => ({ viewers: viewers(entity, id), can_share: canShare(a, entity, id) });
/** 名单整份替换。新加的人收到通知，去掉的人马上就看不到。 */
export function share(a: Actor, entity: Shared, id: number, ids: number[]): void {
  mustSee(a, entity, id); const o = owner(entity, id);
  if (!canShare(a, entity, id)) fail(403, tr('由负责人、提出人或领导来指定谁能看。'));
  const want = [...new Set(ids)].filter((x) => get('SELECT 1 FROM users WHERE id=? AND active=1', x)), had = viewers(entity, id).map((v) => v.id), add = want.filter((x) => !had.includes(x)), gone = had.filter((x) => !want.includes(x));
  if (!add.length && !gone.length) return;
  const names = (l: number[]) => l.map((x) => get<{ name: string }>('SELECT name FROM users WHERE id=?', x)!.name).join(tr('、'));
  tx(() => {
    for (const x of add) insert('viewers', { entity, entity_id: id, user_id: x, added_by: a.id, created_at: now() });
    for (const x of gone) run('DELETE FROM viewers WHERE entity=? AND entity_id=? AND user_id=?', entity, id, x);
    logEvent(a, entity, id, 'share', [add.length && tr('让 {0} 能看', names(add)), gone.length && tr('不再给 {0} 看', names(gone))].filter(Boolean).join(tr('，')));
    notify(add, tr('{0} 给你看{1}：{2}', a.name, WORD[entity], o.title), `/${entity}/${id}`, a.id);
  });
}
