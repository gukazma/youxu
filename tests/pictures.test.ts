/** 编程工具传图：两种传法、只收完整的图片、只能传到自己能动的地方、进度里看得到。 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { app, call, DATA, ids, newTask, ok } from './helper.ts';
import { PNG } from './samples.ts';

const base = await app.listen({ port: 0, host: '127.0.0.1' }), open: Client[] = [];
after(async () => { for (const c of open) await c.close(); await app.close(); });
async function connect(who: string) {
  const { token } = await ok(who, 'POST', '/me/tokens', { name: '测试' }), c = new Client({ name: 'test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } })); open.push(c);
  return async (name: string, args: object): Promise<{ err: boolean; text: string; json: any }> => { const r: any = await c.callTool({ name, arguments: args as any }), text = r.content[0].text; let json: any = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ } return { err: !!r.isError, text, json }; };
}
/** 和 curl -F 一样传。 */
const send = async (url: string, ...files: [string, Uint8Array][]) => { const f = new FormData(); for (const [n, b] of files) f.append('file', new Blob([Buffer.from(b)]), n); const r = await fetch(url, { method: 'POST', body: f }); return { status: r.status, body: (await r.json()) as any }; };
/** 指定大小的 PNG：正常的头尾，中间塞随机数据。 */
const png = (bytes: number) => Buffer.concat([PNG.subarray(0, PNG.length - 12), randomBytes(bytes), PNG.subarray(PNG.length - 12)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(200).map((x) => x & 0x7f), Buffer.from([0xff, 0xd9])]), WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([12, 0, 0, 0]), Buffer.from('WEBPVP8 abcd')]);
const stored = () => readdirSync(path.join(DATA, 'files')).length;
const dev = await connect('dev1'), other = await connect('dev2');
const working = async (title: string) => { const { id } = await ok('sale', 'POST', '/requests', { title }); await ok('lead', 'POST', `/requests/${id}/decide`, { action: 'plan', tasks: [{ title, assignee_id: ids.dev1, estimate_days: 1 }] }); const t = (await ok('lead', 'GET', `/requests/${id}`)).tasks[0].id as number; await ok('dev1', 'POST', `/tasks/${t}/start`); return { r: id as number, t }; };
const { r, t } = await working('修白模破洞');

test('用一次性地址传图，报进度时带上，提需求的人直接看到', async () => {
  const u = (await dev('upload_image', {})).json; assert.ok(u.upload_url.startsWith(`${base}/api/upload/`), u.upload_url); assert.match(u.command, /^curl .*-F "file=@/);
  const up = await send(u.upload_url, ['修复前.png', PNG], ['修复后.jpg', JPG], ['细节', WEBP]); assert.equal(up.status, 200, JSON.stringify(up.body));
  const [a, b, c] = up.body.images.map((x: any) => x.file_id); assert.equal(up.body.images[2].name, '细节.webp', '没写扩展名就补上');
  assert.equal((await call('sale', 'GET', `/files/${a}/view`)).status, 403, '还没用上之前别人看不到');
  const p = await dev('update_task', { task_id: t, progress: 40, note: '破洞补好了，下面是同一位置的对比。', images: [{ file_id: a, caption: '修复前' }, { file_id: b, caption: '修复[后]\n图' }, { file_id: c }, { file_id: a }] }); assert.equal(p.err, false, p.text); assert.match(p.text, /40%，带了/);
  const [n] = (await ok('sale', 'GET', `/requests/${r}`)).updates;
  assert.equal(n.body, `破洞补好了，下面是同一位置的对比。\n\n![修复前](/api/files/${a}/view)\n![修复 后 图](/api/files/${b}/view)\n![](/api/files/${c}/view)`);
  assert.equal((await call('sale', 'GET', `/files/${a}/view`)).status, 200); assert.equal((await ok('dev1', 'GET', `/tasks/${t}`)).files.length, 0, '说明里的图不在附件里重复出现');
  assert.match(JSON.stringify((await dev('get_task', { task_id: t })).json.comments), new RegExp(`/api/files/${a}/view`));
  assert.equal((await send(u.upload_url, ['x.png', PNG])).status, 410, '地址只能用一次');
});
test('小图可以直接写在参数里，两兆多的也行，再大就给上传地址', async () => {
  const big = png(2_100_000), x = await dev('upload_image', { data: `data:image/png;base64,${big.toString('base64')}`, name: '大图.png', caption: '白模', task_id: t }); assert.equal(x.err, false, x.text);
  const [f] = (await ok('dev1', 'GET', `/tasks/${t}`)).files; assert.deepEqual([f.id, f.name, f.caption, f.size], [x.json.file_id, '大图.png', '白模', big.length]);
  const over = await dev('upload_image', { data: png(2_700_000).toString('base64') }); assert.ok(over.err); assert.match(over.text, /不填 data/);
  assert.match((await dev('upload_image', { data: 'A'.repeat(12_000_000) })).text, /不填 data/, '再大也说得清该怎么传'); assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  const u = (await dev('upload_image', { request_id: r })).json; assert.equal((await send(u.upload_url, ['九兆.png', png(9_000_000)])).status, 200); assert.ok((await ok('sale', 'GET', `/requests/${r}`)).files.some((y: any) => y.name === '九兆.png'));
});
test('不是图片、不完整、太大、太多的都不收，也不留垃圾文件', async () => {
  const before = stored(), key = async () => (await dev('upload_image', {})).json.upload_url as string;
  for (const [name, data, why] of [['a.png', Buffer.from('<svg onload=alert(1)>'), /不是图片/], ['b.gif', Buffer.from('GIF89a...........'), /不是图片/], ['c.png', PNG.subarray(0, 40), /不完整/]] as const) {
    const e = await dev('upload_image', { name, data: data.toString('base64') }); assert.ok(e.err); assert.match(e.text, why); const s = await send(await key(), ['好的.png', PNG], [name, data]); assert.ok(s.status >= 400); assert.match(s.body.error, why);
  }
  assert.ok((await dev('upload_image', { data: '这不是base64' })).err);
  const u = await key(); assert.equal((await send(u, ['大.png', png(10_600_000)])).status, 413); assert.match((await send(u, ...Array.from({ length: 9 }, (_, i): [string, Buffer] => [`${i}.png`, PNG]))).body.error, /最多传 8 张/);
  assert.equal(stored(), before, '没收下的文件都删掉了'); assert.equal((await send(u, ['小.png', PNG])).status, 200, '没传成的地址还能再试');
});
test('只能动自己能动的', async () => {
  for (const args of [{ task_id: t }, { task_id: t, data: PNG.toString('base64') }]) { const e = await other('upload_image', args); assert.ok(e.err); assert.match(e.text, /负责人/); }
  assert.ok((await other('upload_image', { request_id: r })).err); assert.ok((await dev('upload_image', { task_id: t, request_id: r })).err);
  const mine = (await dev('upload_image', { data: PNG.toString('base64') })).json.file_id, t2 = await newTask('别人的活', 'dev2'); await ok('dev2', 'POST', `/tasks/${t2}/start`);
  const steal = await other('update_task', { task_id: t2, progress: 10, note: '用别人的图', images: [{ file_id: mine }] }); assert.ok(steal.err); assert.equal((await ok('dev2', 'GET', `/tasks/${t2}`)).comments.length, 0, '图不对就整条不记');
  assert.ok((await other('update_task', { task_id: t, progress: 10, note: 'x', images: [] })).err);
  assert.equal((await send(`${base}/api/upload/${'x'.repeat(32)}`, ['a.png', PNG])).status, 410);
  // 要了地址以后任务改派给别人，地址就不能用了。
  const u = (await dev('upload_image', { task_id: t })).json.upload_url; await ok('lead', 'POST', `/tasks/${t2}/cancel`, { reason: '测试' }); const t3 = await newTask('会改派', 'dev1'), v = (await dev('upload_image', { task_id: t3 })).json.upload_url; await ok('lead', 'POST', `/tasks/${t3}/move`, { assignee_id: ids.dev2, index: 0 });
  assert.equal((await send(v, ['a.png', PNG])).status, 403); assert.equal((await send(u, ['a.png', PNG])).status, 200);
});
test('没用掉的图和地址都有上限；提交验证也能带图', async () => {
  const f = (await dev('upload_image', { data: PNG.toString('base64') })).json.file_id; const s = await dev('submit_task', { task_id: t, result: '破洞都补好了，main 分支。', images: [{ file_id: f, caption: '最终效果' }] }); assert.equal(s.err, false, s.text);
  assert.match((await ok('sale', 'GET', `/tasks/${t}`)).result_note, new RegExp(`!\\[最终效果\\]\\(/api/files/${f}/view\\)$`)); assert.equal((await call('sale', 'GET', `/files/${f}/view`)).status, 200);
  let hit = false; for (let i = 0; i < 41 && !hit; i++) hit = /还没用的图/.test((await other('upload_image', { data: PNG.toString('base64') })).text); assert.ok(hit);
  let full = false; for (let i = 0; i < 21 && !full; i++) full = /太多上传地址/.test((await other('upload_image', {})).text); assert.ok(full);
});
