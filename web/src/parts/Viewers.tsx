/** 谁能看：默认只有相关的人、领导和管理员，另外可以指定。 */
import { tr } from '../../../shared/i18n.ts';
import { Eye, UserPlus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, useAct, useBoot } from '../lib.ts';
import { Avatar, Btn, cx, Dialog, Section } from '../ui.tsx';

export interface Sharing { viewers: { id: number; name: string }[]; can_share: boolean }
const WHO = { task: tr('负责人、提这个需求的人、领导和管理员'), request: tr('提出人、正在做它的人、领导和管理员'), project: tr('负责人、领导和管理员。在里面有任务或需求的人，只看到自己的那部分') };

export function Viewers({ entity, id, s }: { entity: keyof typeof WHO; id: number; s: Sharing }) {
  const { people, me } = useBoot(), [open, setOpen] = useState(false), [ids, setIds] = useState<number[]>([]), [q, setQ] = useState(''), { act, busy } = useAct();
  useEffect(() => { if (open) { setIds(s.viewers.map((v) => v.id)); setQ(''); } }, [open]);
  const list = people.filter((p) => p.active && p.id !== me.id && (!q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase())));
  return (
    <Section title={tr('谁能看')} right={s.can_share && <Btn size="sm" icon={<UserPlus size={14} />} onClick={() => setOpen(true)}>{tr('指定')}</Btn>}>
      <div className="card p-5"><p className="flex gap-2 text-ink-2"><Eye size={16} className="flex-none mt-[3px] text-ink-3" /><span>{WHO[entity]}</span></p>
        {!!s.viewers.length && <div className="mt-3 pt-3 border-t border-line"><p className="text-[13px] text-ink-3 mb-2">{tr('另外指定了')}</p><div className="flex flex-wrap gap-x-4 gap-y-2">{s.viewers.map((v) => <span key={v.id} className="inline-flex items-center gap-1.5"><Avatar name={v.name} size={22} />{v.name}</span>)}</div></div>}</div>
      <Dialog open={open} onClose={() => setOpen(false)} title={tr('指定谁能看')}>
        <p className="text-ink-2 mb-4">{tr('勾上的人能打开它，也能看到进度、讨论和附件，但不能改。去掉勾，他马上就看不到了。')}</p>
        {people.length > 12 && <input type="search" aria-label={tr('找人')} className="field mb-3" placeholder={tr('按名字找')} value={q} onChange={(e) => setQ(e.target.value)} />}
        <ul className="card rows max-h-[44vh] !overflow-y-auto">{list.map((p) => { const on = ids.includes(p.id); return <li key={p.id}><label className={cx('row flex items-center gap-3 px-4 py-2.5 cursor-pointer', on && 'bg-brand-soft')}><input type="checkbox" checked={on} onChange={() => setIds(on ? ids.filter((x) => x !== p.id) : [...ids, p.id])} /><Avatar name={p.name} size={26} /><span className="min-w-0 break-words">{p.name}{p.title && <span className="text-[13px] text-ink-3 ml-2">{p.title}</span>}</span></label></li>; })}{!list.length && <li className="px-4 py-5 text-center text-ink-3">{tr('没有找到这个人。')}</li>}</ul>
        <div className="flex justify-end gap-2 mt-4"><Btn onClick={() => setOpen(false)}>{tr('取消')}</Btn><Btn kind="primary" busy={busy} onClick={async () => { if (await act(() => api('POST', '/share', { entity, id, user_ids: ids }), tr('已保存'))) setOpen(false); }}>{tr('保存')}</Btn></div>
      </Dialog>
    </Section>
  );
}
