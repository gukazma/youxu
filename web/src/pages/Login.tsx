import { tr } from '../../../shared/i18n.ts';
import type { CSSProperties, FormEvent, ReactNode } from 'react';
import { Logo, logout } from '../Layout.tsx';
import { api, useAct } from '../lib.ts';
import { Btn, Field, Secret } from '../ui.tsx';

/** 左边是一片地形，加上三件事：两件一起推进，一件排着。 */
function Frame({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  const step = 'relative flex items-center gap-5 rounded-2xl px-6';
  return (
    <div className="min-h-dvh grid lg:grid-cols-[1.15fr_1fr] bg-surface">
      <div className="hidden lg:flex terrain m-3 rounded-[26px] flex-col justify-between p-12 xl:p-14" style={{ background: 'radial-gradient(90% 80% at 88% 8%, #3466ff 0%, transparent 62%), radial-gradient(70% 60% at 0% 100%, #15306f 0%, transparent 70%), #0e1220' }}>
        <span className="contour opacity-30" style={{ '--at': '70% 30%', '--zoom': '1500px', '--fade': 'linear-gradient(to top, rgb(0 0 0 / 0.25) 4%, #000 45%)' } as CSSProperties} />
        <div className="relative flex items-center gap-3.5"><Logo size={40} /><b className="text-[22px] font-semibold tracking-wide">{tr('有序')}</b></div>
        <div className="relative space-y-3 max-w-[440px]" aria-hidden>
          <div className={`${step} bg-white text-[#14161b] py-5 shadow-[0_30px_60px_-24px_rgb(0_0_0/0.6)]`}><span className="text-[40px] leading-none font-semibold fig">1</span><span className="flex-1"><span className="block text-lg font-semibold">{tr('正在做')}</span><span className="block h-1.5 mt-2 rounded-full bg-[#e9eeff]"><span className="block h-full w-[68%] rounded-full bg-gradient-to-r from-[#2b59ff] to-[#4aa3ff]" /></span></span></div>
          <div className={`${step} bg-white/12 ring-1 ring-white/15 backdrop-blur-sm py-4 ml-4 mr-4`}><span className="text-[30px] leading-none fig text-white/85">2</span><span className="flex-1 text-white/90">{tr('同时在推进')}<span className="block h-1.5 mt-2 rounded-full bg-white/15"><span className="block h-full w-[35%] rounded-full bg-white/60" /></span></span></div>
          <div className={`${step} bg-white/6 ring-1 ring-white/10 backdrop-blur-sm py-3.5 ml-8 mr-8`}><span className="text-2xl leading-none fig text-white/60">3</span><span className="text-white/70">{tr('排好了，不会忘')}</span></div>
        </div>
        <p className="relative text-[26px] xl:text-[30px] leading-[1.45] font-medium max-w-[15em]">{tr('需求从一个口进来，每件做到哪都看得见，源码和方案都留得住。')}</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-[368px]"><div className="lg:hidden mb-8"><Logo size={48} /></div><h1 className="text-[30px] leading-tight font-semibold">{title}</h1>{sub && <p className="text-ink-2 mt-2 text-[15px]">{sub}</p>}<div className="mt-8">{children}</div></div>
      </div>
    </div>
  );
}
const form = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; };

export function Login({ team, demo }: { team: string; demo: boolean }) {
  const { act, busy } = useAct();
  return (
    <Frame title={tr('登录')} sub={team || undefined}>
      <form className="space-y-5" onSubmit={(e) => { const f = form(e); void act(() => api('POST', '/login', f)); }}>
        <Field label={tr('用户名')}><input name="username" className="field h-11.5" autoComplete="username" autoFocus required /></Field>
        <Field label={tr('密码')}><Secret name="password" className="h-11.5" autoComplete="current-password" required /></Field>
        <Btn type="submit" kind="primary" busy={busy} className="w-full h-11.5 !mt-6 !text-[15px]">{tr('登录')}</Btn>
        <p className="text-[13px] text-ink-3">{demo ? tr('演示环境的账号和密码写在 scripts/demo.ts 开头。') : tr('没有账号或忘了密码，找管理员处理。')}</p>
      </form>
    </Frame>
  );
}
export function Setup() {
  const { act, busy } = useAct();
  return (
    <Frame title={tr('创建管理员')} sub={tr('第一次使用，先建一个管理员账号。')}>
      <form className="space-y-5" onSubmit={(e) => { const f = form(e); void act(() => api('POST', '/setup', f)); }}>
        <Field label={tr('安装码')} hint={tr('在服务器上打开 data 文件夹里的 setup-code.txt')}><input name="code" className="field h-11.5 num" inputMode="numeric" required autoFocus /></Field>
        <Field label={tr('团队名称')}><input name="team" className="field h-11.5" maxLength={50} /></Field>
        <Field label={tr('你的姓名')}><input name="name" className="field h-11.5" autoComplete="name" required /></Field>
        <Field label={tr('用户名')}><input name="username" className="field h-11.5" autoComplete="username" required /></Field>
        <Field label={tr('密码')} hint={tr('至少 8 位')}><Secret name="password" minLength={8} className="h-11.5" autoComplete="new-password" required /></Field>
        <Btn type="submit" kind="primary" busy={busy} className="w-full h-11.5 !mt-6 !text-[15px]">{tr('创建并进入')}</Btn>
      </form>
    </Frame>
  );
}
export function ForcePassword({ name, username }: { name: string; username: string }) {
  const { act, busy } = useAct();
  return (
    <Frame title={tr('{0}，先设一个新密码', name)} sub={tr('现在的密码是管理员给的，只有你自己知道才安全。')}>
      <form className="space-y-5" onSubmit={(e) => { const { next } = form(e); void act(() => api('POST', '/me/password', { next }), tr('密码已更新，下次用新密码登录')); }}>
        <input type="text" hidden autoComplete="username" readOnly value={username} />
        <Field label={tr('新密码')} hint={tr('至少 8 位，区分大小写。点右边的眼睛可以核对')}><Secret name="next" minLength={8} className="h-11.5" autoComplete="new-password" required autoFocus /></Field>
        <Btn type="submit" kind="primary" busy={busy} className="w-full h-11.5 !mt-6 !text-[15px]">{tr('保存')}</Btn>
        <button type="button" className="link text-[13px]" onClick={logout}>{tr('换个账号登录')}</button>
      </form>
    </Frame>
  );
}
