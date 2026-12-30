/** 网页预览和 AI 读附件共用：什么格式能读、文本按什么编码、单元格怎么显示。 */
import { tr } from './i18n.ts';
export type FileKind = 'word' | 'sheet' | 'pdf' | 'md' | 'text';
const EXT: Record<string, FileKind> = { docx: 'word', xlsx: 'sheet', pdf: 'pdf', md: 'md', markdown: 'md' };
for (const e of 'txt log csv tsv json xml yaml yml toml ini conf cfg properties env sql html htm css js mjs ts tsx jsx vue py java kt c h cc cpp hpp cs go rs rb php swift sh bat cmd ps1 cmake gradle diff patch srt'.split(' ')) EXT[e] = 'text';
export const extOf = (name: string): string => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
export const fileKind = (name: string): FileKind | null => EXT[extOf(name)] ?? null;

/** 老系统导出的文本常是 GBK，按 UTF-8 读会乱码。 */
export function decodeText(b: Uint8Array): string {
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('gb18030').decode(b); }
}
export const cellText = (v: unknown): string => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().replace('T', ' ').replace(/( 00:00)?:00\.000Z$/, '') : typeof v === 'boolean' ? (v ? tr('是') : tr('否')) : String(v));
