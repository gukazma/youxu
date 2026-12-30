/** 单聊和群聊。只有里面的人看得到，管理员也不例外。新消息用长连接推给在线的人。 */
import { tr } from '../shared/i18n.ts';
import { EventEmitter } from 'node:events';
import { all, get, insert, run, tx, update } from './db.ts';
import { claimFiles, type FileRow } from './media.ts';
import { fail, now, parseList, type Actor } from './util.ts';

export const bus = new EventEmitter().setMaxListeners(0);
const members = (id: number) => all<{ id: number; name: string; last_read: number; active: number }>('SELECT u.id, u.name, m.last_read, u.active FROM chat_members m JOIN users u ON u.id=m.user_id WHERE m.chat_id=? ORDER BY m.joined_at, u.id', id);
const tell = (chat: number, e: object, also: number[] = []) => { for (const uid of new Set([...members(chat).map((m) => m.id), ...also])) bus.emit(String(uid), { chat, ...e }); };
interface Chat { id: number; kind: 'direct' | 'group'; name: string; created_by: number }
export function chatOf(a: Actor, id: number): Chat & { muted: number; last_read: number } {
  return get('SELECT c.*, m.muted, m.last_read FROM chats c JOIN chat_members m ON m.chat_id=c.id AND m.user_id=? WHERE c.id=?', a.id, id) ?? fail(404, tr('没有这个聊天，或者你不在里面。'));
}

interface Msg { id: number; chat_id: number; user_id: number | null; who: string | null; body: string; file_ids: string; reply_to: number | null; recalled: number; created_at: string }
const SELECT = 'SELECT m.*, u.name AS who FROM messages m LEFT JOIN users u ON u.id=m.user_id';
const brief = (m: { body: string; file_ids: string; recalled: number } | undefined) => (!m ? '' : m.recalled ? tr('撤回了一条消息') : m.body.replace(/\s+/g, ' ').slice(0, 80) || (parseList(m.file_ids).length ? tr('［{0} 个文件］', parseList(m.file_ids).length) : ''));
function show(m: Msg) {
  const files = m.recalled ? [] : parseList(m.file_ids).map((id: number) => get<FileRow>('SELECT id, name, size, mime, thumb, uploader_id, caption FROM files WHERE id=? AND hidden=0', id)).filter((f) => !!f).map(({ thumb, ...f }: any) => ({ ...f, has_thumb: !!thumb }));
  const r = m.reply_to ? get<Msg>(`${SELECT} WHERE m.id=? AND m.chat_id=?`, m.reply_to, m.chat_id) : null;
  return { id: m.id, chat_id: m.chat_id, user_id: m.user_id, who: m.who, body: m.recalled ? '' : m.body, files, recalled: !!m.recalled, created_at: m.created_at, reply: r ? { id: r.id, who: r.who, text: brief(r) } : null };
}
export function list(a: Actor) {
  return all<Chat & { muted: number; last_read: number }>('SELECT c.*, m.muted, m.last_read FROM chats c JOIN chat_members m ON m.chat_id=c.id WHERE m.user_id=?', a.id).map((c) => {
    const last = get<Msg>(`${SELECT} WHERE m.chat_id=? ORDER BY m.id DESC LIMIT 1`, c.id), people = members(c.id), other = people.find((p) => p.id !== a.id);
    return { id: c.id, kind: c.kind, name: c.kind === 'direct' ? other?.name ?? tr('自己') : c.name, muted: !!c.muted, members: people.map(({ id, name }) => ({ id, name })), last: last ? { who: last.who, user_id: last.user_id, text: brief(last), at: last.created_at } : null, unread: get<{ n: number }>('SELECT count(*) n FROM messages WHERE chat_id=? AND id>? AND recalled=0 AND user_id IS NOT NULL AND user_id<>?', c.id, c.last_read, a.id)!.n, at: last?.created_at ?? '' };
  }).sort((x, y) => y.at.localeCompare(x.at) || y.id - x.id);
}
export function open(a: Actor, i: { kind: 'direct' | 'group'; user_ids: number[]; name?: string }): number {
  const ids = [...new Set(i.user_ids)].filter((x) => x !== a.id && get('SELECT 1 FROM users WHERE id=? AND active=1', x));
  if (!ids.length) fail(400, tr('选一下和谁聊。'));
  return tx(() => {
    if (i.kind === 'direct') {
      if (ids.length > 1) fail(400, tr('单聊只能选一个人。'));
      const key = [a.id, ids[0]].sort((x, y) => x - y).join('-'), old = get<{ id: number }>('SELECT id FROM chats WHERE direct_key=?', key);
      if (old) return old.id;
      const id = insert('chats', { kind: 'direct', name: '', direct_key: key, created_by: a.id, created_at: now() });
      for (const u of [a.id, ids[0]]) insert('chat_members', { chat_id: id, user_id: u, joined_at: now() });
      return id;
    }
    const names = ids.slice(0, 3).map((x) => get<{ name: string }>('SELECT name FROM users WHERE id=?', x)!.name), id = insert('chats', { kind: 'group', name: i.name?.trim() || [a.name, ...names].join(tr('、')).slice(0, 50), created_by: a.id, created_at: now() });
    for (const u of [a.id, ...ids]) insert('chat_members', { chat_id: id, user_id: u, joined_at: now() });
    system(id, tr('{0} 建了这个群', a.name));
    return id;
  });
}
function system(chat: number, body: string): void { insert('messages', { chat_id: chat, user_id: null, body, created_at: now() }); tell(chat, { type: 'message' }); }

export function messages(a: Actor, id: number, before?: number) {
  const c = chatOf(a, id), rows = all<Msg>(`${SELECT} WHERE m.chat_id=? AND m.id<? ORDER BY m.id DESC LIMIT 50`, id, before ?? Number.MAX_SAFE_INTEGER).reverse(), people = members(id);
  return { id, kind: c.kind, name: c.kind === 'direct' ? people.find((p) => p.id !== a.id)?.name ?? tr('自己') : c.name, muted: !!c.muted, mine: c.created_by === a.id, members: people, items: rows.map(show), more: rows.length === 50 };
}
export function send(a: Actor, id: number, i: { body: string; file_ids: number[]; reply_to?: number | null }): number {
  chatOf(a, id);
  const body = i.body.trim();
  if (!body && !i.file_ids.length) fail(400, tr('写点什么再发。'));
  const mid = tx(() => {
    claimFiles(a, 'chat', id, i.file_ids);
    // 只认真正归到这个聊天里的文件，别人的文件编号塞不进来。
    const files = i.file_ids.filter((f) => get(`SELECT 1 FROM files WHERE id=? AND entity='chat' AND entity_id=? AND uploader_id=?`, f, id, a.id));
    if (!body && !files.length) fail(400, tr('文件没有传上来，请重新选一次。'));
    const m = insert('messages', { chat_id: id, user_id: a.id, body, file_ids: JSON.stringify(files), reply_to: i.reply_to, created_at: now() });
    run('UPDATE chat_members SET last_read=? WHERE chat_id=? AND user_id=?', m, id, a.id);
    return m;
  });
  const m = show(get<Msg>(`${SELECT} WHERE m.id=?`, mid)!), c = get<Chat>('SELECT * FROM chats WHERE id=?', id)!;
  tell(id, { type: 'message', message: m, title: c.kind === 'group' ? `${a.name} · ${c.name}` : a.name, text: brief(get<Msg>('SELECT * FROM messages WHERE id=?', mid)), muted: all<{ user_id: number }>('SELECT user_id FROM chat_members WHERE chat_id=? AND muted=1', id).map((x) => x.user_id) });
  return mid;
}
export function read(a: Actor, id: number, last: number): void {
  if (run('UPDATE chat_members SET last_read=? WHERE chat_id=? AND user_id=? AND last_read<?', last, id, a.id, last).changes) tell(id, { type: 'read' });
}
export function recall(a: Actor, mid: number): void {
  const m = get<Msg>('SELECT * FROM messages WHERE id=?', mid) ?? fail(404, tr('没有这条消息。'));
  chatOf(a, m.chat_id);
  if (m.user_id !== a.id) fail(403, tr('只能撤回自己发的。'));
  if (Date.now() - Date.parse(m.created_at) > 5 * 60_000) fail(409, tr('超过 5 分钟，撤不回来了。'));
  tx(() => { update('messages', mid, { recalled: 1 }); for (const f of parseList(m.file_ids)) run(`UPDATE files SET hidden=1 WHERE id=? AND entity='chat'`, f); });
  tell(m.chat_id, { type: 'message' });
}
export function change(a: Actor, id: number, i: { name?: string; add?: number[]; remove?: number; muted?: boolean }): void {
  const c = chatOf(a, id);
  if (i.muted !== undefined) run('UPDATE chat_members SET muted=? WHERE chat_id=? AND user_id=?', i.muted, id, a.id);
  if (i.name === undefined && !i.add && !i.remove) return tell(id, { type: 'chat' });
  if (c.kind !== 'group') fail(400, tr('单聊不能改名和加人，要拉人就建个群。'));
  if (i.name?.trim()) { update('chats', id, { name: i.name.trim() }); system(id, tr('{0} 把群名改成“{1}”', a.name, i.name.trim())); }
  const added = (i.add ?? []).filter((u) => get('SELECT 1 FROM users WHERE id=? AND active=1', u) && !get('SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?', id, u));
  if (added.length) {
    // 新进来的人从现在开始算未读，但能翻以前的记录。
    const last = get<{ n: number }>('SELECT coalesce(max(id),0) n FROM messages WHERE chat_id=?', id)!.n;
    for (const u of added) insert('chat_members', { chat_id: id, user_id: u, last_read: last, joined_at: now() });
    system(id, tr('{0} 拉了 {1} 进群', a.name, added.map((u) => get<{ name: string }>('SELECT name FROM users WHERE id=?', u)!.name).join(tr('、'))));
  }
  if (i.remove) {
    if (i.remove !== a.id && c.created_by !== a.id) fail(403, tr('只有建群的人能请人出去。'));
    if (!get('SELECT 1 FROM chat_members WHERE chat_id=? AND user_id=?', id, i.remove)) return;
    const who = get<{ name: string }>('SELECT name FROM users WHERE id=?', i.remove)!.name;
    run('DELETE FROM chat_members WHERE chat_id=? AND user_id=?', id, i.remove);
    system(id, i.remove === a.id ? tr('{0} 退出了群', who) : tr('{0} 把 {1} 移出了群', a.name, who)); bus.emit(String(i.remove), { chat: id, type: 'chat' });
  }
}
