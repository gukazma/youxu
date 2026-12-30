/** 把打好的发布包真的跑起来走一遍：能启动、版本对、能建管理员、能存数据、网页和 MCP 都通。数据用临时文件夹。 */
import { tr, UI } from './i18n.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { docx, pdf, PNG, xlsx } from '../tests/samples.ts';

const root = path.resolve(import.meta.dirname, '..'), version: string = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const data = mkdtempSync(path.join(tmpdir(), 'youxu-smoke-')), dir = mkdtempSync(path.join(tmpdir(), 'youxu-app-')), port = 18000 + Math.floor(Math.random() * 2000), base = `http://127.0.0.1:${port}`;
// 搬到别处再跑，免得缺了什么却从旁边的 node_modules 里借到。
cpSync(path.join(root, 'release', `youxu-${version}`), dir, { recursive: true });
const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], { cwd: dir, env: { ...process.env, PM_DATA_DIR: data, PM_PORT: String(port), PM_HOST: '127.0.0.1', PM_TRUST_PROXY: '1', PM_MANIFEST_CLEARSKY: '', PM_MANIFEST_NIMBUS: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; p.stdout.on('data', (d) => (log += d)); p.stderr.on('data', (d) => (log += d));
try {
  for (let i = 0; ; i++) { try { const h: any = await (await fetch(`${base}/healthz`)).json(); assert.deepEqual(h, { ok: true, version }); break; } catch (e) { if (i > 60 || p.exitCode !== null) throw new Error(tr('没起来：{0}\n{1}', (e as Error).message, log)); await new Promise((r) => setTimeout(r, 250)); } }
  const html = await (await fetch(base)).text(), js = html.match(/\/assets\/index-[^"]+\.js/)![0];
  assert.equal((await fetch(base + js)).status, 200);
  assert.equal((await fetch(`${base}/projects`)).status, 200, tr('直接打开子页面也要能用'));
  // 给客户看的版本页：两个品牌各用各的标题和语言，不带“有序”，没公开时拿不到数据。
  for (const [p, lang, title] of [['clearsky', UI === 'zh' ? 'zh-CN' : 'en', tr('晴空软件 版本与更新')], ['nimbus', 'en', 'Nimbus Release Notes']]) {
    const r = await fetch(`${base}/v/${p}`), t = await r.text();
    assert.ok(t.includes(`<html lang="${lang}"`) && t.includes(`<title>${title}</title>`) && !t.includes(tr('有序')), p); assert.equal(r.headers.get('x-robots-tag'), 'noindex');
    assert.equal((await fetch(`${base}/api/public/releases/${p}`)).status, 404);
  }
  // 微信校验域名用的文件，要能在网站根目录原样打开。
  for (const f of readdirSync(path.join(root, 'web/public'))) assert.equal(await (await fetch(`${base}/${f}`)).text(), readFileSync(path.join(root, 'web/public', f), 'utf8'), f);
  const code = readFileSync(path.join(data, 'setup-code.txt'), 'utf8'), pw = `smoke-${Date.now()}`;
  const post = (url: string, body: object, headers: Record<string, string> = {}) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const r = await post('/api/setup', { code, name: '冒烟', username: 'smoke', password: pw, team: '' }, { 'x-forwarded-proto': 'https' });
  assert.equal(r.status, 200); const cookie = r.headers.get('set-cookie')!; assert.match(cookie, /Secure/, tr('走 HTTPS 时 Cookie 要带 Secure'));
  const h = { cookie: cookie.split(';')[0] };
  assert.equal((await post('/api/projects', { name: '冒烟项目' }, h)).status, 200);
  assert.equal(((await (await fetch(`${base}/api/projects`, { headers: h })).json()) as any[])[0].name, '冒烟项目');
  // 附件：任何格式原样存取；在线预览要用的文件都在包里，类型也对（类型不对浏览器会拒绝加载）。
  const form = new FormData(); form.append('file', new Blob(['PK 冒烟']), '说明.docx');
  const [up] = (await (await fetch(`${base}/api/files?entity=draft`, { method: 'POST', headers: h, body: form })).json()) as any[];
  assert.equal(await (await fetch(`${base}/api/files/${up.id}`, { headers: h })).text(), 'PK 冒烟');
  const worker = readdirSync(path.join(dir, 'dist/assets')).find((f) => /^pdf\.worker.*\.mjs$/.test(f));
  assert.match((await fetch(`${base}/assets/${worker}`)).headers.get('content-type')!, /javascript/);
  for (const f of ['cmaps/GBK-EUC-H.bcmap', 'standard_fonts/LiberationSans-Regular.ttf', 'wasm/openjpeg.wasm']) assert.equal((await fetch(`${base}/assets/pdfjs/${f}`)).status, 200, f);
  const { token } = (await (await post('/api/me/tokens', { name: 'x' }, h)).json()) as any;
  const m = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' });
  assert.ok(((await m.json()) as any).result.tools.some((t: any) => t.name === 'list_projects'));
  // 编程工具读附件：解析程序和字符映射都在包里，Word、Excel、中文 PDF 都读得出来。
  for (const [name, data, want] of [['说明.docx', docx(), '# 导入图纸时程序崩溃'], ['数据.xlsx', xlsx(), '港区.dwg\t2.4'], ['手册.pdf', pdf('图纸导入说明'), '图纸导入说明']] as const) {
    const body = new FormData(); body.append('file', new Blob([new Uint8Array(data)]), name);
    const [f] = (await (await fetch(`${base}/api/files?entity=draft`, { method: 'POST', headers: h, body })).json()) as any[];
    const got: any = await (await post('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_attachment', arguments: { file_id: f.id } } }, { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' })).json();
    assert.ok(got.result.content[0].text.includes(want), `${name}：${got.result.content[0].text}`);
  }
  // 编程工具传图：在 HTTPS 代理后面，给的地址也要是 HTTPS 的，不然传不上来。
  const link: any = await (await post('/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'upload_image', arguments: {} } }, { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream', 'x-forwarded-proto': 'https' })).json(), to: string = JSON.parse(link.result.content[0].text).upload_url;
  assert.ok(to.startsWith(`https://127.0.0.1:${port}/api/upload/`), to); const pic = new FormData(); pic.append('file', new Blob([new Uint8Array(PNG)]), '对比.png');
  const sent = await fetch(to.replace('https:', 'http:'), { method: 'POST', body: pic }); assert.equal(sent.status, 200); assert.equal(((await sent.json()) as any).images[0].name, '对比.png');
  assert.ok(existsSync(path.join(data, 'pm.db')));
  console.log(tr('发布包 {0} 运行正常', version));
} finally {
  p.kill(); if (p.exitCode === null) await new Promise((ok) => { p.once('exit', ok); setTimeout(ok, 5000); });
  for (const d of [data, dir]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
