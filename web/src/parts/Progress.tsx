import { tr } from '../../../shared/i18n.ts';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api, day, useAct, type Task } from '../lib.ts';
import { Bar, Btn, Chip, cx, Dialog, Md, MdBox, TaskChip, uploading, When } from '../ui.tsx';

export interface Update { id: number; body: string; via: string; progress: number; created_at: string; who: string; task_id: number; task_title: string }

/** 一眼看到总进度：大数字、条、一句现状。 */
export function Overall({ v, text, right, children }: { v: number; text: ReactNode; right?: ReactNode; children?: ReactNode }) {
  return (
    <div className="card">
      <div className="px-5 sm:px-6 pt-6 pb-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5 mb-4"><span className="fig text-[50px] leading-none font-semibold">{v}<span className="text-2xl font-medium text-ink-3 ml-0.5">%</span></span><span className="text-ink-2">{text}</span>{right && <span className="text-ink-2 ml-auto">{right}</span>}</div>
        <Bar v={v} size="lg" label={tr('总进度')} />
      </div>
      {children}
    </div>
  );
}

function where(t: Task): ReactNode {
  const who = t.assignee_name;
  if (t.status === 'done') return t.released_in ? tr('{0} · 已随 {1} 发布', who ?? '', t.released_in) : tr('{0} · {1}完成', who ?? '', day(t.done_at));
  if (t.status === 'ready') return tr('{0}做完了，{1}', who ?? '', t.release_to ? tr('预计随 {0} 发布', t.release_to) : tr('等下个版本发布'));
  if (t.status === 'cancelled') return tr('不做了');
  if (t.status === 'review') return tr('{0}做完了，等验证', who ?? '');
  if (t.blocked_reason) return <span className="text-bad">{who} {tr('卡住了：')}{t.blocked_reason}</span>;
  if (!who) return tr('还没定谁来做');
  if (t.status === 'doing') return tr('{0} · 预计{1}完成', who, day(t.eta_end));
  if (!t.eta_end) return who;
  return tr('{0}{1} · 预计{2}完成', t.position ? tr('排在{0}的第 {1} 件', who, t.position) : who, t.eta_start ? tr(' · 预计{0}开始', day(t.eta_start)) : '', day(t.eta_end));
}
/** 每件任务一行，带自己的进度条。notes 打开时附上最近一次的进度说明。 */
export function TaskRows({ list, notes, className }: { list: Task[]; notes?: boolean; className?: string }) {
  return (
    <ul className={cx('rows', className)}>{list.map((t) => (
      <li key={t.id}><Link to={`/task/${t.id}`} className="block row px-5 sm:px-6 py-4">
        <span className="flex items-start gap-3"><span className="min-w-0 flex-1"><span className="font-medium break-words">{t.title}</span><span className="block text-[13px] text-ink-2 break-words">{where(t)}</span></span>{t.late && <Chip tone="bad">{tr('会延期')}</Chip>}<TaskChip t={t} /></span>
        {!['cancelled', 'done'].includes(t.status) && <span className="flex items-center gap-3 mt-2.5"><Bar v={t.progress} bad={!!t.blocked_reason} label={tr('{0}的进度', t.title)} /><span className="num text-[13px] w-9 text-right flex-none">{t.progress}%</span></span>}
        {notes && t.last_note && t.reported_at && !['cancelled', 'done'].includes(t.status) && <span className="block text-[13px] text-ink-2 mt-1 line-clamp-2">{t.last_note} <When at={t.reported_at} /></span>}
      </Link></li>))}</ul>
  );
}

/** 进度动态：每次更新做到了哪里。 */
export function Updates({ list, many }: { list: Update[]; many: boolean }) {
  const [all, setAll] = useState(false), show = all ? list : list.slice(0, 4);
  return (
    <div className="card">
      <ol className="rows">{show.map((u) => (
        <li key={u.id} className="flex gap-4 px-5 sm:px-6 py-4"><span className="num font-semibold text-base leading-[23px] text-brand-ink w-11 flex-none">{u.progress}%</span>
          <div className="min-w-0 flex-1 gallery"><Md>{u.body}</Md><p className="text-[13px] text-ink-2 mt-0.5 break-words">{u.who}{u.via === 'ai' && tr('（AI 工具）')}{many && ` · ${u.task_title}`} · <When at={u.created_at} /></p></div></li>))}</ol>
      {list.length > 4 && <div className="border-t border-line px-3 py-1.5"><Btn size="sm" kind="ghost" onClick={() => setAll(!all)}>{all ? tr('只看最近几条') : tr('再看 {0} 条', list.length - 4)}</Btn></div>}
    </div>
  );
}

export function ProgressDialog({ t, open, onClose }: { t: Pick<Task, 'id' | 'progress'>; open: boolean; onClose: () => void }) {
  const [v, setV] = useState(t.progress), [note, setNote] = useState(''), { act, busy } = useAct();
  useEffect(() => { if (open) { setV(Math.min(99, t.progress)); setNote(''); } }, [open]);
  const save = async () => { if (await act(() => api('POST', `/tasks/${t.id}/progress`, { progress: v, note }), tr('进度已更新'))) onClose(); };
  return (
    <Dialog open={open} onClose={onClose} title={tr('更新进度')}>
      <label className="block mb-4"><span className="flex items-baseline justify-between mb-1"><span className="font-medium">{tr('做到哪了')}</span><span className="num text-2xl font-semibold">{v}%</span></span><input type="range" min={0} max={99} value={v} onChange={(e) => setV(Number(e.target.value))} className="range w-full" style={{ '--v': `${(v / 99) * 100}%` } as CSSProperties} /></label>
      <span className="block font-medium mb-1">{tr('刚做完什么，接下来做什么')}</span>
      <MdBox label={tr('刚做完什么，接下来做什么')} rows={4} value={note} onChange={setNote} />
      <p className="text-[13px] text-ink-3 mt-1">{tr('提需求的人会直接看到，写他们看得懂的话，也可以放截图。')}</p>
      <div className="flex justify-end gap-2 mt-4"><Btn onClick={onClose}>{tr('取消')}</Btn><Btn kind="primary" busy={busy} disabled={!note.trim() || uploading(note)} onClick={save}>{tr('更新')}</Btn></div>
    </Dialog>
  );
}
