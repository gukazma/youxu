import { tr } from '../../shared/i18n.ts';
import { Archive, Bell, BookOpen, FlaskConical, FolderKanban, House, Inbox, ListOrdered, LogOut, Menu, MessageCircleQuestion, MessagesSquare, MonitorDown, Network, Moon, Package, Plug, Plus, Search, Settings, Sparkles, Sun } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { api, qc, useApi, useBoot, useCan, type Hit } from './lib.ts';
import { bridge } from './pages/Assist.tsx';
import { useChatStream } from './pages/Chat.tsx';
import { Avatar, cx, Hits, When } from './ui.tsx';

declare const __APP_VERSION__: string;
/** 三条由长到短的横条：排好了队，第一条是现在做的。 */
export const Logo = ({ size = 28 }: { size?: number }) => { const id = useId(); return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="flex-none"><defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5f95ff" /><stop offset="1" stopColor="#1f46d8" /></linearGradient></defs><rect width="32" height="32" rx="9.5" fill={`url(#${id})`} /><rect x="7.5" y="8" width="17" height="4.6" rx="2.3" fill="#fff" /><rect x="7.5" y="15.2" width="12" height="3.4" rx="1.7" fill="#fff" opacity=".72" /><rect x="7.5" y="21.2" width="7.5" height="3.4" rx="1.7" fill="#fff" opacity=".45" /></svg>; };

export function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next; localStorage.setItem('theme', next);
}
export async function logout() { await api('POST', '/logout'); qc.clear(); location.href = '/'; }

function useClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', click); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open]);
  return ref;
}

function SearchBox() {
  const [q, setQ] = useState(''), [term, setTerm] = useState(''), [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null), box = useClose(open, () => setOpen(false)), nav = useNavigate();
  const { data, isFetching } = useApi<Hit[]>(term ? `/search?q=${encodeURIComponent(term)}` : null);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 180); return () => clearTimeout(t); }, [q]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.current?.focus(); input.current?.select(); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  const done = () => { setOpen(false); setQ(''); input.current?.blur(); };
  return (
    <div ref={box} className="relative flex-1 max-w-[460px]">
      <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none" />
      <input ref={input} type="search" aria-label={tr('搜索')} className="field !rounded-full !pl-10.5 !pr-4 h-10 !border-line placeholder:text-ellipsis shadow-[0_1px_2px_rgb(18_20_28/0.04)] [&::-webkit-search-cancel-button]:hidden" placeholder={tr('搜文档、源码、需求、任务')} value={q} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && data?.[0]) { const h = data[0]; nav(h.kind === 'asset' ? `/kb?tab=assets&id=${h.id}` : `/${h.kind}/${h.id}`); done(); } }} />
      {!q && <kbd className="hidden lg:block absolute right-3.5 top-1/2 -translate-y-1/2 font-sans text-xs leading-5 px-1.5 rounded-md bg-sunken text-ink-3 pointer-events-none">Ctrl K</kbd>}
      {open && term && <div className="rise absolute z-40 top-12 inset-x-0 card !shadow-[var(--shadow)] max-h-[60vh] overflow-y-auto">{data?.length ? <Hits hits={data} onNavigate={done} /> : <p className="px-5 py-5 text-ink-2">{isFetching ? tr('正在搜…') : tr('没有找到“{0}”。换个词，或者少打几个字试试。', term)}</p>}</div>}
    </div>
  );
}
const ICON_BTN = 'inline-flex items-center justify-center w-10 h-10 rounded-full text-ink-2 hover:bg-sunken hover:text-ink transition-colors';
function Notices() {
  const [open, setOpen] = useState(false), box = useClose(open, () => setOpen(false)), nav = useNavigate();
  const { data } = useApi<{ unread: number; items: any[] }>('/notices', 20_000), top = useRef<number | null>(null);
  // 在客户端里，新通知同时弹成系统通知。刚打开时已有的不弹。
  useEffect(() => { if (!data || !bridge) return; const id = data.items[0]?.id ?? 0, old = top.current; top.current = id; if (old === null) return; const fresh = data.items.filter((n) => n.id > old && !n.read_at); if (fresh.length) bridge.notify(fresh.length > 1 ? tr('{0}，还有 {1} 条', fresh[0].title, fresh.length - 1) : fresh[0].title, fresh[0].link || '/'); }, [data]);
  const read = async (id?: number) => { await api('POST', '/notices/read', { id }); await qc.invalidateQueries({ queryKey: ['/notices'] }); };
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={tr('通知，{0} 条未读', data?.unread ?? 0)} onClick={() => setOpen(!open)} className={cx(ICON_BTN, 'relative')}><Bell size={19} strokeWidth={1.8} />{!!data?.unread && <span className="num absolute top-0.5 right-0 min-w-[18px] h-[18px] px-1 rounded-full bg-bad text-surface text-[11px] leading-[18px] text-center font-medium ring-2 ring-plane">{data.unread > 99 ? '99+' : data.unread}</span>}</button>
      {open && <div className="rise fixed sm:absolute z-40 top-16 sm:top-12 right-3 sm:right-0 w-[min(380px,calc(100vw-24px))] card !shadow-[var(--shadow)]">
        <div className="flex items-center justify-between px-5 h-13 border-b border-line"><b className="font-semibold text-base">{tr('通知')}</b>{!!data?.unread && <button type="button" className="link text-[13px]" onClick={() => read()}>{tr('全部标为已读')}</button>}</div>
        <ul className="max-h-[60vh] !overflow-y-auto rows">{data?.items.length ? data.items.map((n) => <li key={n.id}><button type="button" className="row w-full text-left flex gap-3 px-5 py-3" onClick={() => { void read(n.id); setOpen(false); if (n.link) nav(n.link); }}><span className={cx('mt-2 w-1.5 h-1.5 rounded-full flex-none', n.read_at ? 'bg-transparent' : 'bg-brand')} /><span className={cx('min-w-0 flex-1 break-words', n.read_at && 'text-ink-2')}>{n.title}<br /><span className="text-[13px]"><When at={n.created_at} /></span></span></button></li>) : <li className="px-5 py-8 text-ink-2 text-center">{tr('还没有通知')}</li>}</ul>
      </div>}
    </div>
  );
}

/** 安卓版 1.1.0 起自己会更新，再早的要手动装这一次。 */
function OldApp() {
  const old = /YouxuAndroid\/1\.0\./.test(navigator.userAgent), a = useApi<{ android: { version: string; file: string } | null }>(old ? '/client' : null).data?.android;
  return old && a && !a.version.startsWith('1.0.') ? <p className="mx-4 mb-3 rounded-xl bg-info-soft text-info px-4 py-2.5">{tr('安卓版有新版')} {a.version}{tr('，装上以后就会自动更新。')}<a className="link" href={`/download/${a.file}`}>{tr('下载安装')}</a></p> : null;
}
/** 手机底栏放最常用的四个，其余在“更多”里。 */
const MOBILE = ['/', '/chat', '/requests', '/archive'];
export function Layout({ children }: { children: ReactNode }) {
  const { me, team, demo, version } = useBoot(), can = useCan(), loc = useLocation();
  const [, force] = useState(0), main = useRef<HTMLElement>(null), unread = useChatStream(), [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [loc.pathname]);
  const dark = document.documentElement.dataset.theme === 'dark';
  useEffect(() => { main.current?.scrollTo(0, 0); }, [loc.pathname]);
  // 系统更新后，趁换页面的时候换成新版网页，不打断正在填的内容。每个版本只试一次，免得反复刷新。
  useEffect(() => { if (version === __APP_VERSION__ || sessionStorage.getItem('reloaded') === version) return; sessionStorage.setItem('reloaded', version); location.reload(); }, [loc.pathname]);
  const items: [string, string, typeof House, boolean][] = [
    ...(bridge ? [['/assist', tr('反馈助手'), MessageCircleQuestion, can('request.create')] as [string, string, typeof House, boolean]] : []),
    ['/', tr('工作台'), House, true], ['/chat', tr('聊天'), MessagesSquare, true], ['/requests', tr('Layout.tsx|需求'), Inbox, true], ['/queue', tr('排期'), ListOrdered, true], ['/projects', tr('Layout.tsx|项目'), FolderKanban, true],
    ['/explore', tr('探索'), FlaskConical, true], ['/kb', tr('知识库'), BookOpen, can('kb.view') || can('asset.view')], ['/archive', tr('文档归档'), Archive, true], ['/versions', tr('软件版本'), Package, true], ['/ask', tr('问 AI'), Sparkles, can('ai.use')],
  ];
  const on = (p: string) => { const l = loc.pathname; return p === '/' ? l === '/' : l.startsWith(p) || (p === '/requests' && (l.startsWith('/request/') || l === '/new')) || (p === '/queue' && l.startsWith('/task/')) || (p === '/projects' && l.startsWith('/project/')) || (p === '/kb' && (l.startsWith('/doc/') || l.startsWith('/lesson/'))); };
  const badge = unread > 0 && <span aria-label={tr('{0} 条未读', unread)} className="num ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-bad text-surface text-[11px] leading-5 text-center font-medium">{unread > 99 ? '99+' : unread}</span>;
  const side = (p: string) => cx('flex items-center gap-3 h-10 flex-none px-3.5 rounded-xl transition-colors', on(p) ? 'bg-white/12 text-white font-medium shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]' : 'text-rail-2 hover:bg-white/6 hover:text-rail-ink');
  return (
    <div className="flex h-dvh">
      <nav aria-label={tr('主导航')} className="hidden md:flex flex-col relative overflow-hidden w-[224px] flex-none m-3 mr-0 rounded-[22px] bg-rail text-rail-ink px-3 py-5 dark:ring-1 dark:ring-line">
        <span className="contour opacity-[0.13]" style={{ '--at': '12% 100%', '--zoom': '760px', '--fade': 'linear-gradient(to top, #000 0%, transparent 58%)' } as CSSProperties} />
        <Link to="/" className="relative flex items-center gap-3 px-2 mb-7"><Logo size={34} /><span className="min-w-0"><b className="block text-lg leading-6 font-semibold tracking-wide">{tr('有序')}</b>{team && <span className="block text-xs text-rail-2 truncate">{team}</span>}</span></Link>
        <div className="relative space-y-0.5 min-h-0 overflow-y-auto [scrollbar-width:none]">{items.filter((i) => i[3]).map(([to, name, Icon]) => <NavLink key={to} to={to} className={side(to)}><Icon size={18} strokeWidth={1.8} />{name}{to === '/chat' && badge}</NavLink>)}</div>
        <div className="relative mt-auto pt-3 flex-none space-y-0.5">
          {bridge?.lan && <button type="button" className={cx(side('-'), 'w-full')} onClick={() => bridge!.lan!()}><Network size={18} strokeWidth={1.8} />{tr('局域网传输')}</button>}
          <NavLink to="/client" className={side('/client')}><MonitorDown size={18} strokeWidth={1.8} />{bridge ? tr('客户端') : tr('下载客户端')}</NavLink>
          <NavLink to="/me" className={side('/me')}><Plug size={18} strokeWidth={1.8} />{tr('接入 AI 工具')}</NavLink>
          {can('admin') && <NavLink to="/admin" className={side('/admin')}><Settings size={18} strokeWidth={1.8} />{tr('管理后台')}</NavLink>}
          <div className="flex items-center gap-2.5 !mt-4 pt-4 px-2 border-t border-white/10"><Avatar name={me.name} size={34} /><span className="min-w-0 flex-1"><span className="block font-medium leading-5 truncate">{me.name}</span><span className="block text-xs text-rail-2 truncate">{me.roles.join(tr('、'))}</span></span>
            <button type="button" aria-label={tr('退出登录')} title={tr('退出登录')} onClick={logout} className="p-2 rounded-lg text-rail-2 hover:bg-white/10 hover:text-white"><LogOut size={16} /></button></div>
        </div>
      </nav>
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="flex items-center gap-2 sm:gap-3 h-16 md:h-[72px] px-4 sm:px-9 flex-none">
          <Link to="/" className="md:hidden" aria-label={tr('工作台')}><Logo size={32} /></Link>
          <SearchBox />
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1.5">
            {demo && <span title={tr('这是演示环境，里面都是编的示例数据')} className="hidden lg:inline-flex items-center h-7 px-3 mr-1 rounded-full bg-info-soft text-info text-xs font-medium whitespace-nowrap">{tr('演示环境，示例数据')}</span>}
            <button type="button" aria-label={tr('切换深浅色')} title={tr('切换深浅色')} className={cx(ICON_BTN, 'max-sm:hidden')} onClick={() => { toggleTheme(); force((n) => n + 1); }}>{dark ? <Sun size={19} strokeWidth={1.8} /> : <Moon size={19} strokeWidth={1.8} />}</button>
            <Notices />
            {can('request.create') && <Link to="/new" aria-label={tr('提需求')} className="inline-flex items-center gap-1.5 h-10 ml-1 max-sm:w-10 max-sm:justify-center sm:px-5 rounded-full bg-primary text-on-primary font-medium hover:bg-primary-hover whitespace-nowrap transition-colors shadow-[0_8px_20px_-10px_rgb(18_20_28/0.6)]"><Plus size={17} /><span className="hidden sm:inline">{tr('提需求')}</span></Link>}
          </div>
        </header>
        <main ref={main} className="flex-1 min-h-0 overflow-auto">{demo && <p className="lg:hidden w-fit ml-4 sm:ml-9 px-3 py-1 rounded-full bg-info-soft text-info text-xs">{tr('演示环境，示例数据')}</p>}<OldApp />{children}</main>
        <nav aria-label={tr('主导航')} className="md:hidden flex px-1 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
          {items.filter((i) => MOBILE.includes(i[0])).sort((x, y) => MOBILE.indexOf(x[0]) - MOBILE.indexOf(y[0])).map(([to, name, Icon]) => <NavLink key={to} to={to} className={cx('relative flex-1 flex flex-col items-center gap-0.5 py-2 text-[11px]', on(to) ? 'text-brand-ink font-medium' : 'text-ink-3')}><Icon size={21} strokeWidth={on(to) ? 2.1 : 1.7} />{name}{to === '/chat' && unread > 0 && <span className="absolute top-1 left-1/2 ml-1.5 min-w-4 h-4 px-1 rounded-full bg-bad text-surface text-[10px] leading-4 text-center">{unread > 99 ? '99+' : unread}</span>}</NavLink>)}
          <button type="button" aria-expanded={menu} onClick={() => setMenu(!menu)} className={cx('flex-1 flex flex-col items-center gap-0.5 py-2 text-[11px]', menu || !MOBILE.some(on) ? 'text-brand-ink font-medium' : 'text-ink-3')}><Menu size={21} strokeWidth={1.7} />{tr('更多')}</button>
        </nav>
        {menu && <div className="md:hidden fixed inset-0 z-40" onClick={() => setMenu(false)}><div className="rise absolute inset-x-3 bottom-[calc(72px+env(safe-area-inset-bottom))] card !shadow-[var(--shadow)] p-3 grid grid-cols-4 gap-1" role="menu">{[...items.filter((i) => i[3] && !MOBILE.includes(i[0])), ['/me', tr('我的'), Plug, true] as const].map(([to, name, Icon]) => <NavLink key={to} to={to} role="menuitem" className="flex flex-col items-center gap-1.5 rounded-xl py-3 text-[13px] text-ink-2 hover:bg-sunken"><Icon size={22} strokeWidth={1.7} />{name}</NavLink>)}</div></div>}
      </div>
    </div>
  );
}
