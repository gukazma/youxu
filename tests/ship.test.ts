/** 待发版：做完只等发版的单独一档；认得准的自动转已发布，认不准的只提示。 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { app, call, ids, newTask, ok } from './helper.ts';
import { beta, cn, cnBase, sprout, nimbus } from './manifest.ts';

const releases = await import('../server/releases.ts'), { run } = await import('../server/db.ts'), net = { cn: cn(), etag: 1 }, real = globalThis.fetch;
globalThis.fetch = (async (input: any, init: any = {}) => { const url = String(input); if (!url.endsWith('/manifest.json')) return real(input, init); const etag = `"${net.etag}"`; if (init.headers?.['if-none-match'] === etag) return new Response(null, { status: 304 }); return Response.json(url.includes('nimbus') ? nimbus() : net.cn, { headers: { etag } }); }) as typeof fetch;
const publish = async (list?: ReturnType<typeof cnBase>) => { if (list) { net.cn = cn(list); net.etag++; } await releases.syncAll(); }, MASTER = 'clearsky|master';
const task = (id: number, who = 'lead') => ok(who, 'GET', `/tasks/${id}`), notes = async (who: string) => (await ok(who, 'GET', '/notices')).items.map((x: any) => x.title as string), rows = async (who: string) => (await ok(who, 'GET', '/requests')) as any[];
const request = async (title: string, tasks: string[]) => { const { id } = await ok('sale', 'POST', '/requests', { title }); await ok('lead', 'POST', `/requests/${id}/decide`, { action: 'plan', tasks: tasks.map((t) => ({ title: t, assignee_id: ids.dev1 })) }); return { id, tasks: (await ok('lead', 'GET', `/requests/${id}`)).tasks.map((t: any) => t.id) as number[] }; };
after(() => app.close());

test('卡住的也能直接标成待发版：不再算卡住，不占名额，不在队列里', async () => {
  await publish(); const r = await request('导出缺字', ['修缺字']), [t] = r.tasks, other = await newTask('别的活', 'dev1'); await ok('dev1', 'POST', `/tasks/${t}/block`, { reason: '等发版' });
  assert.equal((await call('dev1', 'POST', `/tasks/${t}/ready`, {})).status, 400, '第一次要写做了什么'); assert.equal((await call('dev2', 'POST', `/tasks/${t}/ready`, { note: 'x' })).status, 403); assert.match((await call('dev1', 'POST', `/tasks/${t}/ready`, { note: 'x', product: '没这个' })).body.error, /可以填：晴空Studio/);
  await ok('dev1', 'POST', `/tasks/${t}/ready`, { note: '已进主线 58dda887' }); const d = await task(t); assert.deepEqual([d.status, d.progress, d.blocked_reason, d.position], ['ready', 100, null, null]);
  const h = await ok('dev1', 'GET', '/home'); assert.deepEqual([h.queue.map((x: any) => x.id), h.ready.map((x: any) => x.id)], [[other], [t]]); const b = await ok('sale', 'GET', '/queue'); assert.deepEqual([b.ready[0].id, b.ready[0].can_release, b.ready[0].request_title], [t, false, '导出缺字']); assert.deepEqual((await ok('dev2', 'GET', '/queue')).ready, [], '别的研发看不到');
  const mine = (await rows('sale')).find((x) => x.id === r.id); assert.deepEqual([mine.status, mine.ready, mine.progress, mine.blocked], ['doing', true, 100, null]); assert.ok(!(await notes('sale')).some((n: string) => /发布/.test(n)), '发布前不通知');
  assert.equal((await call('dev2', 'POST', '/tasks/release', { ids: [t], version: 'x' })).status, 403); await ok('dev1', 'POST', '/tasks/release', { ids: [t], version: '晴空Studio 青禾 2（3.4.612）' }); const done = await task(t); assert.deepEqual([done.status, done.released_in], ['done', '晴空Studio 青禾 2（3.4.612）']);
  assert.equal((await rows('sale')).find((x) => x.id === r.id).status, 'accept'); assert.deepEqual((await notes('sale')).filter((n: string) => /导出缺字/.test(n) && /发布/.test(n)), ['已随 晴空Studio 青禾 2（3.4.612） 发布，请验收：导出缺字']);
});
test('需求里还有没做完的：不算待发版；发布时只通知一条', async () => {
  const r = await request('两件一起', ['甲', '乙', '丙']), [a, b, c] = r.tasks; for (const x of [a, b]) await ok('dev1', 'POST', `/tasks/${x}/ready`, { note: '进主线了' }); assert.equal((await rows('sale')).find((x) => x.id === r.id).ready, false);
  await ok('lead', 'POST', '/tasks/release', { ids: [a, b], version: '3.4.700' }); assert.deepEqual((await notes('sale')).filter((n: string) => /甲、乙/.test(n)), ['已随 3.4.700 发布：甲、乙']); assert.equal((await rows('sale')).find((x) => x.id === r.id).status, 'doing');
  assert.equal((await call('lead', 'POST', '/tasks/release', { ids: [c], version: '3.4.700' })).status, 409); assert.equal((await call('lead', 'POST', '/tasks/release', { ids: [a], version: '3.4.700' })).status, 409);
});
test('等验证的由验证的人标；发现没做完能退回', async () => {
  const t = await newTask('要验证的', 'dev2'); await ok('dev2', 'POST', `/tasks/${t}/start`); await ok('dev2', 'POST', `/tasks/${t}/submit`, { note: '好了' }); assert.equal((await call('dev2', 'POST', `/tasks/${t}/ready`, {})).status, 403); await ok('lead', 'POST', `/tasks/${t}/ready`, {}); assert.equal((await task(t)).result_note, '好了');
  assert.equal((await call('dev2', 'POST', `/tasks/${t}/unready`, { reason: '' })).status, 400); await ok('dev2', 'POST', `/tasks/${t}/unready`, { reason: '漏了一处' }); const d = await task(t); assert.deepEqual([d.status, d.position], ['paused', 1]); await ok('lead', 'POST', `/tasks/${t}/cancel`, { reason: '测试' }); assert.equal((await call('lead', 'POST', `/tasks/${t}/ready`, { note: 'x' })).status, 409);
});
test('产品和版本都填准了，公开发布后自动转；内测版不算', async () => {
  const t = await newTask('自动转的', 'dev1'); await ok('dev1', 'POST', `/tasks/${t}/ready`, { note: '进主线', product: '晴空Studio', version: '3.4.612' }); await publish(); assert.equal((await task(t)).status, 'ready', '还没有这一版');
  const next = sprout(1130, '20990101120000', '3.4.612'); await publish([next, ...cnBase()]); assert.equal((await task(t)).status, 'ready', '只有内测'); await publish([beta(2, '20990103120000', '20990101120000', '3.4.612'), next, ...cnBase()]);
  const d = await task(t); assert.deepEqual([d.status, d.released_in], ['done', '晴空Studio 青禾 2（3.4.612）']); assert.ok((await notes('dev1')).includes('已随 晴空Studio 青禾 2（3.4.612） 发布：自动转的'));
});
test('没填版本的不猜：只提示，点一下才转；比做完还早构建的不提示', async () => {
  const t = await newTask('只选了产品', 'dev1'), none = await newTask('什么都没填', 'dev1'); await ok('dev1', 'POST', `/tasks/${t}/ready`, { note: '进主线', product: MASTER }); await ok('dev1', 'POST', `/tasks/${none}/ready`, { note: '进主线' }); assert.equal((await task(t)).release_hint, '晴空Studio 青禾 2（3.4.612）');
  run(`UPDATE tasks SET ready_at='2099-02-01T00:00:00.000Z' WHERE id=?`, t); assert.equal((await task(t)).release_hint, null); await publish([beta(3, '20990303120000', '20990301120000', '3.4.620'), beta(2, '20990103120000', '20990101120000', '3.4.612'), ...cnBase()]); await publish();
  const d = await task(t); assert.deepEqual([d.status, d.release_hint], ['ready', '晴空Studio 青禾 3（3.4.620）']); assert.equal((await notes('dev1')).filter((n: string) => /青禾 3.*确认一下.*只选了产品/.test(n)).length, 1); assert.equal((await task(none)).release_hint, null);
  await ok('dev1', 'POST', `/tasks/${t}/ready`, { product: MASTER, version: '青禾 3' }); await publish(); assert.equal((await task(t)).status, 'done', '改准了计划，下次核对就转');
});
test('编程工具也能标、能改计划、能标发布', async () => {
  const base = await app.listen({ port: 0, host: '127.0.0.1' }), { token } = await ok('dev1', 'POST', '/me/tokens', { name: 't' }), c = new Client({ name: 't', version: '1' }); await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } })); const use = async (name: string, args: object = {}) => { const r: any = await c.callTool({ name, arguments: args as any }); return { err: !!r.isError, text: r.content[0].text as string }; };
  const t = await newTask('工具标的', 'dev1'); assert.ok((await use('ready_for_release', { task_id: t })).err); const r = await use('ready_for_release', { task_id: t, result: '已进主线', product: '晴空Studio' }); assert.equal(r.err, false, r.text); assert.match((await use('my_queue')).text, /已完成 · 待发版/); assert.equal((await use('ready_for_release', { task_id: t, version: '3.4.999' })).err, false); assert.equal((await task(t)).release_to, '3.4.999');
  assert.match((await use('team_board')).text, /晴空Studio 3\.4\.999/); assert.equal((await use('mark_released', { task_ids: [t], version: '3.4.999' })).err, false); assert.match((await use('get_task', { task_id: t })).text, /"已发布"[\s\S]*3\.4\.999/); await c.close();
});
