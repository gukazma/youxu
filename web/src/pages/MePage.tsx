import { tr } from '../../../shared/i18n.ts';
import { Copy, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, copy, useAct, useApi, useBoot, useCan } from '../lib.ts';
import { logout, toggleTheme } from '../Layout.tsx';
import { Btn, Empty, Field, Page, Secret, Section, When } from '../ui.tsx';

const Code = ({ children }: { children: string }) => <div className="relative"><pre className="bg-rail text-rail-ink rounded-2xl px-5 py-4 pr-14 font-mono text-[13px] leading-6 whitespace-pre-wrap break-all dark:ring-1 dark:ring-line">{children}</pre><button type="button" aria-label={tr('复制')} title={tr('复制')} className="absolute top-3 right-3 p-2 rounded-lg text-rail-2 hover:bg-white/10 hover:text-white" onClick={() => copy(children)}><Copy size={15} /></button></div>;

export function MePage() {
  const { me } = useBoot(), can = useCan(), { act, busy } = useAct();
  const tokens = useApi<any[]>('/me/tokens').data ?? [], [fresh, setFresh] = useState(''), [name, setName] = useState('');
  const url = `${location.origin}/mcp`, key = fresh || tr('你的令牌');
  return (
    <Page title={tr('接入 AI 工具')} sub={tr('让 Claude Code、Codex 直接领任务、报进度、查知识库，也能替你提需求、排期、派工，把新方向的进展发到探索里。能做什么和你在网页上一样。')}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div>
          <Section title={tr('1. 建一个访问令牌')}>
            <div className="card p-5 sm:p-6">
              <form className="flex gap-2 items-end" onSubmit={async (e) => { e.preventDefault(); const r = await act(() => api('POST', '/me/tokens', { name })); if (r) { setFresh(r.token); setName(''); } }}><div className="flex-1"><Field label={tr('用在哪里')}><input className="field" placeholder={tr('比如：公司电脑 Claude Code')} maxLength={50} value={name} onChange={(e) => setName(e.target.value)} /></Field></div><Btn type="submit" kind="primary"  busy={busy} disabled={!name.trim()} icon={<Plus size={16} />}>{tr('新建')}</Btn></form>
              {fresh && <div className="mt-4 rounded-2xl bg-jump-soft p-5"><p className="font-medium text-jump mb-2">{tr('只显示这一次，现在就复制。它等于你的账号，不要发给别人。')}</p><Code>{fresh}</Code></div>}
              {!!tokens.length && <ul className="rows mt-4 border-t border-line">{tokens.map((t) => <li key={t.id} className="flex items-center gap-3 py-2.5"><span className="min-w-0 flex-1"><span className="font-medium">{t.name}</span><span className="block text-[13px] text-ink-2"><span className="font-mono">{t.hint}</span> · {t.last_used_at ? <>{tr('最近使用')} <When at={t.last_used_at} /></> : tr('还没用过')}</span></span><Btn size="sm" kind="danger" onClick={() => act(() => api('DELETE', `/me/tokens/${t.id}`), tr('令牌已作废'))}>{tr('作废')}</Btn></li>)}</ul>}
            </div>
          </Section>
          <Section title={tr('2. 在 Claude Code 里添加')}><Code>{`claude mcp add --transport http youxu ${url} --header "Authorization: Bearer ${key}"`}</Code></Section>
          <Section title={tr('或者在 Codex 里添加')}><p className="mb-2 text-ink-2">{tr('写进')} <code className="font-mono text-[13px]">~/.codex/config.toml</code>{tr('，再把令牌设成环境变量')} <code className="font-mono text-[13px]">YOUXU_TOKEN</code>{tr('。')}</p><Code>{`[mcp_servers.youxu]\nurl = "${url}"\nbearer_token_env_var = "YOUXU_TOKEN"`}</Code></Section>
          <Section title={tr('3. 把规矩写进项目的 CLAUDE.md 或 AGENTS.md')}><Code>{tr('## 项目管理\n- 开工前用 youxu 的 my_queue 看手上有哪几件，用 get_task 读说明，有附件就用 read_attachment 读完，先看 similar_experience 里以前同类问题的办法，再用 find_experience、search_knowledge 查。\n- 开工后先用 update_task 报一次进度，之后每做完一步就报一次：给出百分比，再用一两句大白话写刚做完什么、接下来做什么。提需求的人会直接看到。有截图或前后对比图就带上：用 upload_image 传图，再把 file_id 填进 update_task 的 images。\n- 可以同时做几件，每件分别报自己的进度。安排工作时先用 list_people 看谁有空，用 estimate_basis 看以往实际用时，工期写明依据。\n- 工具说“还没有执行”时，把影响告诉我，我同意了再确认。\n- 做的过程中发现别的问题，用 create_request 提需求，不要顺手改。\n- 做完先提交代码，用 save_asset 登记源码位置和版本，用 save_doc 写下方案和踩过的坑，最后 submit_task，把这次的经验写进 experience。照以前的经验解决了，用 rate_experience 记一下。\n- 做完了、代码进了主线、只等发版的，用 ready_for_release 标成“已完成 · 待发版”，不要标成卡住；版本发布后用 mark_released。\n- 在试新方向时，有了进展、有意思的结果或踩过的坑，用 post_exploration 发到对应的探索方向，写给没参与的同事看，能放图和短视频就放。')}</Code></Section>
          {can('task.work') && <p className="text-ink-2">{tr('配好以后，在任务里点“交给 AI 做”，把复制的话贴给它就能开工。')}</p>}
        </div>
        <aside>
          <Section title={tr('我的账号')}><div className="card p-5 sm:p-6 space-y-3"><p><b className="font-semibold">{me.name}</b>{tr('MePage.tsx#jsx|（')}{me.username}{tr('）')}<br /><span className="text-ink-2">{me.roles.join(tr('、'))}</span></p><div className="flex flex-wrap gap-2"><Link to="/versions" className="md:hidden inline-flex items-center h-8 px-3 rounded-[10px] border border-line-strong text-[13px] font-medium hover:bg-sunken">{tr('MePage.tsx#jsx|软件版本')}</Link><Btn size="sm" onClick={toggleTheme}>{tr('切换深浅色')}</Btn>{can('admin') && <Link to="/admin" className="inline-flex items-center h-8 px-3 rounded-[10px] border border-line-strong text-[13px] font-medium hover:bg-sunken">{tr('管理后台')}</Link>}<Btn size="sm" onClick={logout}>{tr('退出登录')}</Btn></div></div></Section>
          <Section title={tr('修改密码')}><form className="card p-5 sm:p-6 space-y-3" onSubmit={async (e) => { e.preventDefault(); const el = e.currentTarget; if (await act(() => api('POST', '/me/password', Object.fromEntries(new FormData(el))), tr('密码已更新，其他设备要重新登录'))) el.reset(); }}>
            <input type="text" hidden autoComplete="username" readOnly value={me.username} /><Field label={tr('当前密码')}><Secret name="old" autoComplete="current-password" required /></Field><Field label={tr('新密码')} hint={tr('至少 8 位')}><Secret name="next" minLength={8} autoComplete="new-password" required /></Field><Btn type="submit" busy={busy}>{tr('更新密码')}</Btn></form></Section>
          {!tokens.length && !fresh && <Empty>{tr('不用 AI 编程工具的话，这一页可以跳过。')}</Empty>}
        </aside>
      </div>
    </Page>
  );
}
