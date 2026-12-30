import { tr, UI } from '../../../shared/i18n.ts';
import { Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { copy, useApi } from '../lib.ts';
import { Ask, askTitle, Board, usePick } from '../parts/Releases.tsx';
import { Btn, Loading, Page, Section, Tabs, When } from '../ui.tsx';
import { BRANDS, message, type Brand, type Lang, type Product, type Rel, type ReleaseView } from '../../../shared/releases.ts';

export function Versions() {
  const [sp, setSp] = useSearchParams(), brand: Brand = sp.get('brand') === 'nimbus' ? 'nimbus' : 'clearsky';
  const [alpha, setAlpha] = useState(false), [lang, setLang] = useState<Lang>(UI);
  const q = useApi<ReleaseView>(`/releases?brand=${brand}&lang=${lang}${alpha ? '&alpha=1' : ''}`, 60_000), b = BRANDS[brand];
  // 发给客户的话用客户看的语言：Nimbus 永远是英文，站内切成中文看也一样。
  const out = useApi<ReleaseView>(`/releases?brand=${brand}&lang=${b.lang}`).data, link = `${location.origin}/v/${b.path}`;
  const send = (p: Product, r: Rel) => { const x = out?.products.find((y) => y.family === p.family)?.releases.find((y) => y.build === r.build); if (x) void copy(message([p.name], x, b.lang, { launcher: b.launcher, ...(out!.public ? { link: `${link}?p=${p.family}`, max: 1600 } : {}) })); };
  return (
    <Page title={tr('Versions.tsx#attr|软件版本')} sub={q.data?.synced_at ? <>{tr('和启动器里的一致，')}<When at={q.data.synced_at} />{tr('核对过')}</> : tr('和启动器里的一致')}
      actions={<a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-9.5 px-4 rounded-[10px] border border-line-strong bg-surface font-medium hover:bg-sunken/50"><ExternalLink size={15} />{q.data?.public ? tr('打开客户看的页面') : tr('预览客户看的页面')}</a>}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mb-6">
        <Tabs<Brand> flush value={brand} onChange={(k) => setSp({ brand: k }, { replace: true })} items={(Object.keys(BRANDS) as Brand[]).map((k) => ({ key: k, label: BRANDS[k].label }))} />
        {UI === 'zh' && brand === 'nimbus' && <Tabs<Lang> flush value={lang} onChange={setLang} items={[{ key: 'zh', label: tr('中文对照') }, { key: 'en', label: tr('英文原文') }]} />}
        <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={alpha} onChange={(e) => setAlpha(e.target.checked)} />{tr('也看内测版')}</label>
      </div>
      {q.data ? <Body key={brand} v={q.data} lang={brand === 'nimbus' ? lang : UI} send={send} /> : <Loading q={q} />}
    </Page>
  );
}
function Body({ v, lang, send }: { v: ReleaseView; lang: Lang; send: (p: Product, r: Rel) => void }) {
  const { current, pick, see } = usePick(v.products);
  return (
    <>
      <Section title={lang === UI ? tr('客户用的是哪一版？') : askTitle(lang)}><div className="card px-5 sm:px-6 py-5"><Ask products={v.products} lang={lang} current={current?.family} onSee={see} /></div></Section>
      <Board aka products={v.products} lang={lang} current={current} onPick={pick} action={(p, r) => r.tier !== 'alpha' && r.online && <Btn size="sm" icon={<Copy size={14} />} title={tr('复制一段可以直接发给客户的话')} onClick={() => send(p, r)}><span className="max-sm:hidden">{tr('复制给客户')}</span></Btn>} />
    </>
  );
}
