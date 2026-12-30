/** 探索：公司正在试的新方向。每个方向一页，大家和各自的编程工具往里发进展、实验成果、经验和点子。登录的人都能看、都能发。 */
import { tr } from '../shared/i18n.ts';
import { all, get, insert, run, tx, update } from './db.ts';
import { claimDrafts, coverOf } from './media.ts';
import { indexEntity } from './search.ts';
import { can, fail, logEvent, notify, now, parseList, plain, type Actor } from './util.ts';

export const STAGES: Record<string, string> = { idea: tr('想法'), trying: tr('在试'), result: tr('有成果'), landed: tr('用起来了'), paused: tr('先放放') };
export const KINDS: Record<string, string> = { progress: tr('进展'), result: tr('实验成果'), lesson: tr('经验'), idea: tr('点子'), ask: tr('求助') };
interface Row { id: number; title: string; summary: string; stage: string; tags: string; owner_id: number; hidden: number; created_at: string; updated_at: string }
interface PostRow { id: number; explore_id: number; user_id: number; kind: string; title: string; body: string; via: string; hidden: number; created_at: string; updated_at: string }

const row = (id: number): Row => get<Row>('SELECT * FROM explorations WHERE id=? AND hidden=0', id) ?? fail(404, tr('没有这个探索方向。'));
const postRow = (id: number): PostRow => get<PostRow>('SELECT p.* FROM explore_posts p JOIN explorations e ON e.id=p.explore_id AND e.hidden=0 WHERE p.id=? AND p.hidden=0', id) ?? fail(404, tr('没有这条分享。'));
/** 方向由发起人维护；能管理项目的人也可以帮着改。 */
const owns = (a: Actor, e: { owner_id: number }) => e.owner_id === a.id || can(a, 'project.manage');
/** 封面取最近一条有图的；视频没带封面图时，也拿来用，网页上显示第一帧。 */
function coverFrom(bodies: string[]): { id: number; video: boolean; bare?: boolean } | null {
  for (const b of bodies) { const c = coverOf(b); if (c) return c; const v = b.match(/\/api\/files\/(\d+)\/view#video/); if (v && get('SELECT 1 FROM files WHERE id=? AND hidden=0', Number(v[1]))) return { id: Number(v[1]), video: true, bare: true }; }
  return null;
}
const cleanTags = (l: string[]) => JSON.stringify([...new Set(l.map((s) => s.trim()).filter(Boolean))].slice(0, 8));

export interface Post { id: number; explore_id: number; explore_title: string; kind: string; title: string; body: string; via: string; user_id: number; who: string; created_at: string; edited: boolean; likes: number; liked: boolean; can_edit: boolean; can_remove: boolean; comments: { id: number; who: string; body: string; via: string; created_at: string }[] }
function posts(a: Actor, where: string, ...ps: (string | number | null)[]): Post[] {
  return all(`SELECT p.*, e.title AS explore_title, e.owner_id, u.name AS who, (SELECT count(*) FROM explore_likes l WHERE l.post_id=p.id) AS likes, EXISTS(SELECT 1 FROM explore_likes l WHERE l.post_id=p.id AND l.user_id=${a.id}) AS liked
    FROM explore_posts p JOIN explorations e ON e.id=p.explore_id AND e.hidden=0 JOIN users u ON u.id=p.user_id WHERE p.hidden=0 AND ${where}`, ...ps)
    .map(({ owner_id, hidden, updated_at, ...p }) => ({ ...p, liked: !!p.liked, edited: updated_at !== p.created_at, can_edit: p.user_id === a.id, can_remove: p.user_id === a.id || owns(a, { owner_id }), comments: all(`SELECT c.id, u.name AS who, c.body, c.via, c.created_at FROM comments c JOIN users u ON u.id=c.user_id WHERE c.entity='explore_post' AND c.entity_id=? ORDER BY c.id`, p.id) }));
}
export const feed = (a: Actor, o: { kind?: string; before?: number; limit?: number } = {}) => posts(a, `(? IS NULL OR p.kind=?) AND (? IS NULL OR p.id<?) ORDER BY p.id DESC LIMIT ?`, o.kind ?? null, o.kind ?? null, o.before ?? null, o.before ?? null, Math.min(50, o.limit ?? 20));

export function list(a: Actor) {
  return all(`SELECT e.*, u.name AS owner_name, (SELECT count(*) FROM explore_posts p WHERE p.explore_id=e.id AND p.hidden=0) AS posts, coalesce((SELECT max(p.created_at) FROM explore_posts p WHERE p.explore_id=e.id AND p.hidden=0), e.created_at) AS last_at,
    EXISTS(SELECT 1 FROM explore_members m WHERE m.explore_id=e.id AND m.user_id=${a.id}) AS joined FROM explorations e JOIN users u ON u.id=e.owner_id WHERE e.hidden=0 ORDER BY e.stage='paused', last_at DESC`).map(({ summary, hidden, ...e }) => {
    const bodies = all<{ body: string }>('SELECT body FROM explore_posts WHERE explore_id=? AND hidden=0 ORDER BY id DESC LIMIT 30', e.id).map((p) => p.body);
    return { ...e, joined: !!e.joined, tags: parseList(e.tags), excerpt: plain(summary), cover: coverFrom([...bodies, summary]), members: all<{ name: string }>('SELECT u.name FROM explore_members m JOIN users u ON u.id=m.user_id WHERE m.explore_id=? ORDER BY m.joined_at', e.id).map((m) => m.name) };
  });
}
export function detail(a: Actor, id: number) {
  const { hidden, ...e } = row(id), x = list(a).find((y) => y.id === id)!;
  return { ...x, ...e, tags: parseList(e.tags), can_edit: owns(a, e), feed: posts(a, 'p.explore_id=? ORDER BY p.id DESC LIMIT 200', id) };
}

export interface ExploreInput { title: string; summary?: string; stage?: string; tags?: string[] }
export function create(a: Actor, i: ExploreInput): number {
  const title = i.title.trim() || fail(400, tr('给这个方向起个名字。'));
  const same = get<{ id: number }>('SELECT id FROM explorations WHERE hidden=0 AND title=? COLLATE NOCASE', title); if (same) fail(409, tr('已经有「{0}」了，编号 {1}，直接往里发就行。', title, same.id));
  return tx(() => {
    const id = insert('explorations', { title, summary: i.summary ?? '', stage: i.stage ?? 'trying', tags: cleanTags(i.tags ?? []), owner_id: a.id, created_at: now(), updated_at: now() });
    join(a, id, true); claimDrafts(a, 'explore', id, i.summary); logEvent(a, 'explore', id, 'create', tr('开始探索 {0}', title)); indexEntity('explore', id);
    return id;
  });
}
export function patch(a: Actor, id: number, i: Partial<ExploreInput>): void {
  const e = row(id);
  if (!owns(a, e)) fail(403, tr('只有发起人能改这个方向的介绍。你可以直接往里发内容。'));
  tx(() => {
    update('explorations', id, { title: i.title === undefined ? undefined : i.title.trim() || fail(400, tr('给这个方向起个名字。')), summary: i.summary, stage: i.stage, tags: i.tags && cleanTags(i.tags), updated_at: now() });
    claimDrafts(a, 'explore', id, i.summary); logEvent(a, 'explore', id, 'update', i.stage && i.stage !== e.stage ? tr('{0} 改成“{1}”', e.title, STAGES[i.stage]) : tr('修改了 {0} 的介绍', e.title)); indexEntity('explore', id);
  });
}
/** 加入以后，这个方向有新内容会收到通知。 */
export function join(a: Actor, id: number, on: boolean): void {
  const e = row(id);
  if (on) run('INSERT OR IGNORE INTO explore_members (explore_id,user_id,joined_at) VALUES (?,?,?)', id, a.id, now());
  else if (e.owner_id === a.id) fail(409, tr('你是发起人，不能退出。')); else run('DELETE FROM explore_members WHERE explore_id=? AND user_id=?', id, a.id);
}
export function hide(a: Actor, id: number, hidden: boolean): void {
  const e = get<Row>('SELECT * FROM explorations WHERE id=?', id) ?? fail(404, tr('没有这个探索方向。'));
  if (hidden ? !owns(a, e) : !can(a, 'admin')) fail(403, hidden ? tr('只有发起人能删这个方向。') : tr('只有管理员能恢复。'));
  update('explorations', id, { hidden, updated_at: now() }); logEvent(a, 'explore', id, hidden ? 'hide' : 'restore', tr('{0}了探索方向 {1}', hidden ? tr('explore.ts|移除') : tr('explore.ts|恢复'), e.title)); indexEntity('explore', id);
}

export interface PostInput { kind: string; title?: string; body: string }
export function addPost(a: Actor, exploreId: number, i: PostInput): number {
  const e = row(exploreId), body = i.body.trim() || fail(400, tr('写点内容再发。'));
  return tx(() => {
    const id = insert('explore_posts', { explore_id: exploreId, user_id: a.id, kind: i.kind, title: i.title?.trim() ?? '', body, via: a.via, created_at: now(), updated_at: now() });
    run(`UPDATE explore_posts SET updated_at=created_at WHERE id=?`, id); claimDrafts(a, 'explore', exploreId, body); join(a, exploreId, true);
    const members = all<{ user_id: number }>('SELECT user_id FROM explore_members WHERE explore_id=?', exploreId).map((m) => m.user_id);
    notify(members, tr('{0} 在「{1}」分享了{2}：{3}', a.name, e.title, KINDS[i.kind], i.title?.trim() || plain(body, 40)), `/explore/${exploreId}?post=${id}`, a.id); indexEntity('explore', exploreId);
    return id;
  });
}
export function patchPost(a: Actor, id: number, i: Partial<PostInput>): void {
  const p = postRow(id);
  if (p.user_id !== a.id) fail(403, tr('只能改自己发的。'));
  if (i.body !== undefined && !i.body.trim()) fail(400, tr('写点内容再发。'));
  tx(() => { update('explore_posts', id, { kind: i.kind, title: i.title?.trim(), body: i.body?.trim(), updated_at: now() }); claimDrafts(a, 'explore', p.explore_id, i.body); indexEntity('explore', p.explore_id); });
}
export function hidePost(a: Actor, id: number, hidden: boolean): void {
  const p = get<PostRow & { owner_id: number }>('SELECT p.*, e.owner_id FROM explore_posts p JOIN explorations e ON e.id=p.explore_id WHERE p.id=?', id) ?? fail(404, tr('没有这条分享。'));
  if (hidden ? p.user_id !== a.id && !owns(a, p) : !can(a, 'admin')) fail(403, hidden ? tr('只有发的人和这个方向的发起人能删。') : tr('只有管理员能恢复。'));
  run('UPDATE explore_posts SET hidden=? WHERE id=?', hidden, id); logEvent(a, 'explore', p.explore_id, hidden ? 'hide' : 'restore', tr('{0}了一条分享：{1}', hidden ? tr('explore.ts|移除') : tr('explore.ts|恢复'), p.title || plain(p.body, 40))); indexEntity('explore', p.explore_id);
}
export function like(a: Actor, id: number, on: boolean): void { postRow(id); if (on) run('INSERT OR IGNORE INTO explore_likes (post_id,user_id) VALUES (?,?)', id, a.id); else run('DELETE FROM explore_likes WHERE post_id=? AND user_id=?', id, a.id); }
export function reply(a: Actor, id: number, body: string): void {
  const p = postRow(id), text = body.trim() || fail(400, tr('写点内容再发。'));
  tx(() => {
    insert('comments', { entity: 'explore_post', entity_id: id, user_id: a.id, body: text, via: a.via, created_at: now() }); claimDrafts(a, 'explore', p.explore_id, text);
    const others = all<{ user_id: number }>(`SELECT DISTINCT user_id FROM comments WHERE entity='explore_post' AND entity_id=?`, id).map((x) => x.user_id);
    notify([p.user_id, ...others], tr('{0} 回复了：{1}', a.name, p.title || plain(p.body, 40)), `/explore/${p.explore_id}?post=${id}`, a.id);
  });
}
/** 管理员回收站：删掉的方向和单条分享。 */
export const trash = () => [
  ...all(`SELECT id, title AS name, updated_at AS at, 'explore' AS what FROM explorations WHERE hidden=1`),
  ...all(`SELECT p.id, coalesce(nullif(p.title,''), substr(p.body,1,40)) AS name, p.updated_at AS at, 'posts' AS what FROM explore_posts p JOIN explorations e ON e.id=p.explore_id AND e.hidden=0 WHERE p.hidden=1`),
];
