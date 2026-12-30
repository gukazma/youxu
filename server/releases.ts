/**
 * 软件版本：从启动器的线上清单读，存档，对外展示，有新版时通知。
 * 版本号和更新说明只认清单里的，这里不能改，免得和启动器、软件里看到的不一样。
 * 清单只留最近几版，这里读到过的都留着。
 */
import { tr, UI } from '../shared/i18n.ts';
import { createHash } from 'node:crypto';
import { all, get, insert, run, setSetting, setting, tx, update } from './db.ts';
import { seal, unseal } from './secret.ts';
import { AppError, fail, logEvent, notify, now, parseList, type Actor } from './util.ts';
import { BRANDS, CHANGE_TYPES, RANK, TIERS, label, latestOf, message, type Brand, type Lang, type Product, type Rel, type ReleaseView, type Tier } from '../shared/releases.ts';

const SOURCES: Record<Brand, string> = {
  clearsky: process.env.PM_MANIFEST_CLEARSKY ?? '',
  nimbus: process.env.PM_MANIFEST_NIMBUS ?? '',
};
export const BRAND_KEYS = Object.keys(BRANDS) as Brand[];
/** 主产品排最前，其余按客户用得多少排。没列出来的排最后。 */
const ORDER = ['master', 'viewer', 'editor', 'toolbox', 'storage'];
const rankOf = (family: string) => { const k = family === 'nimbus' ? 'master' : family.replace(/^nimbus/, ''), i = ORDER.indexOf(k); return i < 0 ? ORDER.length : i; };

/* ---------- 读清单 ---------- */
interface Text { type: string; zh: string; en: string }
interface Stage { tier: Tier; ts: string; codename: string; codename_en: string; semver: string; online: boolean; changes: Text[] }
interface Found { family: string; name: string; build: string; editions: string[]; stages: Stage[] }
const CHANNEL: Record<string, Tier> = { release: 'stable', beta: 'beta', dev: 'beta', test: 'alpha' };
const s = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function parseManifest(json: any): Found[] {
  const out = new Map<string, Found>();
  for (const p of Array.isArray(json?.products) ? json.products : []) {
    const id = s(p?.id), family = id.replace(/-(std|ult|pro)$/i, ''), edition = id.slice(family.length + 1).toUpperCase();
    // 清单里的产品名带着编号和档位，去掉后同一个产品只列一次。
    const name = s(p?.name).replace(/(\s+V\d+(\.\d+)*)?(\s+(STD|ULT|PRO))?$/i, '');
    if (!family || !name) continue;
    for (const v of Array.isArray(p.versions) ? p.versions : []) {
      const ts = s(v?.version), tier = CHANNEL[s(v?.channel)];
      if (!/^\d{14}$/.test(ts) || !tier) continue;
      const build = s(v.url, 1000).match(/(?<!\d)20\d{12}(?!\d)/)?.[0] ?? ts, key = `${family}|${build}`;
      let f = out.get(key);
      if (!f) out.set(key, f = { family, name, build, editions: [], stages: [] });
      if (edition && !f.editions.includes(edition)) f.editions.push(edition);
      const changes = (Array.isArray(v.changes) ? v.changes : []).map((c: any) => ({ type: s(c?.type), zh: s(c?.zh, 2000), en: s(c?.en, 2000) })).filter((c: Text) => c.type in CHANGE_TYPES && (c.zh || c.en));
      const stage: Stage = { tier, ts, codename: s(v.codename), codename_en: s(v.codenameEn), semver: s(v.semver) || (s(v.notes, 1000).match(/v(\d+(?:\.\d+)+)/i)?.[1] ?? ''), online: true, changes };
      const old = f.stages.find((x) => x.tier === tier);
      if (!old) f.stages.push(stage); else if (ts < old.ts) old.ts = ts;
    }
  }
  return [...out.values()];
}

/* ---------- 存档 ---------- */
interface Row { id: number; brand: Brand; family: string; name: string; build: string; editions: string; stages: string }
/** 解析规则变了就加 1，让下次同步不管清单有没有变都重读一遍。 */
const PARSER = 1;
interface State { parser?: number; etag?: string; ok_at?: string; error?: string; pending?: string[] }
const stateOf = (b: Brand) => setting<State>(`releases_${b}`, {});
const save = (b: Brand, st: State) => setSetting(`releases_${b}`, st);
const rows = (b: Brand) => all<Row>('SELECT * FROM releases WHERE brand=? ORDER BY build DESC', b);
const parsed = (r: Row): Stage[] => parseList(r.stages);

/** 返回这次新出现的公测版和稳定版。 */
function store(brand: Brand, found: Found[]): string[] {
  const fresh: string[] = [], had = new Map(rows(brand).map((r) => [`${r.family}|${r.build}`, r])), first = !had.size;
  for (const f of found) {
    const key = `${f.family}|${f.build}`, old = had.get(key);
    had.delete(key);
    const before = old ? parsed(old) : [];
    const stages = [...f.stages.map((x) => ({ ...x, ts: before.find((o) => o.tier === x.tier)?.ts ?? x.ts })), ...before.filter((o) => !f.stages.some((x) => x.tier === o.tier)).map((o) => ({ ...o, online: false }))];
    const row = { name: f.name, editions: JSON.stringify(f.editions), stages: JSON.stringify(stages) };
    if (!old) insert('releases', { brand, family: f.family, build: f.build, ...row, first_seen_at: now() });
    else if (old.stages !== row.stages || old.name !== row.name || old.editions !== row.editions) update('releases', old.id, row);
    if (!first) for (const x of f.stages) if (x.tier !== 'alpha' && !before.some((o) => o.tier === x.tier)) fresh.push(`${key}|${x.tier}`);
  }
  for (const r of had.values()) { const st = parsed(r); if (st.some((x) => x.online)) update('releases', r.id, { stages: JSON.stringify(st.map((x) => ({ ...x, online: false }))) }); }
  return fresh;
}

/** 每次核对完清单后要接着做的事，由 shipping.ts 登记，免得两个文件互相引用。 */
let onSynced: (brand: Brand, fresh: string[]) => void = () => {};
export const setOnSynced = (fn: typeof onSynced) => { onSynced = fn; };
const running = new Map<Brand, Promise<void>>();
/** 同步一个品牌。清单没变时服务器只回一个 304，几乎不花流量。 */
export function syncBrand(brand: Brand): Promise<void> {
  let p = running.get(brand);
  if (!p) { p = doSync(brand).finally(() => running.delete(brand)); running.set(brand, p); }
  return p;
}
async function doSync(brand: Brand): Promise<void> {
  const url = SOURCES[brand], st = stateOf(brand), etag = st.parser === PARSER ? st.etag : undefined;
  if (!url) return;
  let found: Found[] | null = null, tag = etag;
  try {
    const r = await fetch(url, { headers: etag ? { 'if-none-match': etag } : {}, signal: AbortSignal.timeout(60_000) });
    if (r.status !== 304) {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      found = parseManifest(await r.json()); tag = r.headers.get('etag') ?? undefined;
      // 清单读成空的，多半是对方正在更新或出了错，不能当成“全部撤下”。
      if (!found.length) throw new Error(tr('清单里没有版本'));
    }
  } catch (e) {
    save(brand, { ...stateOf(brand), error: `${now()} ${(e as Error).message}`.slice(0, 300) });
    throw e;
  }
  let fresh: string[] = [];
  tx(() => {
    fresh = found ? store(brand, found) : []; const cur = stateOf(brand), pending = [...new Set([...(cur.pending ?? []), ...fresh])];
    // 一次发版的十来个产品是几分钟内陆续上架的，等一轮没有新的了再通知，免得连发好几条。
    const ready = !fresh.length && pending.length > 0;
    save(brand, { parser: PARSER, etag: tag, ok_at: now(), error: '', pending: ready ? [] : pending });
    if (ready) announce(brand, pending);
  });
  try { onSynced(brand, fresh); } catch (e) { console.error(tr('待发版的任务没处理成'), e); }
}
/** 定时任务用：一个品牌读不到，不影响另一个。 */
export async function syncAll(): Promise<void> {
  for (const r of await Promise.allSettled(BRAND_KEYS.map(syncBrand))) if (r.status === 'rejected') console.error(tr('同步版本清单失败'), r.reason?.message);
  await sendPushes();
}

/* ---------- 给人看 ---------- */
const dateOf = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
export const isPublic = (b: Brand): boolean => setting<Partial<Record<Brand, boolean>>>('releases_public', {})[b] === true;
export const publicLink = (b: Brand): string => { const site = setting('site_url', ''); return site && isPublic(b) ? `${site}/v/${BRANDS[b].path}` : ''; };

/** 缺英文时不拿中文顶替，宁可不显示。 */
export function view(brand: Brand, o: { lang?: Lang; alpha?: boolean } = {}): ReleaseView {
  const lang = o.lang ?? BRANDS[brand].lang, products = new Map<string, Product>(), st = stateOf(brand);
  for (const r of rows(brand)) {
    const every = parsed(r), list = every.filter((x) => o.alpha || x.tier !== 'alpha').sort((a, b) => Number(b.online) - Number(a.online) || RANK[b.tier] - RANK[a.tier]), top = list[0];
    if (!top) continue;
    // Nimbus 的软件和启动器里只有英文名，站内看中文对照时也用英文名，跟客户说的对得上。中文名只当别名，方便查。
    const names = (x: Stage) => (lang === 'zh' ? [x.codename, x.codename_en] : [x.codename_en]).filter(Boolean), codename = brand === 'nimbus' || lang === 'en' ? top.codename_en : top.codename || top.codename_en;
    const rel: Rel = {
      build: r.build, tier: top.tier, codename, semver: top.semver, name: codename || top.semver || r.build, date: dateOf(top.ts), editions: parseList(r.editions), online: top.online,
      aka: [...new Set(every.flatMap(names))].filter((n) => n !== codename), changes: top.changes.map((c) => ({ type: c.type, text: c[lang] })).filter((c) => c.text),
    };
    const p = products.get(r.family);
    if (p) p.releases.push(rel); else products.set(r.family, { family: r.family, name: r.name, releases: [rel] });
  }
  return { brand, lang, synced_at: st.ok_at ?? null, error: st.error ?? '', public: isPublic(brand), products: [...products.values()].sort((a, b) => rankOf(a.family) - rankOf(b.family) || a.name.localeCompare(b.name)) };
}
/** 工作台上的小卡片：两个品牌的主产品现在各是哪一版。 */
export const latest = () => BRAND_KEYS.flatMap((brand) => { const p = view(brand).products[0], r = p && latestOf(p.releases); return r ? [{ brand, product: p.name, tier: r.tier, name: label(r, UI), date: r.date }] : []; });

/* ---------- 通知 ---------- */
function announce(brand: Brand, keys: string[]): void {
  const zh = view(brand, { lang: UI });
  for (const tier of ['stable', 'beta'] as const) {
    const items = zh.products.flatMap((p) => p.releases.filter((r) => r.online && r.tier === tier && keys.includes(`${p.family}|${r.build}|${tier}`)).map((r) => ({ p, r })));
    if (!items.length) continue;
    const { p, r } = items[0], more = items.length > 1 ? tr('等 {0} 个产品', items.length) : '', who = brand === 'nimbus' ? 'Nimbus ' : BRANDS[brand].label;
    notify(all<{ id: number }>('SELECT id FROM users WHERE active=1').map((u) => u.id), tr('{0}发了新{1}：{2} {3}{4}', who, TIERS[tier][UI], p.name, label(r, UI), more), `/versions?brand=${brand}`);
    logEvent(null, 'system', 0, 'release', tr('{0}新{1}：{2}', who, TIERS[tier][UI], items.map((x) => `${x.p.name} ${label(x.r, UI)}`).join(tr('、'))).slice(0, 500));
    // 几个产品是同一次构建、说明也一样的，合成一条发。
    const groups = new Map<string, { names: string[]; r: Rel }>();
    for (const x of items) { const k = createHash('sha256').update(JSON.stringify([label(x.r, UI), x.r.changes])).digest('hex'), g = groups.get(k); if (g) g.names.push(x.p.name); else groups.set(k, { names: [x.p.name], r: x.r }); }
    const site = setting('site_url', ''), link = publicLink(brand) || (site && `${site}/versions?brand=${brand}`);
    for (const robot of all<Robot>('SELECT * FROM robots')) if (parseList(robot.brands).includes(brand)) for (const g of groups.values()) insert('pushes', { robot_id: robot.id, body: message(g.names, g.r, UI, { link, launcher: BRANDS[brand].launcher, max: 2048 }), created_at: now() });
  }
}

/* ---------- 企业微信群机器人 ---------- */
interface Robot { id: number; name: string; url: string; hint: string; brands: string; created_at: string; last_at: string | null; last_error: string }
const HOOK = /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=([\w-]{20,80})$/;
export const robots = () => all<Robot>('SELECT * FROM robots ORDER BY id').map(({ url: _url, ...r }) => ({ ...r, brands: parseList(r.brands) as Brand[] }));
export function addRobot(a: Actor, i: { name: string; url: string; brands: Brand[] }): number {
  const key = i.url.trim().match(HOOK)?.[1] ?? fail(400, tr('地址不对。在企业微信群里添加机器人后，复制它的 Webhook 地址，整段粘贴进来。'));
  if (!i.brands.length) fail(400, tr('至少选一个品牌。'));
  const id = insert('robots', { name: i.name.trim() || tr('企业微信群'), url: seal(i.url.trim()), hint: `…${key.slice(-4)}`, brands: JSON.stringify(i.brands), created_at: now() });
  logEvent(a, 'system', 0, 'robot', tr('添加了群机器人「{0}」', i.name.trim()));
  return id;
}
export function removeRobot(a: Actor, id: number): void {
  const r = get<Robot>('SELECT * FROM robots WHERE id=?', id) ?? fail(404, tr('没有这个机器人。'));
  run('DELETE FROM robots WHERE id=?', id);
  logEvent(a, 'system', 0, 'robot', tr('删除了群机器人「{0}」', r.name));
}
async function post(r: Robot, content: string): Promise<void> {
  let error = '';
  try {
    const res = await fetch(unseal(r.url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ msgtype: 'text', text: { content } }), signal: AbortSignal.timeout(15_000) });
    const b: any = await res.json().catch(() => ({}));
    if (b.errcode !== 0) error = b.errcode === 93000 ? tr('企业微信说这个机器人不存在，可能已经从群里删掉了。') : tr('企业微信没有收下：{0}', b.errcode ?? `HTTP ${res.status}`);
  } catch { error = tr('连不上企业微信。'); }
  update('robots', r.id, error ? { last_error: error } : { last_error: '', last_at: now() });
  if (error) throw new AppError(502, error);
}
export async function testRobot(id: number): Promise<void> { await post(get<Robot>('SELECT * FROM robots WHERE id=?', id) ?? fail(404, tr('没有这个机器人。')), tr('群机器人接通了。以后软件发新版，会发到这个群。')); }
/** 没发出去的下一轮再试，试 12 次（约一小时）还不行就不发了。 */
export async function sendPushes(): Promise<void> {
  for (const p of all<{ id: number; robot_id: number; body: string; tries: number }>('SELECT * FROM pushes WHERE sent_at IS NULL AND tries<12 ORDER BY id LIMIT 20')) {
    // 更新时新旧两个进程会同时跑几秒，谁先占到谁发。
    if (!run('UPDATE pushes SET tries=tries+1 WHERE id=? AND tries=? AND sent_at IS NULL', p.id, p.tries).changes) continue;
    try { await post(get<Robot>('SELECT * FROM robots WHERE id=?', p.robot_id)!, p.body); run('UPDATE pushes SET sent_at=? WHERE id=?', now(), p.id); } catch (e) { console.error(tr('群消息没发出去'), (e as Error).message); }
  }
}

/* ---------- 后台设置 ---------- */
export const adminView = () => ({ brands: BRAND_KEYS.map((b) => { const st = stateOf(b); return { brand: b, public: isPublic(b), synced_at: st.ok_at ?? null, error: st.error ?? '', count: get<{ n: number }>('SELECT count(*) n FROM releases WHERE brand=?', b)!.n }; }), robots: robots() });
export function setPublic(a: Actor, brand: Brand, on: boolean): void {
  setSetting('releases_public', { ...setting('releases_public', {}), [brand]: on });
  logEvent(a, 'system', 0, 'release', tr('{0}{1}的对外版本页', on ? tr('公开了') : tr('关闭了'), BRANDS[brand].label));
}
