import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DATA, app, call, ids, newTask, ok } from './helper.ts';

const repo = path.join(DATA, 'demo-repo');
mkdirSync(repo);
const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { stdio: 'pipe' });
git('init', '-q', '-b', 'main'); writeFileSync(path.join(repo, 'a.txt'), '1'); git('add', '.'); git('commit', '-qm', 'x'); git('tag', 'v1.0');

test('登记源码会检查仓库和版本是否真的存在', async () => {
  const a = await ok('dev1', 'POST', '/assets', { name: '切片工具源码', kind: 'repo', location: repo, version_ref: 'v1.0' });
  assert.equal(a.check.status, 'ok');
  assert.equal((await ok('dev1', 'PATCH', `/assets/${a.id}`, { version_ref: 'v9.9' })).check.status, 'missing');
  assert.equal((await ok('dev1', 'PATCH', `/assets/${a.id}`, { version_ref: 'main' })).check.status, 'ok');
  const gone = await ok('dev1', 'POST', '/assets', { name: '丢了的包', kind: 'package', location: path.join(DATA, 'nope.zip') });
  assert.equal(gone.check.status, 'missing');
  assert.ok((await ok('dev1', 'GET', '/home')).missing.some((x: any) => x.id === gone.id));
  assert.equal((await call('dev1', 'POST', '/assets', { name: 'x', location: 'https://u:p@example.com/a.git' })).status, 400, '不收带密码的地址');
  // 会执行命令的 git 地址不放行
  const evil = await ok('dev1', 'POST', '/assets', { name: 'evil', kind: 'repo', location: `ext::cmd /c echo x> ${path.join(DATA, 'pwned')}` });
  assert.equal(evil.check.status, 'unknown');
});

test('清单不齐不能归档，写明原因可以', async () => {
  const { id } = await ok('lead', 'POST', '/projects', { name: '归档测试', customer: '某客户', lead_id: ids.lead });
  assert.equal((await call('dev1', 'POST', `/projects/${id}/archive`, { note: 'x' })).status, 403);
  const r = await call('lead', 'POST', `/projects/${id}/archive`, { note: '' });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /源码仓库、解决方案、部署手册、交付包/);
  const t = await newTask('收尾', 'dev1', 1, { project_id: id });
  await ok('dev1', 'POST', '/assets', { name: '源码', kind: 'repo', location: repo, version_ref: 'v1.0', project_id: id });
  await ok('dev1', 'POST', '/assets', { name: '包', kind: 'package', location: path.join(repo, 'a.txt'), project_id: id });
  await ok('dev1', 'POST', '/docs', { title: '方案', category: 'solution', body: '内容', project_id: id });
  await ok('dev1', 'POST', '/docs', { title: '部署', category: 'deploy', body: '内容', project_id: id });
  assert.match((await call('lead', 'POST', `/projects/${id}/archive`, { note: '' })).body.error, /任务清零/);
  await ok('lead', 'POST', `/tasks/${t}/cancel`, { reason: '不做了' });
  await ok('lead', 'POST', `/projects/${id}/archive`, { note: '' });
  assert.equal((await ok('lead', 'GET', `/projects/${id}`)).status, 'archived');
});

test('文档保留历史版本，并防止互相覆盖', async () => {
  const { id } = await ok('dev1', 'POST', '/docs', { title: '模型切片参数', category: 'tech', body: '第一版', tags: ['切片'] });
  await ok('sup', 'PATCH', `/docs/${id}`, { body: '第二版', base_version: 1 });
  assert.equal((await call('dev1', 'PATCH', `/docs/${id}`, { body: '覆盖', base_version: 1 })).status, 409);
  const d = await ok('sale', 'GET', `/docs/${id}`);
  assert.equal(d.version, 2);
  assert.equal((await ok('sale', 'GET', `/docs/${id}/versions/1`)).body, '第一版');
  assert.equal((await call('sale', 'PATCH', `/docs/${id}`, { body: 'x' })).status, 403);
});

test('中文搜索：两个字、单个字、中英混合都能搜到', async () => {
  const { id } = await ok('dev1', 'POST', '/docs', { title: '统信系统离线安装', category: 'deploy', body: '在统信桌面 V10 上用 STEP_3.6 数据做验证，显卡是 A2000。' });
  for (const q of ['统信', '离线安装', '统信桌面', 'v10', 'step', 'A2000', '卡']) {
    const hits = await ok('dev1', 'GET', `/search?q=${encodeURIComponent(q)}`);
    assert.ok(hits.some((h: any) => h.kind === 'doc' && h.id === id), `搜不到「${q}」`);
  }
  assert.equal((await ok('dev1', 'GET', `/search?q=${encodeURIComponent('完全无关词汇')}`)).length, 0);
  const sim = await ok('sale', 'POST', '/similar', { text: '客户要在统信桌面上离线部署我们的软件' });
  assert.ok(sim.some((h: any) => h.id === id));
  await ok('dev1', 'DELETE', `/docs/${id}`);
  assert.equal((await ok('dev1', 'GET', `/search?q=${encodeURIComponent('统信桌面')}`)).length, 0);
  assert.equal((await call('dev1', 'POST', `/docs/${id}/restore`)).status, 403);
  await ok('admin', 'POST', `/docs/${id}/restore`);
  assert.equal((await ok('dev1', 'GET', `/search?q=${encodeURIComponent('统信桌面')}`)).length, 1);
});

test('附件跟随内容的权限，中文文件名不乱', async () => {
  const { id } = await ok('sale', 'POST', '/requests', { title: '带附件' });
  const login = async (u: string) => (await app.inject({ method: 'POST', url: '/api/login', payload: { username: u, password: 'test-only-pass' } })).cookies[0].value;
  const form = new FormData(); form.append('file', new Blob(['你好']), '客户资料.txt');
  const req = new Request('http://x', { method: 'POST', body: form });
  const up = await app.inject({ method: 'POST', url: `/api/files?entity=request&id=${id}`, cookies: { pm_sid: await login('sale') }, headers: { 'content-type': req.headers.get('content-type')! }, payload: Buffer.from(await req.arrayBuffer()) });
  assert.equal(up.statusCode, 200, up.body);
  const f = (await ok('sale', 'GET', `/requests/${id}`)).files[0];
  assert.equal(f.name, '客户资料.txt');
  const dl = await app.inject({ url: `/api/files/${f.id}`, cookies: { pm_sid: await login('sale') } });
  assert.equal(dl.body, '你好');
  assert.equal((await app.inject({ url: `/api/files/${f.id}`, cookies: { pm_sid: await login('sale2') } })).statusCode, 404);
});

test('图片视频：正文插图归到文档、视频能分段播放、伪装的文件不会被当成图片', async () => {
  const sid = async (u: string) => ({ pm_sid: (await app.inject({ method: 'POST', url: '/api/login', payload: { username: u, password: 'test-only-pass' } })).cookies[0].value });
  const dev = await sid('dev1'), sale = await sid('sale');
  const send = async (cookies: { pm_sid: string }, query: string, ...parts: [string, Buffer, string][]) => {
    const form = new FormData(); for (const [field, data, name] of parts) form.append(field, new Blob([new Uint8Array(data)]), name);
    const r = new Request('http://x', { method: 'POST', body: form });
    return app.inject({ method: 'POST', url: `/api/files?${query}`, cookies, headers: { 'content-type': r.headers.get('content-type')! }, payload: Buffer.from(await r.arrayBuffer()) });
  };
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(100, 1)]);
  const mp4 = Buffer.concat([Buffer.from('00000018667479706d703432', 'hex'), Buffer.alloc(6 * 1024 * 1024, 7)]);
  const [v] = (await send(dev, 'entity=draft', ['file', mp4, '演示.mp4'], ['thumb', png, 't.png'])).json();
  assert.equal(v.mime, 'video/mp4');
  assert.equal((await app.inject({ url: `/api/files/${v.id}/view`, cookies: sale })).statusCode, 403, '没保存前别人看不到');
  const { id } = await ok('dev1', 'POST', '/docs', { title: '带视频的方案', category: 'solution', body: `看这里\n\n![整体效果](/api/files/${v.id}/view#video)` });
  const part = await app.inject({ url: `/api/files/${v.id}/view`, cookies: sale, headers: { range: 'bytes=10-19' } });
  assert.equal(part.statusCode, 206); assert.equal(part.rawPayload.length, 10); assert.equal(part.headers['content-range'], `bytes 10-19/${mp4.length}`);
  assert.equal((await app.inject({ url: `/api/files/${v.id}/view`, cookies: sale, headers: { range: `bytes=${mp4.length}-` } })).statusCode, 416);
  assert.equal((await app.inject({ url: `/api/files/${v.id}/thumb`, cookies: sale })).headers['content-type'], 'image/png');
  const row = (await ok('sale', 'GET', '/docs')).find((d: any) => d.id === id);
  assert.deepEqual(row.cover, { id: v.id, video: true });
  assert.equal((await ok('sale', 'GET', `/docs/${id}`)).files.length, 0, '正文插图不重复列在附件里');
  assert.ok(!(await ok('dev1', 'GET', `/search?q=${encodeURIComponent('整体效果')}`))[0].snippet.includes('/api/files'));

  const html = Buffer.from('<html><script>alert(1)</script></html>');
  const [fake] = (await send(dev, 'entity=draft', ['file', html, 'a.png'])).json();
  assert.equal(fake.mime, 'application/octet-stream', '改名成图片的网页文件只算普通附件');
  assert.equal((await app.inject({ url: `/api/files/${fake.id}/view`, cookies: dev })).statusCode, 415);
  const pj = (await ok('lead', 'POST', '/projects', { name: '展示项目' })).id; await ok('lead', 'POST', '/share', { entity: 'project', id: pj, user_ids: [ids.dev1, ids.dev2, ids.sale] });
  const [bad] = (await send(dev, `entity=project&id=${pj}`, ['file', html, 'a.png'])).json();
  assert.equal((await app.inject({ url: `/api/files/${bad.id}/view`, cookies: dev })).statusCode, 415, '网页文件不能在站内打开');
  const [p1] = (await send(dev, `entity=project&id=${pj}`, ['file', png, '一.png'])).json(), [p2] = (await send(dev, `entity=project&id=${pj}`, ['file', png, '二.png'])).json();
  const cover = async () => (await ok('sale', 'GET', '/projects')).find((x: any) => x.id === pj).cover;
  assert.equal(await cover(), p1.id);
  assert.equal((await call('lead', 'PATCH', `/projects/${pj}`, { cover_file_id: v.id })).status, 400, '不能用别处的图当封面');
  await ok('lead', 'PATCH', `/projects/${pj}`, { cover_file_id: p2.id });
  assert.equal(await cover(), p2.id);
  assert.equal((await call('dev2', 'DELETE', `/files/${p2.id}`)).status, 403);
  await ok('dev1', 'DELETE', `/files/${p2.id}`);
  assert.equal(await cover(), p1.id, '封面被移除后自动换一张');
  await ok('admin', 'POST', `/files/${p2.id}/restore`);
  assert.equal((await ok('dev1', 'GET', `/projects/${pj}`)).files.length, 3);
});

test('备份文件能单独打开', async () => {
  const { file } = await ok('admin', 'POST', '/admin/backup');
  const { DatabaseSync } = await import('node:sqlite');
  const d = new DatabaseSync(path.join(DATA, 'backup', file), { readOnly: true });
  assert.ok((d.prepare('SELECT count(*) n FROM docs').get() as any).n >= 1);
  d.close();
  rmSync(path.join(DATA, 'backup', file));
});
