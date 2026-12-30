import { tr } from '../../../shared/i18n.ts';
import { CircleAlert, CircleCheck, CircleHelp, Copy, FileText, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, copy, useAct, useApi, useBoot, useCan } from '../lib.ts';
import { Thumb } from '../media.tsx';
import { Btn, Chip, cx, Terrain, Dialog, Empty, Field, Md, Pick, When } from '../ui.tsx';

export function DocList({ docs, grid }: { docs: any[]; grid?: boolean }) {
  const { doc_categories: cat } = useBoot();
  if (!docs.length) return <Empty>{tr('还没有文档。')}</Empty>;
  if (grid) return <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{docs.map((d) => <li key={d.id}><Link to={`/doc/${d.id}`} className="card lift group overflow-hidden flex flex-col h-full"><span className="block overflow-hidden">{d.cover ? <Thumb id={d.cover.id} video={d.cover.video} className="aspect-[16/9] transition-transform duration-500 group-hover:scale-[1.035]" /> : <Tile d={d} className="aspect-[16/9]" icon={26} />}</span><span className="p-5"><span className="text-[13px] text-ink-3">{[cat[d.category], d.project_name].filter(Boolean).join(' · ')}</span><span className="font-semibold text-base leading-6 break-words block mt-1">{d.title}</span>{d.excerpt && <span className="text-[13px] text-ink-2 line-clamp-2 mt-1.5">{d.excerpt}</span>}</span></Link></li>)}</ul>;
  return <ul className="card rows">{docs.map((d) => <li key={d.id}><Link to={`/doc/${d.id}`} className="flex gap-4 row px-5 py-3.5">{d.cover ? <Thumb id={d.cover.id} video={d.cover.video} className="w-18 h-12 rounded-[10px] flex-none" /> : <Tile d={d} className="w-18 h-12 rounded-[10px] flex-none" icon={18} />}<span className="min-w-0 flex-1 self-center"><span className="flex items-baseline gap-3"><span className="font-medium min-w-0 break-words">{d.title}</span><span className="ml-auto text-[13px] text-ink-3 whitespace-nowrap">{cat[d.category]}</span></span>
    <span className="block text-[13px] text-ink-2">{[d.project_name, d.editor_name].filter(Boolean).join(' · ')} · <When at={d.updated_at} />{d.tags.map((t: string) => <span key={t} className="ml-2 text-ink-3">#{t}</span>)}</span></span></Link></li>)}</ul>;
}

/** 没有配图的文档：同一类文档用同一种地形色。 */
const Tile = ({ d, className, icon }: { d: any; className: string; icon: number }) => <Terrain seed={Math.max(0, Object.keys(useBoot().doc_categories).indexOf(d.category))} zoom="420px" className={className}><span className="absolute inset-0 flex items-center justify-center text-white/90"><FileText size={icon} strokeWidth={1.5} /></span></Terrain>;
const CHECK = { ok: [CircleCheck, 'text-ok', tr('还在')], missing: [CircleAlert, 'text-bad', tr('找不到了')], unknown: [CircleHelp, 'text-ink-3', tr('没法确认')] } as const;
export function AssetList({ assets, focus }: { assets: any[]; focus?: number }) {
  const { asset_kinds: kinds } = useBoot(), can = useCan(), [open, setOpen] = useState<number | null>(focus ?? null), [edit, setEdit] = useState<any>(null), { act, busy } = useAct();
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (focus) { setOpen(focus); ref.current?.scrollIntoView({ block: 'center' }); } }, [focus]);
  if (!assets.length) return <Empty>{tr('还没有登记。源码仓库、安装包、测试数据放在哪，都记在这里。')}</Empty>;
  return <>
    <ul className="card rows">{assets.map((a) => {
      const [Icon, color, word] = CHECK[a.check_status as keyof typeof CHECK], on = open === a.id;
      return <li key={a.id} ref={focus === a.id ? ref : undefined} className={cx(a.check_status === 'missing' && 'bg-bad-soft/40')}>
        <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : a.id)} className="w-full text-left px-4 py-3 flex gap-3 row"><Icon size={18} className={cx('mt-0.5 flex-none', color)} aria-label={word} />
          <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2"><span className="font-medium break-words">{a.name}</span>{a.version_ref && <span className="font-mono text-xs bg-sunken rounded px-1.5 py-0.5">{a.version_ref}</span>}</span><span className="block text-[13px] text-ink-2 font-mono break-all">{a.location}</span></span><span className="text-[13px] text-ink-3 whitespace-nowrap">{kinds[a.kind]}</span></button>
        {on && <div className="px-4 pb-4 sm:pl-11 space-y-3">
          <p className={cx('text-[13px]', color)}>{a.check_message || tr('还没检查过')}{a.checked_at && <> · <When at={a.checked_at} />{tr('检查')}</>}</p>
          {a.description && <Md>{a.description}</Md>}{a.build_notes && <div><p className="font-medium mb-1">{tr('怎么编译和运行')}</p><Md>{a.build_notes}</Md></div>}
          <p className="text-[13px] text-ink-2">{[a.project_name, a.owner_name && tr('{0}保管', a.owner_name)].filter(Boolean).join(' · ')}</p>
          <div className="flex flex-wrap gap-2"><Btn size="sm" icon={<Copy size={14} />} onClick={() => copy(a.location)}>{tr('复制位置')}</Btn><Btn size="sm" busy={busy} icon={<RefreshCw size={14} />} onClick={() => act(() => api('POST', `/assets/${a.id}/check`), tr('检查完了'))}>{tr('现在检查')}</Btn>{can('asset.edit') && <><Btn size="sm" onClick={() => setEdit(a)}>{tr('编辑')}</Btn><Btn size="sm" kind="danger" onClick={() => act(() => api('DELETE', `/assets/${a.id}`), tr('已移到回收站，管理员可以找回'))}>{tr('删除')}</Btn></>}</div>
        </div>}
      </li>; })}</ul>
    <Dialog open={!!edit} onClose={() => setEdit(null)} title={tr('编辑登记')} width={620}>{edit && <AssetForm asset={edit} onDone={() => setEdit(null)} />}</Dialog>
  </>;
}
export function AssetForm({ asset, projectId, onDone }: { asset?: any; projectId?: number; onDone: () => void }) {
  const { asset_kinds: kinds, people, me } = useBoot(), projects = useApi<any[]>('/projects').data ?? [], { act, busy } = useAct();
  const [f, set] = useState({ name: asset?.name ?? '', kind: asset?.kind ?? 'repo', location: asset?.location ?? '', version_ref: asset?.version_ref ?? '', build_notes: asset?.build_notes ?? '', description: asset?.description ?? '', project_id: asset?.project_id ?? projectId ?? null, owner_id: asset?.owner_id ?? me.id });
  const up = (o: Partial<typeof f>) => set((x) => ({ ...x, ...o })), repo = f.kind === 'repo';
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); const r = await act(() => (asset ? api('PATCH', `/assets/${asset.id}`, f) : api('POST', '/assets', f)), tr('已登记')); if (r) onDone(); }}>
      <div className="grid sm:grid-cols-[minmax(0,1fr)_150px] gap-4"><Field label={tr('名称')}><input className="field" required autoFocus maxLength={200} value={f.name} onChange={(e) => up({ name: e.target.value })} /></Field><Field label={tr('类型')}><Pick value={f.kind} options={Object.entries(kinds)} onChange={(kind) => up({ kind })} /></Field></div>
      <Field label={tr('放在哪里')} hint={repo ? tr('Git 地址，或服务器上能访问的文件夹。不要带账号密码。') : tr('服务器能访问的路径、共享盘路径或下载链接。')}><input className="field font-mono" required value={f.location} onChange={(e) => up({ location: e.target.value })} /></Field>
      <Field label={repo ? tr('交付时的分支、标签或提交号') : tr('版本')} hint={repo ? tr('建议给每次交付打标签，系统会检查它还在不在。') : undefined}><input className="field font-mono" value={f.version_ref} onChange={(e) => up({ version_ref: e.target.value })} /></Field>
      <Field label={tr('怎么编译和运行')} hint={tr('环境版本、命令、要注意的地方')}><textarea className="field" rows={4} value={f.build_notes} onChange={(e) => up({ build_notes: e.target.value })} /></Field>
      <Field label={tr('说明')}><textarea className="field" rows={2} value={f.description} onChange={(e) => up({ description: e.target.value })} /></Field>
      <div className="grid sm:grid-cols-2 gap-4"><Field label={tr('项目')}><Pick value={f.project_id} empty={tr('不属于项目')} options={projects.map((p) => [p.id, p.name])} onChange={(v) => up({ project_id: v ? Number(v) : null })} /></Field><Field label={tr('保管人')} hint={tr('找不到时会通知他')}><Pick value={f.owner_id} empty={tr('Library.tsx|没有')} options={people.filter((p) => p.active).map((p) => [p.id, p.name])} onChange={(v) => up({ owner_id: v ? Number(v) : null })} /></Field></div>
      <div className="flex justify-end gap-2"><Btn onClick={onDone}>{tr('取消')}</Btn><Btn type="submit" kind="primary" busy={busy}>{busy ? tr('正在检查位置') : tr('保存并检查')}</Btn></div>
    </form>
  );
}
export { Chip };
