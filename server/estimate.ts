/** 估工期：参考以往类似的任务实际用了几天，写明理由。工期指从开始到提交验证的工作日。 */
import { z } from 'zod';
import { aiFor, HOUSE, json } from './ai.ts';
import { all, get } from './db.ts';
import { search } from './search.ts';
import { DEFAULT_DAYS } from './tasks.ts';
import { fail, today, type Actor } from './util.ts';

export const half = (n: number) => Math.max(0.5, Math.round(n * 2) / 2);
const middle = (l: number[]) => { const s = [...l].sort((x, y) => x - y); return s.length ? half((s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2) : null; };

export interface Basis { default_days: number; similar: { task_id: number; title: string; who: string | null; estimated: number | null; actual: number; done_at: string }[]; team: { count: number; middle_actual: number | null; longer_than_estimated: number } }
/** 只算真的做完的。当天做完的按半天算。 */
export function basis(a: Actor, text: string, exclude?: number): Basis {
  const similar = search(a, text, { kinds: ['task'], limit: 40, cut: 0.3 }).filter((h) => h.id !== exclude)
    .map((h) => get(`SELECT t.id AS task_id, t.title, u.name AS who, t.estimate_days AS estimated, t.spent_days AS actual, t.done_at FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.id=? AND t.status='done' AND t.started_at IS NOT NULL`, h.id))
    .filter(Boolean).slice(0, 6).map((x) => ({ ...x, actual: half(x.actual) }));
  const past = all<{ e: number | null; s: number }>(`SELECT estimate_days AS e, spent_days AS s FROM tasks WHERE status='done' AND started_at IS NOT NULL ORDER BY done_at DESC LIMIT 60`);
  return { default_days: DEFAULT_DAYS, similar, team: { count: past.length, middle_actual: middle(past.map((x) => x.s)), longer_than_estimated: past.filter((x) => x.e !== null && x.s > x.e).length } };
}
export const basisText = (b: Basis): string => `以往类似的任务：\n${b.similar.map((x) => `- ${x.title}：估 ${x.estimated ?? '没填'} 天，实际 ${x.actual} 天`).join('\n') || '没有类似的'}\n团队最近做完 ${b.team.count} 件${b.team.count ? `，实际用时居中的是 ${b.team.middle_actual} 天，比估的久的有 ${b.team.longer_than_estimated} 件` : ''}。`;
/** 拆任务和单独估工期用同一套说法。 */
export const HOW = `工期指从开始动手到提交验证要几个工作日，包括自己测试，不包括排队和等客户。研发用 AI 编程工具开发，同一个人会同时做几件，不要当成每天只做这一件。有类似的以往任务，就看它实际用了几天，不看当初估了几天。依据不够就估 ${DEFAULT_DAYS} 天，并说明缺什么。`;

const Guess = z.object({
  enough: z.boolean().describe('现有说明够不够估出工期。只有一个标题、看不出要做什么时填 false'),
  days: z.number().describe('工作日，最小 0.5，最多 60'),
  reason: z.string().describe('一两句话：按什么估的，参考了哪件以往任务，最没把握的是什么'),
});
export async function estimate(a: Actor, i: { title: string; detail?: string; acceptance?: string[]; task_id?: number }): Promise<{ days: number; reason: string }> {
  const c = aiFor(a);
  if (!i.title.trim()) fail(400, '先写要做什么，再估工期。');
  const b = basis(a, `${i.title} ${i.detail ?? ''}`, i.task_id);
  const r = await json(c, Guess, {
    system: `${HOUSE}\n估一件任务的工期。${HOW}`,
    prompt: `今天是 ${today()}。\n<资料>\n任务：${i.title}\n说明：${i.detail?.slice(0, 8000) || '无'}\n完成标准：${i.acceptance?.filter((s) => s.trim()).join('；') || '无'}\n\n${basisText(b)}\n</资料>`,
  });
  return r.enough ? { days: Math.min(60, half(r.days)), reason: r.reason.trim() } : { days: DEFAULT_DAYS, reason: `依据不够，先按默认 ${DEFAULT_DAYS} 天。${r.reason.trim()}` };
}
