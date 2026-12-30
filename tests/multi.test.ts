/** 同时做几件：各报各的进度、各算各的日期；默认工期；编程工具替本人安排工作时的权限和确认。 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { app, call, ids, newTask, ok } from './helper.ts';
import { workdayAt } from '../server/util.ts';

const day = (n: number) => workdayAt(new Date(), n), base = await app.listen({ port: 0, host: '127.0.0.1' }), open: Client[] = [];
after(async () => { for (const c of open) await c.close(); await app.close(); });
type R = { err: boolean; text: string; json: any };
async function connect(who: string) {
  const { token } = await ok(who, 'POST', '/me/tokens', { name: '测试' }), c = new Client({ name: 'test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } })); open.push(c);
  const run = async (name: string, args: object = {}): Promise<R> => { const r: any = await c.callTool({ name, arguments: args as any }), text = r.content[0].text; let json: any = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ } return { err: !!r.isError, text, json }; };
  return { run, names: async () => (await c.listTools()).tools.map((t) => t.name), about: c.getInstructions() ?? '' };
}
const mine = async (who: string) => (await ok('lead', 'GET', '/queue')).people.find((p: any) => p.id === ids[who]);

test('同时做几件：不用按顺序开始，各有各的进度和预计日期', async () => {
  const [a, b, c] = [await newTask('甲', 'dev1', 3), await newTask('乙', 'dev1', 5), await newTask('丙', 'dev1', 2)];
  await ok('dev1', 'POST', `/tasks/${b}/start`); await ok('dev1', 'POST', `/tasks/${a}/start`);
  await ok('dev1', 'POST', `/tasks/${a}/progress`, { progress: 60, note: '快好了' }); await ok('dev1', 'POST', `/tasks/${b}/progress`, { progress: 20, note: '刚开头' });
  const p = await mine('dev1'), by = new Map<number, any>(p.tasks.map((t: any) => [t.id, t]));
  assert.deepEqual([a, b, c].map((i) => [by.get(i).status, by.get(i).progress]), [['doing', 60], ['doing', 20], ['queued', 0]]);
  assert.deepEqual([a, b, c].map((i) => by.get(i).eta_end), [day(2), day(4), day(1)], '同时做的不累加');
  assert.deepEqual([p.doing, p.until, p.next_start], [2, day(4), day(0)]);
  const more = [await newTask('丁', 'dev1', 1), await newTask('戊', 'dev1', 1), await newTask('己', 'dev1', 2)];
  for (const t of [c, more[0], more[1]]) await ok('dev1', 'POST', `/tasks/${t}/start`);
  const full = await call('dev1', 'POST', `/tasks/${more[2]}/start`); assert.equal(full.status, 409); assert.match(full.body.error, /最多做 5 件.*没做完.*甲/);
  assert.equal((await mine('dev1')).tasks.find((t: any) => t.id === more[2]).eta_start, day(1), '满了就等最先腾出来的那个空位');
  // 上限调小了，手上超出的照样算得出日期。
  await ok('admin', 'PATCH', '/admin/settings', { wip_limit: 2 }); assert.equal((await mine('dev1')).tasks.find((t: any) => t.id === a).eta_end, day(2)); await ok('admin', 'PATCH', '/admin/settings', { wip_limit: 5 });
  for (const t of [a, b, c, ...more]) await ok('lead', 'POST', `/tasks/${t}/cancel`, { reason: '测试结束' });
});
test('还有空位时插队不打断别人，满了才停下最后一件', async () => {
  const a = await newTask('在做的', 'dev1', 3), b = await newTask('急事', 'dev1', 1); await ok('dev1', 'POST', `/tasks/${a}/start`);
  assert.equal((await ok('boss', 'GET', `/tasks/${b}/impact?mode=now`)).doing, null); await ok('boss', 'POST', `/tasks/${b}/interrupt`, { reason: '客户明天要', mode: 'now' });
  assert.deepEqual((await mine('dev1')).tasks.map((t: any) => [t.id, t.status]), [[a, 'doing'], [b, 'queued']]); for (const t of [a, b]) await ok('lead', 'POST', `/tasks/${t}/cancel`, { reason: '测试结束' });
});
test('没填工期按 5 个工作日，改工期留下依据和记录', async () => {
  const { id } = await ok('lead', 'POST', '/tasks', { title: '没估过', assignee_id: ids.dev2 }), t = await ok('dev2', 'GET', `/tasks/${id}`);
  assert.deepEqual([t.estimate_days, t.eta_end], [5, day(4)]); assert.match(t.estimate_note, /默认 5 天/);
  await ok('dev2', 'PATCH', `/tasks/${id}`, { estimate_days: 2, estimate_note: '和上次导出差不多' }); let x = await ok('dev2', 'GET', `/tasks/${id}`); assert.deepEqual([x.estimate_days, x.estimate_note], [2, '和上次导出差不多']); assert.ok(x.events.some((e: any) => /从 5 天改成 2 天：和上次/.test(e.summary)));
  await ok('dev2', 'PATCH', `/tasks/${id}`, { title: '改个名' }); assert.equal((await ok('dev2', 'GET', `/tasks/${id}`)).estimate_note, '和上次导出差不多', '没动工期就留着依据');
  await ok('dev2', 'PATCH', `/tasks/${id}`, { estimate_days: null }); x = await ok('dev2', 'GET', `/tasks/${id}`); assert.deepEqual([x.estimate_days, x.estimate_note], [5, ''], '清空就回到默认，旧依据不留');
  await ok('lead', 'POST', `/tasks/${id}/cancel`, { reason: '测试结束' });
});
test('工具按角色给，不给后台、账号和聊天', async () => {
  const [lead, dev, sale, admin] = [await connect('lead'), await connect('dev1'), await connect('sale'), await connect('admin')], [l, d, s, ad] = [await lead.names(), await dev.names(), await sale.names(), await admin.names()];
  for (const x of ['decide_request', 'assign_task', 'create_task', 'cancel_task', 'decide_interrupt', 'create_project']) { assert.ok(l.includes(x), x); assert.ok(!d.includes(x), x); assert.ok(!s.includes(x), x); }
  for (const x of ['edit_task', 'estimate_basis', 'list_people']) assert.ok(d.includes(x), x); assert.ok(!s.includes('edit_task'));
  for (const x of [...l, ...ad]) assert.doesNotMatch(x, /user|role|setting|password|token|chat|robot|backup|licen/); assert.match(dev.about, /同时做几件，最多 5 件/); assert.doesNotMatch(dev.about, /一次只能做一件/);
});
test('领导的编程工具能从评审一路安排到派工，记成 AI 做的', async () => {
  const lead = await connect('lead'), { id } = await ok('sale', 'POST', '/requests', { title: '支持图纸测距', customer: '甲方' });
  assert.ok((await lead.run('my_todo')).json.to_triage.some((r: any) => r.id === id)); const people = (await lead.run('list_people')).json, d2 = people.find((p: any) => p.name === '研发乙'); assert.deepEqual([d2.can_take_tasks, d2.doing, d2.next_start], [true, 0, day(0)]); assert.equal(people.find((p: any) => p.name === '销售甲').can_take_tasks, false);
  const r = await lead.run('decide_request', { request_id: id, action: 'plan', priority: 1, tasks: [{ title: '读图纸', acceptance: ['能打开'], assignee_id: d2.id, estimate_days: 3, estimate_note: '类似的导入做过，用了 3 天' }, { title: '测距' }] }); assert.equal(r.err, false, r.text);
  const [t1, t2] = r.json.tasks.map((t: any) => t.id); assert.deepEqual(r.json.tasks.map((t: any) => t.days), [3, 5]); assert.equal((await ok('sale', 'GET', `/requests/${id}`)).status, 'planned');
  assert.match((await lead.run('assign_task', { task_id: t2, assignee_id: d2.id, position: 1 })).text, /已派给 研发乙/, '没人的活直接派'); assert.deepEqual((await mine('dev2')).tasks.map((t: any) => t.id), [t2, t1]);
  assert.match((await lead.run('edit_task', { task_id: t1, estimate_days: 4 })).text, /依据/); assert.equal((await lead.run('edit_task', { task_id: t1, estimate_days: 4, estimate_note: '还要兼容旧格式', due_date: day(9), acceptance: ['能打开', '不丢颜色'] })).json.task.days, 4);
  const d = await ok('lead', 'GET', `/tasks/${t1}`); assert.deepEqual([d.due_date, d.acceptance.length], [day(9), 2]); assert.ok(d.events.every((e: any) => e.via === 'ai')); assert.equal((await lead.run('comment', { on: 'request', id, body: '排好了' })).err, false); assert.equal((await ok('sale', 'GET', `/requests/${id}`)).comments[0].via, 'ai');
  // 会影响别人的先说明，不带确认什么都不变。
  const ask = await lead.run('assign_task', { task_id: t1, assignee_id: ids.dev1 }); assert.match(ask.text, /还没有执行.*研发乙.*研发甲/s); assert.equal((await ok('lead', 'GET', `/tasks/${t1}`)).assignee_id, d2.id);
  assert.match((await lead.run('assign_task', { task_id: t1, assignee_id: ids.dev1, confirmed: true })).text, /已派给 研发甲/); assert.match((await lead.run('cancel_task', { task_id: t2, reason: '不用了' })).text, /还没有执行/); assert.equal((await ok('lead', 'GET', `/tasks/${t2}`)).status, 'queued');
  assert.equal((await lead.run('cancel_task', { task_id: t2, reason: '不用了', confirmed: true })).text, '已取消。'); await ok('dev1', 'POST', `/tasks/${t1}/start`); await ok('dev1', 'POST', `/tasks/${t1}/submit`, { note: 'main 分支' });
  assert.match((await lead.run('review_task', { task_id: t1, ok: true })).text, /还没有执行.*main 分支/s); assert.equal((await ok('lead', 'GET', `/tasks/${t1}`)).status, 'review'); assert.equal((await lead.run('review_task', { task_id: t1, ok: true, confirmed: true })).text, '已通过。');
  const sale = await connect('sale'); assert.match((await sale.run('confirm_request', { request_id: id, ok: true })).text, /还没有执行/); assert.equal((await sale.run('confirm_request', { request_id: id, ok: true, confirmed: true })).text, '已验收通过。'); assert.equal((await ok('sale', 'GET', `/requests/${id}`)).status, 'done');
});
test('工具绕不过本人的权限', async () => {
  const dev = await connect('dev1'), s2 = await connect('sale2'), { id } = await ok('sale', 'POST', '/requests', { title: '别人的秘密需求' }), t = await newTask('别人的任务', 'dev2');
  assert.match((await s2.run('get_request', { request_id: id })).text, /没有给你看的权限/); assert.ok(!(await s2.run('list_requests', { status: 'all' })).text.includes('秘密')); assert.ok((await s2.run('update_request', { request_id: id, title: 'x' })).err); assert.ok((await s2.run('comment', { on: 'request', id, body: 'x' })).err);
  assert.match((await dev.run('edit_task', { task_id: t, title: 'x' })).text, /没有给你看的权限/); const own = await newTask('自己的', 'dev1'); assert.match((await dev.run('edit_task', { task_id: own, due_date: day(3) })).text, /由派工的人改/); assert.ok((await dev.run('review_task', { task_id: own, ok: true, confirmed: true })).err);
  const n = await s2.run('create_request', { title: '图纸要能量面积', detail: '客户要', suggest_days: 3, suggest_reason: '和测距差不多' }); assert.match(n.text, /已提交 R-\d+/); assert.match((await ok('sale2', 'GET', `/requests/${n.text.match(/R-(\d+)/)![1]}`)).detail, /建议工期\*\*：3 个工作日，和测距差不多/);
  for (const x of [t, own]) await ok('lead', 'POST', `/tasks/${x}/cancel`, { reason: '测试结束' });
});
test('估工期的依据来自真的做完的类似任务', async () => {
  const { run } = await import('../server/db.ts'), t = await newTask('三维模型导出 OBJ 格式', 'dev1', 2); await ok('dev1', 'POST', `/tasks/${t}/start`); await ok('dev1', 'POST', `/tasks/${t}/submit`, { note: 'ok' }); await ok('lead', 'POST', `/tasks/${t}/review`, { ok: true, note: '' }); run('UPDATE tasks SET spent_days=4 WHERE id=?', t);
  const dev = await connect('dev1'), b = (await dev.run('estimate_basis', { text: '模型导出 FBX 格式' })).json; assert.deepEqual([b.default_days, b.similar[0].task_id, b.similar[0].estimated, b.similar[0].actual], [5, t, 2, 4]); assert.ok(b.team.longer_than_estimated >= 1);
});
