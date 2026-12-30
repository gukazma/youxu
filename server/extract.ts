/**
 * 从 Word、Excel、PDF 里取出文字，结果以 JSON 写到标准输出。由 read.ts 当作单独的进程启动：
 * 坏文件或超大文件最多弄垮这个进程，不影响网站。
 *   node extract.ts <文件> <word|sheet|pdf> <要第几张图片，0 表示要文字>
 */
import { tr } from '../shared/i18n.ts';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { cellText } from '../shared/files.ts';

export interface Extracted { text?: string; images?: number; image?: { mime: string; data: string }; pages?: number; error?: string }
const MAX_CHARS = 2_000_000;
// 解析库的提示不能混进结果里。
console.log = console.info = console.warn = console.error;

const unescape = (s: string) => s.replace(/&(lt|gt|quot|#39|nbsp);/g, (_, k) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[k as string]!).replaceAll('&amp;', '&');
/** mammoth 输出的标签很有限，转成 Markdown 的样子：标题、列表和表格的结构都留着。 */
function htmlToText(html: string): string {
  const out: string[] = [], lists: { ol: boolean; n: number }[] = [], links: string[] = [];
  let cell = 0;
  for (const [, close, tag, attr, txt] of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/g)) {
    if (txt) { out.push(cell ? unescape(txt).replace(/\s+/g, ' ') : unescape(txt)); continue; }
    if (tag === 'td' || tag === 'th') { cell += close ? -1 : 1; if (close) out.push(' | '); }
    else if (tag === 'tr') out.push(close ? '\n' : '| ');
    else if (tag === 'table') out.push(cell ? ' ' : '\n');
    else if (/^h[1-6]$/.test(tag)) out.push(close ? '\n\n' : `\n${'#'.repeat(Number(tag[1]))} `);
    else if (tag === 'p') { if (close) out.push(cell || lists.length ? ' ' : '\n\n'); }
    else if (tag === 'br') out.push(cell ? ' ' : '\n');
    else if (tag === 'ul' || tag === 'ol') { if (close) { lists.pop(); if (!lists.length) out.push('\n\n'); } else lists.push({ ol: tag === 'ol', n: 0 }); }
    else if (tag === 'li') { const l = lists.at(-1); if (!close && l) out.push(cell ? ' ' : `\n${'  '.repeat(lists.length - 1)}`, l.ol ? `${++l.n}. ` : '- '); }
    else if (tag === 'img') out.push(tr('[图片 {0}]', attr.match(/src="#(\d+)"/)?.[1] ?? '?'));
    else if (tag === 'a') { if (close) { const h = links.pop(); if (h) out.push(` (${h})`); } else links.push(unescape(attr.match(/href="(https?:[^"]*)"/)?.[1] ?? '')); }
  }
  return out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function word(file: string, want: number): Promise<Extracted> {
  const { default: mammoth } = await import('mammoth');
  let n = 0, image: Extracted['image'];
  const convertImage = mammoth.images.imgElement(async (img) => { const i = ++n; if (i === want) image = { mime: img.contentType, data: await img.readAsBase64String() }; return { src: `#${i}` }; });
  const { value } = await mammoth.convertToHtml({ path: file }, { convertImage });
  return want ? { image, images: n } : { text: htmlToText(value), images: n };
}

async function sheet(file: string): Promise<Extracted> {
  const { default: read } = await import('read-excel-file/universal-single-thread'), b = readFileSync(file);
  const list = (await read(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer)) as unknown as { sheet: string; data: unknown[][] }[];
  return {
    text: list.map((s) => tr('# 工作表：{0}（{1} 行，每行开头是行号，用制表符分列）\n{2}', s.sheet, s.data.length, s.data.map((r, i) => {
      const cells = r.map((v) => cellText(v).replace(/\s+/g, ' ').trim());
      while (cells.length && !cells.at(-1)) cells.pop();
      return cells.length ? `${i + 1}\t${cells.join('\t')}\n` : '';
    }).join(''))).join('\n'),
  };
}

async function pdf(file: string): Promise<Extracted> {
  // 只取文字，不画图。发布包里没有画图用的原生库，给几个空壳，pdf.js 才能加载。
  const g = globalThis as any;
  for (const k of ['DOMMatrix', 'Path2D', 'ImageData']) g[k] ??= class {};
  // 不另开线程，解析部分直接装在这个进程里。
  g.pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs');
  const lib = (await import('pdfjs-dist/legacy/build/pdf.min.mjs')) as typeof import('pdfjs-dist');
  const root = path.resolve(import.meta.dirname, '..'), base = [path.join(root, 'dist/assets/pdfjs'), path.join(root, 'node_modules/pdfjs-dist')].find((d) => existsSync(path.join(d, 'cmaps')));
  const doc = await lib.getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0, disableFontFace: true, useWorkerFetch: false, ...(base && { cMapUrl: `${base.replaceAll('\\', '/')}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${base.replaceAll('\\', '/')}/standard_fonts/` }) }).promise;
  const out: string[] = []; let size = 0, found = false;
  for (let i = 1; i <= doc.numPages && size < MAX_CHARS; i++) {
    const page = await doc.getPage(i), { items } = await page.getTextContent();
    const t = items.map((x) => ('str' in x ? x.str + (x.hasEOL ? '\n' : '') : '')).join('').trim();
    if (t) found = true;
    out.push(tr('--- 第 {0} 页 ---\n{1}', i, t)); size += t.length; page.cleanup();
  }
  return { text: found ? out.join('\n\n') : '', pages: doc.numPages };
}

const [file, kind, want] = process.argv.slice(2);
let r: Extracted;
try {
  const head = readFileSync(file).subarray(0, 4).toString('hex');
  if (kind !== 'pdf' && head === 'd0cf11e0') r = { error: tr('文件设了打开密码，或者其实是老格式（.doc、.xls），读不了。请让提供的人去掉密码，另存为新格式再传。') };
  else r = kind === 'word' ? await word(file, Number(want)) : kind === 'sheet' ? await sheet(file) : await pdf(file);
} catch (e) {
  console.error(e);
  r = { error: (e as Error).name === 'PasswordException' ? tr('文件设了打开密码，读不了。请让提供的人去掉密码再传。') : tr('文件内容解析不了，可能已损坏。') };
}
if (r.text && r.text.length > MAX_CHARS) r.text = tr('{0}\n（文件太长，后面的没有取出来。）', r.text.slice(0, MAX_CHARS));
process.stdout.write(JSON.stringify(r));
