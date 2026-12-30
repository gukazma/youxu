import { tr } from '../../../shared/i18n.ts';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, day, useAct, useApi, useCan, type Task } from '../lib.ts';
import { AskText, Btn, Chip, Choice, cx, Dialog, Field, When } from '../ui.tsx';

type Mode = 'after' | 'now';
const MODES: [Mode, string][] = [['after', tr('排到最前面')], ['now', tr('现在就做')]];

/** 把插队的代价摆出来：谁会往后推，推到哪天。 */
export function Impact({ taskId, mode }: { taskId: number; mode: Mode }) {
  const { data } = useApi<{ target_eta: string | null; target_before: string | null; doing: { id: number; title: string } | null; moved: { id: number; title: string; from: string; to: string; due_date: string | null; becomes_late: boolean }[] }>(`/tasks/${taskId}/impact?mode=${mode}`);
  if (!data) return <div className="h-20" />;
  return (
    <div className="rounded-xl bg-sunken/80 px-4 py-3.5 text-[13px]">
      <p>{data.target_before === data.target_eta ? <>{tr('他手上还有空位，这件仍是')}<b className="font-semibold">{day(data.target_eta)}</b>{tr('完成。')}</> : <>{tr('这件会从')}<b className="font-semibold">{day(data.target_before)}</b>{tr('提前到')}<b className="font-semibold">{day(data.target_eta)}</b>{tr('完成。')}</>}{mode === 'now' && data.doing && <>{tr('他手上满了，正在做的“')}{data.doing.title}{tr('”会被停下。')}</>}</p>
      {data.moved.length ? <><p className="mt-1.5 text-ink-2">{tr('往后推的有')} {data.moved.length} {tr('件：')}</p><ul className="mt-0.5 space-y-0.5">{data.moved.map((m) => <li key={m.id} className="flex gap-2 justify-between"><span className="min-w-0 break-words">{m.title}</span><span className="whitespace-nowrap text-ink-2">{day(m.from)} → {day(m.to)}{m.becomes_late && <b className="text-bad font-semibold"> {tr('会误期')}</b>}</span></li>)}</ul></> : <p className="mt-1 text-ink-2">{tr('不会推迟其他任务。')}</p>}
    </div>
  );
}
export function InterruptDialog({ t, open, onClose }: { t: Pick<Task, 'id' | 'title' | 'assignee_name'>; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState(''), [mode, setMode] = useState<Mode>('after'), { act, busy } = useAct(), direct = useCan()('interrupt.approve');
  return (
    <Dialog open={open} onClose={onClose} title={tr('申请插队')}>
      <div className="space-y-4">
        <p className="text-ink-2">{tr('让')} {t.assignee_name} {tr('先做“')}{t.title}{tr('”。')}</p>
        <Field label={tr('为什么必须现在做')} hint={tr('写清楚不做会怎样、最晚哪天要。批准的人靠它判断。')}><textarea autoFocus className="field" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <div><span className="block font-medium mb-1">{tr('什么时候插进来')}</span><Choice label={tr('什么时候插进来')} value={mode} onChange={setMode} items={MODES} /></div>
        <Impact taskId={t.id} mode={mode} />
        <div className="flex justify-end gap-2"><Btn onClick={onClose}>{tr('取消')}</Btn><Btn kind="primary" busy={busy} disabled={reason.trim().length < 4} onClick={async () => { if (await act(() => api('POST', `/tasks/${t.id}/interrupt`, { reason, mode }), direct ? tr('已插到前面') : tr('已提交，等批准'))) onClose(); }}>{direct ? tr('确认插队') : tr('提交申请')}</Btn></div>
      </div>
    </Dialog>
  );
}
export function InterruptCard({ it, wide }: { it: any; wide?: boolean }) {
  const [mode, setMode] = useState<Mode>(it.mode ?? 'after'), [no, setNo] = useState(false), { act, busy } = useAct(), approve = useCan()('interrupt.approve');
  const decide = (ok: boolean, note = '') => api('POST', `/interrupts/${it.id}/decide`, { ok, mode, note });
  return (
    <div className={cx('card p-5 sm:p-6', wide && approve && 'lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-8')}>
      <div className="mb-3">
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2 mb-1.5"><Chip tone="jump">{tr('插队申请')}</Chip><span>{it.requester}{tr('想让')}{it.assignee_name}{tr('先做 ·')} <When at={it.created_at} /></span></p>
        <Link to={`/task/${it.task_id}`} className="font-semibold text-lg leading-7 hover:underline underline-offset-4 break-words">{it.title}</Link>
        <p className="mt-0.5 break-words">{it.reason}</p>
      </div>
      {approve ? <div>
        <div className="mb-3"><Choice label={tr('什么时候插进来')} value={mode} onChange={setMode} items={MODES} /></div>
        <Impact taskId={it.task_id} mode={mode} />
        <div className="flex gap-2 mt-3"><Btn kind="primary" busy={busy} onClick={() => act(() => decide(true), tr('已同意插队'))}>{tr('同意插队')}</Btn><Btn onClick={() => setNo(true)}>{tr('按原顺序做')}</Btn></div>
        <AskText open={no} onClose={() => setNo(false)} title={tr('按原顺序做')} label={tr('告诉申请人原因')} action={tr('不同意插队')} onOk={(s) => decide(false, s)} />
      </div> : <p className="text-[13px] text-ink-3">{tr('等领导批准。')}</p>}
    </div>
  );
}
