import { tr } from '../../../shared/i18n.ts';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, day, PRIORITY, useAct, useApi, useBoot, useCan, type Task } from '../lib.ts';
import { TaskActions } from '../parts/TaskActions.tsx';
import { planOf } from '../parts/Ship.tsx';
import { TaskForm } from '../parts/TaskForm.tsx';
import { Viewers, type Sharing } from '../parts/Viewers.tsx';
import { AiBtn, Bar, Btn, Chip, cx, Dialog, Empty, Files, Loading, Md, Meta, Page, Section, Talk, TaskChip, When } from '../ui.tsx';

type Detail = Task & Sharing & { acceptance: { text: string; done: boolean }[]; position: number | null; can_review: boolean; submitter_id: number; interrupts: any[]; comments: any[]; events: any[]; files: any[] };

export function TaskPage() {
  const { id } = useParams(), nav = useNavigate(), q = useApi<Detail>(`/tasks/${id}`, 20_000);
  const { me } = useBoot(), can = useCan(), { act, busy } = useAct(), [edit, setEdit] = useState(false);
  if (!q.data) return <Loading q={q} />;
  const t = q.data, latest = t.comments.findLast((c) => c.progress != null), editable = can('queue.manage') || t.assignee_id === me.id, open = !['done', 'cancelled'].includes(t.status);
  const tick = (i: number) => act(() => api('PATCH', `/tasks/${t.id}`, { acceptance: t.acceptance.map((x, k) => (k === i ? { ...x, done: !x.done } : x)) }));
  const distill = async () => { const d = await act(() => api('POST', '/ai/distill', { task_id: t.id })); if (d) nav('/doc/new', { state: { ...d, project_id: t.project_id, task_id: t.id } }); };
  return (
    <Page title={<span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="break-words min-w-0">{t.title}</span><TaskChip t={t} />{!!t.inserted && <Chip tone="jump">{tr('插队')}</Chip>}{t.late && <Chip tone="bad">{tr('会延期')}</Chip>}</span>}
      sub={<span>T-{t.id}{t.project_name && <> · <Link className="link" to={`/project/${t.project_id}`}>{t.project_name}</Link></>}{t.position && <> · {t.assignee_name}{tr('的第')} {t.position} {tr('件 · 预计')}{day(t.eta_end)}{tr('jsx|完成')}</>}</span>}
      actions={editable && open && <Btn icon={<Pencil size={14} />} onClick={() => setEdit(true)}>{tr('编辑')}</Btn>}>
      <div className="grid grid-cols-1 gap-x-10 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <div>
          {t.blocked_reason && open && <div className="rounded-2xl bg-bad-soft text-bad px-5 py-4 mb-5 break-words"><b className="font-semibold">{tr('卡住了：')}</b>{t.blocked_reason}</div>}
          {t.status === 'ready' && <div className="rounded-2xl bg-brand-soft text-brand-ink px-5 py-4 mb-5 break-words">{t.release_hint ? <><b className="font-semibold">{t.release_hint} {tr('已经发布了。')}</b>{tr('请确认这件是不是随它发的。')}</> : <><b className="font-semibold">{tr('做完了，等发版。')}</b>{planOf(t) ? tr('预计随 {0} 发布。', planOf(t)) : tr('还没定随哪个版本。')}</>}</div>}
          {!!t.pending_interrupt && <div className="rounded-2xl bg-jump-soft text-jump px-5 py-4 mb-5">{tr('有人申请让这件插队，正在等批准。没批准前顺序不变。')}</div>}
          <div className="mb-9"><TaskActions t={t} /></div>
          {t.status !== 'cancelled' && <Section title={tr('进度')}><div className="card px-5 sm:px-6 py-6">
            <div className="flex items-center gap-5"><span className="fig text-[38px] font-semibold leading-none">{t.progress}%</span><Bar v={t.progress} size="lg" bad={!!t.blocked_reason && open} /></div>
            {latest ? <div className="mt-5 gallery"><Md>{latest.body}</Md><p className="text-[13px] text-ink-2 mt-0.5">{latest.who}{latest.via === 'ai' && tr('（AI 工具）')} · <When at={latest.created_at} /></p></div>
              : t.status === 'doing' && <p className="text-[13px] text-ink-2 mt-3">{tr('还没报过进度')}{t.progress > 0 && tr('，先按完成标准勾了几条来算')}{tr('。')}</p>}
          </div></Section>}
          <Section title={tr('完成标准')} count={t.acceptance.length ? undefined : 0}>
            {t.acceptance.length ? <ul className="card rows">{t.acceptance.map((x, i) => <li key={i}><label className={cx('flex gap-3 px-5 py-3', editable && open && 'cursor-pointer row')}><input type="checkbox" className="mt-[3px]" checked={x.done} disabled={!editable || !open || busy} onChange={() => tick(i)} /><span className={cx('min-w-0 break-words', x.done && 'text-ink-3 line-through')}>{x.text}</span></label></li>)}</ul>
              : <Empty>{tr('没写完成标准。写清楚怎样算做完，能少返工。')}</Empty>}
          </Section>
          <Section title={tr('说明')}>{t.detail ? <div className="card px-5 sm:px-6 py-5 text-[15px] leading-[1.8]"><Md>{t.detail}</Md></div> : <p className="text-ink-3">{tr('没有说明。')}</p>}</Section>
          {t.result_note && <Section title={tr('完成说明')} right={can('kb.edit') && <span className="flex gap-2"><AiBtn size="sm" busy={busy} onClick={distill}>{tr('让 AI 写成文档')}</AiBtn><Btn size="sm" onClick={() => nav('/doc/new', { state: { title: t.title, category: 'solution', body: t.result_note, project_id: t.project_id, task_id: t.id } })}>{tr('存进知识库')}</Btn></span>}><div className="card px-5 sm:px-6 py-5 text-[15px] leading-[1.8] gallery"><Md>{t.result_note}</Md></div></Section>}
          <Section title={tr('附件')}><Files entity="task" id={t.id} files={t.files} /></Section>
          <Section title={tr('讨论和记录')}><Talk entity="task" id={t.id} comments={t.comments} events={t.events} /></Section>
        </div>
        <aside>
          <Section title={tr('信息')}><div className="card p-5"><Meta rows={[
            [tr('TaskPage.tsx|负责人'), t.assignee_name ?? tr('待分配')], [tr('优先级'), PRIORITY[t.priority]], [tr('工期'), t.estimate_days && <>{t.estimate_days} {tr('个工作日', t.estimate_days)}{t.estimate_note && <span className="block text-[13px] text-ink-3 break-words">{t.estimate_note}</span>}</>], [tr('截止'), day(t.due_date)],
            [tr('来源'), t.request_id && <Link className="link" to={`/request/${t.request_id}`}>R-{t.request_id} {t.request_title}</Link>], [tr('创建'), <When at={t.created_at} />], [tr('TaskPage.tsx#str|开始'), t.started_at && <When at={t.started_at} />], [tr('做完'), t.ready_at && <When at={t.ready_at} />], [t.released_in ? tr('TaskPage.tsx#str|发布') : tr('完成'), t.done_at && t.status === 'done' && <>{t.released_in && <span className="block">{t.released_in}</span>}<When at={t.done_at} /></>],
          ]} /></div></Section>
          <Viewers entity="task" id={t.id} s={t} />
          {!!t.interrupts.length && <Section title={tr('插队记录')}><ul className="card rows">{t.interrupts.map((i) => <li key={i.id} className="px-4 py-2.5"><p className="break-words">{i.reason}</p><p className="text-[13px] text-ink-2">{i.requester} · {{ pending: tr('等批准'), approved: tr('{0} 同意，推迟了 {1} 件', i.decider ?? '', i.delayed), rejected: tr('{0} 没同意：{1}', i.decider ?? '', i.decision_note) }[i.status as string]} · <When at={i.created_at} /></p></li>)}</ul></Section>}
        </aside>
      </div>
      <Dialog open={edit} onClose={() => setEdit(false)} title={tr('编辑任务')} width={640}><TaskForm task={t} onDone={() => setEdit(false)} /></Dialog>
    </Page>
  );
}
