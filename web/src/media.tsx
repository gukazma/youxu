import { tr } from '../../shared/i18n.ts';
import { ChevronLeft, ChevronRight, Download, FileImage, ImagePlus, LoaderCircle, Paperclip, Play, X } from 'lucide-react';
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api, bytes, qc, toast, useAct } from './lib.ts';
import { DocIcon, openDoc, previewKind } from './preview.tsx';
import { Btn, cx } from './ui.tsx';

export interface FileItem { id: number; name: string; caption: string; size: number; mime: string; uploader_id: number | null; who?: string }
export const viewUrl = (id: number) => `/api/files/${id}/view`;
export const thumbUrl = (id: number) => `/api/files/${id}/thumb`;
const isVideo = (mime: string) => mime.startsWith('video/');
export const isMedia = (f: { mime: string }) => /^(image|video)\//.test(f.mime);

/* ---------- 上传 ---------- */
/** 缩略图在浏览器里生成：图片缩小，视频截一帧。生成不了就算了，不影响上传。 */
async function makeThumb(file: File): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    let src: CanvasImageSource, w: number, h: number;
    if (file.type.startsWith('image/')) {
      const img = new Image(); img.src = url; await img.decode();
      [src, w, h] = [img, img.naturalWidth, img.naturalHeight];
      if (file.size < 150_000) return null;
    } else if (file.type.startsWith('video/')) {
      const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = url;
      await Promise.race([new Promise((ok, no) => { v.onloadeddata = () => { v.currentTime = Math.min(1, (Number.isFinite(v.duration) ? v.duration : 1) / 3); }; v.onseeked = ok; v.onerror = no; }), new Promise((_, no) => setTimeout(no, 10_000))]);
      [src, w, h] = [v, v.videoWidth, v.videoHeight];
    } else return null;
    const k = Math.min(1, 800 / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob(r, 'image/webp', 0.82));
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
export async function upload(file: File, entity: string, id: number | null, onProgress?: (p: number) => void): Promise<FileItem> {
  const thumb = await makeThumb(file), form = new FormData();
  form.append('file', file, file.name); if (thumb) form.append('thumb', thumb, 'thumb.webp');
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/files?entity=${entity}${id ? `&id=${id}` : ''}`);
    x.upload.onprogress = (e) => onProgress?.(e.total ? e.loaded / e.total : 0);
    x.onload = () => { let d: any = {}; try { d = JSON.parse(x.responseText); } catch { /* 非 JSON 错误页 */ } if (x.status === 200) ok(d[0]); else no(new Error(d.error || tr('上传失败，请再试一次。'))); };
    x.onerror = () => no(new Error(tr('上传中断了，请检查网络后再试。')));
    x.send(form);
  });
}

/* ---------- 正文里的图片和视频 ---------- */
const FILE_NAME = /\.[a-z0-9]{2,5}$/i;
/** 正文里的附件：能预览就打开看，不能就下载。 */
function DocLink({ id, name }: { id: number; name: string }) {
  const box = 'inline-flex items-center gap-2 max-w-full h-9 px-3 rounded-[10px] border border-line-strong bg-surface text-ink text-sm align-middle hover:border-ink-3', body = <><DocIcon name={name} size={16} /><span className="truncate">{name}</span></>;
  return previewKind(name) ? <button type="button" className={box} onClick={() => openDoc({ id, name })}>{body}</button> : <a className={box} style={{ color: 'inherit', textDecoration: 'none' }} href={`/api/files/${id}`} download={name}>{body}</a>;
}
export function Md({ children }: { children: string }) {
  const box = useRef<HTMLDivElement>(null);
  const open = (el: HTMLElement) => {
    const all = [...box.current!.querySelectorAll<HTMLElement>('[data-media]')];
    openLightbox(all.map((e) => ({ src: e.dataset.media!, video: e.tagName === 'VIDEO', caption: e.dataset.caption ?? '' })), all.indexOf(el));
  };
  return (
    <div ref={box} className="md"><Markdown remarkPlugins={[remarkGfm]} components={{
      // 连着放的几张图，在进度和讨论里并排显示，见 app.css 的 .gallery。
      p: ({ node, ...p }) => { const c = (node?.children ?? []).filter((x: any) => x.type !== 'text' || x.value.trim()); return <p {...p} className={c.length > 1 && c.every((x: any) => x.tagName === 'img') ? 'shots' : undefined} />; },
      a: ({ node, ...p }) => {
        const id = String(p.href ?? '').match(/^\/api\/files\/(\d+)$/)?.[1], name = String(p.children ?? '');
        return id ? <DocLink id={Number(id)} name={name} /> : <a {...p} target="_blank" rel="noreferrer noopener" />;
      },
      img: ({ node, src, alt }) => {
        const s = String(src ?? ''), text = alt && !FILE_NAME.test(alt) ? alt : '', id = s.match(/^\/api\/files\/(\d+)\/view/)?.[1];
        return <span className="block my-4">{s.endsWith('#video')
          ? <video data-media={s} data-caption={text} controls preload="metadata" playsInline poster={id && thumbUrl(Number(id))} src={s.replace(/#video$/, '')} className="block w-full max-h-[70vh] rounded-xl bg-black" aria-label={text || tr('视频')} />
          : <button type="button" className="block max-w-full" aria-label={tr('放大查看{0}', text || tr('图片'))} onClick={(e) => open(e.currentTarget.firstElementChild as HTMLElement)}><img data-media={s} data-caption={text} loading="lazy" src={s} alt={text} className="block max-h-[70vh] w-auto rounded-xl border border-line" /></button>}
          {text && <span className="block text-[13px] text-ink-3 mt-1.5">{text}</span>}</span>;
      },
    }}>{children}</Markdown></div>
  );
}

const PENDING = tr('![正在上传 ');
/** 图片还没传完就保存，正文里会留下占位文字，所以保存按钮要等一等。 */
export const uploading = (...texts: string[]) => texts.some((t) => t.includes(PENDING));

export function MdBox({ value, onChange, rows = 6, label, placeholder, className, bare, autoFocus, onSubmit, children }: { value: string; onChange: (v: string) => void; rows?: number; label: string; placeholder?: string; className?: string; bare?: boolean; autoFocus?: boolean; onSubmit?: () => void; children?: ReactNode }) {
  const ta = useRef<HTMLTextAreaElement>(null), pick = useRef<HTMLInputElement>(null), latest = useRef(value), [over, setOver] = useState(false), [prog, setProg] = useState<Record<string, number>>({});
  latest.current = value;
  const set = (v: string) => { latest.current = v; onChange(v); };
  const add = async (files: File[]) => {
    for (const f of files) {
      const key = `${f.name}·${Math.random().toString(36).slice(2, 6)}`, mark = `${PENDING}${key}…]()`, at = ta.current?.selectionStart ?? latest.current.length, v = latest.current;
      const before = v.slice(0, at), lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      set(`${before}${lead}${mark}\n\n${v.slice(at)}`);
      const pos = at + lead.length + mark.length + 2;
      requestAnimationFrame(() => ta.current?.setSelectionRange(pos, pos));
      try {
        const r = await upload(f, 'draft', null, (p) => setProg((x) => ({ ...x, [key]: p })));
        const caption = /^image\.\w+$/.test(f.name) ? '' : f.name.replace(FILE_NAME, '').replace(/[[\]]/g, '');
        set(latest.current.replace(mark, () => (isMedia(r) ? `![${caption}](${viewUrl(r.id)}${isVideo(r.mime) ? '#video' : ''})` : `[${r.name.replace(/[[\]]/g, ' ')}](/api/files/${r.id})`)));
      } catch (e) { set(latest.current.replace(`${mark}\n\n`, '').replace(mark, '')); toast((e as Error).message, true); } finally { setProg(({ [key]: _, ...x }) => x); }
    }
  };
  const paste = (e: ClipboardEvent) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); void add(f); } };
  const drop = (e: DragEvent) => { setOver(false); const f = [...e.dataTransfer.files]; if (f.length) { e.preventDefault(); void add(f); } };
  const going = Object.values(prog);
  return (
    <div className={cx('field-box bg-surface transition-[border-color,box-shadow]', bare ? 'card' : 'rounded-[10px] border border-line-strong', over && 'outline-2 outline-dashed outline-brand')} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <textarea ref={ta} aria-label={label} autoFocus={autoFocus} rows={rows} value={value} placeholder={placeholder} onPaste={paste} onChange={(e) => set(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSubmit?.(); }} className={cx('block w-full bg-transparent px-4 py-3 outline-none resize-y', className)} />
      <div className="flex items-center gap-2 px-2 pb-2">
        <input ref={pick} type="file" multiple hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
        <button type="button" onClick={() => pick.current?.click()} className="inline-flex items-center gap-1.5 h-8 px-2 rounded-md text-[13px] text-ink-2 hover:bg-sunken hover:text-ink whitespace-nowrap"><ImagePlus size={16} />{tr('图片、视频或文件')}</button>
        {going.length ? <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-2 num" role="status"><LoaderCircle size={14} className="animate-spin" />{tr('正在上传')} {Math.round((going.reduce((s, p) => s + p, 0) / going.length) * 100)}%</span> : <span className="text-[13px] text-ink-3 hidden sm:inline">{tr('也可以直接粘贴截图，或把文件拖进来')}</span>}
        <span className="ml-auto">{children}</span>
      </div>
    </div>
  );
}

/* ---------- 全屏查看 ---------- */
interface Slide { src: string; video: boolean; caption: string; file?: FileItem }
type Extra = (f: FileItem, close: () => void) => ReactNode;
let show: (s: Slide[], i: number, extra?: Extra) => void = () => {};
export const openLightbox: typeof show = (s, i, extra) => show(s, i, extra);
export function Lightbox() {
  const [st, setSt] = useState<{ list: Slide[]; at: number; extra?: Extra } | null>(null), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { show = (list, at, extra) => setSt({ list, at: Math.max(0, at), extra }); }, []);
  useEffect(() => { if (st && ref.current && !ref.current.open) ref.current.showModal(); }, [st]);
  if (!st) return null;
  const s = st.list[st.at], close = () => setSt(null), go = (d: number) => setSt((x) => x && { ...x, at: (x.at + d + x.list.length) % x.list.length }), src = s.src.replace(/#video$/, '');
  const btn = 'p-2.5 rounded-full text-white/85 hover:bg-white/15 hover:text-white focus-visible:outline-white';
  return (
    <dialog ref={ref} aria-label={tr('查看图片和视频')} onCancel={(e) => { e.preventDefault(); close(); }} onKeyDown={(e) => { if ((e.target as HTMLElement).tagName === 'VIDEO') return; if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); }} className="w-dvw h-dvh max-w-none max-h-none m-0 p-0 bg-[#0b0f0d] text-white">
      <div className="h-full flex flex-col">
        <div className="flex items-center gap-2 px-4 h-14 flex-none"><span className="num text-white/70">{st.list.length > 1 && `${st.at + 1} / ${st.list.length}`}</span><span className="ml-auto flex items-center gap-1"><a className={btn} href={src.replace(/\/view$/, '')} download aria-label={tr('下载原文件')} title={tr('下载原文件')}><Download size={19} /></a><button type="button" className={btn} aria-label={tr('关闭')} onClick={close}><X size={21} /></button></span></div>
        <div className="flex-1 min-h-0 flex items-center justify-center gap-2 px-2 sm:px-4" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
          {st.list.length > 1 && <button type="button" className={btn} aria-label={tr('上一张')} onClick={() => go(-1)}><ChevronLeft size={26} /></button>}
          <div className="flex-1 min-w-0 h-full flex items-center justify-center" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>{s.video ? <video key={src} controls autoPlay playsInline src={src} className="max-w-full max-h-full rounded-lg" /> : <img key={src} src={src} alt={s.caption} className="max-w-full max-h-full object-contain rounded-lg" />}</div>
          {st.list.length > 1 && <button type="button" className={btn} aria-label={tr('下一张')} onClick={() => go(1)}><ChevronRight size={26} /></button>}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 px-5 py-4 min-h-14 flex-none">{s.caption && <p className="break-words text-center">{s.caption}</p>}{s.file && st.extra?.(s.file, close)}</div>
      </div>
    </dialog>
  );
}

/* ---------- 图片视频墙 ---------- */
export function Thumb({ id, video, alt = '', className }: { id: number; video?: boolean; alt?: string; className?: string }) {
  const [bad, setBad] = useState(false);
  return <span className={cx('relative block overflow-hidden bg-sunken', className)}>{bad ? <span className="absolute inset-0 flex items-center justify-center text-ink-3"><FileImage size={22} /></span> : <img src={thumbUrl(id)} alt={alt} loading="lazy" onError={() => setBad(true)} className="absolute inset-0 w-full h-full object-cover" />}
    {video && <span className="absolute inset-0 flex items-center justify-center"><span className="w-11 h-11 max-w-[60%] max-h-[70%] rounded-full bg-black/45 ring-1 ring-white/40 backdrop-blur-md text-white flex items-center justify-center"><Play size={17} fill="currentColor" className="ml-0.5" /></span></span>}</span>;
}


export function MediaWall({ files, big, extra }: { files: FileItem[]; big?: boolean; extra?: Extra }) {
  const slides = files.map((f) => ({ src: viewUrl(f.id), video: isVideo(f.mime), caption: f.caption, file: f }));
  return <ul className={cx('grid gap-3', big ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3 sm:grid-cols-5')}>{files.map((f, i) => (
    <li key={f.id}><button type="button" onClick={() => openLightbox(slides, i, extra)} aria-label={`${isVideo(f.mime) ? tr('播放') : tr('查看')}${f.caption || f.name}`} className="block w-full h-full rounded-[14px] overflow-hidden group"><Thumb id={f.id} video={isVideo(f.mime)} alt={f.caption} className="w-full aspect-[4/3] transition-transform duration-500 group-hover:scale-[1.04]" /></button></li>
  ))}</ul>;
}
/** 新建时就能选附件：先传成草稿，提交时一起归过去。 */
export function DraftFiles({ value, onChange, onBusy }: { value: FileItem[]; onChange: (v: FileItem[]) => void; onBusy: (b: boolean) => void }) {
  const [prog, setProg] = useState<{ name: string; p: number }[]>([]), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null), latest = useRef(value);
  latest.current = value;
  const send = async (files: File[]) => {
    if (!files.length || prog.length) return;
    onBusy(true); setProg(files.map((f) => ({ name: f.name, p: 0 })));
    for (const [i, f] of files.entries()) try { const r = await upload(f, 'draft', null, (p) => setProg((x) => x.map((y, k) => (k === i ? { ...y, p } : y)))); latest.current = [...latest.current, r]; onChange(latest.current); } catch (e) { toast(tr('{0}：{1}', f.name, (e as Error).message), true); }
    setProg([]); onBusy(false);
  };
  return (
    <div onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void send([...e.dataTransfer.files]); }} className={cx('rounded-[10px] border border-dashed px-4 py-3.5', over ? 'border-brand bg-brand-soft' : 'border-line-strong')}>
      {!!value.length && <ul className="mb-3 space-y-1.5">{value.map((f) => <li key={f.id} className="flex items-center gap-2.5"><DocIcon name={f.name} size={17} /><span className="min-w-0 truncate">{f.name}</span><span className="num text-[13px] text-ink-3 whitespace-nowrap">{bytes(f.size)}</span><button type="button" aria-label={tr('移除 {0}', f.name)} className="ml-auto p-1.5 rounded-lg text-ink-3 hover:bg-sunken hover:text-bad" onClick={() => onChange(value.filter((x) => x.id !== f.id))}><X size={15} /></button></li>)}</ul>}
      {!!prog.length && <ul className="mb-3 space-y-2" role="status">{prog.map((x, i) => <li key={i}><span className="flex justify-between gap-3 text-[13px]"><span className="truncate">{x.name}</span><span className="num text-ink-2">{Math.round(x.p * 100)}%</span></span><span className="block h-1 mt-1 rounded-full bg-brand-soft overflow-hidden"><span className="block h-full bar-fill" style={{ width: `${x.p * 100}%` }} /></span></li>)}</ul>}
      <input ref={input} type="file" multiple hidden aria-label={tr('选择附件')} onChange={(e) => { void send([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><Btn size="sm" icon={<Paperclip size={14} />} busy={!!prog.length} onClick={() => input.current?.click()}>{tr('选择文件')}</Btn><span className="text-[13px] text-ink-3">{tr('Word、PDF、Excel、Markdown、压缩包都可以，也可以拖进来')}</span></div>
    </div>
  );
}
/** 选文件或拖进来，逐个上传并显示进度。 */
export function useUploads(entity: string, id: number) {
  const [prog, setProg] = useState<{ name: string; p: number; size: number }[]>([]);
  const send = async (list: File[]) => {
    if (!list.length) return;
    setProg(list.map((f) => ({ name: f.name, p: 0, size: f.size })));
    let ok = 0;
    for (const [i, f] of list.entries()) try { await upload(f, entity, id, (p) => setProg((x) => x.map((y, k) => (k === i ? { ...y, p } : y)))); ok++; } catch (e) { toast(tr('{0}：{1}', f.name, (e as Error).message), true); }
    setProg([]); if (ok) toast(ok > 1 ? tr('传好了 {0} 个文件', ok) : tr('传好了')); await qc.invalidateQueries();
  };
  const bar = !!prog.length && <ul className="card rows my-2">{prog.map((x, i) => <li key={i} className="px-3.5 py-2"><span className="flex justify-between gap-3 text-[13px]"><span className="truncate">{x.name}</span><span className="num text-ink-2 whitespace-nowrap">{bytes(x.size)} · {Math.round(x.p * 100)}%</span></span><span className="block h-1 mt-1.5 rounded-full bg-sunken overflow-hidden"><span className="block h-full bg-brand" style={{ width: `${x.p * 100}%` }} /></span></li>)}</ul>;
  return { send, bar, busy: prog.length > 0 };
}
/** 项目展示区：第一张大图，后面跟其余图片和视频。 */
export function Showcase({ projectId, files, cover, manage, meId }: { projectId: number; files: FileItem[]; cover: number | null; manage: boolean; meId: number }) {
  const list = files.filter(isMedia).sort((x, y) => Number(y.id === cover) - Number(x.id === cover)), { send, bar, busy } = useUploads('project', projectId), input = useRef<HTMLInputElement>(null), [over, setOver] = useState(false);
  const extra: Extra = (f, close) => <SlideTools key={f.id} f={f} projectId={projectId} isCover={f.id === cover} manage={manage} mine={f.uploader_id === meId} close={close} />;
  const btn = <><input ref={input} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { void send([...(e.target.files ?? [])]); e.target.value = ''; }} /><Btn size="sm" busy={busy} icon={<ImagePlus size={15} />} onClick={() => input.current?.click()}>{tr('加图片或视频')}</Btn></>;
  return (
    <div onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void send([...e.dataTransfer.files]); }} className={cx('mb-6 rounded-xl', over && 'outline-2 outline-dashed outline-brand outline-offset-4')}>
      {list.length ? <><MediaWall files={list} big extra={extra} /><div className="mt-3">{btn}</div></> : <div className="rounded-2xl border border-dashed border-line-strong px-5 py-12 text-center text-ink-2"><p>{tr('放几张效果图或一段演示视频，别人一眼就懂这个项目做了什么。')}</p><div className="mt-3">{btn}</div></div>}
      {bar}
    </div>
  );
}
function SlideTools({ f, projectId, isCover, manage, mine, close }: { f: FileItem; projectId: number; isCover: boolean; manage: boolean; mine: boolean; close: () => void }) {
  const { act, busy } = useAct(), [cap, setCap] = useState<string | null>(null);
  const b = 'h-8 px-3 rounded-lg border border-white/30 text-[13px] hover:bg-white/15 disabled:opacity-50';
  if (!manage && !mine) return null;
  if (cap !== null) return <form className="flex gap-2 w-full max-w-[520px]" onSubmit={async (e) => { e.preventDefault(); if (await act(() => api('PATCH', `/files/${f.id}`, { caption: cap }), tr('说明已更新'))) close(); }}><input autoFocus aria-label={tr('图片说明')} maxLength={200} value={cap} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => setCap(e.target.value)} className="flex-1 h-9 px-3 rounded-lg bg-white/10 border border-white/30 outline-none focus:border-white" /><button type="submit" disabled={busy} className={cx(b, '!h-9')}>{tr('保存')}</button></form>;
  return <span className="flex gap-2">{manage && !isCover && <button type="button" disabled={busy} className={b} onClick={async () => { if (await act(() => api('PATCH', `/projects/${projectId}`, { cover_file_id: f.id }), tr('已设为封面'))) close(); }}>{tr('设为封面')}</button>}<button type="button" className={b} onClick={() => setCap(f.caption)}>{f.caption ? tr('改说明') : tr('写说明')}</button><button type="button" disabled={busy} className={b} onClick={async () => { if (await act(() => api('DELETE', `/files/${f.id}`), tr('已移到回收站，管理员可以找回'))) close(); }}>{tr('移除')}</button></span>;
}
