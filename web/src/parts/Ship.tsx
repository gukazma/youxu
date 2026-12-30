/** 待发版：标记、改计划、标成已发布。 */
import { tr } from '../../../shared/i18n.ts';
import { PackageCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, useAct, useApi, type Task } from '../lib.ts';
import { Btn, Chip, Dialog, Field, MdBox, Pick, Section, TaskChip, uploading } from '../ui.tsx';

interface Product { key: string; name: string; versions: string[] }
export const planOf = (t: Task) => [t.release_name, t.release_to].filter(Boolean).join(' ');

/** 第一次标、验证时直接标、改计划，都是这一个窗口。 */
export function ReadyDialog({ t, open, onClose }: { t: Task; open: boolean; onClose: () => void }) {
  const again = t.status === 'ready', products = useApi<Product[]>(open ? '/tasks/products' : null).data ?? [], { act, busy } = useAct();
  const [note, setNote] = useState(''), [product, setProduct] = useState(''), [version, setVersion] = useState('');
  useEffect(() => { if (open) { setNote(t.result_note); setProduct(t.release_product ?? ''); setVersion(t.release_to); } }, [open]);
  const save = async () => { if (await act(() => api('POST', `/tasks/${t.id}/ready`, { note, product: product || null, version }), again ? tr('已保存') : tr('已标成待发版'))) onClose(); };
  return (
    <Dialog open={open} onClose={onClose} title={again ? tr('发版计划') : tr('已完成，待发版')} width={600}>
      <div className="space-y-4">
        {!again && <p className="text-ink-2">{tr('做完了，代码也进了主线，只等下个版本发出去。标了以后不占手上的名额，提需求的人会看到“已完成 · 待发版”。')}</p>}
        <div><span className="block font-medium mb-1.5">{tr('做了什么，代码在哪里')}</span><MdBox label={tr('做了什么，代码在哪里')} autoFocus={!again} rows={4} value={note} onChange={setNote} /></div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label={tr('随哪个产品发')}><Pick value={product} empty={tr('还不确定')} options={products.map((p) => [p.key, p.name])} onChange={setProduct} /></Field>
          <Field label={tr('预计哪个版本')}><input className="field" list="ship-to" maxLength={200} placeholder={tr('比如 3.4.612，可以不填')} value={version} onChange={(e) => setVersion(e.target.value)} /><datalist id="ship-to">{products.find((p) => p.key === product)?.versions.map((v) => <option key={v} value={v} />)}</datalist></Field>
        </div>
        <p className="text-[13px] text-ink-3">{tr('产品和版本都填准了，版本页出现这一版后会自动转成“已发布”。没填的，到时候点一下就行。')}</p>
        <div className="flex justify-end gap-2"><Btn onClick={onClose}>{tr('取消')}</Btn><Btn kind="primary" busy={busy} disabled={!note.trim() || uploading(note)} onClick={save}>{again ? tr('保存') : tr('标成待发版')}</Btn></div>
      </div>
    </Dialog>
  );
}
/** 一次可以标好几件。 */
export function ReleaseDialog({ list, open, onClose }: { list: Task[]; open: boolean; onClose: () => void }) {
  const products = useApi<Product[]>(open ? '/tasks/products' : null).data ?? [], { act, busy } = useAct(), [version, setVersion] = useState(''), [off, setOff] = useState<number[]>([]);
  useEffect(() => { if (open) { const h = new Set(list.map((t) => t.release_hint)); setVersion(h.size === 1 ? list[0]?.release_hint ?? (list.length === 1 ? planOf(list[0]) : '') : ''); setOff([]); } }, [open]);
  const ids = list.filter((t) => !off.includes(t.id)).map((t) => t.id);
  const save = async () => { if (await act(() => api('POST', '/tasks/release', { ids, version }), ids.length > 1 ? tr('{0} 件都标成已发布了', ids.length) : tr('已标成已发布'))) onClose(); };
  return (
    <Dialog open={open} onClose={onClose} title={tr('标成已发布')} width={560}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label={tr('随哪个版本发布的')}><input className="field" required autoFocus list="shipped" maxLength={200} value={version} onChange={(e) => setVersion(e.target.value)} /><datalist id="shipped">{products.flatMap((p) => p.versions.map((v) => <option key={p.key + v} value={`${p.name} ${v}`} />))}</datalist></Field>
        {list.length > 1 && <div><span className="block font-medium mb-1.5">{tr('这一版里有哪几件')}</span><ul className="card rows max-h-[40vh] !overflow-y-auto">{list.map((t) => <li key={t.id}><label className="row flex gap-3 px-4 py-2.5 cursor-pointer"><input type="checkbox" className="mt-[3px]" checked={!off.includes(t.id)} onChange={() => setOff((o) => (o.includes(t.id) ? o.filter((x) => x !== t.id) : [...o, t.id]))} /><span className="min-w-0 break-words">{t.title}<span className="block text-[13px] text-ink-3">{[t.assignee_name, planOf(t) && tr('预计 {0}', planOf(t))].filter(Boolean).join(' · ')}</span></span></label></li>)}</ul></div>}
        <p className="text-[13px] text-ink-3">{tr('提需求的人会收到通知，并去验收。')}</p>
        <div className="flex justify-end gap-2"><Btn onClick={onClose}>{tr('取消')}</Btn><Btn type="submit" kind="primary" busy={busy} disabled={!version.trim() || !ids.length}>{tr('已发布')}</Btn></div>
      </form>
    </Dialog>
  );
}
/** 排在手上的活后面，单独一组。 */
export function Waiting({ list, who, className }: { list: (Task & { can_release?: boolean })[]; who?: boolean; className?: string }) {
  const [open, setOpen] = useState(false), can = list.filter((t) => t.can_release !== false);
  if (!list.length) return null;
  return (
    <Section title={tr('已完成，待发版')} count={list.length} className={className} right={!!can.length && <Btn size="sm" icon={<PackageCheck size={15} />} onClick={() => setOpen(true)}>{tr('发布了')}</Btn>}>
      <ul className="card rows">{list.map((t) => <li key={t.id}><Link to={`/task/${t.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 row px-5 py-3"><span className="min-w-0 flex-1 basis-[60%] break-words"><span className="font-medium">{t.title}</span><span className="block text-[13px] text-ink-2">{[who && t.assignee_name, t.project_name, planOf(t) ? tr('预计随 {0} 发布', planOf(t)) : tr('等下个版本')].filter(Boolean).join(' · ')}</span></span>{t.release_hint && <Chip tone="info">{t.release_hint} {tr('已发布，待确认')}</Chip>}<TaskChip t={t} /></Link></li>)}</ul>
      <ReleaseDialog list={can} open={open} onClose={() => setOpen(false)} />
    </Section>
  );
}
