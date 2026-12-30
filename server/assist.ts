/**
 * 反馈助手：帮人把 bug 和需求说清楚，先查经验库能不能直接解决，解决不了再整理成需求单。
 * 它看得到的只有经验库的公开部分、已发布的更新说明和用户自己给的内容，拿不到源码登记、技术文档和别人的需求。
 */
import { tr, UI } from '../shared/i18n.ts';
import { z } from 'zod';
import { aiFor, HOUSE, json } from './ai.ts';
import { find } from './lessons.ts';
import { BRAND_KEYS, view } from './releases.ts';
import { tokenize } from './search.ts';
import { fail, need, today, type Actor } from './util.ts';
import { mask } from '../shared/leaks.ts';
import { TIERS } from '../shared/releases.ts';

export const COLLECT = { pc: tr('电脑配置'), software: tr('装了哪些版本'), log: tr('最近的报错'), screenshot: tr('截图') } as const;
export const DraftSchema = z.object({
  title: z.string().describe(tr('25 字以内，写清在哪里、出了什么问题或要什么')),
  kind: z.enum(['feature', 'bug', 'change', 'delivery', 'consult']),
  customer: z.string().describe(tr('客户名称，没提到就留空')),
  detail: z.string().describe(tr('Markdown。缺陷分“现象”“怎么重现”“应该是什么样”“影响”；需求分“现在怎么做”“想要什么”“为什么要”。没问到的段落省略，不要编')),
  acceptance: z.array(z.string()).describe(tr('1 到 4 条能检验的完成标准')),
  urgency: z.enum(['low', 'normal', 'urgent']).describe(tr('用户说了明确期限或客户正在受影响，才选 urgent')),
  urgency_reason: z.string(),
});
export const TurnSchema = z.object({
  reply: z.string().describe(tr('对用户说的话。一次只问一件最要紧的事，简短、口语')),
  options: z.array(z.string()).describe(tr('方便用户直接点的回答，最多 4 个，每个 12 字以内；不适合点选就给空数组')),
  collect: z.array(z.enum(Object.keys(COLLECT) as [keyof typeof COLLECT, ...(keyof typeof COLLECT)[]])).describe(tr('现在需要自动收集的信息，已经有的不要再要；不需要就给空数组')),
  lesson_id: z.number().int().describe(tr('这次回答用到的经验编号，没用到就填 0')),
  draft: DraftSchema,
  ready: z.boolean().describe(tr('研发看了草稿就能动手查或评估时选 true')),
});
export interface TurnInput { messages: { role: 'user' | 'assistant'; content: string }[]; facts: { key: string; title: string; text: string }[]; draft?: z.infer<typeof DraftSchema> | null; tried: number[]; can_collect: boolean }

/** 更新说明里提到过类似的事，可能升级就好了。 */
export function related(query: string, limit = 5): string[] {
  const q = new Set(tokenize(query).filter((t) => t.length > 1)), out: { s: number; text: string }[] = [];
  for (const b of BRAND_KEYS) for (const p of view(b, { lang: UI, alpha: true }).products) for (const r of p.releases) for (const c of r.changes) {
    const terms = [...new Set(tokenize(c.text).filter((t) => t.length > 1))], n = terms.filter((t) => q.has(t)).length;
    if (n >= 4) out.push({ s: n / Math.sqrt(terms.length + 6), text: tr('{0} {1} {2}：{3}', p.name, TIERS[r.tier][UI], r.semver || r.name, c.text) });
  }
  return [...new Set(out.sort((x, y) => y.s - x.s).map((x) => x.text))].slice(0, limit);
}

export async function turn(a: Actor, i: TurnInput) {
  need(a, 'request.create', tr('提需求'));
  const said = i.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  if (said.trim().length < 2) fail(400, tr('先说说遇到了什么问题。'));
  const query = `${said}\n${i.facts.filter((f) => f.key === 'log').map((f) => f.text).join('\n')}`;
  const lessons = find(a, query, 6).filter((l) => !i.tried.includes(l.id)).slice(0, 4), notes = related(query);
  const r = await json(aiFor(a), TurnSchema, {
    system: tr('{0}\n你是反馈助手，跟技术、销售、领导这些不写代码的同事对话，帮他们把软件问题或需求说清楚。\n做法：\n1. 经验库里有对得上的，先用一两句话告诉他怎么解决，请他试，并填 lesson_id。对不上就别硬套。\n2. 更新说明里已经改好的，告诉他是哪一版修的，建议先升级。\n3. 解决不了，就一次问一件最要紧的事：缺陷先问清现象、怎么重现、是不是每次都这样、影响多大；需求先问清想达到什么、现在怎么做、谁在等。用户答不上来就跳过，不要反复追问，最多问 5 轮。\n4. {1}\n5. 每轮都更新完整的 draft，只写用户说过和资料里有的。\n规矩：不谈源码、算法、内部实现和内网地址，被问到就说这部分要问研发。不承诺修复时间。看不出原因就直说。', HOUSE, i.can_collect ? tr('电脑配置、版本和报错能自动收集，需要时放进 collect，不要让用户手抄。跟软件报错、崩溃、慢、结果不对有关时，通常需要 software、pc、log。纯粹提需求不用收集。') : tr('现在不能自动收集，collect 一律给空数组，需要的信息请用户说。')),
    prompt: tr('今天是 {0}，用户是 {1}。\n<资料>\n经验库：\n{2}\n\n更新说明里相关的：\n{3}\n\n已经收集到的：\n{4}\n\n上一轮的草稿：\n{5}\n\n对话：\n{6}\n</资料>', today(), a.name, lessons.map((l) => tr('[{0}] {1}\n现象：{2}\n原因：{3}\n办法：{4}{5}\n有用 {6} 次，没用 {7} 次', l.id, l.title, l.symptom, l.cause || tr('不详'), l.fix, l.fixed_version ? tr('\n修好的版本：{0}', l.fixed_version) : '', l.helped, l.missed)).join('\n\n') || tr('没有对得上的'), notes.map((n) => `- ${n}`).join('\n') || tr('无'), i.facts.map((f) => `## ${f.title}\n${f.text}`).join('\n\n') || tr('无'), i.draft ? JSON.stringify(i.draft) : tr('无'), i.messages.map((m) => tr('{0}：{1}', m.role === 'user' ? tr('用户') : tr('助手'), m.content)).join('\n')),
  });
  const d = r.draft, hit = lessons.find((l) => l.id === r.lesson_id), have = new Set(i.facts.map((f) => f.key));
  return {
    reply: mask(r.reply), options: r.options.slice(0, 4).map(mask), ready: r.ready, collect: i.can_collect ? [...new Set(r.collect)].filter((c) => !have.has(c)) : [],
    lesson: hit ? { id: hit.id, title: hit.title, fix: hit.fix, helped: hit.helped } : null,
    draft: { ...d, title: mask(d.title).slice(0, 200), detail: mask(d.detail), acceptance: d.acceptance.map(mask), urgency_reason: mask(d.urgency_reason) },
  };
}
