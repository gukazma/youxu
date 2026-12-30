import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, ids, newTask, ok } from './helper.ts';

const queue = async (who: string) => (await ok('lead', 'GET', '/queue')).people.find((p: any) => p.id === ids[who]).tasks as any[];

test('需求从提出到验收走完整个流程', async () => {
  const { id } = await ok('sale', 'POST', '/requests', { title: '导出支持 STEP', customer: '测试客户', raw: '客户原话', acceptance: ['能打开'] });
  assert.equal((await call('dev1', 'POST', `/requests/${id}/decide`, { action: 'later', note: 'x' })).status, 403);
  assert.equal((await call('lead', 'POST', `/requests/${id}/decide`, { action: 'plan', tasks: [] })).status, 400);

  await ok('lead', 'POST', `/requests/${id}/decide`, { action: 'clarify', note: '', questions: ['哪个版本的查看器？'] });
  assert.equal((await ok('sale', 'GET', `/requests/${id}`)).status, 'clarify');
  await ok('sale', 'POST', `/requests/${id}/reply`, { answer: '2022 版' });
  const r = await ok('lead', 'GET', `/requests/${id}`);
  assert.equal(r.status, 'new');
  assert.match(r.detail, /2022 版/);

  await ok('lead', 'POST', `/requests/${id}/decide`, { action: 'plan', priority: 1, tasks: [{ title: '写导出', assignee_id: ids.dev2, estimate_days: 2, acceptance: ['能打开'] }] });
  const tid = (await ok('sale', 'GET', `/requests/${id}`)).tasks[0].id;
  await ok('dev2', 'POST', `/tasks/${tid}/start`);
  assert.equal((await ok('sale', 'GET', `/requests/${id}`)).status, 'doing');
  assert.equal((await call('dev2', 'POST', `/tasks/${tid}/submit`, { note: ' ' })).status, 400);
  await ok('dev2', 'POST', `/tasks/${tid}/submit`, { note: '在 main 分支' });
  assert.equal((await call('dev2', 'POST', `/tasks/${tid}/review`, { ok: true, note: '' })).status, 403, '不能自己验证自己');
  await ok('sale', 'POST', `/tasks/${tid}/review`, { ok: true, note: '' });
  assert.equal((await ok('sale', 'GET', `/requests/${id}`)).status, 'accept');
  assert.equal((await call('dev1', 'POST', `/requests/${id}/confirm`, { ok: true, note: '' })).status, 403);
  await ok('sale', 'POST', `/requests/${id}/confirm`, { ok: true, note: '' });
  assert.equal((await ok('sale', 'GET', `/requests/${id}`)).status, 'done');
});

/** 后台可以选回最严的规则：一次一件，按顺序来。 */
const strict = (on: boolean) => ok('admin', 'PATCH', '/admin/settings', on ? { wip_limit: 1, strict_order: true } : { wip_limit: 5, strict_order: false });
test('选了严格规则：一次只能做一件，并且要按顺序', async () => {
  await strict(true);
  const [a, b, c] = [await newTask('甲', 'dev1', 2), await newTask('乙', 'dev1', 1), await newTask('丙', 'dev1', 1)];
  const early = await call('dev1', 'POST', `/tasks/${b}/start`);
  assert.equal(early.status, 409);
  assert.match(early.body.error, /排在前面的是/);
  await ok('dev1', 'POST', `/tasks/${a}/start`);
  const second = await call('dev1', 'POST', `/tasks/${b}/start`);
  assert.equal(second.status, 409);
  assert.match(second.body.error, /最多做 1 件.*没做完/);
  assert.equal((await call('dev2', 'POST', `/tasks/${a}/submit`, { note: 'x' })).status, 403);

  // 卡住以后可以做下一件；解除后优先接着做
  await ok('dev1', 'POST', `/tasks/${a}/block`, { reason: '等客户给数据' });
  await ok('dev1', 'POST', `/tasks/${b}/start`);
  await ok('boss', 'GET', `/tasks/${a}`);
  await ok('dev1', 'POST', `/tasks/${a}/unblock`);
  assert.deepEqual((await queue('dev1')).map((t) => t.id), [b, a, c]);
  await ok('dev1', 'POST', `/tasks/${b}/submit`, { note: '好了' });
  assert.equal((await call('dev1', 'POST', `/tasks/${c}/start`)).status, 409);
  await ok('dev1', 'POST', `/tasks/${a}/start`);

  // 打回后排到最前
  await ok('lead', 'POST', `/tasks/${b}/review`, { ok: false, note: '少了一项' });
  assert.deepEqual((await queue('dev1')).map((t) => t.id), [a, b, c]);
  // 正在做的不能拖动
  assert.equal((await call('lead', 'POST', `/tasks/${a}/move`, { assignee_id: ids.dev1, index: 2 })).status, 409);
  await ok('lead', 'POST', `/tasks/${c}/move`, { assignee_id: ids.dev1, index: 0 });
  assert.deepEqual((await queue('dev1')).map((t) => t.id), [a, c, b]);
  assert.equal((await call('dev1', 'POST', `/tasks/${b}/move`, { assignee_id: ids.dev1, index: 0 })).status, 403);
  assert.equal((await call('lead', 'POST', `/tasks/${b}/move`, { assignee_id: ids.sale, index: 0 })).status, 400);
  // 清场
  for (const t of [a, b, c]) await ok('lead', 'POST', `/tasks/${t}/cancel`, { reason: '测试结束' });
  await strict(false);
});

test('插队要理由、要批准，被打断的任务会接着做', async () => {
  await strict(true);
  const [a, b, c] = [await newTask('手头', 'dev1', 3), await newTask('第二', 'dev1', 1), await newTask('很急', 'dev1', 1)];
  await ok('dev1', 'POST', `/tasks/${a}/start`);
  assert.equal((await call('sale', 'POST', `/tasks/${c}/interrupt`, { reason: '客户明天验收要演示', mode: 'now' })).status, 404, '跟自己无关的任务，不能申请插队'); await ok('lead', 'POST', '/share', { entity: 'task', id: c, user_ids: [ids.sale] });
  assert.equal((await call('sale', 'POST', `/tasks/${c}/interrupt`, { reason: '急', mode: 'now' })).status, 400);
  assert.deepEqual(await ok('sale', 'POST', `/tasks/${c}/interrupt`, { reason: '客户明天验收要演示', mode: 'now' }), { approved: false });
  assert.equal((await call('sale', 'POST', `/tasks/${c}/interrupt`, { reason: '客户明天验收要演示', mode: 'now' })).status, 409);
  assert.deepEqual((await queue('dev1')).map((t) => t.id), [a, b, c], '没批准前顺序不变');

  const impact = await ok('boss', 'GET', `/tasks/${c}/impact?mode=now`);
  assert.equal(impact.doing.id, a);
  assert.deepEqual(impact.moved.map((m: any) => m.id).sort(), [a, b].sort());

  const it = (await ok('boss', 'GET', '/queue')).interrupts.find((x: any) => x.task_id === c);
  assert.equal((await call('dev1', 'POST', `/interrupts/${it.id}/decide`, { ok: true, mode: 'now', note: '' })).status, 403);
  assert.equal((await call('boss', 'POST', `/interrupts/${it.id}/decide`, { ok: false, mode: 'now', note: '' })).status, 400);
  await ok('boss', 'POST', `/interrupts/${it.id}/decide`, { ok: true, mode: 'now', note: '' });
  let q = await queue('dev1');
  assert.deepEqual(q.map((t) => [t.id, t.status]), [[c, 'queued'], [a, 'paused'], [b, 'queued']]);
  await ok('dev1', 'POST', `/tasks/${c}/start`);
  await ok('dev1', 'POST', `/tasks/${c}/submit`, { note: '好' });
  await ok('dev1', 'POST', `/tasks/${a}/start`);

  // 领导自己插队直接生效；“做完手头再插”不打断
  const d = await newTask('领导的事', 'dev1', 1);
  assert.deepEqual(await ok('boss', 'POST', `/tasks/${d}/interrupt`, { reason: '下周汇报要用', mode: 'after' }), { approved: true });
  q = await queue('dev1');
  assert.deepEqual(q.map((t) => [t.id, t.status]), [[a, 'doing'], [d, 'queued'], [b, 'queued']]);
  const stats = await ok('boss', 'GET', '/stats');
  assert.equal(stats.by_person.reduce((s: number, x: any) => s + x.total, 0), 2);
  await strict(false);
});

test('权限：销售只能看到自己的需求', async () => {
  const { id } = await ok('sale', 'POST', '/requests', { title: '只有甲能看的秘密需求' });
  assert.equal((await call('sale2', 'GET', `/requests/${id}`)).status, 404);
  assert.ok(!(await ok('sale2', 'GET', '/requests')).some((r: any) => r.id === id));
  assert.equal((await ok('sale2', 'GET', `/search?q=${encodeURIComponent('秘密需求')}`)).length, 0);
  assert.equal((await ok('sale2', 'GET', `/search?q=R-${id}`)).length, 0);
  assert.equal((await ok('sup', 'GET', `/search?q=${encodeURIComponent('秘密需求')}`)).length, 0); assert.equal((await ok('boss', 'GET', `/search?q=${encodeURIComponent('秘密需求')}`)).length, 1);
  assert.equal((await call('sale2', 'POST', '/comments', { entity: 'request', entity_id: id, body: 'x' })).status, 404);
  assert.equal((await call('sale', 'GET', '/assets')).status, 403);
  assert.equal((await call('sale', 'GET', '/admin/users')).status, 403);
  assert.equal((await call(null, 'GET', '/requests')).status, 401);
});

test('紧急需求必须写依据', async () => {
  assert.equal((await call('sale', 'POST', '/requests', { title: '急', urgency: 'urgent' })).status, 400);
});
