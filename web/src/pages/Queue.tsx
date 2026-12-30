import { tr } from '../../../shared/i18n.ts';
import { closestCorners, DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDroppable, useSensor, useSensors, type DragEndEvent, type DragOverEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, day, useAct, useApi, useBoot, useCan, type Task } from '../lib.ts';
import { InterruptCard } from '../parts/Interrupt.tsx';
import { Waiting } from '../parts/Ship.tsx';
import { TaskRows } from '../parts/Progress.tsx';
import { TaskForm } from '../parts/TaskForm.tsx';
import { Avatar, Bar, Btn, Chip, cx, Dialog, Empty, Loading, Page, Section, When } from '../ui.tsx';

interface Board { wip_limit: number; every: boolean; shared: Task[]; pool: Task[]; review: Task[]; ready: (Task & { can_release: boolean })[]; people: { id: number; name: string; title: string; tasks: Task[]; doing: number; until: string | null }[]; interrupts: any[] }
type Cols = Record<string, number[]>;

export function Queue() {
  const q = useApi<Board>('/queue', 15_000), can = useCan(), manage = can('queue.manage'), { act } = useAct(), { me } = useBoot();
  const [cols, setCols] = useState<Cols>({}), [drag, setDrag] = useState<number | null>(null), [add, setAdd] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const b = q.data;
  const byId = useMemo(() => new Map([...(b?.pool ?? []), ...(b?.people.flatMap((p) => p.tasks) ?? [])].map((t) => [t.id, t])), [b]);
  useEffect(() => { if (b && drag === null) setCols(Object.fromEntries([['pool', b.pool.map((t) => t.id)], ...b.people.map((p) => [`p${p.id}`, p.tasks.filter((t) => t.status !== 'doing').map((t) => t.id)])])); }, [b, drag]);
  if (!b) return <Loading q={q} />;

  const colOf = (id: string | number) => (typeof id === 'string' ? id : Object.keys(cols).find((c) => cols[c].includes(id)));
  const over = ({ active, over: o }: DragOverEvent) => {
    if (!o) return;
    const from = colOf(active.id), to = colOf(o.id);
    if (!from || !to || from === to) return;
    setCols((c) => { const dst = c[to].filter((x) => x !== active.id), i = typeof o.id === 'number' ? dst.indexOf(o.id) : dst.length; dst.splice(i < 0 ? dst.length : i, 0, active.id as number); return { ...c, [from]: c[from].filter((x) => x !== active.id), [to]: dst }; });
  };
  const end = async ({ active, over: o }: DragEndEvent) => {
    const id = active.id as number, col = colOf(id);
    if (!o || !col) { setDrag(null); return; }
    const list = [...cols[col]], at = list.indexOf(id), to = typeof o.id === 'number' && list.includes(o.id) ? list.indexOf(o.id) : at;
    list.splice(at, 1); list.splice(to, 0, id);
    setCols((c) => ({ ...c, [col]: list }));
    const t = byId.get(id)!, was = col === 'pool' ? b.pool.map((x) => x.id) : b.people.find((p) => `p${p.id}` === col)!.tasks.filter((x) => x.status !== 'doing').map((x) => x.id);
    const assignee = col === 'pool' ? null : Number(col.slice(1));
    if (t.assignee_id !== assignee || was.join() !== list.join()) await act(() => api('POST', `/tasks/${id}/move`, { assignee_id: assignee, index: to }));
    setDrag(null);
  };
  const people = manage ? b.people : [...b.people].sort((x, y) => Number(y.id === me.id) - Number(x.id === me.id));
  const pool = <Column id="pool" title={tr('待分配')} sub={manage && b.pool.length ? tr('拖到某个人的队列里') : tr('还没定谁来做')} ids={cols.pool ?? []} byId={byId} manage={manage} empty={tr('没有待分配的任务')} />;
  return (
    <Page wide title={tr('排期')} sub={!b.every ? tr('这里只有你自己的，和跟你有关的。{0}', b.people.length ? tr('可以同时做几件，最多 {0} 件。', b.wip_limit) : '') : tr('{0}，没开始的排在下面。{1}', b.wip_limit > 1 ? tr('每人可以同时做几件，最多 {0} 件', b.wip_limit) : tr('每人一次做一件'), manage ? tr('拖动卡片可以改顺序或换人。') : tr('想让某一件排到前面，打开它申请插队。'))} actions={manage && <Btn icon={<Plus size={16} />} onClick={() => setAdd(true)}>{tr('加任务')}</Btn>}>
      {!!b.interrupts.length && <Section title={tr('Queue.tsx#attr|插队申请')} count={b.interrupts.length}><div className={cx('grid gap-3 items-start max-w-[1180px]', b.interrupts.length > 1 && 'lg:grid-cols-2')}>{b.interrupts.map((i) => <InterruptCard key={i.id} it={i} wide={b.interrupts.length === 1} />)}</div></Section>}
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={(e) => setDrag(e.active.id as number)} onDragOver={over} onDragEnd={end} onDragCancel={() => setDrag(null)}>
        <div className="flex gap-4 overflow-x-auto pb-6 -mx-4 px-4 sm:-mx-9 sm:px-9 items-start">
          {manage && pool}
          {people.map((p) => {
            const doing = p.tasks.filter((t) => t.status === 'doing'), wait = p.tasks.length - doing.length;
            return <Column key={p.id} id={`p${p.id}`} title={p.name} sub={p.until ? tr('{0}，{1}全部做完', [doing.length && tr('在做 {0} 件', doing.length), wait && tr('排队 {0} 件', wait)].filter(Boolean).join(tr('，')), day(p.until)) : tr('空闲，可以派活')} ids={cols[`p${p.id}`] ?? []} byId={byId} manage={manage} start={doing.length} empty={doing.length ? tr('没有排队的') : tr('队列是空的')}
              top={doing.map((t, i) => <Link key={t.id} to={`/task/${t.id}`} className="now lift block rounded-[14px] p-4"><span className="contour opacity-25" /><span className="relative flex gap-3"><span className="fig text-2xl leading-7 w-5 text-center flex-none font-medium">{i + 1}</span><span className="min-w-0 flex-1"><span className="block font-semibold break-words">{t.title}</span><span className="block text-[13px] text-white/80 mt-0.5">{tr('正在做 · 预计')}{day(t.eta_end)}{tr('jsx|完成')}{t.late && tr('，晚于{0}', day(t.due_date))}</span><span className="flex items-center gap-2.5 mt-3"><Bar v={t.progress} inv /><span className="num text-[13px]">{t.progress}%</span></span></span></span></Link>)} />;
          })}
          {!manage && b.pool.length > 0 && pool}
          {b.every && !b.people.length && <Empty>{tr('还没有能承接任务的人。管理员在后台给研发加上“研发”角色后，这里会出现他们的队列。')}</Empty>}
        </div>
        <DragOverlay>{drag !== null && byId.get(drag) && <div className="card !rounded-[14px] p-4 !shadow-[var(--shadow)] rotate-2 w-[284px]"><CardBody t={byId.get(drag)!} n={null} /></div>}</DragOverlay>
      </DndContext>
      {!!b.shared.length && <Section title={tr('跟你有关的')} count={b.shared.length} className={cx('max-w-[1180px]', !!b.people.length && 'mt-4')}><div className="card"><TaskRows notes list={b.shared} /></div></Section>}
      {!b.every && !b.people.length && !b.shared.length && !b.review.length && !b.ready.length && <Empty>{tr('现在没有跟你有关的任务。你提的需求排期以后，会出现在这里。')}</Empty>}
      {!!b.review.length && <Section title={tr('做完了，等验证')} count={b.review.length} className="mt-4"><ul className="card rows max-w-[1180px]">{b.review.map((t) => <li key={t.id}><Link to={`/task/${t.id}`} className="flex items-center gap-3 row px-5 py-3"><span className="min-w-0 flex-1 break-words"><span className="font-medium">{t.title}</span><span className="block text-[13px] text-ink-2">{t.assignee_name}{t.project_name && ` · ${t.project_name}`}</span></span><When at={t.submitted_at!} /></Link></li>)}</ul></Section>}
      <Waiting list={b.ready} who className="mt-4 max-w-[1180px]" />
      <Dialog open={add} onClose={() => setAdd(false)} title={tr('加任务')} width={640}><TaskForm onDone={() => setAdd(false)} /></Dialog>
    </Page>
  );
}
function Column({ id, title, sub, ids, byId, manage, top, start = 0, empty }: { id: string; title: string; sub: string; ids: number[]; byId: Map<number, Task>; manage: boolean; top?: ReactNode; start?: number; empty: string }) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled: !manage });
  const items = ids.filter((x) => byId.has(x));
  return (
    <section aria-label={tr('{0}的队列', title)} className="w-[300px] flex-none">
      <header className="flex items-center gap-3 px-1.5 mb-3 min-h-11">{id !== 'pool' && <Avatar name={title} size={36} />}<div className="min-w-0"><h2 className="font-semibold text-[15px] leading-6">{title}</h2><p className="text-[13px] leading-5 text-ink-2">{sub}</p></div></header>
      <div ref={setNodeRef} className={cx('rounded-[20px] p-2 space-y-2 min-h-24 transition-colors', isOver ? 'bg-brand-soft' : 'bg-sunken')}>
        {top}
        <SortableContext items={items} strategy={verticalListSortingStrategy}>{items.map((x, i) => <Card key={x} t={byId.get(x)!} n={id === 'pool' ? null : start + i + 1} manage={manage} />)}</SortableContext>
        {!items.length && <p className="text-center text-[13px] text-ink-3 py-5">{empty}</p>}
      </div>
    </section>
  );
}
function Card({ t, n, manage }: { t: Task; n: number | null; manage: boolean }) {
  const nav = useNavigate(), s = useSortable({ id: t.id, disabled: !manage });
  return (
    <div ref={s.setNodeRef} style={{ transform: CSS.Transform.toString(s.transform), transition: s.transition }} {...s.attributes} {...s.listeners} role="link" tabIndex={0} aria-roledescription={manage ? tr('可拖动的任务') : undefined}
      onClick={() => nav(`/task/${t.id}`)} onKeyDown={(e) => { if (e.key === 'Enter') nav(`/task/${t.id}`); else (s.listeners as any)?.onKeyDown?.(e); }}
      className={cx('card lift !rounded-[14px] p-4 cursor-pointer touch-manipulation', s.isDragging && 'opacity-30')}><CardBody t={t} n={n} /></div>
  );
}
function CardBody({ t, n }: { t: Task; n: number | null }) {
  const tag = t.blocked_reason ? <Chip tone="bad">{tr('卡住')}</Chip> : t.status === 'paused' ? <Chip tone="jump">{tr('被打断')}</Chip> : null;
  return (
    <div className="flex gap-3">
      {n !== null && <span className="fig text-2xl leading-7 w-5 text-center flex-none text-ink-3">{n}</span>}
      <div className="min-w-0 flex-1"><p className="font-medium break-words">{t.title}</p>
        <p className="flex justify-between gap-3 text-[13px] text-ink-2 mt-0.5"><span className="truncate min-w-0">{t.project_name}</span><span className="whitespace-nowrap">{t.eta_end ? tr('{0}完成', day(t.eta_end)) : t.estimate_days && tr('工期 {0} 天', t.estimate_days)}</span></p>
        {t.blocked_reason && <p className="text-[13px] text-bad break-words">{t.blocked_reason}</p>}
        {(tag || t.late || !!t.inserted || !!t.pending_interrupt) && <div className="flex flex-wrap gap-1.5 mt-2.5">{tag}{t.late && <Chip tone="bad">{tr('晚于')}{day(t.due_date)}</Chip>}{!!t.inserted && <Chip tone="jump">{tr('插队')}</Chip>}{!!t.pending_interrupt && <Chip tone="jump">{tr('申请插队中')}</Chip>}</div>}
      </div>
    </div>
  );
}
