/** 文档归档：可见范围在每个入口都守住，内容不发给 AI。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, call, ids, ok } from './helper.ts';
import { docx } from './samples.ts';

const { all, get } = await import('../server/db.ts'), { readTexts } = await import('../server/archives.ts'), auth = await import('../server/auth.ts');
let answer: any = {}, prompts: string[] = [];
const real = globalThis.fetch;
globalThis.fetch = (async (u: any, i: any) => { if (!String(u).startsWith('https://ai.test')) return real(u, i); const b = JSON.parse(i.body); prompts.push(JSON.stringify(b.messages)); if (b.stream) return new Response('data: {"choices":[{"delta":{"content":"好"}}]}\n\ndata: [DONE]\n\n'); return Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] }); }) as typeof fetch;
test.after(() => app.close());

const cookie: Record<string, string> = {};
async function put(who: string, name: string, data: string | Buffer, entity = 'draft'): Promise<any> {
  cookie[who] ??= (await app.inject({ method: 'POST', url: '/api/login', payload: { username: who, password: 'test-only-pass' } })).cookies[0].value;
  const b = '----x', body = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`), Buffer.from(data as any), Buffer.from(`\r\n--${b}--\r\n`)]);
  const r = await app.inject({ method: 'POST', url: `/api/files?entity=${entity}`, headers: { 'content-type': `multipart/form-data; boundary=${b}` }, payload: body, cookies: { pm_sid: cookie[who] } });
  return r.statusCode === 200 ? JSON.parse(r.body)[0] : r.statusCode;
}
const store = async (who: string, title: string, text: string, o: object = {}) => (await ok(who, 'POST', '/archives', { title, category: 'bid', scope: 'all', scope_ids: [], file_ids: [(await put(who, `${title}.txt`, text)).id], ...o })).id as number;

test('可见范围：列表、详情、附件、搜索、找文件、编程工具，处处都守住', async () => {
  const roleId = get<{ id: number }>("SELECT id FROM roles WHERE key='sales'")!.id;
  const a = { all: await store('sup', '东湾港务投标书', '投标总价 868 万元，工期九十天'), roles: await store('sup', '销售底价表', '底价 777 万', { scope: 'roles', scope_ids: [roleId] }), people: await store('sup', '收购意向书', '秘密收购 蓝鲸计划', { scope: 'people', scope_ids: [ids.boss] }), me: await store('sup', '我的草稿', '辞职信 蓝鲸计划', { scope: 'me' }) };
  await readTexts();
  const sees = async (who: string) => (await ok(who, 'GET', '/archives')).map((x: any) => x.id).sort((x: number, y: number) => x - y);
  assert.deepEqual(await sees('sup'), Object.values(a)); assert.deepEqual(await sees('admin'), Object.values(a), '管理员看得到全部');
  assert.deepEqual(await sees('sale'), [a.all, a.roles]); assert.deepEqual(await sees('boss'), [a.all, a.people]); assert.deepEqual(await sees('dev1'), [a.all]);
  for (const id of [a.roles, a.people, a.me]) { assert.equal((await call('dev1', 'GET', `/archives/${id}`)).status, 404); const f = get<{ id: number }>("SELECT id FROM files WHERE entity='archive' AND entity_id=?", id)!.id; assert.equal((await call('dev1', 'GET', `/files/${f}`)).status, 404); }
  for (const [url, body] of [['/search?q=蓝鲸计划', null], ['/similar', { text: '蓝鲸计划 收购意向书' }], ['/archives/find', { q: '蓝鲸计划', smart: false }]] as const) assert.doesNotMatch(JSON.stringify(body ? await ok('dev1', 'POST', url, body) : await ok('dev1', 'GET', url)), /收购|辞职|草稿/, url);
  assert.equal((await ok('boss', 'POST', '/archives/find', { q: '蓝鲸计划', smart: false })).hits.length, 1);
  const { readAttachment } = await import('../server/read.ts'), f = get<{ id: number }>("SELECT id FROM files WHERE entity='archive' AND entity_id=?", a.people)!.id; await assert.rejects(readAttachment(auth.actorOf(ids.dev1), { file_id: f }), /没有给你看/);
  assert.ok((await ok('boss', 'GET', '/notices')).items.some((n: any) => n.link === `/archive/${a.people}`));
});
test('改范围立刻生效；别人改不了、删不了、加不了文件', async () => {
  const id = await store('sale', '报价单', '报价'); assert.equal((await call('dev1', 'PATCH', `/archives/${id}`, { title: 'x' })).status, 403); assert.equal((await call('dev1', 'DELETE', `/archives/${id}`)).status, 403);
  assert.equal(await put('dev1', 'x.txt', 'x', `archive&id=${id}`), 403);
  await ok('sale', 'PATCH', `/archives/${id}`, { scope: 'me' }); assert.equal((await call('dev1', 'GET', `/archives/${id}`)).status, 404);
  assert.equal((await call('sale', 'PATCH', `/archives/${id}`, { scope: 'people', scope_ids: [] })).status, 400); assert.equal((await call('sale', 'PATCH', `/archives/${id}`, { scope: 'people', scope_ids: [99999] })).status, 400);
  await ok('sale', 'DELETE', `/archives/${id}`); assert.equal((await call('sale', 'GET', `/archives/${id}`)).status, 404); await ok('admin', 'POST', `/archives/${id}/restore`); await ok('sale', 'GET', `/archives/${id}`);
  assert.equal((await call('dev1', 'POST', '/archives', { title: '空的', file_ids: [99999] })).status, 400, '别人的文件编号不能塞进来'); assert.equal(all("SELECT id FROM archives WHERE title='空的'").length, 0);
});
test('按正文找得到，告诉他在哪一句；Word 也能搜；同样的文件会提醒；下载有记录', async () => {
  const r = await ok('dev1', 'POST', '/archives/find', { q: '投标总价 868', smart: false }); assert.equal(r.hits[0].title, '东湾港务投标书'); assert.match(r.hits[0].where, /868/);
  const w = (await ok('sup', 'POST', '/archives', { title: '说明', file_ids: [(await put('sup', '说明.docx', docx())).id] })).id; await readTexts(); assert.equal((await ok('sup', 'POST', '/archives/find', { q: '导入图纸时程序崩溃', smart: false })).hits[0].id, w);
  const twin = await store('sale', '又存一遍', '投标总价 868 万元，工期九十天'); await readTexts(); assert.deepEqual((await ok('sale', 'GET', `/archives/${twin}`)).same.map((x: any) => x.title), ['东湾港务投标书']);
  const f = get<{ id: number }>("SELECT id FROM files WHERE entity='archive' AND entity_id=?", twin)!.id; await call('dev1', 'GET', `/files/${f}`); assert.ok((await ok('sale', 'GET', `/archives/${twin}`)).events.some((e: any) => e.who === '研发甲' && /下载/.test(e.summary))); assert.deepEqual((await ok('dev1', 'GET', `/archives/${twin}`)).events, []);
});
test('AI 帮忙找：只把那句话发出去，档案的名字和内容都不发', async () => {
  await ok('admin', 'POST', '/admin/ai', { provider: 'openai', base_url: 'https://ai.test', model: 'm', key: 'k' });
  answer = { words: ['港务', '投标书'], category: 'bid', year: '' }; prompts = [];
  const r = await ok('dev1', 'POST', '/archives/find', { q: '码头那个客户的投标材料', smart: true }); assert.ok(r.hits.some((h: any) => h.title === '东湾港务投标书')); assert.deepEqual(r.words, ['港务', '投标书']);
  const a = await call('dev1', 'POST', '/ai/ask', { question: '东湾港务投标书在哪', history: [] }); assert.match(a.body, /东湾港务投标书/, '直接列给用户');
  assert.doesNotMatch(prompts.join('\n').replaceAll('东湾港务投标书在哪', ''), /东湾港务投标书|868/, '没发给 AI');
  answer = 'x'; assert.ok((await ok('dev1', 'POST', '/archives/find', { q: '东湾港务投标书', smart: true })).hits.length, 'AI 出错也照样能搜');
});
