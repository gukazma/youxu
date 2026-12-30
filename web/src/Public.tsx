/** 给客户看的版本页，不用登录。晴空一个，Nimbus 一个，互相不提，也不提“有序”。 */
import { tr } from '../../shared/i18n.ts';
import type { CSSProperties } from 'react';
import { ApiError, useApi } from './lib.ts';
import { Ask, askTitle, Board, usePick } from './parts/Releases.tsx';
import { BRANDS, brandOfPath, type Brand, type ReleaseView } from '../../shared/releases.ts';

export function PublicPage({ path }: { path: string }) {
  const brand = brandOfPath(path) ?? 'clearsky', zh = BRANDS[brand].lang === 'zh';
  const q = useApi<ReleaseView>(`/public/releases/${path}`);
  if (!q.data) {
    const e = q.error, text = !q.isError ? '' : e instanceof ApiError && e.status === 404 ? e.message : zh ? tr('暂时打不开，请稍后再试。') : 'Something went wrong. Please try again later.';
    return <div className="min-h-dvh flex items-center justify-center p-8 text-ink-2 text-center" role="status">{text || (zh ? tr('正在打开…') : 'Loading…')}</div>;
  }
  return <Body brand={brand} v={q.data} />;
}
function Body({ brand, v }: { brand: Brand; v: ReleaseView }) {
  const { lang, title, launcher } = BRANDS[brand], { current, pick, see } = usePick(v.products);
  return (
    <div className="min-h-dvh pb-14">
      {!v.public && <p className="mx-3 mt-3 rounded-2xl bg-info-soft text-info px-5 py-2.5 text-center">{tr('预览：这一页还没有对外公开，只有登录了的同事能看到。')}</p>}
      <header className="terrain m-3 rounded-[26px] px-5 sm:px-12 py-9 sm:py-14" style={{ background: 'radial-gradient(90% 120% at 92% 0%, #3466ff 0%, transparent 62%), radial-gradient(70% 80% at 0% 100%, #15306f 0%, transparent 70%), #0e1220' }}>
        <span className="contour opacity-30" style={{ '--at': '80% 30%', '--zoom': '1500px', '--fade': 'linear-gradient(to left, #000 20%, rgb(0 0 0 / 0.2) 90%)' } as CSSProperties} />
        <div className="relative max-w-[1160px] mx-auto">
          <p className="text-white/80 font-medium">{title}</p>
          <h1 className="text-[28px] sm:text-[42px] leading-[1.25] font-semibold tracking-[-0.012em] mt-2 mb-6 sm:mb-7">{askTitle(lang)}</h1>
          <div className="max-w-[720px]"><Ask hero products={v.products} lang={lang} current={current?.family} onSee={see} /></div>
        </div>
      </header>
      <main className="max-w-[1224px] mx-auto px-4 sm:px-8 pt-6 sm:pt-8">
        <Board products={v.products} lang={lang} current={current} onPick={pick} />
        <p className="mt-10 text-[13px] text-ink-3">{lang === 'zh' ? tr('在{0}里可以直接更新到最新版。', launcher) : `You can update to the latest version from ${launcher}.`}</p>
      </main>
    </div>
  );
}
