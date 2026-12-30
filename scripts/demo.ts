/**
 * 演示环境：用编造的示例数据启动，数据放在 data-demo，和正式数据完全分开。
 *   npm run demo            第一次运行会自动生成示例数据
 *   npm run demo -- --reset 清空后重新生成
 *   npm run demo -- --lang zh  中文界面和中文示例数据，默认是英文
 * 只在本机可访问：http://127.0.0.1:8601
 * 账号：chenyu 管理员 / zhoulan 领导 / linhao 领导 / xuning、hejia、songyi 研发 / tangmin 技术 / fanglei 销售
 */
const DEMO_PASSWORD = 'demo-only-2026';

import { tr, UI } from './i18n.ts';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = path.resolve(import.meta.dirname, '..', 'data-demo');
if (process.argv.includes('--reset')) rmSync(dir, { recursive: true, force: true });
process.env.PM_DATA_DIR = dir;
process.env.PM_DEMO = '1';
process.env.PM_PORT ||= '8601';
process.env.PM_HOST ||= '127.0.0.1';
// “软件版本”要读一份线上清单。演示用编的，由本机一个小服务给。
const { cn, nimbus } = await import('../tests/manifest.ts'), { createServer } = await import('node:http');
const lists = createServer((q, s) => { s.setHeader('content-type', 'application/json'); const list = JSON.stringify(q.url === '/nimbus' ? nimbus() : cn()); s.end(UI === 'zh' ? list : list.replaceAll('晴空', 'Clearsky ').replace(/看图|画坊|库房/g, '')); });
await new Promise<void>((ok) => lists.listen(0, '127.0.0.1', ok)); lists.unref();
const lists_at = `http://127.0.0.1:${(lists.address() as { port: number }).port}`;
process.env.PM_MANIFEST_CLEARSKY ||= `${lists_at}/clearsky`; process.env.PM_MANIFEST_NIMBUS ||= `${lists_at}/nimbus`;

const { get, insert, run, setSetting } = await import('../server/db.ts');
const auth = await import('../server/auth.ts');
if (auth.needsSetup()) await seed();
await import('../server/index.ts');

async function seed(): Promise<void> {
  const tasks = await import('../server/tasks.ts'), reqs = await import('../server/requests.ts'), kb = await import('../server/kb.ts');
  const { ymd } = await import('../server/util.ts');
  const role = (k: string) => get<{ id: number }>('SELECT id FROM roles WHERE key=?', k)!.id;
  const user = (username: string, name: string, title: string, ...roles: string[]) => {
    const id = auth.createUser(null, { username, name, title, password: DEMO_PASSWORD, role_ids: roles.map(role) });
    return { id, get a() { return auth.actorOf(id); } };
  };
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const back = (n: number, h = 0) => new Date(Date.now() - n * 864e5 - h * 36e5).toISOString();
  setSetting('team_name', tr('示例团队'));

  user('chenyu', tr('陈宇'), tr('行政'), 'admin');
  const boss = user('zhoulan', tr('周岚'), tr('总经理'), 'leader');
  const lead = user('linhao', tr('林昊'), tr('副总经理'), 'leader');
  const d1 = user('xuning', tr('徐宁'), tr('三维引擎'), 'dev'), d2 = user('hejia', tr('何佳'), tr('前端'), 'dev'), d3 = user('songyi', tr('宋毅'), tr('后端'), 'dev');
  const sup = user('tangmin', tr('唐敏'), tr('技术支持'), 'support'), sale = user('fanglei', tr('方磊'), tr('销售'), 'sales');

  const repo = path.join(dir, 'demo-repo');
  mkdirSync(repo, { recursive: true });
  const git = (...x: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=demo', '-c', 'user.email=demo@example.com', ...x], { stdio: 'pipe' });
  git('init', '-q', '-b', 'main'); writeFileSync(path.join(repo, 'README.md'), tr('演示仓库')); git('add', '.'); git('commit', '-qm', 'init'); git('tag', 'v2.3-delivery');

  const park = kb.createProject(lead.a, { name: tr('云栖园区三维展示平台'), customer: tr('云栖园区'), lead_id: lead.id, due_date: day(24), summary: tr('在浏览器里展示园区三维模型，支持测量、标注和分层查看。客户内网部署，不能连外网。') });
  const conv = kb.createProject(lead.a, { name: tr('模型格式转换工具'), customer: tr('北辰设计院'), lead_id: d1.id, due_date: day(10), summary: tr('把三维模型批量转成 OBJ、FBX 和 glTF。') });
  const lic = kb.createProject(lead.a, { name: tr('离线授权服务'), customer: '', lead_id: d3.id, summary: tr('给不能联网的客户发授权文件，各产品共用。') });
  const old = kb.createProject(lead.a, { name: tr('海港巡检演示系统'), customer: tr('东湾港务'), lead_id: lead.id, summary: tr('去年交付的巡检演示，含巡检路线回放。') });

  /** 示意图和视频由 make-demo-media.ts 画出来，不是真实项目。 */
  const media = (who: { id: number }, entity: string, eid: number, file: string, caption = '', inline = false) => {
    const src = path.join(import.meta.dirname, 'demo-media', file), thumb = src.replace(/\.\w+$/, '.thumb.webp'), stored = `demo-${entity}${eid}-${file}`;
    copyFileSync(src, path.join(dir, 'files', stored)); if (existsSync(thumb)) copyFileSync(thumb, path.join(dir, 'files', `${stored}.thumb`));
    const id = insert('files', { entity, entity_id: eid, name: file, caption, size: statSync(src).size, mime: file.endsWith('.webm') ? 'video/webm' : 'image/webp', stored, thumb: existsSync(thumb) ? `${stored}.thumb` : null, inline, uploader_id: who.id, created_at: new Date().toISOString() });
    return { id, md: `![${caption}](/api/files/${id}/view${file.endsWith('.webm') ? '#video' : ''})` };
  };
  media(lead, 'project', park, 'park-overview.webp', tr('园区总览')); media(lead, 'project', park, 'park-orbit.webm', tr('环绕一圈看整个园区')); media(d2, 'project', park, 'park-floors.webp', tr('主楼按楼层抬开')); media(d1, 'project', park, 'park-tiles.webp', tr('分块边界，调试用'));
  media(lead, 'project', old, 'harbor-near.webp', tr('码头近景')); media(lead, 'project', old, 'harbor-route.webp', tr('巡检路线')); media(lead, 'project', old, 'harbor-flight.webm', tr('沿路线回放'));
  media(d1, 'project', conv, 'park-tiles.webp', tr('转换后的分块'));
  const pic = media(d2, 'project', park, 'park-floors.webp', tr('点一栋楼，楼层会依次抬开'), true);
  kb.patchProject(lead.a, park, { summary: tr('在浏览器里展示园区三维模型，支持测量、标注和分层查看。客户内网部署，不能连外网。\n\n## 能做什么\n\n- 打开网页就能看，不用装软件\n- 点一栋楼，按楼层抬开看里面\n- 测距离、测面积、加标注\n\n{0}\n\n## 要注意\n\n客户的演示电脑是集成显卡，每次交付前要在同样的电脑上试一遍。', pic.md) });

  const doc = (who: typeof d1, title: string, category: string, project_id: number | null, tags: string[], body: string) => kb.saveDoc(who.a, null, { title, category, project_id, tags, body });
  doc(d1, tr('大模型分块加载的做法'), 'solution', conv, [tr('分块加载'), 'glTF'], tr('## 客户要什么\n\n把 STEP 分块模型放到网页里看，首屏 3 秒内出图。\n\n## 怎么做的\n\n1. 先按分块读 STEP，保留原来的层级。\n2. 贴图转成 KTX2，显存能省一半多。\n3. 每个分块输出一个 glb，再生成 index.json。\n\n```bash\nconvert --in ./step --out ./tiles --texture ktx2 --threads 8\n```\n\n## 踩过的坑\n\n- 坐标原点离得太远会抖，要先减去中心点。\n- 几何误差按分块对角线算，不要用固定值。\n\n## 下次怎么复用\n\n直接用转换工具仓库的 `tiles` 子命令，参数见部署手册。'));
  doc(d3, tr('离线授权文件的签发与校验'), 'solution', lic, [tr('授权'), tr('离线')], tr('## 怎么做的\n\n客户导出机器码，我们用私钥签名生成授权文件，程序启动时用公钥校验。\n\n## 注意\n\n- 机器码不要只取网卡，虚拟机会变。\n- 到期前 15 天开始提醒。'));
  doc(d3, tr('内网服务器离线安装手册'), 'deploy', park, [tr('离线'), tr('部署')], tr('## 环境要求\n\n64 位 Linux，内存 16 GB 以上。\n\n## 安装\n\n1. 拷贝离线包到服务器。\n2. 执行 `./install.sh --offline`。\n3. 打开浏览器访问 8080 端口。\n\n## 怎么确认装好了\n\n首页能看到示例场景，并能旋转缩放。'));
  doc(d2, tr('大场景在旧显卡上卡顿'), 'pitfall', park, [tr('性能'), tr('前端')], tr('## 现象\n\n集成显卡打开园区模型只有 8 帧。\n\n## 原因\n\n同时加载的分块太多，超过显存后反复换入换出。\n\n## 解决办法\n\n把同屏分块上限从 512 降到 160，并按显存自动调整。帧率回到 35 以上。'));
  doc(sup, tr('云栖园区的联系人和验收习惯'), 'customer', park, [tr('客户')], tr('- 技术问题找信息中心，验收由基建处签字。\n- 每次更新要提前两天给更新说明。\n- 演示电脑是集成显卡，交付前要在同配置上试一遍。'));
  doc(sup, tr('海港巡检演示系统解决方案'), 'solution', old, [tr('路线'), tr('回放')], tr('## 客户要什么\n\n在三维场景里回放巡检路线，点到隐患能看照片。\n\n## 怎么做的\n\n路线用时间戳插值，照片按拍摄点挂到场景里。'));
  const illustrate = (title: string, file: string, caption: string, before: string) => { const d = get<{ id: number; body: string; updated_by: number }>('SELECT * FROM docs WHERE title=?', title)!; const m = media({ id: d.updated_by }, 'doc', d.id, file, caption, true); run('UPDATE docs SET body=? WHERE id=?', d.body.replace(before, `${m.md}\n\n${before}`), d.id); run('UPDATE doc_versions SET body=(SELECT body FROM docs WHERE id=doc_id) WHERE doc_id=?', d.id); };
  illustrate(tr('大模型分块加载的做法'), 'park-tiles.webp', tr('转换后的分块边界'), tr('## 踩过的坑'));
  illustrate(tr('海港巡检演示系统解决方案'), 'harbor-flight.webm', tr('路线回放效果'), tr('## 怎么做的'));
  const asset = async (who: typeof d1, i: any) => kb.checkAsset(kb.saveAsset(who.a, null, i));
  await asset(d1, { name: tr('格式转换工具源码'), kind: 'repo', location: repo, version_ref: 'v2.3-delivery', project_id: conv, build_notes: tr('需要 CMake 3.28 和 VS2022。\n\n```bash\ncmake -B build\ncmake --build build --config Release\n```'), description: tr('命令行和界面共用一套核心库。') });
  await asset(d2, { name: tr('园区展示前端源码'), kind: 'repo', location: repo, version_ref: 'main', project_id: park, build_notes: '`npm ci && npm run build`' });
  await asset(d3, { name: tr('海港巡检安装包'), kind: 'package', location: path.join(dir, 'delivery', 'harbor-1.4.zip'), version_ref: '1.4', project_id: old, description: tr('去年 6 月发给客户的版本。') });

  const T = (who: typeof d1 | null, title: string, project_id: number | null, estimate_days: number, o: object = {}) => tasks.createTask(lead.a, { title, project_id, assignee_id: who?.id ?? null, estimate_days, ...o });
  const setT = (id: number, sql: string, ...p: any[]) => run(`UPDATE tasks SET ${sql} WHERE id=?`, ...p, id);

  // 过去几周完成的任务，用来显示统计
  const history: [string, typeof d1, number | null, boolean][] = [[tr('搭好转换工具骨架'), d1, conv, false], [tr('园区首页布局'), d2, park, false], [tr('临时改演示配色'), d2, park, true], [tr('授权签发接口'), d3, lic, false], [tr('读取 STEP 分块'), d1, conv, false], [tr('图层开关'), d2, park, false], [tr('给老客户补一个安装包'), d3, old, true], [tr('导出 OBJ'), d1, conv, false], [tr('测量距离和面积'), d2, park, false], [tr('临时录演示视频'), d1, null, true], [tr('机器码采集'), d3, lic, false], [tr('贴图压缩'), d1, conv, false], [tr('标注保存到服务器'), d2, park, false], [tr('客户现场报错排查'), d3, park, true], [tr('授权到期提醒'), d3, lic, false], [tr('批量转换队列'), d1, conv, false], [tr('分层查看'), d2, park, false], [tr('离线安装脚本'), d3, park, false]];
  history.forEach(([title, who, p, ins], i) => { const at = back(Math.round(52 - i * 2.9), i % 6); setT(T(who, title, p, 2), tr('status=\'done\', inserted=?, done_at=?, started_at=?, created_at=?, result_note=\'已合并到 main 分支。\''), ins ? 1 : 0, at, back(56 - i * 2.9), back(58 - i * 2.9)); });
  run('DELETE FROM notices');

  // 正在走的需求
  const r1 = reqs.createRequest(sup.a, { title: tr('批量导出 FBX，贴图要能直接在 Max 里显示'), customer: tr('北辰设计院'), project_id: conv, kind: 'feature', raw: tr('唐工你好，我们下游是做效果图的，他们只认 FBX。现在导出来的 OBJ 贴图老是丢，能不能直接出 FBX？一次大概两百来个分块，最好能批量。'), detail: tr('## 要做什么\n\n一次选中多个分块导出 FBX，贴图路径用相对路径。'), acceptance: [tr('200 个分块能一次导完'), tr('在 3ds Max 里打开贴图正常')], expected_date: day(9) });
  reqs.decideRequest(lead.a, r1, { action: 'plan', priority: 1, due_date: day(9), tasks: [{ title: tr('写 FBX 导出模块'), assignee_id: d1.id, estimate_days: 3, acceptance: [tr('网格、法线、UV 正确'), tr('贴图用相对路径'), tr('在 3ds Max 里打开正常')], detail: tr('用现有的网格中间结构，不要重新读一遍 STEP。\n\n参考知识库里“大模型分块加载的做法”。') }, { title: tr('导出界面支持多选分块'), assignee_id: d2.id, estimate_days: 1.5, acceptance: [tr('能框选'), tr('显示进度，可以取消')] }] });
  const r2 = reqs.createRequest(sup.a, { title: tr('园区模型按楼层拆开看'), customer: tr('云栖园区'), project_id: park, kind: 'feature', detail: tr('## 要做什么\n\n点一栋楼，能按楼层往上抬开，看到里面。'), acceptance: [tr('至少支持 3 栋主楼'), tr('抬开后还能测量')], expected_date: day(18) });
  reqs.decideRequest(lead.a, r2, { action: 'plan', priority: 2, due_date: day(18), tasks: [{ title: tr('楼层拆分动画'), assignee_id: d2.id, estimate_days: 3, acceptance: [tr('拆开和合上都顺畅')] }, { title: tr('楼层数据接口'), assignee_id: d3.id, estimate_days: 2, acceptance: [tr('返回楼层高度和名称')] }] });
  T(d1, tr('转换失败时给出看得懂的提示'), conv, 1, { priority: 2 });
  T(d3, tr('授权服务换成新的签名算法'), lic, 2, { due_date: day(2), priority: 1 });
  const hot = T(d1, tr('演示电脑上打开园区模型闪退'), park, 1, { priority: 0, detail: tr('演示电脑是集成显卡，打开后约 10 秒退出。日志见附件。') });
  T(null, tr('整理旧项目的编译说明'), old, 1, { priority: 3 });

  /** 演示里的进度都当作研发的 AI 报的，时间往前挪。 */
  const progress = (who: typeof d1, id: number, hours: number, percent: number, note: string, done_index?: number[]) => {
    tasks.reportProgress(auth.actorOf(who.id, 'ai'), id, { progress: percent, note, done_index });
    setT(id, 'reported_at=?', back(0, hours)); run('UPDATE comments SET created_at=? WHERE id=(SELECT max(id) FROM comments)', back(0, hours));
  };
  const qa = tasks.queueOf(d1.id)[0]; tasks.startTask(d1.a, qa.id); setT(qa.id, `active_since=?, started_at=?`, back(1), back(1));
  progress(d1, qa.id, 22, 10, tr('看完了原来的导出流程，可以沿用现有的模型数据，不用重写。接下来写 FBX 的模型部分。'));
  progress(d1, qa.id, 6, 45, tr('单个分块已经能导出 FBX，在 3ds Max 里打开形状正确。接下来处理贴图。'), [0]);
  progress(d1, qa.id, 3, 65, tr('贴图能跟着模型一起显示了。接下来试 200 个分块一次导出，看速度和内存。'), [1]);
  const qb = tasks.queueOf(d2.id)[0]; tasks.startTask(d2.a, qb.id);
  tasks.submitTask(d2.a, qb.id, tr('框选和进度都好了。代码在园区展示前端仓库的 `main` 分支，提交说明带 T-') + qb.id + tr('。'));
  const qd = tasks.queueOf(d2.id)[0].id; tasks.startTask(d2.a, qd); progress(d2, qd, 2, 35, tr('点一栋楼能抬开了，动作还不够顺。接下来调动画，再试另外两栋楼。'));
  // 何佳同时在做两件，各有各的进度。
  const qf = T(d2, tr('手机上也能看园区模型'), park, 4, { priority: 2, estimate_note: tr('和电脑端首页差不多，上次用了 4 天') }); tasks.startTask(d2.a, qf); progress(d2, qf, 4, 15, tr('手机上能打开了，转起来有点卡。接下来减少一次加载的内容。'));
  const qc = tasks.queueOf(d3.id)[0]; tasks.startTask(d3.a, qc.id); progress(d3, qc.id, 5, 40, tr('楼层名称能返回了。楼层高度要对照图纸才能填，已经向客户要。')); tasks.blockTask(d3.a, qc.id, tr('等云栖园区给楼层图纸，唐敏在催'));
  const qe = tasks.queueOf(d3.id)[1].id; tasks.startTask(d3.a, qe); progress(d3, qe, 1, 20, tr('新算法选好了，旧授权文件还能继续用。接下来改签发程序。'));
  const say = (who: typeof d1, id: number, body: string, via = 'web') => run(`INSERT INTO comments (entity,entity_id,user_id,body,via,created_at) VALUES ('task',?,?,?,?,?)`, id, who.id, body, via, back(0, 3));

  say(sup, qa.id, tr('客户说他们用的是 Max 2024，验证时麻烦用这个版本。'));

  const r3 = reqs.createRequest(sale.a, { title: tr('东湾港务想把巡检系统升级，加隐患统计'), customer: tr('东湾港务'), project_id: old, source: 'sales', kind: 'change', raw: tr('方经理，去年那套巡检我们用得还行，今年想加个隐患统计，按月出图表。你们先报个工期，年后我们走流程。'), detail: tr('## 背景\n\n去年交付的巡检演示系统，客户想续做。\n\n## 要做什么\n\n按月统计隐患数量和类型，能导出图表。'), acceptance: [tr('能按月筛选'), tr('图表能导出图片')] });
  const r4 = reqs.createRequest(boss.a, { title: tr('下周四汇报要用的园区演示版'), source: 'leader', customer: tr('云栖园区'), project_id: park, kind: 'delivery', urgency: 'urgent', urgency_reason: tr('下周四上午给客户领导汇报，周三下午要彩排。'), expected_date: day(7), detail: tr('## 要做什么\n\n出一个能在演示电脑上稳定运行的版本，带三个固定视角。') });
  const r5 = reqs.createRequest(sale.a, { title: tr('客户问能不能支持图纸'), customer: tr('南屏设计院'), source: 'sales', kind: 'consult', detail: tr('客户有一批图纸，想知道能不能放进展示平台。') });
  reqs.decideRequest(lead.a, r5, { action: 'clarify', note: '', questions: [tr('图纸是什么格式，大概多大？'), tr('只看，还是要在上面测量？')] });
  const r6 = reqs.createRequest(sup.a, { title: tr('展示平台换成深色主题'), customer: tr('云栖园区'), project_id: park, kind: 'change', detail: tr('客户大屏在暗的房间里，白底太亮。') });
  reqs.decideRequest(lead.a, r6, { action: 'plan', priority: 2, tasks: [{ title: tr('展示平台深色主题'), assignee_id: d2.id, estimate_days: 1 }] });
  const t6 = get<{ id: number }>('SELECT id FROM tasks WHERE request_id=?', r6)!.id;
  setT(t6, tr('status=\'review\', submitted_at=?, result_note=\'深色主题已合并，默认跟随系统。\''), back(1)); tasks.reviewTask(lead.a, t6, true, '');
  run('UPDATE requests SET created_at=? WHERE id=?', back(2, 4), r3); run('UPDATE requests SET created_at=? WHERE id=?', back(0, 5), r4);

  // 方磊本来看不到这件，领导指定给他看，他才能申请插队。
  (await import('../server/scope.ts')).share(lead.a, 'task', hot, [sale.id]);
  tasks.requestInterrupt(sale.a, hot, tr('客户后天来公司看演示，现在一打开就闪退，没法演示。'), 'now');
  // 上个月的插队记录
  const past = get<{ id: number }>(tr('SELECT id FROM tasks WHERE title=\'客户现场报错排查\''))!.id, past2 = get<{ id: number }>(tr('SELECT id FROM tasks WHERE title=\'临时录演示视频\''))!.id;
  for (const [tid, who, reason, n, d] of [[past, sup, tr('客户现场用不了，等着恢复'), 2, 13], [past2, boss, tr('展会要用'), 3, 22]] as const) run(`INSERT INTO interrupts (task_id,reason,requested_by,status,mode,delayed,decided_by,created_at,decided_at) VALUES (?,?,?,'approved','now',?,?,?,?)`, tid, reason, who.id, n, lead.id, back(d), back(d));

  // 做完了等发版的：一件由需求来，一件是内部的。
  const r7 = reqs.createRequest(sale.a, { title: tr('导出时保留坐标系'), customer: tr('北辰设计院'), project_id: conv, source: 'sales', kind: 'change', detail: tr('客户导进别的软件后位置对不上。') });
  reqs.decideRequest(lead.a, r7, { action: 'plan', priority: 2, tasks: [{ title: tr('导出文件带上坐标系'), assignee_id: d1.id, estimate_days: 2 }] });
  tasks.markReady(d1.a, get<{ id: number }>('SELECT id FROM tasks WHERE request_id=?', r7)!.id, { note: tr('导出的每个文件旁边都带坐标系说明。代码已合并到转换工具的 `main` 分支。'), version: '2.4' });
  tasks.markReady(d1.a, T(d1, tr('大文件导出时进度条不动'), conv, 1), { note: tr('进度按分块更新。代码已合并到 `main` 分支。') });

  // 探索：两个新方向，内容是编的，图和视频借用上面的示意图。
  const explore = await import('../server/explore.ts');
  const share = (who: typeof d1, eid: number, days: number, i: { kind: string; title: string; body: string }, via: 'web' | 'ai' = 'web') => { const id = explore.addPost(auth.actorOf(who.id, via), eid, i); run('UPDATE explore_posts SET created_at=?, updated_at=? WHERE id=?', back(days), back(days), id); return id; };
  const answer = (who: typeof d1, id: number, body: string, days: number) => { explore.reply(who.a, id, body); run('UPDATE comments SET created_at=? WHERE id=(SELECT max(id) FROM comments)', back(days)); };
  const film = explore.create(d2.a, { title: tr('语音输入'), stage: 'trying', tags: [tr('语音'), tr('效率')], summary: tr('想试试在三维场景里用说话代替点菜单：“转到东门”“量一下这栋楼”。\n\n先解决两件事：嘈杂的地方也要听得准，说完要马上有反应。') });
  const game = explore.create(d3.a, { title: tr('离线地图'), stage: 'idea', tags: [tr('离线'), tr('地图')], summary: tr('断网时也能看地图。先做一个能跑起来的样子，看看要占多少空间。') });
  run('UPDATE explorations SET created_at=?', back(9));
  share(d3, game, 6, { kind: 'idea', title: tr('只存常去的几个区'), body: tr('不用整张都存。先存最近看过的，不够再下。') });
  const f1 = share(d2, film, 5, { kind: 'lesson', title: tr('先只认二十句话'), body: tr('一开始什么话都想认，结果哪句都认不准。\n\n1. 先列出最常用的二十句。\n2. 认准了再加新的。\n3. 听不清就问一句，不要猜。\n\n这样两天就能用，之前折腾了两周。') });
  const shot3 = [media(d2, 'explore', film, 'harbor-near.webp', tr('第一版'), true), media(d2, 'explore', film, 'harbor-route.webp', tr('第二版'), true)];
  share(d2, film, 3, { kind: 'progress', title: tr('说话切换视角能用了'), body: tr('试了两种反馈方式。第二版会把要去的路线画出来，说错了也看得见，后面都按这个来。\n\n{0}', shot3.map((m) => m.md).join('\n')) }, 'ai');
  const clip = media(d2, 'explore', film, 'park-orbit.webm', tr('说“绕一圈”，镜头自己转'), true);
  const f2 = share(d2, film, 1, { kind: 'result', title: tr('不碰鼠标，说着话看完整个园区'), body: tr('说一句动一下，全程没用鼠标。\n\n{0}\n\n最意外的是数字和单位都没听错。下一步试在展厅里用。', clip.md) }, 'ai');
  share(sale, film, 0, { kind: 'ask', title: tr('能不能在港口那套里也加上？'), body: tr('下个月去见客户想演示一下，有现成的路线回放可以用。') });
  answer(sale, f2, tr('展厅里讲解时用这个太合适了，能换个唤醒词吗？'), 0.9); answer(d2, f2, tr('可以，下一版放进设置里。'), 0.8); answer(d3, f1, tr('做离线地图也是这样，先小后大，记下了。'), 4);
  for (const w of [boss, lead, sale, d3]) explore.like(w.a, f2, true); explore.like(d1.a, f1, true); explore.join(boss.a, film, true);
  run(`DELETE FROM notices WHERE link LIKE '/explore/%'`);
  console.log(tr('演示数据已生成。'));
}
