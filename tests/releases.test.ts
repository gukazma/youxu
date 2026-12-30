/** 软件版本：读清单、存档、对外页、查版本、通知和群机器人。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, ok } from './helper.ts';
import { beta, change, cn, cnBase, sprout, nimbus } from './manifest.ts';
import { compareVersion, lookup, message, type ReleaseView, type Verdict } from '../shared/releases.ts';

const releases = await import('../server/releases.ts');
const { all } = await import('../server/db.ts');

/* 假的外网：两份清单和企业微信。 */
const net = { cn: cn(), nimbus: nimbus(), etag: 1, down: false, wecom: 0 as number, sent: [] as string[], full: 0 };
const real = globalThis.fetch;
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = String(input);
  if (url.includes('qyapi.weixin.qq.com')) { if (!net.wecom) net.sent.push(JSON.parse(init.body).text.content); return Response.json({ errcode: net.wecom }); }
  if (!url.endsWith('/manifest.json')) return real(input, init);
  if (net.down) return new Response('', { status: 503 });
  const etag = `"${net.etag}"`;
  if (init.headers?.['if-none-match'] === etag) return new Response(null, { status: 304 });
  net.full++;
  return Response.json(url.includes('nimbus') ? net.nimbus : net.cn, { headers: { etag } });
}) as typeof fetch;
const sync = async (o: { cn?: object; nimbus?: object } = {}) => { if (o.cn || o.nimbus) { Object.assign(net, o); net.etag++; } await releases.syncAll(); };
const get = (brand: string, q = ''): Promise<ReleaseView> => ok('boss', 'GET', `/releases?brand=${brand}${q}`);
const notices = async (who = 'sale') => (await ok(who, 'GET', '/notices')).items.filter((n: any) => n.link.startsWith('/versions')).map((n: any) => n.title);
const hit = (v: Verdict) => ('hit' in v ? `${v.state} ${v.product.family} ${v.hit.semver}` : 'version' in v ? `${v.state} ${v.product.family}` : v.state);

test('同一个产品只列一次，转公测换名字的认成同一版', async () => {
  await sync();
  const v = await get('clearsky', '&alpha=1');
  assert.deepEqual(v.products.map((p) => p.name), ['晴空Studio', '看图Viewer', '画坊Toolbox', '库房Storage']);
  const [first, second] = v.products[0].releases;
  assert.deepEqual([first.name, first.semver, first.tier, first.date, first.editions, first.aka], ['青禾 1', '3.4.208', 'beta', '2026-12-28', ['STD', 'ULT'], ['Harvest R1', '初芽 1125', 'Sprout 1125']]);
  assert.equal(second.name, '初芽 1120'); assert.equal(v.products[0].releases.length, 2);
  // 旧“画坊”上架时间更晚，但不能当成最新。
  assert.deepEqual(v.products[2].releases.map((r) => r.semver), ['0.50.65', '0.47.0']);
  assert.deepEqual(await notices(), [], '第一次同步是建档，不通知');
});
test('默认不显示内测版，说明里没有测试要点和内部地址', async () => {
  const v = await get('clearsky'); assert.equal(v.products[0].releases.length, 1);
  assert.doesNotMatch(JSON.stringify(await get('clearsky', '&alpha=1')), /测试要点|192\.0\.2\.1/);
});
test('Nimbus 只有英文：缺英文的条目不显示，也不拿中文顶替', async () => {
  const en = await get('nimbus'), zh = await get('nimbus', '&lang=zh');
  assert.doesNotMatch(JSON.stringify(en), /\p{Script=Han}/u);
  assert.equal(en.products[0].releases[0].changes.length, 2); assert.equal(zh.products[0].releases[0].changes.length, 3);
  assert.equal(zh.products[0].releases[0].name, 'Harvest R1', '看中文对照时，名字也要和 Nimbus 软件里显示的一样');
  assert.ok((await get('nimbus', '&lang=zh')).products[0].releases[0].aka.includes('青禾 1'));
});
test('对外页：没公开时外人打不开，公开后不用登录，看不到内测版', async () => {
  assert.equal((await call(null, 'GET', '/public/releases/clearsky')).status, 404);
  assert.match((await call(null, 'GET', '/public/releases/nimbus')).body.error, /^This page/);
  assert.equal((await call('sale', 'GET', '/public/releases/clearsky')).body.public, false);
  assert.equal((await call('boss', 'PATCH', '/admin/releases', { brand: 'clearsky', public: true })).status, 403);
  await ok('admin', 'PATCH', '/admin/releases', { brand: 'clearsky', public: true });
  const r = await call(null, 'GET', '/public/releases/clearsky'); assert.equal(r.status, 200);
  assert.doesNotMatch(JSON.stringify(r.body), /内测才有的功能|初芽 1120|error/); assert.ok(r.body.products[0].releases[0].aka.includes('初芽 1125'));
  assert.equal((await call(null, 'GET', '/public/releases/nimbus')).status, 404, '晴空公开了，Nimbus 不能跟着公开');
  assert.equal((await call(null, 'GET', '/releases?brand=clearsky')).status, 401);
  assert.equal((await call(null, 'GET', '/public/releases/other')).status, 404);
});
test('客户怎么报版本都认得出来', async () => {
  const p = (await call(null, 'GET', '/public/releases/clearsky')).body.products, t = (await get('nimbus')).products;
  for (const q of ['青禾 1', '青禾1', '公测版 · 青禾 1', 'Harvest R1', 'harvest r1', '3.4.208', 'V3.4.208 STD', '3.4.208.13', '3.4.208:build20261224.d4e5f60718', '20261224160000', 'Clearsky_STD_20261224160000.7z', '初芽 1125', '1125']) assert.equal(hit(lookup(p, q, 'master')), 'latest master 3.4.208', q);
  assert.equal(hit(lookup(p, '看图 青禾 1', 'master')), 'latest viewer 0.21.0.3');
  assert.equal(hit(lookup(p, '青禾 1', 'toolbox')), 'latest toolbox 0.50.65');
  assert.equal(hit(lookup(p, '0.47.0', 'master')), 'old toolbox 0.47.0');
  assert.equal(hit(lookup(p, '3.4.150', 'master')), 'older master'); assert.equal(hit(lookup(p, '3.4.700', 'master')), 'newer master');
  assert.equal(hit(lookup(p, '0.50.10', 'master')), 'older toolbox', '看图也以 0 开头，不能认错');
  assert.equal(hit(lookup(p, '初芽 112', 'master')), 'alpha'); assert.equal(hit(lookup(p, '青禾 12', 'master')), 'none'); assert.equal(hit(lookup(p, '你好', 'master')), 'none');
  assert.equal(hit(lookup(t, 'Harvest R1')), 'latest nimbus 3.4.211'); assert.equal(hit(lookup(t, 'sprout1127')), 'latest nimbus 3.4.211');
  assert.equal(compareVersion('3.4.10', '3.4.9'), 1); assert.equal(compareVersion('青禾', '3.4.9'), null);
});
test('群机器人：地址要对，加密存，别人看不到', async () => {
  const url = 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=00000000-test-only-key-000000000000';
  for (const bad of ['http://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=00000000-test-only-key-000000000000', 'https://example.com/cgi-bin/webhook/send?key=00000000-test-only-key-000000000000', '']) assert.equal((await call('admin', 'POST', '/admin/robots', { name: 'x', url: bad, brands: ['nimbus'] })).status, 400, bad);
  assert.equal((await call('dev1', 'POST', '/admin/robots', { name: 'x', url, brands: ['nimbus'] })).status, 403);
  const { id } = await ok('admin', 'POST', '/admin/robots', { name: '晴空交付群', url, brands: ['clearsky'] });
  assert.doesNotMatch(JSON.stringify(await ok('admin', 'GET', '/admin/releases')) + JSON.stringify(all('SELECT * FROM robots')) + JSON.stringify(all('SELECT * FROM events')), /test-only-key/);
  await ok('admin', 'POST', `/admin/robots/${id}/test`); assert.match(net.sent.pop()!, /接通了/);
  net.wecom = 93000; const r = await call('admin', 'POST', `/admin/robots/${id}/test`); assert.equal(r.status, 502); assert.match(r.body.error, /不存在/); net.wecom = 0;
});
test('发内测版不打扰人；发公测版等一轮再合成一条通知', async () => {
  const list = [sprout(1140, '20261230090000', '3.4.620'), ...cnBase()];
  await sync({ cn: cn(list) }); await sync(); assert.deepEqual(await notices(), []);
  const next = [beta(2, '20261230150000', '20261230090000', '3.4.620'), ...list];
  await sync({ cn: cn(next) }); assert.deepEqual(await notices(), [], '同一次发版还有产品在陆续上架');
  await sync(); assert.deepEqual(await notices(), ['晴空发了新公测版：晴空Studio 青禾 2（3.4.620）等 2 个产品']);
  assert.equal(net.sent.length, 1, '说明一样的产品合成一条'); assert.match(net.sent[0], /^晴空Studio、库房Storage 公测版 青禾 2（3\.4\.620）已发布\n2026-12-30\n/); assert.match(net.sent[0], /完整说明：http.*\/v\/clearsky/);
  await sync(); await sync(); assert.equal((await notices()).length, 1); assert.equal(net.sent.length, 1);
  const p = (await call(null, 'GET', '/public/releases/clearsky')).body.products, v = lookup(p, '青禾 1', 'master');
  assert.equal(hit(v), 'old master 3.4.208'); assert.ok('missed' in v && v.missed.length === 1 && v.latest!.name === '青禾 2');
});
test('Nimbus 发版单独通知，不会发到只关心晴空的群', async () => {
  const sent = net.sent.length;
  await sync({ nimbus: nimbus([beta(2, '20261231100000', '20261231080000', '3.4.630'), beta(1, '20261228140730', '20261225124000', '3.4.211')]) }); await sync();
  assert.equal((await notices())[0], 'Nimbus 发了新公测版：Nimbus Studio Harvest R2（3.4.630）'); assert.equal(net.sent.length, sent);
});
test('清单没变就不重复下载；读不到或读成空的，存档不受影响', async () => {
  await sync(); const n = net.full; await sync(); assert.equal(net.full, n);
  const before = JSON.stringify((await get('clearsky', '&alpha=1')).products);
  net.down = true; await sync(); net.down = false;
  let v = await get('clearsky', '&alpha=1'); assert.match(v.error, /503/); assert.equal(JSON.stringify(v.products), before);
  await sync({ cn: { products: [] } }); v = await get('clearsky', '&alpha=1'); assert.ok(v.error); assert.equal(JSON.stringify(v.products), before);
});
test('清单里清掉的旧版还查得到；撤下的最新版不再算最新', async () => {
  // 青禾 2 撤下，旧的内测版被清掉。
  await sync({ cn: cn([beta(1, '20261228140700', '20261224160000', '3.4.208')]) });
  const v = await get('clearsky', '&alpha=1'); assert.equal(v.error, ''); assert.ok(v.products[0].releases.some((r) => r.name === '初芽 1120'));
  const p = (await call(null, 'GET', '/public/releases/clearsky')).body.products;
  assert.equal(hit(lookup(p, '青禾 2', 'master')), 'withdrawn master 3.4.620'); assert.equal(hit(lookup(p, '青禾 1', 'master')), 'latest master 3.4.208');
});
test('群里没发出去会再试，成功后不重复发', async () => {
  const sent = net.sent.length; net.wecom = 45009;
  await sync({ cn: cn([beta(3, '20270102100000', '20270102080000', '3.4.640'), beta(1, '20261228140700', '20261224160000', '3.4.208')]) }); await sync();
  assert.equal(net.sent.length, sent); assert.match((await ok('admin', 'GET', '/admin/releases')).robots[0].last_error, /45009/);
  net.wecom = 0; await sync(); await sync(); assert.equal(net.sent.length, sent + 1); assert.equal((await ok('admin', 'GET', '/admin/releases')).robots[0].last_error, '');
});
test('说明很长时，群消息不超过企业微信的 2048 字节', () => {
  const r: any = { tier: 'beta', codename: '青禾 1', semver: '3.4.208', build: '20261224160000', date: '2026-12-28', changes: Array.from({ length: 90 }, (_, i) => ({ type: i % 2 ? 'fix' : 'feature', text: `第 ${i} 条很长的更新说明，写的是用户能看到的变化。` })) };
  const text = message(['晴空Studio'], r, 'zh', { link: 'https://example.com/v/clearsky', launcher: '晴空启动器', max: 2048 });
  assert.ok(new TextEncoder().encode(text).length <= 2048); assert.match(text, /还有 \d+ 条/); assert.match(text, /完整说明/); assert.equal(message(['a'], r, 'zh', { launcher: 'x' }).match(/^· /gm)!.length, 90);
  assert.doesNotMatch(message(['Nimbus Studio'], { ...r, codename: 'Harvest R1', changes: [change('fix', '', 'x')].map((c) => ({ type: c.type, text: c.en! })) }, 'en', { launcher: 'Nimbus Hub' }), /\p{Script=Han}/u);
});
