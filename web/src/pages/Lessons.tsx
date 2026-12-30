import { tr } from '../../../shared/i18n.ts';
import { Pencil, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, useAct, useApi, useCan } from '../lib.ts';
import { Btn, Chip, Choice, cx, Empty, Field, Loading, Md, Meta, Page, Section, When } from '../ui.tsx';

export interface Lesson { id: number; kind: string; title: string; symptom: string; cause: string; fix: string; signals: string[]; fixed_version: string; tech_note?: string; has_tech: boolean; status: 'draft' | 'ready'; task_id: number | null; request_id: number | null; owner_id: number | null; owner_name: string | null; helped: number; missed: number; updated_at: string }
const KINDS: [string, string][] = [['bug', tr('缺陷')], ['request', tr('需求')], ['howto', tr('用法和配置')]], nameOf = (k: string) => KINDS.find((x) => x[0] === k)?.[1] ?? k;

export function LessonList({ list }: { list: Lesson[] }) {
  if (!list.length) return <Empty>{tr('还没有经验。每件事验证通过后，会自动整理成一条。')}</Empty>;
  return <ul className="card rows">{list.map((l) => <li key={l.id}><Link to={`/lesson/${l.id}`} className="row block px-5 py-3.5"><span className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="font-medium break-words">{l.title}</span>{l.status === 'draft' && <Chip tone="jump">{tr('等确认')}</Chip>}{l.fixed_version && <Chip>{l.fixed_version} {tr('修好')}</Chip>}</span><span className="block text-[13px] text-ink-2 line-clamp-2">{l.symptom}</span><span className="block text-[13px] text-ink-3">{nameOf(l.kind)}{l.helped > 0 && tr(' · 帮上 {0} 次', l.helped)}</span></Link></li>)}</ul>;
}
export function LessonPage() { const { id } = useParams(); return id === 'new' ? <Edit /> : <View key={id} id={Number(id)} />; }
function View({ id }: { id: number }) {
  const q = useApi<Lesson>(`/lessons/${id}`), can = useCan(), nav = useNavigate(), { act, busy } = useAct(), [edit, setEdit] = useState(false);
  if (!q.data) return <Loading q={q} />;
  const l = q.data; if (edit || l.status === 'draft') return <Edit l={l} onDone={() => setEdit(false)} />;
  const Part = ({ title, text }: { title: string; text: string }) => text ? <div className="mb-6 last:mb-0"><h2 className="font-semibold mb-1.5">{title}</h2><Md>{text}</Md></div> : null;
  return (
    <Page title={l.title} sub={tr('经验 · {0}', nameOf(l.kind))} actions={can('kb.edit') && <Btn icon={<Pencil size={14} />} onClick={() => setEdit(true)}>{tr('编辑')}</Btn>}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div>
          <article className="card px-5 sm:px-8 py-7 mb-5 text-[15px] leading-[1.85]"><Part title={tr('现象')} text={l.symptom} /><Part title={tr('怎么解决')} text={l.fix} /><Part title={tr('原因')} text={l.cause} /></article>
          <div className="flex flex-wrap items-center gap-2 mb-9"><span className="text-ink-2 mr-1">{tr('照着做解决了吗？')}</span><Btn icon={<ThumbsUp size={15} />} busy={busy} onClick={() => act(() => api('POST', `/lessons/${id}/used`, { ok: true }), tr('记下了，会排得更靠前'))}>{tr('解决了')}</Btn><Btn icon={<ThumbsDown size={15} />} busy={busy} onClick={() => act(() => api('POST', `/lessons/${id}/used`, { ok: false }), tr('记下了，会往后排'))}>{tr('没用')}</Btn></div>
          {l.tech_note && <Section title={tr('技术备注')}><div className="card px-5 sm:px-8 py-6"><Md>{l.tech_note}</Md></div><p className="text-[13px] text-ink-3 mt-2">{tr('只有能看源码的人看得到，反馈助手读不到。')}</p></Section>}
        </div>
        <aside><Section title={tr('信息')}><div className="card p-5"><Meta rows={[[tr('帮上'), tr('{0} 次', l.helped)], [tr('没帮上'), l.missed > 0 && tr('{0} 次', l.missed)], [tr('修好的版本'), l.fixed_version], [tr('认出它的词'), l.signals.join(tr('、'))], [tr('来自'), l.task_id && <Link className="link" to={`/task/${l.task_id}`}>T-{l.task_id}</Link>], [tr('谁整理的'), l.owner_name ?? tr('系统自带')], [tr('最近修改'), <When at={l.updated_at} />]]} /></div></Section>
          {can('kb.edit') && <Btn size="sm" kind="danger" onClick={async () => { if (await act(() => api('DELETE', `/lessons/${id}`), tr('已移到回收站，管理员可以找回'))) nav('/kb'); }}>{tr('删除')}</Btn>}</aside>
      </div>
    </Page>
  );
}
function Edit({ l, onDone }: { l?: Lesson; onDone?: () => void }) {
  const nav = useNavigate(), can = useCan(), { act, busy } = useAct(), draft = l?.status === 'draft';
  const [f, set] = useState({ kind: l?.kind ?? 'bug', title: l?.title ?? '', symptom: l?.symptom ?? '', cause: l?.cause ?? '', fix: l?.fix ?? '', fixed_version: l?.fixed_version ?? '', signals: (l?.signals ?? []).join('\n'), tech_note: l?.tech_note ?? '' }), up = (o: Partial<typeof f>) => set((x) => ({ ...x, ...o }));
  const save = async () => { const { tech_note, ...x } = f, body = { ...x, signals: f.signals.split('\n').map((s) => s.trim()).filter(Boolean), ...(can('asset.view') ? { tech_note } : {}), ...(l ? { ready: true } : {}) }; const r = await act(() => (l ? api('PATCH', `/lessons/${l.id}`, body) : api('POST', '/lessons', body)), tr('已入库，全公司都能用')); if (r) { if (l) onDone!(); else nav(`/lesson/${r.id}`, { replace: true }); } };
  return (
    <Page title={draft ? tr('确认这条经验') : l ? tr('编辑经验') : tr('记一条经验')} sub={draft ? tr('AI 根据任务记录起草的。改对了就入库，下次谁遇到都能直接用。') : undefined}
      actions={<>{draft ? <Btn kind="danger" onClick={async () => { if (await act(() => api('DELETE', `/lessons/${l!.id}`), tr('不入库了'))) nav('/'); }}>{tr('没必要留')}</Btn> : <Btn onClick={() => (l ? onDone!() : nav(-1))}>{tr('取消')}</Btn>}<Btn kind="primary" busy={busy} disabled={!f.title.trim() || !f.fix.trim()} onClick={save}>{draft ? tr('确认入库') : tr('保存')}</Btn></>}>
      <div className="max-w-[820px] space-y-5">
        <div className="card p-5 sm:p-7 space-y-5">
          <p className="text-ink-2">{tr('这部分全公司和反馈助手都能看到，写通俗话，不写源码位置、内网地址和客户名。')}</p>
          <Choice label={tr('类型')} value={f.kind} onChange={(kind) => up({ kind })} items={KINDS} />
          <Field label={tr('标题')} hint={tr('用遇到问题的人会说的话写')}><input className="field" autoFocus={!l} maxLength={200} value={f.title} onChange={(e) => up({ title: e.target.value })} /></Field>
          <Field label={tr('现象')}><textarea className="field" rows={3} value={f.symptom} onChange={(e) => up({ symptom: e.target.value })} /></Field>
          <Field label={tr('最快怎么解决')}><textarea className="field" rows={5} value={f.fix} onChange={(e) => up({ fix: e.target.value })} /></Field>
          <Field label={tr('原因')}><textarea className="field" rows={2} value={f.cause} onChange={(e) => up({ cause: e.target.value })} /></Field>
          <div className="grid sm:grid-cols-2 gap-5"><Field label={tr('认出它的词，每行一个')} hint={tr('错误码、报错里的关键句')}><textarea className="field" rows={3} value={f.signals} onChange={(e) => up({ signals: e.target.value })} /></Field><Field label={tr('哪一版修好的')}><input className="field" value={f.fixed_version} onChange={(e) => up({ fixed_version: e.target.value })} /></Field></div>
        </div>
        {can('asset.view') ? <div className={cx('card p-5 sm:p-7')}><Field label={tr('技术备注')} hint={tr('只有能看源码的人和研发的 AI 编程工具看得到')}><textarea className="field" rows={6} placeholder={tr('怎么定位的，改在哪个仓库哪个提交，下次怎么复用')} value={f.tech_note} onChange={(e) => up({ tech_note: e.target.value })} /></Field></div> : null}
      </div>
    </Page>
  );
}
