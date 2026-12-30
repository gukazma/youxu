/** 版本页的主体，站内和对外共用。不引用 ui.tsx，对外页就不用加载整个系统。 */
import { ArrowUpCircle, ChevronDown, CircleAlert, CircleCheck, CircleHelp, Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { cx } from '../lib.ts';
import { CHANGE_TYPES, groupChanges, label, latestOf, lookup, tidy, TIERS, withdrawn, type Lang, type Product, type Rel, type Tier, type Verdict } from '../../../shared/releases.ts';

const T = {
  zh: {
    ask: '你用的是哪一版？', eg: (r: Rel | null) => `填软件里显示的版本${r ? `，比如 ${[r.codename, r.semver].filter(Boolean).join(' 或 ')}` : ''}`, where: '在软件里点“帮助”，再点“关于”，就能看到版本。名字、编号、构建号都可以填。',
    latest: (p: string, r: Rel) => tidy(`${p} ${label(r, 'zh')} 已经是最新的${TIERS[r.tier].zh}`), beta: (r: Rel) => `另外有更新的公测版 ${label(r, 'zh')}，可以提前试用。`,
    old: '有新版了，可以更新', now: (p: string, r: Rel) => `${p}现在最新的是${TIERS[r.tier].zh} ${label(r, 'zh')}，${r.date} 发布。`, missed: (n: number, m: number) => `你这一版之后又发了 ${n} 版${m ? `，共 ${m} 条变化` : ''}。`, see: '看更新了什么',
    withdrawn: (r: Rel) => tidy(`${label(r, 'zh')} 已经撤下，不建议继续用`), older: (v: string) => `${v} 是比较早的版本`, olderSub: '这里没有它的更新说明。',
    newer: (v: string) => `${v} 比对外发布的最新版还新`, newerSub: '可能是内测版，或者专门给你的版本。有问题请找给你安装包的人。',
    alpha: '这像是内测版，没有对外发布', alphaSub: '内测版的说明这里查不到，有问题请找给你安装包的人。', none: (q: string) => `没有找到“${q}”`, noneSub: '检查一下有没有打错，或者直接在下面选产品，看最新的是哪一版。',
    same: (l: string[]) => `${l.join('、')} 说的是同一版。`, products: '产品', aka: (l: string[]) => `也叫 ${l.join('、')}`, newest: '最新', gone: '已撤下', all: (n: number) => `看全部 ${n} 条`, less: '收起', no: '这一版没有写更新说明。', empty: '还没有对外发布的版本',
    tiers: '稳定版是正式发布的版本。公测版开放给大家提前用，验证好以后会原样转成稳定版。',
  },
  en: {
    ask: 'Which version do you have?', eg: (r: Rel | null) => `Enter the version shown in the app${r ? `, e.g. ${[r.codename, r.semver].filter(Boolean).join(' or ')}` : ''}`, where: 'In the app, open Help, then About. A name, a version number or a build number all work.',
    latest: (p: string, r: Rel) => `${p} ${label(r, 'en')} is the latest ${TIERS[r.tier].en.toLowerCase()} release`, beta: (r: Rel) => `A newer beta, ${label(r, 'en')}, is also available to try.`,
    old: 'A newer version is available', now: (p: string, r: Rel) => `The latest ${p} is ${TIERS[r.tier].en} ${label(r, 'en')}, released ${r.date}.`, missed: (n: number, m: number) => `${n} ${n === 1 ? 'release' : 'releases'} since yours${m ? `, with ${m} ${m === 1 ? 'change' : 'changes'}` : ''}.`, see: 'See what changed',
    withdrawn: (r: Rel) => `${label(r, 'en')} has been withdrawn. Please stop using it`, older: (v: string) => `${v} is an earlier version`, olderSub: 'We do not have release notes for it here.',
    newer: (v: string) => `${v} is newer than the latest public release`, newerSub: 'It may be a preview or a build made for you. Please ask whoever gave you the installer.',
    alpha: 'This looks like a preview build', alphaSub: 'Previews are not listed here. Please ask whoever gave you the installer.', none: (q: string) => `No match for “${q}”`, noneSub: 'Check the spelling, or pick a product below to see its latest version.',
    same: (l: string[]) => `${l.slice(0, -1).join(', ')} and ${l.at(-1)} are the same version.`, products: 'Products', aka: (l: string[]) => `Also known as ${l.join(', ')}`, newest: 'Latest', gone: 'Withdrawn', all: (n: number) => `Show all ${n}`, less: 'Show less', no: 'No release notes for this version.', empty: 'No public releases yet',
    tiers: 'Stable is the official release. Beta is open for everyone to try early, and becomes Stable once verified.',
  },
} satisfies Record<Lang, object>;

const TAG: Record<Tier, string> = { stable: 'bg-primary text-on-primary', beta: 'bg-info-soft text-info', alpha: 'bg-sunken text-ink-2' };
const Tag = ({ tier, lang }: { tier: Tier; lang: Lang }) => <span className={cx('inline-flex items-center rounded-full px-2.5 h-[23px] text-xs font-medium whitespace-nowrap', TAG[tier])}>{TIERS[tier][lang]}</span>;

function Changes({ r, lang, cap = 12 }: { r: Pick<Rel, 'changes'>; lang: Lang; cap?: number }) {
  const [all, setAll] = useState(false), t = T[lang], total = r.changes.length;
  if (!total) return <p className="text-ink-3">{t.no}</p>;
  // 长的先露一部分，每一类至少露一条，免得“升级须知”被前面的盖住。
  const groups = groupChanges(r.changes), room = Math.max(1, Math.floor(cap / groups.length)), cut = !all && total > cap;
  return (
    <div className="space-y-5">
      {groups.map(([type, list]) => <div key={type}><h4 className="font-medium text-[13px] text-ink-3 mb-1.5">{CHANGE_TYPES[type][lang]}{list.length > 1 && <span className="num ml-1.5 font-normal">{list.length}</span>}</h4><ul className="space-y-1.5">{(cut ? list.slice(0, room) : list).map((c, i) => <li key={i} className="flex gap-2.5"><span aria-hidden className="mt-[9px] w-1 h-1 rounded-full bg-ink-3 flex-none" /><span className="min-w-0 break-words">{c}</span></li>)}</ul></div>)}
      {total > cap && <button type="button" className="link text-[13px]" onClick={() => setAll(!all)}>{all ? t.less : t.all(total)}</button>}
    </div>
  );
}

function Release({ r, lang, first, newest, gone, aka, action }: { r: Rel; lang: Lang; first: boolean; newest: boolean; gone: boolean; aka?: boolean; action?: ReactNode }) {
  const [open, setOpen] = useState(first), t = T[lang];
  return (
    <li id={`b${r.build}`} className="card scroll-mt-4">
      <div className="flex items-start gap-3 px-5 sm:px-6 py-4 sm:py-5">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex-1 min-w-0 text-left">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><b className={cx('font-semibold leading-tight', first ? 'text-[24px] sm:text-[28px]' : 'text-lg')}>{r.name}</b>{r.codename && r.semver && <span className={cx('num text-ink-2', first ? 'text-lg' : 'text-[15px]')}>{r.semver}</span>}<Tag tier={r.tier} lang={lang} />{newest && <span className="inline-flex items-center rounded-full px-2.5 h-[23px] text-xs font-medium bg-brand-soft text-brand-ink">{t.newest}</span>}{gone && <span className="inline-flex items-center rounded-full px-2.5 h-[23px] text-xs font-medium bg-bad-soft text-bad">{t.gone}</span>}</span>
          <span className="block text-[13px] text-ink-3 mt-1.5 break-words"><span className="num">{r.date}</span>{aka && !!r.aka.length && ` · ${t.aka(r.aka)}`}</span>
        </button>
        {action}
        <button type="button" tabIndex={-1} aria-hidden onClick={() => setOpen(!open)} className="p-1.5 -mr-1.5 text-ink-3"><ChevronDown size={18} className={cx('transition-transform', open && 'rotate-180')} /></button>
      </div>
      {open && <div className="px-5 sm:px-6 pb-6"><div className="border-t border-line pt-5"><Changes r={r} lang={lang} /></div></div>}
    </li>
  );
}

function Answer({ v, q, lang, onSee }: { v: Verdict; q: string; lang: Lang; onSee: (family: string, build: string) => void }) {
  const t = T[lang], [open, setOpen] = useState(false);
  const Icon = v.state === 'latest' ? CircleCheck : v.state === 'withdrawn' ? CircleAlert : v.state === 'old' || v.state === 'older' ? ArrowUpCircle : CircleHelp;
  const tone = v.state === 'latest' ? 'text-ok' : v.state === 'withdrawn' ? 'text-bad' : v.state === 'old' || v.state === 'older' ? 'text-brand' : 'text-ink-3';
  const names = 'hit' in v ? [...new Set([v.hit.codename, ...v.hit.aka, v.hit.semver].filter(Boolean))] : [];
  const changes = 'missed' in v ? v.missed.flatMap((r) => r.changes) : [];
  const title = v.state === 'latest' ? t.latest(v.product.name, v.hit) : v.state === 'old' ? t.old : v.state === 'withdrawn' ? t.withdrawn(v.hit) : v.state === 'older' ? t.older(v.version) : v.state === 'newer' ? t.newer(v.version) : v.state === 'alpha' ? t.alpha : t.none(q);
  return (
    <div className="flex gap-3.5" role="status">
      <Icon size={24} className={cx('flex-none mt-0.5', tone)} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="font-semibold text-[17px] leading-7 break-words">{title}</p>
        {'latest' in v && v.latest && v.state !== 'latest' && v.state !== 'newer' && <p>{t.now(v.product.name, v.latest)}{v.state === 'old' && ` ${t.missed(v.missed.length, changes.length)}`}</p>}
        {v.state === 'latest' && v.beta && <p>{t.beta(v.beta)}</p>}
        {v.state === 'older' ? <p className="text-ink-2">{t.olderSub}</p> : v.state === 'newer' ? <p className="text-ink-2">{t.newerSub}</p> : v.state === 'alpha' ? <p className="text-ink-2">{t.alphaSub}</p> : v.state === 'none' && <p className="text-ink-2">{t.noneSub}</p>}
        {names.length > 1 && <p className="text-ink-2">{t.same(names)}</p>}
        {v.state === 'old' && !!changes.length && (open ? <div className="pt-3 mt-3 border-t border-line"><Changes r={{ changes }} lang={lang} cap={30} /></div> : <button type="button" className="link" onClick={() => setOpen(true)}>{t.see}</button>)}
        {(v.state === 'older' || v.state === 'withdrawn') && v.latest && <button type="button" className="link" onClick={() => onSee(v.product.family, v.latest!.build)}>{t.see}</button>}
      </div>
    </div>
  );
}

export const askTitle = (lang: Lang) => T[lang].ask;
/** 现在看的是哪个产品。链接里带 ?p= 就先打开那个。 */
export function usePick(products: Product[]) {
  const [family, pick] = useState(() => new URLSearchParams(location.search).get('p') ?? '');
  const see = (f: string, build: string) => { pick(f); setTimeout(() => document.getElementById(`b${build}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60); };
  return { current: products.find((x) => x.family === family) ?? products[0], pick, see };
}
/** 一个输入框加一句答复。hero 是对外页的大标题块里用的样子。 */
export function Ask({ products, lang, current, hero, onSee }: { products: Product[]; lang: Lang; current?: string; hero?: boolean; onSee: (family: string, build: string) => void }) {
  const [q, setQ] = useState(() => new URLSearchParams(location.search).get('q') ?? ''), [idle, setIdle] = useState(true), t = T[lang], text = q.trim();
  // 还在打字时，先不急着说“没找到”。
  useEffect(() => { setIdle(false); const h = setTimeout(() => setIdle(true), 600); return () => clearTimeout(h); }, [q]);
  const p = products.find((x) => x.family === current) ?? products[0], v = text.length > 1 ? lookup(products, text, current) : null, show = v && ('hit' in v || idle);
  return (
    <>
      <div className="relative"><Search size={hero ? 20 : 17} className={cx('absolute top-1/2 -translate-y-1/2 pointer-events-none', hero ? 'left-5 text-[#72767f]' : 'left-4 text-ink-3')} />
        <input type="search" aria-label={t.ask} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') setIdle(true); }} autoComplete="off" maxLength={200} placeholder={t.eg(p ? latestOf(p.releases) : null)}
          className={cx('placeholder:text-ellipsis [&::-webkit-search-cancel-button]:hidden', hero ? 'w-full h-14 sm:h-15 rounded-2xl bg-white text-[#14161b] placeholder:!text-[#72767f] pl-13 pr-5 text-base outline-none focus-visible:ring-4 focus-visible:ring-white/35' : 'field !pl-11 h-12 !rounded-xl text-[15px]')} /></div>
      {show ? <div className={hero ? 'rounded-2xl bg-surface text-ink p-5 sm:p-6 mt-3 shadow-[var(--shadow)]' : 'mt-5'}><Answer key={text} v={v} q={text} lang={lang} onSee={onSee} /></div> : <p className={cx('mt-3 text-[13px]', hero ? 'text-white/75' : 'text-ink-3')}>{t.where}</p>}
    </>
  );
}

/** 左边选产品，右边是这个产品的每一版。aka 只在站内列出别的叫法，客户页上查询时能认出来就够了。 */
export function Board({ products, lang, current: p, onPick, aka, action }: { products: Product[]; lang: Lang; current?: Product; onPick: (family: string) => void; aka?: boolean; action?: (p: Product, r: Rel) => ReactNode }) {
  const t = T[lang], newest = p ? latestOf(p.releases) : null;
  if (!p) return <p className="rounded-2xl border border-line bg-surface/60 px-6 py-9 text-center text-ink-2">{t.empty}</p>;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[264px_minmax(0,1fr)] gap-x-8 gap-y-5 items-start">
      <nav aria-label={t.products} className="min-w-0 py-1 flex lg:flex-col gap-1.5 overflow-x-auto [scrollbar-width:none] lg:sticky lg:top-4">
        {products.map((x) => { const r = latestOf(x.releases) ?? x.releases[0], on = x === p; return (
          <button key={x.family} type="button" aria-current={on || undefined} onClick={() => onPick(x.family)} className={cx('text-left rounded-xl px-4 py-2.5 mx-px whitespace-nowrap lg:whitespace-normal transition-colors focus-visible:outline-offset-[-2px]', on ? 'bg-surface shadow-[var(--card-shadow)] ring-1 ring-line' : 'hover:bg-sunken')}>
            <span className={cx('block', on ? 'font-semibold' : 'font-medium')}>{x.name}</span><span className="block text-[13px] text-ink-3 num">{label(r, lang)}</span>
          </button>); })}
      </nav>
      <div className="min-w-0">
        <ol key={p.family} className="space-y-3">{p.releases.map((r, i) => <Release key={r.build} r={r} lang={lang} first={i === 0} newest={r === newest} gone={withdrawn(p.releases, r)} aka={aka} action={action?.(p, r)} />)}</ol>
        <p className="text-[13px] text-ink-3 mt-5">{t.tiers}</p>
      </div>
    </div>
  );
}
