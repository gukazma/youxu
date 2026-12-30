/** 经验库、反馈助手和客户端下载。AI 用本地假服务，只验证规则，不验证模型回答的质量。 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { app, call, DATA, newTask, ok } from './helper.ts';
import { leaks, mask } from '../shared/leaks.ts';

const { seedLessons } = await import('../server/lessons.ts'), { all } = await import('../server/db.ts'), auth = await import('../server/auth.ts');
let answer: any = {}, prompts: string[] = [];
const real = globalThis.fetch;
globalThis.fetch = (async (u: any, i: any) => { if (!String(u).startsWith('https://ai.test')) return real(u, i); const b = JSON.parse(i.body); prompts.push(b.messages.map((m: any) => m.content).join('\n')); return Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] }); }) as typeof fetch;
test.after(() => app.close());
const until = async (fn: () => Promise<any> | any) => { for (let i = 0; i < 100; i++) { const r = await fn(); if (r) return r; await new Promise((r) => setTimeout(r, 20)); } throw new Error('等不到'); };
const base = { kind: 'bug', title: '导出 OBJ 到一半卡住', symptom: '导出 OBJ 时进度停在 60%，错误码 E7788', cause: '目标盘是网络盘', fix: '先导出到本机，再拷过去。', signals: ['E7788', '导出卡住'], fixed_version: '' };
const draft = { title: '导出 OBJ 卡住', kind: 'bug', customer: '', detail: '## 现象\n卡在 60%', acceptance: ['能导完'], urgency: 'normal', urgency_reason: '' };
const reply = (o: object = {}) => ({ reply: '先导出到本机试试。', options: [], collect: [], lesson_id: 0, draft, ready: false, ...o });
const ask = (who: string, content: string, o: object = {}) => ok(who, 'POST', '/assist', { messages: [{ role: 'user', content }], facts: [], draft: null, tried: [], can_collect: true, ...o });

test('内部的字眼认得出来，正常的话不误伤', () => {
  for (const t of ['RenderCore.cpp:812', 'src/Engine/Mesh.h', 'app::Layers::GetBox(origin)', 'http://192.0.2.3:3000/Clearsky/core.git', '\\\\192.0.2.1\\Job', '192.168.0.3', 'b41fc07d2e', '密码：abcd1234', 'computeNormals()']) { assert.ok(leaks(t).length, t); assert.equal(leaks(mask(t)).length, 0, t); }
  for (const t of ['3.4.208', '错误码 E5002，code:-2', '导出 OBJ / 分块模型', '20261224160000', '青禾 1（3.4.208）', 'VCRUNTIME140.dll 找不到', '误差 0.8 像素', '把分块大小改成 0']) assert.deepEqual(leaks(t), [], t);
});
test('写经验：公开部分不许带源码；技术备注只有能看源码的人看得到', async () => {
  const bad = await call('dev1', 'POST', '/lessons', { ...base, fix: '改 Export.cpp:88' }); assert.equal(bad.status, 400); assert.match(bad.body.error, /技术备注/);
  assert.equal((await call('sale', 'POST', '/lessons', base)).status, 403);
  const { id } = await ok('dev1', 'POST', '/lessons', { ...base, tech_note: '改在 Export.cpp:88，提交 b41fc07d2e' });
  assert.match((await ok('dev2', 'GET', `/lessons/${id}`)).tech_note, /Export/);
  const s = await ok('sale', 'GET', `/lessons/${id}`); assert.equal(s.tech_note, undefined); assert.equal(s.has_tech, true); assert.equal(s.title, base.title);
  assert.doesNotMatch(JSON.stringify([await ok('sale', 'GET', '/lessons'), await ok('sale', 'GET', '/search?q=E7788'), await ok('sale', 'POST', '/similar', { text: '导出 OBJ 卡住 E7788 Export.cpp' })]), /Export\.cpp:88|b41fc07d2e/);
  assert.equal((await ok('sale', 'GET', '/search?q=E7788'))[0].kind, 'lesson');
});
test('底子只放一次，改过、删过的不会再冒出来，内容本身合规', async () => {
  seedLessons(); const n = all('SELECT id FROM lessons WHERE seed IS NOT NULL').length; assert.ok(n > 5);
  const x = all("SELECT * FROM lessons WHERE seed='oom'")[0]; await ok('admin', 'DELETE', `/lessons/${x.id}`); seedLessons();
  assert.equal(all('SELECT id FROM lessons WHERE seed IS NOT NULL').length, n); await ok('admin', 'POST', `/lessons/${x.id}/restore`);
  for (const l of all('SELECT * FROM lessons WHERE seed IS NOT NULL')) assert.deepEqual(leaks([l.title, l.symptom, l.cause, l.fix].join('\n')), [], l.title);
});
test('反馈助手：先给以前的办法；看不到技术备注；说漏的源码会抹掉', async () => {
  await ok('admin', 'POST', '/admin/ai', { provider: 'openai', base_url: 'https://ai.test', model: 'm', key: 'k' });
  const id = all<{ id: number }>('SELECT id FROM lessons WHERE title=?', base.title)[0].id;
  answer = reply({ lesson_id: id, collect: ['pc', 'log', 'pc'], reply: '问题在 Export.cpp:88，先导出到本机。' }); prompts = [];
  const r = await ask('sale', '客户导出 OBJ 卡在 60%，报 E7788', { facts: [{ key: 'pc', title: '电脑配置', text: '内存 64 GB' }] });
  assert.equal(r.lesson.id, id); assert.doesNotMatch(r.reply, /Export\.cpp/); assert.deepEqual(r.collect, ['log'], '已经有的不再要');
  assert.match(prompts[0], /先导出到本机，再拷过去/); assert.doesNotMatch(prompts[0], /b41fc07d2e|改在/); assert.match(prompts[0], /内存 64 GB/);
  answer = reply({ lesson_id: 99999 }); assert.equal((await ask('sale', '导出 OBJ 卡住 E7788')).lesson, null, '编出来的编号不算数');
  prompts = []; assert.equal((await ask('sale', '导出 OBJ 卡住 E7788', { tried: [id], can_collect: false })).lesson, null); assert.doesNotMatch(prompts[0], /再拷过去/, '试过没用的不再推荐');
});
test('越用越准：帮上忙的往前排，没用的往后排，刷不出来', async () => {
  const a = (await ok('dev1', 'POST', '/lessons', { ...base, title: '图纸导入报 E9001 甲', symptom: '图纸导入报 E9001', signals: ['E9001'], fix: '办法甲' })).id, b = (await ok('dev1', 'POST', '/lessons', { ...base, title: '图纸导入报 E9001 乙', symptom: '图纸导入报 E9001', signals: ['E9001'], fix: '办法乙' })).id;
  for (const w of ['sale', 'sale', 'sup', 'boss']) await ok(w, 'POST', `/lessons/${b}/used`, { ok: true }); for (const w of ['sale', 'sup']) await ok(w, 'POST', `/lessons/${a}/used`, { ok: false });
  assert.equal((await ok('sale', 'GET', `/lessons/${b}`)).helped, 3); assert.equal((await ok('sale', 'GET', `/lessons/${a}`)).missed, 2);
  const { find } = await import('../server/lessons.ts'); assert.deepEqual(find(auth.actorOf(all<{ id: number }>("SELECT id FROM users WHERE username='sale'")[0].id), '图纸导入报 E9001', 2).map((l) => l.id), [b, a]);
});
test('办完一件事自动起草经验，做的人确认后全公司可见', async () => {
  answer = { worth: true, ...base, title: '导出任务卡在准备阶段', signals: ['E1212'], tech_note: '改了 Prepare.cpp' };
  const t = await newTask('修导出准备阶段卡死', 'dev2'); await ok('dev2', 'POST', `/tasks/${t}/start`); await ok('dev2', 'POST', `/tasks/${t}/submit`, { note: '加了超时' }); await ok('lead', 'POST', `/tasks/${t}/review`, { ok: true, note: '' });
  const l = await until(() => all('SELECT * FROM lessons WHERE task_id=?', t)[0]); assert.equal(l.status, 'draft');
  assert.ok((await ok('dev2', 'GET', '/notices')).items.some((n: any) => n.link === `/lesson/${l.id}`));
  assert.equal((await call('sale', 'GET', `/lessons/${l.id}`)).status, 404); assert.deepEqual((await ok('sale', 'GET', '/search?q=E1212')), []);
  await ok('dev2', 'PATCH', `/lessons/${l.id}`, { ready: true }); assert.equal((await ok('sale', 'GET', '/search?q=E1212'))[0].id, l.id);
  answer = { ...answer, worth: false }; const u = await newTask('打印一份材料', 'dev2'); await ok('dev2', 'POST', `/tasks/${u}/start`); await ok('dev2', 'POST', `/tasks/${u}/submit`, { note: '好了' }); const k = prompts.length; await ok('lead', 'POST', `/tasks/${u}/review`, { ok: true, note: '' }); await until(() => prompts.length > k); await new Promise((r) => setTimeout(r, 50)); assert.equal(all('SELECT * FROM lessons WHERE task_id=?', u).length, 0);
});
test('研发的编程工具：接任务就看到以前的办法，提交时写的经验验证后直接入库', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js'), { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const at = await app.listen({ port: 0, host: '127.0.0.1' }), { token } = await ok('dev1', 'POST', '/me/tokens', { name: 'x' }), c = new Client({ name: 't', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${at}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const use = async (name: string, args: object) => ((await c.callTool({ name, arguments: args as any })) as any).content[0].text as string;
  const t = await newTask('导出 OBJ 卡在 60% 报 E7788', 'dev1'), seen = await use('get_task', { task_id: t }); assert.match(seen, /再拷过去/); assert.match(seen, /Export\.cpp:88/, '研发看得到技术备注');
  assert.match(await use('find_experience', { query: 'E9001' }), /办法乙/); await use('start_task', { task_id: t });
  assert.match(await use('submit_task', { task_id: t, result: '改好了', experience: { ...base, fix: '见 Export.cpp:90' } }), /技术备注/); assert.equal((await ok('dev1', 'GET', `/tasks/${t}`)).status, 'doing', '经验不合格，整个提交不算');
  assert.match(await use('submit_task', { task_id: t, result: '改好了', experience: { ...base, title: '导出断点续传', signals: ['E7799'], tech_note: 'Export.cpp:90' } }), /验证通过后入库/);
  assert.deepEqual(await ok('sale', 'GET', '/search?q=E7799'), []); await ok('lead', 'POST', `/tasks/${t}/review`, { ok: true, note: '' }); await until(async () => (await ok('sale', 'GET', '/search?q=E7799')).length);
  await c.close();
});
test('客户端安装包：登录才能下，自动更新文件写得对', async () => {
  assert.equal((await ok('sale', 'GET', '/client')).version, null);
  const dir = path.join(DATA, 'client'); mkdirSync(dir); for (const v of ['1.0.9', '1.0.10']) writeFileSync(path.join(dir, `Youxu-Setup-${v}.exe`), `MZ ${v}`); writeFileSync(path.join(dir, 'other.exe'), 'x');
  assert.equal((await ok('sale', 'GET', '/client')).version, '1.0.10', '1.0.10 比 1.0.9 新');
  const cookie = (await app.inject({ method: 'POST', url: '/api/login', payload: { username: 'sale', password: 'test-only-pass' } })).cookies[0].value, dl = (f: string, c = true) => app.inject({ url: `/download/${f}`, cookies: c ? { pm_sid: cookie } : {} });
  assert.equal((await dl('Youxu-Setup-1.0.10.exe', false)).statusCode, 401); assert.equal((await dl('Youxu-Setup-1.0.10.exe')).body, 'MZ 1.0.10');
  const { createHash } = await import('node:crypto'), y = (await dl('latest.yml')).body; assert.ok(y.includes('version: 1.0.10') && y.includes(createHash('sha512').update('MZ 1.0.10').digest('base64')));
  writeFileSync(path.join(dir, 'Youxu-1.2.0.apk'), 'PK apk'); assert.equal((await ok('sale', 'GET', '/client')).android.version, '1.2.0'); assert.equal((await ok('sale', 'GET', '/client')).version, '1.0.10'); const k = await dl('Youxu-1.2.0.apk'); assert.equal(k.body, 'PK apk'); assert.match(String(k.headers['content-type']), /android/); assert.equal((await dl('Youxu-1.2.0.apk', false)).statusCode, 401);
  for (const f of ['other.exe', '..%2Fpm.db', 'Youxu-Setup-9.9.9.exe']) assert.equal((await dl(f)).statusCode, 404, f);
});
