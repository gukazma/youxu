/** 探索：谁都能看能发，方向由发起人维护；编程工具能发内容、传图和短视频。 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { app, call, DATA, ok } from './helper.ts';
import { PNG } from './samples.ts';

const base = await app.listen({ port: 0, host: '127.0.0.1' }), open: Client[] = [];
after(async () => { for (const c of open) await c.close(); await app.close(); });
async function connect(who: string) {
  const { token } = await ok(who, 'POST', '/me/tokens', { name: '测试' }), c = new Client({ name: 'test', version: '1' }); await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } })); open.push(c);
  return async (name: string, args: object = {}): Promise<{ err: boolean; text: string; json: any }> => { const r: any = await c.callTool({ name, arguments: args as any }), text = r.content[0].text; let json: any = null; try { json = JSON.parse(text); } catch { /* 不是 JSON */ } return { err: !!r.isError, text, json }; };
}
const send = async (url: string, ...files: [string, string, Uint8Array][]) => { const f = new FormData(); for (const [field, n, b] of files) f.append(field, new Blob([Buffer.from(b)]), n); const r = await fetch(url, { method: 'POST', body: f }); return { status: r.status, body: (await r.json()) as any }; };
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(4000, 7)]), notes = async (who: string) => (await ok(who, 'GET', '/notices')).items.map((x: any) => x.title as string);

test('开一个方向，大家往里发、点有意思、回复，参与的人收到通知', async () => {
  const { id } = await ok('dev1', 'POST', '/explore', { title: '语音输入', summary: '用说话代替打字', tags: ['视频', '视频', ' '] }); assert.match((await call('sale', 'POST', '/explore', { title: '语音输入' })).body.error, /已经有/);
  const p = await ok('sale', 'POST', `/explore/${id}/posts`, { kind: 'idea', title: '客户案例做成短片', body: '三十秒讲完一个项目' }); assert.ok((await notes('dev1')).some((t: string) => /销售甲 在「语音输入」分享了点子：客户案例/.test(t))); assert.ok(!(await notes('sup')).some((t: string) => /语音输入/.test(t)), '没参与的不打扰');
  await ok('sup', 'POST', `/explore/posts/${p.id}/like`, { on: true }); await ok('sup', 'POST', `/explore/posts/${p.id}/like`, { on: true }); await ok('dev1', 'POST', `/explore/posts/${p.id}/reply`, { body: '可以试' }); assert.ok((await notes('sale')).some((t: string) => /研发甲 回复了：客户案例/.test(t)));
  const d = await ok('sup', 'GET', `/explore/${id}`); assert.deepEqual([d.tags, d.members, d.posts, d.can_edit, d.joined], [['视频'], ['研发甲', '销售甲'], 1, false, false]); assert.deepEqual([d.feed[0].likes, d.feed[0].liked, d.feed[0].comments[0].body, d.feed[0].edited], [1, true, '可以试', false]);
  await ok('sup', 'POST', `/explore/${id}/join`, { on: true }); await ok('sup', 'POST', `/explore/${id}/join`, { on: false }); assert.equal((await call('dev1', 'POST', `/explore/${id}/join`, { on: false })).status, 409);
  assert.ok((await ok('sale2', 'GET', `/search?q=${encodeURIComponent('短片')}`)).some((h: any) => h.kind === 'explore' && h.id === id), '发的内容也搜得到');
});
test('方向由发起人改，分享由本人改；删掉的进回收站', async () => {
  const { id } = await ok('dev1', 'POST', '/explore', { title: '离线地图' }), p = (await ok('dev2', 'POST', `/explore/${id}/posts`, { kind: 'result', body: '第一关能玩了' })).id;
  assert.equal((await call('dev2', 'PATCH', `/explore/${id}`, { stage: 'result' })).status, 403); await ok('dev1', 'PATCH', `/explore/${id}`, { stage: 'result' }); await ok('lead', 'PATCH', `/explore/${id}`, { tags: ['游戏'] }); assert.equal((await call('dev1', 'PATCH', `/explore/${id}`, { stage: '乱写' })).status, 400);
  assert.equal((await call('dev1', 'PATCH', `/explore/posts/${p}`, { body: 'x' })).status, 403); await ok('dev2', 'PATCH', `/explore/posts/${p}`, { body: '前两关能玩了' }); assert.equal((await ok('dev1', 'GET', `/explore/${id}`)).feed[0].edited, true);
  assert.equal((await call('sale', 'DELETE', `/explore/posts/${p}`)).status, 403); await ok('dev1', 'DELETE', `/explore/posts/${p}`); assert.equal((await ok('dev1', 'GET', `/explore/${id}`)).feed.length, 0); assert.ok((await ok('admin', 'GET', '/explore/trash')).some((x: any) => x.what === 'posts' && x.id === p)); assert.equal((await call('dev2', 'POST', `/explore/posts/${p}/restore`)).status, 403); await ok('admin', 'POST', `/explore/posts/${p}/restore`);
  assert.equal((await call('dev2', 'DELETE', `/explore/${id}`)).status, 403); await ok('dev1', 'DELETE', `/explore/${id}`); assert.equal((await call('dev1', 'GET', `/explore/${id}`)).status, 404); assert.equal((await call('dev2', 'POST', `/explore/posts/${p}/like`, { on: true })).status, 404); assert.ok(!(await ok('dev1', 'GET', '/explore/feed')).some((x: any) => x.id === p)); await ok('admin', 'POST', `/explore/${id}/restore`); assert.equal((await ok('dev2', 'GET', `/explore/${id}`)).feed.length, 1);
});
test('编程工具自己找方向、传图和短视频、发成果', async () => {
  const dev = await connect('dev2'), made = await dev('create_exploration', { title: 'AI 配音', summary: '试各家的中文配音' }); assert.equal(made.err, false, made.text); const id = Number(made.text.match(/编号 (\d+)/)![1]);
  assert.ok((await dev('list_explorations', { query: '配音' })).json.explorations.some((e: any) => e.id === id && e.stage === '在试')); const pic = (await dev('upload_image', { data: PNG.toString('base64'), name: '对比.png' })).json.file_id;
  const link = (await dev('upload_video')).json; assert.match(link.command, /^curl .*-F "file=@/); const up = await send(link.upload_url, ['file', '样片.mp4', MP4], ['thumb', '封面.png', PNG]); assert.equal(up.status, 200, JSON.stringify(up.body)); assert.equal((await send(link.upload_url, ['file', 'x.mp4', MP4])).status, 410); const vid = up.body.video.file_id;
  assert.equal((await call('sale', 'GET', `/files/${vid}/view`)).status, 403, '没发出去之前别人看不到'); const r = await dev('post_exploration', { exploration_id: id, kind: 'result', title: '听不出是机器', body: '试了三家，第二家最自然。', media: [{ file_id: vid, caption: '样片' }, { file_id: pic }] }); assert.equal(r.err, false, r.text);
  const d = await ok('sale', 'GET', `/explore/${id}`); assert.equal(d.feed[0].body, `试了三家，第二家最自然。\n\n![样片](/api/files/${vid}/view#video)\n![](/api/files/${pic}/view)`); assert.deepEqual([d.feed[0].via, d.cover], ['ai', { id: vid, video: true }]); assert.equal((await call('sale', 'GET', `/files/${vid}/view`)).status, 200);
  assert.equal((await dev('update_exploration', { exploration_id: id, stage: 'result' })).err, false); const other = await connect('sale'); assert.ok((await other('update_exploration', { exploration_id: id, stage: 'idea' })).err); assert.equal((await other('reply_exploration', { post_id: d.feed[0].id, body: '客户肯定喜欢' })).err, false); assert.match((await dev('get_exploration', { exploration_id: id })).text, /客户肯定喜欢/); assert.match((await dev('search_knowledge', { query: '中文配音哪家自然' })).text, /AI 配音/);
});
test('视频只收视频，数量有上限，不留垃圾文件', async () => {
  const dev = await connect('dev1'), url = async () => (await dev('upload_video')).json.upload_url as string, n = () => readdirSync(path.join(DATA, 'files')).length, before = n();
  assert.equal((await send(await url(), ['file', 'a.mp4', Buffer.from('not a video at all....')])).status, 415); assert.equal((await send(await url(), ['file', 'a.mp4', MP4], ['file', 'b.mp4', MP4])).status, 400); assert.equal((await send(await url(), ['file', 'a.mp4', MP4], ['thumb', 'c.png', Buffer.from('bad cover image..')])).status, 415); assert.equal(n(), before);
  for (let i = 0; i < 5; i++) assert.equal((await send(await url(), ['file', `${i}.mp4`, MP4])).status, 200); assert.match((await send(await url(), ['file', '6.mp4', MP4])).body.error, /5 个视频传了还没用/);
});
