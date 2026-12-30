/** 客户端在本机收集的内容：读得对，不该带走的都去掉。 */
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import * as c from '../desktop/collect.ts';
import { leaks } from '../shared/leaks.ts';

const LOG = `2026-01-02 07:44:49 info open C:\\Users\\zhangsan\\Desktop\\a.jpg token=abcdef123456
2026-01-02 14:40:17 error cannot read layer in app::Layers::GetBox(origin)
2026-01-02 14:41:30 error cannot read layer in app::Layers::GetBox(origin)
2026-01-02 14:42:00 fatal RenderCore.cpp:812 out of memory, E5002, job \\\\192.0.2.9\\Job on 192.168.0.20:8080
`;

test('日志：报错合并计数，给 AI 的不含源码位置、用户名和内网地址', async () => {
  const e = c.errors(LOG), all = e.join('\n');
  assert.equal(e.length, 2); assert.match(all, /14:41:30 .*cannot read layer.*出现 2 次/); assert.match(all, /out of memory, E5002/); assert.deepEqual(leaks(all), []);
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'yx-')), 'app.log'); writeFileSync(file, LOG); const r = await c.log([file, 'Z:\\none.log']);
  assert.match(r.fact.text, /^app\.log/); const text = new TextDecoder().decode(r.files[0].data);
  assert.doesNotMatch(text, /zhangsan|abcdef123456/); assert.match(text, /GetBox/, '完整日志给研发看，源码位置要留着');
  assert.match((await c.log(['Z:\\none.log'])).fact.text, /没有找到软件日志/); assert.match((await c.log([])).fact.text, /还没有设置/);
});
test('显卡信息按驱动给的读', () => assert.deepEqual(c.parseSmi('NVIDIA GeForce RTX 4090, 566.36, 24564\r\n'), ['NVIDIA GeForce RTX 4090，显存 24 GB，驱动 566.36']));
test('真的在这台电脑上读一遍，不报错', async () => { const f = await c.pc(); assert.match(f.text, /内存：\d/); assert.match(f.text, /处理器：/); assert.match((await c.software()).text, /还没有设置/); });
