/** 局域网直传：两端真的连起来传，冒充的、改过的、想写到别处的都要拦下。 */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { expand, Lan, newKey, safePath, type Device } from '../desktop/lan.ts';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'yx-lan-')), keys = { a: newKey(), b: newKey(), x: newKey() }, devices: Device[] = [{ id: 'dev-a', user_id: 1, name: '甲', pub: keys.a.pub }, { id: 'dev-b', user_id: 2, name: '乙', pub: keys.b.pub }];
const open: Lan[] = [];
async function make(id: string, priv: string, list = devices) { const dir = tmp(), l = new Lan({ id, priv, devices: () => list, dir: () => dir, port: 0, quiet: true }); await l.start(); open.push(l); return Object.assign(l, { dir }); }
test.after(() => { for (const l of open) l.stop(); });
const a = await make('dev-a', keys.a.priv), b = await make('dev-b', keys.b.priv); a.meet('dev-b', '127.0.0.1', b.port); b.meet('dev-a', '127.0.0.1', a.port);
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex');

test('消息直接到对方电脑，知道是谁发的', async () => { const got = once(b, 'message'); await a.text('dev-b', '图纸在共享盘'); const [from, text] = await got; assert.equal(from.name, '甲'); assert.equal(text, '图纸在共享盘'); });
test('文件和文件夹：同意才收，内容一模一样，重名不覆盖', async () => {
  const src = tmp(); writeFileSync(path.join(src, '大文件.bin'), randomBytes(9_000_001)); writeFileSync(path.join(src, '空.txt'), ''); mkdirSync(path.join(src, '标书/图'), { recursive: true }); writeFileSync(path.join(src, '标书/正文.docx'), 'abc'); writeFileSync(path.join(src, '标书/图/1.png'), randomBytes(1000));
  for (const round of [1, 2]) {
    const offer = once(b, 'offer'), end = once(a, 'done'), got = once(b, 'done'); await a.send('dev-b', [path.join(src, '大文件.bin'), path.join(src, '空.txt'), path.join(src, '标书')]); const [o] = await offer; assert.equal(o.entries.length, 4); assert.equal(o.from.name, '甲'); assert.equal(readdirSync(b.dir).length, round === 1 ? 0 : 3, '没点头之前一个字节都不写'); b.answer(o.id, true);
    assert.equal((await end)[0].ok, true); assert.equal((await got)[0].ok, true);
  }
  assert.deepEqual(readdirSync(b.dir).sort(), ['大文件.bin', '大文件 (2).bin', '标书', '标书 (2)', '空.txt', '空 (2).txt'].sort()); assert.equal(sha(path.join(b.dir, '大文件.bin')), sha(path.join(src, '大文件.bin'))); assert.equal(sha(path.join(b.dir, '标书 (2)/图/1.png')), sha(path.join(src, '标书/图/1.png')));
});
test('对方不收，就不发', async () => { const f = path.join(tmp(), 'x.txt'); writeFileSync(f, 'x'); const offer = once(b, 'offer'), end = once(a, 'done'), n = readdirSync(b.dir).length; await a.send('dev-b', [f]); b.answer((await offer)[0].id, false); assert.match((await end)[0].error, /没有接收/); assert.equal(readdirSync(b.dir).length, n); });
test('传到一半断开：两边都知道，不留半截文件', async () => {
  const f = path.join(tmp(), '断.bin'); writeFileSync(f, randomBytes(60_000_000)); const offer = once(b, 'offer'), got = once(b, 'done'), end = once(a, 'done'), id = await a.send('dev-b', [f]); b.answer((await offer)[0].id, true); await once(b, 'progress'); a.cancel(id); assert.equal((await end)[0].ok, false); assert.equal((await got)[0].ok, false); assert.ok(!readdirSync(b.dir).some((x) => /断|part/.test(x)));
});
test('冒充同事发不进来；冒充同事也骗不到文件', async () => {
  const fake = await make('dev-a', keys.x.priv); fake.meet('dev-b', '127.0.0.1', b.port); const refused = once(b, 'refused'); await assert.rejects(fake.text('dev-b', '我是甲'), /身份/); assert.match((await refused)[0], /身份/);
  const trap = await make('dev-b', keys.x.priv); let leaked = false; trap.on('message', () => { leaked = true; }); trap.on('offer', () => { leaked = true; }); a.meet('dev-b', '127.0.0.1', trap.port); await assert.rejects(a.text('dev-b', '机密'), /身份/); assert.equal(leaked, false); a.meet('dev-b', '127.0.0.1', b.port);
  const stranger = await make('dev-z', keys.x.priv, [...devices, { id: 'dev-z', user_id: 9, name: '外人', pub: keys.x.pub }]); stranger.meet('dev-b', '127.0.0.1', b.port); await assert.rejects(stranger.text('dev-b', '你好')); assert.equal(b.meet('dev-z', '127.0.0.1', 1), false, '没登记的设备不出现在名单里');
});
test('线路上看不到内容，中途改一个字节就作废', async () => {
  const seen: Buffer[] = []; let flip = false, n = 0;
  const mid = net.createServer((c) => { const s = net.connect(b.port, '127.0.0.1'); c.on('error', () => {}); s.on('error', () => {}); c.on('data', (d) => { seen.push(d); n += d.length; if (flip && n > 700) { d = Buffer.from(d); d[d.length - 20] ^= 1; } s.write(d); }); s.on('data', (d) => c.write(d)); c.on('close', () => s.destroy()); s.on('close', () => c.destroy()); }); await new Promise<void>((r) => mid.listen(0, '127.0.0.1', r)); a.meet('dev-b', '127.0.0.1', (mid.address() as net.AddressInfo).port);
  const got = once(b, 'message'); await a.text('dev-b', '报价八百六十八万 SECRET868'); await got; assert.ok(!Buffer.concat(seen).includes('SECRET868'));
  flip = true; n = 0; let arrived = false; b.once('message', () => { arrived = true; }); await assert.rejects(a.text('dev-b', 'x'.repeat(3000))); assert.equal(arrived, false); b.removeAllListeners('message'); mid.close(); a.meet('dev-b', '127.0.0.1', b.port);
});
test('文件名里想跳出文件夹的，都收拾干净', async () => {
  for (const [x, y] of [['../../Windows/evil.dll', 'Windows/evil.dll'], ['C:\\Users\\a.txt', 'C_/Users/a.txt'], ['..', '未命名'], ['a/../b.txt', 'a/b.txt'], ['CON.txt', '_CON.txt'], ['x. ', 'x'], ['正常 文件(1).pdf', '正常 文件(1).pdf']]) assert.equal(safePath(x), path.join(...y.split('/')), x);
  assert.deepEqual(await expand([tmp()]), []); assert.ok(!existsSync(path.join(b.dir, '..', 'evil.dll')));
});
