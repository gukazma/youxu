import { tr } from '../../../shared/i18n.ts';
import { Heart, MessageSquare, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, copy, day, useAct, useApi, useBoot, type Tone } from '../lib.ts';
import { Thumb, viewUrl } from '../media.tsx';
import { Avatar, Btn, Chip, Choice, cx, Dialog, Empty, Field, Loading, Md, MdBox, Meta, Page, Pick, Section, Tabs, Terrain, uploading, When } from '../ui.tsx';

const STAGE: Record<string, [string, Tone]> = { idea: [tr('想法'), 'plain'], trying: [tr('在试'), 'brand'], result: [tr('有成果'), 'info'], landed: [tr('用起来了'), 'info'], paused: [tr('先放放'), 'plain'] };
const KINDS: [string, string][] = [['progress', tr('进展')], ['result', tr('实验成果')], ['lesson', tr('经验')], ['idea', tr('点子')], ['ask', tr('求助')]];
const kindName = (k: string) => KINDS.find((x) => x[0] === k)?.[1] ?? k;
interface Dir { id: number; title: string; excerpt: string; stage: string; tags: string[]; owner_id: number; owner_name: string; cover: { id: number; video: boolean; bare?: boolean } | null; members: string[]; posts: number; last_at: string; joined: boolean; created_at: string }
interface Detail extends Dir { summary: string; can_edit: boolean; feed: Post[] }
export interface Post { id: number; explore_id: number; explore_title: string; kind: string; title: string; body: string; via: string; who: string; created_at: string; edited: boolean; likes: number; liked: boolean; can_edit: boolean; can_remove: boolean; comments: { id: number; who: string; body: string; via: string; created_at: string }[] }

export function Explore() {
  const q = useApi<Dir[]>('/explore', 30_000), nav = useNavigate(), [add, setAdd] = useState(false), [share, setShare] = useState(false), [all, setAll] = useState(false), [kind, setKind] = useState('all'), [limit, setLimit] = useState(10);
  const feed = useApi<Post[]>(`/explore/feed?limit=${limit}${kind === 'all' ? '' : `&kind=${kind}`}`, 30_000);
  if (!q.data) return <Loading q={q} />;
  const list = q.data, shown = all ? list : list.slice(0, 6);
  return (
    <Page title={tr('探索')} sub={tr('大家正在试的新方向。进展、好玩的实验成果和踩过的坑，都发在这里。')} actions={<><Btn icon={<Plus size={16} />} onClick={() => setAdd(true)}>{tr('开一个方向')}</Btn>{!!list.length && <Btn kind="primary" icon={<Send size={15} />} onClick={() => setShare(true)}>{tr('分享')}</Btn>}</>}>
      {list.length ? <>
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3 mb-4">{shown.map((e) => <li key={e.id}><Card e={e} /></li>)}</ul>
        {list.length > 6 && <Btn size="sm" kind="ghost" onClick={() => setAll(!all)}>{all ? tr('收起') : tr('看全部 {0} 个方向', list.length)}</Btn>}
        <Section title={tr('最近的分享')} className="mt-9 max-w-[820px]">
          <Tabs value={kind} onChange={(k) => { setKind(k); setLimit(10); }} items={[{ key: 'all', label: tr('全部') }, ...KINDS.map(([key, label]) => ({ key, label }))]} />
          {!feed.data ? <Loading q={feed} /> : feed.data.length ? <><ul className="space-y-4">{feed.data.map((p) => <PostCard key={p.id} p={p} from />)}</ul>{feed.data.length >= limit && limit < 50 && <div className="mt-4 text-center"><Btn onClick={() => setLimit(Math.min(50, limit + 20))}>{tr('再看一些')}</Btn></div>}</> : <Empty>{tr('还没有人发过这一类。')}</Empty>}
        </Section>
      </> : <Empty action={<Btn kind="primary" onClick={() => setAdd(true)}>{tr('开一个方向')}</Btn>}>{tr('还没有人开始。你在试什么新东西？开一个方向，把进展和成果放上来给大家看。')}</Empty>}
      <Dialog open={add} onClose={() => setAdd(false)} title={tr('开一个方向')} width={720}><DirForm onDone={(id) => { setAdd(false); if (id) nav(`/explore/${id}`); }} /></Dialog>
      <Dialog open={share} onClose={() => setShare(false)} title={tr('分享')} width={720}><PostForm dirs={list} onDone={() => setShare(false)} /></Dialog>
    </Page>
  );
}
/** 视频没有封面图时，直接显示视频的第一帧。 */
function Cover({ e, className }: { e: Dir; className: string }) {
  if (!e.cover) return <Terrain seed={e.id} className={className} />;
  return e.cover.bare ? <span className={cx('block bg-rail overflow-hidden', className)}><video muted playsInline preload="metadata" tabIndex={-1} aria-hidden src={`${viewUrl(e.cover.id)}#t=0.5`} className="w-full h-full object-cover pointer-events-none" /></span> : <Thumb id={e.cover.id} video={e.cover.video} className={className} />;
}
function Faces({ names }: { names: string[] }) {
  return <span className="flex items-center" role="img" aria-label={tr('参与的人：{0}', names.join(tr('、')))}>{names.slice(0, 4).map((n, i) => <span key={n} className={cx('rounded-full ring-2 ring-surface', !!i && '-ml-2')}><Avatar name={n} size={26} /></span>)}{names.length > 4 && <span className="num ml-1.5 text-[13px] text-ink-3">+{names.length - 4}</span>}</span>;
}
const Card = ({ e }: { e: Dir }) => (
  <Link to={`/explore/${e.id}`} className="card lift group overflow-hidden flex flex-col h-full">
    <span className="block overflow-hidden"><Cover e={e} className="aspect-[16/9] transition-transform duration-500 group-hover:scale-[1.035]" /></span>
    <span className="p-5 sm:p-6 flex flex-col flex-1">
      <span className="flex items-start gap-3"><span className="font-semibold text-[17px] leading-7 flex-1 min-w-0 break-words">{e.title}</span><span className="pt-[2px]"><Chip tone={STAGE[e.stage][1]}>{STAGE[e.stage][0]}</Chip></span></span>
      {e.excerpt && <span className="text-[13px] text-ink-2 line-clamp-2 mt-1">{e.excerpt}</span>}
      <span className="mt-auto pt-5 flex items-center justify-between gap-3"><Faces names={e.members} /><span className="text-[13px] text-ink-3 text-right">{e.posts ? <><span className="num">{e.posts}</span> {tr('条 ·', e.posts)} <When at={e.last_at} /></> : tr('还没有内容')}</span></span>
    </span>
  </Link>
);

export function ExplorePage() { const { id } = useParams(); return <One key={id} id={Number(id)} />; }
function One({ id }: { id: number }) {
  const q = useApi<Detail>(`/explore/${id}`, 30_000), nav = useNavigate(), { me } = useBoot(), { act, busy } = useAct(), [edit, setEdit] = useState(false), [write, setWrite] = useState(false), [kind, setKind] = useState('all'), [sp] = useSearchParams(), target = Number(sp.get('post')), jumped = useRef(0);
  // 从通知点进来，直接滚到那一条。
  useEffect(() => { if (!q.data || !target || jumped.current === target) return; jumped.current = target; requestAnimationFrame(() => document.getElementById(`post-${target}`)?.scrollIntoView({ block: 'center' })); }, [q.data, target]);
  if (!q.data) return <Loading q={q} />;
  const e = q.data, used = KINDS.filter(([k]) => e.feed.some((p) => p.kind === k)), list = e.feed.filter((p) => kind === 'all' || p.kind === kind), mine = e.owner_id === me.id;
  const say = tr('把你在「{0}」上的最新进展、有意思的结果和踩过的坑，用 youxu 的 post_exploration 发到探索方向 {1}。写给没参与的同事看，有图或短视频就先用 upload_image、upload_video 传上去。', e.title, id);
  return (
    <Page title={<span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">{e.title}<Chip tone={STAGE[e.stage][1]}>{STAGE[e.stage][0]}</Chip></span>} sub={tr('探索 · {0}发起', e.owner_name)} actions={<>{!mine && <Btn busy={busy} onClick={() => act(() => api('POST', `/explore/${id}/join`, { on: !e.joined }), e.joined ? tr('已退出，不再收到通知') : tr('已加入，有新内容会通知你'))}>{e.joined ? tr('退出') : tr('我也参与')}</Btn>}{e.can_edit && <Btn icon={<Pencil size={14} />} onClick={() => setEdit(true)}>{tr('编辑')}</Btn>}</>}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {e.summary && <article className="card px-5 sm:px-8 py-6 mb-6"><Md>{e.summary}</Md></article>}
          <div className="mb-6">{write ? <div className="card p-5 sm:p-6"><PostForm id={id} onDone={() => setWrite(false)} /></div>
            : <button type="button" onClick={() => setWrite(true)} className="card lift w-full flex items-center gap-3 px-5 py-4 text-left text-ink-2"><Avatar name={me.name} size={32} /><span className="min-w-0">{tr('分享进展、成果，或者踩过的坑')}</span></button>}</div>
          {used.length > 1 && <Tabs value={kind} onChange={setKind} items={[{ key: 'all', label: tr('全部'), count: e.feed.length }, ...used.map(([key, label]) => ({ key, label, count: e.feed.filter((p) => p.kind === key).length }))]} />}
          {list.length ? <ul className="space-y-4 mb-9">{list.map((p) => <PostCard key={p.id} p={p} hot={p.id === target} />)}</ul> : <Empty>{tr('还没有内容。第一条可以写：想试什么，先从哪一步开始。')}</Empty>}
        </div>
        <aside className="max-lg:mt-4">
          <Section title={tr('信息')}><div className="card p-5"><Meta rows={[[tr('参与的人'), <span className="flex flex-wrap gap-x-3 gap-y-1.5">{e.members.map((n) => <span key={n} className="inline-flex items-center gap-1.5"><Avatar name={n} size={22} />{n}</span>)}</span>], [tr('标签'), e.tags.length > 0 && <span className="flex flex-wrap gap-1.5">{e.tags.map((t) => <Chip key={t}>{t}</Chip>)}</span>], [tr('开始'), day(e.created_at)]]} /></div></Section>
          <Section title={tr('让 AI 工具来发')}><div className="card p-5"><p className="text-ink-2 mb-3">{tr('你在用 Claude Code 或 Codex 做这个方向的话，把这句话贴给它，它会自己整理好发上来。')}</p><Btn size="sm" onClick={() => copy(say)}>{tr('复制这句话')}</Btn><Link className="link text-[13px] ml-3" to="/me">{tr('还没接入？')}</Link></div></Section>
        </aside>
      </div>
      <Dialog open={edit} onClose={() => setEdit(false)} title={tr('编辑方向')} width={720}><DirForm e={e} onDone={() => setEdit(false)} onRemoved={() => nav('/explore')} /></Dialog>
    </Page>
  );
}

/** 一条分享。太长的先收起来，免得一条占满整页。 */
export function PostCard({ p, from, hot }: { p: Post; from?: boolean; hot?: boolean }) {
  const { act, busy } = useAct(), [edit, setEdit] = useState(false), [talk, setTalk] = useState(false), [text, setText] = useState(''), box = useRef<HTMLDivElement>(null), [tall, setTall] = useState(false), [open, setOpen] = useState(false), [gone, setGone] = useState(false);
  useEffect(() => { const el = box.current; if (!el) return; const o = new ResizeObserver(() => setTall(el.scrollHeight > 760)); o.observe(el.firstElementChild ?? el); return () => o.disconnect(); }, [edit]);
  const send = () => text.trim() && !uploading(text) && act(() => api('POST', `/explore/posts/${p.id}/reply`, { body: text })).then((r) => { if (r) setText(''); });
  const b = 'inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] text-[13px] hover:bg-sunken transition-colors', shut = tall && !open;
  return (
    <li id={`post-${p.id}`} className={cx('card p-5 sm:p-6', hot && 'outline-2 outline-brand')}>
      <div className="flex items-start gap-3"><Avatar name={p.who} size={36} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium">{p.who}</span><Chip tone={p.kind === 'result' ? 'brand' : p.kind === 'ask' ? 'jump' : 'plain'}>{kindName(p.kind)}</Chip>{p.via === 'ai' && <Chip>{tr('由 AI 工具写入')}</Chip>}</div>
        <div className="text-[13px] text-ink-2">{from && <><Link className="link" to={`/explore/${p.explore_id}?post=${p.id}`}>{p.explore_title}</Link> · </>}<When at={p.created_at} />{p.edited && <span className="text-ink-3"> {tr('· 改过')}</span>}</div></div>
        {(p.can_edit || p.can_remove) && !edit && <span className="flex flex-none -mr-2">{p.can_edit && <button type="button" aria-label={tr('修改这条')} title={tr('attr|修改')} className="p-2 rounded-lg text-ink-3 hover:bg-sunken hover:text-ink" onClick={() => setEdit(true)}><Pencil size={15} /></button>}{p.can_remove && <button type="button" aria-label={tr('删除这条')} title={tr('删除')} className="p-2 rounded-lg text-ink-3 hover:bg-sunken hover:text-bad" onClick={() => setGone(true)}><Trash2 size={15} /></button>}</span>}</div>
      {edit ? <div className="mt-4"><PostForm p={p} onDone={() => setEdit(false)} /></div> : <>
        {p.title && <h3 className="font-semibold text-[17px] leading-7 mt-3.5 break-words">{p.title}</h3>}
        <div ref={box} className={cx('gallery relative mt-1.5 overflow-hidden', shut && 'max-h-[640px]')}><div><Md>{p.body}</Md></div>{shut && <span className="absolute inset-x-0 bottom-0 h-24 bg-[linear-gradient(to_top,var(--surface),transparent)] pointer-events-none" />}</div>
        {tall && <button type="button" className="link text-[13px] mt-2" onClick={() => setOpen(!open)}>{open ? tr('收起') : tr('展开全文')}</button>}
        <div className="flex items-center gap-1 mt-3 -ml-3"><button type="button" disabled={busy} aria-pressed={p.liked} aria-label={tr('有意思，{0} 人', p.likes)} className={cx(b, p.liked ? 'text-brand-ink font-medium' : 'text-ink-2')} onClick={() => act(() => api('POST', `/explore/posts/${p.id}/like`, { on: !p.liked }))}><Heart size={16} fill={p.liked ? 'currentColor' : 'none'} />{tr('有意思')}{!!p.likes && <span className="num">{p.likes}</span>}</button>
          <button type="button" aria-expanded={talk} className={cx(b, 'text-ink-2')} onClick={() => setTalk(!talk)}><MessageSquare size={16} />{tr('回复')}{!!p.comments.length && <span className="num">{p.comments.length}</span>}</button></div>
        {(talk || !from) && !!p.comments.length && <ol className="mt-3 pt-4 border-t border-line space-y-3.5">{p.comments.map((c) => <li key={c.id} className="flex gap-2.5"><Avatar name={c.who} size={26} /><div className="min-w-0 flex-1 gallery"><div className="flex flex-wrap items-center gap-x-2 text-[13px]"><span className="font-medium">{c.who}</span>{c.via === 'ai' && <Chip>{tr('由 AI 工具写入')}</Chip>}<When at={c.created_at} /></div><Md>{c.body}</Md></div></li>)}</ol>}
        {talk && <div className="mt-4"><MdBox label={tr('回复')} rows={2} autoFocus placeholder={tr('说说你的想法')} value={text} onChange={setText} onSubmit={send}><Btn size="sm" kind="primary" busy={busy} disabled={!text.trim() || uploading(text)} onClick={send}>{tr('发送')}</Btn></MdBox></div>}</>}
      <Dialog open={gone} onClose={() => setGone(false)} title={tr('删除这条分享？')}><p className="text-ink-2">{tr('删掉后大家就看不到了，管理员可以在回收站找回。')}</p><div className="flex justify-end gap-2 mt-5"><Btn onClick={() => setGone(false)}>{tr('取消')}</Btn><Btn kind="danger" busy={busy} onClick={() => act(() => api('DELETE', `/explore/posts/${p.id}`), tr('已删除'))}>{tr('删除')}</Btn></div></Dialog>
    </li>
  );
}
function PostForm({ id, p, dirs, onDone }: { id?: number; p?: Post; dirs?: Dir[]; onDone: () => void }) {
  const first = dirs?.find((d) => d.joined) ?? dirs?.[0], [to, setTo] = useState(id ?? first?.id ?? 0), [f, set] = useState({ kind: p?.kind ?? 'progress', title: p?.title ?? '', body: p?.body ?? '' }), up = (o: Partial<typeof f>) => set((x) => ({ ...x, ...o })), { act, busy } = useAct();
  const save = async () => { if (!f.body.trim() || uploading(f.body)) return; if (await act(() => (p ? api('PATCH', `/explore/posts/${p.id}`, f) : api('POST', `/explore/${to}/posts`, f)), p ? tr('已保存') : tr('发出去了'))) onDone(); };
  return (
    <div className="space-y-4">
      {dirs && <Field label={tr('发到哪个方向')}><Pick value={to} options={dirs.map((d) => [d.id, d.title])} onChange={(v) => setTo(Number(v))} /></Field>}
      <Choice label={tr('类型')} value={f.kind} onChange={(kind) => up({ kind })} items={KINDS} />
      <Field label={tr('标题')}><input className="field" autoFocus maxLength={100} placeholder={tr('一句话说出亮点，可以不填')} value={f.title} onChange={(e) => up({ title: e.target.value })} /></Field>
      <div><span className="block font-medium mb-1.5">{tr('内容')}</span><MdBox label={tr('内容')} rows={6} placeholder={tr('试了什么，结果怎样，有什么意外的发现。图片和视频直接放进来。')} value={f.body} onChange={(body) => up({ body })} onSubmit={save} /></div>
      <div className="flex justify-end gap-2"><Btn onClick={onDone}>{tr('取消')}</Btn><Btn kind="primary" busy={busy} disabled={!f.body.trim() || uploading(f.body)} onClick={save}>{p ? tr('保存') : tr('发布')}</Btn></div>
    </div>
  );
}
function DirForm({ e, onDone, onRemoved }: { e?: Detail; onDone: (id?: number) => void; onRemoved?: () => void }) {
  const { act, busy } = useAct(), [f, set] = useState({ title: e?.title ?? '', summary: e?.summary ?? '', stage: e?.stage ?? 'trying', tags: (e?.tags ?? []).join(tr('、')) }), up = (o: Partial<typeof f>) => set((x) => ({ ...x, ...o })), [sure, setSure] = useState(false);
  const save = async () => { const body = { ...f, tags: f.tags.split(/[、,，\s]+/).filter(Boolean) }; const r = await act(() => (e ? api('PATCH', `/explore/${e.id}`, body) : api('POST', '/explore', body)), e ? tr('已保存') : tr('开好了，发第一条吧')); if (r) onDone(e ? undefined : r.id); };
  return (
    <form className="space-y-4" onSubmit={(x) => { x.preventDefault(); void save(); }}>
      <Field label={tr('名字')}><input className="field" required autoFocus maxLength={100} placeholder={tr('比如：语音输入')} value={f.title} onChange={(x) => up({ title: x.target.value })} /></Field>
      <div><span className="block font-medium mb-1.5">{tr('介绍')}</span><MdBox label={tr('介绍')} rows={6} placeholder={tr('想试什么，为什么值得试，打算怎么试。')} value={f.summary} onChange={(summary) => up({ summary })} /></div>
      <div><span className="block font-medium mb-1.5">{tr('到哪一步了')}</span><Choice label={tr('到哪一步了')} value={f.stage} onChange={(stage) => up({ stage })} items={Object.entries(STAGE).map(([k, v]) => [k, v[0]])} /></div>
      <Field label={tr('标签')} hint={tr('用顿号或空格隔开，最多 8 个')}><input className="field" value={f.tags} onChange={(x) => up({ tags: x.target.value })} /></Field>
      {sure && <p className="rounded-xl bg-bad-soft text-bad px-4 py-3">{tr('删掉后，里面大家发的内容也一起看不到了。管理员可以在回收站找回。')}</p>}
      <div className="flex justify-end gap-2">{e && <Btn kind="danger" className="mr-auto" busy={busy} onClick={async () => { if (!sure) return setSure(true); if (await act(() => api('DELETE', `/explore/${e.id}`), tr('已删除，管理员可以找回'))) onRemoved!(); }}>{sure ? tr('确定删除') : tr('删除这个方向')}</Btn>}<Btn onClick={() => onDone()}>{tr('取消')}</Btn><Btn type="submit" kind="primary" busy={busy} disabled={!f.title.trim() || uploading(f.summary)}>{e ? tr('保存') : tr('开始')}</Btn></div>
    </form>
  );
}
/** 工作台上的一小块：最近谁发了什么。 */
export function LatestExplore() {
  const { data } = useApi<Post[]>('/explore/feed?limit=3', 60_000);
  if (!data?.length) return null;
  return <Section title={tr('最近的探索')} right={<Link className="link" to="/explore">{tr('查看全部')}</Link>}><ul className="card rows">{data.map((p) => <li key={p.id}><Link to={`/explore/${p.explore_id}?post=${p.id}`} className="row block px-5 py-3"><span className="font-medium break-words line-clamp-2">{p.title || p.body.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*`>|]/g, '').trim() || kindName(p.kind)}</span><span className="block text-[13px] text-ink-2">{p.who} · {p.explore_title} · <When at={p.created_at} /></span></Link></li>)}</ul></Section>;
}
