import { tr } from '../../../shared/i18n.ts';
import { Eye, Lock, Pencil, Plus, Sparkles, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, day, useAct, useApi, useBoot, useCan } from '../lib.ts';
import { DraftFiles, thumbUrl, type FileItem } from '../media.tsx';
import { DocIcon } from '../preview.tsx';
import { Btn, Choice, cx, Empty, Field, Files, Loading, Md, Meta, Page, Pick, Section, When } from '../ui.tsx';
import { ARCHIVE_KINDS, guessKind } from '../../../shared/archives.ts';

type Scope = 'all' | 'roles' | 'people' | 'me';
interface Row { id: number; title: string; category: string; tags: string[]; customer_name: string | null; project_id: number | null; project_name: string | null; doc_date: string | null; scope: Scope; owner_name: string; mine: boolean; file_count: number; cover: number | null; updated_at: string }
interface Detail extends Row { note: string; scope_ids: number[]; owner_id: number; files: FileItem[]; same: { id: number; title: string }[]; events: any[]; created_at: string }
type Hit = Row & { where: string };
const SCOPE: [Scope, string][] = [['all', tr('全公司')], ['roles', tr('指定角色')], ['people', tr('指定的人')], ['me', tr('只有我')]];
const ScopeTag = ({ s }: { s: Scope }) => s === 'all' ? null : <span className="inline-flex items-center gap-1 text-[13px] text-ink-3 whitespace-nowrap">{s === 'me' ? <Lock size={13} /> : <Users size={13} />}{SCOPE.find((x) => x[0] === s)![1]}{tr('可见')}</span>;

function List({ list }: { list: (Row & { where?: string })[] }) {
  return <ul className="card rows">{list.map((r) => <li key={r.id}><Link to={`/archive/${r.id}`} className="row flex items-center gap-4 px-5 py-3.5">
    {r.cover ? <img src={thumbUrl(r.cover)} alt="" loading="lazy" className="w-11 h-11 rounded-lg object-cover flex-none bg-sunken" /> : <span className="w-11 h-11 rounded-lg bg-sunken flex-none flex items-center justify-center"><DocIcon name={r.title.includes('.') ? r.title : 'x.docx'} size={20} /></span>}
    <span className="min-w-0 flex-1"><span className="font-medium break-words">{r.title}</span>{r.where && <span className="block text-[13px] text-ink-2 line-clamp-2">{r.where}</span>}<span className="flex flex-wrap items-center gap-x-2 text-[13px] text-ink-3"><span>{[ARCHIVE_KINDS[r.category], r.customer_name, r.project_name, r.doc_date && day(r.doc_date), r.file_count > 1 && tr('{0} 个文件', r.file_count), tr('{0}存的', r.owner_name)].filter(Boolean).join(' · ')}</span>{r.scope && <ScopeTag s={r.scope} />}</span></span>
  </Link></li>)}</ul>;
}
export function Archives() {
  const q = useApi<Row[]>('/archives'), { ai } = useBoot(), nav = useNavigate(), { act, busy } = useAct();
  const [text, setText] = useState(''), [res, setRes] = useState<{ q: string; words: string[]; hits: Hit[] } | null>(null), [pick, setPick] = useState('');
  if (!q.data) return <Loading q={q} />;
  const find = async () => { const t = text.trim(); if (!t) return setRes(null); const r = await act(() => api('POST', '/archives/find', { q: t, smart: ai && t.length > 3 })); if (r) setRes({ q: t, ...r }); };
  const list = q.data.filter((r) => !pick || r.category === pick);
  return (
    <Page title={tr('Archive.tsx#attr|文档归档')} sub={tr('标书、合同、证照、图片都存这里，下次一句话就能找到。')} actions={<Btn kind="primary" icon={<Plus size={16} />} onClick={() => nav('/archive/new')}>{tr('存文件')}</Btn>}>
      <form className="relative mb-5" onSubmit={(e) => { e.preventDefault(); void find(); }}><Sparkles size={19} className="absolute left-5 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none" /><input type="search" aria-label={tr('找文件')} className="field h-14 !pl-13 !pr-28 !rounded-2xl !border-line !text-base shadow-[var(--card-shadow)]" placeholder={tr('说说要找什么，比如：去年给东湾港务投的那份标书')} value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) setRes(null); }} /><Btn type="submit" kind="primary" busy={busy} className="absolute right-2.5 top-1/2 -translate-y-1/2">{tr('找')}</Btn></form>
      {res ? <Section title={tr('“{0}”', res.q)} count={res.hits.length} right={<button type="button" className="link text-[13px]" onClick={() => { setRes(null); setText(''); }}>{tr('看全部')}</button>}>
        {res.hits.length ? <List list={res.hits} /> : <Empty>{tr('没有找到。可能还没存进来，或者存的人没有给你看。换个说法，或者问问同事。')}</Empty>}
        {!!res.words.length && <p className="text-[13px] text-ink-3 mt-3">{tr('AI 还帮你搜了：')}{res.words.join(tr('、'))}{tr('。只有你这句话发给了 AI，文件内容没有。')}</p>}
      </Section> : <>
        <div className="flex flex-wrap gap-1.5 mb-4">{[['', tr('全部')], ...Object.entries(ARCHIVE_KINDS)].map(([k, n]) => { const c = k ? q.data!.filter((x) => x.category === k).length : q.data!.length; return (c > 0 || !k) && <button key={k} type="button" aria-pressed={pick === k} onClick={() => setPick(k)} className={cx('h-8.5 px-3.5 rounded-full border text-[13px] transition-colors', pick === k ? 'border-primary bg-primary text-on-primary' : 'border-line bg-surface hover:border-ink-3')}>{n} <span className="num opacity-70">{c}</span></button>; })}</div>
        {list.length ? <List list={list} /> : <Empty action={<Link to="/archive/new" className="link">{tr('存第一份')}</Link>}>{tr('还没有档案。把散在各人电脑里的标书、合同和图片存进来，就不怕找不到了。')}</Empty>}</>}
    </Page>
  );
}

export function ArchivePage() { const { id } = useParams(); return id === 'new' ? <Edit /> : <View key={id} id={Number(id)} />; }
function View({ id }: { id: number }) {
  const q = useApi<Detail>(`/archives/${id}`), roles = useApi<{ id: number; name: string }[]>('/role-names').data ?? [], { people } = useBoot(), can = useCan(), nav = useNavigate(), { act } = useAct(), [edit, setEdit] = useState(false);
  if (!q.data) return <Loading q={q} />;
  const d = q.data; if (edit) return <Edit d={d} onDone={() => setEdit(false)} />;
  const who = d.scope === 'all' ? tr('全公司') : d.scope === 'me' ? tr('只有存的人') : d.scope_ids.map((x) => (d.scope === 'roles' ? roles.find((r) => r.id === x)?.name : people.find((p) => p.id === x)?.name)).filter(Boolean).join(tr('、'));

  return (
    <Page title={d.title} sub={[ARCHIVE_KINDS[d.category], d.customer_name].filter(Boolean).join(' · ')} actions={d.mine && !(d as any).hidden && <Btn icon={<Pencil size={14} />} onClick={() => setEdit(true)}>{tr('编辑')}</Btn>}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div>
          {!!d.same?.length && <p className="rounded-2xl bg-info-soft text-info px-5 py-3 mb-5">{tr('同样的文件已经存过：')}{d.same.map((x, i) => <span key={x.id}>{i > 0 && tr('、')}<Link className="underline underline-offset-4" to={`/archive/${x.id}`}>{x.title}</Link></span>)}</p>}
          <Section title={tr('文件')} count={d.files.length}><Files entity="archive" id={d.id} files={d.files} canUpload={d.mine} /></Section>
          {d.note && <Section title={tr('备注')}><div className="card px-5 sm:px-7 py-6"><Md>{d.note}</Md></div></Section>}
          {!!d.events?.length && <Section title={tr('记录')}><ul className="card rows">{d.events.map((e) => <li key={e.id} className="flex flex-wrap gap-x-3 px-5 py-2 text-[13px]"><span className="font-medium">{e.who}</span><span className="text-ink-2 break-words min-w-0">{e.summary}</span><span className="ml-auto"><When at={e.created_at} /></span></li>)}</ul></Section>}
        </div>
        <aside><Section title={tr('信息')}><div className="card p-5"><Meta rows={[[tr('谁能看'), <span className="inline-flex gap-1.5"><Eye size={15} className="mt-[3px] text-ink-3 flex-none" />{who}</span>], [tr('存的人'), d.owner_name], [tr('客户'), d.customer_name], [tr('项目'), d.project_id && <Link className="link" to={`/project/${d.project_id}`}>{d.project_name}</Link>], [tr('文件日期'), d.doc_date && day(d.doc_date)], [tr('标签'), d.tags.map((t) => `#${t}`).join(' ')], [tr('存进来'), <When at={d.created_at} />]]} /></div>{d.scope !== 'all' && <p className="text-[13px] text-ink-3 mt-2">{tr('管理员也能看到。')}</p>}</Section>
          {(d.mine || can('admin')) && <Btn size="sm" kind="danger" onClick={async () => { if (await act(() => api('DELETE', `/archives/${id}`), tr('已移到回收站，管理员可以找回'))) nav('/archive'); }}>{tr('删除')}</Btn>}</aside>
      </div>
    </Page>
  );
}

function Edit({ d, onDone }: { d?: Detail; onDone?: () => void }) {
  const nav = useNavigate(), { act, busy } = useAct(), { people, me } = useBoot(), projects = useApi<any[]>('/projects').data ?? [], customers = useApi<string[]>('/customers').data ?? [], roles = useApi<{ id: number; name: string }[]>('/role-names').data ?? [];
  const [f, set] = useState({ title: d?.title ?? '', category: d?.category ?? 'other', note: d?.note ?? '', tags: (d?.tags ?? []).join(' '), customer: d?.customer_name ?? '', project_id: d?.project_id ?? null, doc_date: d?.doc_date ?? '', scope: d?.scope ?? 'all' as Scope, scope_ids: d?.scope_ids ?? [] }), up = (o: Partial<typeof f>) => set((x) => ({ ...x, ...o }));
  const [files, setFiles] = useState<FileItem[]>([]), [sending, setSending] = useState(false), [touched, setTouched] = useState(false), [split, setSplit] = useState(false);
  const base = (n: string) => n.replace(/\.[^.]+$/, '');
  const got = (l: FileItem[]) => { setFiles(l); if (!l.length || d) return; up({ ...(f.title && touched ? {} : { title: base(l[0].name) }), ...(f.category === 'other' ? { category: guessKind(l.map((x) => x.name)) } : {}) }); };
  const body = () => ({ ...f, customer: f.customer || null, tags: f.tags.split(/[\s,，#]+/).filter(Boolean) });
  const save = async () => {
    if (d) { if (await act(() => api('PATCH', `/archives/${d.id}`, body()), tr('已保存'))) onDone!(); return; }
    if (split) { const r = await act(async () => { for (const x of files) await api('POST', '/archives', { ...body(), title: base(x.name), category: f.category === 'other' ? guessKind([x.name]) : f.category, file_ids: [x.id] }); return true; }, tr('存好了 {0} 份', files.length)); if (r) nav('/archive', { replace: true }); return; }
    const r = await act(() => api('POST', '/archives', { ...body(), file_ids: files.map((x) => x.id) }), tr('存好了')); if (r) nav(`/archive/${r.id}`, { replace: true });
  };
  const options = f.scope === 'roles' ? roles : people.filter((p) => p.active && p.id !== me.id), ready = d ? !!f.title.trim() : !!files.length && (split || !!f.title.trim());
  return (
    <Page title={d ? tr('编辑档案') : tr('存文件')} actions={<><Btn onClick={() => (d ? onDone!() : nav(-1))}>{tr('取消')}</Btn><Btn kind="primary" busy={busy} disabled={!ready || sending || (['roles', 'people'].includes(f.scope) && !f.scope_ids.length)} onClick={save}>{d ? tr('保存') : tr('Archive.tsx#str|归档')}</Btn></>}>
      <div className="max-w-[820px] card p-5 sm:p-7 space-y-6">
        {!d && <div><span className="block font-medium mb-1.5">{tr('文件')}</span><DraftFiles value={files} onChange={got} onBusy={setSending} />{files.length > 1 && <label className="flex items-center gap-2 mt-3 cursor-pointer"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} />{tr('这几个互不相关，每个单独存一份')}</label>}</div>}
        {!split && <Field label={tr('名字')}><input className="field" maxLength={200} value={f.title} onChange={(e) => { setTouched(true); up({ title: e.target.value }); }} /></Field>}
        <div><span className="block font-medium mb-1.5">{tr('分类')}</span><Choice label={tr('分类')} value={f.category} onChange={(category) => up({ category })} items={Object.entries(ARCHIVE_KINDS)} /></div>
        <div><span className="block font-medium mb-1.5">{tr('谁能看')}</span><Choice<Scope> label={tr('谁能看')} value={f.scope} onChange={(scope) => up({ scope, scope_ids: [] })} items={SCOPE} />
          {['roles', 'people'].includes(f.scope) && <div className="flex flex-wrap gap-2 mt-3">{options.map((o) => { const on = f.scope_ids.includes(o.id); return <label key={o.id} className={cx('inline-flex items-center gap-2 h-9 px-3 rounded-full border cursor-pointer', on ? 'border-brand bg-brand-soft text-brand-ink' : 'border-line-strong')}><input type="checkbox" checked={on} onChange={() => up({ scope_ids: on ? f.scope_ids.filter((x) => x !== o.id) : [...f.scope_ids, o.id] })} />{o.name}</label>; })}</div>}
          <p className="text-[13px] text-ink-3 mt-2">{tr('别人搜不到也打不开没给他看的档案。管理员能看到全部。')}</p></div>
        <div className="grid sm:grid-cols-3 gap-5"><Field label={tr('客户')}><input className="field" list="arc-customers" maxLength={100} value={f.customer} onChange={(e) => up({ customer: e.target.value })} /><datalist id="arc-customers">{customers.map((c) => <option key={c} value={c} />)}</datalist></Field><Field label={tr('项目')}><Pick value={f.project_id} empty={tr('不属于项目')} options={projects.map((p) => [p.id, p.name])} onChange={(v) => up({ project_id: v ? Number(v) : null })} /></Field><Field label={tr('文件日期')}><input type="date" className="field" value={f.doc_date} onChange={(e) => up({ doc_date: e.target.value })} /></Field></div>
        <Field label={tr('备注')} hint={tr('写几句以后会用来找它的话，扫描件和图片尤其需要')}><textarea className="field" rows={3} value={f.note} onChange={(e) => up({ note: e.target.value })} /></Field>
        <Field label={tr('标签，空格隔开')}><input className="field" value={f.tags} onChange={(e) => up({ tags: e.target.value })} /></Field>
      </div>
    </Page>
  );
}
