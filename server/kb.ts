/** 项目、知识库文档、源码与交付物登记。 */
import { tr } from '../shared/i18n.ts';
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { all, get, insert, run, tx, update } from './db.ts';
import { indexEntity } from './search.ts';
import { can, fail, logEvent, need, notify, now, parseList, plain, type Actor } from './util.ts';
import { coverOf } from './media.ts';
import { RUNNING, customerId } from './requests.ts';
import { maskProject, mustSee, projectScope, requestScope, taskScope } from './scope.ts';
import { TASK_SELECT, progressOf, queueOf } from './tasks.ts';

export const DOC_CATEGORIES: Record<string, string> = { solution: tr('解决方案'), deploy: tr('部署手册'), tech: tr('技术文档'), pitfall: tr('踩坑记录'), meeting: tr('会议与周报'), customer: tr('客户资料'), note: tr('其他') };
export const ASSET_KINDS: Record<string, string> = { repo: tr('源码仓库'), package: tr('交付包'), data: tr('数据与模型'), env: tr('运行环境'), other: tr('其他') };

/* ---------- 项目 ---------- */
export function listProjects(a: Actor) {
  return all(`SELECT p.*, c.name AS customer_name, u.name AS lead_name, ${progressOf('t.project_id=p.id')} AS progress,
    (SELECT count(*) FROM tasks t WHERE t.project_id=p.id AND t.status<>'cancelled') AS task_total,
    (SELECT count(*) FROM tasks t WHERE t.project_id=p.id AND t.status IN ('done','ready')) AS task_done,
    (SELECT count(*) FROM tasks t WHERE t.project_id=p.id AND t.blocked_reason IS NOT NULL AND t.status IN ('queued','paused')) AS task_blocked,
    (SELECT count(*) FROM assets a WHERE a.project_id=p.id AND a.hidden=0 AND a.check_status='missing') AS asset_missing,
    coalesce(p.cover_file_id, (SELECT f.id FROM files f WHERE f.entity='project' AND f.entity_id=p.id AND f.inline=0 AND f.hidden=0 AND (f.mime LIKE 'image/%' OR f.thumb IS NOT NULL) ORDER BY f.mime LIKE 'image/%' DESC, f.id LIMIT 1)) AS cover
    FROM projects p LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN users u ON u.id=p.lead_id WHERE ${projectScope(a)}
    ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'maintain' THEN 1 ELSE 2 END, p.updated_at DESC`)
    .map((p) => ({ ...p, cover: p.cover ?? coverOf(p.summary)?.id ?? null, checklist: checklist(p.id) }));
}
/** 归档清单：缺一样，以后就可能找不回来。 */
export function checklist(projectId: number): { key: string; label: string; ok: boolean; hint: string }[] {
  const assets = all<{ kind: string; version_ref: string; check_status: string }>('SELECT kind, version_ref, check_status FROM assets WHERE project_id=? AND hidden=0', projectId);
  const docs = new Set(all<{ category: string }>('SELECT DISTINCT category FROM docs WHERE project_id=? AND hidden=0', projectId).map((d) => d.category));
  const repo = assets.filter((x) => x.kind === 'repo');
  const pkg = assets.filter((x) => x.kind === 'package');
  const open = get<{ n: number }>(`SELECT count(*) n FROM tasks WHERE project_id=? AND status NOT IN ('done','cancelled')`, projectId)!.n;
  return [
    { key: 'repo', label: tr('源码仓库'), ok: repo.some((x) => x.version_ref && x.check_status !== 'missing'), hint: !repo.length ? tr('还没登记源码在哪') : repo.every((x) => x.check_status === 'missing') ? tr('登记的位置找不到了') : tr('要写明交付时的分支、标签或提交号') },
    { key: 'solution', label: tr('解决方案'), ok: docs.has('solution'), hint: tr('写一篇“解决方案”：客户要什么、怎么做的') },
    { key: 'deploy', label: tr('部署手册'), ok: docs.has('deploy'), hint: tr('写一篇“部署手册”：怎么编译、安装、配置') },
    { key: 'package', label: tr('交付包'), ok: pkg.some((x) => x.check_status !== 'missing'), hint: pkg.length ? tr('登记的位置找不到了') : tr('登记发给客户的安装包放在哪') },
    { key: 'tasks', label: tr('任务清零'), ok: open === 0, hint: tr('还有 {0} 件任务没结束', open) },
  ];
}
export function projectDetail(a: Actor, id: number) {
  mustSee(a, 'project', id); const p = listProjects(a).find((x) => x.id === id)!;
  const eta = new Map<number, { eta_end: string; late: boolean }>();
  const tasks = all(`${TASK_SELECT} WHERE t.project_id=? AND ${taskScope(a)} ORDER BY CASE t.status WHEN 'doing' THEN 0 WHEN 'review' THEN 1 WHEN 'paused' THEN 2 WHEN 'queued' THEN 3 WHEN 'ready' THEN 4 ELSE 5 END, t.rank, t.id DESC`, id);
  for (const uid of new Set(tasks.map((t) => t.assignee_id))) if (uid) for (const q of queueOf(uid)) eta.set(q.id, q);
  return {
    ...p,
    tasks: tasks.map((t) => ({ ...t, last_note: plain(t.last_note), eta_end: eta.get(t.id)?.eta_end ?? null, late: eta.get(t.id)?.late ?? false })),
    requests: all(`SELECT r.id, r.title, r.status, r.urgency, r.submitter_id, u.name AS submitter_name, r.created_at, ${progressOf('t.request_id=r.id')} AS progress FROM requests r JOIN users u ON u.id=r.submitter_id WHERE r.project_id=? AND ${requestScope(a)} ORDER BY r.id DESC`, id).map((r) => ({ ...r, progress: RUNNING.includes(r.status) ? r.progress : null })),
    docs: can(a, 'kb.view') ? listDocs(a, id) : [],
    assets: can(a, 'asset.view') ? listAssets(a, id) : [],
  };
}
export interface ProjectInput { name: string; customer?: string | null; lead_id?: number | null; summary?: string; due_date?: string | null; status?: string; cover_file_id?: number }
export function createProject(a: Actor, i: ProjectInput): number {
  need(a, 'project.manage', tr('新建和归档项目'));
  if (!i.name.trim()) fail(400, tr('项目要有名字。'));
  if (get('SELECT 1 FROM projects WHERE name=?', i.name.trim())) fail(409, tr('已经有一个叫「{0}」的项目了。', i.name.trim()));
  return tx(() => {
    const id = insert('projects', { name: i.name.trim(), customer_id: customerId(i.customer), lead_id: i.lead_id, summary: i.summary ?? '', due_date: i.due_date || null, created_by: a.id, created_at: now(), updated_at: now() });
    logEvent(a, 'project', id, 'create', tr('新建项目 {0}', i.name.trim()));
    notify([i.lead_id], tr('你是新项目的负责人：{0}', i.name.trim()), `/project/${id}`, a.id);
    indexEntity('project', id);
    return id;
  });
}
export function patchProject(a: Actor, id: number, i: Partial<ProjectInput>): void {
  const p = get('SELECT * FROM projects WHERE id=?', id) ?? fail(404, tr('没有这个项目。'));
  if (p.lead_id !== a.id) need(a, 'project.manage', tr('新建和归档项目'));
  if (i.status === 'archived') fail(400, tr('归档请走归档清单。'));
  if (i.cover_file_id && !get(`SELECT 1 FROM files WHERE id=? AND entity='project' AND entity_id=? AND hidden=0 AND (mime LIKE 'image/%' OR thumb IS NOT NULL)`, i.cover_file_id, id)) fail(400, tr('封面要从这个项目的图片或视频里选。'));
  tx(() => {
    update('projects', id, { name: i.name?.trim() || undefined, summary: i.summary, status: i.status, cover_file_id: i.cover_file_id, updated_at: now() });
    if (i.customer !== undefined) run('UPDATE projects SET customer_id=? WHERE id=?', customerId(i.customer), id);
    if (i.lead_id !== undefined) run('UPDATE projects SET lead_id=? WHERE id=?', i.lead_id, id);
    if (i.due_date !== undefined) run('UPDATE projects SET due_date=? WHERE id=?', i.due_date || null, id);
    if (i.status) run('UPDATE projects SET archived_at=NULL, archive_note=NULL WHERE id=?', id);
    logEvent(a, 'project', id, 'update', tr('修改了项目信息'));
    indexEntity('project', id);
  });
}
export function archiveProject(a: Actor, id: number, note: string): void {
  need(a, 'project.manage', tr('新建和归档项目'));
  const missing = checklist(id).filter((c) => !c.ok);
  if (missing.length && !note.trim()) fail(409, tr('归档清单还缺：{0}。补齐后再归档，或者写明为什么可以不要。', missing.map((m) => m.label).join(tr('、'))));
  update('projects', id, { status: 'archived', archived_at: now(), archive_note: note.trim(), updated_at: now() });
  logEvent(a, 'project', id, 'archive', missing.length ? tr('缺 {0} 仍归档：{1}', missing.map((m) => m.label).join(tr('、')), note.trim()) : tr('清单齐全，项目归档'));
}

/* ---------- 文档 ---------- */
export function listDocs(a: Actor, projectId?: number, hidden = false) {
  need(a, 'kb.view', tr('查看文档'));
  return maskProject(a, all(`SELECT d.id, d.title, d.category, d.tags, d.project_id, d.version, d.updated_at, d.hidden, d.body, p.name AS project_name, u.name AS editor_name
    FROM docs d LEFT JOIN projects p ON p.id=d.project_id LEFT JOIN users u ON u.id=d.updated_by
    WHERE d.hidden=? AND (? IS NULL OR d.project_id=?) ORDER BY d.updated_at DESC`, hidden, projectId, projectId).map(({ body, ...d }) => ({ ...d, tags: parseList(d.tags), cover: coverOf(body), excerpt: plain(body) } as any)));
}
export function docDetail(a: Actor, id: number) {
  need(a, 'kb.view', tr('查看文档'));
  const d = get(`SELECT d.*, p.name AS project_name, u.name AS editor_name, w.name AS author_name FROM docs d LEFT JOIN projects p ON p.id=d.project_id LEFT JOIN users u ON u.id=d.updated_by LEFT JOIN users w ON w.id=d.author_id WHERE d.id=?`, id) ?? fail(404, tr('没有这篇文档。'));
  return { ...maskProject(a, [d])[0], tags: parseList(d.tags), versions: all(`SELECT v.version, v.title, v.created_at, u.name AS editor_name FROM doc_versions v LEFT JOIN users u ON u.id=v.editor_id WHERE v.doc_id=? ORDER BY v.version DESC`, id) };
}
export function docVersion(a: Actor, id: number, version: number) {
  need(a, 'kb.view', tr('查看文档'));
  return get('SELECT version, title, body, created_at FROM doc_versions WHERE doc_id=? AND version=?', id, version) ?? fail(404, tr('没有这个版本。'));
}
export interface DocInput { title: string; category?: string; body?: string; tags?: string[]; project_id?: number | null; task_id?: number | null }
export function saveDoc(a: Actor, id: number | null, i: Partial<DocInput> & { base_version?: number }): number {
  need(a, 'kb.edit', tr('编写文档'));
  if (i.category && !DOC_CATEGORIES[i.category]) fail(400, tr('没有「{0}」这个分类。', i.category));
  return tx(() => {
    if (id) {
      const d = get('SELECT * FROM docs WHERE id=?', id) ?? fail(404, tr('没有这篇文档。'));
      if (i.base_version && i.base_version !== d.version) fail(409, tr('你编辑期间别人改过这篇文档。先复制你的内容，刷新后再合并。'));
      const title = i.title?.trim() || d.title, body = i.body ?? d.body;
      const changed = title !== d.title || body !== d.body;
      update('docs', id, { title, body, category: i.category, tags: i.tags ? JSON.stringify(i.tags) : undefined, version: changed ? d.version + 1 : d.version, updated_by: a.id, updated_at: now() });
      if (i.project_id !== undefined) run('UPDATE docs SET project_id=? WHERE id=?', i.project_id, id);
      if (changed) insert('doc_versions', { doc_id: id, version: d.version + 1, title, body, editor_id: a.id, created_at: now() });
      logEvent(a, 'doc', id, 'update', tr('更新文档 {0}', title));
    } else {
      if (!i.title?.trim()) fail(400, tr('文档要有标题。'));
      id = insert('docs', { title: i.title!.trim(), category: i.category ?? 'note', body: i.body ?? '', tags: JSON.stringify(i.tags ?? []), project_id: i.project_id, task_id: i.task_id, author_id: a.id, updated_by: a.id, created_at: now(), updated_at: now() });
      insert('doc_versions', { doc_id: id, version: 1, title: i.title!.trim(), body: i.body ?? '', editor_id: a.id, created_at: now() });
      logEvent(a, 'doc', id, 'create', tr('新建文档 {0}', i.title!.trim()));
    }
    indexEntity('doc', id);
    return id;
  });
}
/** 只收起，不真删；管理员能找回。 */
export function hideItem(a: Actor, kind: 'doc' | 'asset', id: number, hidden: boolean): void {
  if (hidden) need(a, kind === 'doc' ? 'kb.edit' : 'asset.edit', tr('编辑知识库')); else need(a, 'admin', tr('管理后台'));
  const table = kind === 'doc' ? 'docs' : 'assets';
  if (!get(`SELECT 1 FROM ${table} WHERE id=?`, id)) fail(404, tr('没有这一条。'));
  update(table, id, { hidden, updated_at: now() });
  logEvent(a, kind, id, hidden ? 'hide' : 'restore', hidden ? tr('移到回收站') : tr('从回收站恢复'));
  indexEntity(kind, id);
}

/* ---------- 源码与交付物 ---------- */
const ASSET_SELECT = `SELECT a.*, p.name AS project_name, u.name AS owner_name FROM assets a LEFT JOIN projects p ON p.id=a.project_id LEFT JOIN users u ON u.id=a.owner_id`;
export function listAssets(a: Actor, projectId?: number, hidden = false) {
  need(a, 'asset.view', tr('查看源码与交付物'));
  return maskProject(a, all(`${ASSET_SELECT} WHERE a.hidden=? AND (? IS NULL OR a.project_id=?) ORDER BY CASE a.check_status WHEN 'missing' THEN 0 ELSE 1 END, a.updated_at DESC`, hidden, projectId, projectId)).map((x) => ({ ...x, tags: parseList(x.tags) }));
}
export function assetDetail(a: Actor, id: number) {
  need(a, 'asset.view', tr('查看源码与交付物'));
  const x = get(`${ASSET_SELECT} WHERE a.id=?`, id) ?? fail(404, tr('没有这一条。'));
  return { ...maskProject(a, [x])[0], tags: parseList(x.tags) };
}
export interface AssetInput { name: string; kind?: string; location: string; version_ref?: string; build_notes?: string; description?: string; tags?: string[]; project_id?: number | null; owner_id?: number | null }
export function saveAsset(a: Actor, id: number | null, i: Partial<AssetInput>): number {
  need(a, 'asset.edit', tr('登记源码与交付物'));
  if (i.kind && !ASSET_KINDS[i.kind]) fail(400, tr('没有「{0}」这个类型。', i.kind));
  if (i.location && /\/\/[^/@\s]+:[^/@\s]+@/.test(i.location)) fail(400, tr('地址里带了账号密码，请去掉后再登记。'));
  return tx(() => {
    const row = { name: i.name?.trim(), kind: i.kind, location: i.location?.trim(), version_ref: i.version_ref?.trim(), build_notes: i.build_notes, description: i.description, tags: i.tags ? JSON.stringify(i.tags) : undefined, updated_at: now() };
    if (id) {
      if (!get('SELECT 1 FROM assets WHERE id=?', id)) fail(404, tr('没有这一条。'));
      if (row.name === '' || row.location === '') fail(400, tr('名称和存放位置都要填。'));
      update('assets', id, { ...row, check_status: i.location !== undefined || i.version_ref !== undefined ? 'unknown' : undefined });
      if (i.project_id !== undefined) run('UPDATE assets SET project_id=? WHERE id=?', i.project_id, id);
      if (i.owner_id !== undefined) run('UPDATE assets SET owner_id=? WHERE id=?', i.owner_id, id);
      logEvent(a, 'asset', id, 'update', tr('更新登记 {0}', row.name ?? '').trim());
    } else {
      if (!row.name || !row.location) fail(400, tr('名称和存放位置都要填。'));
      id = insert('assets', { ...row, kind: i.kind ?? 'repo', version_ref: row.version_ref ?? '', build_notes: i.build_notes ?? '', description: i.description ?? '', tags: row.tags ?? '[]', project_id: i.project_id, owner_id: i.owner_id ?? a.id, created_at: now() });
      logEvent(a, 'asset', id, 'create', tr('登记了 {0}', row.name));
    }
    indexEntity('asset', id);
    return id;
  });
}

type Check = { status: 'ok' | 'missing' | 'unknown'; message: string };
const isGitUrl = (s: string) => /^(https?|ssh|git):\/\/[^\s-]/i.test(s) || /^[\w.][\w.-]*@[\w.-]+:[^\s]+$/.test(s);
function gitRefs(url: string): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile('git', ['ls-remote', '--', url], {
      timeout: 20_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ALLOW_PROTOCOL: 'https:http:ssh:git:file', GIT_SSH_COMMAND: 'ssh -oBatchMode=yes -oConnectTimeout=10' },
    }, (e, out, err) => resolve({ ok: !e, out: String(out), err: String(err || e?.message || '') }));
  });
}
/** 云服务器自己的元数据地址，里面可能有凭据，不让检查功能去碰。 */
const METADATA = /\/\/(100\.100\.100\.200|169\.254\.\d+\.\d+)(?=[:/]|$)/;
async function probe(kind: string, location: string, ref: string): Promise<Check> {
  const win = /^[a-z]:[\\/]/i.test(location) || location.startsWith('\\\\'), local = win || location.startsWith('/');
  // 部署在云服务器上时看不到公司里的盘符和共享盘，不能当成“丢了”。
  if (win && process.platform !== 'win32') return { status: 'unknown', message: tr('这是公司电脑或共享盘上的路径，部署在外面的服务器看不到，请人工确认') };
  if (METADATA.test(location)) return { status: 'unknown', message: tr('这个地址不做检查') };
  if (local) {
    try { await stat(location); } catch (e: any) { return e?.code === 'ENOENT' ? { status: 'missing', message: tr('这个路径不存在') } : { status: 'unknown', message: tr('服务器访问不了这个路径（{0}）', e?.code ?? tr('未知错误')) }; }
    if (kind !== 'repo') return { status: 'ok', message: tr('路径存在') };
  }
  if (kind === 'repo') {
    if (!local && !isGitUrl(location)) return { status: 'unknown', message: tr('不是能识别的 Git 地址或路径') };
    const r = await gitRefs(location);
    if (!r.ok) {
      if (local) return { status: 'unknown', message: tr('文件夹在，但不是 Git 仓库，没有版本记录') };
      if (/not found|does not exist|repository.*not.*exist/i.test(r.err)) return { status: 'missing', message: tr('远程说没有这个仓库，或服务器账号没权限') };
      return { status: 'unknown', message: /auth|permission|denied|could not read|terminal prompts/i.test(r.err) ? tr('服务器没有访问这个仓库的权限') : tr('连不上仓库地址') };
    }
    if (!r.out.trim()) return { status: 'missing', message: tr('仓库是空的，没有任何提交') };
    if (!ref) return { status: 'ok', message: tr('仓库能访问，还没写交付版本') };
    const hit = r.out.split('\n').some((l) => { const [h, name = ''] = l.trim().split(/\s+/); return name === `refs/heads/${ref}` || name === `refs/tags/${ref}` || name === ref || (/^[0-9a-f]{7,40}$/i.test(ref) && h.startsWith(ref.toLowerCase())); });
    if (hit) return { status: 'ok', message: tr('仓库和版本 {0} 都在', ref) };
    if (/^[0-9a-f]{7,40}$/i.test(ref)) return { status: 'ok', message: tr('仓库能访问；这个提交不在分支末端，建议打个标签') };
    return { status: 'missing', message: tr('仓库在，但没有叫 {0} 的分支或标签', ref) };
  }
  if (/^https?:\/\//i.test(location)) {
    try {
      const r = await fetch(location, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(12_000) });
      if (r.status === 404 || r.status === 410) return { status: 'missing', message: tr('链接打不开（{0}）', r.status) };
      return r.ok ? { status: 'ok', message: tr('链接能打开') } : { status: 'unknown', message: tr('链接返回 {0}，可能要登录', r.status) };
    } catch { return { status: 'unknown', message: tr('服务器连不上这个链接') }; }
  }
  return { status: 'unknown', message: tr('不是路径也不是链接，没法自动检查') };
}
export async function checkAsset(id: number): Promise<Check> {
  const x = get<{ name: string; kind: string; location: string; version_ref: string; check_status: string; owner_id: number | null }>('SELECT * FROM assets WHERE id=?', id) ?? fail(404, tr('没有这一条。'));
  const r = await probe(x.kind, x.location, x.version_ref);
  update('assets', id, { check_status: r.status, check_message: r.message, checked_at: now() });
  if (r.status === 'missing' && x.check_status !== 'missing') {
    logEvent(null, 'asset', id, 'missing', tr('检查发现找不到了：{0}（{1}）', x.name, r.message));
    notify([x.owner_id], tr('登记的内容找不到了：{0}', x.name), '/kb?tab=assets');
  }
  return r;
}
/** 每天把登记过的位置都检查一遍，丢了当天就能发现。 */
export async function checkStaleAssets(maxAgeHours = 24): Promise<number> {
  const list = all<{ id: number }>('SELECT id FROM assets WHERE hidden=0 AND (checked_at IS NULL OR checked_at < ?) ORDER BY checked_at LIMIT 500', new Date(Date.now() - maxAgeHours * 36e5).toISOString());
  const work = [...list];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let x = work.shift(); x; x = work.shift()) await checkAsset(x.id).catch(() => {}); }));
  return list.length;
}
