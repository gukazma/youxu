/** 工作台：轮到这个人处理的事。网页和编程工具看到的是同一份。 */
import { all } from './db.ts';
import * as reqs from './requests.ts';
import * as shipping from './shipping.ts';
import * as tasks from './tasks.ts';
import { can, type Actor } from './util.ts';

export function home(a: Actor) {
  const b = can(a, 'queue.manage') || can(a, 'report.view') ? tasks.board(a) : null;
  return {
    queue: can(a, 'task.work') ? tasks.queueOf(a.id) : [],
    ready: shipping.mine(a),
    to_review: all(`${tasks.TASK_SELECT} WHERE t.status='review' AND (r.submitter_id=? OR t.created_by=?) ORDER BY t.submitted_at`, a.id, a.id),
    my_requests: reqs.listRequests(a).filter((r) => r.submitter_id === a.id && !['done', 'rejected'].includes(r.status)),
    triage: can(a, 'request.triage') ? reqs.listRequests(a).filter((r) => r.status === 'new').sort((x, y) => (y.urgency === 'urgent' ? 1 : 0) - (x.urgency === 'urgent' ? 1 : 0) || x.created_at.localeCompare(y.created_at)) : [],
    interrupts: can(a, 'interrupt.approve') ? tasks.interrupts(a, 'pending') : [],
    late: b ? b.people.flatMap((p) => p.tasks.filter((t) => t.late).map((t) => ({ ...t, assignee_name: p.name }))) : [],
    blocked: b ? b.people.flatMap((p) => p.tasks.filter((t) => t.blocked_reason).map((t) => ({ ...t, assignee_name: p.name }))) : [],
    missing: can(a, 'asset.edit') || can(a, 'project.manage') ? all(`SELECT id, name, check_message FROM assets WHERE hidden=0 AND check_status='missing'`) : [],
  };
}
