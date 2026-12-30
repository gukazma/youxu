import { tr, UI, LOCALE } from '../../../shared/i18n.ts';
import { ArrowRight, Check, CircleAlert, Clock, FileWarning } from 'lucide-react';
import { BRANDS, TIERS, type Brand, type Tier } from '../../../shared/releases.ts';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router';
import { day, useApi, useBoot, useCan, type Req, type Task } from '../lib.ts';
import { LatestExplore } from './Explore.tsx';
import { InterruptCard } from '../parts/Interrupt.tsx';
import { Waiting } from '../parts/Ship.tsx';
import { TaskActions } from '../parts/TaskActions.tsx';
import { Avatar, Bar, Btn, Chip, cx, Empty, Loading, Page, ReqChip, Section, TaskChip, When } from '../ui.tsx';

interface HomeData { queue: Task[]; ready: Task[]; to_review: Task[]; my_requests: Req[]; triage: Req[]; interrupts: any[]; late: Task[]; blocked: Task[]; missing: { id: number; name: string; check_message: string }[] }

export function Home() {
  const { me } = useBoot(), can = useCan(), q = useApi<HomeData>('/home', 20_000);
  if (!q.data) return <Loading q={q} />;
  const d = q.data, worker = can('task.work'), lead = can('queue.manage');
  const decide = d.triage.length + d.interrupts.length;
  const hour = new Date().getHours();
  const hello = tr('{0}，{1}', hour < 11 ? tr('早上好') : hour < 14 ? tr('中午好') : hour < 18 ? tr('下午好') : tr('晚上好'), me.name);
  const risk = d.late.length + d.blocked.length + d.missing.length;
  return (
    <Page title={hello} sub={tr('{0}月{1}日 {2}', new Date().getMonth() + 1, new Date().getDate(), new Date().toLocaleDateString(LOCALE, { weekday: 'long' }))}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <div>
          {worker && (d.queue.length > 0 || !lead) && <MyQueue tasks={d.queue} />}
          <Waiting list={d.ready} />
          {(can('request.triage') || can('interrupt.approve')) && (
            <Section title={tr('等你决定')} count={decide || undefined} right={d.triage.length > 5 && <Link className="link" to="/requests">{tr('查看全部')}</Link>}>
              {decide ? <div className="space-y-3">
                {d.interrupts.map((i) => <InterruptCard key={i.id} it={i} />)}
                {!!d.triage.length && <ul className="card rows">{d.triage.slice(0, 5).map((r) => (
                  <li key={r.id}><Link to={`/request/${r.id}`} className="flex items-center gap-3 row px-5 py-3.5">
                    <span className="min-w-0 flex-1"><span className="font-medium block break-words">{r.title}</span><span className="text-[13px] text-ink-2">{r.submitter_name}{r.customer_name && ` · ${r.customer_name}`} · <When at={r.created_at} /></span></span>
                    {r.urgency === 'urgent' && <Chip tone="bad">{tr('紧急')}</Chip>}<span className="hidden sm:inline-flex items-center gap-1 text-ink font-medium whitespace-nowrap">{tr('去评审')}<ArrowRight size={15} /></span>
                  </Link></li>))}</ul>}
              </div> : <Empty>{tr('没有要你决定的事。')}</Empty>}
            </Section>
          )}
          {lead && <TeamNow />}
          {(!worker || !!d.my_requests.length) && (
            <Section title={tr('我提的需求')} count={d.my_requests.length || undefined}>
              {d.my_requests.length ? <ul className="space-y-3">{d.my_requests.map((r) => <li key={r.id}><Link to={`/request/${r.id}`} className="card lift block px-5 sm:px-6 py-5"><span className="flex items-start gap-3"><span className="font-semibold text-base leading-6 flex-1 min-w-0 break-words">{r.title}</span><ReqChip s={r.status} v={r.progress} ready={r.ready} /></span><Track r={r} />{r.blocked ? <span className="block text-[13px] text-bad mt-3 break-words">{tr('卡住了：')}{r.blocked}</span> : r.status === 'doing' && r.last_note && <span className="block text-[13px] text-ink-2 mt-3 line-clamp-2">{r.last_note} <When at={r.last_note_at!} /></span>}</Link></li>)}</ul>
                : <Empty action={<Link to="/new" className="link">{tr('提一个需求')}</Link>}>{tr('你还没有进行中的需求。把客户的原话贴进来就行。')}</Empty>}
            </Section>
          )}
        </div>
        <div>
          {!!d.to_review.length && <Section title={tr('等你验证')} count={d.to_review.length}><ul className="card rows">{d.to_review.map((t) => <li key={t.id}><Link to={`/task/${t.id}`} className="block row px-5 py-3"><span className="font-medium">{t.title}</span><span className="block text-[13px] text-ink-2">{t.assignee_name} {tr('做完了 ·')} <When at={t.submitted_at!} /></span></Link></li>)}</ul></Section>}
          {(lead || !!d.missing.length) && <Section title={tr('需要留意')} count={risk || undefined}>
            {risk ? <ul className="card rows">
              {d.blocked.map((t) => <Risk key={`b${t.id}`} to={`/task/${t.id}`} icon={<CircleAlert size={16} className="text-bad" />} title={t.title} text={tr('{0} 卡住了：{1}', t.assignee_name, t.blocked_reason)} />)}
              {d.late.map((t) => <Risk key={`l${t.id}`} to={`/task/${t.id}`} icon={<Clock size={16} className="text-jump" />} title={t.title} text={tr('{0} 预计{1}完成，截止是{2}', t.assignee_name, day(t.eta_end), day(t.due_date))} />)}
              {d.missing.map((a) => <Risk key={`m${a.id}`} to={`/kb?tab=assets&id=${a.id}`} icon={<FileWarning size={16} className="text-bad" />} title={a.name} text={tr('登记的位置找不到了：{0}', a.check_message)} />)}
            </ul> : <Empty>{tr('没有卡住、要延期或找不到的东西。')}</Empty>}
          </Section>}
          <LatestExplore />
          <Versions />
          {can('report.view') && <Stats />}
        </div>
      </div>
    </Page>
  );
}
const Risk = ({ to, icon, title, text }: { to: string; icon: ReactNode; title: string; text: string }) => <li><Link to={to} className="flex gap-2.5 row px-5 py-3"><span className="mt-[3px]">{icon}</span><span className="min-w-0"><span className="font-medium break-words">{title}</span><span className="block text-[13px] text-ink-2 break-words">{text}</span></span></Link></li>;

/** 两个品牌的主产品现在对外是哪一版。 */
function Versions() {
  const { data } = useApi<{ brand: Brand; product: string; tier: Tier; name: string; date: string }[]>('/releases/latest');
  if (!data?.length) return null;
  return <Section title={tr('软件最新版本')} right={<Link className="link" to="/versions">{tr('查看全部')}</Link>}><ul className="card rows">{data.map((r) => <li key={r.brand}><Link to={`/versions?brand=${r.brand}`} className="row block px-5 py-3"><span className="font-medium break-words">{r.product} <span className="num">{r.name}</span></span><span className="block text-[13px] text-ink-2">{BRANDS[r.brand].label} · {TIERS[r.tier][UI]} · {day(r.date)}{tr('Home.tsx#jsx|发布')}</span></Link></li>)}</ul></Section>;
}

/** 整页只有这里是实色：正在做的几件，每件一块；一件都没开始时，放接下来该做的那件。 */
function MyQueue({ tasks }: { tasks: Task[] }) {
  const doing = tasks.filter((t) => t.status === 'doing'), next = tasks.find((t) => !t.blocked_reason);
  const now = doing.length ? doing : next ? [next] : [], rest = tasks.filter((t) => !now.includes(t)), many = now.length > 1;
  if (!now.length) return <Section title={tr('我的任务')}>{tasks.length ? <ol className="card rows">{tasks.map((t, i) => <QueueRow key={t.id} t={t} n={i + 1} />)}</ol> : <Empty>{tr('你的队列是空的。新任务派给你后会出现在这里。')}</Empty>}</Section>;
  return (
    <section className="mb-9">
      {many && <h2 className="font-semibold text-base mb-3">{tr('正在做')}<span className="num ml-2 text-[13px] text-ink-3 font-normal">{now.length} {tr('件', now.length)}</span></h2>}
      <div className={cx('grid gap-3 mb-3', many && 'sm:grid-cols-2')}>{now.map((t) => (
        <div key={t.id} className={cx('now flex flex-col', many ? 'rounded-[18px] p-5' : 'rounded-[22px] p-6 sm:p-8')}>
          <span className="contour opacity-30" style={{ '--at': '100% 12%', '--zoom': '1100px', '--fade': 'linear-gradient(to left, #000 10%, transparent 82%)' } as CSSProperties} />
          <div className="relative flex flex-col flex-1">
            <div className="flex items-baseline justify-between gap-3">{!many && <span className="font-medium text-white/85">{doing.length ? tr('正在做') : tr('接下来做这一件')}</span>}<span className="text-[13px] text-white/80">{t.late ? tr('预计{0}完成，会晚于截止日{1}', day(t.eta_end), day(t.due_date)) : tr('预计{0}完成', day(t.eta_end))}</span></div>
            <Link to={`/task/${t.id}`} className={cx('block font-semibold hover:underline decoration-1 break-words', many ? 'text-lg leading-7 mt-1 underline-offset-4' : 'text-[26px] sm:text-[34px] leading-[1.28] mt-3 underline-offset-[6px]')}>{t.title}</Link>
            <p className={cx('text-white/80', many ? 'text-[13px] mt-1' : 'mt-2')}>{[t.project_name, `T-${t.id}`, t.estimate_days && tr('工期 {0} 天', t.estimate_days)].filter(Boolean).join(' · ')}</p>
            <div className={many ? 'mt-auto pt-4' : 'mt-7'}>{!!doing.length && <div className="flex items-center gap-4"><Bar v={t.progress} size="lg" inv label={tr('{0}的进度', t.title)} /><span className={cx('fig leading-none font-semibold', many ? 'text-xl' : 'text-[26px]')}>{t.progress}%</span></div>}
              <div className={many ? 'mt-4' : cx(!!doing.length && 'mt-6')}><TaskActions t={t} hero /></div></div>
          </div>
        </div>))}</div>
      {!!rest.length && <>{many && <h2 className="font-semibold text-base mt-7 mb-3">{tr('排队中')}</h2>}<ol className="card rows">{rest.map((t, i) => <QueueRow key={t.id} t={t} n={now.length + i + 1} first={!i} />)}</ol></>}
    </section>
  );
}
const QueueRow = ({ t, n, first }: { t: Task; n: number; first?: boolean }) => (
  <li><Link to={`/task/${t.id}`} className="flex items-center gap-4 px-4 sm:row px-5 py-3.5">
    <span className={cx('fig w-7 text-center flex-none text-[26px] leading-none font-medium', first ? 'text-ink' : 'text-ink-3')}>{n}</span>
    <span className="min-w-0 flex-1"><span className="font-medium block break-words">{t.title}</span><span className="text-[13px] text-ink-2">{t.blocked_reason ? tr('卡住：{0}', t.blocked_reason) : [t.project_name, tr('预计{0}完成', day(t.eta_end))].filter(Boolean).join(' · ')}</span></span>
    {(t.status === 'paused' || t.blocked_reason) && <TaskChip t={t} />}{t.late && <Chip tone="bad">{tr('会延期')}</Chip>}
  </Link></li>
);

const STEPS = ['new', 'planned', 'doing', 'accept'];
/** 需求走到哪一步，让提的人不用再去问。 */
export function Track({ r }: { r: Pick<Req, 'status' | 'progress' | 'ready'> }) {
  const at = r.status === 'done' ? 4 : r.ready ? 3 : STEPS.indexOf(r.status === 'clarify' ? 'new' : r.status);
  if (at < 0) return null;
  const names = [r.status === 'clarify' ? tr('待补充') : tr('评审'), tr('Home.tsx#str|排期'), at >= 2 && r.progress !== null ? tr('开发 {0}%', r.progress) : tr('开发'), r.ready ? tr('待发版') : tr('验收')];
  const clarify = r.status === 'clarify';
  return <span className="grid grid-cols-[1fr_1fr_1fr_auto] mt-4" role="img" aria-label={tr('进度：{0}', names[Math.min(at, 3)])}>{names.map((n, i) => { const past = i < at, cur = i === at; return (
    <span key={i} className="block min-w-0">
      <span className="flex items-center">
        <span className={cx('w-[18px] h-[18px] rounded-full flex-none flex items-center justify-center', past ? 'bg-brand text-surface' : cur ? cx('ring-2 ring-inset', clarify ? 'ring-jump' : 'ring-brand') : 'ring-[1.5px] ring-inset ring-line-strong')}>{past ? <Check size={11} strokeWidth={3.4} /> : cur && <span className={cx('w-1.5 h-1.5 rounded-full', clarify ? 'bg-jump' : 'bg-brand')} />}</span>
        {i < 3 && <span className={cx('h-[3px] flex-1 mx-1.5 rounded-full overflow-hidden', past ? 'bg-brand' : cur && i === 2 ? 'bg-brand-soft' : 'bg-sunken')}>{cur && i === 2 && <span className="bar-fill block h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${r.progress ?? 0}%` }} />}</span>}
      </span>
      <span className={cx('num block text-xs mt-2 whitespace-nowrap', cur ? 'text-ink font-medium' : 'text-ink-3')}>{n}</span>
    </span>); })}</span>;
}

function TeamNow() {
  const { data } = useApi<any>('/queue', 20_000);
  if (!data) return null;
  return (
    <Section title={tr('大家在做什么')} right={<Link className="link" to="/queue">{tr('打开排期')}</Link>}>
      {data.people.length ? <ul className="card rows">{data.people.map((p: any) => {
        const doing = p.tasks.filter((t: Task) => t.status === 'doing');
        return <li key={p.id} className="grid grid-cols-[112px_minmax(0,1fr)] sm:grid-cols-[124px_minmax(0,1fr)_auto] gap-x-4 px-5 py-3.5 items-center"><span className="flex items-center gap-2.5 font-medium min-w-0"><Avatar name={p.name} /><span className="truncate">{p.name}</span></span>
          <span className="min-w-0 break-words space-y-2.5">{doing.length ? doing.map((t: Task) => <Link key={t.id} to={`/task/${t.id}`} className="block group"><span className="group-hover:underline underline-offset-4">{t.title}</span><span className="flex items-center gap-2.5 mt-1.5 max-w-[300px]"><Bar v={t.progress} label={tr('{0}的进度', t.title)} /><span className="num text-[13px] text-ink-2">{t.progress}%</span></span></Link>) : <span className="text-ink-3">{p.tasks.length ? tr('还没开始下一件') : tr('空闲')}</span>}</span>
          <span className="col-start-2 sm:col-start-3 text-[13px] text-ink-2 whitespace-nowrap">{p.until ? tr('{0}{1}全部做完', p.tasks.length > doing.length ? tr('排队 {0} 件，', p.tasks.length - doing.length) : '', day(p.until)) : tr('可以派活')}</span></li>;
      })}</ul> : <Empty>{tr('还没有能承接任务的人。在管理后台给研发加上角色。')}</Empty>}
    </Section>
  );
}

function Stats() {
  const { data } = useApi<{ weeks: { label: string; planned: number; inserted: number }[]; by_person: { name: string; total: number; approved: number; delayed: number }[] }>('/stats');
  const [hover, setHover] = useState<number | null>(null), [table, setTable] = useState(false);
  if (!data) return null;
  const max = Math.max(4, ...data.weeks.map((w) => w.planned + w.inserted)), top = Math.ceil(max / 4) * 4, H = 132;
  const h = hover === null ? null : data.weeks[hover];
  return (
    <Section title={tr('每周完成的任务')} right={<Btn size="sm" kind="ghost" onClick={() => setTable(!table)}>{table ? tr('看图') : tr('看表格')}</Btn>}>
      <div className="card p-5">
        <div className="flex gap-4 text-[13px] text-ink-2 mb-5"><Key c="var(--viz-plan)">{tr('按计划')}</Key><Key c="var(--viz-jump)">{tr('插队')}</Key></div>
        {table ? <table className="w-full num"><thead><tr className="text-left text-ink-3"><th className="font-normal py-1">{tr('周一')}</th><th className="font-normal text-right">{tr('按计划')}</th><th className="font-normal text-right">{tr('插队')}</th></tr></thead><tbody>{data.weeks.map((w) => <tr key={w.label} className="border-t border-line"><td className="py-1">{w.label}</td><td className="text-right">{w.planned}</td><td className="text-right">{w.inserted}</td></tr>)}</tbody></table> : <>
          <div className="relative" style={{ height: H + 22 }} onMouseLeave={() => setHover(null)}>
            {[0, 0.5, 1].map((f) => <div key={f} className="absolute left-0 right-0 flex items-center" style={{ top: H * (1 - f) }}><span className="num text-xs text-ink-3 w-5 -translate-y-1/2 absolute">{top * f}</span><span className={cx('absolute left-6 right-0 h-px', f === 0 ? 'bg-line-strong' : 'bg-line')} /></div>)}
            <div className="absolute left-6 right-0 top-0 flex">{data.weeks.map((w, i) => (
              <div key={w.label} tabIndex={0} aria-label={tr('{0} 这周，按计划 {1} 件，插队 {2} 件', w.label, w.planned, w.inserted)} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} className="flex-1 min-w-0 flex flex-col items-center">
                <div className={cx('w-full flex flex-col justify-end items-center', hover === i && 'bg-sunken/60')} style={{ height: H }}>
                  {w.inserted > 0 && <div className="w-[55%] max-w-6 rounded-t-[4px]" style={{ height: (w.inserted / top) * H - (w.planned ? 2 : 0), background: 'var(--viz-jump)', marginBottom: w.planned ? 2 : 0 }} />}
                  {w.planned > 0 && <div className={cx('w-[55%] max-w-6', !w.inserted && 'rounded-t-[4px]')} style={{ height: (w.planned / top) * H, background: 'var(--viz-plan)' }} />}
                </div>
                <span className="num text-xs text-ink-3 mt-1">{i % 2 === 1 ? w.label : ''}</span>
              </div>))}</div>
            {h && <div className="absolute pointer-events-none z-10 card shadow-[var(--shadow)] px-3 py-2 text-[13px] whitespace-nowrap -translate-x-1/2" style={{ left: `clamp(70px, calc(24px + (100% - 24px) * ${(hover! + 0.5) / 8}), calc(100% - 70px))`, bottom: `calc(100% + 6px)` }}><b className="font-semibold num">{h.label} {tr('这周')}</b><br /><Key c="var(--viz-plan)">{tr('按计划')} {h.planned}</Key><br /><Key c="var(--viz-jump)">{tr('插队')} {h.inserted}</Key></div>}
          </div></>}
        {!!data.by_person.length && <div className="border-t border-line mt-3 pt-3"><p className="text-[13px] text-ink-3 mb-1">{tr('近 30 天谁申请了插队')}</p><ul className="space-y-0.5">{data.by_person.slice(0, 5).map((p) => <li key={p.name} className="flex justify-between gap-3"><span>{p.name}</span><span className="text-ink-2 num">{p.total} {tr('次，推迟了', p.total)} {p.delayed} {tr('件', p.delayed)}</span></li>)}</ul></div>}
      </div>
    </Section>
  );
}
const Key = ({ c, children }: { c: string; children: ReactNode }) => <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: c }} />{children}</span>;
