/** 更新以后，已经连着的编程工具不用重连就能看到新工具。这里用官方客户端；真的 Claude Code 另外手动验证。 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { app, ok } from './helper.ts';

const base = await app.listen({ port: 0, host: '127.0.0.1' }), open: Client[] = [];
after(async () => { for (const c of open) await c.close(); await app.close(); });
const token = async (who: string) => (await ok(who, 'POST', '/me/tokens', { name: '测试' })).token as string;
/** change 用来改掉客户端带的会话编号，装成更新前就连着的。 */
async function connect(t: string, change: (id: string | null) => string | null = (x) => x) {
  let changed = 0, streams = 0; const c = new Client({ name: 'test', version: '1' }); c.setNotificationHandler(ToolListChangedNotificationSchema, () => { changed++; });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${t}` } }, fetch: (u, i) => { const h = new Headers(i?.headers), id = change(h.get('mcp-session-id')); if (id) h.set('mcp-session-id', id); else h.delete('mcp-session-id'); if (i?.method === 'GET') streams++; return fetch(u, { ...i, headers: h }); } }));
  open.push(c); return { c, n: () => changed, streams: () => streams };
}
const wait = async (f: () => boolean) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20)); return f(); }, call = (c: Client) => c.callTool({ name: 'my_queue', arguments: {} });
const old = (id: string | null) => id && `000000000000-${id.slice(13)}`;

test('清单没变时不打扰；声明了会通知', async () => {
  const { c, n, streams } = await connect(await token('dev1')); assert.equal(c.getServerCapabilities()?.tools?.listChanged, true); await c.listTools(); await call(c); await call(c); assert.ok(await wait(() => streams() === 1)); assert.equal(n(), 0);
});
test('没有编号的旧连接：下一次调用工具就收到通知，结果照常返回', async () => {
  const { c, n } = await connect(await token('dev1'), () => null), r: any = await call(c); assert.ok(await wait(() => n() > 0)); assert.ok(!r.isError); assert.ok(r.content[0].text.length > 0);
});
test('手里是旧清单：长连接一接上就通知；重新拉过以后不再通知', async () => {
  const { c, n } = await connect(await token('dev1'), old); assert.ok(await wait(() => n() === 1)); await call(c); assert.ok(await wait(() => n() === 2)); await c.listTools(); await call(c); await new Promise((r) => setTimeout(r, 100)); assert.equal(n(), 2);
});
test('权限变了，工具跟着变，也会通知', async () => {
  const t = await token('dev2'), { c, n } = await connect(t); assert.ok(!(await c.listTools()).tools.some((x) => x.name === 'decide_request')); const d = await ok('admin', 'GET', '/admin/users'), u = (d.users ?? d).find((x: any) => x.username === 'dev2'), { roles } = await ok('admin', 'GET', '/admin/roles'), lead = roles.find((r: any) => r.key === 'leader').id;
  await ok('admin', 'PATCH', `/admin/users/${u.id}`, { role_ids: [...u.role_ids, lead] }); await call(c); assert.ok(await wait(() => n() === 1)); assert.ok((await c.listTools()).tools.some((x) => x.name === 'decide_request')); await ok('admin', 'PATCH', `/admin/users/${u.id}`, { role_ids: u.role_ids });
});
test('直接发一条调用的小脚本，照旧收到普通 JSON', async () => {
  const r = await fetch(`${base}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${await token('dev1')}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'my_queue', arguments: {} } }) }); assert.match(r.headers.get('content-type')!, /application\/json/); assert.ok(((await r.json()) as any).result);
});
test('没有令牌打不开长连接，浏览器直接打开给一句提示', async () => {
  assert.equal((await fetch(`${base}/mcp`, { headers: { accept: 'text/event-stream' } })).status, 401); assert.equal((await fetch(`${base}/mcp`, { headers: { authorization: `Bearer ${await token('dev1')}` } })).status, 406);
});
