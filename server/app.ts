import { tr, UI } from '../shared/i18n.ts';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { assertVisible, visibleFile, comment } from './access.ts';
import * as ai from './ai.ts';
import * as archives from './archives.ts';
import * as assist from './assist.ts';
import * as auth from './auth.ts';
import * as chats from './chats.ts';
import * as client from './client.ts';
import { DATA_DIR, ROOT, all, backupTo, get, insert, run, setSetting, setting, update } from './db.ts';
import * as kb from './kb.ts';
import * as lessons from './lessons.ts';
import { estimate } from './estimate.ts';
import * as explore from './explore.ts';
import { home } from './home.ts';
import { closeSession, handleMcp, openStream, takeUpload } from './mcp.ts';
import * as media from './media.ts';
import * as releases from './releases.ts';
import * as reqs from './requests.ts';
import { indexEntity, search } from './search.ts';
import * as scope from './scope.ts';
import * as shipping from './shipping.ts';
import * as tasks from './tasks.ts';
import { AppError, can, fail, logEvent, need, notify, now, today, ymd, type Actor } from './util.ts';
import { VERSION } from './version.ts';
import { BRANDS, brandOfPath } from '../shared/releases.ts';

const { claimDrafts, claimFiles, filesOf } = media;
const COOKIE = 'pm_sid';
const str = (max = 200) => z.string().max(max);
const text = z.string().max(200_000);
const id = z.number().int().positive();
const nid = id.nullable();
const date = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).nullable();
const list = z.array(str(2000)).max(100);
const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  const i = r.error.issues[0];
  return fail(400, tr('提交的内容有误：{0} {1}', i.path.join('.') || tr('内容'), i.message));
};
const pid = (req: FastifyRequest): number => { const n = Number((req.params as any).id); return Number.isInteger(n) && n > 0 ? n : fail(404, tr('没有找到。')); };

export async function buildApp() {
  // 前面有反向代理时才打开：真实 IP 用来限制试密码，协议用来决定登录 Cookie 要不要只走 HTTPS。只信内网来的转发头。
  const app = Fastify({ bodyLimit: 4 * 1024 * 1024, trustProxy: process.env.PM_TRUST_PROXY === '1' ? ['loopback', 'uniquelocal'] : false, logger: false });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: setting('max_file_mb', 2048) * 1024 * 1024, files: 10 } });

  app.setErrorHandler((e: any, _req, reply) => {
    if (e instanceof AppError) return reply.code(e.status).send({ error: e.message });
    if (e.code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(413).send({ error: tr('文件太大了。大文件请放到共享盘，再把路径登记到“源码与交付物”。') });
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: tr('请求有误。') });
    console.error(e);
    return reply.code(500).send({ error: tr('系统出错了，请稍后再试。') });
  });
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('x-frame-options', 'DENY').header('referrer-policy', 'same-origin');
  });
  // 网页接口只接受同源请求，防止别的网站借登录状态操作。
  app.addHook('onRequest', async (req) => {
    if (req.method === 'GET' || !req.url.startsWith('/api/')) return;
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) fail(403, tr('来源不对，请求被拒绝。'));
  });

  // 更新或停止时先断开长连接，不然进程要等很久才退得掉。
  const streams = new Set<import('node:http').ServerResponse>();
  app.addHook('preClose', async () => { for (const s of streams) s.end(); });
  const actor = (req: FastifyRequest): Actor => auth.actorOf(auth.sessionUser(req.cookies[COOKIE]) ?? fail(401, tr('请先登录。')));
  const setCookie = (req: FastifyRequest, reply: FastifyReply, token: string) => reply.setCookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', secure: req.protocol === 'https', maxAge: auth.SESSION_DAYS * 86400 });
  type H = (a: Actor, req: FastifyRequest, reply: FastifyReply) => unknown;
  const route = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, h: H) => app.route({ method, url: `/api${url}`, handler: async (req, reply) => { const r = await h(actor(req), req, reply); return reply.sent ? reply : (r ?? { ok: true }); } });

  /** 部署脚本用它判断新版本起来没有。 */
  app.get('/healthz', async () => ({ ok: !!get('SELECT 1 AS ok'), version: VERSION }));

  /* ---------- 登录 ---------- */
  app.get('/api/boot', async (req) => {
    const base = { needs_setup: auth.needsSetup(), team: setting('team_name', ''), demo: process.env.PM_DEMO === '1', version: VERSION };
    const uid = auth.sessionUser(req.cookies[COOKIE]);
    if (!uid) return { ...base, me: null };
    const u = get<auth.UserRow>('SELECT * FROM users WHERE id=?', uid)!;
    const a = auth.actorOf(uid);
    return {
      ...base, me: { id: u.id, username: u.username, name: u.name, title: u.title, must_change: !!u.must_change, perms: [...a.perms], roles: auth.rolesOf(uid).map((r) => r.name) },
      ai: ai.aiReady(), wip_limit: tasks.wipLimit(), strict_order: tasks.strictOrder(), doc_categories: kb.DOC_CATEGORIES, asset_kinds: kb.ASSET_KINDS,
      people: all('SELECT id, name, title, active FROM users ORDER BY id'), workers: auth.usersWith('task.work'),
    };
  });
  app.post('/api/setup', async (req, reply) => {
    const b = parse(z.object({ code: str(), name: str(50), username: str(50), password: str(), team: str(50) }), req.body);
    const uid = auth.setup(b);
    if (b.team.trim()) setSetting('team_name', b.team.trim());
    setCookie(req, reply, auth.openSession(uid));
    return { ok: true };
  });
  app.post('/api/login', async (req, reply) => {
    const b = parse(z.object({ username: str(50), password: str() }), req.body);
    setCookie(req, reply, auth.login(b.username, b.password, req.ip).token);
    return { ok: true };
  });
  app.post('/api/logout', async (req, reply) => { auth.closeSession(req.cookies[COOKIE]); reply.clearCookie(COOKIE, { path: '/' }); return { ok: true }; });
  route('POST', '/me/password', (a, req) => { const b = parse(z.object({ old: str().optional(), next: str() }), req.body); auth.changePassword(a, b.old, b.next, req.cookies[COOKIE]); });
  route('GET', '/me/tokens', (a) => all('SELECT id, name, hint, created_at, last_used_at FROM tokens WHERE user_id=? ORDER BY id DESC', a.id));
  route('POST', '/me/tokens', (a, req) => ({ token: auth.createToken(a, parse(z.object({ name: str(50).min(1) }), req.body).name) }));
  route('DELETE', '/me/tokens/:id', (a, req) => { run('DELETE FROM tokens WHERE id=? AND user_id=?', pid(req), a.id); });

  /* ---------- 工作台 ---------- */
  route('GET', '/home', (a) => home(a));
  route('GET', '/stats', (a) => {
    need(a, 'report.view', tr('查看团队统计'));
    const weeks = Array.from({ length: 8 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - (7 - i) * 7); const e = new Date(d); e.setDate(e.getDate() + 7); return { from: d.toISOString(), to: e.toISOString(), label: ymd(d).slice(5).replace('-', '/') }; });
    const n = (sql: string, ...p: any[]) => get<{ n: number }>(sql, ...p)!.n;
    return {
      weeks: weeks.map((w) => ({ label: w.label, planned: n(`SELECT count(*) n FROM tasks WHERE status='done' AND inserted=0 AND done_at>=? AND done_at<?`, w.from, w.to), inserted: n(`SELECT count(*) n FROM tasks WHERE status='done' AND inserted=1 AND done_at>=? AND done_at<?`, w.from, w.to) })),
      by_person: all(`SELECT u.name, count(*) AS total, sum(i.status='approved') AS approved, sum(CASE WHEN i.status='approved' THEN i.delayed ELSE 0 END) AS delayed FROM interrupts i JOIN users u ON u.id=i.requested_by WHERE i.created_at>=? GROUP BY u.id ORDER BY total DESC`, new Date(Date.now() - 30 * 864e5).toISOString()),
    };
  });

  /* ---------- 需求 ---------- */
  const reqShape = { title: str(), raw: text.optional(), detail: text.optional(), kind: z.enum(['feature', 'bug', 'change', 'delivery', 'consult']).optional(), source: z.enum(['customer', 'sales', 'leader', 'internal']).optional(), customer: str(100).nullable().optional(), project_id: nid.optional(), urgency: z.enum(['low', 'normal', 'urgent']).optional(), urgency_reason: str(2000).optional(), expected_date: date.optional(), acceptance: list.optional(), questions: list.optional() };
  const taskShape = z.object({ title: str(), detail: text.optional(), acceptance: list.optional(), project_id: nid.optional(), assignee_id: nid.optional(), priority: z.number().int().min(0).max(3).optional(), estimate_days: z.number().min(0.5).max(200).nullable().optional(), estimate_note: str(500).optional(), due_date: date.optional() });
  route('GET', '/requests', (a) => reqs.listRequests(a));
  route('POST', '/requests', (a, req) => { const { file_ids, ...b } = parse(z.object({ ...reqShape, file_ids: z.array(id).max(50).optional() }), req.body), rid = reqs.createRequest(a, b); claimDrafts(a, 'request', rid, b.detail); claimFiles(a, 'request', rid, file_ids); return { id: rid }; });
  route('GET', '/requests/:id', (a, req) => withTalk('request', pid(req), { ...reqs.requestDetail(a, pid(req)), ...scope.sharing(a, 'request', pid(req)) }));
  route('PATCH', '/requests/:id', (a, req) => { const b = parse(z.object(reqShape).partial(), req.body); reqs.patchRequest(a, pid(req), b); claimDrafts(a, 'request', pid(req), b.detail); });
  route('POST', '/requests/:id/decide', (a, req) => reqs.decideRequest(a, pid(req), parse(z.object({ action: z.enum(['plan', 'clarify', 'later', 'reject']), note: str(5000).optional(), priority: z.number().int().min(0).max(3).optional(), project_id: nid.optional(), due_date: date.optional(), questions: list.optional(), tasks: z.array(taskShape).max(30).optional() }), req.body)));
  route('POST', '/requests/:id/reply', (a, req) => reqs.replyRequest(a, pid(req), parse(z.object({ answer: text }), req.body).answer));
  route('POST', '/requests/:id/confirm', (a, req) => { const b = parse(z.object({ ok: z.boolean(), note: str(5000) }), req.body); reqs.confirmRequest(a, pid(req), b.ok, b.note); });
  route('GET', '/requests/:id/similar', (a, req) => { const r = reqs.requestDetail(a, pid(req)); return search(a, `${r.title} ${r.detail || r.raw}`, { limit: 6, cut: 0.45, exclude: `request:${r.id}` }); });
  route('POST', '/similar', (a, req) => search(a, parse(z.object({ text }), req.body).text, { limit: 6, cut: 0.45 }));
  route('GET', '/capacity', (a) => { need(a, 'request.triage', tr('评审需求')); return reqs.capacity(); });
  // 客户名单也只给看得到的那些，免得从输入提示里看到别人的客户。
  route('GET', '/customers', (a) => all<{ name: string }>(scope.seesAll(a) ? 'SELECT name FROM customers ORDER BY name' : `SELECT c.name FROM customers c WHERE c.id IN (SELECT r.customer_id FROM requests r WHERE ${scope.requestScope(a)}) OR c.id IN (SELECT p.customer_id FROM projects p WHERE ${scope.projectScope(a)}) OR c.id IN (SELECT x.customer_id FROM archives x WHERE x.owner_id=${Number(a.id)}) ORDER BY c.name`).map((c) => c.name));

  /* ---------- 任务与排期 ---------- */
  route('GET', '/queue', (a) => ({ ...shipping.board(a), interrupts: tasks.interrupts(a, 'pending') }));
  route('GET', '/interrupts', (a) => tasks.interrupts(a));
  route('POST', '/share', (a, req) => { const b = parse(z.object({ entity: z.enum(['task', 'request', 'project']), id, user_ids: z.array(id).max(300) }), req.body); scope.share(a, b.entity, b.id, b.user_ids); });
  route('POST', '/tasks', (a, req) => { const b = parse(taskShape, req.body), tid = tasks.createTask(a, b); claimDrafts(a, 'task', tid, b.detail); return { id: tid }; });
  route('GET', '/tasks/:id', (a, req) => withTalk('task', pid(req), { ...shipping.taskDetail(a, pid(req)), ...scope.sharing(a, 'task', pid(req)) }));
  route('GET', '/tasks/products', () => shipping.products());
  route('POST', '/tasks/release', (a, req) => { const b = parse(z.object({ ids: z.array(id).min(1).max(200), version: str(200) }), req.body); shipping.release(a, b.ids, b.version); });
  route('POST', '/tasks/:id/ready', (a, req) => { const b = parse(z.object({ note: text.optional(), product: str(100).nullable().optional(), version: str(200).optional() }), req.body); shipping.ready(a, pid(req), b); claimDrafts(a, 'task', pid(req), b.note); });
  route('POST', '/tasks/:id/unready', (a, req) => tasks.undoReady(a, pid(req), parse(z.object({ reason: str(2000) }), req.body).reason));
  route('PATCH', '/tasks/:id', (a, req) => { const b = parse(z.object({ title: str().optional(), detail: text.optional(), acceptance: z.array(z.object({ text: str(2000), done: z.boolean() })).max(100).optional(), project_id: nid.optional(), priority: z.number().int().min(0).max(3).optional(), estimate_days: z.number().min(0.5).max(200).nullable().optional(), estimate_note: str(500).optional(), due_date: date.optional() }), req.body); tasks.patchTask(a, pid(req), b); claimDrafts(a, 'task', pid(req), b.detail); });
  route('POST', '/tasks/:id/start', (a, req) => tasks.startTask(a, pid(req)));
  route('POST', '/tasks/:id/progress', (a, req) => { const b = parse(z.object({ progress: z.number().int().min(0).max(100), note: text }), req.body); tasks.reportProgress(a, pid(req), b); claimDrafts(a, 'task', pid(req), b.note); });
  route('POST', '/tasks/:id/block', (a, req) => tasks.blockTask(a, pid(req), parse(z.object({ reason: str(2000) }), req.body).reason));
  route('POST', '/tasks/:id/unblock', (a, req) => tasks.unblockTask(a, pid(req)));
  route('POST', '/tasks/:id/submit', (a, req) => { const { note } = parse(z.object({ note: text }), req.body); tasks.submitTask(a, pid(req), note); claimDrafts(a, 'task', pid(req), note); });
  route('POST', '/tasks/:id/review', (a, req) => { const b = parse(z.object({ ok: z.boolean(), note: str(5000) }), req.body); tasks.reviewTask(a, pid(req), b.ok, b.note); if (b.ok) void lessons.harvest(pid(req)).catch((e) => console.error(tr('整理经验失败'), e.message)); });
  route('POST', '/tasks/:id/cancel', (a, req) => tasks.cancelTask(a, pid(req), parse(z.object({ reason: str(2000) }), req.body).reason));
  route('POST', '/tasks/:id/move', (a, req) => { const b = parse(z.object({ assignee_id: nid, index: z.number().int().min(0) }), req.body); tasks.moveTask(a, pid(req), b.assignee_id, b.index); });
  const mode = z.enum(['after', 'now']);
  route('GET', '/tasks/:id/impact', (a, req) => tasks.impactFor(a, pid(req), parse(mode, (req.query as any).mode ?? 'after')));
  route('POST', '/tasks/:id/interrupt', (a, req) => { const b = parse(z.object({ reason: str(2000), mode }), req.body); return tasks.requestInterrupt(a, pid(req), b.reason, b.mode); });
  route('POST', '/interrupts/:id/decide', (a, req) => { const b = parse(z.object({ ok: z.boolean(), mode, note: str(2000) }), req.body); tasks.decideInterrupt(a, pid(req), b.ok, b.mode, b.note); });

  /* ---------- 项目与知识库 ---------- */
  const projShape = { name: str(100), customer: str(100).nullable().optional(), lead_id: nid.optional(), summary: text.optional(), due_date: date.optional(), status: z.enum(['active', 'maintain', 'archived']).optional(), cover_file_id: id.optional() };
  route('GET', '/projects', (a) => kb.listProjects(a));
  route('POST', '/projects', (a, req) => { const b = parse(z.object(projShape), req.body), pj = kb.createProject(a, b); claimDrafts(a, 'project', pj, b.summary); return { id: pj }; });
  route('GET', '/projects/:id', (a, req) => ({ ...kb.projectDetail(a, pid(req)), ...scope.sharing(a, 'project', pid(req)), events: eventsOf('project', pid(req)), files: filesOf('project', pid(req)) }));
  route('PATCH', '/projects/:id', (a, req) => { const b = parse(z.object(projShape).partial(), req.body); kb.patchProject(a, pid(req), b); claimDrafts(a, 'project', pid(req), b.summary); });
  route('POST', '/projects/:id/archive', (a, req) => kb.archiveProject(a, pid(req), parse(z.object({ note: str(5000) }), req.body).note));

  const tags = z.array(str(30)).max(20).optional();
  const docShape = { title: str(), category: str(20).optional(), body: z.string().max(2_000_000).optional(), tags, project_id: nid.optional(), task_id: nid.optional() };
  const isTrash = (req: FastifyRequest) => (req.query as any).trash === '1';
  route('GET', '/docs', (a, req) => { if (isTrash(req)) need(a, 'admin', tr('管理后台')); return kb.listDocs(a, undefined, isTrash(req)); });
  route('POST', '/docs', (a, req) => { const b = parse(z.object(docShape), req.body), did = kb.saveDoc(a, null, b); claimDrafts(a, 'doc', did, b.body); return { id: did }; });
  route('GET', '/docs/:id', (a, req) => ({ ...kb.docDetail(a, pid(req)), files: filesOf('doc', pid(req)) }));
  route('GET', '/docs/:id/versions/:v', (a, req) => kb.docVersion(a, pid(req), Number((req.params as any).v)));
  route('PATCH', '/docs/:id', (a, req) => { const b = parse(z.object({ ...docShape, base_version: z.number().int() }).partial(), req.body); kb.saveDoc(a, pid(req), b); claimDrafts(a, 'doc', pid(req), b.body); });
  const assetShape = { name: str(), kind: str(20).optional(), location: str(1000), version_ref: str().optional(), build_notes: text.optional(), description: text.optional(), tags, project_id: nid.optional(), owner_id: nid.optional() };
  route('GET', '/assets', (a, req) => { if (isTrash(req)) need(a, 'admin', tr('管理后台')); return kb.listAssets(a, undefined, isTrash(req)); });
  route('POST', '/assets', async (a, req) => { const aid = kb.saveAsset(a, null, parse(z.object(assetShape), req.body)); return { id: aid, check: await kb.checkAsset(aid) }; });
  route('PATCH', '/assets/:id', async (a, req) => { kb.saveAsset(a, pid(req), parse(z.object(assetShape).partial(), req.body)); return { check: await kb.checkAsset(pid(req)) }; });
  route('POST', '/assets/:id/check', (a, req) => { need(a, 'asset.view', tr('查看源码与交付物')); return kb.checkAsset(pid(req)); });
  for (const [url, kind] of [['docs', 'doc'], ['assets', 'asset']] as const) {
    route('DELETE', `/${url}/:id`, (a, req) => kb.hideItem(a, kind, pid(req), true));
    route('POST', `/${url}/:id/restore`, (a, req) => kb.hideItem(a, kind, pid(req), false));
  }
  route('GET', '/search', (a, req) => { const q = String((req.query as any).q ?? '').slice(0, 200); const m = q.match(/^([rtRT])-?(\d+)$/); if (m) { const k = m[1].toLowerCase() === 'r' ? 'request' : 'task'; const x = get<{ id: number; title: string }>(`SELECT id, title FROM ${k}s WHERE id=?`, Number(m[2])); if (x && scope.sees(a, k, x.id)) return [{ kind: k, id: x.id, title: x.title, snippet: '', meta: '', score: 1 }]; } return search(a, q, { strict: true, limit: 30 }); });

  /* ---------- 探索 ---------- */
  const oneOf = (o: Record<string, string>) => z.enum(Object.keys(o) as [string, ...string[]]);
  const dirShape = { title: str(100), summary: text.optional(), stage: oneOf(explore.STAGES).optional(), tags: z.array(str(30)).max(20).optional() }, postShape = { kind: oneOf(explore.KINDS), title: str(100).optional(), body: text }, on = z.object({ on: z.boolean() });
  route('GET', '/explore', (a) => explore.list(a));
  route('POST', '/explore', (a, req) => ({ id: explore.create(a, parse(z.object(dirShape), req.body)) }));
  route('GET', '/explore/feed', (a, req) => explore.feed(a, parse(z.object({ kind: oneOf(explore.KINDS).optional(), before: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(50).optional() }), req.query)));
  route('GET', '/explore/trash', (a) => { need(a, 'admin', tr('管理后台')); return explore.trash(); });
  route('GET', '/explore/:id', (a, req) => explore.detail(a, pid(req)));
  route('PATCH', '/explore/:id', (a, req) => explore.patch(a, pid(req), parse(z.object(dirShape).partial(), req.body)));
  route('DELETE', '/explore/:id', (a, req) => explore.hide(a, pid(req), true));
  route('POST', '/explore/:id/restore', (a, req) => explore.hide(a, pid(req), false));
  route('POST', '/explore/:id/join', (a, req) => explore.join(a, pid(req), parse(on, req.body).on));
  route('POST', '/explore/:id/posts', (a, req) => ({ id: explore.addPost(a, pid(req), parse(z.object(postShape), req.body)) }));
  route('PATCH', '/explore/posts/:id', (a, req) => explore.patchPost(a, pid(req), parse(z.object(postShape).partial(), req.body)));
  route('DELETE', '/explore/posts/:id', (a, req) => explore.hidePost(a, pid(req), true));
  route('POST', '/explore/posts/:id/restore', (a, req) => explore.hidePost(a, pid(req), false));
  route('POST', '/explore/posts/:id/like', (a, req) => explore.like(a, pid(req), parse(on, req.body).on));
  route('POST', '/explore/posts/:id/reply', (a, req) => explore.reply(a, pid(req), parse(z.object({ body: text }), req.body).body));

  /* ---------- 讨论、附件、通知 ---------- */
  const eventsOf = (entity: string, eid: number) => all(`SELECT e.id, e.action, e.summary, e.via, e.created_at, u.name AS who FROM events e LEFT JOIN users u ON u.id=e.user_id WHERE e.entity=? AND e.entity_id=? ORDER BY e.id DESC LIMIT 100`, entity, eid);

  const withTalk = (entity: string, eid: number, o: object) => ({ ...o, events: eventsOf(entity, eid), files: filesOf(entity, eid), comments: all(`SELECT c.id, c.body, c.via, c.progress, c.created_at, c.user_id, u.name AS who FROM comments c JOIN users u ON u.id=c.user_id WHERE c.entity=? AND c.entity_id=? ORDER BY c.id`, entity, eid) });
  const ent = z.enum(['request', 'task', 'project', 'doc', 'archive', 'draft']);
  route('POST', '/comments', (a, req) => { const b = parse(z.object({ entity: z.enum(['request', 'task']), entity_id: id, body: text }), req.body); comment(a, b.entity, b.entity_id, b.body); });
  route('POST', '/files', async (a, req) => {
    const q = parse(z.object({ entity: ent, id: z.coerce.number().int().positive().optional() }), req.query);
    const eid = q.entity === 'draft' ? a.id : q.id ?? fail(400, tr('不知道要传到哪里。'));
    assertVisible(a, q.entity, eid, true);
    const got = await media.upload(a, req, q.entity, eid);
    if (q.entity === 'archive') { update('archives', eid, { updated_at: now() }); void archives.readTexts(eid); }
    return got.map(({ id: fid, name, mime, size }) => ({ id: fid, name, mime, size }));
  });
  const canSee = (a: Actor, req: FastifyRequest) => visibleFile(a, pid(req));
  // 谁下载过档案要留记录。
  route('GET', '/files/:id', (a, req, reply) => { const f = canSee(a, req); if (f.entity === 'archive') logEvent(a, 'archive', f.entity_id, 'download', tr('下载了 {0}', f.name)); return media.download(reply, f); });
  route('GET', '/files/:id/view', (a, req, reply) => media.view(req, reply, canSee(a, req), false));
  route('GET', '/files/:id/thumb', (a, req, reply) => media.view(req, reply, canSee(a, req), true));
  route('PATCH', '/files/:id', (a, req) => { const f = canSee(a, req); assertVisible(a, f.entity, f.entity_id, true); if (f.uploader_id !== a.id && !can(a, 'project.manage')) fail(403, tr('只有上传的人或项目管理者能改说明。')); update('files', f.id, { caption: parse(z.object({ caption: str(200) }), req.body).caption.trim() }); });
  route('DELETE', '/files/:id', (a, req) => { const f = canSee(a, req); media.hideFile(a, f, true); if (f.entity === 'archive') indexEntity('archive', f.entity_id); });
  route('POST', '/files/:id/restore', (a, req) => { const f = media.fileRow(pid(req)); if (f.entity === 'chat') fail(404, tr('没有这个文件。')); media.hideFile(a, f, false); if (f.entity === 'archive') indexEntity('archive', f.entity_id); });
  route('GET', '/files', (a) => { need(a, 'admin', tr('管理后台')); return all('SELECT id, name, entity, created_at FROM files WHERE hidden=1 AND entity<>\'chat\' ORDER BY id DESC'); });
  route('GET', '/notices', (a) => ({ unread: get<{ n: number }>('SELECT count(*) n FROM notices WHERE user_id=? AND read_at IS NULL', a.id)!.n, items: all('SELECT id, title, link, read_at, created_at FROM notices WHERE user_id=? ORDER BY id DESC LIMIT 50', a.id) }));
  route('POST', '/notices/read', (a, req) => { const b = parse(z.object({ id: id.optional() }), req.body); run('UPDATE notices SET read_at=? WHERE user_id=? AND read_at IS NULL AND (? IS NULL OR id=?)', now(), a.id, b.id, b.id); });

  /* ---------- 公司文档归档 ---------- */
  const archiveShape = z.object(archives.ArchiveShape).partial();
  route('GET', '/archives', (a, req) => { if (isTrash(req)) need(a, 'admin', tr('管理后台')); return archives.list(a, isTrash(req)); });
  route('GET', '/archives/:id', (a, req) => { const x = archives.detail(a, pid(req)); return { ...x, same: x.mine ? archives.same(a, x.id) : [], events: x.mine ? eventsOf('archive', x.id) : [] }; });
  route('POST', '/archives', (a, req) => { const { file_ids, ...b } = parse(archiveShape.extend({ file_ids: z.array(id).min(1).max(100) }), req.body); return { id: archives.save(a, null, b, file_ids) }; });
  route('PATCH', '/archives/:id', (a, req) => { archives.save(a, pid(req), parse(archiveShape, req.body)); });
  route('DELETE', '/archives/:id', (a, req) => archives.hide(a, pid(req), true));
  route('POST', '/archives/:id/restore', (a, req) => archives.hide(a, pid(req), false));
  route('POST', '/archives/find', (a, req) => { const b = parse(z.object({ q: str(500).min(1), smart: z.boolean() }), req.body); return archives.find(a, b.q, b.smart); });
  // 选可见范围时要用。角色名不是秘密，权限细节仍只在后台。
  route('GET', '/role-names', () => all('SELECT id, name FROM roles ORDER BY id'));

  /* ---------- 聊天 ---------- */
  route('GET', '/chats', (a) => chats.list(a));
  route('POST', '/chats', (a, req) => ({ id: chats.open(a, parse(z.object({ kind: z.enum(['direct', 'group']), user_ids: z.array(id).max(300), name: str(50).optional() }), req.body)) }));
  route('PATCH', '/chats/:id', (a, req) => chats.change(a, pid(req), parse(z.object({ name: str(50).optional(), add: z.array(id).max(300).optional(), remove: id.optional(), muted: z.boolean().optional() }), req.body)));
  route('GET', '/chats/:id/messages', (a, req) => chats.messages(a, pid(req), parse(z.object({ before: z.coerce.number().int().positive().optional() }), req.query).before));
  route('POST', '/chats/:id/messages', (a, req) => ({ id: chats.send(a, pid(req), parse(z.object({ body: str(20_000), file_ids: z.array(id).max(50), reply_to: nid.optional() }), req.body)) }));
  route('POST', '/chats/:id/read', (a, req) => { chats.chatOf(a, pid(req)); chats.read(a, pid(req), parse(z.object({ id }), req.body).id); });
  route('POST', '/messages/:id/recall', (a, req) => chats.recall(a, pid(req)));
  /** 有新消息就推过来。断了浏览器会自己重连，重连后重新取一遍，不会漏。 */
  route('GET', '/chat-stream', (a, req, reply) => {
    reply.hijack();
    const res = reply.raw, key = String(a.id), push = (e: object) => { if (!res.destroyed) res.write(`data: ${JSON.stringify(e)}\n\n`); };
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', 'x-accel-buffering': 'no', connection: 'close' }); push({ type: 'hello' });
    chats.bus.on(key, push);
    // 停用账号或退出登录后，已经连着的也要断开。
    const beat = setInterval(() => { if (auth.sessionUser(req.cookies[COOKIE]) !== a.id) return void res.end(); res.write(': \n\n'); }, 25_000);
    const end = () => { clearInterval(beat); chats.bus.off(key, push); };
    res.on('close', end); streams.add(res); res.on('close', () => streams.delete(res));
  });

  /* ---------- 经验库、反馈助手、客户端 ---------- */
  const lessonShape = z.object(lessons.LessonShape).partial();
  route('GET', '/lessons', (a, req) => { if (isTrash(req)) need(a, 'admin', tr('管理后台')); return lessons.list(a, isTrash(req)); });
  route('GET', '/lessons/:id', (a, req) => lessons.detail(a, pid(req)));
  route('POST', '/lessons', (a, req) => ({ id: lessons.save(a, null, parse(lessonShape, req.body)) }));
  route('PATCH', '/lessons/:id', (a, req) => { const { ready, ...b } = parse(lessonShape.extend({ ready: z.boolean().optional() }), req.body); lessons.save(a, pid(req), b, { ready }); });
  route('DELETE', '/lessons/:id', (a, req) => lessons.hide(a, pid(req), true));
  route('POST', '/lessons/:id/restore', (a, req) => lessons.hide(a, pid(req), false));
  route('POST', '/lessons/:id/used', (a, req) => lessons.used(a, pid(req), parse(z.object({ ok: z.boolean() }), req.body).ok));
  route('POST', '/assist', (a, req) => assist.turn(a, parse(z.object({
    messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: str(8000) })).min(1).max(40), facts: z.array(z.object({ key: str(30), title: str(50), text: str(8000) })).max(12),
    draft: assist.DraftSchema.nullable().optional(), tried: z.array(id).max(50), can_collect: z.boolean(),
  }), req.body)));
  // 局域网直传：每台电脑登记自己的公钥，客户端拿这份名单互相认人。传的内容不经过这里。
  route('GET', '/lan/devices', () => all(`SELECT d.id, d.user_id, u.name, d.pub FROM lan_devices d JOIN users u ON u.id=d.user_id WHERE u.active=1`));
  route('POST', '/lan/devices', (a, req) => {
    const b = parse(z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/), pub: z.string().regex(/^[A-Za-z0-9+/=]{40,100}$/) }), req.body), old = get<{ user_id: number; pub: string }>('SELECT * FROM lan_devices WHERE id=?', b.id);
    // 同一个编号换了公钥，多半是有人想顶替，不让。
    if (old && old.pub !== b.pub) fail(409, tr('这台电脑的编号已经被用了。'));
    if (!old && get<{ n: number }>('SELECT count(*) n FROM lan_devices WHERE user_id=?', a.id)!.n >= 20) run('DELETE FROM lan_devices WHERE id=(SELECT id FROM lan_devices WHERE user_id=? ORDER BY seen_at LIMIT 1)', a.id);
    run('INSERT INTO lan_devices (id, user_id, pub, seen_at) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id, seen_at=excluded.seen_at', b.id, a.id, b.pub, now());
  });
  route('GET', '/client', () => ({ ...(client.current() ?? { version: null }), android: client.android() }));
  app.get('/download/:file', async (req, reply) => {
    if (!auth.sessionUser(req.cookies[COOKIE])) fail(401, tr('请先登录。'));
    const f = String((req.params as any).file);
    return f === 'latest.yml' ? reply.type('text/yaml; charset=utf-8').header('cache-control', 'no-cache').send(await client.feed()) : client.send(reply, f);
  });

  /* ---------- 软件版本 ---------- */
  const brand = z.enum(['clearsky', 'nimbus']);
  route('GET', '/releases', (_a, req) => { const q = parse(z.object({ brand, lang: z.enum(['zh', 'en']).optional(), alpha: z.literal('1').optional() }), req.query); return releases.view(q.brand, { lang: q.lang, alpha: !!q.alpha }); });
  route('GET', '/releases/latest', () => releases.latest());
  // 给客户看的，不用登录。没公开时只有登录了的同事能先看样子；内测版的说明在这里永远不给。
  app.get('/api/public/releases/:path', async (req, reply) => {
    const b = brandOfPath((req.params as any).path);
    if (!b || !(releases.isPublic(b) || auth.sessionUser(req.cookies[COOKIE]))) return reply.code(404).send({ error: b === 'nimbus' ? 'This page is not available yet.' : tr('这个页面还没有开放。') });
    const { error: _error, ...v } = releases.view(b);
    return reply.header('cache-control', 'no-cache').send(v);
  });

  /* ---------- AI ---------- */
  route('POST', '/ai/intake', (a, req) => ai.intake(a, parse(z.object({ raw: text }), req.body).raw));
  route('POST', '/ai/breakdown', (a, req) => ai.breakdown(a, parse(z.object({ request_id: id }), req.body).request_id));
  route('POST', '/ai/estimate', (a, req) => estimate(a, parse(z.object({ title: str(), detail: text.optional(), acceptance: list.optional(), task_id: id.optional() }), req.body)));
  route('POST', '/ai/distill', (a, req) => ai.distill(a, parse(z.object({ task_id: id }), req.body).task_id));
  const sse = async (reply: FastifyReply, fn: (send: (o: object) => void, signal: AbortSignal) => Promise<void>) => {
    const ctl = new AbortController();
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' });
    res.on('close', () => ctl.abort());
    const send = (o: object) => { if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(o)}\n\n`); };
    try { await fn(send, ctl.signal); send({ done: true }); } catch (e) { if (!(e instanceof AppError)) console.error(e); send({ error: e instanceof AppError ? e.message : tr('系统出错了，请稍后再试。') }); }
    res.end();
  };
  route('POST', '/ai/ask', (a, req, reply) => { const b = parse(z.object({ question: str(5000).min(1), history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: text })).max(40) }), req.body); return sse(reply, (send, signal) => ai.ask(a, b.question, b.history, (refs) => send({ refs }), (t) => send({ t }), signal)); });
  route('POST', '/ai/weekly', (a, _req, reply) => sse(reply, (send, signal) => ai.weekly(a, (t) => send({ t }), signal)));

  /* ---------- 管理后台 ---------- */
  const admin = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, h: H) => route(method, `/admin${url}`, (a, req, reply) => { need(a, 'admin', tr('管理后台')); return h(a, req, reply); });
  const userShape = { username: str(50), name: str(50), title: str(50), password: str().optional(), role_ids: z.array(id).max(20), active: z.boolean().optional() };
  admin('GET', '/users', () => all<auth.UserRow>('SELECT id, username, name, title, active, must_change, created_at, last_login_at FROM users ORDER BY active DESC, id').map((u) => ({ ...u, role_ids: auth.rolesOf(u.id).map((r) => r.id) })));
  admin('POST', '/users', (a, req) => ({ id: auth.createUser(a, parse(z.object(userShape), req.body)) }));
  admin('PATCH', '/users/:id', (a, req) => auth.updateUser(a, pid(req), parse(z.object(userShape).partial(), req.body)));
  admin('GET', '/roles', () => ({ perms: auth.PERMS, roles: all('SELECT r.*, (SELECT count(*) FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE ur.role_id=r.id AND u.active=1) AS members FROM roles r ORDER BY r.id').map((r) => ({ ...r, perms: JSON.parse(r.perms) })) }));
  const roleShape = z.object({ name: str(30), description: str(), perms: z.array(str(50)).max(50) });
  admin('POST', '/roles', (a, req) => ({ id: auth.saveRole(a, null, parse(roleShape, req.body)) }));
  admin('PATCH', '/roles/:id', (a, req) => { auth.saveRole(a, pid(req), parse(roleShape, req.body)); });
  admin('DELETE', '/roles/:id', (a, req) => auth.deleteRole(a, pid(req)));
  admin('GET', '/settings', () => ({ team_name: setting('team_name', ''), wip_limit: tasks.wipLimit(), strict_order: tasks.strictOrder(), ai: ai.aiPublic(), backups: listBackups(), data_dir: DATA_DIR }));
  admin('PATCH', '/settings', (a, req) => { const b = parse(z.object({ team_name: str(50), wip_limit: z.number().int().min(1).max(10), strict_order: z.boolean() }).partial(), req.body); for (const [k, v] of Object.entries(b)) setSetting(k, v); logEvent(a, 'system', 0, 'settings', tr('修改了系统设置')); });
  admin('POST', '/ai', (a, req) => ai.saveAi(a, parse(z.object({ provider: z.enum(['anthropic', 'openai']), base_url: str(500), model: str(100), key: str(500).optional() }), req.body)));
  admin('POST', '/ai/test', async (a) => ({ reply: await ai.testAi(a) }));
  admin('POST', '/backup', (a) => { const f = backupNow(true); logEvent(a, 'system', 0, 'backup', tr('手动备份 {0}', f)); return { file: f }; });
  const site = (req: FastifyRequest) => setSetting('site_url', `${req.protocol}://${req.host}`);
  admin('GET', '/releases', () => releases.adminView());
  admin('POST', '/releases/sync', async () => { const r = await Promise.allSettled(releases.BRAND_KEYS.map(releases.syncBrand)); if (r.some((x) => x.status === 'rejected')) fail(502, tr('有一份清单没读到，过几分钟会自动再试。')); });
  admin('PATCH', '/releases', (a, req) => { const b = parse(z.object({ brand, public: z.boolean() }), req.body); site(req); releases.setPublic(a, b.brand, b.public); });
  admin('POST', '/robots', (a, req) => { const b = parse(z.object({ name: str(50), url: str(500), brands: z.array(brand).max(2) }), req.body); const rid = releases.addRobot(a, b); site(req); return { id: rid }; });
  admin('DELETE', '/robots/:id', (a, req) => releases.removeRobot(a, pid(req)));
  admin('POST', '/robots/:id/test', (_a, req) => releases.testRobot(pid(req)));
  admin('GET', '/events', () => all(`SELECT e.*, u.name AS who FROM events e LEFT JOIN users u ON u.id=e.user_id ORDER BY e.id DESC LIMIT 300`));

  /* ---------- MCP ---------- */
  const bearer = (req: FastifyRequest) => { const token = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1]; return token ? auth.tokenUser(token) : null; };
  app.route({
    // 传图写在参数里时内容大，放宽一些，超了由工具说清楚该怎么传；没有令牌的不等内容传完就拒绝。
    method: ['GET', 'POST', 'DELETE'], url: '/mcp', bodyLimit: 16 * 1024 * 1024, onRequest: async (req, reply) => { if (!bearer(req)) return reply.code(401).header('www-authenticate', 'Bearer').send({ error: tr('访问令牌无效。在网页的“接入 AI 工具”里新建一个。') }); }, handler: async (req, reply) => {
      const uid = bearer(req);
      if (!uid) return reply.code(401).header('www-authenticate', 'Bearer').send({ error: tr('访问令牌无效。在网页的“接入 AI 工具”里新建一个。') });
      const session = req.headers['mcp-session-id'];
      if (req.method === 'DELETE') { closeSession(session); return { ok: true }; }
      if (req.method === 'GET' && !req.headers.accept?.includes('text/event-stream')) return reply.code(406).send({ error: tr('这是给编程工具用的地址，在“接入 AI 工具”里看怎么配置。') });
      reply.hijack();
      if (req.method === 'GET') { streams.add(reply.raw); reply.raw.on('close', () => streams.delete(reply.raw)); return openStream(auth.actorOf(uid, 'ai'), session, reply.raw, () => bearer(req) === uid); }
      try { await handleMcp(auth.actorOf(uid, 'ai'), req.raw, reply.raw, req.body, `${req.protocol}://${req.host}`); } catch (e) { console.error('[mcp]', e); if (!reply.raw.headersSent) reply.raw.writeHead(500); reply.raw.end(); }
    },
  });

  app.post('/api/upload/:key', async (req) => takeUpload((req.params as { key: string }).key, req));

  /* ---------- 网页 ---------- */
  const dist = path.join(ROOT, 'dist');
  if (existsSync(dist)) await app.register(fastifyStatic, { root: dist, wildcard: false, index: false, setHeaders: (reply, p) => { reply.header('cache-control', p.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'); } });
  const page = () => { const h = readFileSync(path.join(dist, 'index.html'), 'utf8'); return UI === 'zh' ? h.replace('<html lang="en"', '<html lang="zh-CN"').replaceAll('Youxu', '有序') : h; };
  // 对外的版本页：标题和图标不带“有序”，搜索引擎不收录。
  const outside = (b: keyof typeof BRANDS) => readFileSync(path.join(dist, 'index.html'), 'utf8').replace(/<html lang="[^"]*"/, `<html lang="${BRANDS[b].lang === 'zh' ? 'zh-CN' : 'en'}"`).replace(/<title>[^<]*<\/title>/, `<title>${BRANDS[b].title}</title>`).replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="data:," />').replace(/\s*<(?:link rel="(?:manifest|apple-touch-icon)"|meta name="apple-mobile)[^>]*>/g, '');
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/') || req.method !== 'GET' || !existsSync(dist)) return reply.code(404).send({ error: tr('没有这个地址。') });
    const b = brandOfPath(req.url.match(/^\/v\/([\w-]+)/)?.[1] ?? '');
    if (b) return reply.header('cache-control', 'no-cache').header('x-robots-tag', 'noindex').type('text/html; charset=utf-8').send(outside(b));
    return reply.header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(page());
  });
  return app;
}

/* ---------- 备份 ---------- */
const BACKUP_DIR = path.join(DATA_DIR, 'backup');
export function listBackups() {
  return readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db')).map((f) => { const s = statSync(path.join(BACKUP_DIR, f)); return { file: f, size: s.size, at: s.mtime.toISOString() }; }).sort((x, y) => y.at.localeCompare(x.at));
}
export function backupNow(manual = false): string {
  const stamp = manual ? `${today()}-${now().slice(11, 19).replaceAll(':', '')}` : today();
  const name = `pm-${stamp}${manual ? tr('-手动') : ''}.db`;
  const file = path.join(BACKUP_DIR, name);
  if (!existsSync(file)) backupTo(file);
  for (const old of listBackups().filter((b) => !b.file.includes(tr('手动'))).slice(30)) rmSync(path.join(BACKUP_DIR, old.file), { force: true });
  return name;
}
export { update };
