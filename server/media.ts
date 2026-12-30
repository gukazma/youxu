/** 附件、图片和视频：保存、识别真实格式、分段播放、归属和权限。 */
import { tr } from '../shared/i18n.ts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { closeSync, createReadStream, createWriteStream, existsSync, openSync, readFileSync, readSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { DATA_DIR, all, get, insert, run, tx, update } from './db.ts';
import { can, fail, logEvent, now, today, type Actor } from './util.ts';

export interface FileRow { id: number; entity: string; entity_id: number; name: string; size: number; mime: string; stored: string; thumb: string | null; caption: string; inline: number; hidden: number; uploader_id: number | null; created_at: string }
const DIR = path.join(DATA_DIR, 'files');
export const isMedia = (mime: string) => /^(image|video)\//.test(mime);
export const fileRow = (id: number): FileRow => get<FileRow>('SELECT * FROM files WHERE id=?', id) ?? fail(404, tr('没有这个文件。'));

/** 只看文件头，不信扩展名和浏览器上报的类型；认不出的一律当普通附件，只能下载。 */
function sniff(file: string): string | null {
  const b = Buffer.alloc(16), fd = openSync(file, 'r');
  try { readSync(fd, b, 0, 16, 0); } finally { closeSync(fd); }
  const s = b.toString('latin1');
  if (s.startsWith('\x89PNG')) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (s.startsWith('GIF8')) return 'image/gif';
  if (s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP') return 'image/webp';
  if (s.slice(4, 8) === 'ftyp') { const brand = s.slice(8, 12); return /^avi[fs]/.test(brand) ? 'image/avif' : /^(hei|hev|mif|msf)/.test(brand) ? null : 'video/mp4'; }
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'video/webm';
  return null;
}

/** 还没保存的正文和表单里的文件先记为草稿，保存时再归到对应的内容下，没保存的过期清掉。图片和视频跟着正文走，其他格式进附件列表。 */
export async function upload(a: Actor, req: FastifyRequest, entity: string, entityId: number): Promise<FileRow[]> {
  const draft = entity === 'draft', done: FileRow[] = [];
  for await (const part of req.files()) {
    const stored = `${today().slice(0, 7)}-${randomUUID()}`, file = path.join(DIR, stored);
    try { await pipeline(part.file, createWriteStream(file)); } catch (e) { rmSync(file, { force: true }); throw e; }
    const drop = (status: number, msg: string): never => { rmSync(file, { force: true }); return fail(status, msg); };
    if (part.file.truncated) drop(413, tr('文件太大了。大文件请放到共享盘，再把路径登记到“源码与交付物”。'));
    const mime = sniff(file), size = statSync(file).size;
    if (part.fieldname === 'thumb') {
      const owner = done.at(-1);
      if (!owner || !mime?.startsWith('image/') || size > 2_000_000) { rmSync(file, { force: true }); continue; }
      update('files', owner.id, { thumb: stored });
      owner.thumb = stored;
      continue;
    }
    const name = nameOf(part.filename);
    const id = insert('files', { entity, entity_id: entityId, name, size, mime: mime ?? 'application/octet-stream', stored, inline: draft && !!mime, uploader_id: a.id, created_at: now() });
    if (!draft) logEvent(a, entity as any, entityId, 'file', tr('上传了 {0}', name));
    done.push(fileRow(id));
  }
  if (!done.length) fail(400, tr('没有收到文件。'));
  return done;
}
const nameOf = (s: string | undefined) => path.basename((s || tr('未命名')).replaceAll('\\', '/')).replace(/[\u0000-\u001f]/g, '').slice(-200) || tr('未命名');

/* ---------- 编程工具传图 ---------- */
/** 单张上限、直接写在参数里的上限、一次几张、没用掉的草稿最多几张、一件内容下最多几张。 */
export const PIC = { mb: 10, inline_mb: 2.5, count: 8, drafts: 40, total: 100 };
/** 短视频：单个上限，没用掉的最多几个，服务器硬盘至少留多少。 */
export const VIDEO = { mb: 200, drafts: 5, keep_gb: 5 };
const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };
interface Pic { stored: string; name: string; size: number; mime: string }
/** 只收完整的 PNG、JPG、WebP。编程工具传 base64 时容易漏掉后半截，存下来就是坏图，所以看一眼结尾。 */
function checkPic(stored: string, name: string): Pic {
  const file = path.join(DIR, stored), mime = sniff(file), b = readFileSync(file);
  if (!mime || !EXT[mime]) fail(415, tr('{0} 不是图片。只收 PNG、JPG 和 WebP。', name));
  const whole = mime === 'image/png' ? b.lastIndexOf('IEND') > 0 : mime === 'image/jpeg' ? b.lastIndexOf(Buffer.from([0xff, 0xd9])) > 0 : b.length >= b.readUInt32LE(4) + 8;
  if (!whole) fail(400, tr('{0} 不完整，只传来了前面一截，请重新传。', name));
  return { stored, mime: mime!, size: b.length, name: /\.(png|jpe?g|webp)$/i.test(name) ? name : `${name}${EXT[mime!]}` };
}
const newFile = () => `${today().slice(0, 7)}-${randomUUID()}`;
const discard = (l: string[]) => { for (const s of l) rmSync(path.join(DIR, s), { force: true }); };
function savePics(a: Actor, entity: string, entityId: number, pics: Pic[], caption: string): FileRow[] {
  const draft = entity === 'draft', n = get<{ n: number }>(`SELECT count(*) AS n FROM files WHERE entity=? AND entity_id=? AND hidden=0 AND mime LIKE 'image/%'`, entity, entityId)!.n;
  if (n + pics.length > (draft ? PIC.drafts : PIC.total)) fail(409, draft ? tr('你有 {0} 张传了还没用的图，先用掉再传。没用的 7 天后自动清掉。', n) : tr('这里已经有 {0} 张图了，最多 {1} 张。', n, PIC.total));
  return tx(() => pics.map((p) => {
    const id = insert('files', { entity, entity_id: entityId, name: p.name, caption: caption.trim().slice(0, 200), size: p.size, mime: p.mime, stored: p.stored, inline: draft, uploader_id: a.id, created_at: now() });
    if (!draft) logEvent(a, entity as any, entityId, 'file', tr('上传了 {0}', p.name));
    return fileRow(id);
  }));
}
export function savePicture(a: Actor, entity: string, entityId: number, i: { name: string; data: string; caption: string }): FileRow {
  const raw = i.data.replace(/^data:[\w/+.-]+;base64,/, '').replace(/\s+/g, ''), name = nameOf(i.name), stored = newFile();
  if (raw.length * 0.75 > PIC.inline_mb * 1048576) fail(413, tr('直接写在参数里最多 {0} MB。不填 data 再调一次，会给你一个上传地址，用 curl 传，最大 {1} MB。', PIC.inline_mb, PIC.mb));
  if (!raw || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(raw)) fail(400, tr('data 要填图片的 base64。'));
  writeFileSync(path.join(DIR, stored), Buffer.from(raw, 'base64'));
  try { return savePics(a, entity, entityId, [checkPic(stored, name)], i.caption)[0]; } catch (e) { discard([stored]); throw e; }
}
/** 从一次性地址传来的，一次可以好几张。有一张不行就都不收，免得不知道哪张进去了。 */
export async function uploadPictures(a: Actor, req: FastifyRequest, entity: string, entityId: number, caption: string): Promise<FileRow[]> {
  const got: string[] = [], pics: Pic[] = [];
  try {
    for await (const part of req.files({ limits: { fileSize: PIC.mb * 1048576, files: PIC.count + 1 } })) {
      const stored = newFile(), name = nameOf(part.filename); got.push(stored);
      await pipeline(part.file, createWriteStream(path.join(DIR, stored)));
      if (part.file.truncated) fail(413, tr('{0} 太大了，每张最多 {1} MB。', name, PIC.mb));
      if (got.length > PIC.count) fail(400, tr('一次最多传 {0} 张。', PIC.count));
      pics.push(checkPic(stored, name));
    }
    if (!pics.length) fail(400, tr('没有收到图片。用 curl -F "file=@图片路径" 传。'));
    return savePics(a, entity, entityId, pics, caption);
  } catch (e) { discard(got); throw e; }
}
/** 从一次性地址传来的短视频，一次一个；可以再带一张封面图。先存成草稿，发内容时用上。 */
export async function uploadVideo(a: Actor, req: FastifyRequest): Promise<FileRow> {
  if (get<{ n: number }>(`SELECT count(*) AS n FROM files WHERE entity='draft' AND entity_id=? AND hidden=0 AND mime LIKE 'video/%'`, a.id)!.n >= VIDEO.drafts) fail(409, tr('你有 {0} 个视频传了还没用，先用掉再传。没用的 7 天后自动清掉。', VIDEO.drafts));
  const s = statfsSync(DIR); if (s.bavail * s.bsize < VIDEO.keep_gb * 1024 ** 3) fail(507, tr('服务器硬盘快满了，先别传视频，请管理员清理。'));
  const got: string[] = []; let video: Pic | null = null, thumb: string | null = null;
  try {
    for await (const part of req.files({ limits: { fileSize: VIDEO.mb * 1048576, files: 2 } })) {
      const stored = newFile(), name = nameOf(part.filename); got.push(stored);
      await pipeline(part.file, createWriteStream(path.join(DIR, stored)));
      if (part.file.truncated) fail(413, tr('{0} 太大了，视频最多 {1} MB。先压缩一下，比如用 ffmpeg 转成 720p。', name, VIDEO.mb));
      if (part.fieldname === 'thumb') { const p = checkPic(stored, name); if (p.size > 2_000_000) fail(413, tr('封面图最多 2 MB。')); thumb = stored; continue; }
      const mime = sniff(path.join(DIR, stored)); if (!mime?.startsWith('video/')) fail(415, tr('{0} 不是视频。只收 MP4 和 WebM。', name)); if (video) fail(400, tr('一次只传一个视频。'));
      video = { stored, name, mime: mime!, size: statSync(path.join(DIR, stored)).size };
    }
    const v = video ?? fail(400, tr('没有收到视频。用 curl -F "file=@视频路径" 传。'));
    return fileRow(insert('files', { entity: 'draft', entity_id: a.id, name: v.name, size: v.size, mime: v.mime, stored: v.stored, thumb, inline: true, uploader_id: a.id, created_at: now() }));
  } catch (e) { discard(got); throw e; }
}
/** 把传好的图和视频接在文字后面。只认自己传的草稿，或者已经在这件内容下的。 */
export function withPictures(a: Actor, entity: string, entityId: number, body: string, images: { file_id: number; caption?: string }[] = []): string {
  if (images.length > PIC.count) fail(400, tr('一次最多带 {0} 张图。', PIC.count));
  const seen = new Set<number>(), list = images.filter((x) => !seen.has(x.file_id) && seen.add(x.file_id)).map((x) => {
    const f = get<FileRow>('SELECT * FROM files WHERE id=? AND hidden=0', x.file_id), mine = f && ((f.entity === 'draft' && f.entity_id === a.id) || (f.entity === entity && f.entity_id === entityId));
    if (!mine || !isMedia(f.mime)) fail(400, tr('没有编号 {0} 的图或视频。先用 upload_image 或 upload_video 传，再填它返回的 file_id。', x.file_id));
    return `![${(x.caption ?? f!.caption).replace(/[[\]\\\r\n]+/g, ' ').trim().slice(0, 100)}](/api/files/${x.file_id}/view${f!.mime.startsWith('video/') ? '#video' : ''})`;
  });
  return list.length ? `${body.trim()}\n\n${list.join('\n')}` : body;
}

export function claimDrafts(a: Actor, entity: string, entityId: number, ...texts: (string | null | undefined)[]): void {
  for (const m of texts.join('\n').matchAll(/\/api\/files\/(\d+)/g)) run(`UPDATE files SET entity=?, entity_id=? WHERE id=? AND entity='draft' AND entity_id=?`, entity, entityId, Number(m[1]), a.id);
}
/** 表单里单独选的附件：不管什么格式，都放进附件列表。只认自己传的草稿。 */
export function claimFiles(a: Actor, entity: string, entityId: number, ids: number[] = []): void {
  for (const id of ids) run(`UPDATE files SET entity=?, entity_id=?, inline=0 WHERE id=? AND entity='draft' AND entity_id=? AND hidden=0`, entity, entityId, id, a.id);
}
export function sweepDrafts(): void {
  for (const f of all<FileRow>(`SELECT * FROM files WHERE entity='draft' AND created_at < ?`, new Date(Date.now() - 7 * 864e5).toISOString())) {
    for (const s of [f.stored, f.thumb]) if (s) rmSync(path.join(DIR, s), { force: true });
    run('DELETE FROM files WHERE id=?', f.id);
  }
}
export function filesOf(entity: string, id: number) {
  return all(`SELECT f.id, f.name, f.caption, f.size, f.mime, f.created_at, f.uploader_id, u.name AS who FROM files f LEFT JOIN users u ON u.id=f.uploader_id WHERE f.entity=? AND f.entity_id=? AND f.inline=0 AND f.hidden=0 ORDER BY f.id`, entity, id);
}
export function hideFile(a: Actor, f: FileRow, hidden: boolean): void {
  const perm: Record<string, string> = { project: 'project.manage', doc: 'kb.edit', request: 'request.triage', task: 'queue.manage' };
  const lead = f.entity === 'project' && get('SELECT 1 FROM projects WHERE id=? AND lead_id=?', f.entity_id, a.id);
  if (hidden ? f.uploader_id !== a.id && !lead && !can(a, perm[f.entity] ?? 'admin') : !can(a, 'admin')) fail(403, hidden ? tr('只有上传的人或管理这项内容的人能移除。') : tr('只有管理员能恢复。'));
  update('files', f.id, { hidden });
  if (hidden) run('UPDATE projects SET cover_file_id=NULL WHERE cover_file_id=?', f.id);
  logEvent(a, f.entity as any, f.entity_id, hidden ? 'hide' : 'restore', tr('{0}了附件 {1}', hidden ? tr('media.ts|移除') : tr('media.ts|恢复'), f.name));
}

export const storedPath = (stored: string): string => { const p = path.join(DIR, stored); return existsSync(p) ? p : fail(410, tr('文件在服务器上找不到了。')); };
export function download(reply: FastifyReply, f: FileRow) {
  const p = storedPath(f.stored);
  return reply.header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`).header('content-length', f.size).type('application/octet-stream').send(createReadStream(p));
}
/** 在网页里直接显示。视频支持按段读取，才能边下边播、拖动进度。 */
export function view(req: FastifyRequest, reply: FastifyReply, f: FileRow, thumb: boolean) {
  if (!isMedia(f.mime)) fail(415, tr('这个文件只能下载。'));
  if (thumb && !f.thumb && !f.mime.startsWith('image/')) fail(404, tr('没有缩略图。'));
  const small = thumb && f.thumb, p = storedPath(small ? f.thumb! : f.stored), size = statSync(p).size;
  reply.header('cache-control', 'private, max-age=31536000, immutable').header('content-security-policy', "default-src 'none'; sandbox").header('accept-ranges', 'bytes').type(small ? sniff(p) ?? 'image/webp' : f.mime);
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (!m || (!m[1] && !m[2])) return reply.header('content-length', size).send(createReadStream(p));
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start > end || start >= size) return reply.code(416).header('content-range', `bytes */${size}`).send();
  return reply.code(206).header('content-range', `bytes ${start}-${end}/${size}`).header('content-length', end - start + 1).send(createReadStream(p, { start, end }));
}
/** 正文里第一张图或第一段视频，用作列表里的缩略图。 */
export function coverOf(body: string): { id: number; video: boolean } | null {
  for (const m of body.matchAll(/!\[[^\]]*\]\(\/api\/files\/(\d+)\/view(#video)?\)/g)) {
    const f = get<{ mime: string; thumb: string | null }>('SELECT mime, thumb FROM files WHERE id=? AND hidden=0', Number(m[1]));
    if (f && (f.thumb || f.mime.startsWith('image/'))) return { id: Number(m[1]), video: f.mime.startsWith('video/') };
  }
  return null;
}
