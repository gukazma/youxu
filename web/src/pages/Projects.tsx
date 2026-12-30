import { tr } from '../../../shared/i18n.ts';
import { Check, Circle, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { isMedia, Showcase, Thumb, thumbUrl, viewUrl } from '../media.tsx';
import { api, day, PROJECT_STATUS, useAct, useApi, useBoot, useCan, type Task } from '../lib.ts';
import { AssetForm, AssetList, DocList } from '../parts/Library.tsx';
import { TaskRows } from '../parts/Progress.tsx';
import { TaskForm } from '../parts/TaskForm.tsx';
import { Viewers } from '../parts/Viewers.tsx';
import { AskText, Bar, Btn, Chip, cx, Dialog, Empty, Field, Files, Loading, Md, MdBox, Meta, Page, Pick, ReqChip, Section, Tabs, Terrain, uploading, When } from '../ui.tsx';

export function Projects() {
  const q = useApi<any[]>('/projects'), can = useCan(), nav = useNavigate(), [add, setAdd] = useState(false), [tab, setTab] = useState<'active' | 'maintain' | 'archived'>('active');
  if (!q.data) return <Loading q={q} />;
  const list = q.data.filter((p) => p.status === tab);
  return (
    <Page title={tr('Projects.tsx#attr|项目')} sub={tr('每个项目的源码、方案和交付包都留在这里，换人也接得上。')} actions={can('project.manage') && <Btn icon={<Plus size={16} />} onClick={() => setAdd(true)}>{tr('新建项目')}</Btn>}>
      <Tabs value={tab} onChange={setTab} items={(['active', 'maintain', 'archived'] as const).map((key) => ({ key, label: PROJECT_STATUS[key], count: q.data!.filter((p) => p.status === key).length }))} />
      {list.length ? <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{list.map((p) => {
        const kept = p.checklist.filter((c: any) => c.key !== 'tasks'), n = kept.filter((c: any) => c.ok).length;
        return <li key={p.id}><Link to={`/project/${p.id}`} className="card lift group overflow-hidden flex flex-col h-full">
          <span className="block overflow-hidden">{p.cover ? <Thumb id={p.cover} className="aspect-[16/9] transition-transform duration-500 group-hover:scale-[1.035]" /> : <Terrain seed={p.id} className="aspect-[16/9] transition-transform duration-500 group-hover:scale-[1.035]" />}</span>
          <span className="p-5 sm:p-6 flex flex-col flex-1">
          <span className="font-semibold text-[17px] leading-7 break-words">{p.name}</span><span className="text-[13px] text-ink-2">{[p.customer_name, p.lead_name && tr('{0}负责', p.lead_name), p.due_date && tr('{0}交付', day(p.due_date))].filter(Boolean).join(' · ') || tr('还没填客户和负责人')}</span>
          <span className="mt-auto pt-6 block"><span className="flex items-baseline justify-between text-[13px] mb-2.5"><span className="text-ink-2">{p.progress === null ? tr('还没有任务') : tr('做完 {0} 件，共 {1} 件', p.task_done, p.task_total)}</span>{p.progress !== null && <span className="fig font-semibold text-[22px] leading-none">{p.progress}%</span>}</span><Bar v={p.progress ?? 0} label={tr('{0}的进度', p.name)} /></span>
          <span className="flex flex-wrap gap-1.5 mt-4">{p.task_blocked > 0 && <Chip tone="bad">{p.task_blocked} {tr('件卡住')}</Chip>}{p.asset_missing > 0 && <Chip tone="bad">{p.asset_missing} {tr('个登记找不到了', p.asset_missing)}</Chip>}<Chip tone={n === kept.length ? 'brand' : 'plain'}>{tr('资料')} {n}/{kept.length}</Chip></span></span>
        </Link></li>; })}</ul>
        : <Empty action={tab === 'active' && can('project.manage') && <Btn onClick={() => setAdd(true)}>{tr('新建项目')}</Btn>}>{tr('Projects.tsx#jsx|没有')}{PROJECT_STATUS[tab]}{tr('的项目。')}</Empty>}
      <Dialog open={add} onClose={() => setAdd(false)} title={tr('新建项目')} width={720}><ProjectForm onDone={(id) => { setAdd(false); if (id) nav(`/project/${id}`); }} /></Dialog>
    </Page>
  );
}
function ProjectForm({ p, onDone }: { p?: any; onDone: (id?: number) => void }) {
  const { people } = useBoot(), customers = useApi<string[]>('/customers').data ?? [], { act, busy } = useAct();
  const [f, set] = useState({ name: p?.name ?? '', customer: p?.customer_name ?? '', lead_id: p?.lead_id ?? null, due_date: p?.due_date ?? '', summary: p?.summary ?? '', status: p?.status ?? 'active' });
  const up = (o: Partial<typeof f>) => set((x) => ({ ...x, ...o }));
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); const { status, ...rest } = f; const body = { ...rest, customer: f.customer || null, due_date: f.due_date || null }; const r = await act(() => (p ? api('PATCH', `/projects/${p.id}`, status !== p.status ? { ...body, status } : body) : api('POST', '/projects', body)), tr('已保存')); if (r) onDone(r.id); }}>
      <Field label={tr('项目名称')}><input className="field" required autoFocus maxLength={100} value={f.name} onChange={(e) => up({ name: e.target.value })} /></Field>
      <div className="grid sm:grid-cols-2 gap-4"><Field label={tr('客户')}><input className="field" list="pc" value={f.customer} onChange={(e) => up({ customer: e.target.value })} /><datalist id="pc">{customers.map((c) => <option key={c} value={c} />)}</datalist></Field>
        <Field label={tr('负责人')}><Pick value={f.lead_id} empty={tr('先不定')} options={people.filter((x) => x.active).map((x) => [x.id, x.name])} onChange={(v) => up({ lead_id: v ? Number(v) : null })} /></Field>
        <Field label={tr('交付日期')}><input type="date" className="field" value={f.due_date} onChange={(e) => up({ due_date: e.target.value })} /></Field>
        {p && <Field label={tr('状态')}><Pick value={f.status} options={[['active', tr('进行中')], ['maintain', tr('维护中')], ...(p.status === 'archived' ? [['archived', tr('已归档')] as [string, string]] : [])]} onChange={(status) => up({ status })} /></Field>}</div>
      <div><span className="block font-medium mb-1">{tr('介绍')}</span><MdBox label={tr('介绍')} rows={7} placeholder={tr('做什么、给谁用、有什么特别要求。图片和视频可以和文字混着放。')} value={f.summary} onChange={(summary) => up({ summary })} /></div>
      <div className="flex justify-end gap-2"><Btn onClick={() => onDone()}>{tr('取消')}</Btn><Btn type="submit" kind="primary" busy={busy} disabled={uploading(f.summary)}>{tr('保存')}</Btn></div>
    </form>
  );
}

const GLASS = '!bg-[#0b0d13]/45 !border-white/25 !text-white hover:!bg-[#0b0d13]/65 backdrop-blur-md !shadow-none';
/** 项目页顶部：封面铺满，名字和总进度压在上面。没有封面就用一片地形。 */
function Banner({ p, text, actions }: { p: any; text: string; actions: ReactNode }) {
  const image = p.files.some((f: any) => f.id === p.cover && f.mime.startsWith('image/'));
  return (
    <header className="terrain rounded-[22px] sm:rounded-[26px] mb-8 min-h-[280px] sm:min-h-[340px] flex flex-col bg-rail">
      {p.cover ? <img src={(image ? viewUrl : thumbUrl)(p.cover)} alt="" className="absolute inset-0 w-full h-full object-cover" /> : <Terrain seed={p.id} zoom="1500px" className="!absolute inset-0" />}
      <span className="absolute inset-0 bg-[linear-gradient(to_top,rgb(10_12_18/0.86)_0%,rgb(10_12_18/0.62)_34%,rgb(10_12_18/0.08)_74%,rgb(10_12_18/0.2)_100%)]" />
      <div className="relative flex justify-end gap-2 p-4 sm:p-6">{actions}</div>
      <div className="relative mt-auto px-5 sm:px-9 pb-6 sm:pb-8">
        <h1 className="text-[26px] sm:text-[36px] leading-[1.25] font-semibold tracking-[-0.012em] break-words">{p.name}</h1>
        <p className="text-white/80 mt-1.5 text-[15px]">{[p.customer_name, p.lead_name && tr('{0}负责', p.lead_name), p.due_date && tr('{0}交付', day(p.due_date)), p.status !== 'active' && PROJECT_STATUS[p.status]].filter(Boolean).join(' · ')}</p>
        {p.progress !== null && <div className="mt-6 max-w-[640px]"><div className="flex items-center gap-4"><span className="fig text-[40px] leading-none font-semibold">{p.progress}%</span><Bar v={p.progress} size="lg" inv label={tr('总进度')} /></div><p className="mt-2.5 text-[13px] text-white/80">{text}</p></div>}
      </div>
    </header>
  );
}
export function ProjectPage() {
  const { id } = useParams(), q = useApi<any>(`/projects/${id}`, 30_000), can = useCan(), { me } = useBoot(), nav = useNavigate();
  type T = 'about' | 'tasks' | 'requests' | 'docs' | 'assets';
  const [sp, setSp] = useSearchParams(), setTab = (t: T) => setSp({ tab: t }, { replace: true }), [dlg, setDlg] = useState<null | 'edit' | 'task' | 'asset' | 'archive'>(null);
  if (!q.data) return <Loading q={q} />;
  const p = q.data, rich = !!p.cover || p.files.some(isMedia) || !!p.summary, tab = (sp.get('tab') as T) || (rich ? 'about' : 'tasks'), close = () => setDlg(null), edit = can('project.manage') || p.lead_id === me.id, missing = p.checklist.filter((c: any) => !c.ok);
  const newDoc = (category: string) => nav('/doc/new', { state: { project_id: p.id, category, title: category === 'solution' ? tr('{0} 解决方案', p.name) : category === 'deploy' ? tr('{0} 部署手册', p.name) : '' } });
  const fix = (key: string) => (key === 'solution' || key === 'deploy' ? can('kb.edit') && (() => newDoc(key)) : key === 'repo' || key === 'package' ? can('asset.edit') && (() => setDlg('asset')) : false);
  const live = p.tasks.filter((t: Task) => !['done', 'cancelled'].includes(t.status)), past = p.tasks.filter((t: Task) => ['done', 'cancelled'].includes(t.status));
  const wait = live.filter((t: Task) => !['review', 'ready'].includes(t.status)), eta = wait.length && wait.every((t: Task) => t.eta_end) ? wait.map((t: Task) => t.eta_end!).sort().at(-1) : null, doing = live.filter((t: Task) => t.status === 'doing').length;
  return (
    <Page title={p.name} banner={<Banner p={p} text={[tr('共 {0} 件任务，做完 {1} 件', p.task_total, p.task_done), doing && tr('{0} 件正在做', doing), p.task_blocked > 0 && tr('{0} 件卡住', p.task_blocked), !p.task_blocked && eta && tr('预计{0}全部做完', day(eta))].filter(Boolean).join(tr('，'))}
      actions={<>{edit && <Btn className={GLASS} onClick={() => setDlg('edit')}>{tr('编辑')}</Btn>}{can('queue.manage') && p.status !== 'archived' && <Btn className={GLASS} icon={<Plus size={16} />} onClick={() => setDlg('task')}>{tr('加任务')}</Btn>}</>} />}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div>
          <Tabs<T> value={tab} onChange={setTab} items={[{ key: 'about', label: tr('Projects.tsx#str|介绍') }, { key: 'tasks', label: tr('Projects.tsx#str|任务'), count: p.tasks.length }, { key: 'requests', label: tr('Projects.tsx#str|需求'), count: p.requests.length }, ...(can('kb.view') ? [{ key: 'docs' as const, label: tr('Projects.tsx#str|文档'), count: p.docs.length }] : []), ...(can('asset.view') ? [{ key: 'assets' as const, label: tr('源码与交付物'), count: p.assets.length }] : [])]} />
          {tab === 'about' && <><Showcase projectId={p.id} files={p.files} cover={p.cover} manage={edit} meId={me.id} />{p.summary ? <article className="card px-5 sm:px-9 py-7 text-[15px] leading-[1.85]"><Md>{p.summary}</Md></article> : edit && <Empty action={<Btn onClick={() => setDlg('edit')}>{tr('写介绍')}</Btn>}>{tr('还没写介绍。写清楚做什么、给谁用，接手的人能少问很多。')}</Empty>}</>}
          {tab === 'tasks' && (p.tasks.length ? <>{!!live.length && <div className="card"><TaskRows notes list={live} /></div>}{!!past.length && <details className="mt-4" open={!live.length}><summary className="text-ink-2 mb-2">{tr('结束的')} {past.length} {tr('件', past.length)}</summary><div className="card"><TaskRows list={past} /></div></details>}</> : <Empty>{tr('这个项目还没有任务。')}</Empty>)}
          {tab === 'requests' && (p.requests.length ? <ul className="card rows">{p.requests.map((r: any) => <li key={r.id}><Link to={`/request/${r.id}`} className="flex items-center gap-3 row px-5 py-3"><span className="min-w-0 flex-1"><span className="font-medium break-words">{r.title}</span><span className="block text-[13px] text-ink-2">{r.submitter_name} · <When at={r.created_at} /></span></span>{['planned', 'doing'].includes(r.status) && r.progress !== null && <span className="flex items-center gap-2 w-24 sm:w-36 flex-none"><Bar v={r.progress} label={tr('{0}的进度', r.title)} /><span className="num text-[13px] w-9 text-right">{r.progress}%</span></span>}<ReqChip s={r.status} v={r.progress} /></Link></li>)}</ul> : <Empty>{tr('没有关联的需求。')}</Empty>)}
          {tab === 'docs' && <>{can('kb.edit') && <div className="mb-3"><Btn size="sm" icon={<Plus size={15} />} onClick={() => newDoc('tech')}>{tr('写文档')}</Btn></div>}<DocList docs={p.docs} /></>}
          {tab === 'assets' && <>{can('asset.edit') && <div className="mb-3"><Btn size="sm" icon={<Plus size={15} />} onClick={() => setDlg('asset')}>{tr('登记源码或交付物')}</Btn></div>}<AssetList assets={p.assets} /></>}
        </div>
        <aside className="mt-6 lg:mt-0">
          <Section title={tr('归档清单')} count={undefined}><div className="card p-5"><ul className="space-y-3.5">{p.checklist.map((c: any) => { const go = fix(c.key); return <li key={c.key} className="flex gap-2.5"><span className={cx('mt-[3px] flex-none', c.ok ? 'text-ok' : 'text-ink-3')}>{c.ok ? <Check size={17} strokeWidth={2.6} /> : <Circle size={17} />}</span><span className="min-w-0"><span className={c.ok ? '' : 'font-medium'}>{c.label}</span>{!c.ok && <span className="block text-[13px] text-ink-2">{c.hint}{go && <> <button type="button" className="link" onClick={go}>{tr('去补上')}</button></>}</span>}</span></li>; })}</ul>
            {p.status === 'archived' ? <p className="mt-4 pt-3 border-t border-line text-[13px] text-ink-2">{day(p.archived_at)}{tr('jsx|归档')}{p.archive_note && tr('：{0}', p.archive_note)}</p> : can('project.manage') && <div className="mt-4 pt-4 border-t border-line"><Btn className="w-full" kind={missing.length ? 'plain' : 'primary'} onClick={() => setDlg('archive')}>{tr('归档项目')}</Btn>{!!missing.length && <p className="text-[13px] text-ink-3 mt-2">{tr('还缺')} {missing.length} {tr('项。现在归档要写明原因。', missing.length)}</p>}</div>}</div></Section>
          <Section title={tr('信息')}><div className="card p-5"><Meta rows={[[tr('负责人'), p.lead_name ?? tr('还没定')], [tr('交付'), day(p.due_date)], [tr('创建'), <When at={p.created_at} />]]} /></div></Section>
          <Viewers entity="project" id={p.id} s={p} />
          <Section title={tr('附件')}><Files hideMedia entity="project" id={p.id} files={p.files} /></Section>
        </aside>
      </div>
      <Dialog open={dlg === 'edit'} onClose={close} title={tr('编辑项目')} width={720}><ProjectForm p={p} onDone={close} /></Dialog>
      <Dialog open={dlg === 'task'} onClose={close} title={tr('加任务')} width={640}><TaskForm projectId={p.id} onDone={close} /></Dialog>
      <Dialog open={dlg === 'asset'} onClose={close} title={tr('登记源码或交付物')} width={620}><AssetForm projectId={p.id} onDone={close} /></Dialog>
      <AskText open={dlg === 'archive'} onClose={close} title={tr('归档项目')} label={missing.length ? tr('还缺{0}，为什么可以不要', missing.map((m: any) => m.label).join(tr('、'))) : tr('备注，可以不填')} required={!!missing.length} action={tr('attr|归档')} onOk={(note) => api('POST', `/projects/${p.id}/archive`, { note })} />
    </Page>
  );
}
