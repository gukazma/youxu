import { tr } from '../../../shared/i18n.ts';
import { History, LayoutGrid, List, Pencil, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, full, useAct, useApi, useBoot, useCan, type Hit } from '../lib.ts';
import { AssetForm, AssetList, DocList } from '../parts/Library.tsx';
import { LessonList, type Lesson } from './Lessons.tsx';
import { Btn, cx, Dialog, Empty, Field, Files, Hits, Loading, Md, MdBox, Meta, Page, Pick, Section, Tabs, uploading, When } from '../ui.tsx';

export function Kb() {
  const [sp, setSp] = useSearchParams(), can = useCan(), { doc_categories: cat, asset_kinds: kinds } = useBoot(), nav = useNavigate();
  const want = sp.get('tab'), tab = want === 'assets' && can('asset.view') ? 'assets' : want === 'docs' && can('kb.view') ? 'docs' : 'lessons';
  const lessons = useApi<Lesson[]>('/lessons'), docs = useApi<any[]>(can('kb.view') ? '/docs' : null), assets = useApi<any[]>(can('asset.view') ? '/assets' : null);
  const [q, setQ] = useState(''), [term, setTerm] = useState(''), [pick, setPick] = useState(''), [add, setAdd] = useState(false), [grid, setGrid] = useState(() => localStorage.getItem('kb-grid') === '1');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 200); return () => clearTimeout(t); }, [q]);
  useEffect(() => setPick(''), [tab]);
  const hits = useApi<Hit[]>(term ? `/search?q=${encodeURIComponent(term)}` : null);
  const cur: { data?: any[]; isError: boolean; error: unknown; refetch: () => unknown } = tab === 'lessons' ? lessons : tab === 'docs' ? docs : assets;
  if (!cur.data) return <Loading q={cur} />;
  const groups = tab === 'lessons' ? { bug: tr('缺陷'), request: tr('需求'), howto: tr('用法和配置') } : tab === 'docs' ? cat : kinds, key = tab === 'docs' ? 'category' : 'kind', list = cur.data.filter((x) => !pick || x[key] === pick);
  const found = hits.data?.filter((h) => h.kind === ({ lessons: 'lesson', docs: 'doc', assets: 'asset' } as const)[tab]);
  return (
    <Page title={tr('Kb.tsx#attr|知识库')} sub={tr('遇到过的问题怎么解决、做过的方案、源码和安装包放在哪，都在这里找。全公司共用一份。')}
      actions={tab === 'lessons' ? can('kb.edit') && <Btn icon={<Plus size={16} />} onClick={() => nav('/lesson/new')}>{tr('记一条经验')}</Btn> : tab === 'docs' ? can('kb.edit') && <Btn icon={<Plus size={16} />} onClick={() => nav('/doc/new')}>{tr('写文档')}</Btn> : can('asset.edit') && <Btn icon={<Plus size={16} />} onClick={() => setAdd(true)}>{tr('登记源码或交付物')}</Btn>}>
      <Tabs value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} items={[{ key: 'lessons' as const, label: tr('Kb.tsx#str|经验'), count: lessons.data?.length }, ...(can('kb.view') ? [{ key: 'docs' as const, label: tr('Kb.tsx#str|文档'), count: docs.data?.length }] : []), ...(can('asset.view') ? [{ key: 'assets' as const, label: tr('源码与交付物'), count: assets.data?.length }] : [])]} />
      <div className="relative mb-5"><Search size={19} className="absolute left-5 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none" /><input type="search" aria-label={tr('搜知识库')} className="field h-13 !pl-13 !rounded-2xl !border-line !text-base shadow-[var(--card-shadow)]" placeholder={tab === 'lessons' ? tr('写现象、错误码，或者贴一句报错') : tab === 'docs' ? tr('搜标题和正文') : tr('搜名称、路径、版本、编译方法')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {term ? (found?.length ? tab === 'lessons' ? <LessonList list={found.map((h) => lessons.data!.find((l) => l.id === h.id)).filter((l) => l !== undefined)} /> : tab === 'docs' ? <div className="card overflow-hidden"><Hits hits={found} /></div> : <AssetList assets={found.map((h) => assets.data!.find((a) => a.id === h.id)).filter(Boolean)} /> : <Empty>{hits.isFetching ? tr('正在搜…') : tr('没有找到“{0}”。', term)}</Empty>) : <>
        <div className="flex items-start gap-3 mb-4"><div className="flex flex-wrap gap-1.5 flex-1">{[['', tr('全部')], ...Object.entries(groups)].map(([k, n]) => { const c = k ? cur.data!.filter((x) => x[key] === k).length : cur.data!.length; return (c > 0 || !k) && <button key={k} type="button" aria-pressed={pick === k} onClick={() => setPick(k)} className={cx('h-8.5 px-3.5 rounded-full border text-[13px] transition-colors', pick === k ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface hover:border-ink-3')}>{n} <span className="num opacity-70">{c}</span></button>; })}</div>
          {tab === 'docs' && <div className="flex flex-none rounded-[10px] bg-sunken p-1">{([[false, List, tr('列表')], [true, LayoutGrid, tr('看图')]] as const).map(([g, Icon, name]) => <button key={name} type="button" aria-label={name} title={name} aria-pressed={grid === g} onClick={() => { setGrid(g); localStorage.setItem('kb-grid', g ? '1' : ''); }} className={cx('p-1.5 rounded-lg', grid === g ? 'bg-surface dark:bg-line-strong text-ink shadow-[0_1px_3px_rgb(18_20_28/0.12)]' : 'text-ink-3 hover:text-ink')}><Icon size={16} /></button>)}</div>}</div>
        {tab === 'lessons' ? <LessonList list={list} /> : tab === 'docs' ? <DocList docs={list} grid={grid} /> : <AssetList assets={list} focus={Number(sp.get('id')) || undefined} />}</>}
      <Dialog open={add} onClose={() => setAdd(false)} title={tr('登记源码或交付物')} width={620}><AssetForm onDone={() => setAdd(false)} /></Dialog>
    </Page>
  );
}

const TEMPLATE: Record<string, string> = {
  solution: tr('## 客户要什么\n\n\n## 怎么做的\n\n\n## 用到的源码和数据\n\n\n## 下次怎么复用\n\n'),
  deploy: tr('## 环境要求\n\n\n## 编译\n\n\n## 安装和配置\n\n\n## 怎么确认装好了\n\n\n## 常见问题\n\n'),
  pitfall: tr('## 现象\n\n\n## 原因\n\n\n## 解决办法\n\n'),
};
export function DocPage() {
  const { id } = useParams();
  return id === 'new' ? <DocEditor /> : <DocView key={id} id={Number(id)} />;
}
function DocView({ id }: { id: number }) {
  const q = useApi<any>(`/docs/${id}`), can = useCan(), nav = useNavigate(), { doc_categories: cat } = useBoot(), { act } = useAct();
  const [edit, setEdit] = useState(false), [old, setOld] = useState<number | null>(null), ver = useApi<any>(old ? `/docs/${id}/versions/${old}` : null);
  if (!q.data) return <Loading q={q} />;
  const d = q.data;
  if (edit) return <DocEditor doc={d} onDone={() => setEdit(false)} />;
  return (
    <Page title={d.title} sub={<>{cat[d.category]}{d.project_name && <> · <Link className="link" to={`/project/${d.project_id}`}>{d.project_name}</Link></>}</>} actions={can('kb.edit') && !d.hidden && <Btn icon={<Pencil size={14} />} onClick={() => setEdit(true)}>{tr('编辑')}</Btn>}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <article className="card px-5 sm:px-10 py-8 mb-8 text-[15px] leading-[1.85]">{d.body ? <Md>{d.body}</Md> : <p className="text-ink-3">{tr('还没有内容。')}</p>}</article>
        <aside>
          <Section title={tr('信息')}><div className="card p-5"><Meta rows={[[tr('作者'), d.author_name], [tr('最近修改'), <>{d.editor_name} · <When at={d.updated_at} /></>], [tr('标签'), d.tags.map((t: string) => `#${t}`).join(' ')], [tr('任务'), d.task_id && <Link className="link" to={`/task/${d.task_id}`}>T-{d.task_id}</Link>]]} /></div></Section>
          <Section title={tr('附件')}><Files entity="doc" id={d.id} files={d.files} canUpload={can('kb.edit')} /></Section>
          <Section title={tr('历史版本')} count={d.versions.length}><ul className="card rows">{d.versions.slice(0, 12).map((v: any) => <li key={v.version}><button type="button" className="w-full text-left flex items-center gap-2.5 row px-5 py-2.5" onClick={() => setOld(v.version)}><History size={14} className="text-ink-3" /><span className="num">{tr('第')} {v.version} {tr('版')}</span><span className="text-[13px] text-ink-2 ml-auto">{v.editor_name} · <When at={v.created_at} /></span></button></li>)}</ul></Section>
          {can('kb.edit') && !d.hidden && <Btn size="sm" kind="danger" onClick={async () => { if (await act(() => api('DELETE', `/docs/${d.id}`), tr('已移到回收站，管理员可以找回'))) nav('/kb?tab=docs'); }}>{tr('删除文档')}</Btn>}
        </aside>
      </div>
      <Dialog open={!!old} onClose={() => setOld(null)} title={tr('第 {0} 版', old)} width={760}>{ver.data ? <><p className="text-[13px] text-ink-2 mb-3">{full(ver.data.created_at)}</p><Md>{ver.data.body || tr('（空）')}</Md>{can('kb.edit') && old !== d.version && <div className="flex justify-end mt-5"><Btn onClick={async () => { if (await act(() => api('PATCH', `/docs/${d.id}`, { title: ver.data.title, body: ver.data.body, base_version: d.version }), tr('已恢复成这一版'))) setOld(null); }}>{tr('恢复成这一版')}</Btn></div>}</> : <Loading q={ver} />}</Dialog>
    </Page>
  );
}
function DocEditor({ doc, onDone }: { doc?: any; onDone?: () => void }) {
  const st = (useLocation().state ?? {}) as any, nav = useNavigate(), { doc_categories: cat } = useBoot(), projects = useApi<any[]>('/projects').data ?? [], { act, busy } = useAct();
  const init = doc ?? st;
  const [f, set] = useState({ title: init.title ?? '', category: init.category ?? 'solution', body: init.body ?? TEMPLATE[init.category ?? 'solution'] ?? '', project_id: init.project_id ?? null, tags: (init.tags ?? []).join(' ') });
  const [view, setView] = useState<'write' | 'read'>('write'), up = (o: Partial<typeof f>) => set((x) => ({ ...x, ...o }));
  const pristine = !doc && Object.values(TEMPLATE).concat('').includes(f.body);
  const dirty = !pristine && f.body !== (doc?.body ?? init.body ?? '');
  useEffect(() => { if (!dirty) return; const h = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h); }, [dirty]);
  const save = async () => {
    const body = { title: f.title, category: f.category, body: f.body, project_id: f.project_id, tags: f.tags.split(/[\s,，#]+/).filter(Boolean) };
    const r = await act(() => (doc ? api('PATCH', `/docs/${doc.id}`, { ...body, base_version: doc.version }) : api('POST', '/docs', { ...body, task_id: st.task_id ?? null })), tr('已保存'));
    if (r) { if (doc) onDone!(); else nav(`/doc/${r.id}`, { replace: true }); }
  };
  return (
    <Page title={doc ? tr('编辑文档') : tr('写文档')} actions={<><Btn onClick={() => (doc ? onDone!() : nav(-1))}>{tr('取消')}</Btn><Btn kind="primary" busy={busy} disabled={!f.title.trim() || uploading(f.body)} onClick={save}>{tr('保存')}</Btn></>}>
      <div className="space-y-4">
        <Field label={tr('标题')}><input className="field !text-base" autoFocus={!f.title} maxLength={200} value={f.title} onChange={(e) => up({ title: e.target.value })} /></Field>
        <div className="grid sm:grid-cols-3 gap-4"><Field label={tr('分类')}><Pick value={f.category} options={Object.entries(cat)} onChange={(category) => up({ category, ...(pristine ? { body: TEMPLATE[category] ?? '' } : {}) })} /></Field><Field label={tr('项目')}><Pick value={f.project_id} empty={tr('不属于项目')} options={projects.map((p) => [p.id, p.name])} onChange={(v) => up({ project_id: v ? Number(v) : null })} /></Field><Field label={tr('标签，空格隔开')}><input className="field" value={f.tags} onChange={(e) => up({ tags: e.target.value })} /></Field></div>
        <div><Tabs value={view} onChange={setView} items={[{ key: 'write', label: tr('编辑') }, { key: 'read', label: tr('预览') }]} />{view === 'write' ? <MdBox label={tr('正文')} className="font-mono !leading-7 min-h-[55vh]" placeholder={tr('支持 Markdown，图片和视频可以直接粘贴或拖进来')} value={f.body} onChange={(body) => up({ body })} /> : <div className="card px-6 py-5 min-h-[55vh] text-[15px] leading-7"><Md>{f.body || tr('还没有内容。')}</Md></div>}</div>
      </div>
    </Page>
  );
}
