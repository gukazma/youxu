import { tr } from '../../../shared/i18n.ts';
import { ArrowUp, Camera, Check, Download, Laptop, MessageCircleQuestion, Network, RotateCcw, ScanSearch, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, bytes, day, KIND, toast, useApi, useBoot, URGENCY } from '../lib.ts';
import { DraftFiles, upload, type FileItem } from '../media.tsx';
import { Btn, cx, Dialog, Empty, Field, Md, Page, Pick, Section } from '../ui.tsx';
import type { Bridge, Fact, LocalFile } from '../../../shared/bridge.ts';

export const bridge = (window as { youxu?: Bridge }).youxu;
type Need = 'pc' | 'software' | 'log' | 'screenshot';
const NEED: Record<Need, [string, string]> = {
  pc: [tr('电脑配置'), tr('系统、处理器、内存、显卡和驱动、硬盘剩余')], software: [tr('Assist.tsx#str|软件版本'), tr('装了哪些要排查的软件，各是哪一版')],
  log: [tr('最近的报错'), tr('软件日志里的错误，已去掉用户名和口令；完整日志作为附件')], screenshot: [tr('截图'), tr('框选屏幕上的一块')],
};
interface Draft { title: string; kind: string; customer: string; detail: string; acceptance: string[]; urgency: string; urgency_reason: string }
interface Lesson { id: number; title: string; fix: string; helped: number }
interface Msg { role: 'user' | 'assistant'; content: string; options?: string[]; collect?: Need[]; lesson?: Lesson | null; done?: boolean }
interface State { msgs: Msg[]; facts: Fact[]; draft: Draft | null; ready: boolean; tried: number[]; files: FileItem[] }
const blank: State = { msgs: [], facts: [], draft: null, ready: false, tried: [], files: [] };

export function Client() {
  type Pack = { version: string; file: string; size: number; at: string };
  const c = useApi<{ version: string | null; file?: string; size?: number; at?: string; android: Pack | null }>('/client').data, inApp = navigator.userAgent.match(/YouxuAndroid\/([\d.]+)/)?.[1], [me, setMe] = useState<{ version: string; hotkeyOk: boolean } | null>(null);
  useEffect(() => { void bridge?.info().then(setMe); }, []);
  const Row = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => <li className="flex gap-4 px-5 sm:px-6 py-5"><span className="text-brand mt-0.5">{icon}</span><span><b className="font-semibold text-[15px]">{title}</b><span className="block text-ink-2 mt-0.5">{children}</span></span></li>;
  return (
    <Page title={tr('客户端')} sub={tr('网页能做的它都能做，另外多了几样网页做不到的事。')}>
      <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <ul className="card rows self-start">
          <Row icon={<MessageCircleQuestion size={22} />} title={tr('反馈助手（Windows）')}>{tr('说一句“导出失败了”就行。它先查以前有没有遇到过，有办法就直接告诉你；没有就一步步问清楚，替你写好需求单。')}</Row>
          <Row icon={<Laptop size={22} />} title={tr('自动收集信息（Windows）')}>{tr('电脑配置、软件版本和报错，不用手抄。每一项都先问你，点了才读。')}</Row>
          <Row icon={<Camera size={22} />} title={tr('框选截图（Windows）')}>{tr('点一下就能截，直接附到反馈里。')}</Row>
          <Row icon={<Network size={22} />} title={tr('局域网直传（Windows）')}>{tr('和同事在同一个网络里时，文件、文件夹和消息直接传到对方电脑，不走外网，也不经过服务器。对方点了接收才开始传，断了外网也能用。')}</Row>
          <Row icon={<ScanSearch size={22} />} title={tr('随时叫出来（Windows）')}>{tr('在任何软件里按 Ctrl + Alt + F 打开反馈助手。关掉窗口后留在右下角托盘，有事弹通知。')}</Row>
        </ul>
        <div className="space-y-4">
          <div className="card p-6"><h2 className="text-[13px] text-ink-3 mb-1">Windows</h2>
            {bridge ? <><p className="font-semibold text-base">{tr('你正在用客户端')}</p><p className="text-ink-2 mt-1">{me && tr('版本 {0}。', me.version)}{tr('有新版会自动下载，趁你不用电脑时自动装好。')}</p>{me && !me.hotkeyOk && <p className="mt-2 rounded-xl bg-jump-soft text-jump px-4 py-2.5">{tr('Ctrl + Alt + F 被别的软件占用了，现在按了没反应。可以从右下角托盘里打开反馈助手。')}</p>}<Link to="/assist" className="link inline-block mt-3">{tr('打开反馈助手')}</Link></>
              : c?.version ? <><p className="font-semibold text-base">{tr('版本')} {c.version}</p><p className="text-ink-2 mt-0.5">{tr('Windows 10 / 11，')}{bytes(c.size!)}{tr('Assist.tsx#jsx|，')}{day(c.at)}{tr('Assist.tsx#jsx|更新')}</p>
                <a href={`/download/${c.file}`} className="mt-5 inline-flex w-full items-center justify-center gap-2 h-11 rounded-[10px] bg-primary text-on-primary font-medium hover:bg-primary-hover"><Download size={17} />{tr('下载安装包')}</a>
                <p className="text-[13px] text-ink-3 mt-4">{tr('双击就装好，不用管理员权限，以后自动更新。安装包还没有数字签名，Windows 可能提示“已保护你的电脑”，点“更多信息”，再点“仍要运行”。第一次用局域网直传时，防火墙提示要点“允许访问”。')}</p></>
              : <p className="text-ink-2">{tr('安装包还没有放上来。')}</p>}
          </div>
          <div className="card p-6"><h2 className="text-[13px] text-ink-3 mb-1">{tr('安卓手机')}</h2>
            {c?.android ? <><p className="font-semibold text-base">{tr('版本')} {c.android.version}</p><p className="text-ink-2 mt-0.5">{tr('安卓 8.0 以上，')}{bytes(c.android.size)}</p>{inApp && <p className="mt-1">{inApp === c.android.version ? tr('你手机上已经是最新版。') : tr('你手机上是 {0}，可以更新了。', inApp)}</p>}
              {inApp !== c.android.version && <a href={`/download/${c.android.file}`} className="mt-4 inline-flex w-full items-center justify-center gap-2 h-11 rounded-[10px] border border-line-strong font-medium hover:bg-sunken"><Download size={17} />{tr('下载安卓版')}</a>}
              <p className="text-[13px] text-ink-3 mt-4">{tr('用手机浏览器打开这一页下载，按提示允许安装。装好后，在微信或相册里点“分享”，能直接把文件存进归档。以后有新版会自动更新，手机问要不要允许有序安装应用时，点允许。新消息提醒最快 15 分钟一次，打开应用时是实时的。')}</p></> : <p className="text-ink-2">{tr('安装包还没有放上来。')}</p>}
          </div>
          <div className="card p-6"><h2 className="text-[13px] text-ink-3 mb-1">{tr('iPhone 和 iPad')}</h2><p>{tr('用 Safari 打开')} <span className="font-mono text-[13px]">{location.host}</span>{tr('，点底部的分享按钮，选“添加到主屏幕”。桌面上会有图标，点开就是全屏。')}</p><p className="text-[13px] text-ink-3 mt-2">{tr('每次打开都是最新版，不用更新。不打开时收不到提醒。')}</p></div>
        </div>
      </div>
    </Page>
  );
}

export function Assist() { return bridge ? <Chat b={bridge} /> : <Client />; }

function Chat({ b }: { b: Bridge }) {
  const { me, ai } = useBoot(), nav = useNavigate(), key = `assist-${me.id}`;
  const [s, set] = useState<State>(() => { try { return { ...blank, ...JSON.parse(sessionStorage.getItem(key) ?? '{}') }; } catch { return blank; } });
  const [text, setText] = useState(''), [busy, setBusy] = useState(''), [review, setReview] = useState(false);
  const end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null), cur = useRef(s); cur.current = s;
  const up = (o: Partial<State>) => { cur.current = { ...cur.current, ...o }; set(cur.current); };
  useEffect(() => { try { sessionStorage.setItem(key, JSON.stringify(s)); } catch { /* 存不下就不存 */ } end.current?.scrollIntoView({ block: 'nearest' }); }, [s, busy]);

  const ask = async (msgs: Msg[]) => {
    up({ msgs }); setBusy(tr('正在想'));
    try {
      const { facts, draft, tried } = cur.current;
      const r = await api('POST', '/assist', { messages: msgs.slice(-40).map(({ role, content }) => ({ role, content: content.slice(0, 8000) })), facts, draft, tried, can_collect: true });
      up({ msgs: [...msgs, { role: 'assistant', content: r.reply, options: r.options, collect: r.collect, lesson: r.lesson }], draft: r.draft, ready: r.ready });
    } catch (e) { toast((e as Error).message, true); up({ msgs: msgs.slice(0, -1) }); setText((t) => t || (msgs.at(-1)?.role === 'user' ? msgs.at(-1)!.content : '')); } finally { setBusy(''); box.current?.focus(); }
  };
  const say = (t: string) => { if (!t.trim() || busy) return; setText(''); void ask([...cur.current.msgs.map((m) => ({ ...m, options: undefined, collect: undefined })), { role: 'user', content: t.trim() }]); };
  const attach = async (l: LocalFile[]) => { for (const f of l) { const x = await upload(new File([f.data], f.name, { type: f.mime }), 'draft', null); up({ files: [...cur.current.files.filter((y) => y.name !== x.name), x] }); } };
  const add = (f: Fact) => up({ facts: [...cur.current.facts.filter((x) => x.key !== f.key), f] });
  const shot = async () => { try { const f = await b.screenshot(); if (f) { setBusy(tr('正在附上截图')); await attach([f]); toast(tr('截图附上了')); return true; } } catch (e) { toast((e as Error).message, true); } finally { setBusy(''); } return false; };
  useEffect(() => b.onOpen((w) => { if (w === 'shot') void shot(); }), []);

  /** 用户点了同意才会走到这里。 */
  const collect = async (list: Need[]) => {
    const got: string[] = [];
    try {
      for (const n of list) {
        if (n === 'pc' || n === 'software') { setBusy(tr('正在读{0}', NEED[n][0])); add(await b[n]()); got.push(NEED[n][0]); }
        if (n === 'log') { setBusy(tr('正在读日志')); const r = await b.log(); add(r.fact); if (r.files.length) await attach(r.files); got.push(NEED[n][0]); }
        if (n === 'screenshot' && await shot()) got.push(tr('截图'));
      }
    } catch (e) { toast(tr('有一项没读到：{0}', (e as Error).message), true); } finally { setBusy(''); }
    await go(got);
  };
  const go = async (got: string[]) => ask([...cur.current.msgs.map((m) => ({ ...m, options: undefined, collect: undefined })), { role: 'user', content: tr('（已收集：{0}）', got.join(tr('、')) || tr('没读到')) }]);
  const rate = async (l: Lesson, ok: boolean) => {
    void api('POST', `/lessons/${l.id}/used`, { ok }).catch(() => {});
    up({ msgs: cur.current.msgs.map((m) => (m.lesson?.id === l.id ? { ...m, done: true } : m)), tried: [...cur.current.tried, l.id] });
    if (ok) up({ msgs: [...cur.current.msgs, { role: 'assistant', content: tr('太好了，不用提单了。这条办法会排得更靠前，下次别人遇到能更快解决。') }] }); else say(tr('试过了，没解决。'));
  };
  const reset = () => { set(blank); cur.current = blank; setText(''); };
  const last = s.msgs.at(-1);

  return (
    <Page title={tr('反馈助手')} sub={tr('说说遇到了什么问题，或者想要什么功能。')} actions={!!s.msgs.length && <Btn icon={<RotateCcw size={15} />} onClick={reset}>{tr('重新开始')}</Btn>}>
      <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {!ai && <Empty>{tr('AI 还没配置，请管理员在“管理后台 → AI”里填写。现在可以先')}<Link className="link" to="/new">{tr('直接提需求')}</Link>{tr('。')}</Empty>}
          <ol className="space-y-5" aria-live="polite">
            {!s.msgs.length && ai && <li className="flex flex-wrap gap-2">{[tr('导出失败了'), tr('软件打不开'), tr('导出结果不对'), tr('想要一个新功能')].map((t) => <Btn key={t} onClick={() => say(t)}>{t}</Btn>)}</li>}
            {s.msgs.map((m, i) => m.role === 'user' ? <li key={i} className="flex justify-end"><p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-soft px-4 py-2.5 whitespace-pre-wrap break-words">{m.content}</p></li> : (
              <li key={i} className="max-w-[92%]">
                <div className="text-[15px] leading-7"><Md>{m.content}</Md></div>
                {m.lesson && <div className="card mt-3 p-5"><p className="text-[13px] text-ink-3">{tr('以前遇到过')}{m.lesson.helped > 0 && tr('，这个办法帮上过 {0} 次', m.lesson.helped)}</p><p className="font-semibold mt-0.5 mb-2">{m.lesson.title}</p><Md>{m.lesson.fix}</Md>{!m.done && <div className="flex gap-2 mt-4"><Btn kind="primary" icon={<Check size={15} />} disabled={!!busy} onClick={() => rate(m.lesson!, true)}>{tr('解决了')}</Btn><Btn disabled={!!busy} onClick={() => rate(m.lesson!, false)}>{tr('没解决')}</Btn></div>}</div>}
                {m === last && !!m.collect?.length && <Collect list={m.collect} busy={!!busy} onGo={collect} onSkip={() => say(tr('这些先不收集，继续。'))} />}
                {m === last && !m.lesson && !!m.options?.length && <div className="flex flex-wrap gap-2 mt-3">{m.options.map((o) => <Btn key={o} disabled={!!busy} onClick={() => say(o)}>{o}</Btn>)}</div>}
              </li>))}
            {busy && <li className="text-ink-3" role="status">{busy}…</li>}
          </ol>
          <div ref={end} className="scroll-mb-28" />
          {ai && <form className="field-box sticky bottom-3 mt-6 flex items-end gap-1 rounded-2xl border border-line-strong bg-surface p-2 shadow-[var(--card-shadow)]" onSubmit={(e) => { e.preventDefault(); say(text); }}>
            <button type="button" aria-label={tr('截图')} title={tr('框选截图')} disabled={!!busy} className="p-2.5 rounded-xl text-ink-2 hover:bg-sunken" onClick={() => void shot()}><Camera size={19} /></button>
            <textarea ref={box} aria-label={tr('说说问题')} rows={1} autoFocus className="flex-1 resize-none bg-transparent outline-none py-2 px-1 max-h-40 [field-sizing:content]" placeholder={s.msgs.length ? tr('回答，或者补充') : tr('比如：客户说导出到一半就失败')} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); say(text); } }} />
            <button type="submit" aria-label={tr('发送')} disabled={!text.trim() || !!busy} className="p-2.5 rounded-xl bg-primary text-on-primary disabled:opacity-40"><ArrowUp size={18} /></button>
          </form>}
        </div>
        <aside className="lg:sticky lg:top-4 self-start min-w-0">
          <Section title={tr('需求单')} right={s.draft && <Btn size="sm" kind={s.ready ? 'primary' : 'plain'} disabled={!!busy} onClick={() => setReview(true)}>{s.ready ? tr('核对并提交') : tr('现在就提交')}</Btn>}>
            {s.draft ? <div className="card p-5"><p className="font-semibold break-words">{s.draft.title || tr('还没有标题')}</p><p className="text-[13px] text-ink-3 mb-3">{KIND[s.draft.kind]}{s.draft.customer && ` · ${s.draft.customer}`}{s.draft.urgency === 'urgent' && tr(' · 紧急')}</p><div className="text-[13px] leading-6 max-h-[38vh] overflow-y-auto"><Md>{s.draft.detail || tr('还没问清楚。')}</Md></div></div> : <Empty>{tr('边聊边写，写好了你核对一遍再提交。')}</Empty>}
          </Section>
          {!!s.facts.length && <Section title={tr('收集到的信息')} count={s.facts.length}><ul className="card rows">{s.facts.map((f) => <li key={f.key}><details className="px-5 py-3"><summary className="font-medium">{f.title}<button type="button" aria-label={tr('去掉{0}', f.title)} title={tr('不要这一项')} className="float-right p-1 -m-1 text-ink-3 hover:text-bad" onClick={(e) => { e.preventDefault(); up({ facts: s.facts.filter((x) => x !== f) }); }}><X size={15} /></button></summary><pre className="mt-2 font-sans text-[13px] leading-6 text-ink-2 whitespace-pre-wrap break-words max-h-56 overflow-y-auto">{f.text}</pre></details></li>)}</ul></Section>}
          <Section title={tr('附件')}><DraftFiles value={s.files} onChange={(files) => up({ files })} onBusy={() => {}} /></Section>
          <p className="flex gap-2 text-[13px] text-ink-3"><ShieldCheck size={16} className="flex-none mt-0.5" />{tr('上面的对话和收集到的信息会发给系统用的 AI 服务商。附件和截图不发，只跟着需求单给团队看。')}</p>
        </aside>
      </div>
      <Dialog open={review} onClose={() => setReview(false)} title={tr('核对后提交')} width={680}>{review && s.draft && <Submit s={s} onDone={(id) => { reset(); nav(`/request/${id}`); }} />}</Dialog>
    </Page>
  );
}

function Collect({ list, busy, onGo, onSkip }: { list: Need[]; busy: boolean; onGo: (l: Need[]) => void; onSkip: () => void }) {
  const auto = list, [off, setOff] = useState<Need[]>([]), on = auto.filter((n) => !off.includes(n));
  return (
    <div className="card mt-3 p-5">
      <p className="font-semibold mb-2">{tr('可以帮你收集这些，点了才读')}</p>
      <div className="space-y-1">{auto.map((n) => <label key={n} className="flex gap-2.5 rounded-lg px-2 py-1.5 hover:bg-sunken cursor-pointer"><input type="checkbox" className="mt-[3px]" checked={!off.includes(n)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== n) : [...off, n])} /><span><span className="font-medium">{NEED[n][0]}</span><span className="block text-[13px] text-ink-2">{NEED[n][1]}</span></span></label>)}</div>
      <div className="flex gap-2 mt-4">{!!auto.length && <Btn kind="primary" disabled={busy || !on.length} onClick={() => onGo(on)}>{tr('收集')}</Btn>}<Btn disabled={busy} onClick={onSkip}>{tr('跳过')}</Btn></div>
    </div>
  );
}

function Submit({ s, onDone }: { s: State; onDone: (id: number) => void }) {
  const { me } = useBoot(), projects = useApi<any[]>('/projects').data ?? [], [d, set] = useState({ ...s.draft!, project_id: null as number | null }), [busy, setBusy] = useState(false), up = (o: Partial<typeof d>) => set((x) => ({ ...x, ...o }));
  const send = async () => {
    setBusy(true);
    try {
      const env = s.facts.map((f) => `### ${f.title}\n\n${f.text.split('\n').map((l) => `- ${l}`).join('\n')}`).join('\n\n');
      const r = await api('POST', '/requests', {
        title: d.title, kind: d.kind, customer: d.customer || null, project_id: d.project_id, detail: `${d.detail}${env ? tr('\n\n## 电脑信息\n\n{0}', env) : ''}`, acceptance: d.acceptance.filter((x) => x.trim()), urgency: d.urgency, urgency_reason: d.urgency === 'urgent' ? d.urgency_reason : '',
        source: me.perms.includes('request.triage') ? 'leader' : me.roles.includes(tr('销售')) ? 'sales' : d.customer ? 'customer' : 'internal', raw: s.msgs.filter((m) => m.role === 'user' && !m.content.startsWith(tr('（'))).map((m) => m.content).join('\n'), file_ids: s.files.map((f) => f.id),
      });
      toast(tr('提交了，等评审')); onDone(r.id);
    } catch (e) { toast((e as Error).message, true); setBusy(false); }
  };
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <Field label={tr('一句话说清楚')}><input className="field" required maxLength={200} value={d.title} onChange={(e) => up({ title: e.target.value })} /></Field>
      <div className="grid sm:grid-cols-2 gap-4"><Field label={tr('类型')}><Pick value={d.kind} options={Object.entries(KIND)} onChange={(kind) => up({ kind })} /></Field><Field label={tr('客户')}><input className="field" value={d.customer} maxLength={100} onChange={(e) => up({ customer: e.target.value })} /></Field><Field label={tr('项目')}><Pick value={d.project_id} empty={tr('不属于项目')} options={projects.map((p) => [p.id, p.name])} onChange={(v) => up({ project_id: v ? Number(v) : null })} /></Field><Field label={tr('急不急')}><Pick value={d.urgency} options={Object.entries(URGENCY)} onChange={(urgency) => up({ urgency })} /></Field></div>
      {d.urgency === 'urgent' && <Field label={tr('为什么急')}><input className="field" required value={d.urgency_reason} onChange={(e) => up({ urgency_reason: e.target.value })} /></Field>}
      <Field label={tr('详细说明')}><textarea className="field" rows={9} value={d.detail} onChange={(e) => up({ detail: e.target.value })} /></Field>
      <Field label={tr('怎样算做完，每行一条')}><textarea className="field" rows={3} value={d.acceptance.join('\n')} onChange={(e) => up({ acceptance: e.target.value.split('\n') })} /></Field>
      <p className={cx('text-[13px] text-ink-3')}>{[s.facts.length && tr('会附上{0}', s.facts.map((f) => f.title).join(tr('、'))), s.files.length && tr('{0} 个附件', s.files.length)].filter(Boolean).join(tr('，')) || tr('没有附带电脑信息和附件')}{tr('。')}</p>
      <div className="flex justify-end"><Btn type="submit" kind="primary" busy={busy} disabled={!d.title.trim()}>{tr('提交')}</Btn></div>
    </form>
  );
}
