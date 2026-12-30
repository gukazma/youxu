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
        <Bar v={v} size="lg" label="总进度" />
      </div>
      {children}
    </div>
  );
}

function where(t: Task): ReactNode {
  const who = t.assignee_name;
  if (t.status === 'done') return t.released_in ? `${who ?? ''} · 已随 ${t.released_in} 发布` : `${who ?? ''} · ${day(t.done_at)}完成`;
  if (t.status === 'ready') return `${who ?? ''}做完了，${t.release_to ? `预计随 ${t.release_to} 发布` : '等下个版本发布'}`;
  if (t.status === 'cancelled') return '不做了';
  if (t.status === 'review') return `${who ?? ''}做完了，等验证`;
  if (t.blocked_reason) return <span className="text-bad">{who} 卡住了：{t.blocked_reason}</span>;
  if (!who) return '还没定谁来做';
  if (t.status === 'doing') return `${who} · 预计${day(t.eta_end)}完成`;
  if (!t.eta_end) return who;
  return `${t.position ? `排在${who}的第 ${t.position} 件` : who}${t.eta_start ? ` · 预计${day(t.eta_start)}开始` : ''} · 预计${day(t.eta_end)}完成`;
}
/** 每件任务一行，带自己的进度条。notes 打开时附上最近一次的进度说明。 */
export function TaskRows({ list, notes, className }: { list: Task[]; notes?: boolean; className?: string }) {
  return (
    <ul className={cx('rows', className)}>{list.map((t) => (
      <li key={t.id}><Link to={`/task/${t.id}`} className="block row px-5 sm:px-6 py-4">
        <span className="flex items-start gap-3"><span className="min-w-0 flex-1"><span className="font-medium break-words">{t.title}</span><span className="block text-[13px] text-ink-2 break-words">{where(t)}</span></span>{t.late && <Chip tone="bad">会延期</Chip>}<TaskChip t={t} /></span>
        {!['cancelled', 'done'].includes(t.status) && <span className="flex items-center gap-3 mt-2.5"><Bar v={t.progress} bad={!!t.blocked_reason} label={`${t.title}的进度`} /><span className="num text-[13px] w-9 text-right flex-none">{t.progress}%</span></span>}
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
          <div className="min-w-0 flex-1 gallery"><Md>{u.body}</Md><p className="text-[13px] text-ink-2 mt-0.5 break-words">{u.who}{u.via === 'ai' && '（AI 工具）'}{many && ` · ${u.task_title}`} · <When at={u.created_at} /></p></div></li>))}</ol>
      {list.length > 4 && <div className="border-t border-line px-3 py-1.5"><Btn size="sm" kind="ghost" onClick={() => setAll(!all)}>{all ? '只看最近几条' : `再看 ${list.length - 4} 条`}</Btn></div>}
    </div>
  );
}

export function ProgressDialog({ t, open, onClose }: { t: Pick<Task, 'id' | 'progress'>; open: boolean; onClose: () => void }) {
  const [v, setV] = useState(t.progress), [note, setNote] = useState(''), { act, busy } = useAct();
  useEffect(() => { if (open) { setV(Math.min(99, t.progress)); setNote(''); } }, [open]);
  const save = async () => { if (await act(() => api('POST', `/tasks/${t.id}/progress`, { progress: v, note }), '进度已更新')) onClose(); };
  return (
    <Dialog open={open} onClose={onClose} title="更新进度">
      <label className="block mb-4"><span className="flex items-baseline justify-between mb-1"><span className="font-medium">做到哪了</span><span className="num text-2xl font-semibold">{v}%</span></span><input type="range" min={0} max={99} value={v} onChange={(e) => setV(Number(e.target.value))} className="range w-full" style={{ '--v': `${(v / 99) * 100}%` } as CSSProperties} /></label>
      <span className="block font-medium mb-1">刚做完什么，接下来做什么</span>
      <MdBox label="刚做完什么，接下来做什么" rows={4} value={note} onChange={setNote} />
      <p className="text-[13px] text-ink-3 mt-1">提需求的人会直接看到，写他们看得懂的话，也可以放截图。</p>
      <div className="flex justify-end gap-2 mt-4"><Btn onClick={onClose}>取消</Btn><Btn kind="primary" busy={busy} disabled={!note.trim() || uploading(note)} onClick={save}>更新</Btn></div>
    </Dialog>
  );
}
