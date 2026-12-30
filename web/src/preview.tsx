/**
 * 附件在线预览：Word、Excel、PDF、Markdown 和文本。都在浏览器里解析，不发给任何外部服务。
 * 解析库比较大，用到时才加载。
 */
import { tr } from '../../shared/i18n.ts';
import { Download, File, FileArchive, FileCode, FileSpreadsheet, FileText, LoaderCircle, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cellText, decodeText, extOf as ext, fileKind as previewKind, type FileKind as Kind } from '../../shared/files.ts';
import { bytes } from './lib.ts';
import { Md } from './media.tsx';
import { Btn, cx } from './ui.tsx';

export interface Doc { id: number; name: string; size?: number }

const MAX: Record<Kind, number> = { word: 40e6, sheet: 20e6, pdf: 80e6, md: 5e6, text: 5e6 };
export { previewKind };

export function DocIcon({ name, size = 18 }: { name: string; size?: number }) {
  const e = ext(name), k = previewKind(name), Icon = k === 'sheet' || /^(xls|et|csv)$/.test(e) ? FileSpreadsheet : /^(zip|rar|7z|gz|tar|tgz)$/.test(e) ? FileArchive : k === 'text' ? FileCode : k || /^(doc|wps|ppt|pptx|rtf)$/.test(e) ? FileText : File;
  return <Icon size={size} strokeWidth={1.7} className="text-ink-3 flex-none" aria-hidden />;
}

const decode = (buf: ArrayBuffer) => decodeText(new Uint8Array(buf));

const DOC_STYLE = `<style>body{margin:0 auto;max-width:760px;padding:28px 24px 60px;font:15px/1.8 "Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif;color:#14161b;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{border-collapse:collapse;max-width:100%}td,th{border:1px solid #dadae0;padding:5px 10px;vertical-align:top}h1{font-size:1.5em}h2{font-size:1.25em}h3{font-size:1.1em}p{margin:.6em 0}a{color:#1f46d8}</style>`;
async function word(buf: ArrayBuffer, d: Doc): Promise<ReactNode> {
  const m: any = await import('mammoth/mammoth.browser.js');
  const { value } = await (m.default ?? m).convertToHtml({ arrayBuffer: buf });
  // 外来文档不可信：放进完全禁用脚本的框里显示。
  return <><p className="px-5 py-2 text-[13px] text-ink-3 border-b border-line flex-none">{tr('只显示内容，页眉页脚和精确排版以原文件为准。')}</p><iframe title={tr('{0} 的内容', d.name)} sandbox="" srcDoc={DOC_STYLE + (value || tr('<p>这份文档没有文字内容。</p>'))} className="flex-1 min-h-0 w-full border-0 bg-white" /></>;
}

const ROWS = 500, COLS = 60;

async function sheet(buf: ArrayBuffer): Promise<ReactNode> {
  const { default: read } = await import('read-excel-file/browser');
  return <Sheets list={(await read(new Blob([buf]))) as unknown as { sheet: string; data: unknown[][] }[]} />;
}
function Sheets({ list }: { list: { sheet: string; data: unknown[][] }[] }) {
  const [at, setAt] = useState(0), s = list[at], rows = s?.data.slice(0, ROWS) ?? [], wide = Math.min(COLS, Math.max(0, ...rows.map((r) => r.length)));
  return (
    <>
      {list.length > 1 && <div role="tablist" className="flex gap-1 overflow-x-auto px-4 py-2 border-b border-line flex-none">{list.map((x, i) => <button key={x.sheet} type="button" role="tab" aria-selected={i === at} onClick={() => setAt(i)} className={cx('h-8 px-3 rounded-lg whitespace-nowrap text-[13px]', i === at ? 'bg-sunken font-medium' : 'text-ink-2 hover:text-ink')}>{x.sheet}</button>)}</div>}
      <div className="flex-1 min-h-0 overflow-auto">{rows.length ? <table className="num text-[13px] border-collapse"><tbody>{rows.map((r, i) => <tr key={i} className="align-top"><th scope="row" className="sticky left-0 bg-sunken text-ink-3 font-normal px-2 py-1.5 text-right border-b border-r border-line">{i + 1}</th>{Array.from({ length: wide }, (_, k) => <td key={k} className="px-3 py-1.5 border-b border-r border-line max-w-[360px] min-w-[64px] break-words whitespace-pre-wrap">{cellText(r[k])}</td>)}</tr>)}</tbody></table> : <p className="p-10 text-center text-ink-2">{tr('这张表是空的。')}</p>}</div>
      {(s?.data.length ?? 0) > ROWS && <p className="px-5 py-2 text-[13px] text-ink-2 border-t border-line flex-none">{tr('只显示前')} {ROWS} {tr('行，共')} {s.data.length} {tr('行。看全部请下载。')}</p>}
    </>
  );
}

async function pdf(buf: ArrayBuffer): Promise<ReactNode> {
  const [lib, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs') as Promise<typeof import('pdfjs-dist')>, import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  const base = '/assets/pdfjs/';
  const doc = await lib.getDocument({ data: buf, cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/` }).promise;
  return <Pages doc={doc} />;
}
function Pages({ doc }: { doc: any }) {
  useEffect(() => () => { void doc.destroy?.(); }, [doc]);
  return <div className="flex-1 min-h-0 overflow-auto bg-sunken px-3 sm:px-6 py-4 space-y-4">{Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i} doc={doc} n={i + 1} />)}</div>;
}
/** 快滚到这一页时才画，几百页的文件也不会卡。 */
function PdfPage({ doc, n }: { doc: any; n: number }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), [ratio, setRatio] = useState(1.414);
  useEffect(() => {
    let live = true, task: any;
    const see = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      see.disconnect();
      const page = await doc.getPage(n), one = page.getViewport({ scale: 1 });
      if (!live || !canvas.current || !box.current) return;
      setRatio(one.height / one.width);
      const w = box.current.clientWidth, view = page.getViewport({ scale: (w / one.width) * Math.min(2, devicePixelRatio || 1) });
      canvas.current.width = Math.round(view.width); canvas.current.height = Math.round(view.height);
      task = page.render({ canvas: canvas.current, viewport: view }); await task.promise.catch(() => {});
      if (live) box.current?.setAttribute('data-ready', '1');
    }, { root: box.current!.parentElement, rootMargin: '800px 0px' });
    see.observe(box.current!);
    return () => { live = false; see.disconnect(); task?.cancel?.(); };
  }, [doc, n]);
  return <div ref={box} className="mx-auto w-full max-w-[860px] bg-white shadow-[var(--card-shadow)]" style={{ aspectRatio: `1 / ${ratio}` }}><canvas ref={canvas} aria-label={tr('第 {0} 页', n)} role="img" className="block w-full h-full" /></div>;
}

const RENDER: Record<Kind, (b: ArrayBuffer, d: Doc) => Promise<ReactNode>> = {
  word, sheet, pdf,
  md: async (b) => <div className="flex-1 min-h-0 overflow-auto"><div className="max-w-[800px] mx-auto px-5 sm:px-8 py-7 text-[15px] leading-[1.85]"><Md>{decode(b) || tr('文件是空的。')}</Md></div></div>,
  text: async (b) => <pre className="flex-1 min-h-0 overflow-auto px-5 sm:px-7 py-5 font-mono text-[13px] leading-6 whitespace-pre-wrap break-words">{decode(b) || tr('文件是空的。')}</pre>,
};
function Body({ d }: { d: Doc }) {
  const kind = previewKind(d.name), [node, setNode] = useState<ReactNode>(null), [error, setError] = useState(kind ? '' : tr('这种格式在网页里看不了，下载后用对应的软件打开。'));
  useEffect(() => {
    if (!kind) return;
    const ctl = new AbortController();
    void (async () => {
      try {
        if ((d.size ?? 0) > MAX[kind]) throw new Error(tr('文件比较大，请下载后打开。'));
        const r = await fetch(`/api/files/${d.id}`, { signal: ctl.signal });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || tr('文件打不开，请再试一次。'));
        const out = await RENDER[kind](await r.arrayBuffer(), d);
        if (!ctl.signal.aborted) setNode(out);
      } catch (e) {
        if (ctl.signal.aborted) return;
        const m = (e as Error).message ?? '';
        setError(/[\u4e00-\u9fff]/.test(m) ? m : /dynamically imported module|Importing a module/i.test(m) ? tr('系统刚更新过，刷新页面后再打开。') : /password/i.test(m) ? tr('文件设了打开密码，请下载后打开。') : tr('文件内容解析不了，可能损坏或加了密，请下载后打开。'));
      }
    })();
    return () => ctl.abort();
  }, [d.id]);
  if (error) return <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center text-ink-2"><DocIcon name={d.name} size={40} /><p className="max-w-[40ch]">{error}</p></div>;
  return node ? <>{node}</> : <div className="flex-1 flex items-center justify-center text-ink-3" role="status" aria-label={tr('正在打开')}><LoaderCircle className="animate-spin" /></div>;
}

let show: (d: Doc) => void = () => {};
export const openDoc = (d: Doc) => show(d);
export function Preview() {
  const [d, setD] = useState<Doc | null>(null), ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { show = setD; }, []);
  useEffect(() => { if (d && ref.current && !ref.current.open) ref.current.showModal(); }, [d]);
  if (!d) return null;
  const close = () => setD(null);
  return (
    <dialog ref={ref} aria-label={tr('预览 {0}', d.name)} onCancel={(e) => { e.preventDefault(); close(); }} className="w-dvw h-dvh sm:w-[min(1040px,calc(100vw-64px))] sm:h-[calc(100dvh-56px)] max-w-none max-h-none p-0 sm:rounded-[20px] bg-surface text-ink shadow-[var(--shadow)] overflow-hidden">
      <div className="h-full flex flex-col">
        <div className="flex items-center gap-3 pl-5 pr-3 h-15 border-b border-line flex-none"><DocIcon name={d.name} size={20} /><span className="min-w-0 flex-1"><b className="block font-semibold truncate leading-5">{d.name}</b>{!!d.size && <span className="block text-xs text-ink-3 num">{bytes(d.size)}</span>}</span>
          <a href={`/api/files/${d.id}`} download={d.name} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-line-strong text-[13px] font-medium hover:border-ink-3 whitespace-nowrap"><Download size={15} />{tr('下载')}</a>
          <Btn kind="ghost" aria-label={tr('关闭')} className="!px-2.5" onClick={close}><X size={19} /></Btn></div>
        <Body key={d.id} d={d} />
      </div>
    </dialog>
  );
}
