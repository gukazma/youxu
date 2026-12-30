/**
 * 编程工具能替本人做的日常操作：提需求、评审、派工、改工期、调顺序、验收这些。
 * 每一项都调网页用的同一个函数，权限也在那里判断，这里不另写规则，也不多给。
 * 不开放：账号和角色、系统设置、密码和令牌、聊天、往归档里存取权限不同的文件。
 */
import { tr } from '../shared/i18n.ts';
import { z } from 'zod';
import { comment } from './access.ts';
import { all, get } from './db.ts';
import * as explore from './explore.ts';
import { home } from './home.ts';
import * as kb from './kb.ts';
import * as lessons from './lessons.ts';
import { PIC, claimDrafts, withPictures } from './media.ts';
import { fileList } from './read.ts';
import * as reqs from './requests.ts';
import * as scope from './scope.ts';
import * as shipping from './shipping.ts';
import * as tasks from './tasks.ts';
import { can, fail, type Actor } from './util.ts';

export type AddTool = (name: string, description: string, shape: z.ZodRawShape, readOnly: boolean, fn: (i: any) => unknown | Promise<unknown>, risky?: boolean) => void;
export const TASK_STATUS: Record<string, string> = { queued: tr('排队'), doing: tr('正在做'), paused: tr('暂停'), review: tr('待验证'), ready: tr('已完成 · 待发版'), done: tr('已完成'), cancelled: tr('已取消') };
export const statusOf = (t: { status: string; released_in?: string }) => (t.status === 'done' && t.released_in ? tr('已发布') : TASK_STATUS[t.status]);
const REQ_STATUS: Record<string, string> = { new: tr('待评审'), clarify: tr('待补充'), planned: tr('已排期'), doing: tr('进行中'), accept: tr('待验收'), done: tr('已完成'), later: tr('暂缓'), rejected: tr('不做') };
const n = z.number().int(), when = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).describe(tr('YYYY-MM-DD，填空字符串表示去掉'));
const days = z.number().min(0.5).max(200).describe(tr('工期，从开始到提交验证的工作日。先用 estimate_basis 看依据；不填按默认 {0} 天', tasks.DEFAULT_DAYS)), why = z.string().max(500).describe(tr('工期的依据，一两句话，大家都看得到'));
const priority = n.min(0).max(3).describe(tr('0 最高，1 高，2 普通，3 低'));
const confirmed = z.boolean().optional().describe(tr('第一次不要填。把返回的影响告诉用户，他明确同意后再填 true'));
const KIND = z.enum(['feature', 'bug', 'change', 'delivery', 'consult']).describe(tr('feature 新功能；bug 缺陷；change 修改；delivery 部署交付；consult 咨询'));
const plan = z.object({ title: z.string().max(200), detail: z.string().optional(), acceptance: z.array(z.string()).max(100).optional().describe(tr('怎样算做完，每条都能检验')), assignee_id: n.optional().describe(tr('派给谁，来自 list_people；拿不准就不填')), estimate_days: days.optional(), estimate_note: why.optional(), due_date: when.optional() });

/** 影响别人或不好撤回的事，先说明影响，用户同意后才做。 */
const hold = (i: { confirmed?: boolean }, effect: string): string | null => (i.confirmed === true ? null : tr('还没有执行。{0}\n把这些告诉用户，他明确同意后，带上 confirmed: true 再调一次。', effect));
const T = (t: any) => `T-${t.id}「${t.title}」`;
const line = (t: any) => ({ id: t.id, title: t.title, status: statusOf(t), released_in: t.released_in || undefined, planned_release: (t.status === 'ready' && t.release_to) || undefined, progress: `${t.progress}%`, days: t.estimate_days, start: t.status === 'doing' ? undefined : t.eta_start, eta: t.eta_end, due: t.due_date, late: t.late || undefined, blocked: t.blocked_reason, project: t.project_name, request: t.request_title });
const name = (id: number | null | undefined) => (id ? get<{ name: string }>('SELECT name FROM users WHERE id=?', id)?.name ?? fail(400, tr('没有编号 {0} 的人，用 list_people 查。', id)) : tr('待分配'));
const reqLine = (r: any) => ({ id: r.id, title: r.title, status: r.ready ? tr('已完成 · 待发版') : REQ_STATUS[r.status], customer: r.customer_name, project: r.project_name, submitter: r.submitter_name, urgent: r.urgency === 'urgent' ? r.urgency_reason || true : undefined, expected: r.expected_date, progress: r.progress === null ? undefined : `${r.progress}%`, tasks: r.task_total ? `${r.task_done}/${r.task_total}` : undefined, blocked: r.blocked, created_at: r.created_at });

export function workTools(a: Actor, tool: AddTool): void {
  const triage = can(a, 'request.triage'), manage = can(a, 'queue.manage');

  /* ---------- 看 ---------- */
  tool('my_todo', tr('现在有哪些事在等我处理：待评审的需求、插队申请、等我验证的任务、我提的需求，还有卡住、会延期和找不到的东西。'), {}, true, () => {
    const h = home(a);
    return { to_triage: h.triage.map(reqLine), interrupts: h.interrupts.map((i: any) => ({ interrupt_id: i.id, task: `T-${i.task_id} ${i.title}`, assignee: i.assignee_name, by: i.requester, reason: i.reason })), to_review: h.to_review.map((t: any) => ({ id: t.id, title: t.title, by: t.assignee_name, result: t.result_note })), to_confirm: h.my_requests.filter((r: any) => r.status === 'accept').map(reqLine), my_requests: h.my_requests.filter((r: any) => r.status !== 'accept').map(reqLine), blocked: h.blocked.map((t: any) => ({ id: t.id, title: t.title, who: t.assignee_name, reason: t.blocked_reason })), late: h.late.map((t: any) => ({ id: t.id, title: t.title, who: t.assignee_name, eta: t.eta_end, due: t.due_date })), missing: h.missing, notices: all('SELECT title, link, created_at FROM notices WHERE user_id=? AND read_at IS NULL ORDER BY id DESC LIMIT 20', a.id) };
  });
  tool('list_people', tr('团队里有谁、什么角色、能不能承接任务，手上在做几件、排了几件，最晚哪天做完，再派一件哪天能开始。派工前先看这个。别人手上有多少活，只有领导和管理员看得到。'), {}, true, () => {
    const load = new Map(tasks.board(a).people.map((p) => [p.id, p])), roles = all<{ user_id: number; name: string }>('SELECT ur.user_id, r.name FROM user_roles ur JOIN roles r ON r.id=ur.role_id ORDER BY r.id');
    return all<{ id: number; name: string; title: string }>('SELECT id, name, title FROM users WHERE active=1 ORDER BY id').map((u) => { const p = load.get(u.id); return { id: u.id, name: u.name, title: u.title, roles: roles.filter((r) => r.user_id === u.id).map((r) => r.name), can_take_tasks: !!p, ...(p ? { doing: p.doing, queued: p.tasks.length - p.doing, busy_until: p.until, next_start: p.next_start } : {}) }; });
  });
  tool('team_board', tr('排期：正在做的几件和各自的进度，后面排着什么，还有待分配和待验证的任务。领导和管理员看到整个团队的，其他人只看到自己的，和跟自己有关的。'), {}, true, () => { const b = shipping.board(a); return { waiting_release: b.ready.map((t: any) => ({ id: t.id, title: t.title, who: t.assignee_name, planned: [t.release_name, t.release_to].filter(Boolean).join(' ') || undefined, maybe_released_in: t.release_hint ?? undefined })), limit_per_person: b.wip_limit, people: b.people.map((p) => ({ id: p.id, name: p.name, busy_until: p.until, tasks: p.tasks.map(line) })), related_to_me: b.shared.map((t: any) => ({ ...line(t), who: t.assignee_name })), unassigned: b.pool.map(line), waiting_review: b.review.map((t: any) => ({ id: t.id, title: t.title, who: t.assignee_name })) }; });
  tool('list_requests', tr('查需求。不填条件就是还没结束的。只返回本人看得到的。'), { status: z.enum(['open', 'new', 'clarify', 'planned', 'doing', 'accept', 'done', 'later', 'rejected', 'all']).optional().describe(tr('默认 open，没结束的都算')), query: z.string().optional().describe(tr('标题、客户、提出人或项目里的字')), mine: z.boolean().optional().describe(tr('只看我提的')) }, true, ({ status = 'open', query, mine }) => {
    const l = reqs.listRequests(a).filter((r) => (status === 'all' || (status === 'open' ? !['done', 'rejected'].includes(r.status) : r.status === status)) && (!mine || r.submitter_id === a.id) && (!query || `${r.title} ${r.customer_name ?? ''} ${r.submitter_name} ${r.project_name ?? ''}`.toLowerCase().includes(query.toLowerCase())));
    return l.length ? { total: l.length, requests: l.slice(0, 50).map(reqLine) } : tr('没有符合的需求。');
  });
  tool('get_request', tr('读一个需求的全文：原话、说明、完成标准、待确认的问题、拆出的任务和进度、讨论、附件。'), { request_id: n }, true, ({ request_id }) => {
    const r = reqs.requestDetail(a, request_id);
    return { ...reqLine(r), kind: r.kind, priority: r.priority, original: r.raw, detail: r.detail, acceptance: r.acceptance, questions: r.questions, decision: r.decision_note, eta: r.eta, task_list: r.tasks.map((t: any) => ({ ...line(t), assignee: t.assignee_name })), updates: r.updates.slice(0, 10).map((u: any) => ({ at: u.created_at, who: u.who, task_id: u.task_id, progress: `${u.progress}%`, note: u.body })), comments: all(`SELECT u.name AS who, c.body, c.created_at AS at FROM comments c JOIN users u ON u.id=c.user_id WHERE c.entity='request' AND c.entity_id=? ORDER BY c.id`, request_id), files: fileList('request', request_id) };
  });
  tool('get_project', tr('看一个项目的任务、需求、文档和归档清单。'), { project_id: n }, true, ({ project_id }) => { const p = kb.projectDetail(a, project_id); return { id: p.id, name: p.name, customer: p.customer_name, lead: p.lead_name, status: p.status, due: p.due_date, summary: p.summary, progress: p.progress === null ? null : `${p.progress}%`, tasks: p.tasks.slice(0, 60).map((t: any) => ({ ...line(t), assignee: t.assignee_name })), requests: p.requests.slice(0, 40).map((r: any) => ({ id: r.id, title: r.title, status: REQ_STATUS[r.status] })), docs: p.docs.slice(0, 40).map((d: any) => ({ id: d.id, title: d.title })), checklist: p.checklist.map((c: any) => ({ item: c.label, ok: c.ok, hint: c.ok ? undefined : c.hint })) }; });

  /* ---------- 需求 ---------- */
  const fields = { title: z.string().max(200), detail: z.string().describe('Markdown'), raw: z.string().optional().describe(tr('客户或同事的原话，原样放进来')), kind: KIND.optional(), customer: z.string().max(100).optional(), project_id: n.optional(), acceptance: z.array(z.string()).max(100).optional().describe(tr('怎样算做完，每条都能检验')), questions: z.array(z.string()).max(100).optional().describe(tr('动手前要问清楚的问题')), urgency: z.enum(['low', 'normal', 'urgent']).optional(), urgency_reason: z.string().max(2000).optional().describe(tr('标 urgent 时必填：为什么急，最晚哪天要')), expected_date: when.optional() };
  if (can(a, 'request.create')) {
    tool('create_request', tr('提一个新需求，进入待评审。开发中发现的新问题也从这里提，不要直接开工。'), { ...fields, source: z.enum(['customer', 'sales', 'leader', 'internal']).optional().describe(tr('谁提的，默认 internal')), suggest_days: z.number().min(0.5).max(200).optional().describe(tr('建议工期，给评审的人参考')), suggest_reason: z.string().max(500).optional() }, false, ({ suggest_days, suggest_reason, ...i }) => { const id = reqs.createRequest(a, { source: 'internal', ...i, detail: suggest_days ? tr('{0}\n\n**建议工期**：{1} 个工作日{2}', i.detail, suggest_days, suggest_reason ? tr('，{0}', suggest_reason) : '') : i.detail }); claimDrafts(a, 'request', id, i.detail); return tr('已提交 R-{0}，等待评审。{1}', id, triage ? tr('用户自己就能评审，可以接着用 decide_request 排期。') : ''); });
    tool('update_request', tr('修改需求的内容。自己提的、还没排期的能改；能评审的人随时能改。只填要改的。'), { request_id: n, ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, (v as z.ZodType).optional()])) }, false, ({ request_id, ...i }) => { reqs.patchRequest(a, request_id, i); claimDrafts(a, 'request', request_id, i.detail); return tr('R-{0} 已修改。', request_id); });
  }
  tool('reply_request', tr('补充被退回的需求，它会重新进入待评审。'), { request_id: n, answer: z.string() }, false, ({ request_id, answer }) => { reqs.replyRequest(a, request_id, answer); return tr('已补充，R-{0} 重新等评审。', request_id); });
  tool('confirm_request', tr('需求做完后由提出人验收，通过或不通过。这是用户自己的判断，要他明确说了才能调。'), { request_id: n, ok: z.boolean(), note: z.string().optional().describe(tr('不通过时写明哪里不符合')), confirmed }, false, (i) => {
    const r = reqs.requestDetail(a, i.request_id), stop = hold(i, tr('要把 R-{0}「{1}」标成{2}。完成标准：{3}。', r.id, r.title, i.ok ? tr('验收通过，需求就此结束') : tr('验收不通过，退回重新安排'), r.acceptance.join(tr('；')) || tr('没写')));
    if (stop) return stop; reqs.confirmRequest(a, r.id, i.ok, i.note ?? ''); return i.ok ? tr('已验收通过。') : tr('已退回，重新等评审。');
  }, true);
  if (triage) tool('decide_request', tr('评审需求。plan 排期：拆成任务，写清完成标准、派给谁和工期；clarify 退回补充；later 暂缓；reject 不做。'), {
    request_id: n, action: z.enum(['plan', 'clarify', 'later', 'reject']), tasks: z.array(plan).max(30).optional().describe(tr('plan 时必填，按先后顺序')), priority: priority.optional(), project_id: n.optional(), due_date: when.optional().describe(tr('整个需求的截止日期')), note: z.string().max(5000).optional().describe(tr('暂缓和不做要写原因，提出人会看到')), questions: z.array(z.string()).max(100).optional().describe(tr('clarify 时要问清楚的问题')), confirmed,
  }, false, ({ request_id, confirmed: c, ...d }) => {
    const r = reqs.requestDetail(a, request_id);
    if (['later', 'reject'].includes(d.action)) { const open = r.tasks.filter((t: any) => ['queued', 'paused'].includes(t.status)), stop = hold({ confirmed: c }, tr('要把 R-{0}「{1}」标成{2}，{3} 会收到通知和原因{4}。', r.id, r.title, d.action === 'later' ? tr('暂缓') : tr('不做'), r.submitter_name, open.length ? tr('，还会取消没开始的 {0} 件任务：{1}', open.length, open.map(T).join(tr('、'))) : '')); if (stop) return stop; }
    reqs.decideRequest(a, request_id, d);
    if (d.action !== 'plan') return tr('R-{0} 已标成{1}。', request_id, { clarify: tr('待补充'), later: tr('暂缓'), reject: tr('不做') }[d.action as string]);
    return { done: tr('R-{0} 已排期', request_id), tasks: reqs.requestDetail(a, request_id).tasks.map((t: any) => ({ ...line(t), assignee: t.assignee_name })) };
  }, true);
  tool('comment', tr('在需求或任务下留言，参与的人会收到通知。'), { on: z.enum(['request', 'task']), id: n, body: z.string(), images: z.array(z.object({ file_id: n, caption: z.string().max(100).optional() })).max(PIC.count).optional().describe(tr('upload_image 传好的图')) }, false, ({ on, id, body, images }) => { if (!body.trim()) fail(400, tr('写点内容再发。')); comment(a, on, id, withPictures(a, on, id, body, images)); return tr('已留言。'); });

  tool('set_viewers', tr('指定谁能看一件任务、一个需求或项目。默认只有相关的人、领导和管理员看得到。名单整份替换，空数组表示谁都不额外给看。自己负责、自己提的才能设。'), { on: z.enum(['task', 'request', 'project']), id: n, user_ids: z.array(n).max(300).describe(tr('来自 list_people')), confirmed }, false, ({ on, id, user_ids, confirmed: c }) => {
    scope.mustSee(a, on, id); const had = scope.viewers(on, id), stop = hold({ confirmed: c }, tr('要让这些人能看到 {0}{1}，包括进度、讨论和附件：{2}。现在额外能看的：{3}。', { task: 'T-', request: 'R-', project: tr('项目 ') }[on as string], id, user_ids.map(name).join(tr('、')) || tr('没有额外的人'), had.map((v) => v.name).join(tr('、')) || tr('没有')));
    if (stop) return stop; scope.share(a, on, id, user_ids); return tr('已保存。');
  }, true);

  /* ---------- 任务和排期 ---------- */
  const own = can(a, 'task.work') || manage;
  if (own) tool('edit_task', tr('修改任务：标题、说明、完成标准、工期。能派工的人还能改优先级、项目和截止日期。只填要改的。预计完成日期由工期推算，要改它就改工期。'), { task_id: n, title: z.string().max(200).optional(), detail: z.string().optional(), acceptance: z.array(z.string()).max(100).optional().describe(tr('整份替换；文字没变的会保留是否已勾')), estimate_days: days.optional(), estimate_note: why.optional(), priority: priority.optional(), project_id: n.optional(), due_date: when.optional() }, false, ({ task_id, acceptance, ...i }) => {
    const was = tasks.taskDetail(a, task_id);
    if (i.estimate_days !== undefined && i.estimate_days !== was.estimate_days && !i.estimate_note?.trim()) fail(400, tr('改工期要在 estimate_note 写一句依据，大家才知道为什么是这个数。'));
    tasks.patchTask(a, task_id, { ...i, ...(acceptance ? { acceptance: acceptance.map((text: string) => ({ text, done: was.acceptance.find((x: any) => x.text === text.trim())?.done ?? false })) } : {}) }); claimDrafts(a, 'task', task_id, i.detail);
    return { done: tr('已修改'), task: line(tasks.taskDetail(a, task_id)) };
  });
  if (manage) {
    tool('create_task', tr('直接加一件任务，不经过需求。有客户或同事提出来的，应该走 create_request。'), { ...plan.shape, priority: priority.optional(), project_id: n.optional() }, false, (i) => { const id = tasks.createTask(a, i); claimDrafts(a, 'task', id, i.detail); return { done: tr('已加入 T-{0}', id), task: line(tasks.taskDetail(a, id)) }; });
    tool('assign_task', tr('把还没开始的任务派给某个人，或调整它在队列里的先后。正在做的不能转。'), { task_id: n, assignee_id: n.nullable().describe(tr('来自 list_people；null 表示放回待分配')), position: n.min(1).optional().describe(tr('排在他没开始的任务里第几个，不填就排最后')), confirmed }, false, ({ task_id, assignee_id, position, confirmed: c }) => {
      const t = tasks.taskDetail(a, task_id), to = name(assignee_id);
      if (t.assignee_id && t.assignee_id !== assignee_id && t.assignee_id !== a.id) { const stop = hold({ confirmed: c }, tr('要把 {0} 从 {1} 手里转给 {2}，两个人都会收到通知。', T(t), t.assignee_name, to)); if (stop) return stop; }
      tasks.moveTask(a, task_id, assignee_id, position ? position - 1 : 9999); return { done: assignee_id ? tr('已派给 {0}', to) : tr('已放回待分配'), task: line(tasks.taskDetail(a, task_id)) };
    }, true);
    tool('cancel_task', tr('取消一件任务。'), { task_id: n, reason: z.string().max(2000), confirmed }, false, (i) => { const t = tasks.taskDetail(a, i.task_id), stop = hold(i, tr('要取消 {0}，负责人 {1}，{2}，进度 {3}%。取消后不能恢复。', T(t), t.assignee_name ?? tr('还没定'), TASK_STATUS[t.status], t.progress)); if (stop) return stop; tasks.cancelTask(a, t.id, i.reason); return tr('已取消。'); }, true);
  }
  tool('review_task', tr('验证别人提交的任务，通过或打回。这是用户自己的判断，要他明确说了才能调。'), { task_id: n, ok: z.boolean(), note: z.string().max(5000).optional().describe(tr('打回时写明哪里不对')), confirmed }, false, (i) => {
    const t = tasks.taskDetail(a, i.task_id), stop = hold(i, tr('要把 {0} {1}。{2}写的完成说明：{3}。完成标准：{4}。', T(t), i.ok ? tr('标成验证通过') : tr('agent.ts|打回重做'), t.assignee_name ?? '', t.result_note || tr('没写'), t.acceptance.map((x: any) => `${x.done ? tr('已达成') : tr('没勾')} ${x.text}`).join(tr('；')) || tr('没写')));
    if (stop) return stop; tasks.reviewTask(a, t.id, i.ok, i.note ?? ''); if (i.ok) void lessons.harvest(t.id).catch((e) => console.error(tr('整理经验失败'), e.message)); return i.ok ? tr('已通过。') : tr('已打回。');
  }, true);
  const mode = z.enum(['after', 'now']).describe(tr('after 排到最前面；now 现在就做，手上满了会停下一件'));
  const cost = (id: number, m: 'after' | 'now') => { const x = tasks.impactFor(a, id, m); return tr('预计完成从 {0} 变成 {1}。{2}{3}', x.target_before ?? tr('未定'), x.target_eta ?? tr('未定'), x.doing ? tr('正在做的 {0} 会被停下。', T(x.doing)) : '', x.moved.length ? tr('会往后推 {0} 件：{1}。', x.moved.length, x.moved.map((y) => `${T(y)} ${y.from} → ${y.to}${y.becomes_late ? tr('，会误期') : ''}`).join(tr('；'))) : tr('不会推迟别的任务。')); };
  if (can(a, 'interrupt.request')) tool('request_interrupt', tr('申请让一件排队的任务插到前面。只在用户明确要求时用，要写清为什么必须现在做。'), { task_id: n, reason: z.string().max(2000), mode: mode.optional(), confirmed }, false, ({ task_id, reason, mode: m = 'after', confirmed: c }) => { const t = tasks.taskDetail(a, task_id), stop = hold({ confirmed: c }, tr('要让 {0} 插队。{1}{2}', T(t), cost(task_id, m), can(a, 'interrupt.approve') ? tr('用户有批准权限，提交后直接生效。') : tr('提交后等领导批准。'))); if (stop) return stop; return tasks.requestInterrupt(a, task_id, reason, m).approved ? tr('已插到前面。') : tr('已提交，等批准。'); }, true);
  if (can(a, 'interrupt.approve')) tool('decide_interrupt', tr('同意或不同意插队申请，编号来自 my_todo。'), { interrupt_id: n, ok: z.boolean(), mode: mode.optional(), note: z.string().max(2000).optional().describe(tr('不同意时写原因')), confirmed }, false, ({ interrupt_id, ok, mode: m, note = '', confirmed: c }) => { const it = tasks.interrupts(a, 'pending').find((x: any) => x.id === interrupt_id) ?? fail(404, tr('没有这个待处理的插队申请。')), k = m ?? it.mode ?? 'after', stop = hold({ confirmed: c }, tr('要{0} {1} 让 T-{2}「{3}」插队，理由：{4}。{5}', ok ? tr('同意') : tr('不同意'), it.requester, it.task_id, it.title, it.reason, ok ? cost(it.task_id, k) : '')); if (stop) return stop; tasks.decideInterrupt(a, interrupt_id, ok, k, note); return ok ? tr('已同意。') : tr('已回绝，按原顺序做。'); }, true);

  /* ---------- 探索 ---------- */
  const keys = (o: Record<string, string>) => Object.keys(o) as [string, ...string[]], tell = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(tr('，'));
  const stage = z.enum(keys(explore.STAGES)).describe(tell(explore.STAGES)), tags = z.array(z.string().max(30)).max(8);
  const dir = (e: any) => ({ id: e.id, title: e.title, stage: explore.STAGES[e.stage], about: e.excerpt, tags: e.tags, owner: e.owner_name, members: e.members, posts: e.posts, last_at: e.last_at, joined: e.joined || undefined });
  const shared = (p: explore.Post, full = false) => ({ post_id: p.id, exploration: full ? undefined : `${p.explore_id} ${p.explore_title}`, kind: explore.KINDS[p.kind], title: p.title, body: p.body, by: p.who, at: p.created_at, likes: p.likes, replies: p.comments.map((c) => ({ who: c.who, body: c.body })) });
  tool('list_explorations', tr('公司正在探索的新方向，和最近大家分享的内容。'), { query: z.string().optional(), mine: z.boolean().optional().describe(tr('只看我参与的')) }, true, ({ query, mine }) => { const q = query?.toLowerCase(), l = explore.list(a).filter((e) => (!mine || e.joined) && (!q || `${e.title} ${e.excerpt} ${e.tags.join(' ')}`.toLowerCase().includes(q))); return { explorations: l.map(dir), latest: query || mine ? undefined : explore.feed(a, { limit: 8 }).map((p) => shared(p)) }; });
  tool('get_exploration', tr('读一个探索方向的介绍和所有分享。图和视频用 read_attachment 读（视频读不了）。'), { exploration_id: n }, true, ({ exploration_id }) => { const e = explore.detail(a, exploration_id); return { ...dir(e), about: e.summary, posts: e.feed.slice(0, 60).map((p: explore.Post) => shared(p, true)) }; });
  tool('create_exploration', tr('开一个新的探索方向。先用 list_explorations 看有没有同类的，有就往里发，不要重复建。'), { title: z.string().max(100).describe(tr('方向的名字，比如“语音输入”')), summary: z.string().describe(tr('Markdown：想试什么、为什么值得试、打算怎么试')), stage: stage.optional(), tags: tags.optional() }, false, (i) => tr('已建好，编号 {0}。有进展就用 post_exploration 往里发。', explore.create(a, i)));
  tool('update_exploration', tr('修改自己发起的方向：介绍、到哪一步了、标签。'), { exploration_id: n, title: z.string().max(100).optional(), summary: z.string().optional(), stage: stage.optional(), tags: tags.optional() }, false, ({ exploration_id, ...i }) => { explore.patch(a, exploration_id, i); return tr('已修改。'); });
  tool('post_exploration', tr('往一个探索方向里发内容，全公司都看得到，参与的人会收到通知。写给没参与的同事看：试了什么、结果怎样、有什么发现。不写密钥、内网地址和客户的机密。'), { exploration_id: n, kind: z.enum(keys(explore.KINDS)).describe(tell(explore.KINDS)), title: z.string().max(100).describe(tr('一句话说出亮点')), body: z.string().describe('Markdown'), media: z.array(z.object({ file_id: n, caption: z.string().max(100).optional() })).max(PIC.count).optional().describe(tr('upload_image 或 upload_video 传好的图和视频，按顺序显示在文字下面')) }, false, ({ exploration_id, media, ...i }) => { if (!i.body.trim()) fail(400, tr('写点内容再发。')); return tr('已发布，编号 {0}。', explore.addPost(a, exploration_id, { ...i, body: withPictures(a, 'explore', exploration_id, i.body, media) })); });
  tool('edit_exploration_post', tr('修改自己发过的一条分享，只填要改的。'), { post_id: n, kind: z.enum(keys(explore.KINDS)).optional(), title: z.string().max(100).optional(), body: z.string().optional().describe(tr('整篇替换，原来的图要保留就带上它的 Markdown')) }, false, ({ post_id, ...i }) => { explore.patchPost(a, post_id, i); return tr('已修改。'); });
  tool('reply_exploration', tr('回复一条分享，发的人会收到通知。'), { post_id: n, body: z.string() }, false, ({ post_id, body }) => { explore.reply(a, post_id, body); return tr('已回复。'); });

  /* ---------- 项目 ---------- */
  const proj = { name: z.string().max(100), customer: z.string().max(100).optional(), lead_id: n.optional().describe(tr('负责人，来自 list_people')), summary: z.string().optional().describe('Markdown'), due_date: when.optional() };
  if (can(a, 'project.manage')) {
    tool('create_project', tr('新建项目。先用 list_projects 看有没有同一个。'), proj, false, (i) => { const id = kb.createProject(a, i); claimDrafts(a, 'project', id, i.summary); return tr('已新建，项目编号 {0}。', id); });
    tool('archive_project', tr('归档项目。清单没齐要写明原因。'), { project_id: n, note: z.string().max(5000).optional(), confirmed }, false, (i) => { const p = kb.projectDetail(a, i.project_id), miss = p.checklist.filter((c: any) => !c.ok), stop = hold(i, tr('要归档项目「{0}」。{1}', p.name, miss.length ? tr('清单还缺：{0}。', miss.map((c: any) => tr('{0}（{1}）', c.label, c.hint)).join(tr('、'))) : tr('清单齐全。'))); if (stop) return stop; kb.archiveProject(a, p.id, i.note ?? ''); return tr('已归档。'); }, true);
  }
  if (can(a, 'project.manage') || get('SELECT 1 FROM projects WHERE lead_id=?', a.id)) tool('update_project', tr('修改项目信息，只填要改的。项目负责人和能管理项目的人能改。'), { project_id: n, ...proj, name: proj.name.optional(), status: z.enum(['active', 'maintain']).optional().describe(tr('active 进行中，maintain 维护中')) }, false, ({ project_id, ...i }) => { kb.patchProject(a, project_id, i); claimDrafts(a, 'project', project_id, i.summary); return tr('已修改。'); });
  if (can(a, 'kb.edit') || can(a, 'asset.edit')) tool('remove_item', tr('把文档或源码登记移到回收站，管理员可以找回。'), { kind: z.enum(['doc', 'asset']), id: n, confirmed }, false, (i) => { const what = i.kind === 'doc' ? kb.docDetail(a, i.id).title : kb.assetDetail(a, i.id).name, stop = hold(i, tr('要把{0}「{1}」移到回收站，管理员可以找回。', i.kind === 'doc' ? tr('文档') : tr('源码登记'), what)); if (stop) return stop; kb.hideItem(a, i.kind, i.id, true); return tr('已移到回收站。'); }, true);
}
