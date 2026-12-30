/** 测试用的 Word、Excel、PDF，现做现用，不往仓库里放二进制文件。 */
import { strToU8, zipSync } from 'fflate';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006', OOX = 'application/vnd.openxmlformats-officedocument';
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const xml = (s: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${s}`);
const pack = (o: Record<string, string | Uint8Array>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? xml(v) : v]))));
const types = (parts: [string, string][]) => `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${parts.map(([p, t]) => `<Override PartName="${p}" ContentType="${OOX}.${t}+xml"/>`).join('')}</Types>`;
const rels = (list: [string, string, string, boolean?][]) => `<Relationships xmlns="${PKG}/relationships">${list.map(([id, type, target, ext]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;

/** 带标题、编号列表、表格、插图、正常链接，还有一个 javascript: 链接，用来确认预览里执行不了。 */
export function docx(body = ''): Buffer {
  const r = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`, p = (x: string, pr = '') => `<w:p>${pr && `<w:pPr>${pr}</w:pPr>`}${x}</w:p>`, li = (t: string) => p(r(t), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
  const row = (...c: string[]) => `<w:tr>${c.map((t) => `<w:tc>${p(r(t))}</w:tc>`).join('')}</w:tr>`, link = (id: string, t: string) => p(`<w:hyperlink r:id="${id}">${r(t)}</w:hyperlink>`);
  const pic = `<w:r><w:drawing><wp:inline><wp:extent cx="95250" cy="95250"/><wp:docPr id="1" name="p"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="r3"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  return pack({
    '[Content_Types].xml': types([['/word/document.xml', 'wordprocessingml.document.main'], ['/word/styles.xml', 'wordprocessingml.styles'], ['/word/numbering.xml', 'wordprocessingml.numbering']]),
    '_rels/.rels': rels([['r1', 'officeDocument', 'word/document.xml']]),
    'word/_rels/document.xml.rels': rels([['r1', 'styles', 'styles.xml'], ['r2', 'numbering', 'numbering.xml'], ['r3', 'image', 'media/image1.png'], ['r8', 'hyperlink', 'https://example.com/spec?a=1&amp;b=2', true], ['r9', 'hyperlink', "javascript:parent.document.title='被攻击'", true]]),
    'word/media/image1.png': PNG,
    'word/styles.xml': '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style></w:styles>',
    'word/numbering.xml': '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>',
    'word/document.xml': `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${p(r('导入图纸时程序崩溃'), '<w:pStyle w:val="1"/>')}${p(r('打开 2 GB 以上的文件，约 10 秒后退出，内存 &lt; 16 GB 时必现。'))}${li('打开程序')}${li('导入港区.dwg')}${p(pic)}${link('r8', '接口说明')}${link('r9', '点我')}<w:tbl>${row('版本', '3.2.1')}${row('显卡', '集成显卡')}</w:tbl>${body}</w:body></w:document>`,
  });
}

export function xlsx(): Buffer {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', sheet = (rows: (string | number)[][]) => `<worksheet xmlns="${main}"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, k) => typeof v === 'number' ? `<c r="${'ABCDEFG'[k]}${i + 1}"><v>${v}</v></c>` : `<c r="${'ABCDEFG'[k]}${i + 1}" t="inlineStr"><is><t>${v}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`;
  return pack({
    '[Content_Types].xml': types([['/xl/workbook.xml', 'spreadsheetml.sheet.main'], ['/xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet'], ['/xl/worksheets/sheet2.xml', 'spreadsheetml.worksheet']]),
    '_rels/.rels': rels([['r1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/_rels/workbook.xml.rels': rels([['r1', 'worksheet', 'worksheets/sheet1.xml'], ['r2', 'worksheet', 'worksheets/sheet2.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${REL}"><sheets><sheet name="文件清单" sheetId="1" r:id="r1"/><sheet name="电脑配置" sheetId="2" r:id="r2"/></sheets></workbook>`,
    'xl/worksheets/sheet1.xml': sheet([['文件', '大小', '结果'], ['港区.dwg', 2.4, '崩溃'], ['园区.dwg', 0.8, '正常']]), 'xl/worksheets/sheet2.xml': sheet([['显卡', '集成显卡'], ['内存', '16 GB']]),
  });
}

/** 每个参数是一页。字体不内嵌，用国标字符映射，正好检查映射文件有没有带上；传空字符串就是没有文字的扫描页。 */
export function pdf(...pages: string[]): Buffer {
  const ucs2 = (s: string) => Buffer.from(s, 'utf16le').swap16().toString('hex'), objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type0/BaseFont/STSong-Light/Encoding/UniGB-UCS2-H/DescendantFonts[4 0 R]>>', '<</Type/Font/Subtype/CIDFontType0/BaseFont/STSong-Light/CIDSystemInfo<</Registry(Adobe)/Ordering(GB1)/Supplement 2>>/FontDescriptor 5 0 R/DW 1000>>', '<</Type/FontDescriptor/FontName/STSong-Light/Flags 6/FontBBox[-25 -254 1000 880]/ItalicAngle 0/Ascent 880/Descent -120/CapHeight 880/StemV 93>>'];
  pages.forEach((t, i) => { const s = t ? `BT /F1 18 Tf 72 700 Td <${ucs2(t)}> Tj ET` : ''; objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents ${7 + i * 2} 0 R>>`, `<</Length ${s.length}>>stream\n${s}\nendstream`); });
  let out = '%PDF-1.4\n'; const at = objs.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; }), start = out.length;
  return Buffer.from(`${out}xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`, 'latin1');
}
