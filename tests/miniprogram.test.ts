/** 小程序外壳的跳转和分享。真机效果要在微信里看，这里只查逻辑和配置。 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

const dir = path.join(import.meta.dirname, '../miniprogram'), read = (f: string) => readFileSync(path.join(dir, f), 'utf8'), HOME = read('pages/index/index.js').match(/HOME = '([^']+)'/)![1];
let page: any; vm.runInNewContext(read('pages/index/index.js'), { Page: (o: any) => { page = o; }, encodeURIComponent, decodeURIComponent });
const open = (query: object) => { const p = { ...page, data: { ...page.data }, setData(o: object, done?: () => void) { Object.assign(this.data, o); done?.(); } }; p.onLoad(query); return p; };

test('打开首页，分享的链接回到同一页', () => {
  assert.equal(open({}).data.src, `${HOME}/`);
  const card = page.onShareAppMessage({ webViewUrl: `${HOME}/request/12?tab=a` });
  assert.equal(open({ path: card.path.split('path=')[1] }).data.src, `${HOME}/request/12?tab=a`);
});
test('分享卡片不能带去别的网站', () => {
  for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', '@evil.example']) assert.equal(open({ path: encodeURIComponent(bad) }).data.src, `${HOME}/`);
  assert.match(page.onShareAppMessage({ webViewUrl: 'https://evil.example/x' }).path, /path=%2F$/);
});
test('打不开时能重试', () => {
  const p = open({}); p.onError(); assert.equal(p.data.failed, true);
  p.retry(); assert.deepEqual([p.data.failed, p.data.src], [false, `${HOME}/`]);
});
test('配置文件齐全', () => {
  const app = JSON.parse(read('app.json'));
  for (const f of app.pages) for (const ext of ['js', 'json', 'wxml', 'wxss']) assert.ok(existsSync(path.join(dir, `${f}.${ext}`)), `${f}.${ext}`);
  for (const f of ['project.config.json', app.sitemapLocation]) JSON.parse(read(f));
});
