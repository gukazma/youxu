/** 估工期：参考以往类似的任务实际用了几天，写明理由。工期指从开始到提交验证的工作日。 */
import { tr } from '../shared/i18n.ts';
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
export const basisText = (b: Basis): string => tr('以往类似的任务：\n{0}\n团队最近做完 {1} 件{2}。', b.similar.map((x) => tr('- {0}：估 {1} 天，实际 {2} 天', x.title, x.estimated ?? tr('没填'), x.actual)).join('\n') || tr('没有类似的'), b.team.count, b.team.count ? tr('，实际用时居中的是 {0} 天，比估的久的有 {1} 件', b.team.middle_actual, b.team.longer_than_estimated) : '');
/** 拆任务和单独估工期用同一套说法。 */
export const HOW = tr('工期指从开始动手到提交验证要几个工作日，包括自己测试，不包括排队和等客户。研发用 AI 编程工具开发，同一个人会同时做几件，不要当成每天只做这一件。有类似的以往任务，就看它实际用了几天，不看当初估了几天。依据不够就估 {0} 天，并说明缺什么。', DEFAULT_DAYS);

const Guess = z.object({
  enough: z.boolean().describe(tr('现有说明够不够估出工期。只有一个标题、看不出要做什么时填 false')),
  days: z.number().describe(tr('工作日，最小 0.5，最多 60')),
  reason: z.string().describe(tr('一两句话：按什么估的，参考了哪件以往任务，最没把握的是什么')),
});
export async function estimate(a: Actor, i: { title: string; detail?: string; acceptance?: string[]; task_id?: number }): Promise<{ days: number; reason: string }> {
  const c = aiFor(a);
  if (!i.title.trim()) fail(400, tr('先写要做什么，再估工期。'));
  const b = basis(a, `${i.title} ${i.detail ?? ''}`, i.task_id);
  const r = await json(c, Guess, {
    system: tr('{0}\n估一件任务的工期。{1}', HOUSE, HOW),
    prompt: tr('今天是 {0}。\n<资料>\n任务：{1}\n说明：{2}\n完成标准：{3}\n\n{4}\n</资料>', today(), i.title, i.detail?.slice(0, 8000) || tr('无'), i.acceptance?.filter((s) => s.trim()).join(tr('；')) || tr('无'), basisText(b)),
  });
  return r.enough ? { days: Math.min(60, half(r.days)), reason: r.reason.trim() } : { days: DEFAULT_DAYS, reason: tr('依据不够，先按默认 {0} 天。{1}', DEFAULT_DAYS, r.reason.trim()) };
}
