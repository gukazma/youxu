import { tr } from '../../../shared/i18n.ts';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, bytes, copy, full, useAct, useApi, useBoot } from '../lib.ts';
import { Avatar, Btn, Chip, Choice, cx, Dialog, Empty, Field, Loading, Page, Secret, Section, Tabs, When } from '../ui.tsx';
import { BRANDS, type Brand } from '../../../shared/releases.ts';

type Tab = 'users' | 'roles' | 'rules' | 'releases' | 'ai' | 'backup' | 'trash' | 'log';
export function Admin() {
  const [sp, setSp] = useSearchParams(), tab = (sp.get('tab') as Tab) || 'users';
  return (
    <Page title={tr('管理后台')} sub={tr('版本 {0}', useBoot().version)}>
      <Tabs<Tab> value={tab} onChange={(t) => setSp({ tab: t }, { replace: true })} items={[{ key: 'users', label: tr('Admin.tsx#str|账号') }, { key: 'roles', label: tr('角色和权限') }, { key: 'rules', label: tr('排期规则') }, { key: 'releases', label: tr('软件版本') }, { key: 'ai', label: 'AI' }, { key: 'backup', label: tr('备份') }, { key: 'trash', label: tr('回收站') }, { key: 'log', label: tr('操作记录') }]} />
      {tab === 'users' ? <Users /> : tab === 'roles' ? <Roles /> : tab === 'rules' ? <Rules /> : tab === 'releases' ? <Versions /> : tab === 'ai' ? <Ai /> : tab === 'backup' ? <Backup /> : tab === 'trash' ? <Trash /> : <Log />}
    </Page>
  );
}
interface Role { id: number; key: string; name: string; description: string; perms: string[]; builtin: number; members: number }
interface RoleData { perms: { key: string; name: string; group: string }[]; roles: Role[] }

function Users() {
  const q = useApi<any[]>('/admin/users'), roles = useApi<RoleData>('/admin/roles').data?.roles ?? [], [edit, setEdit] = useState<any>(null);
  if (!q.data) return <Loading q={q} />;
  return (
    <Section title={tr('账号')} count={q.data.filter((u) => u.active).length} right={<Btn icon={<Plus size={16} />} kind="primary" onClick={() => setEdit({})}>{tr('新增账号')}</Btn>}>
      <ul className="card rows">{q.data.map((u) => <li key={u.id}><button type="button" onClick={() => setEdit(u)} className={cx('w-full text-left flex flex-wrap items-center gap-x-4 gap-y-1 row px-5 py-3.5', !u.active && 'opacity-60')}><Avatar name={u.name} size={36} /><span className="w-40 min-w-0"><span className="font-medium">{u.name}</span><span className="block text-[13px] text-ink-2 truncate">{u.username}{u.title && ` · ${u.title}`}</span></span><span className="flex flex-wrap gap-1.5 flex-1">{u.active ? roles.filter((r) => u.role_ids.includes(r.id)).map((r) => <Chip key={r.id}>{r.name}</Chip>) : <Chip>{tr('已停用')}</Chip>}</span><span className="text-[13px] text-ink-3">{u.last_login_at ? <><When at={u.last_login_at} />{tr('登录过')}</> : tr('还没登录过')}</span></button></li>)}</ul>
      <Dialog open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? tr('编辑 {0}', edit.name) : tr('新增账号')}>{edit && <UserForm u={edit} roles={roles} onDone={() => setEdit(null)} />}</Dialog>
    </Section>
  );
}
function UserForm({ u, roles, onDone }: { u: any; roles: Role[]; onDone: () => void }) {
  const [f, set] = useState({ username: u.username ?? '', name: u.name ?? '', title: u.title ?? '', password: '', role_ids: (u.role_ids ?? []) as number[] }), { act, busy } = useAct(), up = (o: Partial<typeof f>) => set((x) => ({ ...x, ...o }));
  const send = (body: object, ok: string) => act(() => (u.id ? api('PATCH', `/admin/users/${u.id}`, body) : api('POST', '/admin/users', body)), ok).then((r) => { if (r) onDone(); });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const { username, password, ...rest } = f; void send({ ...rest, ...(u.id ? {} : { username }), ...(password ? { password } : {}) }, tr('已保存')); }}>
      <div className="grid sm:grid-cols-2 gap-4"><Field label={tr('姓名')}><input className="field" required autoFocus value={f.name} onChange={(e) => up({ name: e.target.value })} /></Field><Field label={tr('职务')}><input className="field" value={f.title} onChange={(e) => up({ title: e.target.value })} /></Field><Field label={tr('用户名')}><input className="field" required disabled={!!u.id} autoComplete="off" value={f.username} onChange={(e) => up({ username: e.target.value })} /></Field><Field label={u.id ? tr('重置密码') : tr('初始密码')} hint={u.id ? tr('不改就留空。对方下次登录要重设。') : tr('至少 8 位。对方首次登录要重设。')}><Secret autoComplete="new-password" minLength={8} required={!u.id} value={f.password} onChange={(e) => up({ password: e.target.value })} /></Field></div>
      <fieldset><legend className="font-medium mb-1.5">{tr('角色，可以选多个')}</legend><div className="space-y-1">{roles.map((r) => <label key={r.id} className="flex gap-2.5 rounded-lg px-2 py-1.5 hover:bg-sunken cursor-pointer"><input type="checkbox" className="mt-[3px]" checked={f.role_ids.includes(r.id)} onChange={(e) => up({ role_ids: e.target.checked ? [...f.role_ids, r.id] : f.role_ids.filter((x) => x !== r.id) })} /><span><span className="font-medium">{r.name}</span><span className="block text-[13px] text-ink-2">{r.description}</span></span></label>)}</div></fieldset>
      <div className="flex gap-2">{u.id && <Btn kind="danger" busy={busy} onClick={() => send({ active: !u.active }, u.active ? tr('账号已停用') : tr('账号已启用'))}>{u.active ? tr('停用账号') : tr('重新启用')}</Btn>}<span className="flex-1" /><Btn onClick={onDone}>{tr('取消')}</Btn><Btn type="submit" kind="primary" busy={busy} disabled={!f.role_ids.length}>{tr('保存')}</Btn></div>
    </form>
  );
}
function Roles() {
  const q = useApi<RoleData>('/admin/roles'), [edit, setEdit] = useState<Partial<Role> | null>(null);
  if (!q.data) return <Loading q={q} />;
  return (
    <Section title={tr('角色')} right={<Btn icon={<Plus size={16} />} onClick={() => setEdit({ perms: [] })}>{tr('新增角色')}</Btn>}>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{q.data.roles.map((r) => <li key={r.id}><button type="button" onClick={() => setEdit(r)} className="card lift w-full h-full text-left p-5"><span className="flex justify-between"><b className="font-semibold text-[15px]">{r.name}</b><span className="text-[13px] text-ink-3 num">{r.members} {tr('人', r.members)}</span></span><span className="block text-ink-2 mt-0.5">{r.description}</span><span className="block text-[13px] text-ink-3 mt-2">{r.perms.length} {tr('项权限', r.perms.length)}</span></button></li>)}</ul>
      <Dialog open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? tr('编辑“{0}”', edit.name) : tr('新增角色')} width={600}>{edit && <RoleForm r={edit} all={q.data.perms} onDone={() => setEdit(null)} />}</Dialog>
    </Section>
  );
}
function RoleForm({ r, all, onDone }: { r: Partial<Role>; all: RoleData['perms']; onDone: () => void }) {
  const [f, set] = useState({ name: r.name ?? '', description: r.description ?? '', perms: r.perms ?? [] }), { act, busy } = useAct();
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act(() => (r.id ? api('PATCH', `/admin/roles/${r.id}`, f) : api('POST', '/admin/roles', f)), tr('已保存，立即生效'))) onDone(); }}>
      <div className="grid sm:grid-cols-[180px_minmax(0,1fr)] gap-4"><Field label={tr('名称')}><input className="field" required value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field><Field label={tr('说明')}><input className="field" value={f.description} onChange={(e) => set({ ...f, description: e.target.value })} /></Field></div>
      <div className="grid sm:grid-cols-2 gap-x-6 gap-y-4">{[...new Set(all.map((p) => p.group))].map((g) => <fieldset key={g}><legend className="font-medium mb-1">{g}</legend>{all.filter((p) => p.group === g).map((p) => <label key={p.key} className="flex items-center gap-2.5 py-1 cursor-pointer"><input type="checkbox" checked={f.perms.includes(p.key)} onChange={(e) => set({ ...f, perms: e.target.checked ? [...f.perms, p.key] : f.perms.filter((x) => x !== p.key) })} />{p.name}</label>)}</fieldset>)}</div>
      <div className="flex gap-2">{r.id && !r.builtin && <Btn kind="danger" onClick={async () => { if (await act(() => api('DELETE', `/admin/roles/${r.id}`), tr('角色已删除'))) onDone(); }}>{tr('删除角色')}</Btn>}<span className="flex-1" /><Btn onClick={onDone}>{tr('取消')}</Btn><Btn type="submit" kind="primary" busy={busy}>{tr('保存')}</Btn></div>
    </form>
  );
}
function Rules() {
  const q = useApi<any>('/admin/settings'), { act, busy } = useAct(), [f, set] = useState<any>(null);
  useEffect(() => { if (q.data && !f) set({ team_name: q.data.team_name, wip_limit: q.data.wip_limit, strict_order: q.data.strict_order }); }, [q.data]);
  if (!f) return <Loading q={q} />;
  return (
    <form className="card p-5 sm:p-7 max-w-[660px] space-y-6" onSubmit={(e) => { e.preventDefault(); void act(() => api('PATCH', '/admin/settings', f), tr('已保存')); }}>
      <Field label={tr('团队名称')}><input className="field" maxLength={50} value={f.team_name} onChange={(e) => set({ ...f, team_name: e.target.value })} /></Field>
      <div><span className="block font-medium mb-1">{tr('每人同时最多做几件')}</span><Choice label={tr('每人同时最多做几件')} value={String(f.wip_limit)} onChange={(v) => set({ ...f, wip_limit: Number(v) })} items={[['1', tr('1 件')], ['2', tr('2 件')], ['3', tr('3 件')], ['5', tr('5 件')], ['8', tr('8 件')]]} /><p className="text-[13px] text-ink-3 mt-1">{tr('默认 5 件。每件分别报进度，预计日期也按能同时做几件来推算。')}</p></div>
      <label className="flex gap-2.5 cursor-pointer"><input type="checkbox" className="mt-[3px]" checked={f.strict_order} onChange={(e) => set({ ...f, strict_order: e.target.checked })} /><span><span className="font-medium">{tr('必须按顺序开始')}</span><span className="block text-[13px] text-ink-3">{tr('默认不开，顺序只是提醒先做哪件。开启后，前面的没开始，后面的就不能开始，急事走插队。')}</span></span></label>
      <Btn type="submit" kind="primary" busy={busy}>{tr('保存')}</Btn>
    </form>
  );
}
interface VersionSettings { brands: { brand: Brand; public: boolean; synced_at: string | null; error: string; count: number }[]; robots: { id: number; name: string; hint: string; brands: Brand[]; last_at: string | null; last_error: string }[] }
function Versions() {
  const q = useApi<VersionSettings>('/admin/releases'), { act, busy } = useAct(), [open, setOpen] = useState<Brand | null>(null), [add, setAdd] = useState(false);
  if (!q.data) return <Loading q={q} />;
  const link = (b: Brand) => `${location.origin}/v/${BRANDS[b].path}`;
  return (
    <>
      <Section title={tr('给客户看的版本页')} right={<Btn busy={busy} onClick={() => act(() => api('POST', '/admin/releases/sync'), tr('已经是最新的了'))}>{tr('现在同步')}</Btn>}>
        <p className="text-ink-2 mb-3">{tr('两个品牌各一页，互不相提。客户不用登录，填自己的版本就知道是不是最新、差了哪些更新。只显示公测版和稳定版。Nimbus 那一页只有英文。')}</p>
        <ul className="card rows">{q.data.brands.map((b) => <li key={b.brand} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
          <span className="min-w-0 flex-1 basis-[260px]"><span className="flex items-center gap-2"><b className="font-semibold">{BRANDS[b.brand].label}</b><Chip tone={b.public ? 'brand' : 'plain'}>{b.public ? tr('已公开') : tr('没有公开')}</Chip></span><span className="block font-mono text-[13px] text-ink-2 break-all mt-0.5">{link(b.brand)}</span>
            <span className={cx('block text-[13px]', b.error ? 'text-bad' : 'text-ink-3')}>{b.error ? tr('上一次没读到清单，会自动再试。') : ''}{b.synced_at ? <>{tr('存了')} {b.count} {tr('个版本，', b.count)}<When at={b.synced_at} />{tr('同步')}</> : !b.error && tr('还没同步过')}</span></span>
          <span className="flex flex-wrap gap-2">{b.public && <Btn size="sm" onClick={() => copy(link(b.brand))}>{tr('复制链接')}</Btn>}<a href={link(b.brand)} target="_blank" rel="noreferrer" className="inline-flex items-center h-8 px-3 rounded-[10px] border border-line-strong text-[13px] font-medium hover:bg-sunken">{b.public ? tr('打开') : tr('预览')}</a>{b.public ? <Btn size="sm" kind="danger" busy={busy} onClick={() => act(() => api('PATCH', '/admin/releases', { brand: b.brand, public: false }), tr('已经关闭，外面打不开了'))}>{tr('关闭')}</Btn> : <Btn size="sm" kind="primary" onClick={() => setOpen(b.brand)}>{tr('对外公开')}</Btn>}</span></li>)}</ul>
      </Section>
      <Section title={tr('群机器人')} count={q.data.robots.length || undefined} right={<Btn icon={<Plus size={16} />} onClick={() => setAdd(true)}>{tr('添加')}</Btn>}>
        <p className="text-ink-2 mb-3">{tr('发了新的公测版或稳定版，自动把更新说明发到企业微信群。站内的铃铛通知所有人都会收到，不用设置。')}</p>
        {q.data.robots.length ? <ul className="card rows">{q.data.robots.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3"><span className="min-w-0 flex-1 basis-[200px]"><span className="font-medium break-words">{r.name}</span> <span className="font-mono text-[13px] text-ink-3">{r.hint}</span><span className={cx('block text-[13px]', r.last_error ? 'text-bad' : 'text-ink-2')}>{r.brands.map((b) => BRANDS[b].label).join(tr('、'))} · {r.last_error || (r.last_at ? <><When at={r.last_at} />{tr('发过')}</> : tr('还没发过'))}</span></span><Btn size="sm" busy={busy} onClick={() => act(() => api('POST', `/admin/robots/${r.id}/test`), tr('发出去了，去群里看看'))}>{tr('发一条试试')}</Btn><Btn size="sm" kind="danger" onClick={() => act(() => api('DELETE', `/admin/robots/${r.id}`), tr('已删除'))}>{tr('删除')}</Btn></li>)}</ul> : <Empty>{tr('还没有机器人。在企业微信群里点右上角，添加“群机器人”，把它的 Webhook 地址粘贴进来。')}</Empty>}
      </Section>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={tr('公开{0}的版本页？', open ? BRANDS[open].label : '')}>{open && <><p className="text-ink-2">{tr('公开以后，任何拿到链接的人都能打开，不用登录。里面是公测版和稳定版的版本号、日期和更新说明，没有内测版，也看不到“有序”里的其他内容。随时可以关掉。')}</p><p className="font-mono text-[13px] break-all mt-3 rounded-xl bg-sunken px-4 py-3">{link(open)}</p><div className="flex justify-end gap-2 mt-5"><Btn onClick={() => setOpen(null)}>{tr('取消')}</Btn><Btn kind="primary" busy={busy} onClick={async () => { if (await act(() => api('PATCH', '/admin/releases', { brand: open, public: true }), tr('已经公开'))) setOpen(null); }}>{tr('对外公开')}</Btn></div></>}</Dialog>
      <Dialog open={add} onClose={() => setAdd(false)} title={tr('添加群机器人')}>{add && <RobotForm onDone={() => setAdd(false)} />}</Dialog>
    </>
  );
}
function RobotForm({ onDone }: { onDone: () => void }) {
  const [f, set] = useState({ name: '', url: '', brands: Object.keys(BRANDS) as Brand[] }), { act, busy } = useAct();
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await act(() => api('POST', '/admin/robots', f), tr('已添加'))) onDone(); }}>
      <Field label={tr('群的名字')}><input className="field" required autoFocus maxLength={50} value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>
      <Field label={tr('Webhook 地址')} hint={tr('加密后存在服务器上，保存后不再显示。拿到它的人都能往群里发消息，不要发给别人。')}><input className="field font-mono" type="password" autoComplete="off" required value={f.url} onChange={(e) => set({ ...f, url: e.target.value })} /></Field>
      <fieldset><legend className="font-medium mb-1.5">{tr('哪个品牌发版时通知')}</legend><div className="flex gap-6">{(Object.keys(BRANDS) as Brand[]).map((b) => <label key={b} className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={f.brands.includes(b)} onChange={(e) => set({ ...f, brands: e.target.checked ? [...f.brands, b] : f.brands.filter((x) => x !== b) })} />{BRANDS[b].label}</label>)}</div></fieldset>
      <div className="flex justify-end gap-2"><Btn onClick={onDone}>{tr('取消')}</Btn><Btn type="submit" kind="primary" busy={busy} disabled={!f.brands.length}>{tr('添加')}</Btn></div>
    </form>
  );
}
const PRESETS: { key: string; name: string; provider: 'anthropic' | 'openai'; base_url: string; model: string }[] = [
  { key: 'deepseek', name: 'DeepSeek', provider: 'openai', base_url: 'https://api.deepseek.com', model: 'deepseek-flash' },
  { key: 'claude', name: 'Claude', provider: 'anthropic', base_url: '', model: 'claude-opus-5-6' },
  { key: 'qwen', name: tr('通义千问'), provider: 'openai', base_url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { key: 'ollama', name: tr('本机 Ollama'), provider: 'openai', base_url: 'http://127.0.0.1:11434/v1', model: '' },
  { key: 'other', name: tr('其他兼容接口'), provider: 'openai', base_url: '', model: '' },
];
function Ai() {
  const q = useApi<any>('/admin/settings'), { act, busy } = useAct(), [f, set] = useState<any>(null), [reply, setReply] = useState('');
  useEffect(() => { if (q.data && !f) set({ ...q.data.ai, key: '' }); }, [q.data]);
  if (!f) return <Loading q={q} />;
  const preset = PRESETS.find((p) => p.provider === f.provider && (p.provider === 'anthropic' || p.base_url === f.base_url))?.key ?? 'other';
  const same = q.data.ai.provider === f.provider && q.data.ai.base_url === f.base_url, local = /127\.0\.0\.1|localhost/.test(f.base_url);
  return (
    <form className="card p-5 sm:p-7 max-w-[660px] space-y-6" onSubmit={async (e) => { e.preventDefault(); setReply(''); if (await act(() => api('POST', '/admin/ai', { provider: f.provider, base_url: f.base_url, model: f.model, key: f.key || undefined }), tr('已保存'))) set({ ...f, key: '' }); }}>
      <p className="text-ink-2">{tr('用来整理需求、拆任务、回答问题和写周报。相关的需求和文档内容会发给你选的服务商；不想发到外面，就选本机模型。')}</p>
      <div><span className="block font-medium mb-1">{tr('用哪家的模型')}</span><Choice label={tr('用哪家的模型')} value={preset} onChange={(k) => { const p = PRESETS.find((x) => x.key === k)!; set({ ...f, provider: p.provider, base_url: p.base_url, model: p.model }); }} items={PRESETS.map((p) => [p.key, p.name])} /></div>
      <Field label={f.provider === 'anthropic' ? tr('接口地址，用官方的就留空') : tr('接口地址')}><input className="field font-mono" value={f.base_url} required={f.provider === 'openai'} onChange={(e) => set({ ...f, base_url: e.target.value })} /></Field>
      <Field label={tr('模型名')}><input className="field font-mono" required value={f.model} onChange={(e) => set({ ...f, model: e.target.value })} /></Field>
      <Field label={tr('密钥')} hint={local ? tr('本机模型不用填。') : q.data.ai.has_key && same ? tr('已经保存过。不改就留空。') : tr('加密后存在服务器上，保存后不再显示。')}><input className="field font-mono" type="password" autoComplete="off" value={f.key} onChange={(e) => set({ ...f, key: e.target.value })} /></Field>
      <div className="flex gap-2"><Btn type="submit" kind="primary" busy={busy}>{tr('保存')}</Btn><Btn busy={busy} disabled={!same || !!f.key} title={tr('先保存再测试')} onClick={async () => { setReply(''); const r = await act(() => api('POST', '/admin/ai/test')); if (r) setReply(r.reply); }}>{tr('测试连接')}</Btn></div>
      {reply && <p className="rounded-lg bg-brand-soft text-brand-ink px-4 py-2.5">{tr('连接正常。模型回复：')}{reply}</p>}
    </form>
  );
}
function Backup() {
  const q = useApi<any>('/admin/settings'), { act, busy } = useAct();
  if (!q.data) return <Loading q={q} />;
  return (
    <Section title={tr('数据库备份')} count={q.data.backups.length} right={<Btn busy={busy} onClick={() => act(() => api('POST', '/admin/backup'), tr('备份好了'))}>{tr('现在备份')}</Btn>}>
      <p className="text-ink-2 mb-3 break-words">{tr('每天自动备份一次，保留最近 30 份，放在')} <code className="font-mono text-[13px]">{q.data.data_dir}</code> {tr('的 backup 文件夹。附件在 files 文件夹，不在备份里。整个 data 文件夹请定期复制到另一台机器。')}</p>
      {q.data.backups.length ? <ul className="card rows">{q.data.backups.map((b: any) => <li key={b.file} className="flex gap-4 px-4 py-2.5"><span className="font-mono text-[13px] flex-1 break-all">{b.file}</span><span className="num text-ink-2">{bytes(b.size)}</span><When at={b.at} /></li>)}</ul> : <Empty>{tr('还没有备份。')}</Empty>}
    </Section>
  );
}
function Trash() {
  const docs = useApi<any[]>('/docs?trash=1').data ?? [], assets = useApi<any[]>('/assets?trash=1').data ?? [], files = useApi<any[]>('/files').data ?? [], lessons = useApi<any[]>('/lessons?trash=1').data ?? [], { act } = useAct();
  const archives = useApi<any[]>('/archives?trash=1').data ?? [], explore = useApi<any[]>('/explore/trash').data ?? [];
  const items = [...explore.map((e) => ({ url: e.what === 'posts' ? `/explore/posts/${e.id}` : `/explore/${e.id}`, name: e.name, kind: e.what === 'posts' ? tr('探索里的分享') : tr('探索方向'), at: e.at })), ...archives.map((l) => ({ url: `/archives/${l.id}`, name: l.title, kind: tr('档案'), at: l.updated_at })), ...lessons.map((l) => ({ url: `/lessons/${l.id}`, name: l.title, kind: tr('经验'), at: l.updated_at })),...files.map((f) => ({ url: `/files/${f.id}`, name: f.name, kind: tr('附件'), at: f.created_at })),...docs.map((d) => ({ url: `/docs/${d.id}`, name: d.title, kind: tr('文档'), at: d.updated_at })), ...assets.map((a) => ({ url: `/assets/${a.id}`, name: a.name, kind: tr('源码与交付物'), at: a.updated_at }))].sort((x, y) => y.at.localeCompare(x.at));
  return <Section title={tr('回收站')} count={items.length || undefined}>{items.length ? <ul className="card rows">{items.map((i) => <li key={i.url} className="flex items-center gap-3 px-4 py-2.5"><span className="flex-1 min-w-0"><span className="font-medium break-words">{i.name}</span><span className="block text-[13px] text-ink-2">{i.kind} · <When at={i.at} /></span></span><Btn size="sm" onClick={() => act(() => api('POST', `${i.url}/restore`), tr('已恢复'))}>{tr('恢复')}</Btn></li>)}</ul> : <Empty>{tr('回收站是空的。删掉的文档、登记、附件和探索会先放在这里，不会真的丢。')}</Empty>}</Section>;
}
function Log() {
  const q = useApi<any[]>('/admin/events');
  if (!q.data) return <Loading q={q} />;
  return <Section title={tr('最近的操作')}><ul className="card rows">{q.data.map((e) => <li key={e.id} className="flex flex-wrap gap-x-4 px-4 py-2 text-[13px]"><span className="num text-ink-3 w-36">{full(e.created_at)}</span><span className="w-20 truncate">{e.who ?? tr('系统')}</span><span className="flex-1 min-w-[200px] break-words text-ink-2">{e.summary}{e.via === 'ai' && tr('（AI 工具）')}</span></li>)}</ul></Section>;
}
