/** 附件和留言跟着所在的内容走：能看到那条内容，才能看到它的附件。网页和 MCP 共用这一份规则。 */
import { tr } from '../shared/i18n.ts';
import * as archives from './archives.ts';
import * as chats from './chats.ts';
import * as explore from './explore.ts';
import * as kb from './kb.ts';
import { claimDrafts, fileRow, type FileRow } from './media.ts';
import * as reqs from './requests.ts';
import * as tasks from './tasks.ts';
import { all, get, insert } from './db.ts';
import { can, fail, need, notify, now, type Actor } from './util.ts';

export function assertVisible(a: Actor, entity: string, eid: number, write: boolean): any {
  if (entity === 'draft') return eid === a.id ? {} : fail(403, tr('这个文件还没发布。'));
  if (entity === 'archive') return archives.detail(a, eid, write);
  if (entity === 'chat') return chats.chatOf(a, eid);
  if (entity === 'explore') return explore.detail(a, eid);
  if (entity === 'request') return reqs.requestDetail(a, eid);
  if (entity === 'task') return tasks.taskDetail(a, eid);
  if (entity === 'project') return kb.projectDetail(a, eid);
  if (write) need(a, 'kb.edit', tr('编写文档'));
  return kb.docDetail(a, eid);
}
/** 留言，通知参与过的人。 */
export function comment(a: Actor, entity: 'request' | 'task', eid: number, body: string): void {
  if (!body.trim()) fail(400, tr('写点内容再发。'));
  const o = assertVisible(a, entity, eid, true);
  insert('comments', { entity, entity_id: eid, user_id: a.id, body: body.trim(), via: a.via, created_at: now() });
  claimDrafts(a, entity, eid, body);
  const others = all<{ user_id: number }>('SELECT DISTINCT user_id FROM comments WHERE entity=? AND entity_id=?', entity, eid).map((x) => x.user_id);
  notify([...others, o.submitter_id, o.assignee_id, o.decided_by], tr('{0} 留言：{1}', a.name, o.title), `/${entity}/${eid}`, a.id);
}
/** 编程工具传的图放到哪。任务只能是自己的或自己管的；需求要是自己提的、自己在做的，或者自己负责评审的。都不填就先存成自己的草稿。 */
export function pictureTarget(a: Actor, i: { task_id?: number; request_id?: number }): { entity: string; id: number } {
  if (i.task_id && i.request_id) fail(400, tr('task_id 和 request_id 只填一个。'));
  if (i.task_id) {
    const t = tasks.taskRow(i.task_id);
    if (t.assignee_id !== a.id && !can(a, 'queue.manage')) fail(403, tr('只有任务负责人或派工的人能往这件任务里传图。'));
    return { entity: 'task', id: t.id };
  }
  if (i.request_id) {
    const r = reqs.requestDetail(a, i.request_id);
    if (r.submitter_id !== a.id && !can(a, 'request.triage') && !get('SELECT 1 FROM tasks WHERE request_id=? AND assignee_id=?', r.id, a.id)) fail(403, tr('只有提出人、评审的人和正在做它的人能往这个需求里传图。'));
    return { entity: 'request', id: r.id };
  }
  return { entity: 'draft', id: a.id };
}
export function visibleFile(a: Actor, id: number): FileRow {
  const f = fileRow(id);
  assertVisible(a, f.entity, f.entity_id, false);
  return f;
}
