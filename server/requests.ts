/** 需求入口：客户、销售、领导的要求都从这里进，评审后才变成任务。 */
import { tr } from '../shared/i18n.ts';
import { all, get, insert, run, tx, update } from './db.ts';
import { indexEntity } from './search.ts';
import { can, fail, logEvent, need, notify, now, parseList, plain, type Actor } from './util.ts';
import { usersWith } from './auth.ts';
import { requestScope, seesAll, mustSee, taskScope, wholeRequest } from './scope.ts';
import { TASK_SELECT, createTask, loadOf, progressOf, queueOf, type TaskInput } from './tasks.ts';

export type RequestStatus = 'new' | 'clarify' | 'planned' | 'doing' | 'accept' | 'done' | 'later' | 'rejected';
const SELECT = `SELECT r.*, c.name AS customer_name, p.name AS project_name, u.name AS submitter_name, d.name AS decider_name,
  (SELECT count(*) FROM tasks t WHERE t.request_id=r.id AND t.status<>'cancelled') AS task_total,
  (SELECT count(*) FROM tasks t WHERE t.request_id=r.id AND t.status IN ('done','ready')) AS task_done, (SELECT count(*) FROM tasks t WHERE t.request_id=r.id AND t.status='ready') AS task_ready,
  ${progressOf('t.request_id=r.id')} AS progress, (SELECT t.blocked_reason FROM tasks t WHERE t.request_id=r.id AND t.blocked_reason IS NOT NULL AND t.status IN ('queued','paused') LIMIT 1) AS blocked, n.body AS last_note, n.created_at AS last_note_at, n.via AS last_note_via, nu.name AS last_note_by
  FROM requests r LEFT JOIN comments n ON n.id=(SELECT max(c.id) FROM tasks t JOIN comments c ON c.entity='task' AND c.entity_id=t.id WHERE t.request_id=r.id AND c.progress IS NOT NULL)
  LEFT JOIN users nu ON nu.id=n.user_id LEFT JOIN customers c ON c.id=r.customer_id LEFT JOIN projects p ON p.id=r.project_id
  JOIN users u ON u.id=r.submitter_id LEFT JOIN users d ON d.id=r.decided_by`;

export function customerId(name: string | null | undefined): number | null {
  const n = name?.trim();
  if (!n) return null;
  return get<{ id: number }>('SELECT id FROM customers WHERE name=?', n)?.id ?? insert('customers', { name: n, created_at: now() });
}
/** 只是在做其中一件的人，看不到别人那几件的进度和卡点。 */
const partial = (a: Actor, r: any) => (seesAll(a) || r.submitter_id === a.id || wholeRequest(a, r.id) ? r : { ...r, blocked: null, last_note: '', last_note_at: null, last_note_by: null, last_note_via: null });
/** 排了期才有进度；验收没通过、退回重新评审时也先不显示，免得看到一个 100%。 */
export const RUNNING = ['planned', 'doing', 'accept', 'done'];
/** ready：任务全做完了，只等发版。 */
const shape = (r: any) => ({ ...r, ready: ['planned', 'doing'].includes(r.status) && r.task_ready > 0 && r.task_done === r.task_total, acceptance: parseList(r.acceptance), questions: parseList(r.questions), progress: RUNNING.includes(r.status) ? r.progress : null, last_note: plain(r.last_note) });

export function listRequests(a: Actor) {
  return all(`${SELECT} WHERE ${requestScope(a)} ORDER BY r.updated_at DESC LIMIT 1000`).map((r) => {
    const { raw, detail, ...rest } = shape(partial(a, r));
    return rest;
  });
}
export function requestDetail(a: Actor, id: number) {
  mustSee(a, 'request', id);
  const r = partial(a, get(`${SELECT} WHERE r.id=?`, id)!);
  const tasks = all(`${TASK_SELECT} WHERE t.request_id=? AND ${taskScope(a)} ORDER BY t.id`, id);
  const etas = new Map<number, { eta_start: string; eta_end: string; position: number }>();
  for (const uid of new Set(tasks.map((t) => t.assignee_id))) if (uid) queueOf(uid).forEach((q, i) => etas.set(q.id, { eta_start: q.eta_start, eta_end: q.eta_end, position: i + 1 }));
  const updates = all(`SELECT c.id, c.body, c.via, c.progress, c.created_at, u.name AS who, t.id AS task_id, t.title AS task_title FROM comments c JOIN tasks t ON t.id=c.entity_id JOIN users u ON u.id=c.user_id
    WHERE c.entity='task' AND c.progress IS NOT NULL AND t.request_id=? AND ${taskScope(a)} ORDER BY c.id DESC LIMIT 50`, id);
  const open = tasks.filter((t) => !['done', 'cancelled', 'review', 'ready'].includes(t.status));
  const eta = open.length && open.every((t) => etas.has(t.id)) ? open.map((t) => etas.get(t.id)!.eta_end).sort().at(-1)! : null;
  return { ...shape(r), tasks: tasks.map((t) => ({ ...t, acceptance: parseList(t.acceptance), last_note: plain(t.last_note), eta_start: null, eta_end: null, position: null, ...etas.get(t.id) })), eta, updates };
}

export interface RequestInput {
  title: string; raw?: string; detail?: string; kind?: string; source?: string; customer?: string | null; project_id?: number | null;
  urgency?: string; urgency_reason?: string; expected_date?: string | null; acceptance?: string[]; questions?: string[];
}
export function createRequest(a: Actor, i: RequestInput): number {
  need(a, 'request.create', tr('提需求'));
  if (!i.title.trim()) fail(400, tr('给需求起个标题。'));
  if (i.urgency === 'urgent' && !i.urgency_reason?.trim()) fail(400, tr('标了紧急，请写明为什么急、最晚哪天要。'));
  return tx(() => {
    const id = insert('requests', {
      title: i.title.trim(), raw: i.raw ?? '', detail: i.detail ?? '', kind: i.kind ?? 'feature', source: i.source ?? 'customer', customer_id: customerId(i.customer),
      project_id: i.project_id, submitter_id: a.id, urgency: i.urgency ?? 'normal', urgency_reason: i.urgency_reason ?? '', expected_date: i.expected_date || null,
      acceptance: JSON.stringify((i.acceptance ?? []).filter((s) => s.trim())), questions: JSON.stringify((i.questions ?? []).filter((s) => s.trim())), created_at: now(), updated_at: now(),
    });
    logEvent(a, 'request', id, 'create', tr('提了需求 {0}', i.title.trim()));
    notify(usersWith('request.triage'), tr('{0}等评审：{1}', i.urgency === 'urgent' ? tr('紧急需求') : tr('新需求'), i.title.trim()), `/request/${id}`, a.id);
    indexEntity('request', id);
    return id;
  });
}
export function patchRequest(a: Actor, id: number, i: Partial<RequestInput>): void {
  const r = get('SELECT * FROM requests WHERE id=?', id) ?? fail(404, tr('没有需求 R-{0}。', id));
  const own = r.submitter_id === a.id && ['new', 'clarify'].includes(r.status);
  if (!own && !can(a, 'request.triage')) fail(403, r.submitter_id === a.id ? tr('需求已经排期，内容要改请在下面留言。') : tr('只有提出人或评审的人能改。'));
  const row: Record<string, any> = { updated_at: now() };
  for (const k of ['title', 'raw', 'detail', 'kind', 'source', 'urgency', 'urgency_reason'] as const) if (i[k] !== undefined) row[k] = i[k];
  if (i.acceptance) row.acceptance = JSON.stringify(i.acceptance.filter((s) => s.trim()));
  if (i.questions) row.questions = JSON.stringify(i.questions.filter((s) => s.trim()));
  tx(() => {
    update('requests', id, row);
    if (i.customer !== undefined) run('UPDATE requests SET customer_id=? WHERE id=?', customerId(i.customer), id);
    if (i.project_id !== undefined) run('UPDATE requests SET project_id=? WHERE id=?', i.project_id, id);
    if (i.expected_date !== undefined) run('UPDATE requests SET expected_date=? WHERE id=?', i.expected_date || null, id);
    logEvent(a, 'request', id, 'update', tr('修改了需求内容'));
    indexEntity('request', id);
  });
}

export interface Decision { action: 'plan' | 'clarify' | 'later' | 'reject'; note?: string; priority?: number; project_id?: number | null; due_date?: string | null; questions?: string[]; tasks?: TaskInput[] }
export function decideRequest(a: Actor, id: number, d: Decision): void {
  need(a, 'request.triage', tr('评审需求'));
  const r = get('SELECT * FROM requests WHERE id=?', id) ?? fail(404, tr('没有需求 R-{0}。', id));
  if (['done', 'accept'].includes(r.status)) fail(409, tr('这个需求已经做完了。'));
  if (d.action !== 'plan' && ['planned', 'doing'].includes(r.status) && get(`SELECT 1 FROM tasks WHERE request_id=? AND status IN ('doing','review','ready','done')`, id)) fail(409, tr('已经有任务开工了，先处理完任务再改决定。'));
  const note = d.note?.trim() ?? '';
  const base = { decided_by: a.id, decided_at: now(), updated_at: now(), decision_note: note };
  tx(() => {
    if (d.action === 'plan') {
      if (!d.tasks?.length) fail(400, tr('至少拆出一件任务，才算排期。'));
      const project_id = d.project_id === undefined ? r.project_id : d.project_id;
      update('requests', id, { ...base, status: ['doing'].includes(r.status) ? 'doing' : 'planned', priority: d.priority ?? 2 });
      run('UPDATE requests SET project_id=? WHERE id=?', project_id, id);
      for (const t of d.tasks) createTask(a, { ...t, project_id, request_id: id, priority: d.priority ?? 2, due_date: t.due_date ?? d.due_date ?? null });
      logEvent(a, 'request', id, 'plan', tr('评审通过，拆成 {0} 件任务', d.tasks.length));
      notify([r.submitter_id], tr('需求已排期：{0}', r.title), `/request/${id}`, a.id);
    } else {
      if (!note && !(d.action === 'clarify' && d.questions?.length)) fail(400, d.action === 'clarify' ? tr('写一下还缺什么信息。') : tr('写一句原因，提需求的人会看到。'));
      const status = { clarify: 'clarify', later: 'later', reject: 'rejected' }[d.action];
      update('requests', id, { ...base, status, questions: d.questions ? JSON.stringify(d.questions.filter((s) => s.trim())) : undefined, closed_at: d.action === 'reject' ? now() : undefined });
      run(`UPDATE tasks SET status='cancelled', done_at=?, updated_at=? WHERE request_id=? AND status IN ('queued','paused')`, now(), now(), id);
      const word = { clarify: tr('需要补充信息'), later: tr('暂缓'), reject: tr('不做') }[d.action];
      logEvent(a, 'request', id, d.action, `${word}${note ? tr('：{0}', note) : ''}`);
      notify([r.submitter_id], tr('{0}：{1}', word, r.title), `/request/${id}`, a.id);
    }
    indexEntity('request', id);
  });
}
/** 提出人补充信息，需求回到待评审。 */
export function replyRequest(a: Actor, id: number, answer: string): void {
  mustSee(a, 'request', id); const r = get('SELECT * FROM requests WHERE id=?', id)!;
  if (r.submitter_id !== a.id && !can(a, 'request.triage')) fail(403, tr('由提出人来补充。'));
  if (!['clarify', 'later', 'rejected'].includes(r.status)) fail(409, tr('这个需求现在不需要补充。'));
  if (!answer.trim()) fail(400, tr('写一下补充的内容。'));
  tx(() => {
    run(`UPDATE requests SET status='new', detail=?, closed_at=NULL, updated_at=? WHERE id=?`, tr('{0}\n\n**补充（{1}）**\n\n{2}', r.detail, a.name, answer.trim()).trim(), now(), id);
    logEvent(a, 'request', id, 'reply', tr('补充了信息，重新等评审'));
    notify([r.decided_by, ...usersWith('request.triage')], tr('需求补充好了：{0}', r.title), `/request/${id}`, a.id);
    indexEntity('request', id);
  });
}
export function confirmRequest(a: Actor, id: number, ok: boolean, note: string): void {
  const r = get('SELECT * FROM requests WHERE id=?', id) ?? fail(404, tr('没有需求 R-{0}。', id));
  if (r.submitter_id !== a.id && !can(a, 'request.triage')) fail(403, tr('由提出人来验收。'));
  if (r.status !== 'accept') fail(409, tr('这个需求还没到验收这一步。'));
  if (!ok && !note.trim()) fail(400, tr('写明哪里不符合要求。'));
  tx(() => {
    if (ok) {
      update('requests', id, { status: 'done', closed_at: now(), updated_at: now() });
      logEvent(a, 'request', id, 'done', tr('验收通过{0}', note.trim() ? tr('：{0}', note.trim()) : ''));
    } else {
      update('requests', id, { status: 'new', updated_at: now(), detail: tr('{0}\n\n**验收没通过（{1}）**\n\n{2}', r.detail, a.name, note.trim()).trim() });
      logEvent(a, 'request', id, 'reopen', tr('验收没通过：{0}', note.trim()));
      notify(usersWith('request.triage'), tr('验收没通过，要重新安排：{0}', r.title), `/request/${id}`, a.id);
    }
    const workers = all<{ assignee_id: number }>('SELECT DISTINCT assignee_id FROM tasks WHERE request_id=?', id).map((x) => x.assignee_id);
    notify(workers, tr('{0}：{1}', ok ? tr('需求验收通过') : tr('验收没通过'), r.title), `/request/${id}`, a.id);
    indexEntity('request', id);
  });
}
/** 评审时给出每个人的空档，帮助决定派给谁。 */
export function capacity() {
  return usersWith('task.work').filter((v, i, arr) => arr.indexOf(v) === i).map((id) => {
    const u = get<{ name: string; title: string }>('SELECT name,title FROM users WHERE id=?', id)!;
    const q = queueOf(id);
    return { id, name: u.name, title: u.title, count: q.length, ...loadOf(q) };
  });
}
