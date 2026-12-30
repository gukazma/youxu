/** 任务、排期队列与插队。核心规则：一个人可以同时做几件，最多 wip_limit 件；没开始的有先后，往前插要有理由和批准。 */
import { tr } from '../shared/i18n.ts';
import { all, get, insert, run, setting, tx, update } from './db.ts';
import { indexEntity } from './search.ts';
import { can, fail, logEvent, need, notify, now, parseList, today, workdayAt, workdaysBetween, type Actor } from './util.ts';
import { usersWith } from './auth.ts';
import { mustSee, sees, seesAll, taskScope } from './scope.ts';

/** ready 是做完了只等发版：不占同时做的名额，也不挡后面的。 */
export type TaskStatus = 'queued' | 'doing' | 'paused' | 'review' | 'ready' | 'done' | 'cancelled';
export interface TaskRow {
  id: number; title: string; detail: string; acceptance: string; project_id: number | null; request_id: number | null;
  assignee_id: number | null; status: TaskStatus; rank: number; priority: number; estimate_days: number | null; estimate_note: string; spent_days: number;
  due_date: string | null; blocked_reason: string | null; result_note: string; inserted: number; created_by: number | null;
  reported: number | null; reported_at: string | null; progress?: number; created_at: string; updated_at: string; active_since: string | null; started_at: string | null; submitted_at: string | null; done_at: string | null;
  ready_at: string | null; release_product: string | null; release_to: string; released_in: string;
}
/** 没写工期的，按这么多个工作日算。 */
export const DEFAULT_DAYS = 5;
/**
 * 任务进度，0 到 100。提交后算 100；没提交前用研发（或他的 AI）报的数；
 * 一次都没报过，就按完成标准勾了几条来算，最多 95。被打回时自动回到最后一次报的数。
 */
export const TASK_PROGRESS = `(CASE WHEN t.status IN ('done','review','ready') THEN 100 ELSE coalesce(t.reported,
  (SELECT min(95, 100 * sum(json_extract(j.value,'$.done')) / count(*)) FROM json_each(t.acceptance) j), 0) END)`;
/** 一组任务的总进度，按估时加权，大任务占得多。没有任务时是 NULL；只要有一件没提交就不会到 100。 */
export const progressOf = (link: string) => `(SELECT CAST(sum(max(0.5, coalesce(t.estimate_days,${DEFAULT_DAYS})) * ${TASK_PROGRESS}) / sum(max(0.5, coalesce(t.estimate_days,${DEFAULT_DAYS}))) + 0.000001 AS INTEGER)
  FROM tasks t WHERE ${link} AND t.status<>'cancelled')`;
const LAST_NOTE = `(SELECT c.body FROM comments c WHERE c.entity='task' AND c.entity_id=t.id AND c.progress IS NOT NULL ORDER BY c.id DESC LIMIT 1)`;
const SELECT = `SELECT t.*, ${TASK_PROGRESS} AS progress, ${LAST_NOTE} AS last_note, p.name AS project_name, r.title AS request_title, r.submitter_id, u.name AS assignee_name,
  (SELECT count(*) FROM interrupts i WHERE i.task_id=t.id AND i.status='pending') AS pending_interrupt
  FROM tasks t LEFT JOIN projects p ON p.id=t.project_id LEFT JOIN requests r ON r.id=t.request_id LEFT JOIN users u ON u.id=t.assignee_id`;
const ORDER = `ORDER BY CASE t.status WHEN 'doing' THEN 0 ELSE 1 END, t.rank, t.id`;

export const wipLimit = () => Math.max(1, setting('wip_limit', 5));
export const strictOrder = () => setting('strict_order', false);
export function taskRow(id: number): TaskRow { return get<TaskRow>('SELECT * FROM tasks WHERE id=?', id) ?? fail(404, tr('没有任务 T-{0}。', id)); }

const spent = (t: TaskRow) => t.spent_days + (t.active_since ? workdaysBetween(t.active_since) : 0);
/**
 * 推算每件任务的开始和完成日期。工期是从开始到做完的工作日，同时做的几件各算各的，不累加；
 * 没开始的按先后，谁先腾出空位就接上。空位数就是同时做的上限；手上已经超过上限的，照实际件数算。
 */
export function forecast<T extends TaskRow>(tasks: T[]): (T & { eta_start: string; eta_end: string; late: boolean })[] {
  const base = new Date(), free: number[] = Array(Math.max(wipLimit(), tasks.filter((t) => t.status === 'doing').length)).fill(0);
  return tasks.map((t) => {
    const need = Math.max(0.5, (t.estimate_days ?? DEFAULT_DAYS) - spent(t)), k = free.indexOf(Math.min(...free));
    const start = free[k], end = start + need;
    free[k] = end;
    const eta_end = workdayAt(base, Math.max(0, Math.ceil(end) - 1));
    return { ...t, eta_start: workdayAt(base, Math.floor(start)), eta_end, late: !!t.due_date && eta_end > t.due_date };
  });
}
export function queueOf(userId: number) {
  return forecast(all<TaskRow>(`${SELECT} WHERE t.assignee_id=? AND t.status IN ('doing','paused','queued') ${ORDER}`, userId));
}
/** 手上的活最晚哪天做完，再派一件的话哪天能开始。 */
export function loadOf(tasks: ReturnType<typeof queueOf>) {
  const next = forecast([...tasks, { id: -1, status: 'queued', estimate_days: DEFAULT_DAYS, spent_days: 0, active_since: null, due_date: null } as unknown as TaskRow]).at(-1)!;
  return { doing: tasks.filter((t) => t.status === 'doing').length, until: tasks.map((t) => t.eta_end).sort().at(-1) ?? null, next_start: next.eta_start };
}
/** 来源需求的标题，看不到那个需求的人不给看。 */
export const hideRequest = <T extends { request_id?: number | null; request_title?: string | null }>(a: Actor, t: T): T => (!t.request_id || seesAll(a) || sees(a, 'request', t.request_id) ? t : { ...t, request_id: null, request_title: null });
/** 领导和管理员看到所有人的；其他人只有自己那一列，和跟自己有关的几件。 */
export function board(a: Actor) {
  const every = seesAll(a), hide = <T extends object>(t: T): T => hideRequest(a, t), workers = usersWith('task.work');
  const people = all<{ id: number; name: string; title: string }>(`SELECT id, name, title FROM users WHERE active=1 ORDER BY id`).filter((u) => workers.includes(u.id) && (every || u.id === a.id));
  return {
    wip_limit: wipLimit(), every,
    pool: every ? all(`${SELECT} WHERE t.assignee_id IS NULL AND t.status IN ('queued','paused') ORDER BY t.priority, t.rank, t.id`).map(hide) : [],
    review: all(`${SELECT} WHERE t.status='review' AND ${taskScope(a)} ORDER BY t.submitted_at`).map(hide),
    shared: every ? [] : all(`${SELECT} WHERE t.status IN ('doing','paused','queued') AND t.assignee_id IS NOT ${Number(a.id)} AND ${taskScope(a)} ORDER BY CASE t.status WHEN 'doing' THEN 0 ELSE 1 END, t.updated_at DESC`).map(hide),
    people: people.map((p) => {
      const tasks = queueOf(p.id);
      return { ...p, tasks: tasks.map((t) => hide(t as any) as typeof t), ...loadOf(tasks) };
    }),
  };
}

export function taskDetail(a: Actor, id: number) {
  mustSee(a, 'task', id);
  const t = hideRequest(a, get(`${SELECT} WHERE t.id=?`, id)!);
  const inQueue = t.assignee_id && ['doing', 'paused', 'queued'].includes(t.status) ? queueOf(t.assignee_id) : [];
  const at = inQueue.findIndex((x) => x.id === id);
  return {
    ...t, acceptance: parseList(t.acceptance), position: at < 0 ? null : at + 1, eta_start: inQueue[at]?.eta_start ?? null, eta_end: inQueue[at]?.eta_end ?? null, late: inQueue[at]?.late ?? false,
    interrupts: all(`SELECT i.*, u.name AS requester, d.name AS decider FROM interrupts i JOIN users u ON u.id=i.requested_by LEFT JOIN users d ON d.id=i.decided_by WHERE i.task_id=? ORDER BY i.id DESC`, id),
    can_review: canReview(a, t),
  };
}

const lastRank = (assignee: number | null) => get<{ r: number }>(`SELECT coalesce(max(rank),0) r FROM tasks WHERE assignee_id IS ? AND status IN ('doing','paused','queued')`, assignee)!.r + 1;
function assertWorker(id: number | null | undefined): void {
  if (id && !usersWith('task.work').includes(id)) fail(400, tr('这个人没有「承接任务」权限，不能派给他。'));
}

export interface TaskInput { title: string; detail?: string; acceptance?: string[]; project_id?: number | null; request_id?: number | null; assignee_id?: number | null; priority?: number; estimate_days?: number | null; estimate_note?: string; due_date?: string | null }
export function createTask(a: Actor, i: TaskInput): number {
  need(a, 'queue.manage', tr('派工与排序'));
  if (!i.title.trim()) fail(400, tr('任务要有标题。'));
  assertWorker(i.assignee_id);
  return tx(() => {
    const id = insert('tasks', {
      title: i.title.trim(), detail: i.detail ?? '', acceptance: JSON.stringify((i.acceptance ?? []).filter((s) => s.trim()).map((text) => ({ text: text.trim(), done: false }))),
      project_id: i.project_id, request_id: i.request_id, assignee_id: i.assignee_id, priority: i.priority ?? 2,
      estimate_days: i.estimate_days ?? DEFAULT_DAYS, estimate_note: i.estimate_note?.trim() || (i.estimate_days ? '' : tr('没填工期，先按默认 {0} 天算。', DEFAULT_DAYS)),
      due_date: i.due_date || null, rank: lastRank(i.assignee_id ?? null), created_by: a.id, created_at: now(), updated_at: now(),
    });
    logEvent(a, 'task', id, 'create', tr('新建任务 {0}', i.title.trim()));
    if (i.assignee_id) notify([i.assignee_id], tr('新任务排进了你的队列：{0}', i.title.trim()), `/task/${id}`, a.id);
    indexEntity('task', id);
    return id;
  });
}
export function patchTask(a: Actor, id: number, i: { title?: string; detail?: string; acceptance?: { text: string; done: boolean }[]; project_id?: number | null; priority?: number; estimate_days?: number | null; estimate_note?: string; due_date?: string | null }): void {
  const t = taskRow(id), days = i.estimate_days === undefined ? undefined : i.estimate_days ?? DEFAULT_DAYS, changed = days !== undefined && days !== t.estimate_days;
  const manage = can(a, 'queue.manage');
  if (!manage && t.assignee_id !== a.id) fail(403, tr('只有任务负责人或派工的人能改这个任务。'));
  if (!manage && (i.priority !== undefined || i.due_date !== undefined || i.project_id !== undefined)) fail(403, tr('优先级、截止日期和所属项目由派工的人改。'));
  const row: Record<string, any> = { updated_at: now() };
  if (i.title !== undefined) row.title = i.title.trim() || fail(400, tr('任务要有标题。'));
  if (i.detail !== undefined) row.detail = i.detail;
  if (i.acceptance) row.acceptance = JSON.stringify(i.acceptance.filter((x) => x.text.trim()).map((x) => ({ text: x.text.trim(), done: !!x.done })));
  if (i.priority !== undefined) row.priority = i.priority;
  // 改了工期又没写新依据的，旧依据就不对了，去掉。
  if (days !== undefined) { row.estimate_days = days; if (changed || i.estimate_note !== undefined) row.estimate_note = i.estimate_note?.trim() ?? ''; }
  const nullable: [string, any][] = [['project_id', i.project_id], ['due_date', i.due_date]];
  update('tasks', id, row);
  for (const [k, v] of nullable) if (v !== undefined) run(`UPDATE tasks SET ${k}=? WHERE id=?`, v === '' ? null : v, id);
  if (changed) logEvent(a, 'task', id, 'estimate', tr('工期从 {0} 天改成 {1} 天{2}', t.estimate_days ?? DEFAULT_DAYS, days, row.estimate_note ? tr('：{0}', row.estimate_note) : ''));
  if (Object.keys(i).some((k) => !['acceptance', 'estimate_days', 'estimate_note'].includes(k))) logEvent(a, 'task', id, 'update', tr('修改了任务内容'));
  indexEntity('task', id);
}

export function startTask(a: Actor, id: number): void {
  const t = taskRow(id);
  if (!t.assignee_id) fail(409, tr('这件任务还没派给人，先在排期里指定负责人。'));
  if (t.assignee_id !== a.id && !can(a, 'queue.manage')) fail(403, tr('只能开始派给自己的任务。'));
  if (t.status === 'doing') return;
  if (!['queued', 'paused'].includes(t.status)) fail(409, tr('这件任务现在不能开始。'));
  if (t.blocked_reason) fail(409, tr('这件任务还卡着：{0}。先解除卡点再开始。', t.blocked_reason));
  const q = queueOf(t.assignee_id);
  const doing = q.filter((x) => x.status === 'doing');
  if (doing.length >= wipLimit()) fail(409, tr('同时最多做 {0} 件，手上没做完的已经有：{1}。先提交一件，或者把在等别人的标成卡住，再开始这件。', wipLimit(), doing.map((x) => `T-${x.id} ${x.title}`).join(tr('、'))));
  const next = q.find((x) => x.status !== 'doing' && !x.blocked_reason);
  if (strictOrder() && next && next.id !== id) fail(409, tr('排在前面的是 T-{0} {1}，要先做它。确实更急的话，请申请插队。', next.id, next.title));
  tx(() => {
    update('tasks', id, { status: 'doing', active_since: now(), started_at: t.started_at ?? now(), updated_at: now() });
    logEvent(a, 'task', id, 'start', t.status === 'paused' ? tr('继续做这件任务') : tr('开始做这件任务'));
    if (t.request_id) run(`UPDATE requests SET status='doing', updated_at=? WHERE id=? AND status='planned'`, now(), t.request_id);
  });
}
/** 停下正在做的任务，并放到排队任务的最前面，之后优先接着做。 */
function suspend(t: TaskRow): void {
  const first = get<{ r: number }>(`SELECT coalesce(min(rank),0) r FROM tasks WHERE assignee_id IS ? AND status IN ('paused','queued')`, t.assignee_id)!.r;
  run(`UPDATE tasks SET status='paused', spent_days=?, active_since=NULL, rank=?, updated_at=? WHERE id=?`, spent(t), first - 1, now(), t.id);
}
/** 报进度。研发的 AI 用得最多；写的话会直接给提需求的人看，所以必须写。 */
export function reportProgress(a: Actor, id: number, i: { progress: number; note: string; done_index?: number[] }): void {
  const t = taskRow(id);
  if (t.assignee_id !== a.id && !can(a, 'queue.manage')) fail(403, tr('只有任务负责人或派工的人能更新进度。'));
  if (t.status !== 'doing') fail(409, t.status === 'review' ? tr('已经提交验证了，不用再报进度。') : tr('只有正在做的任务才能更新进度，先开始这件任务。'));
  if (!Number.isInteger(i.progress) || i.progress < 0 || i.progress > 100) fail(400, tr('进度填 0 到 99 的整数。'));
  if (i.progress === 100) fail(400, tr('做完了请直接提交验证，提交后进度自动变成 100%。'));
  const note = i.note.trim() || fail(400, tr('写一句做到哪了，提需求的人会看到。'));
  const list = parseList(t.acceptance), wrong = (i.done_index ?? []).find((k) => !list[k]);
  if (wrong !== undefined) fail(400, tr('没有第 {0} 条完成标准，编号从 0 开始，一共 {1} 条。', wrong, list.length));
  tx(() => {
    update('tasks', id, { reported: i.progress, reported_at: now(), updated_at: now(), acceptance: i.done_index?.length ? JSON.stringify(list.map((x, k) => ({ ...x, done: x.done || i.done_index!.includes(k) }))) : undefined });
    insert('comments', { entity: 'task', entity_id: id, user_id: a.id, body: note, via: a.via, progress: i.progress, created_at: now() });
    if (t.request_id) update('requests', t.request_id, { updated_at: now() });
    logEvent(a, 'task', id, 'progress', tr('进度 {0}%', i.progress));
  });
}
export function blockTask(a: Actor, id: number, reason: string): void {
  const t = taskRow(id);
  if (t.assignee_id !== a.id && !can(a, 'queue.manage')) fail(403, tr('只有任务负责人或派工的人能标记卡点。'));
  if (!['doing', 'queued', 'paused'].includes(t.status)) fail(409, tr('这件任务现在不能标记卡点。'));
  if (!reason.trim()) fail(400, tr('写一下卡在哪里、在等谁。'));
  tx(() => {
    if (t.status === 'doing') suspend(t);
    update('tasks', id, { blocked_reason: reason.trim(), updated_at: now() });
    logEvent(a, 'task', id, 'block', tr('卡住了：{0}', reason.trim()));
    notify([t.created_by, ...usersWith('queue.manage'), requestOwner(t)], tr('任务卡住：{0}（{1}）', t.title, reason.trim()), `/task/${id}`, a.id);
  });
}
export function unblockTask(a: Actor, id: number): void {
  const t = taskRow(id);
  if (!t.blocked_reason) return;
  tx(() => {
    run('UPDATE tasks SET blocked_reason=NULL, updated_at=? WHERE id=?', now(), id);
    logEvent(a, 'task', id, 'unblock', tr('卡点解除：{0}', t.blocked_reason));
    notify([t.assignee_id], tr('卡点解除，可以继续：{0}', t.title), `/task/${id}`, a.id);
  });
}
const requestOwner = (t: TaskRow) => (t.request_id ? get<{ submitter_id: number }>('SELECT submitter_id FROM requests WHERE id=?', t.request_id)?.submitter_id : null);
function canReview(a: Actor, t: TaskRow): boolean {
  if (t.status !== 'review') return false;
  if (can(a, 'queue.manage')) return true;
  return t.assignee_id !== a.id && (t.created_by === a.id || requestOwner(t) === a.id);
}
export function submitTask(a: Actor, id: number, note: string): void {
  const t = taskRow(id);
  if (t.assignee_id !== a.id && !can(a, 'queue.manage')) fail(403, tr('只能提交自己的任务。'));
  if (t.status !== 'doing') fail(409, tr('只有正在做的任务才能提交。'));
  if (!note.trim()) fail(400, tr('写一下做了什么、代码或成果放在哪里，以后找得到。'));
  tx(() => {
    run(`UPDATE tasks SET status='review', result_note=?, spent_days=?, active_since=NULL, submitted_at=?, updated_at=? WHERE id=?`, note.trim(), spent(t), now(), now(), id);
    logEvent(a, 'task', id, 'submit', tr('做完了，提交验证'));
    notify([t.created_by, requestOwner(t)], tr('等你验证：{0}', t.title), `/task/${id}`, a.id);
    indexEntity('task', id);
  });
}
export function reviewTask(a: Actor, id: number, ok: boolean, note: string): void {
  const t = taskRow(id);
  if (t.status !== 'review') fail(409, tr('这件任务不在待验证状态。'));
  if (!canReview(a, t)) fail(403, tr('由提出需求的人或派工的人来验证。'));
  if (!ok && !note.trim()) fail(400, tr('打回时写明哪里不对。'));
  tx(() => {
    if (ok) {
      update('tasks', id, { status: 'done', done_at: now(), updated_at: now() });
      logEvent(a, 'task', id, 'done', tr('验证通过{0}', note.trim() ? tr('：{0}', note.trim()) : ''));
      notify([t.assignee_id], tr('验证通过：{0}', t.title), `/task/${id}`, a.id);
      if (t.request_id) finishRequest(a, t.request_id, tr('需求做完了，请验收'));
    } else {
      const top = Math.min(0, ...queueOf(t.assignee_id ?? 0).map((x) => x.rank)) - 1;
      update('tasks', id, { status: 'paused', rank: top, updated_at: now() });
      insert('comments', { entity: 'task', entity_id: id, user_id: a.id, body: tr('打回：{0}', note.trim()), via: a.via, created_at: now() });
      logEvent(a, 'task', id, 'reject', tr('打回重做：{0}', note.trim()));
      notify([t.assignee_id], tr('被打回，排到了队列最前：{0}', t.title), `/task/${id}`, a.id);
    }
  });
}
/** 任务都结束了，需求就进入待验收，并通知提出人。还有没结束的返回 false。 */
function finishRequest(a: Actor | null, id: number, say: string): boolean {
  if (get(`SELECT 1 FROM tasks WHERE request_id=? AND status NOT IN ('done','cancelled')`, id)) return false;
  const r = get<{ title: string; submitter_id: number }>('SELECT title, submitter_id FROM requests WHERE id=?', id)!;
  run(`UPDATE requests SET status='accept', updated_at=? WHERE id=? AND status IN ('planned','doing')`, now(), id);
  logEvent(a, 'request', id, 'accept', tr('任务全部完成，等提出人验收'));
  notify([r.submitter_id], tr('{0}：{1}', say, r.title), `/request/${id}`);
  return true;
}

/* ---------- 待发版 ---------- */
/** 做完了、代码进了主线，只等发版。不用先轮到“正在做”；等验证的由验证的人来标，等于通过。已经待发版的再调一次，就是改计划。 */
export function markReady(a: Actor, id: number, i: { note?: string; product?: string | null; version?: string }): void {
  const t = taskRow(id), again = t.status === 'ready', note = i.note?.trim() || t.result_note;
  if (t.status === 'review') { if (!canReview(a, t)) fail(403, tr('已经提交验证了，由提出需求的人或派工的人来标。')); } else if (t.assignee_id !== a.id && !can(a, 'queue.manage')) fail(403, tr('只有任务负责人或派工的人能标成待发版。'));
  if (!['queued', 'doing', 'paused', 'review', 'ready'].includes(t.status)) fail(409, tr('这件任务已经结束了。'));
  if (!note) fail(400, tr('写一下做了什么、代码在哪里，以后找得到。'));
  tx(() => {
    const plan = { release_product: i.product === undefined ? t.release_product : i.product, release_to: i.version === undefined ? t.release_to : i.version.trim() };
    run(`UPDATE tasks SET status='ready', result_note=?, blocked_reason=NULL, spent_days=?, active_since=NULL, ready_at=?, release_product=?, release_to=?, updated_at=? WHERE id=?`, note, spent(t), again ? t.ready_at : now(), plan.release_product, plan.release_to, now(), id);
    if (!again) {
      run(tr('UPDATE interrupts SET status=\'rejected\', decision_note=\'任务已经做完\', decided_by=?, decided_at=? WHERE task_id=? AND status=\'pending\''), a.id, now(), id);
      if (t.request_id) run(`UPDATE requests SET status=CASE status WHEN 'planned' THEN 'doing' ELSE status END, updated_at=? WHERE id=?`, now(), t.request_id);
      if (t.status === 'review') notify([t.assignee_id], tr('验证通过，等发版：{0}', t.title), `/task/${id}`, a.id);
    }
    logEvent(a, 'task', id, 'ready', again ? tr('发版计划改成：{0}', plan.release_to || tr('下个版本')) : tr('已完成，待发版{0}', plan.release_to ? tr('，预计随 {0} 发布', plan.release_to) : ''));
    indexEntity('task', id);
  });
}
/** 发现还没做完，放回队列最前面。 */
export function undoReady(a: Actor, id: number, reason: string): void {
  const t = taskRow(id);
  if (t.assignee_id !== a.id && !can(a, 'queue.manage')) fail(403, tr('只有任务负责人或派工的人能退回。'));
  if (t.status !== 'ready') fail(409, tr('这件任务不在待发版状态。'));
  if (!reason.trim()) fail(400, tr('写一下还差什么。'));
  tx(() => {
    const top = get<{ r: number }>(`SELECT coalesce(min(rank),0) r FROM tasks WHERE assignee_id IS ? AND status IN ('paused','queued')`, t.assignee_id)!.r - 1;
    run(`UPDATE tasks SET status='paused', rank=?, ready_at=NULL, updated_at=? WHERE id=?`, top, now(), id);
    logEvent(a, 'task', id, 'reject', tr('还没做完，退回继续做：{0}', reason.trim())); notify([t.assignee_id], tr('还没做完，排到了队列最前：{0}', t.title), `/task/${id}`, a.id);
  });
}
/** 版本发出去了。a 为空是系统按版本页自动转的。同一个需求、同一个人，一次只通知一条。 */
export function releaseTasks(a: Actor | null, ids: number[], version: string): void {
  const v = version.trim() || fail(400, tr('写上随哪个版本发布的。')), list = [...new Set(ids)].map(taskRow);
  if (!list.length) fail(400, tr('至少选一件任务。'));
  for (const t of list) { if (a && t.assignee_id !== a.id && !can(a, 'queue.manage')) fail(403, tr('T-{0} 不是你的任务，由负责人或派工的人来标。', t.id)); if (t.status !== 'ready') fail(409, tr('T-{0} {1} 不在待发版状态。', t.id, t.title)); }
  tx(() => {
    const say = tr('已随 {0} 发布', v), by = new Map<number, TaskRow[]>(), add = (uid: number | null, t: TaskRow) => { if (uid) by.set(uid, [...(by.get(uid) ?? []), t]); };
    for (const t of list) {
      run(`UPDATE tasks SET status='done', done_at=?, released_in=?, updated_at=? WHERE id=?`, now(), v, now(), t.id); logEvent(a, 'task', t.id, 'done', say); indexEntity('task', t.id);
      const owner = requestOwner(t); if (t.assignee_id !== owner) add(t.assignee_id, t); if (!t.request_id && t.created_by !== t.assignee_id) add(t.created_by, t);
    }
    for (const rid of new Set(list.map((t) => t.request_id))) if (rid && !finishRequest(a, rid, tr('{0}，请验收', say))) { const l = list.filter((t) => t.request_id === rid); update('requests', rid, { updated_at: now() }); notify([requestOwner(l[0])], tr('{0}：{1}', say, l.map((t) => t.title).join(tr('、'))), `/request/${rid}`, a?.id); }
    for (const [uid, l] of by) notify([uid], tr('{0}：{1}', say, l.map((t) => t.title).join(tr('、'))), l.length > 1 ? '/queue' : `/task/${l[0].id}`, a?.id);
  });
}
export function cancelTask(a: Actor, id: number, reason: string): void {
  need(a, 'queue.manage', tr('派工与排序'));
  const t = taskRow(id);
  if (['done', 'cancelled'].includes(t.status)) fail(409, tr('这件任务已经结束了。'));
  if (!reason.trim()) fail(400, tr('写一下为什么取消。'));
  tx(() => {
    run(`UPDATE tasks SET status='cancelled', active_since=NULL, done_at=?, updated_at=? WHERE id=?`, now(), now(), id);
    run(tr('UPDATE interrupts SET status=\'rejected\', decision_note=\'任务已取消\', decided_by=?, decided_at=? WHERE task_id=? AND status=\'pending\''), a.id, now(), id);
    logEvent(a, 'task', id, 'cancel', tr('取消任务：{0}', reason.trim()));
    notify([t.assignee_id, requestOwner(t)], tr('任务取消了：{0}', t.title), `/task/${id}`, a.id);
  });
}

/** 调整顺序或改派。index 是在“还没开始的任务”里的位置，正在做的那件不受影响。 */
export function moveTask(a: Actor, id: number, assignee: number | null, index: number): void {
  need(a, 'queue.manage', tr('派工与排序'));
  const t = taskRow(id);
  if (t.status === 'doing') fail(409, tr('正在做的任务不能拖动。要打断它，请走插队。'));
  if (!['queued', 'paused'].includes(t.status)) fail(409, tr('这件任务不在排期里。'));
  assertWorker(assignee);
  tx(() => {
    const rest = all<{ id: number }>(`SELECT t.id FROM tasks t WHERE t.assignee_id IS ? AND t.status IN ('queued','paused') AND t.id<>? ORDER BY t.rank, t.id`, assignee, id).map((x) => x.id);
    rest.splice(Math.max(0, Math.min(index, rest.length)), 0, id);
    run('UPDATE tasks SET assignee_id=?, updated_at=? WHERE id=?', assignee, now(), id);
    rest.forEach((tid, i) => run('UPDATE tasks SET rank=? WHERE id=?', i + 1, tid));
    if (t.assignee_id !== assignee) {
      const name = assignee ? get<{ name: string }>('SELECT name FROM users WHERE id=?', assignee)!.name : tr('待分配');
      logEvent(a, 'task', id, 'assign', tr('改派给 {0}', name));
      notify([assignee], tr('新任务排进了你的队列：{0}', t.title), `/task/${id}`, a.id);
      if (t.assignee_id) notify([t.assignee_id], tr('任务转给了别人：{0}', t.title), `/task/${id}`, a.id);
    } else logEvent(a, 'task', id, 'order', tr('调整到第 {0} 位', rest.indexOf(id) + 1));
  });
}

/* ---------- 插队 ---------- */
export type Mode = 'after' | 'now';
function insertedQueue(t: TaskRow, mode: Mode): TaskRow[] {
  const q = all<TaskRow>(`${SELECT} WHERE t.assignee_id=? AND t.status IN ('doing','paused','queued') ${ORDER}`, t.assignee_id).filter((x) => x.id !== t.id);
  const doing = mode === 'after' ? q.filter((x) => x.status === 'doing') : [];
  return [...doing, t, ...q.filter((x) => !doing.includes(x))];
}
/** 插队的代价：哪些任务会往后推、推到哪天、会不会因此误期。 */
export function interruptImpact(taskId: number, mode: Mode) {
  const t = taskRow(taskId);
  if (!t.assignee_id) return { target_eta: null, moved: [], doing: null };
  const before = new Map(queueOf(t.assignee_id).map((x) => [x.id, x]));
  const after = forecast(insertedQueue(t, mode));
  const moved = after.filter((x) => x.id !== taskId && before.has(x.id) && x.eta_end > before.get(x.id)!.eta_end)
    .map((x) => ({ id: x.id, title: x.title, from: before.get(x.id)!.eta_end, to: x.eta_end, due_date: x.due_date, becomes_late: x.late && !before.get(x.id)!.late }));
  // 还有空位就不用打断谁；满了才停下排在最后的那件。
  const active = [...before.values()].filter((x) => x.status === 'doing'), doing = mode === 'now' && active.length >= wipLimit() ? active.at(-1) : undefined;
  return { target_eta: after.find((x) => x.id === taskId)!.eta_end, target_before: before.get(taskId)?.eta_end ?? null, moved, doing: doing ? { id: doing.id, title: doing.title } : null };
}
/** 给申请人看的代价：别人手上是什么活，只有领导和做的人看得到，其他人只看到推迟几件、推到哪天。 */
export function impactFor(a: Actor, taskId: number, mode: Mode) {
  mustSee(a, 'task', taskId); const x = interruptImpact(taskId, mode);
  if (seesAll(a) || taskRow(taskId).assignee_id === a.id) return x;
  const name = <T extends { id: number; title: string }>(t: T): T => (sees(a, 'task', t.id) ? t : { ...t, title: tr('另一件任务') });
  return { ...x, moved: x.moved.map((m) => name(m)), doing: x.doing && name(x.doing) };
}
export function requestInterrupt(a: Actor, taskId: number, reason: string, mode: Mode): { approved: boolean } {
  need(a, 'interrupt.request', tr('申请插队')); mustSee(a, 'task', taskId);
  const t = taskRow(taskId);
  if (!t.assignee_id) fail(409, tr('这件任务还没派给人，直接排到前面就行，不用插队。'));
  if (!['queued', 'paused'].includes(t.status)) fail(409, tr('这件任务不在排队，不需要插队。'));
  if (reason.trim().length < 4) fail(400, tr('写清楚为什么必须现在做，批准的人要靠它判断。'));
  if (get(`SELECT 1 FROM interrupts WHERE task_id=? AND status='pending'`, taskId)) fail(409, tr('这件任务已经有一个插队申请在等批准。'));
  return tx(() => {
    const id = insert('interrupts', { task_id: taskId, reason: reason.trim(), requested_by: a.id, mode, created_at: now() });
    logEvent(a, 'task', taskId, 'interrupt', tr('申请插队：{0}', reason.trim()));
    if (can(a, 'interrupt.approve')) { decideInterrupt(a, id, true, mode, ''); return { approved: true }; }
    notify(usersWith('interrupt.approve'), tr('有人申请插队：{0}', t.title), '/queue', a.id);
    return { approved: false };
  });
}
export function decideInterrupt(a: Actor, id: number, ok: boolean, mode: Mode, note: string): void {
  need(a, 'interrupt.approve', tr('批准插队'));
  const it = get<{ id: number; task_id: number; status: string; requested_by: number }>('SELECT * FROM interrupts WHERE id=?', id) ?? fail(404, tr('没有这个插队申请。'));
  if (it.status !== 'pending') fail(409, tr('这个申请已经处理过了。'));
  const t = taskRow(it.task_id);
  tx(() => {
    if (!ok) {
      if (!note.trim()) fail(400, tr('不同意的话写一句原因。'));
      update('interrupts', id, { status: 'rejected', decided_by: a.id, decided_at: now(), decision_note: note.trim() });
      logEvent(a, 'task', t.id, 'interrupt_no', tr('没同意插队：{0}', note.trim()));
      notify([it.requested_by], tr('插队没通过，按原顺序做：{0}', t.title), `/task/${t.id}`, a.id);
      return;
    }
    if (!['queued', 'paused'].includes(t.status) || !t.assignee_id) fail(409, tr('这件任务已经不在排队了。'));
    const impact = interruptImpact(t.id, mode);
    const order = insertedQueue(t, mode).filter((x) => mode === 'now' || x.status !== 'doing').map((x) => x.id);
    let displaced: number | null = null;
    if (mode === 'now' && impact.doing) {
      displaced = impact.doing.id;
      suspend(taskRow(displaced));
      logEvent(a, 'task', displaced, 'displaced', tr('被 T-{0} {1} 打断', t.id, t.title));
    }
    order.forEach((tid, i) => run('UPDATE tasks SET rank=? WHERE id=?', i + 1, tid));
    update('tasks', t.id, { inserted: 1, updated_at: now() });
    update('interrupts', id, { status: 'approved', mode, displaced_task_id: displaced, delayed: impact.moved.length, decided_by: a.id, decided_at: now(), decision_note: note.trim() });
    logEvent(a, 'task', t.id, 'interrupt_yes', mode === 'now' ? tr('同意插队，现在就做') : tr('同意插队，排到最前面'));
    notify([t.assignee_id], mode === 'now' ? tr('现在就做：{0}', t.title) : tr('有空位就先做：{0}', t.title), `/task/${t.id}`, a.id);
    notify([it.requested_by], tr('插队通过：{0}', t.title), `/task/${t.id}`, a.id);
  });
}
export function interrupts(a: Actor, status?: string) {
  const mine = seesAll(a) || can(a, 'interrupt.approve') ? '1=1' : `(i.requested_by=${Number(a.id)} OR t.assignee_id=${Number(a.id)})`;
  return all(`SELECT i.*, t.title, t.assignee_id, w.name AS assignee_name, u.name AS requester, d.name AS decider, p.name AS project_name
    FROM interrupts i JOIN tasks t ON t.id=i.task_id JOIN users u ON u.id=i.requested_by LEFT JOIN users w ON w.id=t.assignee_id
    LEFT JOIN users d ON d.id=i.decided_by LEFT JOIN projects p ON p.id=t.project_id WHERE (? IS NULL OR i.status=?) AND ${mine} ORDER BY i.id DESC LIMIT 100`, status, status);
}
export const isToday = (iso: string) => iso.slice(0, 10) === today();
export { SELECT as TASK_SELECT };
