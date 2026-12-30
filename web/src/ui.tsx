import { tr } from '../../shared/i18n.ts';
import { Check, Download, Eye, EyeOff, LoaderCircle, Paperclip, Sparkles, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ago, api, bytes, cx, full, HIT_KIND, hitLink, onToast, READY, REQ_STATUS, taskStatus, useAct, useBoot, type Hit, type Task, type Toast, type Tone } from './lib.ts';
import { isMedia, Md, MdBox, MediaWall, uploading, useUploads, type FileItem } from './media.tsx';
import { DocIcon, openDoc, previewKind } from './preview.tsx';
export { cx, Md, MdBox, uploading };

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'ghost' | 'danger' | 'jump'; size?: 'sm' | 'md'; busy?: boolean; icon?: ReactNode };
export function Btn({ kind = 'plain', size = 'md', busy, icon, className, children, disabled, ...p }: BtnProps) {
  return (
    <button type="button" {...p} disabled={disabled || busy} className={cx(
      'inline-flex items-center justify-center gap-1.5 rounded-[10px] font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow,transform] duration-150 active:scale-[0.98] disabled:opacity-45 disabled:!shadow-none disabled:cursor-not-allowed disabled:active:scale-100',
      size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-9.5 px-4',
      kind === 'primary' && 'bg-primary text-on-primary hover:bg-primary-hover shadow-[0_1px_2px_rgb(18_20_28/0.2),0_8px_18px_-10px_rgb(18_20_28/0.55)]',
      kind === 'plain' && 'bg-surface border border-line-strong hover:border-ink-3 hover:bg-sunken/50 shadow-[0_1px_2px_rgb(18_20_28/0.04)]',
      kind === 'ghost' && 'text-ink-2 hover:bg-sunken hover:text-ink',
      kind === 'danger' && 'bg-surface border border-line-strong text-bad hover:border-bad/40 hover:bg-bad-soft',
      kind === 'jump' && 'bg-surface border border-line-strong text-jump hover:border-jump/40 hover:bg-jump-soft', className)}>
      {busy ? <LoaderCircle size={15} className="animate-spin" /> : icon}{children}
    </button>
  );
}
/** 需要引起注意的小标签：紧急、插队、会延期。平常的状态用 State。 */
export function Chip({ tone = 'plain', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 h-[23px] text-xs font-medium whitespace-nowrap', { plain: 'bg-sunken text-ink-2', brand: 'bg-brand-soft text-brand-ink', jump: 'bg-jump-soft text-jump', bad: 'bg-bad-soft text-bad', info: 'bg-info-soft text-info' }[tone])}>{children}</span>;
}
type Kind = 'todo' | 'doing' | 'wait' | 'done' | 'warn' | 'bad' | 'off';
const KIND_OF: Record<string, Kind> = { new: 'todo', clarify: 'warn', planned: 'todo', doing: 'doing', accept: 'wait', review: 'wait', ready: 'done', done: 'done', later: 'off', rejected: 'off', cancelled: 'off', queued: 'todo', paused: 'warn' };
/** 状态图标：做到几成，圆里就填几成。形状各不相同，不只靠颜色分辨。 */
function StateIcon({ k, v = 0 }: { k: Kind; v?: number }) {
  const c = { todo: 'var(--ink-3)', doing: 'var(--brand)', wait: 'var(--info)', done: 'var(--ok)', warn: 'var(--jump)', bad: 'var(--bad)', off: 'var(--ink-3)' }[k], full = 2 * Math.PI * 2.6;
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden className="flex-none">
      {k === 'done' || k === 'bad' ? <circle cx="8" cy="8" r="7" fill={c} /> : <circle cx="8" cy="8" r="6.2" fill="none" stroke={c} strokeWidth="1.6" strokeDasharray={k === 'todo' ? '2.4 2.47' : undefined} />}
      {k === 'doing' && <circle cx="8" cy="8" r="2.6" fill="none" stroke={c} strokeWidth="5.2" strokeDasharray={`${(Math.max(8, v) / 100) * full} ${full}`} transform="rotate(-90 8 8)" />}
      {k === 'wait' && <circle cx="8" cy="8" r="2.8" fill={c} />}
      {k === 'done' && <path d="M5 8.2 7.1 10.3 11.1 6" fill="none" stroke="var(--surface)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
      {k === 'warn' && <path d="M6.3 5.7v4.6M9.7 5.7v4.6" stroke={c} strokeWidth="1.7" strokeLinecap="round" />}
      {k === 'bad' && <path d="M8 4.5v4.2M8 11.3v.1" stroke="var(--surface)" strokeWidth="1.8" strokeLinecap="round" />}
      {k === 'off' && <path d="M5.4 8h5.2" stroke={c} strokeWidth="1.7" strokeLinecap="round" />}
    </svg>
  );
}
const State = ({ k, v, children }: { k: Kind; v?: number; children: string }) => <span className={cx('inline-flex items-center gap-1.5 text-[13px] leading-5 font-medium whitespace-nowrap tracking-normal', k === 'bad' ? 'text-bad' : k === 'doing' ? 'text-ink' : 'text-ink-2')}><StateIcon k={k} v={v} />{children}</span>;
export const ReqChip = ({ s, v, ready }: { s: string; v?: number | null; ready?: boolean }) => ready ? <State k="done">{READY}</State> : <State k={KIND_OF[s]} v={v ?? 0}>{REQ_STATUS[s][0]}</State>;
export const TaskChip = ({ t }: { t: Pick<Task, 'status' | 'blocked_reason'> & { progress?: number; released_in?: string } }) => { const [n, tone] = taskStatus(t); return <State k={tone === 'bad' ? 'bad' : KIND_OF[t.status]} v={t.progress}>{n}</State>; };

export function Page({ title, sub, actions, children, wide, banner }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean; banner?: ReactNode }) {
  return (
    <div className={cx('mx-auto w-full px-4 sm:px-9 pt-6 sm:pt-8 pb-14', wide ? 'max-w-none' : 'max-w-[1240px]')}>
      {banner ?? <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 mb-7 sm:mb-8">
        <div className="min-w-0"><h1 className="text-[25px] sm:text-[29px] leading-[1.3] font-semibold tracking-[-0.012em]">{title}</h1>{sub && <div className="text-ink-2 mt-1.5 text-[15px]">{sub}</div>}</div>
        {actions && <div className="flex flex-wrap gap-2 sm:pt-1">{actions}</div>}
      </header>}
      {children}
    </div>
  );
}
export const Count = ({ n }: { n: number }) => <span className="num inline-flex items-center justify-center min-w-[21px] h-[21px] px-1.5 rounded-full bg-sunken text-ink-2 text-xs font-medium">{n}</span>;
export function Section({ title, count, right, children, className }: { title: ReactNode; count?: number; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('mb-9', className)}>
      <div className="flex items-center justify-between gap-3 mb-3 min-h-8"><h2 className="font-semibold text-base flex items-center gap-2">{title}{count !== undefined && <Count n={count} />}</h2>{right}</div>
      {children}
    </section>
  );
}
export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="rounded-2xl border border-line bg-surface/60 px-6 py-9 text-center text-ink-2"><div className="max-w-[46ch] mx-auto">{children}</div>{action && <div className="mt-4">{action}</div>}</div>;
export function Loading({ q }: { q: { isError: boolean; error: unknown; refetch: () => unknown } }) {
  if (q.isError) return <div className="p-10 text-center text-ink-2">{(q.error as Error).message}<div className="mt-3"><Btn onClick={() => q.refetch()}>{tr('再试一次')}</Btn></div></div>;
  return <div className="p-16 flex justify-center text-ink-3" role="status" aria-label={tr('正在加载')}><LoaderCircle className="animate-spin" /></div>;
}
export function Tabs<K extends string>({ value, onChange, items, flush }: { value: K; onChange: (k: K) => void; items: { key: K; label: string; count?: number }[]; flush?: boolean }) {
  return (
    <div className={cx('flex min-w-0 max-w-full', !flush && 'mb-6')}><div className="flex gap-0.5 max-w-full overflow-x-auto rounded-xl bg-sunken p-1 [scrollbar-width:none]" role="tablist">
      {items.map((i) => (
        <button key={i.key} type="button" role="tab" aria-selected={value === i.key} onClick={() => onChange(i.key)} className={cx('px-3.5 h-8 rounded-[9px] whitespace-nowrap transition-colors focus-visible:outline-offset-0', value === i.key ? 'bg-surface dark:bg-line-strong font-medium shadow-[0_1px_3px_rgb(18_20_28/0.12)]' : 'text-ink-2 hover:text-ink')}>
          {i.label}{!!i.count && <span className="num ml-1.5 text-ink-3 font-normal">{i.count}</span>}
        </button>
      ))}
    </div></div>
  );
}
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="block"><span className="block font-medium mb-1.5">{label}</span>{children}{hint && <span className="block text-[13px] text-ink-3 mt-1.5">{hint}</span>}</label>;
}
export function Pick({ value, onChange, options, empty, className, label }: { value: string | number | null | undefined; onChange: (v: string) => void; options: [string | number, string][]; empty?: string; className?: string; label?: string }) {
  return <select aria-label={label} className={cx('field', className)} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>{empty !== undefined && <option value="">{empty}</option>}{options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>;
}
export function Choice<K extends string>({ value, onChange, items, label }: { value: K; onChange: (k: K) => void; items: [K, string][]; label: string }) {
  return <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">{items.map(([k, n]) => <button key={k} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)} className={cx('h-9 px-3.5 rounded-[10px] border transition-colors', value === k ? 'border-brand bg-brand-soft text-brand-ink font-medium' : 'border-line-strong bg-surface hover:border-ink-3')}>{n}</button>)}</div>;
}
export function Dialog({ open, onClose, title, children, width = 520 }: { open: boolean; onClose: () => void; title: string; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current; if (open && d && !d.open) d.showModal(); }, [open]);
  if (!open) return null;
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} style={{ width: `min(${width}px, calc(100vw - 24px))` }} className="rounded-[20px] bg-surface text-ink p-0 shadow-[var(--shadow)] max-h-[calc(100dvh-24px)] overflow-visible">
      <div className="flex flex-col max-h-[calc(100dvh-24px)] rise">
        <div className="flex items-center justify-between pl-6 pr-4 pt-5 pb-3"><h2 id={id} className="font-semibold text-lg leading-7">{title}</h2><button type="button" onClick={onClose} aria-label={tr('关闭')} className="p-2 rounded-full text-ink-3 hover:bg-sunken hover:text-ink"><X size={18} /></button></div>
        <div className="px-6 pb-6 pt-1 overflow-y-auto">{children}</div>
      </div>
    </dialog>
  );
}
/** 需要写一段话再确认的操作都用它：卡住、打回、取消、提交…… */
export function AskText({ open, onClose, title, label, hint, action, kind = 'primary', required = true, initial = '', rich, onOk }: { rich?: boolean; open: boolean; onClose: () => void; title: string; label: string; hint?: string; action: string; kind?: BtnProps['kind']; required?: boolean; initial?: string; onOk: (s: string) => Promise<unknown> }) {
  const [v, setV] = useState(initial), { act, busy } = useAct();
  useEffect(() => { if (open) setV(initial); }, [open]);
  const go = async () => { if ((await act(() => onOk(v))) !== undefined) onClose(); };
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {rich ? <div><span className="block font-medium mb-1">{label}</span><MdBox label={label} autoFocus rows={6} value={v} onChange={setV} />{hint && <span className="block text-[13px] text-ink-3 mt-1">{hint}</span>}</div> : <Field label={label} hint={hint}><textarea autoFocus className="field" rows={5} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && (v.trim() || !required)) void go(); }} /></Field>}
      <div className="flex justify-end gap-2 mt-4"><Btn onClick={onClose}>{tr('取消')}</Btn><Btn kind={kind} busy={busy} disabled={(required && !v.trim()) || uploading(v)} onClick={go}>{action}</Btn></div>
    </Dialog>
  );
}

export const When = ({ at }: { at: string }) => <time dateTime={at} title={full(at)} className="text-ink-3 whitespace-nowrap">{ago(at)}</time>;
const TINTS = [['#2450ea', '#5f8dff'], ['#8f430f', '#d08142'], ['#0d6b63', '#2fa392'], ['#8b2c52', '#c96288'], ['#3a4150', '#737d91'], ['#1b607f', '#459dc4'], ['#3a3a94', '#7674d8'], ['#8a2f22', '#d06c58']];
/** 每个人固定一种颜色，在排期和留言里一眼能认出来。 */
export const Avatar = ({ name, size = 30 }: { name: string; size?: number }) => { const [a, b] = TINTS[Math.max(0, useBoot().people.findIndex((p) => p.name === name)) % TINTS.length]; return <span aria-hidden className="inline-flex flex-none items-center justify-center rounded-full text-white font-medium" style={{ width: size, height: size, fontSize: size * 0.42, background: `linear-gradient(145deg, ${b}, ${a})` }}>{name.slice(0, 1)}</span>; };
/** 进度条。旁边总要写出百分比；卡住时变红，并且另有文字说明。inv 用在深色块上。 */
export const Bar = ({ v, label = tr('进度'), size = 'sm', bad, inv }: { v: number; label?: string; size?: 'sm' | 'lg'; bad?: boolean; inv?: boolean }) => <span role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} className={cx('block w-full rounded-full overflow-hidden', size === 'lg' ? 'h-2.5' : 'h-1.5', inv ? 'bg-white/22' : bad ? 'bg-bad-soft' : 'bg-brand-soft')}><span className={cx('block h-full rounded-full transition-[width] duration-700 ease-out', inv ? 'bg-white' : bad ? 'bg-bad' : 'bar-fill')} style={{ width: `${v}%` }} /></span>;
/** 深色地形块：没有封面的项目、登录页都用它。同一个编号永远是同一片地形。 */
const LANDS = [['#16276e', '#3d72ff'], ['#0b3a3c', '#1f9384'], ['#1a1d26', '#59637a'], ['#40210d', '#b06a34'], ['#0f3350', '#3f94c4']];
export function Terrain({ seed = 0, className, children, zoom }: { seed?: number; className?: string; children?: ReactNode; zoom?: string }) {
  const [a, b] = LANDS[seed % LANDS.length];
  return <span className={cx('terrain block', className)} style={{ background: `radial-gradient(110% 140% at ${20 + ((seed * 37) % 65)}% 0%, ${b}, transparent 70%), ${a}` }}><span className="contour opacity-40" style={{ '--at': `${(seed * 43) % 100}% ${(seed * 71) % 100}%`, '--zoom': zoom ?? '260%' } as CSSProperties} />{children}</span>;
}
export const AiBtn = ({ children, ...p }: BtnProps) => { const { ai, me } = useBoot(); return me.perms.includes('ai.use') ? <Btn icon={<Sparkles size={15} />} {...p} disabled={p.disabled || !ai} title={ai ? undefined : tr('AI 还没配置，请管理员在后台填写')}>{children}</Btn> : null; };

export function Hits({ hits, onNavigate, newTab }: { hits: Hit[]; onNavigate?: () => void; newTab?: boolean }) {
  return <ul className="rows">{hits.map((h) => (
    <li key={`${h.kind}${h.id}`}><Link to={hitLink(h)} target={newTab ? '_blank' : undefined} onClick={onNavigate} className="row block px-5 py-3">
      <span className="flex items-baseline gap-2"><span className="font-medium min-w-0 break-words">{h.title}</span><span className="text-xs text-ink-3 whitespace-nowrap ml-auto">{HIT_KIND[h.kind]}</span></span>
      {h.snippet && <span className="text-[13px] text-ink-2 line-clamp-2">{h.snippet}</span>}
    </Link></li>))}</ul>;
}

export function Files({ entity, id, files, canUpload = true, hideMedia }: { entity: string; id: number; files: FileItem[]; canUpload?: boolean; hideMedia?: boolean }) {
  const { send, bar, busy } = useUploads(entity, id), input = useRef<HTMLInputElement>(null), pics = files.filter(isMedia), rest = files.filter((f) => !isMedia(f)), { me } = useBoot(), { act } = useAct();
  return (
    <div>
      {!hideMedia && !!pics.length && <div className="mb-2"><MediaWall files={pics} /></div>}
      {!!rest.length && <ul className="card rows mb-2">{rest.map((f) => <li key={f.id} className="flex items-center gap-3 pl-4 pr-2 py-2"><DocIcon name={f.name} />
        {previewKind(f.name) ? <button type="button" className="link min-w-0 truncate text-left" title={f.name} onClick={() => openDoc(f)}>{f.name}</button> : <a className="link min-w-0 truncate" title={f.name} href={`/api/files/${f.id}`} download={f.name}>{f.name}</a>}
        <span className="ml-auto text-[13px] text-ink-3 whitespace-nowrap num">{bytes(f.size)}</span>
        <span className="flex flex-none"><a aria-label={tr('下载 {0}', f.name)} title={tr('下载')} href={`/api/files/${f.id}`} download={f.name} className="p-2 rounded-lg text-ink-3 hover:bg-sunken hover:text-ink"><Download size={16} /></a>{f.uploader_id === me.id && <button type="button" aria-label={tr('移除 {0}', f.name)} title={tr('移除')} className="p-2 rounded-lg text-ink-3 hover:bg-sunken hover:text-bad" onClick={() => act(() => api('DELETE', `/files/${f.id}`), tr('已移到回收站，管理员可以找回'))}><X size={16} /></button>}</span></li>)}</ul>}
      {bar}
      {canUpload && <><input ref={input} type="file" multiple hidden onChange={(e) => { void send([...(e.target.files ?? [])]); e.target.value = ''; }} /><Btn size="sm" icon={<Paperclip size={14} />} busy={busy} onClick={() => input.current?.click()}>{tr('添加附件')}</Btn></>}
    </div>
  );
}

const DOT: Record<string, string> = { interrupt: 'bg-jump', interrupt_yes: 'bg-jump', displaced: 'bg-jump', block: 'bg-bad', reject: 'bg-bad', reopen: 'bg-bad', missing: 'bg-bad', start: 'bg-brand', done: 'bg-ok', submit: 'bg-info', accept: 'bg-info' };
/** 留言和操作记录排在同一条时间线上。 */
/** 密码框，点眼睛能看到输入的内容：大小写按错、浏览器自动填错时，自己就能发现。 */
export function Secret({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return <span className="relative block"><input {...p} type={show ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cx('field !pr-12', className)} />
    <button type="button" aria-label={show ? tr('隐藏输入的内容') : tr('显示输入的内容')} title={show ? tr('隐藏') : tr('显示')} aria-pressed={show} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-lg text-ink-3 hover:text-ink" onClick={() => setShow(!show)}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button></span>;
}
export function Talk({ entity, id, comments, events }: { entity: 'request' | 'task'; id: number; comments: any[]; events: any[] }) {
  const [v, setV] = useState(''), { act, busy } = useAct();
  const items = [...comments.map((c) => ({ ...c, at: c.created_at, c: true })), ...events.filter((e) => !['progress'].includes(e.action)).map((e) => ({ ...e, at: e.created_at, c: false }))].sort((x, y) => x.at.localeCompare(y.at));
  const send = () => v.trim() && !uploading(v) && act(() => api('POST', '/comments', { entity, entity_id: id, body: v })).then((r) => { if (r) setV(''); });
  return (
    <div>
      <ol className="space-y-4 mb-5">{items.map((i) => i.c ? (
        <li key={`c${i.id}`} className="flex gap-3"><Avatar name={i.who} size={32} /><div className="min-w-0 flex-1 card px-4 py-3 gallery"><div className="flex flex-wrap items-center gap-x-2 text-[13px] mb-0.5"><span className="font-medium">{i.who}</span>{i.progress != null && <Chip tone="brand">{tr('进度')} {i.progress}%</Chip>}{i.via === 'ai' && <Chip>{tr('由 AI 工具写入')}</Chip>}<When at={i.at} /></div><Md>{i.body}</Md></div></li>
      ) : (
        <li key={`e${i.id}`} className="flex gap-3 text-[13px] text-ink-2"><span className="w-8 flex justify-center flex-none pt-[7px]"><span className={cx('w-2 h-2 rounded-full', DOT[i.action] ?? 'bg-line-strong')} /></span><span className="min-w-0 break-words">{i.who ?? tr('系统')}{i.via === 'ai' ? tr('（AI 工具）') : ''} {i.summary} <When at={i.at} /></span></li>
      ))}</ol>
      <MdBox bare label={tr('留言')} rows={2} placeholder={tr('写留言，相关的人会收到通知')} value={v} onChange={setV} onSubmit={send}><Btn size="sm" kind="primary" busy={busy} disabled={!v.trim() || uploading(v)} onClick={send}>{tr('发送')}</Btn></MdBox>
    </div>
  );
}
export function Meta({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="space-y-3">{rows.filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false).map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-17 flex-none text-ink-3">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>;
}
/** 每行一条的清单输入。 */
export function Lines({ value, onChange, placeholder, label }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; label?: string }) {
  return <textarea aria-label={label} className="field" rows={Math.max(3, value.length + 1)} value={value.join('\n')} placeholder={placeholder} onChange={(e) => onChange(e.target.value.split('\n'))} />;
}
export function Toasts() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => onToast((t) => { setList((l) => [...l.slice(-2), t]); setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), t.bad ? 7000 : 2600); }), []);
  const ref = useRef<HTMLDivElement>(null);
  // 放进顶层，弹窗打开时提示也能看到。
  useEffect(() => { const el = ref.current as any; if (!el?.showPopover) return; if (el.matches(':popover-open')) el.hidePopover(); if (list.length) el.showPopover(); }, [list]);
  return <div ref={ref} popover="manual" role="status" aria-live="polite" className="fixed inset-auto bottom-5 left-1/2 -translate-x-1/2 bg-transparent border-0 p-0 m-0 w-max max-w-[min(520px,calc(100vw-24px))]"><div className="flex flex-col items-center gap-2">{list.map((t) => (
    <div key={t.id} className={cx('rise flex items-start gap-2 rounded-full px-5 py-2.5 shadow-[var(--shadow)]', t.bad ? 'bg-bad-soft text-bad !rounded-2xl' : 'bg-primary text-on-primary')}>{!t.bad && <Check size={16} className="mt-[3px] flex-none" />}<span>{t.text}</span>{t.bad && <button type="button" aria-label={tr('关闭提示')} className="mt-[3px]" onClick={() => setList((l) => l.filter((x) => x.id !== t.id))}><X size={15} /></button>}</div>))}</div></div>;
}
