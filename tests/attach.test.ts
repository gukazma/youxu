/** 附件：各种格式都能传，新建需求时就能带上，权限和归属不能乱。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { app, call, ok, PW } from './helper.ts';

const cookie = async (u: string) => ({ pm_sid: (await app.inject({ method: 'POST', url: '/api/login', payload: { username: u, password: PW } })).cookies[0].value });
async function draft(who: string, name: string, body = '内容'): Promise<any> {
  const form = new FormData(); form.append('file', new Blob([Buffer.from(body)]), name);
  const r = new Request('http://x', { method: 'POST', body: form });
  const res = await app.inject({ method: 'POST', url: '/api/files?entity=draft', cookies: await cookie(who), headers: { 'content-type': r.headers.get('content-type')! }, payload: Buffer.from(await r.arrayBuffer()) });
  assert.equal(res.statusCode, 200, res.body); return res.json()[0];
}
const get = async (who: string, id: number) => app.inject({ url: `/api/files/${id}`, cookies: await cookie(who) });

test('提需求时带上 Word、md、Excel 等附件', async () => {
  const names = ['需求说明.docx', '接口 约定.md', '报价.xlsx', '图纸.pdf', '日志.txt', '资料.zip', '没有扩展名'], files = [];
  for (const n of names) files.push(await draft('sale', n));
  const { id } = await ok('sale', 'POST', '/requests', { title: '导入图纸会崩溃', kind: 'bug', file_ids: files.map((f) => f.id) });
  const r = await ok('sale', 'GET', `/requests/${id}`);
  assert.equal(r.kind, 'bug');
  assert.deepEqual(r.files.map((f: any) => f.name), names);
  const d = await get('boss', files[0].id);
  assert.equal(d.statusCode, 200);
  assert.match(String(d.headers['content-disposition']), /^attachment; filename\*=UTF-8''/, '只当附件下发，浏览器不会直接执行');
  assert.equal(d.headers['content-type'], 'application/octet-stream');
  for (const who of ['sale2', 'dev1']) assert.equal((await get(who, files[0].id)).statusCode, 404, '看不到这个需求，也就拿不到附件');
});
test('没提交前只有自己能看，别人的草稿也抢不走', async () => {
  const f = await draft('sale', '机密.docx');
  assert.equal((await get('sale2', f.id)).statusCode, 403);
  assert.equal((await get('boss', f.id)).statusCode, 403);
  const { id } = await ok('sale2', 'POST', '/requests', { title: '想把别人的附件带走', detail: `[机密.docx](/api/files/${f.id})`, file_ids: [f.id] });
  assert.equal((await ok('sale2', 'GET', `/requests/${id}`)).files.length, 0);
  assert.equal((await get('sale', f.id)).statusCode, 200, '还是原主人的');
});
test('写在正文和留言里的文件会进附件列表', async () => {
  const { id } = await ok('sup', 'POST', '/requests', { title: '正文带附件' });
  const f = await draft('sup', '会议纪要.md');
  await ok('sup', 'POST', '/comments', { entity: 'request', entity_id: id, body: `见 [会议纪要.md](/api/files/${f.id})` });
  assert.deepEqual((await ok('sup', 'GET', `/requests/${id}`)).files.map((x: any) => x.name), ['会议纪要.md']);
  assert.equal((await call('dev1', 'DELETE', `/files/${f.id}`)).status, 404, '不能删别人的附件');
  await ok('sup', 'DELETE', `/files/${f.id}`);
  assert.equal((await ok('sup', 'GET', `/requests/${id}`)).files.length, 0);
});
test('文件名里的路径和怪字符会清掉', async () => {
  assert.equal((await draft('sup', 'C:\\Users\\me\\合同.docx')).name, '合同.docx');
});
