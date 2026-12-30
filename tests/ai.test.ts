/** 用本地假服务验证两种接口的请求和解析；不验证模型回答的质量。 */
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { app, call, ids, newTask, ok } from './helper.ts';

const intake = { title: '导出 OBJ', kind: 'feature', customer: '甲方', detail: '## 要做什么\n导出', acceptance: ['能打开'], questions: [], urgency: 'normal', urgency_reason: '', expected_date: '下周' };
const seen: { url: string; auth: string; body: any }[] = [];
let mode = 'ok', answer: object = intake;
const fake = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c)).on('end', () => {
    const body = JSON.parse(raw || '{}');
    seen.push({ url: req.url!, auth: String(req.headers.authorization ?? req.headers['x-api-key'] ?? ''), body });
    if (mode === '401') { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"type":"error","error":{"type":"authentication_error","message":"bad"}}'); return; }
    if (req.url!.includes('/chat/completions')) {
      if (body.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        for (const t of ['<thi', 'nk>内部', '思考</th', 'ink>', '可以复用', ' [1]。']) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`);
        res.end('data: [DONE]\n\n'); return;
      }
      const bad = mode === 'badonce' && seen.filter((s) => !s.body.stream).length === 1;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: bad ? '好的，我来整理' : `<think>x</think>\`\`\`json\n${JSON.stringify(answer)}\n\`\`\`` } }] })); return;
    }
    const msg = { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
    if (body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ev = (type: string, o: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
      ev('message_start', { message: { ...msg, content: [], stop_reason: null } });
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: '找到了' } });
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } });
      ev('message_stop', {}); res.end(); return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ...msg, content: [{ type: 'text', text: JSON.stringify(intake) }] }));
  });
});
await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
const listen = await app.listen({ port: 0, host: '127.0.0.1' });
test.after(async () => { fake.close(); await app.close(); });
const cfg = (provider: string, base_url: string, key?: string) => ok('admin', 'POST', '/admin/ai', { provider, base_url, model: 'test-model', key });
async function sse(who: string, url: string, body: object): Promise<any[]> {
  const r = await call(who, 'POST', url, body);
  return String(r.body).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')));
}

test('没配置时给出明确提示', async () => {
  const { ai } = await ok('admin', 'GET', '/admin/settings');
  assert.deepEqual([ai.provider, ai.base_url, ai.has_key], ['openai', 'https://api.deepseek.com', false], '默认预填 DeepSeek，但没有密钥');
  assert.match((await call('sale', 'POST', '/ai/intake', { raw: '客户要导出功能' })).body.error, /还没配置/);
});
test('OpenAI 兼容接口：整理需求、格式不对会重试一次', async () => {
  await cfg('openai', `${base}/v1`, 'sk-fake');
  mode = 'badonce'; seen.length = 0;
  const r = await ok('sale', 'POST', '/ai/intake', { raw: '客户说想把模型导出成 OBJ' });
  mode = 'ok';
  assert.equal(r.title, '导出 OBJ');
  assert.equal(r.expected_date, '', '不是日期的期限要丢掉');
  assert.equal(seen.length, 2);
  assert.equal(seen[0].auth, 'Bearer sk-fake');
});
test('问答：过滤思考过程，只引用有权限的内容', async () => {
  await ok('dev1', 'POST', '/docs', { title: 'OBJ 导出方案', category: 'solution', body: '用 obj 导出器，注意坐标轴。' });
  await ok('dev1', 'POST', '/assets', { name: 'OBJ 导出器源码', kind: 'other', location: '内部位置XYZ' });
  seen.length = 0;
  const ev = await sse('sale', '/ai/ask', { question: 'OBJ 导出以前做过吗', history: [] });
  assert.equal(ev.filter((e) => e.t).map((e) => e.t).join(''), '可以复用 [1]。');
  assert.ok(ev[0].refs.length >= 1);
  assert.ok(ev[0].refs.every((h: any) => h.kind !== 'asset'), '销售看不到源码登记');
  assert.ok(!JSON.stringify(seen[0].body).includes('内部位置XYZ'), '也不能发给模型');
  assert.ok(ev.at(-1).done);
});
test('Claude 接口：结构化输出和流式', async () => {
  await cfg('anthropic', base, 'fake-key');
  seen.length = 0;
  assert.equal((await ok('sale', 'POST', '/ai/intake', { raw: '客户说想把模型导出成 OBJ' })).title, '导出 OBJ');
  assert.equal(seen[0].body.output_config.format.type, 'json_schema');
  const ev = await sse('sale', '/ai/ask', { question: 'OBJ', history: [] });
  assert.equal(ev.filter((e) => e.t).map((e) => e.t).join(''), '找到了');
  mode = '401';
  assert.match((await call('sale', 'POST', '/ai/intake', { raw: '客户说想把模型导出' })).body.error, /密钥无效/);
  mode = 'ok';
});
test('密钥加密保存、不回显，换地址不沿用', async () => {
  const { setting } = await import('../server/db.ts');
  assert.ok(!JSON.stringify(setting('ai', {})).includes('fake-key'));
  const s = await ok('admin', 'GET', '/admin/settings');
  assert.equal(s.ai.has_key, true);
  assert.ok(!JSON.stringify(s).includes('fake-key'));
  await cfg('anthropic', 'http://127.0.0.1:1');
  assert.equal((await ok('admin', 'GET', '/admin/settings')).ai.has_key, false);
});

test('AI 估工期：参考以往实际用时，依据不够就用默认 5 天', async () => {
  await cfg('openai', `${base}/v1`, 'sk-fake'); const t = await newTask('导出 OBJ 模型', 'dev1', 2); await ok('dev1', 'POST', `/tasks/${t}/start`); await ok('dev1', 'POST', `/tasks/${t}/submit`, { note: 'x' }); await ok('lead', 'POST', `/tasks/${t}/review`, { ok: true, note: '' });
  answer = { enough: true, days: 3.2, reason: '类似的导出用了 4 天' }; seen.length = 0; assert.deepEqual(await ok('dev1', 'POST', '/ai/estimate', { title: '导出 FBX 模型', acceptance: ['能打开'] }), { days: 3, reason: '类似的导出用了 4 天' }); assert.ok(seen.some((s) => /导出 OBJ 模型：估 2 天，实际/.test(JSON.stringify(s.body))), '以往的实际用时要给到 AI');
  answer = { enough: false, days: 40, reason: '只有标题' }; const r = await ok('dev1', 'POST', '/ai/estimate', { title: '优化一下' }); assert.equal(r.days, 5); assert.match(r.reason, /依据不够，先按默认 5 天。只有标题/);
  const { id } = await ok('sale', 'POST', '/requests', { title: '导出模型' }); answer = { priority: 1, priority_reason: '', tasks: [{ title: '写导出', detail: '', acceptance: [], estimate_days: 2.3, estimate_note: '参考上次', assignee: '研发甲' }], reuse: [], risks: [] };
  const [b] = (await ok('lead', 'POST', '/ai/breakdown', { request_id: id })).tasks; assert.deepEqual([b.estimate_days, b.estimate_note, b.assignee_id], [2.5, '参考上次', ids.dev1]); answer = intake; await cfg('anthropic', 'http://127.0.0.1:1');
});

test('MCP：编程工具能按规则领任务、查资料、提交', async () => {
  const connect = async (who: string) => {
    const { token } = await ok(who, 'POST', '/me/tokens', { name: '测试' });
    const c = new Client({ name: 'test', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${listen}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    return { c, run: async (name: string, args: object = {}) => { const r: any = await c.callTool({ name, arguments: args as any }); return { err: !!r.isError, text: r.content[0].text as string }; } };
  };
  assert.equal((await fetch(`${listen}/mcp`, { method: 'POST', headers: { authorization: 'Bearer pm_wrong' } })).status, 401);
  const [t1, t2] = [await newTask('做导出器', 'dev1', 1, { acceptance: ['能打开', '有说明'] }), await newTask('第二件', 'dev1')];
  const { c, run } = await connect('dev1');
  const names = (await c.listTools()).tools.map((t) => t.name);
  assert.ok(names.includes('my_queue') && names.includes('save_asset'));
  assert.match((await run('my_queue')).text, /做导出器/);
  assert.equal((await run('start_task', { task_id: t2 })).err, false);
  assert.equal((await run('start_task', { task_id: t1 })).err, false, '可以同时做两件');
  assert.equal((await run('update_task', { task_id: t2, progress: 15, note: '也开始了' })).err, false);
  assert.match((await run('update_task', { task_id: t1, progress: 100, note: '好了' })).text, /提交/);
  assert.match((await run('update_task', { task_id: t1, progress: 40, note: '好了', done_index: [9] })).text, /没有第 9 条/);
  assert.match((await run('update_task', { task_id: t1, progress: 45, note: '写完解析部分', done_index: [0] })).text, /45%.*还有 1 条/);
  assert.match((await run('my_queue')).text, /"progress": "45%"/);
  const got = JSON.parse((await run('get_task', { task_id: t1 })).text);
  assert.deepEqual(got.acceptance.map((x: any) => x.done), [true, false]);
  assert.match((await run('search_knowledge', { query: 'OBJ 导出' })).text, /OBJ 导出方案/);
  assert.match((await run('save_doc', { title: '导出坑', category: 'pitfall', body: '坐标轴' })).text, /已保存/);
  assert.equal((await run('submit_task', { task_id: t1, result: '在 main 分支' })).err, false);
  const d = await ok('lead', 'GET', `/tasks/${t1}`);
  assert.equal(d.status, 'review');
  assert.deepEqual([d.comments[0].via, d.comments[0].progress, d.progress], ['ai', 45, 100]);
  const sale = await connect('sale');
  const saleNames = (await sale.c.listTools()).tools.map((t) => t.name);
  assert.ok(!saleNames.includes('get_asset') && !saleNames.includes('save_doc'));
  await c.close(); await sale.c.close();
  assert.ok(ids.dev1);
});
