/**
 * 公司文档归档：标书、合同、资质、图片等，按可见范围给人看。
 * 全文检索只在本机做；AI 只帮忙把问题变成检索词，看不到档案的标题、清单和内容。
 */
import { tr } from '../shared/i18n.ts';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { z } from 'zod';
import { aiFor, aiReady, json } from './ai.ts';
import { rolesOf } from './auth.ts';
import { maskProject } from './scope.ts';
import { all, get, insert, run, tx, update } from './db.ts';
import { claimFiles, filesOf, storedPath, type FileRow } from './media.ts';
import { textOf } from './read.ts';
import { customerId } from './requests.ts';
import { indexEntity, search, setArchiveRule, snippet, tokenize } from './search.ts';
import { can, fail, logEvent, notify, now, parseList, today, type Actor } from './util.ts';
import { ARCHIVE_KINDS } from '../shared/archives.ts';

export const ArchiveShape = {
  title: z.string().max(200), category: z.enum(Object.keys(ARCHIVE_KINDS) as [string, ...string[]]), note: z.string().max(20_000), tags: z.array(z.string().max(30)).max(20), customer: z.string().max(100).nullable(),
  project_id: z.number().int().positive().nullable(), doc_date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]).nullable(), scope: z.enum(['all', 'roles', 'people', 'me']), scope_ids: z.array(z.number().int()).max(300),
};
export type ArchiveInput = z.infer<z.ZodObject<typeof ArchiveShape>>;
interface Row { id: number; title: string; category: string; note: string; tags: string; customer_id: number | null; customer_name: string | null; project_id: number | null; project_name: string | null; doc_date: string | null; scope: 'all' | 'roles' | 'people' | 'me'; scope_ids: string; owner_id: number; owner_name: string; hidden: number; created_at: string; updated_at: string; file_count: number; cover: number | null }
const SELECT = `SELECT a.*, c.name AS customer_name, p.name AS project_name, u.name AS owner_name, (SELECT count(*) FROM files f WHERE f.entity='archive' AND f.entity_id=a.id AND f.hidden=0) AS file_count,
  (SELECT f.id FROM files f WHERE f.entity='archive' AND f.entity_id=a.id AND f.hidden=0 AND f.mime LIKE 'image/%' ORDER BY f.id LIMIT 1) AS cover
  FROM archives a LEFT JOIN customers c ON c.id=a.customer_id LEFT JOIN projects p ON p.id=a.project_id LEFT JOIN users u ON u.id=a.owner_id`;

/** 存的人、范围里的人和管理员能看。每一处入口（列表、搜索、附件、编程工具）都走这里。 */
export function visible(a: Actor, r: Pick<Row, 'owner_id' | 'scope' | 'scope_ids' | 'hidden'>): boolean {
  if (can(a, 'admin')) return true;
  if (r.hidden) return false;
  if (r.owner_id === a.id || r.scope === 'all') return true;
  const ids: number[] = parseList(r.scope_ids);
  return r.scope === 'people' ? ids.includes(a.id) : r.scope === 'roles' ? rolesOf(a.id).some((x) => ids.includes(x.id)) : false;
}
export const visibleId = (a: Actor, id: number): boolean => { const r = get<Row>('SELECT owner_id, scope, scope_ids, hidden FROM archives WHERE id=?', id); return !!r && visible(a, r); };
setArchiveRule(visibleId);
const mine = (a: Actor, r: Row) => r.owner_id === a.id || can(a, 'admin');
const row = (a: Actor, id: number): Row => { const r = get<Row>(`${SELECT} WHERE a.id=?`, id); return r && visible(a, r) ? r : fail(404, tr('没有这份档案，或者没有给你看的权限。')); };
const show = (a: Actor, r: Row) => ({ ...maskProject(a, [r])[0], tags: parseList(r.tags) as string[], scope_ids: parseList(r.scope_ids) as number[], mine: mine(a, r) });

export const list = (a: Actor, trash = false) => all<Row>(`${SELECT} WHERE a.hidden=? ORDER BY a.updated_at DESC, a.id DESC`, trash).filter((r) => visible(a, r)).map((r) => { const { scope_ids: _s, note: _n, ...x } = show(a, r); return x; });
export function detail(a: Actor, id: number, write = false) {
  const r = row(a, id);
  if (write && !mine(a, r)) fail(403, tr('只有存这份档案的人和管理员能改。'));
  return { ...show(a, r), files: filesOf('archive', id) };
}
function clean(i: Partial<ArchiveInput>) {
  if (i.title !== undefined && !i.title.trim()) fail(400, tr('写个名字。'));
  const known = i.scope === 'roles' ? 'roles' : i.scope === 'people' ? 'users' : null, ids = known ? [...new Set(i.scope_ids ?? [])].filter((x) => get(`SELECT 1 FROM ${known} WHERE id=?`, x)) : [];
  if (known && !ids.length) fail(400, i.scope === 'roles' ? tr('选一下给哪些角色看。') : tr('选一下给谁看。'));
  const { customer, scope_ids: _s, tags, ...x } = i;
  return { ...x, title: i.title?.trim(), doc_date: i.doc_date === '' ? null : i.doc_date, ...(customer !== undefined ? { customer_id: customerId(customer) } : {}), ...(tags ? { tags: JSON.stringify(tags) } : {}), ...(i.scope ? { scope_ids: JSON.stringify(ids) } : {}) };
}
export function save(a: Actor, id: number | null, i: Partial<ArchiveInput>, fileIds: number[] = []): number {
  const old = id ? row(a, id) : null;
  if (old && !mine(a, old)) fail(403, tr('只有存这份档案的人和管理员能改。'));
  if (!old && !i.title?.trim()) fail(400, tr('写个名字。'));
  if (!old && !fileIds.length) fail(400, tr('至少放一个文件。'));
  id = tx(() => {
    const v = clean(i);
    if (old) update('archives', old.id, { ...v, updated_at: now() }); else id = insert('archives', { category: 'other', scope: 'all', ...v, owner_id: a.id, created_at: now(), updated_at: now() });
    claimFiles(a, 'archive', id!, fileIds);
    if (!old && !get(`SELECT 1 FROM files WHERE entity='archive' AND entity_id=?`, id)) fail(400, tr('文件没有传上来，请重新选一次。'));
    const told = old ? i.scope && (i.scope !== old.scope || JSON.stringify(parseList(old.scope_ids)) !== v.scope_ids) : true;
    logEvent(a, 'archive', id!, old ? 'update' : 'create', `${old ? tr('修改了') : tr('归档了')} ${i.title?.trim() || old!.title}`);
    if (told && i.scope === 'people') notify(parseList(v.scope_ids ?? '[]'), tr('{0} 给你看一份档案：{1}', a.name, i.title?.trim() || old!.title), `/archive/${id}`, a.id);
    indexEntity('archive', id!);
    return id!;
  });
  void readTexts(id);
  return id;
}
export function hide(a: Actor, id: number, hidden: boolean): void {
  const r = row(a, id);
  if (!mine(a, r) || (!hidden && !can(a, 'admin'))) fail(403, hidden ? tr('只有存这份档案的人和管理员能删。') : tr('只有管理员能恢复。'));
  update('archives', id, { hidden, updated_at: now() }); indexEntity('archive', id);
  logEvent(a, 'archive', id, hidden ? 'hide' : 'restore', tr('{0}档案 {1}', hidden ? tr('删除了') : tr('恢复了'), r.title));
}

/* ---------- 取文字，供全文检索 ---------- */
const TEXT = 80_000;
let tail: Promise<unknown> = Promise.resolve();
const hashOf = (file: string) => new Promise<string>((ok, no) => { const h = createHash('sha256'); createReadStream(file).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no); });
/** 一个一个来，服务器内存小。取不出文字的（扫描件、图片）也记一笔，不反复试。 */
export function readTexts(id?: number): Promise<unknown> {
  tail = tail.then(async () => {
    for (const f of all<FileRow>(`SELECT f.* FROM files f LEFT JOIN archive_texts t ON t.file_id=f.id WHERE f.entity='archive' AND f.hidden=0 AND t.file_id IS NULL ${id ? 'AND f.entity_id=?' : ''} ORDER BY f.id LIMIT 200`, ...(id ? [id] : []))) {
      let text = '', hash = '';
      try { hash = await hashOf(storedPath(f.stored)); text = (await textOf(f)).replace(/\s+/g, ' ').trim().slice(0, TEXT); } catch (e) { console.error(tr('[archive] 取不出文字'), f.id, (e as Error).message); }
      run('INSERT OR IGNORE INTO archive_texts (file_id, archive_id, hash, text) VALUES (?,?,?,?)', f.id, f.entity_id, hash, text);
      if (text) indexEntity('archive', f.entity_id);
    }
  }).catch((e) => console.error('[archive]', e));
  return tail;
}
/** 同样的文件是不是已经存过。只提示他看得到的那些。 */
export function same(a: Actor, id: number) {
  return all<{ id: number; title: string }>(`SELECT DISTINCT a.id, a.title FROM archive_texts t JOIN archive_texts m ON m.hash=t.hash AND m.hash<>'' AND m.archive_id=? JOIN archives a ON a.id=t.archive_id WHERE t.archive_id<>? AND a.hidden=0`, id, id).filter((x) => visibleId(a, x.id));
}

/* ---------- 找 ---------- */
const Wish = z.object({
  words: z.array(z.string()).describe(tr('用来检索文件名和正文的词，包括同义词和可能的写法，最多 10 个。不要加“文件”“资料”这类空词')),
  category: z.enum(['', ...Object.keys(ARCHIVE_KINDS)] as [string, ...string[]]).describe(tr('明确在找哪一类就选，拿不准留空')),
  year: z.string().describe(tr('提到了年份就写四位数字，“去年”要换算；没提到留空')),
});
export interface Found { id: number; title: string; category: string; customer_name: string | null; project_name: string | null; doc_date: string | null; owner_name: string; file_count: number; cover: number | null; updated_at: string; where: string }
/** 说一句话找文件。发给 AI 的只有这句话本身。 */
export async function find(a: Actor, q: string, smart: boolean): Promise<{ words: string[]; hits: Found[] }> {
  let wish: z.infer<typeof Wish> | null = null;
  if (smart && aiReady() && can(a, 'ai.use')) try { wish = await json(aiFor(a), Wish, { system: tr('把用户找文件的话变成检索条件。只输出条件，不回答问题。'), prompt: tr('今天是 {0}。\n档案分类：{1}\n用户说：{2}', today(), Object.entries(ARCHIVE_KINDS).map(([k, v]) => `${k}=${v}`).join(tr('，')), q) }); } catch (e) { console.error(tr('[archive] AI 没帮上忙，按原话搜'), (e as Error).message); }
  const words = [...new Set([...(wish?.words ?? []).map((w) => w.trim()).filter(Boolean).slice(0, 10)])], score = new Map<number, number>();
  const add = (text: string, w: number) => { for (const h of search(a, text, { kinds: ['archive'], limit: 40, cut: 0.2 })) score.set(h.id, (score.get(h.id) ?? 0) + h.score * w); };
  add(q, 1); for (const w of words) add(w, 0.8);
  const terms = [...new Set(tokenize([q, ...words].join(' ')))];
  const hits = [...score].map(([id, s]) => { const r = get<Row>(`${SELECT} WHERE a.id=?`, id)!; return { r, s: s * (wish?.category && wish.category === r.category ? 1.6 : 1) * (wish?.year && (r.doc_date ?? r.created_at).startsWith(wish.year) ? 1.4 : 1) }; }).filter(({ r }) => visible(a, r) && !r.hidden).sort((x, y) => y.s - x.s).slice(0, 20);
  return { words, hits: hits.map(({ r }) => ({ id: r.id, title: r.title, category: r.category, customer_name: r.customer_name, project_name: maskProject(a, [r])[0].project_name, doc_date: r.doc_date, owner_name: r.owner_name, file_count: r.file_count, cover: r.cover, updated_at: r.updated_at, where: place(r.id, terms) })) };
}
/** 告诉他在哪个文件的哪一句里找到的。 */
function place(id: number, terms: string[]): string {
  let best = { n: 0, text: '' };
  for (const t of all<{ name: string; text: string }>(`SELECT f.name, t.text FROM archive_texts t JOIN files f ON f.id=t.file_id WHERE t.archive_id=? AND f.hidden=0`, id)) {
    const low = `${t.name} ${t.text}`.toLowerCase(), n = terms.filter((x) => low.includes(x)).length;
    if (n > best.n) best = { n, text: t.text ? tr('{0}：{1}', t.name, snippet(t.text, terms, 110)) : t.name };
  }
  return best.text;
}
