import { tr } from '../shared/i18n.ts';
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR, all, get, insert, run, tx, update } from './db.ts';
import { fail, logEvent, now, parseList, type Actor, type Via } from './util.ts';

export const PERMS: { key: string; name: string; group: string }[] = [
  { key: 'request.create', name: tr('提需求'), group: tr('auth.ts|需求') },
  { key: 'request.view_all', name: tr('查看所有人的需求、排期和项目'), group: tr('auth.ts|需求') },
  { key: 'request.triage', name: tr('评审需求'), group: tr('auth.ts|需求') },
  { key: 'task.work', name: tr('承接任务'), group: tr('auth.ts|任务') },
  { key: 'queue.manage', name: tr('派工与排序'), group: tr('auth.ts|任务') },
  { key: 'interrupt.request', name: tr('申请插队'), group: tr('auth.ts|任务') },
  { key: 'interrupt.approve', name: tr('批准插队'), group: tr('auth.ts|任务') },
  { key: 'project.manage', name: tr('新建和归档项目'), group: tr('auth.ts|项目') },
  { key: 'report.view', name: tr('查看团队统计'), group: tr('auth.ts|项目') },
  { key: 'kb.view', name: tr('查看文档'), group: tr('auth.ts|知识库') },
  { key: 'kb.edit', name: tr('编写文档'), group: tr('auth.ts|知识库') },
  { key: 'asset.view', name: tr('查看源码与交付物'), group: tr('auth.ts|知识库') },
  { key: 'asset.edit', name: tr('登记源码与交付物'), group: tr('auth.ts|知识库') },
  { key: 'ai.use', name: tr('使用 AI'), group: tr('系统') },
  { key: 'admin', name: tr('auth.ts|管理后台'), group: tr('系统') },
];
const ALL = PERMS.map((p) => p.key);
const BUILTIN_ROLES = [
  { key: 'admin', name: tr('管理员'), description: tr('管理账号、角色和系统设置'), perms: ALL.filter((p) => p !== 'task.work') },
  { key: 'leader', name: tr('领导'), description: tr('提需求、评审、拆任务、派工排序、批准插队'), perms: ['request.create', 'request.view_all', 'request.triage', 'queue.manage', 'interrupt.request', 'interrupt.approve', 'project.manage', 'report.view', 'kb.view', 'asset.view', 'ai.use'] },

  { key: 'dev', name: tr('研发'), description: tr('承接任务，沉淀源码和文档'), perms: ['request.create', 'task.work', 'interrupt.request', 'kb.view', 'kb.edit', 'asset.view', 'asset.edit', 'ai.use'] },
  { key: 'support', name: tr('技术'), description: tr('对接客户，提需求并跟进，参与验收'), perms: ['request.create', 'interrupt.request', 'kb.view', 'kb.edit', 'asset.view', 'ai.use'] },
  { key: 'sales', name: tr('销售'), description: tr('提交客户需求，查看自己需求的进展'), perms: ['request.create', 'interrupt.request', 'kb.view', 'ai.use'] },
];
for (const r of BUILTIN_ROLES) {
  if (!get('SELECT id FROM roles WHERE key=?', r.key)) insert('roles', { ...r, perms: JSON.stringify(r.perms), builtin: 1 });
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 }).toString('base64')}`;
}
function verifyPassword(pw: string, stored: string): boolean {
  const [, salt, hash] = stored.split('$');
  const want = Buffer.from(hash, 'base64');
  return timingSafeEqual(want, scryptSync(pw, Buffer.from(salt, 'base64'), want.length, { N: 16384, r: 8, p: 1 }));
}
export function checkPasswordRule(pw: string): void { if (pw.length < 8) fail(400, tr('密码至少 8 位。')); }

export interface UserRow { id: number; username: string; name: string; title: string; active: number; must_change: number; created_at: string; last_login_at: string | null }
export function rolesOf(userId: number): { id: number; key: string; name: string; perms: string }[] {
  return all('SELECT r.id, r.key, r.name, r.perms FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=? ORDER BY r.id', userId);
}
export function actorOf(userId: number, via: Via = 'web'): Actor {
  const u = get<UserRow>('SELECT * FROM users WHERE id=? AND active=1', userId);
  if (!u) fail(401, tr('账号不存在或已停用。'));
  const perms = new Set<string>();
  for (const r of rolesOf(userId)) for (const p of parseList(r.perms)) perms.add(p);
  return { id: u.id, name: u.name, perms, via };
}
export function usersWith(perm: string): number[] {
  return all<{ id: number; perms: string }>(`SELECT u.id, r.perms FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.active=1`)
    .filter((r) => parseList(r.perms).includes(perm)).map((r) => r.id);
}

/* ---------- 首次安装 ---------- */
const SETUP_FILE = path.join(DATA_DIR, 'setup-code.txt');
export const needsSetup = () => !get('SELECT id FROM users LIMIT 1');
export function ensureSetupCode(): string | null {
  if (!needsSetup()) return null;
  if (!existsSync(SETUP_FILE)) writeFileSync(SETUP_FILE, String(randomInt(10_000_000, 99_999_999)), 'utf8');
  return SETUP_FILE;
}
let setupFails = 0;
export function setup(input: { code: string; name: string; username: string; password: string }): number {
  if (!needsSetup()) fail(409, tr('系统已经初始化过了，请直接登录。'));
  if (setupFails >= 20) fail(429, tr('安装码错误次数太多，请重启服务后再试。'));
  ensureSetupCode();
  if (input.code.trim() !== readFileSync(SETUP_FILE, 'utf8').trim()) { setupFails++; fail(400, tr('安装码不对。安装码在服务器 data 目录的 setup-code.txt 里。')); }
  checkPasswordRule(input.password);
  const id = createUser(null, { ...input, title: '', role_ids: [get<{ id: number }>(`SELECT id FROM roles WHERE key='admin'`)!.id] });
  rmSync(SETUP_FILE, { force: true });
  return id;
}

/* ---------- 登录 ---------- */
const failures = new Map<string, { n: number; until: number }>();
const DUMMY = hashPassword(randomBytes(8).toString('hex'));
export function login(username: string, password: string, ip: string): { token: string; user: UserRow } {
  const key = `${username.toLowerCase()}|${ip}`;
  const f = failures.get(key);
  if (f && f.n >= 8 && f.until > Date.now()) fail(429, tr('密码错误次数太多，请 15 分钟后再试。'));
  const u = get<UserRow & { password_hash: string }>('SELECT * FROM users WHERE username=?', username.trim());
  const ok = verifyPassword(password, u?.password_hash ?? DUMMY);
  if (!u || !ok || !u.active) {
    const n = f && f.until > Date.now() ? f.n + 1 : 1;
    failures.set(key, { n, until: Date.now() + 15 * 60_000 });
    fail(401, tr('用户名或密码不对。密码区分大小写。'));
  }
  failures.delete(key);
  return { token: openSession(u.id), user: u };
}
export const SESSION_DAYS = 30;
export function openSession(userId: number): string {
  const token = randomBytes(32).toString('base64url');
  run('INSERT INTO sessions (hash,user_id,created_at,expires_at) VALUES (?,?,?,?)', sha(token), userId, now(), new Date(Date.now() + SESSION_DAYS * 864e5).toISOString());
  run('DELETE FROM sessions WHERE expires_at < ?', now());
  run('UPDATE users SET last_login_at=? WHERE id=?', now(), userId);
  return token;
}
export function sessionUser(token: string | undefined): number | null {
  if (!token) return null;
  return get<{ user_id: number }>('SELECT s.user_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires_at>? AND u.active=1', sha(token), now())?.user_id ?? null;
}
export function closeSession(token: string | undefined): void { if (token) run('DELETE FROM sessions WHERE hash=?', sha(token)); }

/* ---------- 给 AI 工具用的访问令牌 ---------- */
export function createToken(a: Actor, name: string): string {
  const token = `pm_${randomBytes(24).toString('base64url')}`;
  insert('tokens', { user_id: a.id, name, hash: sha(token), hint: `${token.slice(0, 7)}…${token.slice(-4)}`, created_at: now() });
  logEvent(a, 'user', a.id, 'token', tr('创建了访问令牌「{0}」', name));
  return token;
}
export function tokenUser(token: string): number | null {
  const t = get<{ id: number; user_id: number }>('SELECT t.id, t.user_id FROM tokens t JOIN users u ON u.id=t.user_id WHERE t.hash=? AND u.active=1', sha(token));
  if (!t) return null;
  run('UPDATE tokens SET last_used_at=? WHERE id=?', now(), t.id);
  return t.user_id;
}

/* ---------- 账号与角色 ---------- */
export interface UserInput { username: string; name: string; title: string; password?: string; role_ids: number[]; active?: boolean }
export function createUser(a: Actor | null, i: UserInput): number {
  checkPasswordRule(i.password ?? '');
  const username = i.username.trim();
  if (!username || !i.name.trim()) fail(400, tr('用户名和姓名都要填。'));
  if (get('SELECT id FROM users WHERE username=?', username)) fail(409, tr('用户名「{0}」已经有人用了。', username));
  return tx(() => {
    const id = insert('users', { username, name: i.name.trim(), title: i.title, password_hash: hashPassword(i.password!), must_change: a ? 1 : 0, created_at: now() });
    setRoles(id, i.role_ids);
    logEvent(a, 'user', id, 'create', tr('新增账号 {0}', i.name));
    return id;
  });
}
function setRoles(userId: number, roleIds: number[]): void {
  if (!roleIds.length) fail(400, tr('至少给这个人选一个角色。'));
  run('DELETE FROM user_roles WHERE user_id=?', userId);
  for (const r of new Set(roleIds)) run('INSERT INTO user_roles (user_id,role_id) VALUES (?,?)', userId, r);
}
function assertAdminLeft(): void { if (!usersWith('admin').length) fail(409, tr('至少要保留一个能进管理后台的账号。')); }
export function updateUser(a: Actor, id: number, i: Partial<UserInput>): void {
  const u = get<UserRow>('SELECT * FROM users WHERE id=?', id) ?? fail(404, tr('没有这个账号。'));
  if (i.active === false) {
    const open = get<{ n: number }>(`SELECT count(*) n FROM tasks WHERE assignee_id=? AND status IN ('doing','paused','queued','review')`, id)!.n;
    if (open) fail(409, tr('{0} 名下还有 {1} 件没完成的任务，先在排期里转给别人再停用。', u.name, open));
  }
  tx(() => {
    update('users', id, { name: i.name?.trim() || undefined, title: i.title, active: i.active });
    if (i.password) { checkPasswordRule(i.password); update('users', id, { password_hash: hashPassword(i.password), must_change: a.id === id ? 0 : 1 }); run('DELETE FROM sessions WHERE user_id=?', id); }
    if (i.role_ids) setRoles(id, i.role_ids);
    if (i.active === false) { run('DELETE FROM sessions WHERE user_id=?', id); run('DELETE FROM tokens WHERE user_id=?', id); }
    assertAdminLeft();
    logEvent(a, 'user', id, 'update', `${i.password ? tr('重置了密码') : i.active === false ? tr('停用了账号') : tr('修改了账号')} ${u.name}`);
  });
}
/** 第一次登录、或管理员刚重置过时，他就是用那个密码进来的，不再问一遍：重置时旧的登录都作废了，不会是别人留下的登录。 */
export function changePassword(a: Actor, oldPw: string | undefined, newPw: string, keep?: string): void {
  const u = get<{ password_hash: string; must_change: number }>('SELECT password_hash, must_change FROM users WHERE id=?', a.id)!;
  if (!u.must_change && !verifyPassword(oldPw ?? '', u.password_hash)) fail(400, tr('当前密码不对。密码区分大小写，点右边的眼睛可以看到输入的内容。'));
  checkPasswordRule(newPw);
  if (verifyPassword(newPw, u.password_hash)) fail(400, tr('新密码和现在的一样，换一个。'));
  update('users', a.id, { password_hash: hashPassword(newPw), must_change: 0 });
  run('DELETE FROM sessions WHERE user_id=? AND hash<>?', a.id, keep ? sha(keep) : '');
}
export function saveRole(a: Actor, id: number | null, i: { name: string; description: string; perms: string[] }): number {
  if (!i.name.trim()) fail(400, tr('角色要有名字。'));
  const perms = JSON.stringify(ALL.filter((p) => i.perms.includes(p)));
  return tx(() => {
    if (id) { if (!get('SELECT id FROM roles WHERE id=?', id)) fail(404, tr('没有这个角色。')); update('roles', id, { name: i.name.trim(), description: i.description, perms }); }
    else id = insert('roles', { key: `r_${randomBytes(4).toString('hex')}`, name: i.name.trim(), description: i.description, perms });
    assertAdminLeft();
    logEvent(a, 'user', id, 'role', tr('保存角色「{0}」', i.name));
    return id;
  });
}
export function deleteRole(a: Actor, id: number): void {
  const r = get<{ name: string; builtin: number }>('SELECT * FROM roles WHERE id=?', id) ?? fail(404, tr('没有这个角色。'));
  if (r.builtin) fail(409, tr('内置角色不能删，可以改它的权限。'));
  if (get('SELECT 1 FROM user_roles WHERE role_id=?', id)) fail(409, tr('还有人是「{0}」，先给他们换个角色。', r.name));
  run('DELETE FROM roles WHERE id=?', id);
  logEvent(a, 'user', id, 'role', tr('删除角色「{0}」', r.name));
}
