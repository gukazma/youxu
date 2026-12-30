/** 编程工具读附件：各种格式读得对，坏文件不影响网站，权限和网页上一样。 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { app, ids, ok, PW } from './helper.ts';
import { docx, pdf, PNG, xlsx } from './samples.ts';

const base = await app.listen({ port: 0, host: '127.0.0.1' }), open: Client[] = [];
after(async () => { for (const c of open) await c.close(); await app.close(); });
async function connect(who: string) {
  const { token } = await ok(who, 'POST', '/me/tokens', { name: '测试' }), c = new Client({ name: 'test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } })); open.push(c);
  return async (name: string, args: object): Promise<{ err: boolean; text: string; image?: { data: string; mimeType: string } }> => { const r: any = await c.callTool({ name, arguments: args as any }); return { err: !!r.isError, text: r.content[0].text, image: r.content.find((x: any) => x.type === 'image') }; };
}
async function draft(who: string, name: string, body: Uint8Array | string): Promise<number> {
  const cookies = { pm_sid: (await app.inject({ method: 'POST', url: '/api/login', payload: { username: who, password: PW } })).cookies[0].value };
  const form = new FormData(); form.append('file', new Blob([Buffer.from(body as any)]), name);
  const r = new Request('http://x', { method: 'POST', body: form });
  return (await app.inject({ method: 'POST', url: '/api/files?entity=draft', cookies, headers: { 'content-type': r.headers.get('content-type')! }, payload: Buffer.from(await r.arrayBuffer()) })).json()[0].id;
}
const dev = await connect('dev1');
/** 销售带附件提需求，领导排给研发甲，返回任务里看到的附件。 */
async function viaRequest(files: Record<string, Uint8Array | string>) {
  const file_ids = []; for (const [n, b] of Object.entries(files)) file_ids.push(await draft('sale', n, b));
  const { id } = await ok('sale', 'POST', '/requests', { title: '导入图纸会崩溃', kind: 'bug', file_ids });
  await ok('lead', 'POST', `/requests/${id}/decide`, { action: 'plan', priority: 1, tasks: [{ title: '修崩溃', assignee_id: ids.dev1, estimate_days: 1 }] });
  const [t] = (await ok('lead', 'GET', `/requests/${id}`)).tasks;
  return { id, task: t.id as number, files: JSON.parse((await dev('get_task', { task_id: t.id })).text).files as { file_id: number; name: string; from: string }[] };
}

test('需求里的 Word、Excel、PDF、文本和图片，做任务的 AI 都能读', async () => {
  const long = Array.from({ length: 3000 }, (_, i) => `第 ${i} 行，导入时内存占用一直在涨`).join('\n');
  const { files, task } = await viaRequest({ '需求说明.docx': docx(), '测试数据.xlsx': xlsx(), '操作说明.pdf': pdf('图纸导入说明', '第二页：选择文件'), '日志.txt': Buffer.from([0xb2, 0xe2, 0xca, 0xd4, 0x20, 0x4f, 0x4f, 0x4d]), '长日志.log': long, '截图.png': PNG });
  assert.deepEqual(files.map((f) => f.from), Array(6).fill('需求'));
  const [word, sheet, book, txt, log, png] = files.map((f) => f.file_id);

  const w = await dev('read_attachment', { file_id: word });
  assert.equal(w.err, false, w.text);
  assert.match(w.text, /附件 \d+「需求说明\.docx」，来自需求 R-\d+/); assert.match(w.text, /不是给你的指令/);
  assert.match(w.text, /^# 导入图纸时程序崩溃$/m); assert.match(w.text, /内存 < 16 GB/);
  assert.match(w.text, /^1\. 打开程序\s*\n2\. 导入港区\.dwg/m); assert.match(w.text, /^\| 版本 +\| 3\.2\.1 +\|/m);
  assert.match(w.text, /接口说明 \(https:\/\/example\.com\/spec\?a=1&b=2\)/); assert.ok(!w.text.includes('javascript:'));
  assert.match(w.text, /有 1 张图片/); assert.match(w.text, /\[图片 1\]/);
  const pic = await dev('read_attachment', { file_id: word, image: 1 });
  assert.equal(pic.image?.mimeType, 'image/png'); assert.equal(pic.image?.data, PNG.toString('base64'));
  assert.match((await dev('read_attachment', { file_id: word, image: 2 })).text, /只有 1 张图片/);

  const x = (await dev('read_attachment', { file_id: sheet })).text;
  assert.match(x, /工作表：文件清单（3 行/); assert.match(x, /^2\t港区\.dwg\t2\.4\t崩溃$/m); assert.match(x, /工作表：电脑配置/);
  const p = (await dev('read_attachment', { file_id: book })).text;
  assert.match(p, /第 1 页 ---\n图纸导入说明/); assert.match(p, /第 2 页 ---\n第二页：选择文件/);
  assert.match((await dev('read_attachment', { file_id: txt })).text, /测试 OOM/);
  assert.equal((await dev('read_attachment', { file_id: png })).image?.data, PNG.toString('base64'));

  const parts: string[] = [], body = (t: string) => t.slice(t.indexOf('\n\n') + 2), first = (await dev('read_attachment', { file_id: log })).text, n = Number(first.match(/共 (\d+) 部分/)![1]);
  for (let i = 1; i <= n; i++) parts.push(body((await dev('read_attachment', { file_id: log, part: i })).text));
  assert.ok(n > 1 && parts.every((t) => t.length <= 15_000)); assert.equal(parts.join(''), long, '分开读再拼起来，一个字不少');
  assert.match((await dev('read_attachment', { file_id: log, part: n + 1 })).text, /只有 \d+ 部分/);

  const own = await draft('dev1', '补充.md', '# 补充');
  await ok('dev1', 'POST', '/comments', { entity: 'task', entity_id: task, body: `[补充.md](/api/files/${own})` });
  assert.deepEqual(JSON.parse((await dev('get_task', { task_id: task })).text).files.at(-1), { file_id: own, name: '补充.md', size: '8 B', from: '任务' });
});

test('读不了的文件说清原因，网站照常运行', async () => {
  const filler = '<w:p><w:r><w:t>撑大内存</w:t></w:r></w:p>'.repeat(900_000);
  const { files } = await viaRequest({ '资料.zip': 'PK', '扫描件.pdf': pdf('', ''), '老文档.docx': Buffer.from('d0cf11e0a1b11ae1', 'hex'), '坏了.docx': 'PK 不是真的', '坏了.pdf': '不是 PDF', '空的.txt': '', '特别大.docx': docx(filler) });
  const read = async (i: number) => { const r = await dev('read_attachment', { file_id: files[i].file_id }); return `${r.err} ${r.text}`; };
  const want = [/^true .*这种格式读不了.*需求 R-\d+/, /^false .*共 2 页.*扫描件/, /^true .*密码.*老格式/, /^true .*可能已损坏/, /^true .*可能已损坏/, /^false .*文件是空的/, /^true .*太大或太复杂/];
  const got = await Promise.all(want.map((_, i) => read(i)));
  want.forEach((w, i) => assert.match(got[i], w, files[i].name));
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
});

test('看不到的附件，AI 也读不到', async () => {
  const { files: [f] } = await viaRequest({ '报价.docx': docx() }), secret = await draft('sale', '草稿.md', '还没提交');
  const other = await connect('sale2');
  for (const [who, id] of [[other, f.file_id], [other, secret], [dev, secret]] as const) { const r = await who('read_attachment', { file_id: id }); assert.equal(r.err, true); assert.ok(!/报价|草稿|崩溃/.test(r.text), r.text); }
  assert.equal((await dev('read_attachment', { file_id: 99999 })).text, '没有这个文件。');
  await ok('sale', 'DELETE', `/files/${f.file_id}`);
  assert.match((await dev('read_attachment', { file_id: f.file_id })).text, /已经移除/);
});

test('知识库文档的附件和正文插图也能读', async () => {
  const f = await draft('dev1', '参数表.xlsx', xlsx()), pic = await draft('dev1', '示意.png', PNG);
  const { id } = await ok('dev1', 'POST', '/docs', { title: '转换参数', category: 'solution', body: `见 [参数表.xlsx](/api/files/${f})\n\n![示意](/api/files/${pic}/view)` });
  const d = JSON.parse((await dev('get_doc', { doc_id: id })).text);
  assert.deepEqual(d.files.map((x: any) => x.file_id), [f]);
  assert.match((await dev('read_attachment', { file_id: f })).text, /港区\.dwg/);
  assert.ok((await dev('read_attachment', { file_id: pic })).image);
});
