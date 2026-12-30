/** 谁能看到什么。同一件事从每个入口都查一遍，哪个入口漏了都算不合格。 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { app, call, ids, ok } from './helper.ts';

const base = await app.listen({ port: 0, host: '127.0.0.1' }), open: Client[] = [];
after(async () => { for (const c of open) await c.close(); await app.close(); });
const tools = new Map<string, Client>();
async function mcp(who: string, name: string, args: object = {}): Promise<string> {
  if (!tools.has(who)) { const { token } = await ok(who, 'POST', '/me/tokens', { name: 't' }), c = new Client({ name: 't', version: '1' }); await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } })); open.push(c); tools.set(who, c); }
  return ((await tools.get(who)!.callTool({ name, arguments: args as any })) as any).content[0].text;
}
/** 甲：sale 提的需求，在海蓝项目里，拆成两件，分别给 dev1 和 dev2。 */
const X = { project: 0, request: 0, t1: 0, t2: 0, solo: 0, doc: 0, file: 0 }, SECRET = /海蓝|琥珀|珊瑚|礁石|深蓝/;
before(async () => {
  X.project = (await ok('lead', 'POST', '/projects', { name: '海蓝平台', customer: '深蓝公司', summary: '海蓝的介绍' })).id;
  X.request = (await ok('sale', 'POST', '/requests', { title: '琥珀需求', detail: '琥珀说明', customer: '深蓝公司', project_id: X.project })).id;
  await ok('lead', 'POST', `/requests/${X.request}/decide`, { action: 'plan', project_id: X.project, tasks: [{ title: '珊瑚任务', assignee_id: ids.dev1 }, { title: '礁石任务', assignee_id: ids.dev2 }] });
  const r = await ok('lead', 'GET', `/requests/${X.request}`); [X.t1, X.t2] = r.tasks.map((t: any) => t.id);
  X.solo = (await ok('lead', 'POST', '/tasks', { title: '珊瑚单独的', assignee_id: ids.dev1 })).id; X.doc = (await ok('dev1', 'POST', '/docs', { title: '共用的文档', category: 'tech', body: '公开内容', project_id: X.project })).id;
  await ok('dev1', 'POST', `/tasks/${X.t1}/start`); await ok('dev1', 'POST', `/tasks/${X.t1}/progress`, { progress: 30, note: '珊瑚做了一半' });
});
/** 这个人从所有入口能拿到的全部文字。 */
async function everything(who: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {}, urls = ['/queue', '/home', '/requests', '/projects', '/interrupts', '/customers', '/docs', '/archives', '/notices', ...['海蓝', '琥珀', '珊瑚', '礁石', '深蓝', `T-${X.t1}`, `T-${X.t2}`, `R-${X.request}`].map((q) => `/search?q=${encodeURIComponent(q)}`), `/tasks/${X.t1}`, `/tasks/${X.t2}`, `/tasks/${X.solo}`, `/tasks/${X.t1}/impact`, `/requests/${X.request}`, `/requests/${X.request}/similar`, `/projects/${X.project}`, `/docs/${X.doc}`];
  for (const u of urls) out[u] = JSON.stringify((await call(who, 'GET', u)).body); out.similar = JSON.stringify((await call(who, 'POST', '/similar', { text: '琥珀 珊瑚 海蓝' })).body);
  for (const [n, a] of [['my_todo'], ['my_queue'], ['list_people'], ['team_board'], ['list_requests', { status: 'all' }], ['list_projects'], ['get_task', { task_id: X.t1 }], ['get_task', { task_id: X.t2 }], ['get_request', { request_id: X.request }], ['get_project', { project_id: X.project }], ['search_knowledge', { query: '珊瑚 琥珀 海蓝 礁石' }]] as [string, object?][]) out[`mcp ${n} ${JSON.stringify(a ?? {})}`] = await mcp(who, n, a);
  return out;
}
const leaks = async (who: string, re: RegExp) => Object.entries(await everything(who)).filter(([, t]) => re.test(t)).map(([k, t]) => `${k}：${t.match(new RegExp(`.{0,40}(?:${re.source}).{0,20}`))?.[0]}`);

test('不相干的人，从哪个入口都看不到', async () => { for (const who of ['sale2', 'sup']) assert.deepEqual(await leaks(who, SECRET), [], who); });
test('研发只看到自己的：看不到同一个需求里别人那件，也看不到别人的排期', async () => {
  assert.deepEqual(await leaks('dev2', /珊瑚/), []); const b = await ok('dev2', 'GET', '/queue'); assert.deepEqual([b.every, b.people.map((p: any) => p.name), b.pool, b.shared], [false, ['研发乙'], [], []]);
  const r = await ok('dev2', 'GET', `/requests/${X.request}`); assert.deepEqual([r.title, r.tasks.map((t: any) => t.title), r.updates, r.last_note], ['琥珀需求', ['礁石任务'], [], '']); const p = await ok('dev2', 'GET', `/projects/${X.project}`); assert.deepEqual(p.tasks.map((t: any) => t.title), ['礁石任务']);
  assert.equal((await call('dev2', 'GET', `/tasks/${X.t1}`)).status, 404); assert.equal((await call('dev2', 'POST', '/comments', { entity: 'task', entity_id: X.t1, body: 'x' })).status, 404);
});
test('提需求的人看到自己需求的每一件；领导和管理员看到全部', async () => {
  const b = await ok('sale', 'GET', '/queue'); assert.deepEqual([b.people, b.shared.map((t: any) => t.id).sort()], [[], [X.t1, X.t2].sort()]); assert.equal((await call('sale', 'GET', `/tasks/${X.solo}`)).status, 404); assert.equal((await ok('sale', 'GET', `/requests/${X.request}`)).updates.length, 1);
  for (const who of ['boss', 'admin']) { const q = await ok(who, 'GET', '/queue'); assert.equal(q.every, true); assert.ok(q.people.length >= 2); await ok(who, 'GET', `/tasks/${X.solo}`); await ok(who, 'GET', `/projects/${X.project}`); }
});
test('指定谁能看：指定了才看得到，去掉马上看不到；不相干的人不能指定', async () => {
  assert.equal((await call('sale2', 'POST', '/share', { entity: 'request', id: X.request, user_ids: [ids.sale2] })).status, 404); assert.equal((await call('dev2', 'POST', '/share', { entity: 'request', id: X.request, user_ids: [ids.sale2] })).status, 403, '只是在做其中一件的人不能替提出人决定');
  await ok('sale', 'POST', '/share', { entity: 'request', id: X.request, user_ids: [ids.sale2] }); const r = await ok('sale2', 'GET', `/requests/${X.request}`); assert.deepEqual([r.tasks.length, r.can_share, r.viewers.map((v: any) => v.id)], [2, false, [ids.sale2]]); assert.ok((await ok('sale2', 'GET', '/notices')).items.some((n: any) => /销售甲 给你看一个需求：琥珀需求/.test(n.title)));
  assert.equal((await call('sale2', 'PATCH', `/requests/${X.request}`, { title: '改了' })).status, 403); assert.equal((await call('sale2', 'POST', '/share', { entity: 'request', id: X.request, user_ids: [] })).status, 403, '看得到不等于能再给别人看');
  await ok('sale', 'POST', '/share', { entity: 'request', id: X.request, user_ids: [] }); assert.equal((await call('sale2', 'GET', `/requests/${X.request}`)).status, 404); assert.equal((await call('sale2', 'GET', `/tasks/${X.t1}`)).status, 404);
  await ok('dev1', 'POST', '/share', { entity: 'task', id: X.solo, user_ids: [ids.sup] }); assert.equal((await ok('sup', 'GET', `/tasks/${X.solo}`)).title, '珊瑚单独的'); assert.deepEqual((await ok('sup', 'GET', '/queue')).shared.map((t: any) => t.id), [X.solo]); await ok('dev1', 'POST', '/share', { entity: 'task', id: X.solo, user_ids: [] });
  await ok('lead', 'POST', '/share', { entity: 'project', id: X.project, user_ids: [ids.sup] }); assert.equal((await ok('sup', 'GET', `/projects/${X.project}`)).tasks.length, 2); await ok('lead', 'POST', '/share', { entity: 'project', id: X.project, user_ids: [] }); assert.equal((await call('sup', 'GET', `/projects/${X.project}`)).status, 404);
});
test('申请插队时，不写出别人手上是什么活', async () => {
  const x = await ok('sale', 'GET', `/tasks/${X.t2}/impact?mode=now`); assert.ok(x.target_eta); const mine = (await ok('sale', 'POST', '/requests', { title: '另一个' })).id; await ok('lead', 'POST', `/requests/${mine}/decide`, { action: 'plan', tasks: [{ title: '排在后面的', assignee_id: ids.dev1, estimate_days: 5 }] });
  const t = (await ok('sale', 'GET', `/requests/${mine}`)).tasks[0].id; await ok('admin', 'POST', '/admin/settings', { wip_limit: 1 }).catch(() => {}); const y = JSON.stringify(await ok('sale', 'GET', `/tasks/${t}/impact?mode=now`)); assert.doesNotMatch(y, /珊瑚单独的/); assert.equal((await call('sale2', 'POST', `/tasks/${t}/interrupt`, { reason: '我也很急的', mode: 'now' })).status, 404);
});
test('文档全公司共用，但项目名只告诉看得到的人；保存时不会把项目弄丢', async () => {
  const d = await ok('dev2', 'GET', `/docs/${X.doc}`); assert.equal(d.project_name, '海蓝平台'); const s = await ok('sup', 'GET', `/docs/${X.doc}`); assert.equal(s.project_name, '你看不到的项目'); await ok('sup', 'PATCH', `/docs/${X.doc}`, { body: '技术改过', project_id: s.project_id, base_version: s.version }); assert.equal((await ok('lead', 'GET', `/docs/${X.doc}`)).project_name, '海蓝平台');
});
test('编程工具指定谁能看，要本人同意', async () => {
  assert.match(await mcp('dev1', 'set_viewers', { on: 'task', id: X.solo, user_ids: [ids.sup] }), /还没有执行[\s\S]*技术甲/); assert.equal((await call('sup', 'GET', `/tasks/${X.solo}`)).status, 404); await mcp('dev1', 'set_viewers', { on: 'task', id: X.solo, user_ids: [ids.sup], confirmed: true }); assert.equal((await call('sup', 'GET', `/tasks/${X.solo}`)).status, 200); assert.match(await mcp('dev2', 'set_viewers', { on: 'task', id: X.solo, user_ids: [] }), /没有给你看的权限/);
});
