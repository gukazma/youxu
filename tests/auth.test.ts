import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, call, ids, newTask, ok } from './helper.ts';

test('跨站请求被拒绝', async () => {
  assert.equal((await call('dev1', 'POST', '/notices/read', {}, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await call('dev1', 'POST', '/notices/read', {}, { origin: 'http://localhost', host: 'localhost' })).status, 200);
});
test('连续输错密码会锁定', async () => {
  for (let i = 0; i < 8; i++) assert.equal((await call(null, 'POST', '/login', { username: 'sale2', password: 'wrong' })).status, 401);
  assert.equal((await call(null, 'POST', '/login', { username: 'sale2', password: 'test-only-pass' })).status, 429);
});
test('一个人可以有多个角色，权限合并', async () => {
  const { roles } = await ok('admin', 'GET', '/admin/roles');
  const rid = (k: string) => roles.find((r: any) => r.key === k).id;
  assert.equal((await call('sup', 'GET', '/stats')).status, 403);
  await ok('admin', 'PATCH', `/admin/users/${ids.sup}`, { role_ids: [rid('support'), rid('leader')] });
  assert.equal((await call('sup', 'GET', '/stats')).status, 200);
  await ok('admin', 'PATCH', `/admin/users/${ids.sup}`, { role_ids: [rid('support')] });
  assert.equal((await call('sup', 'GET', '/stats')).status, 403, '权限收回立即生效');
});
test('自定义角色；不能把管理员全弄没', async () => {
  const { id } = await ok('admin', 'POST', '/admin/roles', { name: '实习生', description: '', perms: ['kb.view', '不存在的权限'] });
  const { roles } = await ok('admin', 'GET', '/admin/roles');
  assert.deepEqual(roles.find((r: any) => r.id === id).perms, ['kb.view']);
  const adminRole = roles.find((r: any) => r.key === 'admin');
  assert.equal((await call('admin', 'PATCH', `/admin/roles/${adminRole.id}`, { name: '管理员', description: '', perms: ['kb.view'] })).status, 409);
  assert.equal((await call('admin', 'PATCH', `/admin/users/${ids.admin}`, { role_ids: [id] })).status, 409);
  assert.equal((await call('admin', 'GET', '/admin/users')).status, 200, '失败的修改要回滚');
  assert.equal((await call('admin', 'DELETE', `/admin/roles/${adminRole.id}`)).status, 409);
  await ok('admin', 'DELETE', `/admin/roles/${id}`);
});
test('停用账号：有未完成任务先转走，停用后立即失效', async () => {
  const t = await newTask('还没做', 'dev2');
  assert.equal((await call('dev2', 'GET', '/home')).status, 200);
  assert.equal((await call('admin', 'PATCH', `/admin/users/${ids.dev2}`, { active: false })).status, 409);
  await ok('lead', 'POST', `/tasks/${t}/move`, { assignee_id: ids.dev1, index: 0 });
  await ok('admin', 'PATCH', `/admin/users/${ids.dev2}`, { active: false });
  assert.equal((await call('dev2', 'GET', '/home')).status, 401);
});
test('已初始化后不能再走安装流程', async () => {
  const r = await app.inject({ method: 'POST', url: '/api/setup', payload: { code: '1', name: 'x', username: 'x', password: 'xxxxxxxx', team: '' } });
  assert.equal(r.statusCode, 409);
});
test('首次登录直接设新密码，只改大小写也算新密码；之后再改才要旧密码', async () => {
  const { roles } = await ok('admin', 'GET', '/admin/roles'), dev = roles.find((r: any) => r.key === 'dev').id, login = (password: string) => app.inject({ method: 'POST', url: '/api/login', payload: { username: 'casey', password } });
  const { id } = await ok('admin', 'POST', '/admin/users', { username: 'casey', name: '新同事', title: '', password: 'first-pass-1', role_ids: [dev] });
  const change = async (from: string, body: object) => { const s = (await login(from)).cookies[0].value, r = await app.inject({ method: 'POST', url: '/api/me/password', payload: body, cookies: { pm_sid: s } }); return { status: r.statusCode, error: r.json().error as string }; };
  assert.match((await change('first-pass-1', { next: 'first-pass-1' })).error, /一样/); assert.match((await change('first-pass-1', { next: 'short' })).error, /8 位/);
  assert.equal((await change('first-pass-1', { next: 'First-pass-1' })).status, 200);
  assert.equal((await login('first-pass-1')).statusCode, 401, '大小写不同就是不同的密码'); assert.equal((await login('First-pass-1')).statusCode, 200);
  assert.match((await change('First-pass-1', { next: 'second-pass-1' })).error, /当前密码不对.*大小写/, '不是首次了，就要旧密码'); assert.equal((await change('First-pass-1', { old: 'First-pass-1', next: 'second-pass-1' })).status, 200);
  // 管理员重置以后，旧的登录作废，新密码进来又可以直接改。
  const s = (await login('second-pass-1')).cookies[0].value; await ok('admin', 'PATCH', `/admin/users/${id}`, { password: 'reset-pass-1' }); assert.equal((await app.inject({ method: 'POST', url: '/api/me/password', payload: { next: 'stolen-pass-1' }, cookies: { pm_sid: s } })).statusCode, 401);
  assert.equal((await change('reset-pass-1', { next: 'Reset-pass-1' })).status, 200);
});
test('改密码要验证旧密码', async () => {
  assert.equal((await call('boss', 'POST', '/me/password', { old: 'nope', next: 'another-pass-1' })).status, 400);
  assert.equal((await call('boss', 'POST', '/me/password', { old: 'test-only-pass', next: 'short' })).status, 400);
  await ok('boss', 'POST', '/me/password', { old: 'test-only-pass', next: 'another-pass-1' });
  assert.equal((await call('boss', 'GET', '/home')).status, 200, '当前登录不掉线');
});
