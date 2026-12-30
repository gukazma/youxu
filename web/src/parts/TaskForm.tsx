import { tr } from '../../../shared/i18n.ts';
import { useState } from 'react';
import { api, PRIORITY, useAct, useApi, useBoot, useCan } from '../lib.ts';
import { AiBtn, Btn, Field, Lines, MdBox, Pick, uploading } from '../ui.tsx';

/** 没估过的先按 5 个工作日，和服务器上的一致。 */
export const DEFAULT_DAYS = 5;
export const num = (s: string): number | null => (s.trim() === '' || Number.isNaN(Number(s)) ? null : Number(s));

/** 新建或编辑任务。负责人和顺序在排期里调整。 */
export function TaskForm({ task, projectId, onDone }: { task?: any; projectId?: number; onDone: () => void }) {
  const { people, workers } = useBoot(), manage = useCan()('queue.manage'), { act, busy } = useAct();
  const projects = useApi<any[]>('/projects').data ?? [];
  const [f, set] = useState({ title: task?.title ?? '', detail: task?.detail ?? '', acceptance: (task?.acceptance ?? []).map((x: any) => x.text) as string[], project_id: (task?.project_id ?? projectId ?? null) as number | null, assignee_id: null as number | null, priority: task?.priority ?? 2, estimate_days: String(task?.estimate_days ?? DEFAULT_DAYS), estimate_note: (task?.estimate_note ?? '') as string, due_date: task?.due_date ?? '' });
  const up = (o: Partial<typeof f>) => set((x) => ({ ...x, ...o })), [thinking, setThinking] = useState(false);
  const guess = async () => { setThinking(true); try { const r = await act(() => api('POST', '/ai/estimate', { title: f.title, detail: f.detail, acceptance: f.acceptance.filter((s) => s.trim()), ...(task ? { task_id: task.id } : {}) })); if (r) up({ estimate_days: String(r.days), estimate_note: r.reason }); } finally { setThinking(false); } };
  const save = async () => {
    const lines = f.acceptance.filter((s) => s.trim());
    const base = { title: f.title, detail: f.detail, estimate_days: num(f.estimate_days), estimate_note: f.estimate_note.slice(0, 500) };
    const boss = { project_id: f.project_id, priority: f.priority, due_date: f.due_date || null };
    const r = await act(() => task
      ? api('PATCH', `/tasks/${task.id}`, { ...base, ...(manage ? boss : {}), acceptance: lines.map((text) => ({ text, done: task.acceptance.find((x: any) => x.text === text)?.done ?? false })) })
      : api('POST', '/tasks', { ...base, ...boss, assignee_id: f.assignee_id, acceptance: lines }), task ? tr('已保存') : tr('任务已加入排期'));
    if (r) onDone();
  };
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Field label={tr('要做什么')}><input className="field" autoFocus required maxLength={200} value={f.title} onChange={(e) => up({ title: e.target.value })} /></Field>
      <div><span className="block font-medium mb-1">{tr('说明')}</span><MdBox label={tr('说明')} rows={5} value={f.detail} onChange={(detail) => up({ detail })} /></div>
      <Field label={tr('完成标准')} hint={tr('每行一条')}><Lines value={f.acceptance} onChange={(acceptance) => up({ acceptance })} /></Field>
      <div className="rounded-xl bg-sunken/70 p-4">
        <div className="flex items-end gap-3"><div className="w-36"><Field label={tr('工期（工作日）')}><input className="field num" type="number" min="0.5" step="0.5" value={f.estimate_days} onChange={(e) => up({ estimate_days: e.target.value, estimate_note: '' })} /></Field></div><AiBtn busy={thinking} disabled={!f.title.trim()} onClick={guess}>{thinking ? tr('正在估') : tr('让 AI 估')}</AiBtn></div>
        <div className="mt-3"><Field label={tr('按什么估的')}><input className="field" maxLength={500} placeholder={tr('比如：上次类似的导出做了 3 天')} value={f.estimate_note} onChange={(e) => up({ estimate_note: e.target.value })} /></Field></div>
        <p className="text-[13px] text-ink-3 mt-2">{tr('从开始做到提交验证的天数，不含排队。同时做几件时各算各的。')}</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        {manage && <>
          <Field label={tr('截止日期')}><input className="field" type="date" value={f.due_date} onChange={(e) => up({ due_date: e.target.value })} /></Field>
          <Field label={tr('项目')}><Pick value={f.project_id} empty={tr('不属于项目')} options={projects.filter((p) => p.status !== 'archived' || p.id === f.project_id).map((p) => [p.id, p.name])} onChange={(v) => up({ project_id: v ? Number(v) : null })} /></Field>
          <Field label={tr('优先级')}><Pick value={f.priority} options={PRIORITY.map((n, i) => [i, n])} onChange={(v) => up({ priority: Number(v) })} /></Field>
          {!task && <Field label={tr('派给')} hint={tr('排在他队列的最后')}><Pick value={f.assignee_id} empty={tr('先不分配')} options={people.filter((p) => p.active && workers.includes(p.id)).map((p) => [p.id, p.name])} onChange={(v) => up({ assignee_id: v ? Number(v) : null })} /></Field>}
        </>}
      </div>
      <div className="flex justify-end gap-2"><Btn onClick={onDone}>{tr('取消')}</Btn><Btn type="submit" kind="primary" busy={busy} disabled={!f.title.trim() || uploading(f.detail)}>{task ? tr('保存') : tr('加入排期')}</Btn></div>
    </form>
  );
}
