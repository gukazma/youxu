/** 进度条：谁能报、怎么算、提需求的人能看到什么。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, ids, newTask, ok } from './helper.ts';

const report = (who: string, id: number, progress: number, note = '写完一半了') => call(who, 'POST', `/tasks/${id}/progress`, { progress, note });

test('报进度要先开工、要写说明，100% 只能靠提交', async () => {
  const id = await newTask('报进度的规则', 'dev1', 1, { acceptance: ['甲', '乙'] });
  assert.match((await report('dev1', id, 10)).body.error, /先开始/);
  await ok('dev1', 'POST', `/tasks/${id}/start`);
  assert.equal((await report('dev2', id, 10)).status, 403, '别人不能报');
  assert.equal((await report('dev1', id, 10, ' ')).status, 400, '说明必填');
  assert.match((await report('dev1', id, 100)).body.error, /提交/);
  assert.equal((await report('dev1', id, 120)).status, 400);

  // 没报过时按勾选的完成标准算，报过以后以报的为准
  assert.equal((await ok('dev1', 'GET', `/tasks/${id}`)).progress, 0);
  await ok('dev1', 'PATCH', `/tasks/${id}`, { acceptance: [{ text: '甲', done: true }, { text: '乙', done: false }] });
  assert.equal((await ok('dev1', 'GET', `/tasks/${id}`)).progress, 50);
  await ok('dev1', 'PATCH', `/tasks/${id}`, { acceptance: [{ text: '甲', done: true }, { text: '乙', done: true }] });
  assert.equal((await ok('dev1', 'GET', `/tasks/${id}`)).progress, 95, '没提交就不会到 100');
  assert.equal((await report('dev1', id, 70)).status, 200);
  assert.equal((await report('dev1', id, 60, '发现还要改接口')).status, 200, '可以如实调低');
  const t = await ok('dev1', 'GET', `/tasks/${id}`);
  assert.equal(t.progress, 60);
  assert.deepEqual(t.comments.map((c: any) => c.progress), [70, 60]);

  // 提交算 100，打回后回到最后一次报的数
  await ok('dev1', 'POST', `/tasks/${id}/submit`, { note: 'main 分支' });
  assert.equal((await ok('dev1', 'GET', `/tasks/${id}`)).progress, 100);
  assert.equal((await report('dev1', id, 80)).status, 409);
  await ok('lead', 'POST', `/tasks/${id}/review`, { ok: false, note: '少一项' });
  assert.equal((await ok('dev1', 'GET', `/tasks/${id}`)).progress, 60);
  await ok('lead', 'POST', `/tasks/${id}/cancel`, { reason: '测试结束' });
});

test('提需求的人能看到总进度和每次说明，项目进度按估时加权', async () => {
  const { id: pj } = await ok('lead', 'POST', '/projects', { name: '进度测试项目' });
  assert.equal((await ok('lead', 'GET', '/projects')).find((p: any) => p.id === pj).progress, null, '没有任务就没有进度'); assert.ok(!(await ok('sale', 'GET', '/projects')).some((p: any) => p.id === pj), '跟自己无关的项目看不到');
  const { id } = await ok('sale', 'POST', '/requests', { title: '看得到进度的需求' });
  const mine = async () => (await ok('sale', 'GET', '/requests')).find((r: any) => r.id === id);
  assert.equal((await mine()).progress, null, '没排期不显示进度');
  await ok('lead', 'POST', `/requests/${id}/decide`, { action: 'plan', project_id: pj, tasks: [{ title: '大的', assignee_id: ids.dev1, estimate_days: 3 }, { title: '小的', assignee_id: ids.dev2, estimate_days: 1 }] });
  let r = await ok('sale', 'GET', `/requests/${id}`);
  assert.equal(r.progress, 0);
  const [big, small] = r.tasks.map((t: any) => t.id);
  assert.equal(r.tasks[0].position, 1);
  assert.ok(r.tasks[0].eta_start, '没开工时能看到预计哪天开始');

  await ok('dev1', 'POST', `/tasks/${big}/start`);
  await ok('dev1', 'POST', `/tasks/${big}/progress`, { progress: 40, note: '**读取**做好了\n\n![图](/api/files/1/view)' });
  r = await ok('sale', 'GET', `/requests/${id}`);
  assert.equal(r.progress, 30, '(3×40 + 1×0) ÷ 4');
  assert.deepEqual(r.updates.map((u: any) => [u.task_id, u.progress, u.who]), [[big, 40, '研发甲']]);
  assert.equal((await mine()).last_note, '读取 做好了', '列表里只留文字');
  assert.equal((await ok('sale', 'GET', '/home')).my_requests.find((x: any) => x.id === id).progress, 30);
  assert.equal((await call('sale2', 'GET', `/requests/${id}`)).status, 404, '别的销售看不到');

  await ok('dev2', 'POST', `/tasks/${small}/start`);
  await ok('dev2', 'POST', `/tasks/${small}/block`, { reason: '等客户给账号' });
  assert.equal((await mine()).blocked, '等客户给账号');
  await ok('dev2', 'POST', `/tasks/${small}/unblock`);
  await ok('dev2', 'POST', `/tasks/${small}/start`);
  await ok('dev2', 'POST', `/tasks/${small}/submit`, { note: '好了' });
  assert.equal((await mine()).progress, 55, '(3×40 + 1×100) ÷ 4');
  assert.equal((await mine()).blocked, null);
  await ok('dev1', 'POST', `/tasks/${big}/progress`, { progress: 99, note: '只差收尾' });
  assert.equal((await mine()).progress, 99, '有一件没提交就到不了 100');
  await ok('dev1', 'POST', `/tasks/${big}/submit`, { note: '好了' });
  assert.equal((await ok('sale', 'GET', '/projects')).find((p: any) => p.id === pj).progress, 100);
  for (const t of [big, small]) await ok('sale', 'POST', `/tasks/${t}/review`, { ok: true, note: '' });
  assert.equal((await mine()).status, 'accept');
  await ok('sale', 'POST', `/requests/${id}/confirm`, { ok: false, note: '还差一项' });
  assert.equal((await mine()).progress, null, '验收没通过，回到评审时不显示 100%');
  assert.equal((await ok('lead', 'GET', `/projects/${pj}`)).requests[0].progress, null);
});
