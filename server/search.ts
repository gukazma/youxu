/** 进程内全文检索：中文按相邻两字切分，BM25 排序。启动时从数据库重建，写入后增量更新。 */
import { tr } from '../shared/i18n.ts';
import { all, get } from './db.ts';
import { sees } from './scope.ts';
import { can, parseList, type Actor } from './util.ts';

export type Kind = 'archive' | 'lesson' | 'doc' | 'asset' | 'project' | 'request' | 'task' | 'explore';
interface Entry { kind: Kind; id: number; title: string; body: string; len: number; terms: Map<string, number>; owner: number | null }
const entries = new Map<string, Entry>();
const postings = new Map<string, Set<string>>();
let totalLen = 0;

const STOP = new Set(['我们', '你们', '他们', '一个', '这个', '那个', '需要', '可以', '进行', '以及', '如果', '因为', '所以', '但是', '就是', '没有', '什么', '怎么', '哪些', '现在', '之前', '以前', '有没', '是否', '请问', '一下', '客户', 'we', 'you', 'they', 'our', 'your', 'is', 'are', 'was', 'were', 'be', 'do', 'did', 'does', 'have', 'has', 'had', 'can', 'of', 'to', 'in', 'on', 'at', 'it', 'an', 'or', 'if', 'what', 'where', 'who', 'how', 'when', 'which', 'the', 'and', 'for', 'with', 'that', 'this']);
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(/[a-z0-9]+(?:[._\-+#/][a-z0-9]+)*[+#]*|[\u3400-\u9fff]+/g)) {
    const w = m[0];
    if (/^[a-z0-9]/.test(w)) {
      out.push(w);
      const parts = w.split(/[._\-+#/]+/).filter(Boolean);
      if (parts.length > 1) out.push(...parts);
    } else if (w.length === 1) out.push(w);
    else for (let i = 0; i < w.length - 1; i++) out.push(w.slice(i, i + 2));
  }
  return out;
}

const LOADERS: Record<Kind, string> = {
  // 正文只进索引，不进 body：摘要和“问 AI”都只拿得到备注和文件名。
  archive: `SELECT a.id, a.title, a.note || ' ' || coalesce((SELECT group_concat(f.name, ' ') FROM files f WHERE f.entity='archive' AND f.entity_id=a.id AND f.hidden=0), '') AS body, a.tags || ' ' || coalesce(c.name,'') || ' ' || coalesce(a.doc_date,'') || ' ' || coalesce((SELECT group_concat(t.text, ' ') FROM archive_texts t JOIN files f ON f.id=t.file_id AND f.hidden=0 WHERE t.archive_id=a.id), '') AS extra, a.owner_id AS owner, a.hidden FROM archives a LEFT JOIN customers c ON c.id=a.customer_id`,
  // 技术备注不进索引，免得没有权限的人从搜索摘要里看到。
  lesson: tr('SELECT id, title, \'现象：\' || symptom || \' 办法：\' || fix || \' 原因：\' || cause AS body, signals || \' \' || fixed_version AS extra, owner_id AS owner, (hidden OR status<>\'ready\') AS hidden FROM lessons'),
  doc: `SELECT id, title, body, tags AS extra, author_id AS owner, hidden FROM docs`,
  asset: `SELECT id, name AS title, description || ' ' || build_notes AS body, location || ' ' || version_ref || ' ' || tags AS extra, owner_id AS owner, hidden FROM assets`,
  project: `SELECT p.id, p.name AS title, p.summary AS body, coalesce(c.name,'') AS extra, p.lead_id AS owner, 0 AS hidden FROM projects p LEFT JOIN customers c ON c.id=p.customer_id`,
  request: `SELECT r.id, r.title, r.detail || ' ' || r.raw || ' ' || r.decision_note AS body, coalesce(c.name,'') AS extra, r.submitter_id AS owner, 0 AS hidden FROM requests r LEFT JOIN customers c ON c.id=r.customer_id`,
  task: `SELECT id, title, detail || ' ' || result_note AS body, '' AS extra, assignee_id AS owner, 0 AS hidden FROM tasks`,
  explore: `SELECT e.id, e.title, e.summary || ' ' || coalesce((SELECT group_concat(p.title || ' ' || p.body, ' ') FROM explore_posts p WHERE p.explore_id=e.id AND p.hidden=0), '') AS body, e.tags AS extra, e.owner_id AS owner, e.hidden FROM explorations e`,
};
const ALIAS: Record<Kind, string> = { archive: 'a.id', lesson: 'id', doc: 'id', asset: 'id', project: 'p.id', request: 'r.id', task: 'id', explore: 'e.id' };

function drop(key: string): void {
  const e = entries.get(key);
  if (!e) return;
  for (const t of e.terms.keys()) { const s = postings.get(t); s?.delete(key); if (s && !s.size) postings.delete(t); }
  totalLen -= e.len;
  entries.delete(key);
}
function put(kind: Kind, r: { id: number; title: string; body: string; extra: string; owner: number | null; hidden: number }): void {
  const key = `${kind}:${r.id}`;
  drop(key);
  if (r.hidden) return;
  r = { ...r, body: r.body.replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ') };
  const terms = new Map<string, number>();
  const bodyT = tokenize(`${r.body} ${r.extra}`);
  for (const t of bodyT) terms.set(t, (terms.get(t) ?? 0) + 1);
  for (const t of tokenize(r.title)) terms.set(t, (terms.get(t) ?? 0) + 3);
  const len = bodyT.length + 12;
  entries.set(key, { kind, id: r.id, title: r.title, body: r.body, len, terms, owner: r.owner });
  totalLen += len;
  for (const t of terms.keys()) { let s = postings.get(t); if (!s) postings.set(t, (s = new Set())); s.add(key); }
}
export function indexEntity(kind: Kind, id: number): void {
  const r = get(`${LOADERS[kind]} WHERE ${ALIAS[kind]}=?`, id);
  if (r) put(kind, r); else drop(`${kind}:${id}`);
}
export function rebuildIndex(): number {
  entries.clear(); postings.clear(); totalLen = 0;
  for (const k of Object.keys(LOADERS) as Kind[]) for (const r of all(LOADERS[k])) put(k, r);
  return entries.size;
}

/** 需求、任务和项目的可见范围在 scope.ts；档案的由 archives.ts 判断，在那边登记进来，免得两个文件互相引用。 */
let archiveRule: (a: Actor, id: number) => boolean = () => false;
export const setArchiveRule = (fn: typeof archiveRule) => { archiveRule = fn; };
export function visible(a: Actor, kind: Kind, owner: number | null, id: number): boolean {
  if (kind === 'archive') return archiveRule(a, id);
  if (kind === 'doc') return can(a, 'kb.view');
  if (kind === 'asset') return can(a, 'asset.view');
  if (kind === 'request' || kind === 'task' || kind === 'project') return sees(a, kind, id);
  return true;
}

export interface Hit { kind: Kind; id: number; title: string; snippet: string; score: number; meta: string }
/** strict：用户在搜索框里输入，要求大部分词都命中；否则用于“找相似”，只看总分。 */
export function search(a: Actor, query: string, opt: { kinds?: Kind[]; limit?: number; strict?: boolean; exclude?: string; cut?: number } = {}): Hit[] {
  let terms = [...new Set(tokenize(query))];
  const useful = terms.filter((t) => !STOP.has(t));
  if (useful.length) terms = useful;
  if (terms.length === 1 && /^[\u3400-\u9fff]$/.test(terms[0])) { const c = terms[0]; terms = [...postings.keys()].filter((t) => t.includes(c)).slice(0, 200); }
  if (!terms.length) return [];
  const N = entries.size, avg = totalLen / Math.max(1, N);
  const scores = new Map<string, { s: number; n: number }>();
  for (const t of terms) {
    const list = postings.get(t);
    if (!list) continue;
    const idf = Math.log(1 + (N - list.size + 0.5) / (list.size + 0.5));
    for (const key of list) {
      const e = entries.get(key)!;
      const tf = e.terms.get(t)!;
      const cur = scores.get(key) ?? { s: 0, n: 0 };
      cur.s += (idf * (tf * 2.2)) / (tf + 1.2 * (0.25 + (0.75 * e.len) / avg));
      cur.n++;
      scores.set(key, cur);
    }
  }
  const single = /^[\u3400-\u9fff]$/.test(query.trim());
  const minCover = single ? 0 : opt.strict ? 0.6 : 0;
  const minTerms = opt.strict || terms.length <= 8 ? 1 : 2;
  let hits = [...scores.entries()]
    .filter(([k, v]) => k !== opt.exclude && v.n >= minTerms && v.n / terms.length >= minCover)
    .map(([k, v]) => ({ e: entries.get(k)!, s: v.s }))
    .filter(({ e }) => (!opt.kinds || opt.kinds.includes(e.kind)) && visible(a, e.kind, e.owner, e.id))
    .sort((x, y) => y.s - x.s);
  if (!opt.strict && hits.length) { const top = hits[0].s; hits = hits.filter((h) => h.s >= top * (opt.cut ?? 0.3)); }
  return hits.slice(0, opt.limit ?? 20).map(({ e, s }) => ({ kind: e.kind, id: e.id, title: e.title, score: s, snippet: snippet(e.body, terms, 120), meta: metaOf(a, e.kind, e.id) }));
}
const projectOf = (a: Actor, table: 'docs' | 'tasks', id: number): string => { const x = get<{ project_id: number | null; project_name: string | null }>(`SELECT x.project_id, p.name AS project_name FROM ${table} x LEFT JOIN projects p ON p.id=x.project_id WHERE x.id=?`, id); return x?.project_id && sees(a, 'project', x.project_id) ? x.project_name ?? '' : ''; };
function metaOf(a: Actor, kind: Kind, id: number): string {
  if (kind === 'explore') return get<{ m: string }>(`SELECT u.name m FROM explorations e JOIN users u ON u.id=e.owner_id WHERE e.id=?`, id)?.m ?? '';
  if (kind === 'archive') return get<{ m: string }>(`SELECT coalesce(c.name,'') m FROM archives a LEFT JOIN customers c ON c.id=a.customer_id WHERE a.id=?`, id)?.m ?? '';
  if (kind === 'lesson') { const n = get<{ n: number }>('SELECT count(*) n FROM lesson_uses WHERE lesson_id=? AND ok=1', id)!.n; return n ? tr('帮上 {0} 次', n) : ''; }
  if (kind === 'doc') return projectOf(a, 'docs', id);
  if (kind === 'asset') return get<{ m: string }>(`SELECT a.location m FROM assets a WHERE a.id=?`, id)?.m ?? '';
  if (kind === 'project') return get<{ m: string }>(`SELECT coalesce(c.name,'') m FROM projects p LEFT JOIN customers c ON c.id=p.customer_id WHERE p.id=?`, id)?.m ?? '';
  if (kind === 'request') return get<{ m: string }>(`SELECT coalesce(c.name,'') m FROM requests p LEFT JOIN customers c ON c.id=p.customer_id WHERE p.id=?`, id)?.m ?? '';
  return projectOf(a, 'tasks', id);
}

/** 取命中词最密集的一段原文。 */
export function snippet(body: string, terms: string[], size: number): string {
  const text = body.replace(/\s+/g, ' ').replace(/[#*`>|]/g, '').trim();
  if (text.length <= size) return text;
  const low = text.toLowerCase();
  const pos: number[] = [];
  for (const t of terms.slice(0, 60)) for (let i = low.indexOf(t), c = 0; i >= 0 && c < 20; i = low.indexOf(t, i + 1), c++) pos.push(i);
  pos.sort((x, y) => x - y);
  let best = 0, bestN = -1;
  for (let i = 0, j = 0; i < pos.length; i++) { while (pos[i] - pos[j] > size) j++; if (i - j > bestN) { bestN = i - j; best = pos[j]; } }
  const start = Math.max(0, best - Math.floor(size / 8));
  return (start > 0 ? '…' : '') + text.slice(start, start + size) + (start + size < text.length ? '…' : '');
}
export function passage(kind: Kind, id: number, query: string, size: number): string {
  const e = entries.get(`${kind}:${id}`);
  return e ? snippet(e.body, [...new Set(tokenize(query))], size) : '';
}
export const parseTags = parseList;
