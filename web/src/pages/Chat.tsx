import { tr } from '../../../shared/i18n.ts';
import { ArrowUp, BellOff, ChevronLeft, Download, LoaderCircle, MessagesSquare, Paperclip, Plus, Reply, Search, Undo2, UserPlus, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ago, api, bytes, full, qc, toast, useAct, useApi, useBoot } from '../lib.ts';
import { openLightbox, thumbUrl, upload, viewUrl } from '../media.tsx';
import { DocIcon, openDoc, previewKind } from '../preview.tsx';
import { Avatar, Btn, cx, Dialog, Empty, Field, Loading } from '../ui.tsx';
import { bridge } from './Assist.tsx';

interface F { id: number; name: string; size: number; mime: string; has_thumb: boolean }
interface Msg { id: number; user_id: number | null; who: string | null; body: string; files: F[]; recalled: boolean; created_at: string; reply: { id: number; who: string | null; text: string } | null }
interface ChatRow { id: number; kind: 'direct' | 'group'; name: string; muted: boolean; members: { id: number; name: string }[]; last: { who: string | null; user_id: number | null; text: string; at: string } | null; unread: number }
interface Room { id: number; kind: 'direct' | 'group'; name: string; muted: boolean; mine: boolean; members: { id: number; name: string; last_read: number; active: number }[]; items: Msg[]; more: boolean }

/** 整个网页只开一条长连接，放在外框里，换页也不断。 */
export function useChatStream(): number {
  const { me } = useBoot(), { data } = useApi<ChatRow[]>('/chats', 120_000);
  useEffect(() => {
    const s = new EventSource('/api/chat-stream');
    s.onmessage = (e) => {
      const m = JSON.parse(e.data); if (m.type !== 'read') void qc.invalidateQueries({ queryKey: ['/chats'] }); if (m.chat) void qc.invalidateQueries({ queryKey: [`/chats/${m.chat}/messages`] }); else void qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/chats/') });
      if (m.type === 'message' && m.message && m.message.user_id !== me.id && !m.muted.includes(me.id)) bridge?.notify(tr('{0}：{1}', m.title, m.text), `/chat/${m.chat}`);
    };
    return () => s.close();
  }, [me.id]);
  return data?.reduce((n, c) => n + (c.muted ? 0 : c.unread), 0) ?? 0;
}

const Group = ({ size }: { size: number }) => <span className="inline-flex flex-none items-center justify-center rounded-full bg-sunken text-ink-2" style={{ width: size, height: size }}><MessagesSquare size={size * 0.48} /></span>;
export function Chat() {
  const { id } = useParams(), cur = Number(id) || null, { me } = useBoot(), q = useApi<ChatRow[]>('/chats'), [make, setMake] = useState(false), [find, setFind] = useState('');
  if (!q.data) return <Loading q={q} />;
  const list = q.data.filter((c) => !find || c.name.includes(find) || c.members.some((m) => m.name.includes(find)));
  return (
    <div className="h-full flex px-0 sm:px-9 pb-0 sm:pb-6 gap-5">
      <section aria-label={tr('聊天列表')} className={cx('w-full md:w-[300px] flex-none flex-col min-h-0', cur ? 'hidden md:flex' : 'flex')}>
        <div className="flex items-center justify-between px-4 sm:px-0 pt-3 pb-4"><h1 className="text-[25px] font-semibold">{tr('聊天')}</h1><Btn size="sm" icon={<Plus size={15} />} onClick={() => setMake(true)}>{tr('发起聊天')}</Btn></div>
        <div className="relative px-4 sm:px-0 mb-3"><Search size={15} className="absolute left-7.5 sm:left-3.5 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none" /><input type="search" aria-label={tr('搜聊天')} className="field !pl-9.5" placeholder={tr('搜人或群')} value={find} onChange={(e) => setFind(e.target.value)} /></div>
        <ul className="flex-1 min-h-0 overflow-y-auto space-y-0.5 px-2 sm:px-0">{list.map((c) => <li key={c.id}><Link to={`/chat/${c.id}`} aria-current={c.id === cur || undefined} className={cx('flex items-center gap-3 rounded-xl px-3 py-2.5', c.id === cur ? 'bg-surface ring-1 ring-line shadow-[var(--card-shadow)]' : 'hover:bg-sunken')}>
          {c.kind === 'group' ? <Group size={40} /> : <Avatar name={c.name} size={40} />}
          <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><span className="font-medium truncate">{c.name}</span>{c.muted && <BellOff size={13} className="text-ink-3 flex-none" />}{c.last && <span className="ml-auto text-xs text-ink-3 whitespace-nowrap">{ago(c.last.at)}</span>}</span><span className="flex gap-2"><span className="text-[13px] text-ink-3 truncate">{c.last ? `${c.kind === 'group' && c.last.who && c.last.user_id !== me.id ? tr('{0}：', c.last.who) : ''}${c.last.text}` : tr('还没说过话')}</span>{c.unread > 0 && <span className={cx('num ml-auto flex-none min-w-[18px] h-[18px] px-1 rounded-full text-[11px] leading-[18px] text-center font-medium', c.muted ? 'bg-sunken text-ink-2' : 'bg-bad text-surface')}>{c.unread > 99 ? '99+' : c.unread}</span>}</span></span>
        </Link></li>)}{!list.length && <li className="px-4 py-8 text-center text-ink-2">{find ? tr('没有找到。') : tr('还没有聊天。点“发起聊天”，选同事就行。')}</li>}</ul>
      </section>
      <section className={cx('flex-1 min-w-0 min-h-0 flex-col overflow-hidden md:bg-surface md:rounded-2xl md:border md:border-line md:shadow-[var(--card-shadow)]', cur ? 'flex' : 'hidden md:flex')}>{cur ? <RoomView key={cur} id={cur} /> : <div className="flex-1 flex items-center justify-center text-ink-3">{tr('选一个聊天')}</div>}</section>
      <Dialog open={make} onClose={() => setMake(false)} title={tr('发起聊天')}>{make && <People onDone={() => setMake(false)} />}</Dialog>
    </div>
  );
}

function Pickers({ value, onChange, not = [] }: { value: number[]; onChange: (v: number[]) => void; not?: number[] }) {
  const { people, me } = useBoot(), [q, setQ] = useState(''), list = people.filter((p) => p.active && p.id !== me.id && !not.includes(p.id) && (!q || p.name.includes(q)));
  return <><input type="search" aria-label={tr('搜同事')} className="field mb-2" placeholder={tr('搜名字')} value={q} onChange={(e) => setQ(e.target.value)} /><ul className="max-h-[40vh] overflow-y-auto">{list.map((p) => <li key={p.id}><label className="flex items-center gap-3 rounded-xl px-2.5 py-2 hover:bg-sunken cursor-pointer"><input type="checkbox" checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} /><Avatar name={p.name} size={30} /><span>{p.name}</span><span className="text-[13px] text-ink-3">{p.title}</span></label></li>)}{!list.length && <li className="py-6 text-center text-ink-2">{tr('没有别的同事了。请管理员先建账号。')}</li>}</ul></>;
}
function People({ onDone }: { onDone: () => void }) {
  const [ids, setIds] = useState<number[]>([]), [name, setName] = useState(''), nav = useNavigate(), { act, busy } = useAct(), group = ids.length > 1;
  return <form onSubmit={async (e) => { e.preventDefault(); const r = await act(() => api('POST', '/chats', { kind: group ? 'group' : 'direct', user_ids: ids, name })); if (r) { onDone(); nav(`/chat/${r.id}`); } }}><Pickers value={ids} onChange={setIds} />{group && <div className="mt-4"><Field label={tr('群名')}><input className="field" maxLength={50} placeholder={tr('不填就用成员的名字')} value={name} onChange={(e) => setName(e.target.value)} /></Field></div>}<div className="flex justify-end mt-4"><Btn type="submit" kind="primary" busy={busy} disabled={!ids.length}>{group ? tr('建群（{0} 人）', ids.length + 1) : tr('开始聊天')}</Btn></div></form>;
}

const LINK = /(https?:\/\/[^\s，。；！？）】]+|\b[RT]-\d+\b)/g;
/** 网址能点，R-12、T-5 这样的编号直接跳到需求和任务。 */
function Text({ children }: { children: string }) { return <>{children.split(LINK).map((s, i): ReactNode => { if (i % 2 === 0) return s; const m = s.match(/^([RT])-(\d+)$/); return m ? <Link key={i} className="underline underline-offset-3" to={`/${m[1] === 'R' ? 'request' : 'task'}/${m[2]}`}>{s}</Link> : <a key={i} className="underline underline-offset-3 break-all" href={s} target="_blank" rel="noreferrer noopener">{s}</a>; })}</>; }

function RoomView({ id }: { id: number }) {
  const { me } = useBoot(), nav = useNavigate(), st = (useLocation().state ?? {}) as { text?: string }, q = useApi<Room>(`/chats/${id}/messages`), [older, setOlder] = useState<Msg[]>([]), [more, setMore] = useState<boolean | null>(null);
  const [text, setText] = useState(st.text ?? ''), [reply, setReply] = useState<Msg | null>(null), [sending, setSending] = useState<{ name: string; p: number } | null>(null), [info, setInfo] = useState(false), [over, setOver] = useState(false);
  const box = useRef<HTMLOListElement>(null), input = useRef<HTMLInputElement>(null), field = useRef<HTMLTextAreaElement>(null), stick = useRef(true);
  const d = q.data, items = d ? [...older.filter((o) => o.id < (d.items[0]?.id ?? Infinity)), ...d.items] : [], last = items.at(-1)?.id ?? 0;
  useEffect(() => { if (stick.current) box.current?.scrollTo(0, box.current.scrollHeight); }, [last, d?.id]);
  // 看得见这一页时才算读过。
  useEffect(() => { const seen = () => { if (last && document.visibilityState === 'visible') void api('POST', `/chats/${id}/read`, { id: last }).then(() => qc.invalidateQueries({ queryKey: ['/chats'] })).catch(() => {}); }; seen(); document.addEventListener('visibilitychange', seen); return () => document.removeEventListener('visibilitychange', seen); }, [last, id]);
  if (!d) return <Loading q={q} />;
  const send = async (body: string, files: File[] = []) => {
    if (!body.trim() && !files.length) return;
    stick.current = true;
    try {
      const ids: number[] = []; for (const f of files) { setSending({ name: f.name, p: 0 }); ids.push((await upload(f, 'draft', null, (p) => setSending({ name: f.name, p }))).id); }
      if (!files.length) setText('');
      await api('POST', `/chats/${id}/messages`, { body, file_ids: ids, reply_to: reply?.id ?? null }); setReply(null); await qc.invalidateQueries({ queryKey: [`/chats/${id}/messages`] });
    } catch (e) { toast((e as Error).message, true); if (!files.length) setText((t) => t || body); } finally { setSending(null); }
  };
  const load = async () => { const el = box.current!, h = el.scrollHeight; stick.current = false; const r = await api<Room>('GET', `/chats/${id}/messages?before=${items[0].id}`); setOlder([...r.items, ...older]); setMore(r.more); requestAnimationFrame(() => { el.scrollTop += el.scrollHeight - h; }); };
  const others = d.members.filter((m) => m.id !== me.id), readBy = (m: Msg) => others.filter((x) => x.last_read >= m.id).length;
  return (
    <div className="flex-1 min-h-0 flex flex-col" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void send('', [...e.dataTransfer.files]); }}>
      <header className="flex items-center gap-3 px-3 sm:px-6 h-15 border-b border-line flex-none"><Link to="/chat" aria-label={tr('返回聊天列表')} className="md:hidden p-2 -ml-1 text-ink-2"><ChevronLeft size={21} /></Link><button type="button" className="min-w-0 text-left" onClick={() => setInfo(true)}><span className="block font-semibold text-base truncate">{d.name}</span>{d.kind === 'group' && <span className="block text-xs text-ink-3">{d.members.length} {tr('人', d.members.length)}</span>}</button><Btn size="sm" kind="ghost" className="ml-auto" icon={<UserPlus size={15} />} onClick={() => setInfo(true)}>{d.kind === 'group' ? tr('成员') : tr('更多')}</Btn></header>
      <ol ref={box} aria-label={tr('消息')} aria-live="polite" className={cx('flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-5 space-y-4', over && 'bg-brand-soft/60')} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {(more ?? d.more) && !!items.length && <li className="text-center"><button type="button" className="link text-[13px]" onClick={load}>{tr('看更早的')}</button></li>}
        {!items.length && <li className="text-center text-ink-3 py-10">{tr('说点什么吧。文件也可以直接拖进来。')}</li>}
        {items.map((m, i) => {
          const mine = m.user_id === me.id, prev = items[i - 1], gap = !prev || Date.parse(m.created_at) - Date.parse(prev.created_at) > 10 * 60_000, pics = m.files.filter((f) => /^(image|video)\//.test(f.mime));
          if (!m.user_id || m.recalled) return <li key={m.id} className="text-center text-[13px] text-ink-3">{m.recalled ? tr('{0}撤回了一条消息', mine ? tr('你') : m.who) : m.body}</li>;
          return <li key={m.id}>{gap && <p className="text-center text-xs text-ink-3 mb-3">{full(m.created_at).slice(5, -3)}</p>}
            <div className={cx('group flex gap-2.5', mine && 'flex-row-reverse')}><Avatar name={m.who!} size={34} />
              <div className={cx('min-w-0 max-w-[78%] flex flex-col', mine ? 'items-end' : 'items-start')}>{!mine && d.kind === 'group' && <span className="text-xs text-ink-3 mb-1">{m.who}</span>}
                {(m.body || m.reply) && <div className={cx('rounded-2xl px-4 py-2.5 whitespace-pre-wrap break-words [overflow-wrap:anywhere]', mine ? 'bg-brand-soft rounded-tr-md' : 'bg-sunken rounded-tl-md')}>{m.reply && <p className="text-[13px] text-ink-2 border-l-2 border-line-strong pl-2.5 mb-1.5 line-clamp-2">{m.reply.who}{tr('：')}{m.reply.text}</p>}<Text>{m.body}</Text></div>}
                {!!pics.length && <div className="flex flex-wrap gap-2 mt-1.5">{pics.map((f, k) => <button key={f.id} type="button" aria-label={tr('放大查看{0}', f.name)} onClick={() => openLightbox(pics.map((x) => ({ src: viewUrl(x.id) + (x.mime.startsWith('video/') ? '#video' : ''), video: x.mime.startsWith('video/'), caption: '' })), k)}>{f.mime.startsWith('video/') && !f.has_thumb ? <span className="flex items-center gap-2 rounded-xl border border-line px-4 py-3"><DocIcon name={f.name} />{f.name}</span> : <img src={thumbUrl(f.id)} alt={f.name} loading="lazy" className="max-h-52 max-w-full rounded-xl border border-line" />}</button>)}</div>}
                {m.files.filter((f) => !pics.includes(f)).map((f) => <div key={f.id} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 mt-1.5 max-w-full"><DocIcon name={f.name} />{previewKind(f.name) ? <button type="button" className="min-w-0 text-left" onClick={() => openDoc(f)}><span className="block truncate link">{f.name}</span><span className="text-xs text-ink-3">{bytes(f.size)}</span></button> : <span className="min-w-0"><span className="block truncate">{f.name}</span><span className="text-xs text-ink-3">{bytes(f.size)}</span></span>}<a href={`/api/files/${f.id}`} download={f.name} aria-label={tr('下载 {0}', f.name)} title={tr('下载')} className="p-2 rounded-lg text-ink-3 hover:bg-sunken hover:text-ink"><Download size={16} /></a></div>)}
                <span className={cx('flex items-center gap-3 mt-1 min-h-5 text-xs text-ink-3', mine && 'flex-row-reverse')}>{mine && m === items.filter((x) => x.user_id === me.id).at(-1) && !!others.length && <span>{d.kind === 'direct' ? (readBy(m) ? tr('已读') : tr('未读')) : readBy(m) === others.length ? tr('都读了') : tr('{0} 人已读', readBy(m))}</span>}
                  <span className="flex gap-3 sm:opacity-0 group-hover:opacity-100 focus-within:opacity-100"><button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => { setReply(m); field.current?.focus(); }}><Reply size={12} />{tr('回复')}</button>{m.body && <button type="button" className="hover:text-ink" onClick={() => nav('/new', { state: { raw: m.body } })}>{tr('提成需求')}</button>}{mine && Date.now() - Date.parse(m.created_at) < 5 * 60_000 && <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => api('POST', `/messages/${m.id}/recall`).catch((e) => toast(e.message, true))}><Undo2 size={12} />{tr('撤回')}</button>}</span></span>
              </div></div></li>; })}
      </ol>
      <footer className="flex-none border-t border-line p-3 sm:px-5 bg-surface">
        {reply && <p className="flex items-center gap-2 text-[13px] text-ink-2 mb-2 px-2"><Reply size={14} /><span className="truncate">{tr('回复')} {reply.who}{tr('：')}{reply.body || tr('文件')}</span><button type="button" aria-label={tr('不回复了')} className="ml-auto p-1" onClick={() => setReply(null)}><X size={14} /></button></p>}
        {sending && <p className="flex items-center gap-2 text-[13px] text-ink-2 mb-2 px-2" role="status"><LoaderCircle size={14} className="animate-spin" />{tr('正在传')} {sending.name}{tr('，')}{Math.round(sending.p * 100)}%</p>}
        <form className="field-box flex items-end gap-1 rounded-2xl border border-line-strong p-1.5" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <input ref={input} type="file" multiple hidden aria-label={tr('选文件发送')} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ''; void send('', l); }} /><button type="button" aria-label={tr('发文件')} title={tr('发文件')} disabled={!!sending} className="p-2.5 rounded-xl text-ink-2 hover:bg-sunken" onClick={() => input.current?.click()}><Paperclip size={19} /></button>
          <textarea ref={field} aria-label={tr('写消息')} rows={1} autoFocus className="flex-1 min-w-0 resize-none bg-transparent outline-none py-2 px-1 max-h-40 [field-sizing:content]" placeholder={tr('写消息，图片可以直接粘贴')} value={text} onChange={(e) => setText(e.target.value)} onPaste={(e) => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); void send('', l); } }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); } }} />
          <button type="submit" aria-label={tr('发送')} disabled={!text.trim() || !!sending} className="p-2.5 rounded-xl bg-primary text-on-primary disabled:opacity-40"><ArrowUp size={18} /></button>
        </form>
      </footer>
      <Dialog open={info} onClose={() => setInfo(false)} title={d.kind === 'group' ? tr('群设置') : d.name}>{info && <Info d={d} onDone={() => setInfo(false)} />}</Dialog>
    </div>
  );
}
function Info({ d, onDone }: { d: Room; onDone: () => void }) {
  const { me } = useBoot(), nav = useNavigate(), { act, busy } = useAct(), [name, setName] = useState(d.name), [add, setAdd] = useState<number[] | null>(null), patch = (b: object, ok?: string) => act(() => api('PATCH', `/chats/${d.id}`, b), ok);
  if (add) return <><Pickers value={add} onChange={setAdd} not={d.members.map((m) => m.id)} /><div className="flex justify-end gap-2 mt-4"><Btn onClick={() => setAdd(null)}>{tr('返回')}</Btn><Btn kind="primary" busy={busy} disabled={!add.length} onClick={async () => { if (await patch({ add }, tr('已经拉进群'))) setAdd(null); }}>{tr('拉进群')}</Btn></div></>;
  return (
    <div className="space-y-5">
      {d.kind === 'group' && <><form className="flex gap-2 items-end" onSubmit={(e) => { e.preventDefault(); void patch({ name }, tr('改好了')); }}><div className="flex-1"><Field label={tr('群名')}><input className="field" maxLength={50} value={name} onChange={(e) => setName(e.target.value)} /></Field></div><Btn type="submit" busy={busy} disabled={!name.trim() || name === d.name}>{tr('改名')}</Btn></form>
        <div><div className="flex items-center justify-between mb-1"><span className="font-medium">{tr('成员')} {d.members.length} {tr('人', d.members.length)}</span><Btn size="sm" icon={<UserPlus size={14} />} onClick={() => setAdd([])}>{tr('加人')}</Btn></div><ul className="max-h-[36vh] overflow-y-auto">{d.members.map((m) => <li key={m.id} className="flex items-center gap-3 py-1.5"><Avatar name={m.name} size={30} /><span>{m.name}</span>{d.mine && m.id !== me.id && <Btn size="sm" kind="ghost" className="ml-auto" onClick={() => patch({ remove: m.id })}>{tr('移出')}</Btn>}</li>)}</ul></div></>}
      <label className="flex items-center gap-2.5 cursor-pointer"><input type="checkbox" checked={d.muted} onChange={(e) => patch({ muted: e.target.checked })} />{tr('不提醒我')}</label>
      <p className="text-[13px] text-ink-3">{tr('只有')}{d.kind === 'group' ? tr('群里的人') : tr('你们两个')}{tr('看得到聊天内容，管理员在系统里也看不到。')}</p>
      {d.kind === 'group' && <Btn kind="danger" onClick={async () => { if (await patch({ remove: me.id }, tr('已经退出'))) { onDone(); nav('/chat'); } }}>{tr('退出群')}</Btn>}
      {d.kind === 'group' && !d.members.length && <Empty>{tr('没有人了。')}</Empty>}
    </div>
  );
}
