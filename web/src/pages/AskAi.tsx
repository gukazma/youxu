import { tr } from '../../../shared/i18n.ts';
import { ArrowUp, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { HIT_KIND, hitLink, stream, today, useBoot, useCan, type Hit } from '../lib.ts';
import { Btn, Empty, Md, Page } from '../ui.tsx';

interface Msg { role: 'user' | 'assistant'; content: string; refs?: Hit[]; error?: string; weekly?: boolean }
let saved: Msg[] = [];

export function AskAi() {
  const { ai } = useBoot(), can = useCan(), nav = useNavigate();
  const [list, setList] = useState<Msg[]>(saved), [q, setQ] = useState(''), [busy, setBusy] = useState(false), ctl = useRef<AbortController>(null), end = useRef<HTMLDivElement>(null);
  useEffect(() => { saved = list; }, [list]);
  useEffect(() => () => ctl.current?.abort(), []);
  const patch = (fn: (m: Msg) => Msg) => setList((l) => l.map((m, i) => (i === l.length - 1 ? fn(m) : m)));
  const run = async (show: string, url: string, body: object, weekly = false) => {
    setList((l) => [...l, { role: 'user', content: show }, { role: 'assistant', content: '', weekly }]); setQ(''); setBusy(true);
    setTimeout(() => end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 50);
    ctl.current = new AbortController();
    try { await stream(url, body, (e) => patch((m) => ({ ...m, content: m.content + (e.t ?? ''), refs: e.refs ?? m.refs })), ctl.current.signal); } catch (e) { if ((e as Error).name !== 'AbortError') patch((m) => ({ ...m, error: (e as Error).message })); } finally { setBusy(false); }
  };
  const ask = (text = q) => { const t = text.trim(); if (t && !busy) void run(t, '/ai/ask', { question: t, history: list.filter((m) => m.content && !m.error).slice(-8).map(({ role, content }) => ({ role, content })) }); };
  if (!ai) return <Page title={tr('问 AI')}><Empty action={can('admin') && <Link className="link" to="/admin?tab=ai">{tr('去填写 AI 设置')}</Link>}>{tr('AI 还没配置好。')}{!can('admin') && tr('请管理员在“管理后台 → AI”里填写。')}</Empty></Page>;
  const ideas = [tr('以前有没有做过类似的功能，源码在哪？'), tr('现在谁手上有空？'), tr('哪些任务可能会延期，卡在哪？')];
  return (
    <div className="mx-auto max-w-[860px] px-4 sm:px-9 flex flex-col min-h-full">
      <div className="flex-1 py-7">
        {!list.length ? <div className="pt-[9vh]"><h1 className="text-[32px] sm:text-[38px] leading-tight font-semibold tracking-[-0.015em]">{tr('想找什么，直接问')}</h1><p className="text-ink-2 mt-3 text-[15px] max-w-[52ch]">{tr('AI 会翻知识库、源码登记、旧需求和当前排期，回答时标明出处。只会用你有权限看的内容。')}</p>
          <div className="mt-9 grid gap-3 sm:grid-cols-2">{ideas.map((s) => <button key={s} type="button" onClick={() => ask(s)} className="card lift px-5 py-4 text-left">{s}</button>)}{can('report.view') && <button type="button" onClick={() => run(tr('写一份本周的团队周报'), '/ai/weekly', {}, true)} className="card lift px-5 py-4 text-left">{tr('写一份本周的团队周报')}</button>}</div></div>
          : <div className="space-y-6">{list.map((m, i) => m.role === 'user' ? <div key={i} className="flex justify-end"><p className="bg-primary text-on-primary rounded-[20px] rounded-br-md px-5 py-3 max-w-[85%] whitespace-pre-wrap break-words">{m.content}</p></div> : (
            <div key={i}>{m.content ? <div className="text-[15px] leading-7"><Md>{m.content}</Md></div> : !m.error && <p className="text-ink-3" role="status">{busy && i === list.length - 1 ? tr('正在翻资料…') : tr('已停止。')}</p>}
              {m.error && <p className="rounded-xl bg-bad-soft text-bad px-4 py-2.5">{m.error}</p>}
              {m.content && !!m.refs?.length && <Refs m={m} />}
              {m.weekly && m.content && !busy && can('kb.edit') && <div className="mt-3"><Btn size="sm" onClick={() => nav('/doc/new', { state: { title: tr('团队周报 {0}', today()), category: 'meeting', body: m.content } })}>{tr('存进知识库')}</Btn></div>}
            </div>))}<div ref={end} /></div>}
      </div>
      <form className="sticky bottom-0 bg-plane pb-5 pt-2" onSubmit={(e) => { e.preventDefault(); ask(); }}>
        <div className="card field-box !rounded-[22px] !shadow-[var(--lift)] flex items-end gap-2 p-2.5"><textarea aria-label={tr('问题')} rows={1} autoFocus className="flex-1 bg-transparent px-3 py-1.5 outline-none resize-none max-h-40 [field-sizing:content]" placeholder={tr('问以前的做法、源码在哪、谁在做什么')} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(); } }} />
          {busy ? <Btn aria-label={tr('停止')} className="!w-9.5 !px-0 !rounded-full" onClick={() => ctl.current?.abort()}><Square size={15} /></Btn> : <Btn type="submit" kind="primary" aria-label={tr('发送')} className="!w-9.5 !px-0 !rounded-full" disabled={!q.trim()}><ArrowUp size={17} /></Btn>}</div>
        {!!list.length && !busy && <button type="button" className="link text-[13px] mt-2" onClick={() => setList([])}>{tr('重新开始')}</button>}
      </form>
    </div>
  );
}
/** 只列回答里真正引用到的资料；没有标注时列出全部检索结果。 */
function Refs({ m }: { m: Msg }) {
  const used = new Set([...m.content.matchAll(/\[(\d+)\]/g)].map((x) => Number(x[1]))), refs = m.refs!.map((h, i) => ({ h, n: i + 1 })).filter((x) => !used.size || used.has(x.n));
  return <ol className="mt-3 flex flex-wrap gap-1.5">{refs.map(({ h, n }) => <li key={n}><Link to={hitLink(h)} target="_blank" className="inline-flex max-w-[280px] items-center gap-1.5 h-8 px-2.5 rounded-lg border border-line-strong bg-surface hover:bg-sunken text-[13px]"><span className="num text-ink-3">[{n}]</span><span className="truncate">{h.title}</span><span className="text-ink-3 whitespace-nowrap">{HIT_KIND[h.kind]}</span></Link></li>)}</ol>;
}
