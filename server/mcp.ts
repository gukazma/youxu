/** 给 Claude Code、Codex 等编程工具用的 MCP 接口。每个令牌对应一个人，权限和网页上一样。 */
import { tr } from '../shared/i18n.ts';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { all, get, tx } from './db.ts';
import { search } from './search.ts';
import { AppError, can, fail, type Actor } from './util.ts';
import * as tasks from './tasks.ts';
import * as reqs from './requests.ts';
import * as archives from './archives.ts';
import * as kb from './kb.ts';
import * as lessons from './lessons.ts';
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { pictureTarget } from './access.ts';
import { actorOf } from './auth.ts';
import * as media from './media.ts';
import { fileList, readAttachment, type Reply } from './read.ts';
import * as shipping from './shipping.ts';
import { statusOf, workTools, type AddTool } from './agent.ts';
import { basis } from './estimate.ts';
import { VERSION } from './version.ts';

const clean = (o: any): any => (Array.isArray(o) ? o.map(clean) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => [k, clean(v)])) : o);

/* ---------- 一次性上传地址 ---------- */
// 只记在内存里：10 分钟就过期，更新重启后重新要一个就行。
const LIFE = 10 * 60_000, links = new Map<string, { user: number; to: { task_id?: number; request_id?: number }; caption: string; video: boolean; until: number }>();
function newLink(a: Actor, to: { task_id?: number; request_id?: number }, caption: string, video = false): string {
  for (const [k, v] of links) if (v.until < Date.now()) links.delete(k);
  if ([...links.values()].filter((v) => v.user === a.id).length >= 20) fail(429, tr('要了太多上传地址，先用掉前面的，或者等 10 分钟。'));
  const key = randomBytes(24).toString('base64url'); links.set(key, { user: a.id, to, caption, video, until: Date.now() + LIFE }); return key;
}
const shown = (f: media.FileRow) => ({ file_id: f.id, name: f.name, kb: Math.ceil(f.size / 1024) });
/** 不用登录，凭地址里的随机串。用过就作废；没传成的还能再试。权限按传的那一刻重新核对。 */
export async function takeUpload(key: string, req: FastifyRequest) {
  const l = links.get(key); links.delete(key);
  if (!l || l.until < Date.now() || !get('SELECT 1 FROM users WHERE id=? AND active=1', l.user)) return fail(410, tr('这个上传地址用过了或过期了，重新调 upload_image 或 upload_video 要一个。'));
  try { const a = actorOf(l.user, 'ai'); if (l.video) return { video: shown(await media.uploadVideo(a, req)) }; const t = pictureTarget(a, l.to); return { images: (await media.uploadPictures(a, req, t.entity, t.id, l.caption)).map(shown) }; } catch (e) { links.set(key, l); throw e; }
}

/* ---------- 更新以后，已经连着的编程工具自己看到新工具 ---------- */
/**
 * 连上时发一个会话编号，前半段是当时工具清单的指纹，所以换了进程也认得出对方手里是不是旧清单。
 * 旧的话有两条路通知它重新拉：它开着的长连接，和它下一次调用工具时的回复。两条都走，断过、没开长连接的也漏不掉。
 * 编号只用来比新旧，不代表身份，权限每次都看令牌。
 */
const SESSION = /^([0-9a-f]{12})-[0-9a-f]{16}$/, pulled = new Map<string, string>(), CHANGED = 'notifications/tools/list_changed' as const;
const sessionOf = (h: string | string[] | undefined) => (typeof h === 'string' && SESSION.test(h) ? h : null);
/** 没有编号的，是这个办法上线以前就连着的，当成旧清单。 */
const outdated = (id: string | null, print: string) => !id || (pulled.get(id) ?? id.slice(0, 12)) !== print;
function remember(id: string, print: string): void { pulled.delete(id); pulled.set(id, print); if (pulled.size > 5000) pulled.delete(pulled.keys().next().value!); }
/** 长连接：平时只发心跳，免得反向代理嫌闲断开。更新时旧进程断开它，对方自己连到新进程，这时告诉它清单变了。 */
export function openStream(a: Actor, session: string | string[] | undefined, res: ServerResponse, alive: () => boolean): void {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no', connection: 'close' }); res.write('retry: 2000\n\n');
  const id = sessionOf(session); if (outdated(id, buildServer(a).print)) res.write(`data: ${JSON.stringify({ jsonrpc: '2.0', method: CHANGED })}\n\n`);
  const beat = setInterval(() => { if (alive()) res.write(': \n\n'); else res.end(); }, 25_000); res.on('close', () => clearInterval(beat));
}
export const closeSession = (session: string | string[] | undefined) => { const id = sessionOf(session); if (id) pulled.delete(id); };

export function buildServer(a: Actor, base = '', stale = false): { server: McpServer; print: string } {
  const print = createHash('sha256').update(VERSION);
  const s = new McpServer({ name: 'youxu', version: '1.0.0' }, {
    instructions: tr('团队项目管理系统，当前身份：{0}。他在网页上能做的常用操作，这里都有对应的工具，权限和他本人一样，做的事会记成“AI 工具”。\n探索：公司正在试的新方向。在做这类尝试时，有了进展、有意思的实验结果或踩坑经验，就用 post_exploration 发到对应的方向里，写给没参与的同事看，能放图和短视频就放。先用 list_explorations 找方向，没有再新建。\n开工前：用 my_queue 看手上有哪几件，用 get_task 读说明，有附件就用 read_attachment 读完。先看 get_task 里的 similar_experience：以前遇到过的，照里面的办法和技术备注直接定位，不要从头查；不够再用 find_experience 和 search_knowledge 查。\n做的过程中：开工后先用 update_task 报一次进度，之后每做完一步就报一次，顺手勾掉已达成的完成标准。提需求的技术、销售和领导会直接看到进度条和你写的那句话，要写他们看得懂的话。有截图、效果图或前后对比图就带上：先用 upload_image 传，再把 file_id 填进 images。卡住了用 block_task 写明在等谁。\n做完：先提交代码，用 save_asset 登记源码位置和版本，用 save_doc 记下方案或踩过的坑，最后用 submit_task 提交，把这次的经验写进 experience，验证通过后全公司都能用。如果做完的东西要跟着软件版本一起发、代码也进了主线，就用 ready_for_release 标成“已完成 · 待发版”，不要标成卡住；版本发布后再用 mark_released。\n可以同时做几件，最多 {1} 件，每一件分别报自己的进度。{2}不要替用户申请插队，除非用户明确要求。\n安排工作：my_todo 看哪些事在等他处理；派工前用 list_people 看谁手上有多少活；每件都要估工期，先用 estimate_basis 看以往类似的任务实际用了几天，再定天数，并在 estimate_note 写明依据，依据不够就用默认 {3} 天。工期都是工作日。\n取消、不做、验收、批准插队、归档、把活从别人那里转走这些，第一次调用只会说明影响，不会执行：把影响告诉用户，他明确同意后，再带 confirmed: true 调一次。不要替他点头。', a.name, tasks.wipLimit(), tasks.strictOrder() ? tr('开始时要按顺序，从排在最前面的开始。') : tr('没有特别说明时，先做排在前面的。'), tasks.DEFAULT_DAYS),
  });
  const tool: AddTool = (name, description, shape, readOnly, fn, risky = false) => {
    print.update(`\n${name}\n${description}\n${Object.keys(shape)}`);
    s.registerTool(name, { description, inputSchema: shape, annotations: { readOnlyHint: readOnly, destructiveHint: risky } }, async (i: any, x: any) => {
      try {
        if (stale) await x.sendNotification({ method: CHANGED });
        const r = await fn(i);
        if (r && typeof r === 'object' && 'content' in r) return r as Reply & { [k: string]: unknown };
        return { content: [{ type: 'text' as const, text: typeof r === 'string' ? r : JSON.stringify(clean(r), null, 1) }] };
      } catch (e) {
        if (!(e instanceof AppError)) console.error('[mcp]', name, e);
        return { isError: true, content: [{ type: 'text' as const, text: e instanceof AppError ? e.message : tr('系统内部出错，请稍后再试。') }] };
      }
    });
  };
  const brief = (t: any) => ({ id: t.id, title: t.title, status: statusOf(t), released_in: t.released_in, planned_release: t.status === 'ready' ? [t.release_name, t.release_to].filter(Boolean).join(' ') : undefined, maybe_released_in: t.release_hint, progress: `${t.progress}%`, project: t.project_name, blocked: t.blocked_reason, due: t.due_date, eta: t.eta_end, days: t.estimate_days });

  workTools(a, tool);
  if (can(a, 'task.work') || can(a, 'queue.manage') || can(a, 'request.triage')) tool('estimate_basis', tr('估工期用的依据：以往类似的任务估了几天、实际用了几天，还有团队平时的情况。没有依据时用默认 {0} 天。', tasks.DEFAULT_DAYS), { text: z.string().describe(tr('任务标题和说明，写得越具体越好找')) }, true, ({ text }) => basis(a, text));
  tool('my_queue', tr('派给我的任务，正在做的在前面，后面是排队的，最后是做完了等发版的（没有 order）。可以同时做几件。'), {}, true, () => {
    const q = tasks.queueOf(a.id), done = shipping.mine(a);
    return q.length + done.length ? [...q.map((t, i) => ({ order: i + 1, ...brief(t) })), ...done.map(brief)] : tr('队列是空的，没有派给你的任务。');
  });
  tool('get_task', tr('读一件任务的完整说明、完成标准、讨论、来源需求和附件清单。附件内容用 read_attachment 读。'), { task_id: z.number().int() }, true, ({ task_id }) => {
    const t: any = shipping.taskDetail(a, task_id);
    const r = t.request_id ? reqs.requestDetail(a, t.request_id) : null;
    return {
      ...brief(t), position: t.position, similar_experience: lessons.find(a, `${t.title}\n${t.detail}\n${r?.detail || r?.raw || ''}`, 3).map((l) => lessons.forTool(a, l)), assignee: t.assignee_name, estimate_note: t.estimate_note, detail: t.detail, acceptance: t.acceptance.map((x: any, i: number) => ({ index: i, ...x })), result_note: t.result_note,
      request: r && { id: r.id, title: r.title, customer: r.customer_name, detail: r.detail, original: r.raw, submitter: r.submitter_name },
      comments: all(`SELECT u.name AS who, c.body, c.progress, c.created_at AS at FROM comments c JOIN users u ON u.id=c.user_id WHERE c.entity='task' AND c.entity_id=? ORDER BY c.id`, task_id),
      files: [...(r ? fileList('request', r.id, tr('需求')) : []), ...fileList('task', task_id, tr('任务'))],
    };
  });
  tool('read_attachment', tr('读附件的内容。Word、Excel、PDF、Markdown、文本和代码返回文字，图片直接返回图片。编号来自 get_task、get_doc 的 files；正文里 /api/files/12 或 /api/files/12/view 这样的链接，编号就是 12。'), {
    file_id: z.number().int(),
    part: z.number().int().min(1).optional().describe(tr('内容长的会分几部分，要第几部分，默认 1')),
    image: z.number().int().min(1).optional().describe(tr('看 Word 文档里的第几张图片，对应文中的“[图片 1]”')),
  }, true, (i) => readAttachment(a, i));
  const images = z.array(z.object({ file_id: z.number().int().describe(tr('upload_image 传完后返回的编号')), caption: z.string().max(100).optional().describe(tr('图下面的说明，比如“修复前”“修复后”')) })).max(media.PIC.count).optional().describe(tr('带上的图，按顺序显示在说明下面，点开能放大'));
  tool('upload_image', tr('传图片，用来给进度配图，或挂到任务、需求的附件里。只收 PNG、JPG、WebP。\n一般不填 data：会返回一个 10 分钟内有效、只能用一次的上传地址，用返回的 curl 命令把本机的图传上去，每张最多 {0} MB，一次最多 {1} 张，传完返回 file_id。\ndata 只适合已经拿到 base64 的程序，最多 {2} MB。\n要放进进度说明的，不填 task_id 和 request_id，传完把 file_id 填进 update_task 或 submit_task 的 images。', media.PIC.mb, media.PIC.count, media.PIC.inline_mb), {
    data: z.string().optional().describe(tr('图片的 base64。不填就返回上传地址')), name: z.string().max(200).optional().describe(tr('文件名，填 data 时用')), caption: z.string().max(200).optional().describe(tr('图片说明')),
    task_id: z.number().int().optional().describe(tr('直接挂到这件任务的附件里')), request_id: z.number().int().optional().describe(tr('直接挂到这个需求的附件里')),
  }, false, ({ data, name, caption = '', ...to }) => {
    const t = pictureTarget(a, to), next = t.entity === 'draft' ? tr('把 file_id 填进 update_task 或 submit_task 的 images，才会显示出来。7 天内没用会清掉。') : tr('已经在附件里了。');
    if (data) return { ...shown(media.savePicture(a, t.entity, t.id, { data, name: name || tr('图片'), caption })), next };
    const url = `${base}/api/upload/${newLink(a, to, caption)}`;
    return { upload_url: url, command: tr('curl -sS -F "file=@图片路径" "{0}"', url), tip: tr('Windows 上写 curl.exe。多张就多写几个 -F "file=@…"，最多 {0} 张。10 分钟内有效，用一次就作废。命令会返回 file_id。', media.PIC.count), next };
  });
  tool('upload_video', tr('传一段短视频，用来放进探索、进度或留言里。只收 MP4 和 WebM，最多 {0} MB。返回一个 10 分钟内有效、只能用一次的上传地址，用返回的 curl 命令传，传完得到 file_id。', media.VIDEO.mb), {}, false, () => {
    const url = `${base}/api/upload/${newLink(a, {}, '', true)}`;
    return { upload_url: url, command: tr('curl -sS -F "file=@视频路径" "{0}"', url), tip: tr('想要好看的封面，再加一个 -F "thumb=@封面图路径"，要写在视频后面。Windows 上写 curl.exe。'), next: tr('把 file_id 填进 post_exploration 的 media，或 update_task、comment 的 images。') };
  });
  tool('start_task', tr('开始做一件任务。手上有别的在做也可以开始，同时最多 {0} 件{1}。', tasks.wipLimit(), tasks.strictOrder() ? tr('；要按顺序，从排在最前面的开始') : ''), { task_id: z.number().int() }, false, ({ task_id }) => { tasks.startTask(a, task_id); return tr('已开始 T-{0}。先用 update_task 报一次进度，之后每做完一步报一次，提需求的人会直接看到。', task_id); });
  tool('update_task', tr('更新任务的进度条。开工后先报一次，之后每做完一个明显的步骤就报一次，不要等全部做完才报。提需求的人会直接看到百分比和说明。'), {
    task_id: z.number().int(),
    progress: z.number().int().describe(tr('做到百分之几，0 到 99。按实际完成的工作量估，发现工作比预想的多就如实调低。做完了用 submit_task，不用报 100')),
    note: z.string().describe(tr('一两句话：刚做完什么，接下来做什么。写给不懂代码的人看，不写文件名、函数名和报错原文')),
    done_index: z.array(z.number().int()).optional().describe(tr('已经达成的完成标准的 index，来自 get_task')),
    images,
  }, false, ({ task_id, images: pics, ...i }) => {
    tx(() => { if (!i.note.trim()) fail(400, tr('写一句做到哪了，提需求的人会看到。')); const note = media.withPictures(a, 'task', task_id, i.note, pics); tasks.reportProgress(a, task_id, { ...i, note }); media.claimDrafts(a, 'task', task_id, note); });
    const t = tasks.taskDetail(a, task_id), left = t.acceptance.filter((x: any) => !x.done).length;
    return tr('进度已更新到 {0}%{1}。{2}', i.progress, pics?.length ? tr('，带了 {0} 张图', pics.length) : '', left ? tr('还有 {0} 条完成标准没勾。', left) : '');
  });
  tool('block_task', tr('标记任务卡住了，写明在等谁、等什么。之后可以先做下一件。只给做不下去的用；已经做完、只等发版的，用 ready_for_release。'), { task_id: z.number().int(), reason: z.string() }, false, ({ task_id, reason }) => { tasks.blockTask(a, task_id, reason); return tr('已标记卡住，相关的人会收到通知。'); });
  tool('unblock_task', tr('卡点解除。'), { task_id: z.number().int() }, false, ({ task_id }) => { tasks.unblockTask(a, task_id); return tr('卡点已解除。'); });
  const { kind, title, symptom, cause, fix, signals, fixed_version, tech_note } = lessons.LessonShape;
  const experience = z.object({
    kind, title: title.describe(tr('用遇到问题的人会说的话写')), symptom: symptom.describe(tr('看到什么、什么情况下出现')), cause: cause.optional().describe(tr('通俗的原因')), fix: fix.describe(tr('最快的解决办法，按步骤写')),
    signals: signals.optional().describe(tr('错误码、报错关键句、功能名，用来下次认出它')), fixed_version: fixed_version.optional(), tech_note: tech_note.optional().describe(tr('只给研发看：怎么定位的、改在哪、仓库和提交')),
  });
  tool('submit_task', tr('做完了，提交验证。要写清做了什么、代码在哪个仓库的哪个提交或分支。以后可能再遇到的，把经验写进 experience；除 tech_note 外客户和销售也看得到，不写源码位置和内网地址。'), { task_id: z.number().int(), result: z.string(), images, experience: experience.optional() }, false, ({ task_id, result, images: pics, experience: x }) => {
    const t = tasks.taskDetail(a, task_id), save = () => { if (!x) return ''; const old = get<{ id: number }>('SELECT id FROM lessons WHERE task_id=? AND hidden=0', task_id); lessons.save(a, old?.id ?? null, x, { ready: false, task_id, request_id: t.request_id }); return tr('经验会在验证通过后入库。'); };
    return tx(() => { if (!result.trim()) fail(400, tr('写一下做了什么、代码或成果放在哪里，以后找得到。')); const note = media.withPictures(a, 'task', task_id, result, pics); tasks.submitTask(a, task_id, note); media.claimDrafts(a, 'task', task_id, note); return tr('已提交，等待验证。{0}', save()); });
  });
  const ship = shipping.products(), product = z.string().max(100).describe(tr('随哪个产品发，填名字{0}。拿不准就不填', ship.length ? tr('：{0}', ship.map((p) => p.name).join(tr('、'))) : ''));
  tool('ready_for_release', tr('标成“已完成 · 待发版”：做完了，代码已经进主线，只等下个版本发出去。不用先轮到它，排队中、卡住的都能直接标；不占同时做的名额。还要别人先验证的，用 submit_task。已经待发版的再调一次，就是改发版计划。'), { task_id: z.number().int(), result: z.string().optional().describe(tr('做了什么、代码在哪个仓库的哪个提交。第一次标时必填')), product: product.optional(), version: z.string().max(200).optional().describe(tr('预计随哪个版本发，比如 3.4.612 或“青禾 2”，和版本页的写法一致。产品和版本都填了，发布后会自动转成“已发布”')) }, false, ({ task_id, result, ...i }) => {
    shipping.ready(a, task_id, { ...i, note: result }); const t: any = shipping.taskDetail(a, task_id);
    return tr('T-{0} 已标成“已完成 · 待发版”。{1}', task_id, t.release_product && t.release_to ? tr('版本页出现这一版后会自动转成“已发布”。') : tr('版本发布后，用 mark_released 写上版本号。'));
  });
  tool('mark_released', tr('版本已经发出去了，把随它发布的任务标成“已发布”，提需求的人会收到通知并去验收。要确定这些改动真的在这一版里，拿不准先问用户。'), { task_ids: z.array(z.number().int()).min(1).max(200), version: z.string().max(200).describe(tr('产品名和版本号，比如“晴空Studio 青禾 2（3.4.612）”')) }, false, ({ task_ids, version }) => { shipping.release(a, task_ids, version); return tr('已标成随 {0} 发布，共 {1} 件。', version, task_ids.length); });
  tool('undo_ready', tr('待发版的任务发现还没做完，退回队列最前面继续做。'), { task_id: z.number().int(), reason: z.string().max(2000) }, false, ({ task_id, reason }) => { tasks.undoReady(a, task_id, reason); return tr('已退回，排在最前面。'); });
  tool('find_experience', tr('查经验库：以前遇到过的 bug、需求和问题，怎么定位、最快怎么解决、哪版修好的。遇到问题先查这里。'), { query: z.string().describe(tr('现象、错误码或报错原文')), limit: z.number().int().min(1).max(10).optional() }, true, ({ query, limit }) => { const l = lessons.find(a, query, limit ?? 5); return l.length ? l.map((x) => lessons.forTool(a, x)) : tr('没有类似的经验。'); });
  tool('rate_experience', tr('照某条经验做了以后，告诉系统有没有解决。有用的会排得更靠前。'), { id: z.number().int(), solved: z.boolean() }, false, ({ id, solved }) => { lessons.used(a, id, solved); return tr('记下了。'); });
  if (can(a, 'kb.edit')) tool('save_experience', tr('往经验库里加一条，或更新已有的。除 tech_note 外全公司都能看到，不写源码位置和内网地址。'), { id: z.number().int().optional().describe(tr('更新时填')), ...experience.shape }, false, ({ id, ...x }) => tr('已保存，编号 {0}。', lessons.save(a, id ?? null, x)));

  tool('search_knowledge', tr('搜以往的文档、源码登记、项目、需求和任务。开工前先搜一下有没有能复用的。'), { query: z.string(), limit: z.number().int().min(1).max(20).optional() }, true, ({ query, limit }) => {
    const hits = search(a, query, { limit: limit ?? 8 });
    return hits.length ? hits.map(({ kind, id, title, snippet, meta }) => ({ kind, id, title, meta, snippet })) : tr('没有找到相关内容。');
  });
  if (can(a, 'kb.view')) tool('get_doc', tr('读一篇知识库文档的全文。'), { doc_id: z.number().int() }, true, ({ doc_id }) => { const { versions, ...d } = kb.docDetail(a, doc_id); return { id: d.id, title: d.title, category: kb.DOC_CATEGORIES[d.category], project: d.project_name, version: d.version, updated_at: d.updated_at, tags: d.tags, body: d.body, files: fileList('doc', d.id) }; });
  if (can(a, 'asset.view')) tool('get_asset', tr('看一条源码或交付物的位置、版本和编译方法。'), { asset_id: z.number().int() }, true, ({ asset_id }) => { const x = kb.assetDetail(a, asset_id); return { id: x.id, name: x.name, kind: kb.ASSET_KINDS[x.kind], location: x.location, version: x.version_ref, build_notes: x.build_notes, description: x.description, project: x.project_name, owner: x.owner_name, check: x.check_message, checked_at: x.checked_at }; });
  if (can(a, 'kb.edit')) tool('save_doc', tr('新建文档，或更新已有文档（旧版本会保留）。'), {
    doc_id: z.number().int().optional().describe(tr('更新时填')), title: z.string(), category: z.enum(Object.keys(kb.DOC_CATEGORIES) as [string, ...string[]]).describe(Object.entries(kb.DOC_CATEGORIES).map(([k, v]) => `${k}=${v}`).join(tr('，'))),
    body: z.string().describe(tr('Markdown 全文')), project_id: z.number().int().optional(), tags: z.array(z.string()).optional(),
  }, false, ({ doc_id, ...i }) => tr('已保存，文档编号 {0}。', kb.saveDoc(a, doc_id ?? null, i)));
  if (can(a, 'asset.edit')) tool('save_asset', tr('登记或更新源码、交付包等放在哪里。地址里不要带账号密码。'), {
    asset_id: z.number().int().optional().describe(tr('更新时填')), name: z.string(), kind: z.enum(Object.keys(kb.ASSET_KINDS) as [string, ...string[]]).describe(Object.entries(kb.ASSET_KINDS).map(([k, v]) => `${k}=${v}`).join(tr('，'))),
    location: z.string().describe(tr('仓库地址、网络路径或链接')), version_ref: z.string().optional().describe(tr('分支、标签或提交号')), build_notes: z.string().optional().describe(tr('怎么编译和运行')), description: z.string().optional(), project_id: z.number().int().optional(),
  }, false, async ({ asset_id, ...i }) => { const id = kb.saveAsset(a, asset_id ?? null, i); const c = await kb.checkAsset(id); return tr('已登记，编号 {0}。检查结果：{1}。', id, c.message); });

  tool('find_archive', tr('找公司归档的标书、合同、资质、方案、图片等文件，只返回你有权限看的。找到后用 read_attachment 读内容。'), { query: z.string().describe(tr('文件名、客户、项目或正文里的词')) }, true, async ({ query }) => { const r = await archives.find(a, query, false); return r.hits.length ? r.hits.slice(0, 8).map((h) => ({ id: h.id, title: h.title, customer: h.customer_name, date: h.doc_date, owner: h.owner_name, where: h.where, files: fileList('archive', h.id) })) : tr('没有找到，或者没有给你看的权限。'); });
  tool('list_projects', tr('我能看到的项目，各自的进度和归档清单的完成情况。'), {}, true, () => kb.listProjects(a).map((p) => ({ id: p.id, name: p.name, customer: p.customer_name, status: p.status, lead: p.lead_name, progress: p.progress === null ? null : `${p.progress}%`, tasks: `${p.task_done}/${p.task_total}`, missing: p.checklist.filter((c: any) => !c.ok).map((c: any) => c.label) })));
  return { server: s, print: print.digest('hex').slice(0, 12) };
}

export async function handleMcp(a: Actor, req: IncomingMessage, res: ServerResponse, body: unknown, base: string): Promise<void> {
  const method = (body as { method?: string } | null)?.method, id = sessionOf(req.headers['mcp-session-id']), print = buildServer(a).print;
  // 没连接过、直接发一条调用的小脚本不带协议版本，也不需要通知，照旧回普通 JSON。
  const stale = method === 'tools/call' && (!!id || !!req.headers['mcp-protocol-version']) && outdated(id, print);
  if (method === 'initialize') res.setHeader('mcp-session-id', `${print}-${randomBytes(8).toString('hex')}`);
  if (method === 'tools/list' && id) remember(id, print);
  const { server } = buildServer(a, base, stale);
  // 要在结果前面捎一条通知时，回复得用事件流；平时用普通 JSON。
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: !stale });
  res.on('close', () => { void transport.close(); void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}
