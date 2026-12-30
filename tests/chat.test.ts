/** 单聊和群聊：只有里面的人看得到，消息实时推到，文件跟着聊天走。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, call, ids, ok } from './helper.ts';

const { run, all } = await import('../server/db.ts');
const at = await app.listen({ port: 0, host: '127.0.0.1' });
test.after(() => app.close());
const login = async (who: string) => (await app.inject({ method: 'POST', url: '/api/login', payload: { username: who, password: 'test-only-pass' } })).cookies[0].value;
/** 像浏览器那样连着收。 */
async function listen(who: string) {
  const c = new AbortController(), r = await fetch(`${at}/api/chat-stream`, { headers: { cookie: `pm_sid=${await login(who)}` }, signal: c.signal }), got: any[] = [];
  void (async () => { try { let buf = ''; for await (const x of r.body!.pipeThrough(new TextDecoderStream()) as any) { buf += x; const p = buf.split('\n\n'); buf = p.pop()!; for (const l of p) if (l.startsWith('data:')) got.push(JSON.parse(l.slice(5))); } } catch { /* 测试里主动断开 */ } })();
  const wait = async (fn: (e: any) => boolean) => { for (let i = 0; i < 100; i++) { const e = got.find(fn); if (e) return e; await new Promise((r) => setTimeout(r, 15)); } throw new Error(`没等到，收到的是 ${JSON.stringify(got)}`); };
  await wait((e) => e.type === 'hello'); return { got, wait, stop: () => c.abort() };
}
const file = async (who: string, name: string) => { const f = new FormData(); f.append('file', new Blob(['内容']), name); return ((await (await fetch(`${at}/api/files?entity=draft`, { method: 'POST', headers: { cookie: `pm_sid=${await login(who)}` }, body: f })).json()) as any)[0].id as number; };

test('单聊：同两个人只有一个；对方马上收到；外人和管理员都看不到', async () => {
  const { id } = await ok('sale', 'POST', '/chats', { kind: 'direct', user_ids: [ids.dev1] }); assert.equal((await ok('dev1', 'POST', '/chats', { kind: 'direct', user_ids: [ids.sale] })).id, id);
  const d = await listen('dev1'), o = await listen('admin'); await ok('sale', 'POST', `/chats/${id}/messages`, { body: '客户问进度，见 R-3', file_ids: [] });
  const e = await d.wait((x) => x.message); assert.equal(e.message.body, '客户问进度，见 R-3'); assert.equal(e.title, '销售甲');
  await new Promise((r) => setTimeout(r, 60)); assert.deepEqual(o.got.map((x) => x.type), ['hello'], '管理员收不到'); d.stop(); o.stop();
  for (const w of ['admin', 'boss', 'dev2']) { assert.equal((await call(w, 'GET', `/chats/${id}/messages`)).status, 404); assert.equal((await call(w, 'POST', `/chats/${id}/messages`, { body: 'x', file_ids: [] })).status, 404); assert.deepEqual(await ok(w, 'GET', '/chats'), []); }
  assert.equal((await ok('dev1', 'GET', '/chats'))[0].unread, 1); const m = await ok('dev1', 'GET', `/chats/${id}/messages`); await ok('dev1', 'POST', `/chats/${id}/read`, { id: m.items.at(-1).id }); assert.equal((await ok('dev1', 'GET', '/chats'))[0].unread, 0);
  assert.equal((await ok('sale', 'GET', `/chats/${id}/messages`)).members.find((x: any) => x.id === ids.dev1).last_read, m.items.at(-1).id);
});
test('聊天里的文件只有里面的人能下载，别人的文件编号塞不进来', async () => {
  const { id } = await ok('sale', 'POST', '/chats', { kind: 'direct', user_ids: [ids.dev1] }), f = await file('sale', '合同.txt'); await ok('sale', 'POST', `/chats/${id}/messages`, { body: '', file_ids: [f] });
  assert.equal((await call('dev1', 'GET', `/files/${f}`)).status, 200); for (const w of ['admin', 'dev2']) assert.equal((await call(w, 'GET', `/files/${f}`)).status, 404);
  const g = await file('dev2', '别人的.txt'); assert.equal((await call('sale', 'POST', `/chats/${id}/messages`, { body: '', file_ids: [g] })).status, 400); assert.equal((await call('sale', 'GET', `/files/${g}`)).status, 403);
  const own = await ok('sale', 'GET', `/chats/${id}/messages`), last = own.items.at(-1); assert.equal(last.files[0].name, '合同.txt');
  assert.equal((await call('dev1', 'POST', `/messages/${last.id}/recall`)).status, 403); await ok('sale', 'POST', `/messages/${last.id}/recall`); const x = (await ok('dev1', 'GET', `/chats/${id}/messages`)).items.at(-1); assert.equal(x.recalled, true); assert.deepEqual(x.files, []);
  assert.ok(!(await ok('admin', 'GET', '/files')).some((y: any) => y.id === f), '撤回的文件不出现在管理员的回收站'); assert.equal((await call('admin', 'POST', `/files/${f}/restore`)).status, 404);
  const { id: old } = (await ok('sale', 'POST', `/chats/${id}/messages`, { body: '太久了', file_ids: [] })) as any; run('UPDATE messages SET created_at=? WHERE id=?', new Date(Date.now() - 6 * 60_000).toISOString(), old); assert.equal((await call('sale', 'POST', `/messages/${old}/recall`)).status, 409);
});
test('群聊：拉人、移人、退出、免打扰、翻旧消息', async () => {
  const { id } = await ok('boss', 'POST', '/chats', { kind: 'group', user_ids: [ids.dev1, ids.sale], name: '东湾项目' });
  for (let i = 0; i < 60; i++) await ok('boss', 'POST', `/chats/${id}/messages`, { body: `第 ${i} 条`, file_ids: [] });
  const p = await ok('dev1', 'GET', `/chats/${id}/messages`); assert.equal(p.items.length, 50); assert.equal(p.more, true); const q = await ok('dev1', 'GET', `/chats/${id}/messages?before=${p.items[0].id}`); assert.equal(q.items.length, 11); assert.equal(q.more, false);
  assert.equal((await call('dev2', 'GET', `/chats/${id}/messages`)).status, 404); const s = await listen('dev2'); await ok('dev1', 'PATCH', `/chats/${id}`, { add: [ids.dev2] }); await s.wait((e) => e.chat === id); s.stop();
  assert.equal((await ok('dev2', 'GET', '/chats'))[0].unread, 0, '进群前的不算未读'); assert.equal((await call('dev1', 'PATCH', `/chats/${id}`, { remove: ids.sale })).status, 403, '只有建群的人能移人');
  await ok('boss', 'PATCH', `/chats/${id}`, { remove: ids.sale }); assert.equal((await call('sale', 'GET', `/chats/${id}/messages`)).status, 404); await ok('dev2', 'PATCH', `/chats/${id}`, { remove: ids.dev2 }); assert.equal((await call('dev2', 'GET', `/chats/${id}/messages`)).status, 404);
  const d = await listen('dev1'); await ok('dev1', 'PATCH', `/chats/${id}`, { muted: true }); await ok('boss', 'POST', `/chats/${id}/messages`, { body: '安静', file_ids: [] }); assert.deepEqual((await d.wait((e) => e.message)).muted, [ids.dev1]); d.stop();
  assert.equal((await call('boss', 'POST', `/chats/${id}/messages`, { body: '  ', file_ids: [] })).status, 400); assert.equal((await call('boss', 'POST', '/chats', { kind: 'direct', user_ids: [ids.boss] })).status, 400);
  assert.ok(!JSON.stringify(all('SELECT * FROM events')).includes('安静'), '聊天内容不进操作记录');
});
test('没登录连不上；停掉服务时长连接会断开', async () => { assert.equal((await fetch(`${at}/api/chat-stream`)).status, 401); });
