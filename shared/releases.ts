/** 软件版本：网页和服务端共用的类型、说法和查询规则。 */
import { tr, UI } from './i18n.ts';
export type Brand = 'clearsky' | 'nimbus';
export type Tier = 'stable' | 'beta' | 'alpha';
export type Lang = 'zh' | 'en';
export interface Change { type: string; text: string }
export interface Rel {
  /** 安装包的构建时间，14 位。同一个安装包从内测转公测、转稳定时会换名字，构建号不变，所以按它认版本。 */
  build: string; tier: Tier; name: string; codename: string; semver: string; date: string; aka: string[]; editions: string[]; online: boolean; changes: Change[];
}
export interface Product { family: string; name: string; releases: Rel[] }
export interface ReleaseView { brand: Brand; lang: Lang; synced_at: string | null; error: string; public: boolean; products: Product[] }

export const BRANDS: Record<Brand, { path: string; label: string; lang: Lang; title: string; launcher: string }> = {
  clearsky: { path: 'clearsky', label: tr('晴空'), lang: UI, title: tr('晴空软件 版本与更新'), launcher: tr('晴空启动器') },
  nimbus: { path: 'nimbus', label: 'Nimbus', lang: 'en', title: 'Nimbus Release Notes', launcher: 'Nimbus Hub' },
};
export const brandOfPath = (p: string): Brand | null => (Object.keys(BRANDS) as Brand[]).find((b) => BRANDS[b].path === p) ?? null;

export const TIERS: Record<Tier, Record<Lang, string>> = { stable: { zh: '稳定版', en: 'Stable' }, beta: { zh: '公测版', en: 'Beta' }, alpha: { zh: '内测版', en: 'Alpha' } };
export const RANK: Record<Tier, number> = { alpha: 0, beta: 1, stable: 2 };
export const CHANGE_TYPES: Record<string, Record<Lang, string>> = {
  feature: { zh: '新功能', en: 'New' }, improvement: { zh: '改进', en: 'Improved' }, performance: { zh: '性能', en: 'Performance' },
  fix: { zh: '修复', en: 'Fixed' }, upgrade: { zh: '升级须知', en: 'Before you upgrade' }, 'known-issue': { zh: '已知问题', en: 'Known issues' },
};
export const groupChanges = (list: Change[]): [string, string[]][] => Object.keys(CHANGE_TYPES).map((t): [string, string[]] => [t, list.filter((c) => c.type === t).map((c) => c.text)]).filter(([, l]) => l.length);

/** 逐段比数字，3.4.10 比 3.4.9 新。有一边不是版本号就返回 null。 */
export function compareVersion(a: string, b: string): number | null {
  if (!/^\d+(\.\d+)+$/.test(a) || !/^\d+(\.\d+)+$/.test(b)) return null;
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return Math.sign(d); }
  return 0;
}
/** 现在能装到的最新一版：先看稳定版，没有稳定版再看公测版。撤下来的不算。 */
export function latestOf(releases: Rel[], tier?: Tier): Rel | null {
  const on = releases.filter((r) => r.online && (tier ? r.tier === tier : r.tier !== 'alpha'));
  return tier ? on[0] ?? null : on.find((r) => r.tier === 'stable') ?? on[0] ?? null;
}
/** 不在清单里、却比清单里最新的还新，就是发出去又撤下的。 */
export const withdrawn = (releases: Rel[], r: Rel): boolean => !r.online && !releases.some((x) => x.online && x.tier === r.tier && x.build > r.build);

export const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, '');
/** 名字后面紧跟着数字就不算，免得“初芽 112”对上“初芽 1125”。 */
const mentions = (q: string, name: string): boolean => { const n = squash(name); if (n.length < 2) return false; for (let i = q.indexOf(n); i >= 0; i = q.indexOf(n, i + 1)) if (!/\d/.test(q[i + n.length] ?? '')) return true; return false; };
const tokens = (name: string) => name.match(/\p{Script=Han}+|[A-Za-z][A-Za-z\d]*/gu) ?? [];

export type Verdict =
  | { state: 'latest' | 'old' | 'withdrawn'; product: Product; hit: Rel; latest: Rel | null; missed: Rel[]; beta: Rel | null }
  | { state: 'older' | 'newer'; product: Product; version: string; latest: Rel }
  | { state: 'alpha' | 'none' };

/** 客户报来的版本可能是名字、编号、构建号，甚至安装包文件名，都要认得出来。 */
export function lookup(products: Product[], input: string, current?: string): Verdict {
  const q = squash(input), raw = input.trim();
  const said = (p: Product) => tokens(p.name).filter((t) => q.includes(t.toLowerCase())).length;
  // 同一个名字会用在好几个产品上：先看有没有提到产品名，再看页面上正选着哪个。
  const order = products.map((p, i) => ({ p, i, n: said(p) })).sort((a, b) => b.n - a.n || Number(b.p.family === current) - Number(a.p.family === current) || a.i - b.i).map((x) => x.p);
  const stamp = raw.match(/(?<!\d)20\d{12}(?!\d)/)?.[0], day = raw.match(/(?<!\d)20\d{6}(?!\d)/)?.[0], num = raw.match(/(?<![\d.])\d+(?:\.\d+){2,3}(?![\d])/)?.[0], serial = raw.match(/^\D*(\d{3,5})\D*$/)?.[1];
  const tests: ((r: Rel) => boolean)[] = [];
  if (stamp) tests.push((r) => r.build === stamp);
  if (num) tests.push((r) => !!r.semver && (r.semver === num || num.startsWith(`${r.semver}.`)));
  if (q) tests.push((r) => [r.codename, ...r.aka].some((n) => mentions(q, n)));
  if (serial) tests.push((r) => [r.codename, ...r.aka].some((n) => n.match(/(\d{3,5})$/)?.[1] === serial));
  if (day && !num) tests.push((r) => r.build.startsWith(day));
  for (const t of tests) for (const p of order) {
    const hit = p.releases.find((r) => t(r) && r.online) ?? p.releases.find(t);
    if (hit) return judge(p, hit);
  }
  // 没有这一版的记录，就按编号比新旧。前两段相同才能认定是这个产品；只有第一段相同时，要提到了产品名或正选着它才算。
  if (num) for (const same of [2, 1]) for (const p of order) {
    const latest = latestOf(p.releases), d = latest && compareVersion(num, latest.semver), head = (v: string) => v.split('.').slice(0, same).join('.');
    if (latest && d && head(num) === head(latest.semver) && (same === 2 || said(p) || p.family === current)) return { state: d < 0 ? 'older' : 'newer', product: p, version: num, latest };
  }
  return { state: /初芽|新苗|内测|sprout|alpha/i.test(raw) ? 'alpha' : 'none' };
}
function judge(product: Product, hit: Rel): Verdict {
  const all = product.releases, missed = all.filter((r) => r.online && r.build > hit.build && RANK[r.tier] >= RANK[hit.tier]);
  const latest = missed[0] ?? latestOf(all, hit.tier) ?? latestOf(all), beta = hit.tier === 'stable' ? all.find((r) => r.online && r.tier === 'beta' && r.build > hit.build) ?? null : null;
  return { state: missed.length ? 'old' : withdrawn(all, hit) ? 'withdrawn' : 'latest', product, hit, latest, missed, beta };
}

export const label = (r: Pick<Rel, 'codename' | 'semver' | 'build'>, lang: Lang): string => (r.codename && r.semver ? (lang === 'zh' ? tr('{0}（{1}）', r.codename, r.semver) : `${r.codename} (${r.semver})`) : r.codename || r.semver || r.build);
/** 全角括号后面不用再空一格。 */
export const tidy = (text: string): string => text.replaceAll('） ', tr('）'));
/** 发给客户或发到群里的一段话。微信里不认排版标记，只用纯文字。 */
export function message(names: string[], r: Rel, lang: Lang, o: { link?: string; launcher: string; max?: number }): string {
  const zh = lang === 'zh', head = zh ? tidy(tr('{0} {1} {2} 已发布', names.join(tr('、')), TIERS[r.tier].zh, label(r, lang))) : `${names.join(', ')} ${TIERS[r.tier].en} ${label(r, lang)} is now available`;
  const tail = [o.link && (zh ? tr('完整说明：{0}', o.link) : `Full release notes: ${o.link}`), zh ? tr('在{0}里可以直接更新。', o.launcher) : `Update from ${o.launcher}.`].filter(Boolean).join('\n');
  const size = (s: string) => new TextEncoder().encode(s).length, max = o.max ?? Infinity;
  const lines: string[] = [];
  let left = r.changes.length;
  outer: for (const [type, list] of groupChanges(r.changes)) {
    lines.push('', CHANGE_TYPES[type][lang]);
    for (const c of list) {
      const next = `· ${c}`;
      if (size([head, r.date, ...lines, next, '', tail].join('\n')) + 60 > max) { if (lines.at(-1) === CHANGE_TYPES[type][lang]) lines.splice(-2); lines.push('', zh ? tr('还有 {0} 条', left) : `${left} more`); break outer; }
      lines.push(next); left--;
    }
  }
  return [head, r.date, ...lines, '', tail].join('\n');
}
