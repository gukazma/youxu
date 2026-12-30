import { tr } from '../../../shared/i18n.ts';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, day, KIND, PRIORITY, SOURCE, toast, URGENCY, useAct, useApi, useBoot, useCan, type Hit, type Req, type Task } from '../lib.ts';
import { DraftFiles, type FileItem } from '../media.tsx';
import { Overall, TaskRows, Updates, type Update } from '../parts/Progress.tsx';
import { DEFAULT_DAYS, num } from '../parts/TaskForm.tsx';
import { AiBtn, AskText, Bar, Btn, Chip, Choice, Dialog, Empty, Field, Files, Hits, Lines, Loading, Md, MdBox, Meta, Page, Pick, ReqChip, Section, Tabs, Talk, uploading, When } from '../ui.tsx';
import { Viewers, type Sharing } from '../parts/Viewers.tsx';
import { Track } from './Home.tsx';

const GROUPS = { new: ['new'], clarify: ['clarify'], run: ['planned', 'doing'], accept: ['accept'], done: ['done'], off: ['later', 'rejected'] } as const;
type G = keyof typeof GROUPS;

export function Requests() {
  const q = useApi<Req[]>('/requests', 30_000), [sp, setSp] = useSearchParams(), { me } = useBoot(), can = useCan();
  const [text, setText] = useState(''), [mine, setMine] = useState(false);
  const all = q.data ?? [], pool = mine ? all.filter((r) => r.submitter_id === me.id) : all;
  const inG = (g: G) => pool.filter((r) => (GROUPS[g] as readonly string[]).includes(r.status));
  const first = (Object.keys(GROUPS) as G[]).find((g) => inG(g).length) ?? 'new';
  const g = (sp.get('tab') as G) || first;
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = inG(g).filter((r) => words.every((w) => `R-${r.id} ${r.title} ${r.customer_name ?? ''} ${r.submitter_name} ${r.project_name ?? ''}`.toLowerCase().includes(w)))
    .sort((x, y) => (g === 'new' ? Number(y.urgency === 'urgent') - Number(x.urgency === 'urgent') || x.created_at.localeCompare(y.created_at) : y.updated_at.localeCompare(x.updated_at)));
  if (!q.data) return <Loading q={q} />;
  return (
    <Page title={tr('Requests.tsx#attr|需求')} sub={tr('客户、销售和领导的要求都从这里进，评审排期后研发才动手。')}>
      <div className="flex flex-wrap-reverse items-center justify-between gap-x-6 gap-y-3 mb-6">
      <Tabs flush value={g} onChange={(tab) => setSp({ tab }, { replace: true })} items={([['new', tr('待评审')], ['clarify', tr('Requests.tsx|待补充')], ['run', tr('进行中')], ['accept', tr('待验收')], ['done', tr('已完成')], ['off', tr('暂缓和不做')]] as [G, string][]).map(([key, label]) => ({ key, label, count: inG(key).length }))} />
      <div className="flex items-center gap-4 max-sm:w-full"><input type="search" aria-label={tr('筛选需求')} className="field sm:!w-[260px]" placeholder={tr('按标题、客户、提出人筛选')} value={text} onChange={(e) => setText(e.target.value)} />
        {can('request.view_all') && <label className="flex items-center gap-2 whitespace-nowrap"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />{tr('只看我提的')}</label>}</div></div>
      {list.length ? <ul className="card rows">{list.map((r) => (
        <li key={r.id}><Link to={`/request/${r.id}`} className="flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-1 row px-5 py-3.5">
          <span className="num text-[13px] text-ink-3 w-10 flex-none max-sm:hidden">R-{r.id}</span>
          <span className="min-w-0 flex-1 basis-[60%] sm:basis-auto"><span className="font-medium block break-words">{r.title}</span><span className="text-[13px] text-ink-2">{[r.customer_name, tr('{0}提', r.submitter_name), KIND[r.kind], r.project_name].filter(Boolean).join(' · ')}</span></span>
          {r.urgency === 'urgent' && !['done', 'rejected'].includes(r.status) && <Chip tone="bad">{tr('紧急')}</Chip>}
          {r.blocked ? <Chip tone="bad">{tr('有任务卡住')}</Chip> : r.status === 'later' || r.status === 'rejected' || g === 'run' ? <ReqChip s={r.status} v={r.progress} ready={r.ready} /> : null}
          {g === 'run' && r.progress !== null && <span className="flex items-center gap-2 w-full sm:w-36 flex-none"><Bar v={r.progress} label={tr('{0}的进度', r.title)} /><span className="num text-[13px] w-9 text-right">{r.progress}%</span></span>}
          <span className="text-[13px] w-20 text-right hidden sm:block"><When at={g === 'new' ? r.created_at : r.updated_at} /></span>
        </Link></li>))}</ul>
        : <Empty>{words.length ? tr('没有符合的需求，换个词试试。') : { new: tr('没有待评审的需求。'), clarify: tr('没有等补充信息的需求。'), run: tr('没有进行中的需求。'), accept: tr('没有等验收的需求。'), done: tr('还没有完成的需求。'), off: tr('没有暂缓或不做的需求。') }[g]}</Empty>}
    </Page>
  );
}

/* ---------- 提需求 / 修改 ---------- */
const blank = { title: '', raw: '', detail: '', kind: 'feature', source: '', customer: '', project_id: null as number | null, urgency: 'normal', urgency_reason: '', expected_date: '', acceptance: [] as string[], questions: [] as string[] };
type Form = typeof blank;
function RequestFields({ f, up, attach }: { f: Form; up: (o: Partial<Form>) => void; attach?: ReactNode }) {
  const customers = useApi<string[]>('/customers').data ?? [], projects = useApi<any[]>('/projects').data ?? [];
  return (
    <div className="space-y-4">
      <Field label={tr('一句话说清要做什么')}><input className="field" required maxLength={200} value={f.title} onChange={(e) => up({ title: e.target.value })} /></Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label={tr('客户')}><input className="field" list="customers" value={f.customer} onChange={(e) => up({ customer: e.target.value })} /><datalist id="customers">{customers.map((c) => <option key={c} value={c} />)}</datalist></Field>
        <Field label={tr('所属项目')}><Pick value={f.project_id} empty={tr('不确定')} options={projects.filter((p) => p.status !== 'archived').map((p) => [p.id, p.name])} onChange={(v) => up({ project_id: v ? Number(v) : null })} /></Field>
        <Field label={tr('类型')}><Pick value={f.kind} options={Object.entries(KIND)} onChange={(kind) => up({ kind })} /></Field>
        <Field label={tr('期望日期')}><input type="date" className="field" value={f.expected_date} onChange={(e) => up({ expected_date: e.target.value })} /></Field>
      </div>
      <div><span className="block font-medium mb-1">{tr('详细说明')}</span><MdBox label={tr('详细说明')} rows={6} placeholder={tr('客户发来的截图和录屏可以直接放进来')} value={f.detail} onChange={(detail) => up({ detail })} /></div>
      {attach}
      <Field label={tr('怎样算做完')} hint={tr('每行一条，写能检验的')}><Lines value={f.acceptance} onChange={(acceptance) => up({ acceptance })} /></Field>
      <div><span className="block font-medium mb-1">{tr('急不急')}</span><Choice label={tr('急不急')} value={f.urgency} onChange={(urgency) => up({ urgency })} items={Object.entries(URGENCY)} /></div>
      {f.urgency === 'urgent' && <Field label={tr('为什么急，最晚哪天要')}><textarea className="field" rows={2} required value={f.urgency_reason} onChange={(e) => up({ urgency_reason: e.target.value })} /></Field>}
    </div>
  );
}
const payload = (f: Form) => ({ ...f, source: f.source || undefined, customer: f.customer || null, expected_date: f.expected_date || null });

export function NewRequest() {
  const { me } = useBoot(), nav = useNavigate(), { act, busy } = useAct();
  const src = me.perms.includes('request.triage') ? 'leader' : me.roles.includes(tr('销售')) ? 'sales' : 'customer';
  const [f, set] = useState<Form>({ ...blank, source: src, raw: String((useLocation().state as any)?.raw ?? '') }), up = (o: Partial<Form>) => set((x) => ({ ...x, ...o }));
  const [thinking, setThinking] = useState(false), [similar, setSimilar] = useState<Hit[]>([]), [files, setFiles] = useState<FileItem[]>([]), [sending, setSending] = useState(false);
  const text = `${f.title} ${f.detail} ${f.raw}`.trim();
  useEffect(() => { if (text.length < 4) { setSimilar([]); return; } let live = true; const t = setTimeout(() => { api<Hit[]>('POST', '/similar', { text: text.slice(0, 4000) }).then((r) => live && setSimilar(r)).catch(() => {}); }, 500); return () => { live = false; clearTimeout(t); }; }, [text]);
  const intake = async () => {
    setThinking(true);
    try { const r = await api('POST', '/ai/intake', { raw: f.raw }); const { similar: s, ...rest } = r; up({ ...rest, customer: rest.customer || f.customer }); setSimilar(s); toast(tr('AI 整理好了，请核对后提交')); } catch (e) { toast((e as Error).message, true); } finally { setThinking(false); }
  };
  const submit = async () => { const r = await act(() => api('POST', '/requests', { ...payload(f), file_ids: files.map((x) => x.id) }), tr('需求已提交，等评审')); if (r) nav(`/request/${r.id}`); };
  return (
    <Page title={tr('提需求')}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <div className="card p-5 sm:p-7 mb-5">
            <Field label={tr('把原话贴进来')} hint={tr('聊天记录、邮件、会议纪要都可以。原话会一直保留，方便以后对照。')}><textarea className="field" rows={5} autoFocus value={f.raw} onChange={(e) => up({ raw: e.target.value })} /></Field>
            <div className="mt-3"><AiBtn kind="primary" busy={thinking} disabled={f.raw.trim().length < 5} onClick={intake}>{thinking ? tr('正在整理') : tr('让 AI 整理成需求')}</AiBtn></div>
          </div>
          <div className="card p-5 sm:p-7">
            <div className="mb-5"><span className="block font-medium mb-1">{tr('谁提的')}</span><Choice label={tr('谁提的')} value={f.source} onChange={(source) => up({ source })} items={Object.entries(SOURCE)} /></div>
            <RequestFields f={f} up={up} attach={<div><span className="block font-medium mb-1">{tr('附件')}</span><DraftFiles value={files} onChange={setFiles} onBusy={setSending} /></div>} />
            {!!f.questions.filter(Boolean).length && <div className="mt-4 rounded-lg bg-jump-soft px-4 py-3"><p className="font-medium text-jump">{tr('AI 觉得还要问清楚这些')}</p><ul className="list-disc pl-5 mt-1">{f.questions.filter(Boolean).map((s) => <li key={s}>{s}</li>)}</ul></div>}
            <div className="flex justify-end mt-5"><Btn type="submit" kind="primary" busy={busy} disabled={!f.title.trim() || sending || uploading(f.detail)}>{tr('提交需求')}</Btn></div>
          </div>
        </form>
        <aside className="mt-6 lg:mt-0 lg:sticky lg:top-7 self-start"><Section title={tr('以前做过类似的')}>{similar.length ? <div className="card overflow-hidden"><Hits hits={similar} newTab /></div> : <Empty>{text.length < 4 ? tr('写几个字，这里会列出相关的文档、源码和旧需求。') : tr('没有找到类似的内容。')}</Empty>}</Section></aside>
      </div>
    </Page>
  );
}

/* ---------- 需求详情 ---------- */
type Detail = Req & Sharing & { raw: string; detail: string; tasks: Task[]; updates: Update[]; eta: string | null; comments: any[]; events: any[]; files: any[] };
export function RequestPage() {
  const { id } = useParams(), { me } = useBoot(), can = useCan(), q = useApi<Detail>(`/requests/${id}`, 20_000), sim = useApi<Hit[]>(`/requests/${id}/similar`);
  const [dlg, setDlg] = useState<null | 'edit' | 'reply' | 'no'>(null), { act, busy } = useAct();
  if (!q.data) return <Loading q={q} />;
  const r = q.data, mine = r.submitter_id === me.id, triage = can('request.triage');
  const post = (p: string, b: object) => api('POST', `/requests/${r.id}/${p}`, b);
  return (
    <Page title={<span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="break-words min-w-0">{r.title}</span><ReqChip s={r.status} v={r.progress} ready={r.ready} />{r.urgency === 'urgent' && !['done', 'rejected'].includes(r.status) && <Chip tone="bad">{tr('紧急')}</Chip>}</span>}
      sub={`R-${r.id} · ${[r.customer_name, tr('{0}提', r.submitter_name)].filter(Boolean).join(' · ')}`}
      actions={(triage || (mine && ['new', 'clarify'].includes(r.status))) && !['done', 'rejected'].includes(r.status) && <Btn onClick={() => setDlg('edit')}>{tr('编辑')}</Btn>}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div>
          {r.status === 'clarify' && <div className="rounded-2xl bg-jump-soft px-6 py-5 mb-8"><p className="font-semibold text-jump">{tr('还缺一些信息，补上后才能排期')}</p>{r.decision_note && <p className="mt-1 break-words">{r.decision_note}</p>}{!!r.questions.length && <ul className="list-disc pl-5 mt-1">{r.questions.map((s) => <li key={s}>{s}</li>)}</ul>}<div className="mt-3"><Btn kind="primary" onClick={() => setDlg('reply')}>{tr('补充信息')}</Btn></div></div>}
          {['later', 'rejected'].includes(r.status) && <div className="rounded-2xl bg-sunken px-6 py-5 mb-8"><p className="font-semibold">{r.decider_name}{tr('决定')}{r.status === 'later' ? tr('先放一放') : tr('Requests.tsx|不做')}</p><p className="mt-1 break-words">{r.decision_note}</p>{(mine || triage) && <div className="mt-3"><Btn onClick={() => setDlg('reply')}>{tr('补充理由，重新提交')}</Btn></div>}</div>}
          {r.status === 'accept' && (mine || triage) && <div className="rounded-2xl bg-info-soft px-6 py-5 mb-8"><p className="font-semibold text-info">{tr('开发都做完了，请验收')}</p><p className="mt-1">{tr('对照下面的“怎样算做完”检查一遍。')}</p><div className="mt-3 flex gap-2"><Btn kind="primary" busy={busy} onClick={() => act(() => post('confirm', { ok: true, note: '' }), tr('验收通过'))}>{tr('验收通过')}</Btn><Btn kind="danger" onClick={() => setDlg('no')}>{tr('不符合要求')}</Btn></div></div>}
          {triage && ['new', 'later'].includes(r.status) && <Triage r={r} />}
          {!!r.tasks.length && <Section title={tr('开发进度')}>{r.progress === null ? <div className="card"><TaskRows list={r.tasks} /></div>
            : <Overall v={r.progress} text={stage(r)} right={!r.blocked && r.eta && tr('预计{0}全部完成', day(r.eta))}><TaskRows list={r.tasks} className="border-t border-line" /></Overall>}</Section>}
          {(!!r.updates.length || (r.status === 'doing' && !r.ready)) && <Section title={tr('进度动态')} count={r.updates.length || undefined}>{r.updates.length ? <Updates list={r.updates} many={r.tasks.length > 1} /> : <Empty>{tr('已经开工，还没有进度说明。研发每做完一步，这里会多一条。')}</Empty>}</Section>}
          <Section title={tr('需求内容')}><div className="card px-5 sm:px-7 py-6 text-[15px] leading-[1.8]">{r.detail ? <Md>{r.detail}</Md> : !r.raw && <p className="text-ink-3">{tr('没有写详细说明。')}</p>}
            {!!r.acceptance.length && <div className={r.detail ? 'mt-4 pt-4 border-t border-line' : ''}><p className="font-semibold mb-1">{tr('怎样算做完')}</p><ul className="list-disc pl-5 space-y-0.5">{r.acceptance.map((s) => <li key={s}>{s}</li>)}</ul></div>}
            {r.raw && <details open={!r.detail} className={r.detail || r.acceptance.length ? 'mt-4 pt-4 border-t border-line' : ''}><summary className="font-semibold">{tr('原话')}</summary><p className="whitespace-pre-wrap break-words text-ink-2 mt-2">{r.raw}</p></details>}</div></Section>
          <Section title={tr('附件')}><Files entity="request" id={r.id} files={r.files} /></Section>
          <Section title={tr('讨论和记录')}><Talk entity="request" id={r.id} comments={r.comments} events={r.events} /></Section>
        </div>
        <aside>
          <Section title={tr('进展')}><div className="card px-5 pb-5 pt-2"><Track r={r} /><div className="mt-6 pt-5 border-t border-line"><Meta rows={[[tr('类型'), KIND[r.kind]], [tr('来源'), SOURCE[r.source]], [tr('项目'), r.project_id && <Link className="link" to={`/project/${r.project_id}`}>{r.project_name}</Link>], [tr('期望'), day(r.expected_date)], [tr('为什么急'), r.urgency === 'urgent' && r.urgency_reason], [tr('优先级'), r.priority !== null && PRIORITY[r.priority]], [tr('评审人'), r.decider_name], [tr('Requests.tsx#str|提交'), <When at={r.created_at} />]]} /></div></div></Section>
          <Viewers entity="request" id={r.id} s={r} />
          <Section title={tr('以前做过类似的')}>{sim.data?.length ? <div className="card overflow-hidden"><Hits hits={sim.data} /></div> : <Empty>{tr('没有找到类似的内容。')}</Empty>}</Section>
        </aside>
      </div>
      <EditDialog r={r} open={dlg === 'edit'} onClose={() => setDlg(null)} />
      <AskText open={dlg === 'reply'} onClose={() => setDlg(null)} title={tr('补充信息')} label={tr('补充的内容')} hint={tr('会加到需求说明后面，并重新送去评审。')} action={tr('提交')} onOk={(answer) => post('reply', { answer })} />
      <AskText open={dlg === 'no'} onClose={() => setDlg(null)} title={tr('不符合要求')} label={tr('哪里不符合')} action={tr('退回重新安排')} kind="danger" onOk={(note) => post('confirm', { ok: false, note })} />
    </Page>
  );
}
/** 总进度旁边那句话：现在到底是什么情况。 */
function stage(r: Detail): string {
  if (r.status === 'done') return tr('已经验收');
  if (r.status === 'accept') return tr('都做完了，等验收');
  if (r.ready) { const to = [...new Set(r.tasks.filter((t) => t.status === 'ready').map((t) => t.release_to).filter(Boolean))]; return to.length ? tr('都做完了，预计随 {0} 发布', to.join(tr('、'))) : tr('都做完了，等下个版本发布'); }
  const live = r.tasks.filter((t) => t.status !== 'cancelled'), n = (s: string) => live.filter((t) => t.status === s).length, review = n('review'), ready = n('ready'), stuck = live.filter((t) => t.blocked_reason && ['queued', 'paused'].includes(t.status)).length;
  if (!ready && !live.some((t) => t.started_at)) { const at = live.map((t) => t.eta_start).filter(Boolean).sort()[0]; return at ? tr('还没开始，预计{0}开始', day(at)) : tr('还没开始'); }
  return tr('共 {0} 件任务，做完 {1} 件{2}{3}{4}', live.length, n('done') + ready, ready ? tr('，其中 {0} 件等发版', ready) : '', review ? tr('，{0} 件等验证', review) : '', stuck ? tr('，{0} 件卡住', stuck) : '');
}
function EditDialog({ r, open, onClose }: { r: Detail; open: boolean; onClose: () => void }) {
  const init = (): Form => ({ title: r.title, raw: r.raw, detail: r.detail, kind: r.kind, source: r.source, customer: r.customer_name ?? '', project_id: r.project_id, urgency: r.urgency, urgency_reason: r.urgency_reason, expected_date: r.expected_date ?? '', acceptance: r.acceptance, questions: r.questions });
  const [f, set] = useState(init), { act, busy } = useAct();
  useEffect(() => { if (open) set(init()); }, [open]);
  return <Dialog open={open} onClose={onClose} title={tr('编辑需求')} width={680}><form onSubmit={async (e) => { e.preventDefault(); if (await act(() => api('PATCH', `/requests/${r.id}`, payload(f)), tr('已保存'))) onClose(); }}><RequestFields f={f} up={(o) => set((x) => ({ ...x, ...o }))} /><div className="flex justify-end gap-2 mt-5"><Btn onClick={onClose}>{tr('取消')}</Btn><Btn type="submit" kind="primary" busy={busy} disabled={uploading(f.detail)}>{tr('保存')}</Btn></div></form></Dialog>;
}

/* ---------- 评审 ---------- */
interface Draft { key: number; title: string; detail: string; acceptance: string[]; assignee_id: number | null; estimate_days: string; estimate_note: string }
let seq = 1;
const draft = (o: Partial<Draft> = {}): Draft => ({ key: seq++, title: '', detail: '', acceptance: [], assignee_id: null, estimate_days: String(DEFAULT_DAYS), estimate_note: '', ...o });
function Triage({ r }: { r: Detail }) {
  const [action, setAction] = useState<'plan' | 'clarify' | 'later' | 'reject'>('plan'), { act, busy } = useAct(), cap = useApi<{ id: number; name: string; count: number; doing: number; next_start: string }[]>('/capacity').data ?? [];
  const projects = useApi<any[]>('/projects').data ?? [];
  const [list, setList] = useState<Draft[]>(() => [draft({ title: r.title, acceptance: r.acceptance })]), [open, setOpen] = useState<number | null>(null);
  const [o, setO] = useState({ priority: r.urgency === 'urgent' ? 1 : 2, project_id: r.project_id, due_date: r.expected_date ?? '', note: '', questions: r.questions.length ? r.questions : ([] as string[]) });
  const [thinking, setThinking] = useState(false), [tips, setTips] = useState<{ reuse: string[]; risks: string[]; reason: string } | null>(null);
  const edit = (k: number, p: Partial<Draft>) => setList((l) => l.map((x) => (x.key === k ? { ...x, ...p } : x)));
  const swap = (i: number, j: number) => setList((l) => { const n = [...l]; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const people = useMemo(() => cap.map((p) => [p.id, tr('{0}（{1}）', p.name, p.count ? tr('在做 {0} 件，{1}能开始', p.doing, day(p.next_start)) : tr('空闲'))] as [number, string]), [cap]);
  const ask = async () => {
    setThinking(true);
    try { const x = await api('POST', '/ai/breakdown', { request_id: r.id }); setList(x.tasks.map((t: any) => draft({ ...t, estimate_days: String(t.estimate_days) }))); setO((p) => ({ ...p, priority: x.priority })); setTips({ reuse: x.reuse, risks: x.risks, reason: x.priority_reason }); toast(tr('AI 拆好了，请核对后再排期')); } catch (e) { toast((e as Error).message, true); } finally { setThinking(false); }
  };
  const good = list.filter((t) => t.title.trim());
  const go = () => act(() => api('POST', `/requests/${r.id}/decide`, action === 'plan'
    ? { action, priority: o.priority, project_id: o.project_id, due_date: o.due_date || null, note: o.note, tasks: good.map((t) => ({ title: t.title, detail: t.detail, acceptance: t.acceptance.filter((s) => s.trim()), assignee_id: t.assignee_id, estimate_days: num(t.estimate_days), estimate_note: t.estimate_note.slice(0, 500) })) }
    : { action, note: o.note, ...(action === 'clarify' ? { questions: o.questions.filter((s) => s.trim()) } : {}) }), { plan: tr('已排期'), clarify: tr('已退回补充'), later: tr('已暂缓'), reject: tr('已标记不做') }[action]);
  return (
    <Section title={tr('评审')}>
      <div className="card p-5 sm:p-7">
        <Choice label={tr('评审结果')} value={action} onChange={setAction} items={[['plan', tr('做，排期')], ['clarify', tr('信息不够')], ['later', tr('先放一放')], ['reject', tr('Requests.tsx|不做')]]} />
        <div className="mt-5">
          {action === 'plan' ? <>
            <div className="flex items-center justify-between gap-3 mb-2"><p className="font-medium">{tr('拆成任务，按先后排列')}</p><AiBtn size="sm" busy={thinking} onClick={ask}>{thinking ? tr('正在拆') : tr('让 AI 拆任务')}</AiBtn></div>
            <ol className="space-y-2">{list.map((t, i) => (
              <li key={t.key} className="rounded-2xl border border-line bg-plane/60 p-4">
                <div className="flex gap-3"><span className="num text-2xl text-ink-3 w-6 text-center leading-9 flex-none">{i + 1}</span>
                  <div className="min-w-0 flex-1 space-y-2">
                    <input aria-label={tr('第 {0} 件任务', i + 1)} className="field" placeholder={tr('要做什么')} value={t.title} maxLength={200} onChange={(e) => edit(t.key, { title: e.target.value })} />
                    <div className="grid grid-cols-[minmax(0,1fr)_118px] gap-2"><Pick label={tr('派给')} value={t.assignee_id} empty={tr('先不分配')} options={people} onChange={(v) => edit(t.key, { assignee_id: v ? Number(v) : null })} /><span className="flex items-center gap-1.5"><input aria-label={tr('工期')} title={tr('工期，工作日')} type="number" min="0.5" step="0.5" className="field num" value={t.estimate_days} onChange={(e) => edit(t.key, { estimate_days: e.target.value, estimate_note: '' })} />{tr('天')}</span></div>
                    {t.estimate_note && <p className="text-[13px] text-ink-2 break-words">{tr('工期依据：')}{t.estimate_note}</p>}
                    {open === t.key ? <><textarea aria-label={tr('说明')} className="field" rows={4} placeholder={tr('说明')} value={t.detail} onChange={(e) => edit(t.key, { detail: e.target.value })} /><Lines label={tr('完成标准')} placeholder={tr('完成标准，每行一条')} value={t.acceptance} onChange={(acceptance) => edit(t.key, { acceptance })} /></>
                      : <button type="button" className="link text-[13px]" onClick={() => setOpen(t.key)}>{t.detail || t.acceptance.length ? tr('看说明和完成标准（{0} 条）', t.acceptance.length) : tr('写说明和完成标准')}</button>}
                  </div>
                  <div className="flex flex-col flex-none text-ink-3"><button type="button" aria-label={tr('上移')} disabled={!i} className="p-1 disabled:opacity-30 hover:text-ink" onClick={() => swap(i, i - 1)}><ArrowUp size={16} /></button><button type="button" aria-label={tr('下移')} disabled={i === list.length - 1} className="p-1 disabled:opacity-30 hover:text-ink" onClick={() => swap(i, i + 1)}><ArrowDown size={16} /></button><button type="button" aria-label={tr('删掉这件')} disabled={list.length === 1} className="p-1 disabled:opacity-30 hover:text-bad" onClick={() => setList((l) => l.filter((x) => x.key !== t.key))}><Trash2 size={16} /></button></div>
                </div>
              </li>))}</ol>
            <Btn size="sm" kind="ghost" className="mt-2" icon={<Plus size={15} />} onClick={() => setList((l) => [...l, draft()])}>{tr('再加一件')}</Btn>
            {tips && <div className="mt-3 rounded-lg bg-sunken px-4 py-3 space-y-2 text-[13px]"><p><b className="font-semibold">{tr('优先级：')}</b>{tips.reason}</p>{!!tips.reuse.length && <div><b className="font-semibold">{tr('可以复用')}</b><ul className="list-disc pl-5">{tips.reuse.map((s) => <li key={s}>{s}</li>)}</ul></div>}{!!tips.risks.length && <div><b className="font-semibold">{tr('风险')}</b><ul className="list-disc pl-5">{tips.risks.map((s) => <li key={s}>{s}</li>)}</ul></div>}</div>}
            <div className="grid sm:grid-cols-3 gap-3 mt-4"><Field label={tr('优先级')}><Pick value={o.priority} options={PRIORITY.map((n, i) => [i, n])} onChange={(v) => setO({ ...o, priority: Number(v) })} /></Field><Field label={tr('项目')}><Pick value={o.project_id} empty={tr('不属于项目')} options={projects.filter((p) => p.status !== 'archived').map((p) => [p.id, p.name])} onChange={(v) => setO({ ...o, project_id: v ? Number(v) : null })} /></Field><Field label={tr('截止日期')}><input type="date" className="field" value={o.due_date} onChange={(e) => setO({ ...o, due_date: e.target.value })} /></Field></div>
          </> : <div className="space-y-4">{action === 'clarify' && <Field label={tr('要问清楚的问题')} hint={tr('每行一个')}><Lines value={o.questions} onChange={(questions) => setO({ ...o, questions })} /></Field>}<Field label={action === 'clarify' ? tr('补充说明') : tr('原因，提需求的人会看到')}><textarea className="field" rows={3} value={o.note} onChange={(e) => setO({ ...o, note: e.target.value })} /></Field></div>}
        </div>
        <div className="flex justify-end mt-5"><Btn kind="primary" busy={busy} disabled={action === 'plan' ? !good.length : action === 'clarify' ? !o.note.trim() && !o.questions.some((s) => s.trim()) : !o.note.trim()} onClick={go}>{{ plan: tr('排期 {0} 件任务', good.length), clarify: tr('退回补充'), later: tr('先放一放'), reject: tr('Requests.tsx|不做') }[action]}</Btn></div>
      </div>
    </Section>
  );
}
