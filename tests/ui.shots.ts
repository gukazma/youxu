/**
 * 用真实浏览器把演示环境走一遍并截图。先运行 npm run demo -- --reset，再运行：
 *   node tests/ui.shots.ts [输出目录]
 * 会改动演示数据，不要对着正式环境跑。
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { chromium, type Page } from 'playwright-core';
import * as samples from './samples.ts';
import { latestOf, type ReleaseView } from '../shared/releases.ts';

const BASE = process.env.UI_BASE || 'http://127.0.0.1:8601', OUT = path.resolve(process.argv[2] || '.shots');
mkdirSync(OUT, { recursive: true });
const PW = readFileSync(path.join(import.meta.dirname, '../scripts/demo.ts'), 'utf8').match(/DEMO_PASSWORD = '([^']+)'/)![1];
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const problems: string[] = [];
const results: string[] = [];

async function open(user: string, opt: { width?: number; height?: number; dark?: boolean } = {}): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: opt.width ?? 1440, height: opt.height ?? 900 }, colorScheme: opt.dark ? 'dark' : 'light', locale: 'zh-CN' });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) problems.push(`${user} console: ${m.text().slice(0, 300)}`); });
  p.on('pageerror', (e) => problems.push(`${user} pageerror: ${e.message}`));
  p.on('response', (r) => { if (r.status() >= 500) problems.push(`${user} ${r.status()} ${r.url()}`); });
  await p.goto(BASE);
  if (user) { await p.getByLabel('用户名').fill(user); await p.getByLabel('密码').fill(PW); await p.getByRole('button', { name: '登录' }).click(); await p.getByRole('heading', { level: 1, name: new RegExp('好，') }).waitFor(); }
  return p;
}
const settle = async (p: Page) => { await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(250); };
async function shot(p: Page, name: string, url?: string, fullPage = false) {
  if (url) await p.goto(BASE + url);
  await settle(p);
  // 排期页本来就要左右滑动，其余页面的内容区不能比屏幕宽。
  const over = await p.evaluate(() => Math.max(...[document.documentElement, ...document.querySelectorAll('main')].map((e) => e.scrollWidth - e.clientWidth)));
  if (over > 1) problems.push(`${name} 页面横向溢出 ${over}px`);
  await p.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });
}
async function step(name: string, fn: () => Promise<unknown>) {
  try { await fn(); results.push(`通过 ${name}`); } catch (e) { results.push(`失败 ${name}：${(e as Error).message.split('\n').slice(0, 3).join(' ')}`); }
}

const only = process.env.ONLY?.split(',');
const flows: Record<string, () => Promise<void>> = {
  async look() {
    const a = await open(''); await shot(a, 'login');
    const boss = await open('zhoulan');
    await shot(boss, 'home-leader'); await shot(boss, 'queue', '/queue'); await shot(boss, 'requests', '/requests'); await shot(boss, 'projects', '/projects');
    const admin = await open('chenyu');
    for (const t of ['users', 'roles', 'rules', 'ai', 'backup', 'log']) await shot(admin, `admin-${t}`, `/admin?tab=${t}`);
  },
  async look2() {
    const dev = await open('xuning');
    await shot(dev, 'home-dev'); await shot(dev, 'kb', '/kb?tab=docs'); await shot(dev, 'assets', '/kb?tab=assets'); await shot(dev, 'doc', '/doc/1'); await shot(dev, 'me', '/me'); await shot(dev, 'project', '/project/1'); await shot(dev, 'ask', '/ask');
    const dark = await open('zhoulan', { dark: true });
    await shot(dark, 'dark-home'); await shot(dark, 'dark-queue', '/queue'); await shot(dark, 'dark-request', '/request/4');
    const m = await open('xuning', { width: 390, height: 844 });
    await shot(m, 'm-home'); await shot(m, 'm-queue', '/queue'); await shot(m, 'm-new', '/new'); await shot(m, 'm-kb', '/kb?tab=docs'); await shot(m, 'm-task', '/task/19');
  },
  /** 完整走一遍：销售提需求 → 负责人评审 → 拖动排序 → 领导批插队 → 研发开工提交 → 验证 → 验收。 */
  async work() {
    const sale = await open('fanglei'), lead = await open('linhao'), boss = await open('zhoulan'), dev = await open('xuning');
    const title = '导出时自动带上坐标系说明';
    let rid = '';
    await step('销售提需求，能看到以前做过的类似内容', async () => {
      await sale.getByRole('link', { name: '提需求' }).first().click();
      await sale.getByLabel('把原话贴进来').fill('客户说每次导出 FBX 都要问坐标系，能不能导出时自动写个说明文件');
      await sale.getByLabel('一句话说清要做什么').fill(title);
      await sale.getByLabel('怎样算做完').fill('导出目录里有说明文件\n写明坐标系和原点');
      await sale.getByText('FBX').first().waitFor();
      await shot(sale, 'new-request');
      await sale.getByRole('button', { name: '提交需求' }).click();
      await sale.waitForURL(/\/request\/\d+/); rid = sale.url().split('/').pop()!;
      await sale.getByRole('heading', { name: title }).waitFor();
    });
    await step('销售看不到源码登记，也进不了后台', async () => {
      await sale.goto(`${BASE}/kb?tab=assets`); await settle(sale);
      if (await sale.getByRole('tab', { name: /源码与交付物/ }).count()) throw new Error('销售看到了源码');
      await sale.goto(`${BASE}/admin`); await sale.waitForURL(`${BASE}/`);
    });
    await step('负责人拆成两件任务并排期', async () => {
      await lead.goto(`${BASE}/request/${rid}`);
      await lead.getByLabel('第 1 件任务').fill('写坐标系说明文件');
      await lead.getByLabel('派给').first().selectOption({ index: 1 });
      await lead.getByRole('button', { name: '再加一件' }).click();
      await lead.getByLabel('第 2 件任务').fill('导出界面加开关');
      await shot(lead, 'triage');
      await lead.getByRole('button', { name: '排期 2 件任务' }).click();
      await lead.getByRole('heading', { name: '开发进度' }).waitFor(); await lead.getByText(/还没开始/).waitFor(); await shot(lead, 'planned');
    });
    await step('把待分配的任务拖给徐宁', async () => {
      await lead.goto(`${BASE}/queue`); await settle(lead);
      const card = lead.getByLabel('待分配的队列').getByText('导出界面加开关'), target = lead.getByLabel('徐宁的队列').getByText('转换失败时给出看得懂的提示');
      const c = (await card.boundingBox())!, t = (await target.boundingBox())!;
      await lead.mouse.move(c.x + 20, c.y + 8); await lead.mouse.down(); await lead.mouse.move(c.x + 60, c.y + 20, { steps: 6 }); await lead.mouse.move(t.x + 30, t.y + 6, { steps: 18 }); await lead.waitForTimeout(200);
      await lead.screenshot({ path: path.join(OUT, 'dragging.png') });
      await lead.mouse.up(); await settle(lead);
      await lead.reload(); await settle(lead);
      if (!(await lead.getByLabel('徐宁的队列').getByText('导出界面加开关').count())) throw new Error('刷新后不在徐宁的队列里');
    });
    await step('研发可以同时做几件，工作台上每件一条进度', async () => {
      await dev.goto(`${BASE}/queue`); await settle(dev);
      await dev.getByLabel('徐宁的队列').getByText('转换失败时给出看得懂的提示').click();
      await dev.getByRole('button', { name: '开始做' }).click(); await dev.getByText('正在做', { exact: true }).first().waitFor();
      await dev.goto(BASE); for (const n of ['写 FBX 导出模块', '转换失败时给出看得懂的提示']) await dev.getByRole('progressbar', { name: `${n}的进度` }).first().waitFor();
      await shot(dev, 'home-many');
    });
    await step('领导看到影响并批准插队', async () => {
      await boss.goto(BASE); await settle(boss);
      await boss.getByText('插队申请').first().waitFor(); await boss.getByText(/他手上还有空位|提前到/).first().waitFor();
      await boss.getByRole('button', { name: '同意插队' }).click(); await boss.getByText('已同意插队').waitFor();
    });
    await step('研发接到插队任务，做完提交', async () => {
      await dev.goto(BASE); await dev.getByRole('link', { name: /演示电脑上打开园区模型闪退/ }).first().click();
      await dev.getByRole('button', { name: '开始做' }).click(); await dev.getByText('正在做', { exact: true }).first().waitFor();
      await shot(dev, 'dev-after-jump');
      await dev.getByRole('button', { name: '做完了' }).click(); await dev.getByLabel('做了什么，代码在哪里').fill('限制了分块数量，main 分支');
      await shot(dev, 'submit-dialog');
      await dev.getByRole('button', { name: '提交验证' }).click(); await dev.getByText('待验证', { exact: true }).first().waitFor();
    });
    await step('负责人验证通过', async () => {
      await lead.goto(`${BASE}/queue`); await lead.getByRole('link', { name: /演示电脑上打开园区模型闪退/ }).last().click();
      await lead.getByRole('button', { name: '验证通过' }).click(); await lead.getByText('已完成', { exact: true }).first().waitFor();
    });
    await step('提出人验收', async () => {
      const sup = await open('tangmin'); await sup.goto(`${BASE}/request/6`); await sup.getByRole('button', { name: '验收通过' }).click(); await sup.getByText('已完成', { exact: true }).first().waitFor();
    });
    await step('全局搜索', async () => {
      await dev.keyboard.press('Control+k'); await dev.keyboard.type('离线授权'); await dev.getByRole('link', { name: /离线授权文件的签发与校验/ }).waitFor(); await shot(dev, 'search'); await dev.keyboard.press('Enter'); await dev.waitForURL(/\/(doc|project)\//);
    });
  },
  async write() {
    const dev = await open('songyi'), lead = await open('linhao'), admin = await open('chenyu');
    await step('写文档，看历史版本', async () => {
      await dev.goto(`${BASE}/doc/new`); await dev.getByLabel('标题').fill('授权服务部署手册'); await dev.getByLabel('分类').selectOption('deploy'); await dev.getByLabel('项目').selectOption({ label: '离线授权服务' });
      await dev.getByLabel('正文').fill('## 安装\n\n1. 解压\n2. 运行 `install`\n\n| 端口 | 用途 |\n|---|---|\n| 9000 | 签发 |'); await dev.getByRole('button', { name: '保存' }).click(); await dev.waitForURL(/\/doc\/\d+/);
      await dev.getByRole('button', { name: '编辑' }).click(); await dev.getByLabel('正文').fill('第二版'); await dev.getByRole('button', { name: '保存' }).click(); await dev.getByRole('button', { name: /第 1 版/ }).click(); await dev.getByRole('cell', { name: '9000' }).waitFor(); await shot(dev, 'doc-version');
    });
    await step('登记源码，位置不对会当场指出', async () => {
      await dev.goto(`${BASE}/project/3`); await dev.getByRole('tab', { name: /源码/ }).click(); await dev.getByRole('button', { name: '登记源码或交付物' }).click();
      await dev.getByLabel('名称').fill('授权服务源码'); await dev.getByLabel('放在哪里').fill('D:\\不存在的文件夹\\license'); await shot(dev, 'asset-form'); await dev.getByRole('button', { name: '保存并检查' }).click();
      await dev.getByText('授权服务源码').click(); await dev.getByText(/这个路径不存在/).waitFor();
    });
    await step('资料不齐时归档要写原因', async () => {
      await lead.goto(`${BASE}/project/4`); await lead.getByRole('button', { name: '归档项目' }).click(); await lead.getByRole('dialog').waitFor(); if (!(await lead.getByRole('button', { name: '归档', exact: true }).isDisabled())) throw new Error('没写原因也能归档'); await shot(lead, 'archive');
    });
    await step('管理员新增双角色账号，首次登录要改密码', async () => {
      await admin.goto(`${BASE}/admin`); await admin.getByRole('button', { name: '新增账号' }).click();
      await admin.getByLabel('姓名').fill('新同事'); await admin.getByLabel('用户名').fill('newbie'); await admin.getByLabel('初始密码').fill(PW); await admin.getByRole('checkbox', { name: /^研发 / }).check(); await admin.getByRole('checkbox', { name: /^技术 / }).check();
      await shot(admin, 'user-form'); await admin.getByRole('button', { name: '保存' }).click(); await admin.getByRole('button', { name: /新同事/ }).waitFor();
      const ctx = await browser.newContext({ locale: 'zh-CN' }), p = await ctx.newPage(); await p.goto(BASE); await p.getByLabel('用户名').fill('newbie'); await p.getByLabel('密码').fill(PW); await p.getByRole('button', { name: '登录' }).click(); await p.getByText('先设一个新密码').waitFor();
    });
    await step('新建令牌并给出接入命令', async () => {
      await dev.goto(`${BASE}/me`); await dev.getByLabel('用在哪里').fill('测试电脑'); await dev.getByRole('button', { name: '新建' }).click(); await dev.getByText('只显示这一次').waitFor(); if (!(await dev.getByText(/claude mcp add .* youxu .*pm_/).count())) throw new Error('命令里没有令牌');
    });
  },
};
/** AI 界面：接一个本地假模型，只检查界面流程，不代表真实模型的回答质量。 */
flows.ai = async () => {
  const intake = { title: '支持导入图纸并测量', kind: 'feature', customer: '南屏设计院', detail: '## 背景\n\n客户有一批图纸。\n\n## 要做什么\n\n导入后能测距离。', acceptance: ['能打开 LAS 文件', '测距误差小于 5 厘米'], questions: ['单个文件最大多少？'], urgency: 'normal', urgency_reason: '', expected_date: '' };
  const plan = { priority: 1, priority_reason: '客户年前要用。', tasks: [{ title: '读取 DWG 图纸', detail: '先支持 1.2 到 1.4。', acceptance: ['能读出坐标和颜色'], estimate_days: 2, assignee: '徐宁' }, { title: '图纸测距', detail: '', acceptance: ['误差小于 5 厘米'], estimate_days: 1, assignee: '' }], reuse: ['大模型分块加载的做法：坐标处理可以直接用'], risks: ['文件太大时浏览器会卡'] };
  const fake = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c)).on('end', () => {
      const b = JSON.parse(raw);
      if (b.stream) { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const t of ['做过。', '**格式转换工具**里有现成的转换命令 [1]，', '源码登记在知识库。\n\n', '- 先减去坐标中心点\n- 贴图用 KTX2']) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`); res.end('data: [DONE]\n\n'); return; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(b.messages[0].content.includes('拆成') ? plan : intake) } }] }));
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  const admin = await open('chenyu'), sup = await open('tangmin'), lead = await open('linhao');
  await step('管理员配置 AI 并测试连接', async () => {
    await admin.goto(`${BASE}/admin?tab=ai`); await admin.getByRole('radio', { name: '其他兼容接口' }).click();
    await admin.getByLabel('接口地址').fill(`http://127.0.0.1:${(fake.address() as AddressInfo).port}/v1`); await admin.getByLabel('模型名').fill('fake'); await admin.getByRole('button', { name: '保存' }).click();
    await admin.getByText('已保存', { exact: true }).waitFor(); await settle(admin); await admin.getByRole('button', { name: '测试连接' }).click(); await admin.getByText(/连接正常/).waitFor();
  });
  let url = '';
  await step('AI 把原话整理成需求', async () => {
    await sup.goto(`${BASE}/new`); await sup.getByLabel('把原话贴进来').fill('南屏设计院说他们有一批图纸，想放进平台里量距离'); await sup.getByRole('button', { name: '让 AI 整理成需求' }).click();
    await sup.getByText('AI 觉得还要问清楚这些').waitFor(); if ((await sup.getByLabel('一句话说清要做什么').inputValue()) !== intake.title) throw new Error('标题没填进去');
    await shot(sup, 'ai-intake', undefined, true); await sup.getByRole('button', { name: '提交需求' }).click(); await sup.waitForURL(/\/request\/\d+/); url = sup.url();
  });
  await step('AI 拆任务并预选负责人', async () => {
    await lead.goto(url); await lead.getByRole('button', { name: '让 AI 拆任务' }).click(); await lead.getByText('可以复用').waitFor();
    if (!/徐宁/.test(await lead.getByLabel('派给').first().evaluate((e: HTMLSelectElement) => e.selectedOptions[0].text))) throw new Error('没预选徐宁'); await shot(lead, 'ai-plan');
  });
  await step('问 AI，回答带出处', async () => {
    await lead.goto(`${BASE}/ask`); await lead.getByLabel('问题').fill('大模型分块加载 以前做过吗？'); await lead.keyboard.press('Enter'); await lead.getByText('先减去坐标中心点').waitFor(); await lead.getByRole('link', { name: /\[1\]/ }).waitFor(); await shot(lead, 'ai-ask');
  });
  fake.close();
};
/** 图片和视频：插进正文、播放拖进度、全屏查看、项目封面。 */
flows.media = async () => {
  const dir = path.join(import.meta.dirname, '../scripts/demo-media'), dev = await open('hejia'), lead = await open('linhao');
  await step('文档里粘贴图片、插入视频，图文混排', async () => {
    await dev.goto(`${BASE}/doc/new`); await dev.getByLabel('标题').fill('楼层拆分的效果和做法'); const ta = dev.getByLabel('正文'); await ta.fill('先看效果：\n\n'); await ta.press('Control+End');
    // 模拟从剪贴板粘贴截图
    await ta.evaluate(async (el) => { const c = document.createElement('canvas'); c.width = 900; c.height = 500; const g = c.getContext('2d')!; g.fillStyle = '#dff0e9'; g.fillRect(0, 0, 900, 500); g.fillStyle = '#0e6b52'; g.fillRect(80, 80, 740, 340); const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!))); const d = new DataTransfer(); d.items.add(new File([b], 'image.png', { type: 'image/png' })); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
    await dev.waitForFunction(() => /!\[\]\(\/api\/files\/\d+\/view\)/.test((document.querySelector('textarea[aria-label="正文"]') as HTMLTextAreaElement).value));
    await dev.locator('input[type=file]').first().setInputFiles(path.join(dir, 'park-orbit.webm'));
    await dev.waitForFunction(() => /park-orbit\]\(\/api\/files\/\d+\/view#video\)/.test((document.querySelector('textarea[aria-label="正文"]') as HTMLTextAreaElement).value));
    await shot(dev, 'media-editor'); await dev.getByRole('button', { name: '保存' }).click(); await dev.waitForURL(/\/doc\/\d+/);
    const v = dev.locator('article video'); await v.waitFor();
    const r = await v.evaluate(async (el: HTMLVideoElement) => { el.muted = true; await el.play(); await new Promise((ok) => setTimeout(ok, 500)); const t = el.currentTime; el.currentTime = 5; await new Promise((ok) => el.addEventListener('seeked', ok, { once: true })); el.pause(); return { t, at: el.currentTime, w: el.videoWidth }; });
    if (!(r.t > 0 && r.at >= 4.9 && r.w === 1280)) throw new Error(`播放异常 ${JSON.stringify(r)}`);
    await shot(dev, 'media-doc', undefined, true);
  });
  await step('点图片全屏看', async () => {
    await dev.getByRole('button', { name: /放大查看/ }).click(); await dev.getByRole('dialog', { name: '查看图片和视频' }).waitFor(); await dev.keyboard.press('ArrowRight'); await dev.getByText('2 / 2').waitFor(); await dev.keyboard.press('Escape'); if (await dev.getByRole('dialog').count()) throw new Error('按 Esc 没关掉');
  });
  await step('项目展示区加图、写说明、换封面', async () => {
    await lead.goto(`${BASE}/project/3?tab=about`); await lead.getByText('放几张效果图').waitFor(); await lead.locator('input[type=file][accept]').first().setInputFiles([path.join(dir, 'harbor-near.webp'), path.join(dir, 'park-overview.webp')]);
    await lead.getByRole('button', { name: /查看park-overview/ }).click(); await lead.getByRole('button', { name: '写说明' }).click(); await lead.getByLabel('图片说明').fill('授权后的首页'); await lead.getByRole('button', { name: '保存', exact: true }).click(); await lead.getByRole('button', { name: '查看授权后的首页' }).click(); await lead.getByRole('button', { name: '设为封面' }).click(); await lead.getByText('已设为封面').waitFor(); await settle(lead);
    if (!/授权后的首页/.test((await lead.locator('main ul button[aria-label]').first().getAttribute('aria-label'))!)) throw new Error('封面没排到第一');
  });
  await step('知识库看图模式', async () => { await lead.goto(`${BASE}/kb?tab=docs`); await lead.getByRole('button', { name: '看图' }).click(); await shot(lead, 'kb-grid'); });
  await shot(lead, 'project-about', '/project/1', true); await lead.getByRole('button', { name: '播放环绕一圈看整个园区' }).click(); await lead.waitForTimeout(900); await shot(lead, 'lightbox'); await shot(lead, 'projects-cover', '/projects'); await lead.goto(`${BASE}/kb?tab=docs`); await lead.getByRole('button', { name: '列表' }).click(); await shot(lead, 'kb-list');
  const m = await open('hejia', { width: 390, height: 844 }); for (const [n, u] of [['m-project', '/project/1'], ['m-projects', '/projects'], ['m-doc', '/doc/1'], ['m-request', '/request/1'], ['m-me', '/me'], ['m-ask', '/ask'], ['m-requests', '/requests']]) await shot(m, n, u);
};
/** 不用鼠标也能调整顺序。 */
flows.keys = async () => {
  const lead = await open('linhao');
  await step('用键盘调整顺序', async () => {
    await lead.goto(`${BASE}/queue`); await settle(lead);
    const col = lead.getByLabel('宋毅的队列'), names = () => col.getByRole('link').allInnerTexts();
    // 正在做的那件不能挪，先补一件排队的，保证有两件能互换。
    await lead.request.post(`${BASE}/api/tasks`, { data: { title: '键盘测试任务', assignee_id: 6, estimate_days: 1 } }); await lead.reload(); await settle(lead);
    const before = await names(), last = col.getByRole('link').last();
    await last.focus(); await lead.keyboard.press('Space'); await lead.waitForTimeout(150); await lead.keyboard.press('ArrowUp'); await lead.waitForTimeout(250); await lead.keyboard.press('Space'); await settle(lead); await lead.reload(); await settle(lead);
    const after = await names(); if (after.join() === before.join()) throw new Error('顺序没变');
  });
};
/** 进度条：研发的 AI 通过 MCP 报进度，提需求的人开着的页面自己会变。 */
flows.progress = async () => {
  const dev = await open('xuning'), sup = await open('tangmin'), lead = await open('linhao');
  const bar = (p: Page, name: string) => p.getByRole('progressbar', { name, exact: true }).first().getAttribute('aria-valuenow');
  const { token } = await (await dev.request.post(`${BASE}/api/me/tokens`, { data: { name: '进度测试' } })).json();
  const mcp = new Client({ name: 'ui-test', version: '1' }); await mcp.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const task = JSON.parse(((await mcp.callTool({ name: 'my_queue', arguments: {} })) as any).content[0].text)[0];
  await step('提出人在工作台和需求页看到进度', async () => {
    await shot(sup, 'progress-home', '/'); await sup.getByText(/开发 \d+%/).first().waitFor();
    await sup.goto(`${BASE}/request/1`); await sup.getByRole('heading', { name: '进度动态' }).waitFor(); if ((await bar(sup, `${task.title}的进度`)) !== '65') throw new Error('任务进度不对');
    await shot(sup, 'progress-request', undefined, true);
  });
  await step('AI 报进度后，提出人的页面不刷新也会更新', async () => {
    const before = Number(await bar(sup, '总进度'));
    const r: any = await mcp.callTool({ name: 'update_task', arguments: { task_id: task.id, progress: 90, note: '200 个分块一次导完，用了 4 分钟。接下来写使用说明。' } }); if (r.isError) throw new Error(r.content[0].text);
    await sup.getByText('200 个分块一次导完，用了 4 分钟。接下来写使用说明。').waitFor({ timeout: 25_000 }); if (!(Number(await bar(sup, '总进度')) > before)) throw new Error('总进度没变');
  });
  await step('研发在网页上也能更新进度', async () => {
    await dev.goto(`${BASE}/task/${task.id}`); await dev.getByRole('button', { name: '更新进度' }).click(); await dev.getByRole('slider').fill('93'); await dev.getByLabel('刚做完什么，接下来做什么').fill('说明写好一半了'); await shot(dev, 'progress-dialog');
    await dev.getByRole('button', { name: '更新', exact: true }).click(); await dev.getByText('进度已更新').waitFor(); await settle(dev); if ((await bar(dev, '进度')) !== '93') throw new Error('没更新'); await shot(dev, 'progress-task'); await shot(dev, 'progress-dev-home', '/');
  });
  await shot(lead, 'progress-projects', '/projects'); await shot(lead, 'progress-project', '/project/2?tab=tasks'); await shot(lead, 'progress-project-req', '/project/1?tab=requests'); await shot(lead, 'progress-requests', '/requests?tab=run'); await shot(lead, 'progress-queue', '/queue'); await shot(lead, 'progress-lead-home', '/');
  await shot(await open('chenyu'), 'progress-ai-default', '/admin?tab=ai');
  const m = await open('tangmin', { width: 390, height: 844 }), dark = await open('tangmin', { dark: true });
  await shot(m, 'm-progress-request', '/request/2', true); await shot(m, 'm-progress-home', '/'); await shot(m, 'm-progress-requests', '/requests?tab=run'); await shot(m, 'm-progress-project', '/project/2?tab=tasks'); await shot(dark, 'dark-progress-request', '/request/2');
  await mcp.close();
};
/** 附件：各种格式上传、在线预览，电脑和手机都看一遍。 */
flows.attach = async () => {
  const { zipSync, strToU8 } = await import('fflate'), dir = mkdtempSync(path.join(tmpdir(), 'pm-attach-')), put = (n: string, b: Uint8Array | string) => { const f = path.join(dir, n); writeFileSync(f, b); return f; };
  const docx = put('需求说明.docx', samples.docx()), xlsx = put('测试数据.xlsx', samples.xlsx());
  const maker = await (await browser.newContext()).newPage(); await maker.setContent('<h1 style="font-family:Microsoft YaHei">图纸导入说明</h1><p style="font-family:Microsoft YaHei">第一步，选择文件。</p><div style="page-break-before:always">第二页</div>'); const pdf = put('操作说明.pdf', await maker.pdf({ format: 'A4' })); await maker.context().close();
  const md = put('复现步骤.md', '# 复现步骤\n\n1. 打开程序\n2. 导入 `港区.dwg`\n\n| 次数 | 结果 |\n|---|---|\n| 3 | 都崩溃 |'), log = put('崩溃日志.txt', Buffer.from([0xb2, 0xe2, 0xca, 0xd4, 0x20, 0x4f, 0x4f, 0x4d])), zip = put('现场文件.zip', zipSync({ 'a.txt': strToU8('x') }));
  const sale = await open('fanglei'); let url = '';
  const close = async (p: Page) => { await p.getByRole('dialog').getByRole('button', { name: '关闭' }).click(); };
  await step('提一个缺陷，带上六种附件', async () => {
    await sale.goto(`${BASE}/new`); await sale.getByLabel('一句话说清要做什么').fill('导入图纸时崩溃'); await sale.getByLabel('类型').selectOption('bug');
    await sale.getByLabel('选择附件').setInputFiles([docx, xlsx, pdf, md, log, zip]); await sale.getByRole('button', { name: '移除 现场文件.zip' }).waitFor(); await sale.getByText('选择文件').scrollIntoViewIfNeeded(); await shot(sale, 'attach-form');
    await sale.getByRole('button', { name: '提交需求' }).click(); await sale.waitForURL(/\/request\/\d+/); url = sale.url(); for (const n of ['需求说明.docx', '测试数据.xlsx', '操作说明.pdf', '复现步骤.md', '崩溃日志.txt']) await sale.getByRole('button', { name: n, exact: true }).waitFor();
    await sale.getByRole('link', { name: '现场文件.zip', exact: true }).waitFor(); await sale.getByRole('heading', { name: '附件' }).scrollIntoViewIfNeeded(); await shot(sale, 'attach-list');
  });
  await step('Word 在线看，恶意链接执行不了', async () => {
    await sale.getByRole('button', { name: '需求说明.docx', exact: true }).click(); const f = sale.frameLocator('dialog iframe'); await f.getByText('导入图纸时程序崩溃').waitFor(); await f.getByText('3.2.1').waitFor(); if ((await sale.locator('dialog iframe').getAttribute('sandbox')) !== '') throw new Error('没有沙箱');
    await shot(sale, 'attach-word'); await f.getByText('点我').click(); await sale.waitForTimeout(300); if ((await sale.title()) !== '有序') throw new Error('恶意链接执行了'); await close(sale);
  });
  await step('Excel、Markdown、GBK 文本在线看', async () => {
    await sale.getByRole('button', { name: '测试数据.xlsx', exact: true }).click(); await sale.getByRole('cell', { name: '港区.dwg' }).waitFor(); await shot(sale, 'attach-excel'); await sale.getByRole('tab', { name: '电脑配置' }).click(); await sale.getByRole('cell', { name: '集成显卡' }).waitFor(); await close(sale);
    await sale.getByRole('button', { name: '复现步骤.md', exact: true }).click(); await sale.getByRole('dialog').getByRole('heading', { name: '复现步骤' }).waitFor(); await sale.getByRole('cell', { name: '都崩溃' }).waitFor(); await close(sale);
    await sale.getByRole('button', { name: '崩溃日志.txt', exact: true }).click(); await sale.getByText('测试 OOM').waitFor(); await close(sale);
  });
  const inked = (p: Page) => p.locator('dialog canvas').first().evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, Math.round(c.height / 4)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] < 120) n++; return n; });
  await step('PDF 在线看，两页都画出来', async () => {
    await sale.getByRole('button', { name: '操作说明.pdf', exact: true }).click(); await sale.locator('dialog [data-ready="1"]').nth(1).waitFor(); if ((await inked(sale)) < 200) throw new Error('第一页是空白'); await shot(sale, 'attach-pdf'); await close(sale);
  });
  await step('留言里也能放文件，点开就看', async () => {
    const box = sale.getByLabel('留言', { exact: true }); await box.fill('补充一份：\n\n'); await box.press('Control+End'); await sale.locator('main input[type=file]').last().setInputFiles(md); await sale.waitForFunction(() => /\[复现步骤\.md\]\(\/api\/files\/\d+\)/.test((document.querySelector('textarea[aria-label="留言"]') as HTMLTextAreaElement).value));
    await sale.getByRole('button', { name: '发送' }).click(); await sale.locator('ol').getByRole('button', { name: '复现步骤.md' }).click(); await sale.getByRole('cell', { name: '都崩溃' }).waitFor(); await close(sale);
  });
  await step('手机上看 Word 和 PDF', async () => {
    const m = await open('zhoulan', { width: 390, height: 844 }); await m.goto(url); await m.getByRole('button', { name: '需求说明.docx', exact: true }).click(); await m.frameLocator('dialog iframe').getByText('导入图纸时程序崩溃').waitFor(); await shot(m, 'm-attach-word'); await close(m);
    await m.getByRole('button', { name: '操作说明.pdf', exact: true }).click(); await m.locator('dialog [data-ready="1"]').first().waitFor(); if ((await inked(m)) < 100) throw new Error('手机上是空白'); await shot(m, 'm-attach-pdf');
  });
  rmSync(dir, { recursive: true, force: true });
};
/** 软件版本：站内看、查版本、复制给客户、对外页公开和关闭。读的是线上真实清单，所以按接口给的内容来核对。 */
flows.versions = async () => {
  const boss = await open('zhoulan'), admin = await open('chenyu'), out = await open(''), han = /\p{Script=Han}/u;
  // 刚启动时清单可能还没读完，等一等。
  const data = async (b: string) => { for (let i = 0; ; i++) { const v = (await boss.evaluate(async (u) => (await fetch(u)).json(), `/api/releases?brand=${b}`)) as ReleaseView; if (v.products.length) return v; if (i > 80) throw new Error(`${b} 的清单读不到：${v.error}`); await boss.waitForTimeout(500); } };
  const cn = await data('clearsky'), tk = await data('nimbus'), a = latestOf(cn.products[0].releases)!, b = latestOf(tk.products[0].releases)!, main = (p: Page) => p.locator('main').last();
  await step('工作台能看到两个品牌的最新版本', async () => {
    await boss.reload(); await boss.getByRole('heading', { name: '软件最新版本' }).waitFor(); await boss.getByText(cn.products[0].name).first().waitFor(); await boss.getByText(tk.products[0].name).first().waitFor(); await boss.getByRole('heading', { name: '软件最新版本' }).scrollIntoViewIfNeeded(); await shot(boss, 'ver-home');
  });
  await step('换个叫法也查得到是同一版', async () => {
    await boss.getByRole('link', { name: '软件版本' }).first().click(); await boss.getByRole('heading', { level: 1, name: '软件版本' }).waitFor(); await shot(boss, 'ver-staff');
    for (const q of [a.semver, a.aka[0], a.build]) { await boss.getByLabel('你用的是哪一版？').fill(q); await boss.getByText(/已经是最新的/).waitFor(); }
    await boss.getByText(/说的是同一版/).waitFor(); await shot(boss, 'ver-staff-latest');
    await boss.getByLabel('你用的是哪一版？').fill('3.1.100'); await boss.getByText('3.1.100 是比较早的版本').waitFor(); await shot(boss, 'ver-staff-old');
  });
  await step('内测版要勾上才显示，而且不能复制给客户', async () => {
    const n = await main(boss).locator('ol > li').count(); await boss.getByLabel('也看内测版').check(); await boss.waitForFunction((k) => document.querySelectorAll('main ol > li').length > k, n); await shot(boss, 'ver-staff-alpha');
    if ((await boss.getByRole('button', { name: '复制给客户' }).count()) !== n) throw new Error('内测版也能复制给客户');
  });
  await step('Nimbus 可以看中文对照，发给客户的一定是英文', async () => {
    await boss.context().grantPermissions(['clipboard-read', 'clipboard-write']); await boss.getByRole('tab', { name: 'Nimbus' }).click(); await boss.getByRole('tab', { name: '英文原文' }).waitFor(); await boss.getByRole('heading', { name: '客户用的是哪一版？' }).waitFor(); await shot(boss, 'ver-nimbus-zh');
    // 列表里还有“复制给客户”按钮，只核对更新说明的正文。
    if (!han.test(await main(boss).locator('ol ul').first().innerText())) throw new Error('中文对照没有中文');
    await boss.getByRole('button', { name: '复制给客户' }).first().click(); await boss.getByText('已复制').waitFor(); const t = await boss.evaluate(() => navigator.clipboard.readText());
    if (han.test(t) || !t.includes(b.name)) throw new Error(`复制出来的不对：${t.slice(0, 80)}`);
    writeFileSync(path.join(OUT, 'copy-nimbus.txt'), t); await boss.getByRole('tab', { name: '英文原文' }).click(); await boss.waitForFunction(() => { const l = [...document.querySelectorAll<HTMLElement>('main ol ul')]; return l.length > 0 && l.every((u) => !/\p{Script=Han}/u.test(u.innerText)); }); await shot(boss, 'ver-nimbus-en');
    await boss.getByRole('tab', { name: '晴空' }).click(); await boss.getByText(cn.products[0].name).first().waitFor(); await boss.getByRole('button', { name: '复制给客户' }).first().click(); await boss.waitForTimeout(300); writeFileSync(path.join(OUT, 'copy-cn.txt'), await boss.evaluate(() => navigator.clipboard.readText()));
  });
  await step('没公开时外人打不开，管理员能先预览', async () => {
    await out.goto(`${BASE}/v/clearsky`); await out.getByText('这个页面还没有开放。').waitFor(); await out.goto(`${BASE}/v/nimbus`); await out.getByText('This page is not available yet.').waitFor();
    await admin.goto(`${BASE}/admin?tab=releases`); await admin.getByText('没有公开').first().waitFor(); await shot(admin, 'ver-admin');
    const p = await admin.context().newPage(); await p.goto(`${BASE}/v/clearsky`); await p.getByText(/^预览：/).waitFor(); await p.close();
  });
  await step('管理员公开两个页面，客户不登录就能查', async () => {
    for (let i = 0; i < 2; i++) { await admin.getByRole('button', { name: '对外公开' }).first().click(); if (!i) await shot(admin, 'ver-admin-confirm'); await admin.getByRole('dialog').getByRole('button', { name: '对外公开' }).click(); await admin.getByRole('dialog').waitFor({ state: 'detached' }); }
    await out.goto(`${BASE}/v/clearsky`); await out.getByLabel('你用的是哪一版？').waitFor(); await shot(out, 'pub-cn');
    await out.getByLabel('你用的是哪一版？').fill(a.name); await out.getByText(/已经是最新的/).waitFor(); await shot(out, 'pub-cn-latest'); await out.getByLabel('你用的是哪一版？').fill('3.1.100'); await out.getByText('3.1.100 是比较早的版本').waitFor(); await out.getByRole('button', { name: '看更新了什么' }).click(); await shot(out, 'pub-cn-old');
    if ((await out.locator('body').innerText()).includes('有序') || (await out.title()).includes('有序')) throw new Error('对外页提到了“有序”');
    if (/初芽|Sprout/.test(await out.locator('ol').innerText())) throw new Error('客户页的版本列表里出现了内测的叫法');
  });
  await step('Nimbus 对外页从标题到内容都没有中文', async () => {
    await out.goto(`${BASE}/v/nimbus`); await out.getByLabel('Which version do you have?').waitFor(); await shot(out, 'pub-nimbus');
    const all = async () => `${await out.title()}\n${await out.locator('body').innerText()}\n${await out.locator('input').getAttribute('placeholder')}`; let t = await all();
    for (const [q, w] of [[b.aka[0] ?? b.name, /is the latest/], ['3.1.100', /is an earlier version/], ['zzz', /No match/], ['Sprout 1', /preview build/]] as const) { await out.getByLabel('Which version do you have?').fill(q); await out.getByText(w).waitFor(); t += await out.locator('body').innerText(); }
    const bad = t.match(/.{0,12}\p{Script=Han}.{0,12}/u); if (bad || /Clearsky|Clearsky/i.test(t)) throw new Error(`Nimbus 页上有不该有的字：${bad?.[0] ?? 'Clearsky'}`);
    if ((await out.locator('html').getAttribute('lang')) !== 'en') throw new Error('语言标记不是英文');
  });
  await step('手机和深色', async () => {
    const m = await open('zhoulan', { width: 390, height: 844 }); await shot(m, 'm-ver', '/versions'); await shot(m, 'm-pub-cn', '/v/clearsky'); await m.getByLabel('你用的是哪一版？').fill(a.name); await m.getByText(/已经是最新的/).waitFor(); await shot(m, 'm-pub-answer'); await shot(m, 'm-pub-nimbus', '/v/nimbus'); await m.goto(`${BASE}/me`); await m.getByRole('link', { name: '软件版本' }).last().click(); await m.getByRole('heading', { level: 1, name: '软件版本' }).waitFor();
    const ma = await open('chenyu', { width: 390, height: 844 }); await shot(ma, 'm-ver-admin', '/admin?tab=releases');
    const d = await open('zhoulan', { dark: true }); await shot(d, 'dark-ver', '/versions'); await shot(d, 'dark-pub', '/v/clearsky');
  });
  await step('群机器人地址填错会说清楚', async () => {
    await admin.getByRole('button', { name: '添加' }).click(); await admin.getByLabel('群的名字').fill('交付群'); await admin.getByLabel('Webhook 地址').fill('https://example.com/abc'); await shot(admin, 'ver-robot'); await admin.getByRole('dialog').getByRole('button', { name: '添加' }).click(); await admin.getByText(/^地址不对。/).waitFor(); await admin.getByRole('dialog').getByRole('button', { name: '取消' }).click();
  });
  await step('关掉以后外面立刻打不开', async () => {
    for (let i = 0; i < 2; i++) { await admin.getByRole('button', { name: '关闭', exact: true }).first().click(); await admin.getByText('没有公开').nth(i).waitFor(); }
    await out.reload(); await out.getByText('This page is not available yet.').waitFor();
  });
};
/** 经验库和客户端下载页。 */
flows.lessons = async () => {
  const dev = await open('hejia'), sale = await open('fanglei');
  await step('知识库先看到经验，搜错误码能找到', async () => {
    await sale.getByRole('link', { name: '知识库' }).first().click(); await sale.getByRole('tab', { name: /^经验/ }).waitFor(); await shot(sale, 'lessons'); await sale.getByLabel('搜知识库').fill('错误 28'); await sale.getByRole('link', { name: /错误 28/ }).click();
    await sale.getByText('怎么解决', { exact: true }).waitFor(); await shot(sale, 'lesson'); await sale.getByRole('button', { name: '解决了' }).click(); await sale.getByText('1 次', { exact: true }).waitFor();
  });
  await step('研发记一条经验，公开部分写了源码会被拦下', async () => {
    await dev.goto(`${BASE}/lesson/new`); await dev.getByLabel('标题').fill('导出 FBX 后贴图丢失'); await dev.getByLabel('现象').fill('导出后模型是白的'); await dev.getByLabel('最快怎么解决').fill('改 FbxWriter.cpp:120'); await dev.getByLabel('技术备注').fill('改在 FbxWriter.cpp:120'); await dev.getByLabel('认出它的词').fill('FBX\n贴图丢失');
    await dev.getByRole('button', { name: '保存' }).click(); await dev.getByText(/要移到“技术备注”/).waitFor(); await shot(dev, 'lesson-new'); await dev.getByLabel('最快怎么解决').fill('导出时勾上“打包贴图”'); await dev.getByRole('button', { name: '保存' }).click(); await dev.getByRole('heading', { level: 1, name: '导出 FBX 后贴图丢失' }).waitFor(); await dev.getByRole('heading', { name: '技术备注' }).waitFor();
    await sale.goto(dev.url()); await sale.getByRole('heading', { level: 1, name: '导出 FBX 后贴图丢失' }).waitFor(); await settle(sale); if (await sale.getByText('FbxWriter').count()) throw new Error('销售看到了技术备注');
  });
  await step('网页上有客户端下载页', async () => { await sale.getByRole('link', { name: '下载客户端' }).click(); await sale.getByRole('heading', { level: 1, name: '客户端', exact: true }).waitFor(); await sale.getByText('添加到主屏幕').waitFor(); await shot(sale, 'client'); const m = await open('fanglei', { width: 390, height: 844 }); await shot(m, 'm-lessons', '/kb'); await shot(m, 'm-client', '/client'); });
};
/** 文档归档：存、控制谁能看、一句话找到。 */
flows.archive = async () => {
  const sup = await open('tangmin'), sale = await open('fanglei'), dev = await open('songyi');
  const add = async (p: Page, name: string, body: string, who?: string) => {
    await p.goto(`${BASE}/archive/new`); await p.locator('main input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(body) }); await p.getByRole('button', { name: `移除 ${name}` }).waitFor(); if ((await p.getByLabel('名字').inputValue()) !== name.replace(/\.\w+$/, '')) throw new Error('没有按文件名填名字');
    if (who) { await p.getByRole('radio', { name: '指定的人' }).click(); await p.getByLabel(who).check(); } await shot(p, `archive-new${who ? '-people' : ''}`); await p.getByRole('button', { name: '归档' }).click(); await p.getByRole('heading', { level: 1, name: name.replace(/\.\w+$/, '') }).waitFor();
  };
  await step('存标书，自动猜出分类', async () => { await add(sup, '东湾港务投标书.txt', '投标总价八百六十八万元，工期九十天，质保三年'); await sup.getByText(/^标书/).first().waitFor(); await shot(sup, 'archive-view'); });
  await step('只给一个人看，别人搜不到也打不开', async () => {
    await add(sup, '云栖合同底价.txt', '最低能接受七百万', '方磊'); const url = sup.url(); await sale.goto(url); await sale.getByRole('heading', { level: 1, name: '云栖合同底价' }).waitFor();
    await dev.goto(url); await dev.getByText('没有给你看的权限').waitFor(); await dev.goto(`${BASE}/archive`); await dev.getByText('东湾港务投标书').waitFor(); if (await dev.getByText('云栖合同底价').count()) throw new Error('不该看到'); await shot(dev, 'archive');
  });
  await step('记得内容不记得名字，也找得到', async () => { await dev.getByLabel('找文件').fill('质保三年'); await dev.getByRole('button', { name: '找', exact: true }).click(); await dev.getByText(/质保三年/).nth(1).waitFor(); await dev.getByRole('link', { name: /东湾港务投标书/ }).waitFor(); await shot(dev, 'archive-find'); });
  await step('手机上存和找', async () => { const m = await open('fanglei', { width: 390, height: 844 }); await m.getByRole('link', { name: '文档归档' }).click(); await m.getByText('云栖合同底价').waitFor(); await shot(m, 'm-archive'); await m.getByRole('button', { name: '更多' }).click(); await shot(m, 'm-more'); await m.getByRole('menuitem', { name: '知识库' }).click(); await m.getByRole('heading', { level: 1, name: '知识库' }).waitFor(); await shot(m, 'm-archive-new', '/archive/new'); });
};
/** 两个人开着页面聊。 */
flows.chat = async () => {
  const a = await open('hejia'), b = await open('linhao');
  await step('单聊：对方不刷新就看到，未读和已读都对', async () => {
    await a.getByRole('link', { name: '聊天' }).click(); await a.getByRole('button', { name: '发起聊天' }).click(); await a.getByRole('dialog').getByText('林昊').click(); await a.getByRole('button', { name: '开始聊天' }).click();
    await a.getByLabel('写消息').fill('T-1 我明天能做完，先看一眼？'); await a.keyboard.press('Enter'); await b.getByLabel('1 条未读').first().waitFor(); await a.getByText('未读', { exact: true }).waitFor();
    await b.getByRole('link', { name: /聊天/ }).first().click(); await b.getByRole('link', { name: /^何佳/ }).click(); await b.getByText('我明天能做完').last().waitFor(); await a.getByText('已读', { exact: true }).waitFor();
    await b.getByLabel('写消息').fill('好的'); await b.keyboard.press('Enter'); await a.getByRole('listitem').getByText('好的', { exact: true }).last().waitFor(); await a.getByLabel('消息', { exact: true }).getByRole('link', { name: 'T-1' }).waitFor();
  });
  await step('发文件和图片，对方能看', async () => {
    await a.getByLabel('选文件发送').setInputFiles([{ name: '说明.md', mimeType: 'text/markdown', buffer: Buffer.from('# 安装说明\n\n按步骤来') }, { name: '图.png', mimeType: 'image/png', buffer: readFileSync(path.join(import.meta.dirname, '../web/public/icon-192.png')) }]);
    await b.getByLabel('放大查看图.png').waitFor(); await b.getByLabel('消息', { exact: true }).getByRole('button', { name: /说明\.md/ }).click(); await b.getByRole('dialog').getByRole('heading', { name: '安装说明' }).waitFor(); await b.keyboard.press('Escape'); await shot(b, 'chat');
  });
  await step('建群、改名、撤回', async () => {
    await a.getByRole('button', { name: '发起聊天' }).click(); for (const n of ['林昊', '方磊']) await a.getByRole('dialog').getByText(n).click(); await a.getByLabel('群名').fill('云栖项目'); await a.getByRole('button', { name: '建群（3 人）' }).click(); await a.getByRole('button', { name: /云栖项目/ }).waitFor();
    await a.getByLabel('写消息').fill('发错了'); await a.keyboard.press('Enter'); const m = a.getByLabel('消息', { exact: true }).getByRole('listitem').filter({ hasText: '发错了' }); await m.hover(); await m.getByRole('button', { name: '撤回' }).click(); await a.getByText('你撤回了一条消息').waitFor();
    await a.getByRole('button', { name: '成员' }).click(); await shot(a, 'chat-group'); await b.getByRole('link', { name: /云栖项目/ }).click(); await b.getByText('何佳撤回了一条消息').last().waitFor();
  });
  await step('聊天里的话直接提成需求', async () => { await b.goto(`${BASE}/chat`); await b.getByRole('link', { name: /^何佳/ }).click(); const m = b.getByLabel('消息', { exact: true }).getByRole('listitem').filter({ hasText: '我明天能做完' }); await m.hover(); await m.getByRole('button', { name: '提成需求' }).click(); await b.getByRole('heading', { level: 1, name: '提需求' }).waitFor(); if (!(await b.getByLabel('把原话贴进来').inputValue()).includes('我明天能做完')) throw new Error('原话没带过来'); });
  await step('手机上聊天', async () => { const m = await open('linhao', { width: 390, height: 844 }); await shot(m, 'm-chat', '/chat'); await m.getByRole('link', { name: /^何佳/ }).click(); await m.getByLabel('写消息').waitFor(); await shot(m, 'm-chat-room'); const d = await open('hejia', { dark: true }); await d.goto(`${BASE}/chat`); await d.getByRole('link', { name: /^林昊/ }).click(); await shot(d, 'dark-chat'); });
};
/** 谁能看到什么：各人的排期页，和指定给谁看。 */
flows.scope = async () => {
  const dev = await open('xuning'), sale = await open('fanglei'), lead = await open('linhao');
  await step('研发只看到自己那一列，领导看到全部', async () => {
    await dev.goto(`${BASE}/queue`); await dev.getByLabel('徐宁的队列').waitFor(); await settle(dev); if (await dev.getByLabel(/何佳的队列|宋毅的队列|待分配的队列/).count()) throw new Error('看到了别人的排期'); await shot(dev, 'scope-dev');
    await lead.goto(`${BASE}/queue`); for (const n of ['徐宁', '何佳', '宋毅', '待分配']) await lead.getByLabel(`${n}的队列`).waitFor(); await shot(lead, 'scope-lead');
  });
  await step('销售的排期页只有跟自己有关的', async () => { await sale.goto(`${BASE}/queue`); await sale.getByRole('heading', { level: 1, name: '排期' }).waitFor(); await settle(sale); if (await sale.getByLabel(/的队列$/).count()) throw new Error('看到了研发的队列'); await shot(sale, 'scope-sale'); await shot(sale, 'scope-sale-projects', '/projects'); });
  await step('指定给一个人看，去掉就看不到', async () => {
    const url = `${BASE}/project/2`; await sale.goto(url); await settle(sale); const before = await sale.getByRole('heading', { level: 1, name: '模型格式转换工具' }).count(); await lead.goto(`${BASE}/project/3`); await sale.goto(`${BASE}/project/3`); await sale.getByText('没有给你看的权限').waitFor(); await shot(sale, 'scope-denied');
    await lead.getByRole('button', { name: '指定' }).click(); await lead.getByRole('dialog').getByText('方磊').click(); await shot(lead, 'scope-pick'); await lead.getByRole('dialog').getByRole('button', { name: '保存' }).click(); await lead.getByText('另外指定了').waitFor(); await shot(lead, 'scope-picked'); await sale.reload(); await sale.getByRole('heading', { level: 1, name: '离线授权服务' }).waitFor();
    await lead.getByRole('button', { name: '指定' }).click(); await lead.getByRole('dialog').getByText('方磊').click(); await lead.getByRole('dialog').getByRole('button', { name: '保存' }).click(); await lead.getByText('另外指定了').waitFor({ state: 'detached' }); await sale.reload(); await sale.getByText('没有给你看的权限').waitFor(); void before;
  });
  await step('手机上看得全', async () => { const m = await open('xuning', { width: 390, height: 844 }); await shot(m, 'm-scope', '/queue'); await m.goto(`${BASE}/task/19`); await m.getByRole('heading', { name: '谁能看' }).scrollIntoViewIfNeeded(); await shot(m, 'm-scope-task'); });
};
/** 待发版：标记、改计划、发布，提需求的人看到同样的说法。 */
flows.ship = async () => {
  const dev = await open('songyi'), sale = await open('fanglei'), lead = await open('linhao');
  await step('卡住的任务直接标成待发版，不再是红色', async () => {
    await dev.getByRole('link', { name: /^楼层数据接口|楼层数据接口/ }).first().click(); await dev.getByRole('heading', { level: 1, name: /楼层数据接口/ }).waitFor(); await dev.getByText('卡住了：').first().waitFor(); await dev.getByRole('button', { name: '已完成，待发版' }).click(); await dev.getByLabel('做了什么，代码在哪里').fill('图纸到了，接口写好了，代码在 main 分支。'); await shot(dev, 'ship-dialog'); await dev.getByRole('button', { name: '标成待发版' }).click();
    await dev.getByText('还没定随哪个版本').waitFor(); if (await dev.getByText('卡住了：', { exact: true }).count()) throw new Error('还显示卡住'); await shot(dev, 'ship-task'); await dev.goto(BASE); await dev.getByRole('heading', { name: /已完成，待发版/ }).waitFor(); await shot(dev, 'ship-home');
  });
  await step('提需求的人看到“已完成 · 待发版”，发布前后都对', async () => {
    await sale.getByText('已完成 · 待发版').first().waitFor(); await shot(sale, 'ship-sale'); await sale.goto(`${BASE}/requests?tab=run`); await sale.getByRole('link', { name: /导出时保留坐标系/ }).click(); await sale.getByText('都做完了，预计随 2.4 发布').waitFor(); await shot(sale, 'ship-request');
  });
  await step('在排期里一次标好几件已发布，通知只来一条', async () => {
    await lead.goto(`${BASE}/queue`); await lead.getByRole('heading', { name: /已完成，待发版/ }).scrollIntoViewIfNeeded(); await shot(lead, 'ship-queue'); await lead.getByRole('button', { name: '发布了' }).click(); await lead.getByLabel('随哪个版本发布的').fill('转换工具 2.4'); await lead.getByRole('checkbox', { name: /楼层数据接口/ }).uncheck(); await shot(lead, 'ship-release'); await lead.getByRole('button', { name: '已发布', exact: true }).click(); await lead.getByText('2 件都标成已发布了').waitFor();
    await sale.goto(BASE); await sale.getByRole('button', { name: /^通知/ }).click(); await sale.getByRole('button', { name: /已随 转换工具 2\.4 发布，请验收：导出时保留坐标系/ }).click(); await sale.getByRole('button', { name: '验收通过' }).waitFor(); await sale.getByText('已随 转换工具 2.4 发布').first().waitFor(); await shot(sale, 'ship-released');
  });
  await step('手机上看得全，发现没做完能退回', async () => {
    const m = await open('songyi', { width: 390, height: 844 }); await shot(m, 'm-ship'); await m.getByRole('link', { name: /楼层数据接口/ }).first().click(); await m.getByRole('button', { name: '还没做完' }).click(); await m.getByLabel('还差什么').fill('少了地下一层'); await m.getByRole('button', { name: '退回继续做' }).click(); await m.getByRole('button', { name: '接着做' }).waitFor(); await shot(m, 'm-ship-task');
  });
};
/** 探索：开方向、发图文、别人点赞回复，AI 发的能看出来。 */
flows.explore = async () => {
  const a = await open('songyi'), b = await open('fanglei');
  await step('开一个方向，发一条带图的成果', async () => {
    await a.getByRole('link', { name: '探索', exact: true }).first().click(); await a.getByRole('heading', { level: 1, name: '探索' }).waitFor(); await a.getByRole('link', { name: /^语音输入|语音输入/ }).first().waitFor(); await shot(a, 'explore');
    await a.getByRole('button', { name: '开一个方向' }).click(); await a.getByLabel('名字').fill('AI 配音'); await a.getByLabel('介绍', { exact: true }).fill('试试哪家的中文配音最自然。'); await a.getByLabel('标签').fill('配音、视频'); await shot(a, 'explore-new'); await a.getByRole('button', { name: '开始', exact: true }).click(); await a.getByRole('heading', { level: 1, name: /AI 配音/ }).waitFor();
    await a.getByRole('button', { name: /^分享进展/ }).click(); await a.getByRole('radio', { name: '实验成果' }).click(); await a.getByLabel('标题').fill('第二家最像真人'); const box = a.getByLabel('内容', { exact: true }); await box.fill('三家都念了同一段话。\n\n'); await box.press('Control+End'); await a.locator('main input[type=file]').first().setInputFiles(path.join(import.meta.dirname, '../scripts/demo-media/park-tiles.webp'));
    await a.waitForFunction(() => /\/api\/files\/\d+\/view\)/.test((document.querySelector('textarea[aria-label="内容"]') as HTMLTextAreaElement).value)); await a.getByRole('button', { name: '发布' }).click(); await a.getByRole('heading', { name: '第二家最像真人' }).waitFor(); await a.getByRole('button', { name: '放大查看park-tiles' }).waitFor(); await shot(a, 'explore-mine');
  });
  await step('别人点有意思、回复，发的人收到通知并能跳到那一条', async () => {
    await b.goto(`${BASE}/explore`); const card = b.getByRole('listitem').filter({ has: b.getByRole('heading', { name: '第二家最像真人' }) }); await card.getByRole('button', { name: /^有意思/ }).click(); await card.getByRole('button', { name: '有意思，1 人' }).waitFor(); await card.getByRole('button', { name: /^回复/ }).click(); await b.getByLabel('回复', { exact: true }).fill('能念客户的名字吗？'); await b.getByRole('button', { name: '发送' }).click(); await card.getByText('能念客户的名字吗？').last().waitFor();
    await a.goto(BASE); await a.getByRole('button', { name: /^通知/ }).click(); await a.getByRole('button', { name: /方磊 回复了：第二家最像真人/ }).click(); await a.getByText('能念客户的名字吗？').waitFor(); if (!/post=\d+/.test(a.url())) throw new Error('没跳到那一条');
  });
  await step('只能改删自己的，删掉要确认', async () => {
    await b.goto(a.url().replace(/\?.*/, '')); await b.getByRole('heading', { name: '第二家最像真人' }).waitFor(); if (await b.getByRole('button', { name: '删除这条' }).count()) throw new Error('别人能删'); if (await b.getByRole('button', { name: '编辑', exact: true }).count()) throw new Error('别人能改方向');
    await b.getByRole('button', { name: '我也参与' }).click(); await b.getByRole('button', { name: '退出', exact: true }).waitFor(); await a.getByRole('button', { name: '修改这条' }).click(); await a.getByLabel('标题').fill('第二家最自然'); await a.getByRole('button', { name: '保存' }).click(); await a.getByRole('heading', { name: '第二家最自然' }).waitFor(); await a.getByRole('button', { name: '删除这条' }).click(); await a.getByRole('dialog').getByRole('button', { name: '删除', exact: true }).click(); await a.getByText('还没有内容').waitFor();
  });
  await step('详情、工作台、手机和深色', async () => {
    await b.goto(`${BASE}/explore/1`); await b.getByText('由 AI 工具写入').first().waitFor(); await shot(b, 'explore-one'); const v = b.locator('video').first(); await v.scrollIntoViewIfNeeded(); await b.waitForFunction(() => (document.querySelector('main video') as HTMLVideoElement).readyState >= 1); await shot(b, 'explore-video'); await shot(b, 'explore-home', '/'); await b.getByRole('heading', { name: '最近的探索' }).waitFor();
    const m = await open('fanglei', { width: 390, height: 844 }); await m.getByRole('button', { name: '更多' }).click(); await shot(m, 'm-explore-menu'); await m.getByRole('menuitem', { name: '探索' }).click(); await m.getByRole('heading', { level: 1, name: '探索' }).waitFor(); await shot(m, 'm-explore'); await shot(m, 'm-explore-one', '/explore/1'); const d = await open('hejia', { dark: true }); await shot(d, 'dark-explore', '/explore/1');
  });
};
const names = Object.keys(flows).filter((k) => !only || only.includes(k));
// 看图的几组互不影响，可以同时跑；会改数据的两组操作的是不同的内容。
if (names.some((n) => n.startsWith('look'))) await Promise.all(names.filter((n) => n.startsWith('look')).map((n) => flows[n]()));
// 进度这组要看示例数据原来的样子，排在会改数据的前面。
if (names.includes('progress')) await flows.progress();
await Promise.all(names.filter((n) => !n.startsWith('look') && n !== 'progress').map((n) => flows[n]()));
await browser.close();
const report = [...results, problems.length ? `发现 ${problems.length} 个问题：\n${[...new Set(problems)].join('\n')}` : '没有控制台错误、服务器错误或页面溢出。'].join('\n');
console.log(report);
writeFileSync(path.join(OUT, 'report.txt'), report);
process.exit(results.some((r) => r.startsWith('失败')) || problems.length ? 1 : 0);
