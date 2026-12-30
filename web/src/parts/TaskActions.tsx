import { tr } from '../../../shared/i18n.ts';
import { Bot, Check, Gauge, PackageCheck, Play, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { api, copy, useAct, useBoot, useCan, type Task } from '../lib.ts';
import { AskText, Btn, cx } from '../ui.tsx';
import { InterruptDialog } from './Interrupt.tsx';
import { ProgressDialog } from './Progress.tsx';
import { ReadyDialog, ReleaseDialog } from './Ship.tsx';

export const aiPrompt = (t: Pick<Task, 'id' | 'title'>) => tr('用 youxu 工具处理任务 T-{0}「{1}」：先用 get_task 读说明和完成标准，有附件就用 read_attachment 读完，再用 search_knowledge 查有没有做过类似的，然后 start_task 开始。开工后先用 update_task 报一次进度，之后每做完一步就报一次，说明写给提需求的人看。做完后提交代码，用 save_asset 登记源码位置和版本，用 save_doc 记下方案和踩过的坑，最后 submit_task。', t.id, t.title);

/** 一件任务在当前状态下能做的事。hero 用在实色背景上。 */
export function TaskActions({ t, hero }: { t: Task & { can_review?: boolean; submitter_id?: number }; hero?: boolean }) {
  const { me } = useBoot(), can = useCan(), { act, busy } = useAct();
  const [dlg, setDlg] = useState<null | 'submit' | 'progress' | 'block' | 'back' | 'jump' | 'cancel' | 'ready' | 'released' | 'undo'>(null);
  const close = () => setDlg(null);
  const mine = t.assignee_id === me.id, manage = can('queue.manage'), work = mine || manage;
  const post = (path: string, body: object = {}) => api('POST', `/tasks/${t.id}/${path}`, body);
  const waiting = ['queued', 'paused'].includes(t.status);
  const solid = hero ? '!bg-white !text-[#1a36b4] hover:!bg-white/90 !shadow-none' : '', line = hero ? '!bg-white/12 !border-white/20 !text-white hover:!bg-white/22 !shadow-none' : '';
  return (
    <div className="flex flex-wrap gap-2">
      {waiting && t.blocked_reason && work && <Btn kind="primary" className={solid} busy={busy} icon={<Undo2 size={15} />} onClick={() => act(() => post('unblock'), tr('卡点已解除'))}>{tr('卡点解除了')}</Btn>}
      {waiting && !t.blocked_reason && work && t.assignee_id && <Btn kind="primary" className={solid} busy={busy} icon={<Play size={15} />} onClick={() => act(() => post('start'), tr('开始了'))}>{t.status === 'paused' ? tr('接着做') : tr('开始做')}</Btn>}
      {t.status === 'doing' && work && <Btn kind="primary" className={solid} icon={<Check size={16} />} onClick={() => setDlg('submit')}>{tr('做完了')}</Btn>}
      {t.status === 'doing' && work && <Btn className={line} icon={<Gauge size={15} />} onClick={() => setDlg('progress')}>{tr('TaskActions.tsx#jsx|更新进度')}</Btn>}
      {t.status === 'review' && t.can_review && <><Btn kind="primary" busy={busy} icon={<Check size={16} />} onClick={() => act(() => post('review', { ok: true, note: '' }), tr('验证通过'))}>{tr('验证通过')}</Btn><Btn kind="danger" onClick={() => setDlg('back')}>{tr('打回')}</Btn></>}
      {t.status === 'ready' && work && <>{t.release_hint && <Btn kind="primary" busy={busy} icon={<Check size={16} />} onClick={() => act(() => api('POST', '/tasks/release', { ids: [t.id], version: t.release_hint }), tr('已标成已发布'))}>{tr('是随')} {t.release_hint} {tr('发的')}</Btn>}<Btn kind={t.release_hint ? 'plain' : 'primary'} icon={<PackageCheck size={16} />} onClick={() => setDlg('released')}>{t.release_hint ? tr('是别的版本') : tr('已经发布了')}</Btn><Btn onClick={() => setDlg('ready')}>{tr('改发版计划')}</Btn><Btn icon={<Undo2 size={15} />} onClick={() => setDlg('undo')}>{tr('还没做完')}</Btn></>}
      {!hero && ((['doing', 'queued', 'paused'].includes(t.status) && work) || (t.status === 'review' && t.can_review)) && <Btn icon={<PackageCheck size={16} />} title={tr('做完了，代码也进了主线，只等下个版本')} onClick={() => setDlg('ready')}>{t.status === 'review' ? tr('通过，待发版') : tr('已完成，待发版')}</Btn>}
      {(t.status === 'doing' || waiting) && !t.blocked_reason && work && <Btn className={line} onClick={() => setDlg('block')}>{tr('TaskActions.tsx#jsx|卡住了')}</Btn>}
      {mine && ['doing', 'queued', 'paused'].includes(t.status) && <Btn className={line} icon={<Bot size={15} />} title={tr('复制一段话，贴给 Claude Code 或 Codex')} onClick={() => copy(aiPrompt(t))}>{tr('交给 AI 做')}</Btn>}
      {!hero && waiting && t.assignee_id && !t.pending_interrupt && can('interrupt.request') && <Btn kind="jump" onClick={() => setDlg('jump')}>{can('interrupt.approve') ? tr('TaskActions.tsx|插队') : tr('申请插队')}</Btn>}
      {!hero && manage && !['done', 'cancelled'].includes(t.status) && <Btn kind="ghost" className={cx('!text-bad')} onClick={() => setDlg('cancel')}>{tr('取消任务')}</Btn>}
      <div className="text-ink contents">
        <AskText rich open={dlg === 'submit'} onClose={close} title={tr('做完了')} label={tr('做了什么，代码在哪里')} hint={tr('写上仓库、分支或提交号。以后有人要用，就靠这一段找回来。')} action={tr('提交验证')} initial={t.result_note} onOk={(note) => post('submit', { note })} />
        <AskText open={dlg === 'block'} onClose={close} title={tr('TaskActions.tsx#attr|卡住了')} label={tr('卡在哪里，在等谁')} hint={tr('写明后先放一边，相关的人会收到通知。')} action={tr('标记卡住')} onOk={(reason) => post('block', { reason })} />
        <AskText open={dlg === 'back'} onClose={close} title={tr('打回重做')} label={tr('哪里不对')} action={tr('打回')} kind="danger" onOk={(note) => post('review', { ok: false, note })} />
        <AskText open={dlg === 'cancel'} onClose={close} title={tr('取消任务')} label={tr('为什么不做了')} action={tr('取消这件任务')} kind="danger" onOk={(reason) => post('cancel', { reason })} />
        <AskText open={dlg === 'undo'} onClose={close} title={tr('还没做完')} label={tr('还差什么')} hint={tr('会排到队列最前面，接着做。')} action={tr('退回继续做')} onOk={(reason) => post('unready', { reason })} />
        <ReadyDialog open={dlg === 'ready'} onClose={close} t={t} />
        <ReleaseDialog open={dlg === 'released'} onClose={close} list={[t]} />
        <ProgressDialog open={dlg === 'progress'} onClose={close} t={t} />
        <InterruptDialog open={dlg === 'jump'} onClose={close} t={t} />
      </div>
    </div>
  );
}
