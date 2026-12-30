/** 客户端安装包。把 Youxu-Setup-版本.exe（Windows）或 Youxu-版本.apk（安卓）放进 data/client 就算发布，下载页和自动更新都从这里取。 */
import { tr } from '../shared/i18n.ts';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { FastifyReply } from 'fastify';
import { DATA_DIR } from './db.ts';
import { fail } from './util.ts';
import { compareVersion } from '../shared/releases.ts';

const DIR = path.join(DATA_DIR, 'client'), NAME = /^Youxu-Setup-(\d+\.\d+\.\d+)\.exe$/, APK = /^Youxu-(\d+\.\d+\.\d+)\.apk$/;
let sum: { key: string; sha512: Promise<string> } | null = null;
export function current(re = NAME): { file: string; version: string; size: number; at: string } | null {
  if (!existsSync(DIR)) return null;
  const file = readdirSync(DIR).filter((f) => re.test(f)).sort((x, y) => compareVersion(y.match(re)![1], x.match(re)![1])!)[0];
  if (!file) return null;
  const s = statSync(path.join(DIR, file));
  return { file, version: file.match(re)![1], size: s.size, at: s.mtime.toISOString() };
}
export const android = () => current(APK);
function sha512(file: string, key: string): Promise<string> {
  if (sum?.key !== key) sum = { key, sha512: new Promise((ok, no) => { const h = createHash('sha512'); createReadStream(path.join(DIR, file)).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('base64'))).on('error', no); }) };
  return sum.sha512;
}
/** 自动更新程序认的说明文件。 */
export async function feed(): Promise<string> {
  const c = current() ?? fail(404, tr('还没有客户端安装包。')), h = await sha512(c.file, `${c.file}|${c.size}|${c.at}`);
  return `version: ${c.version}\nfiles:\n  - url: ${c.file}\n    sha512: ${h}\n    size: ${c.size}\npath: ${c.file}\nsha512: ${h}\nreleaseDate: '${c.at}'\n`;
}
export function send(reply: FastifyReply, name: string) {
  if (!(NAME.test(name.replace(/\.blockmap$/, '')) || APK.test(name)) || !existsSync(path.join(DIR, name))) fail(404, tr('没有这个安装包。'));
  reply.header('cache-control', 'private, max-age=3600').header('content-disposition', `attachment; filename="${name}"`);
  const type = name.endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/octet-stream';
  return typeof reply.sendFile === 'function' ? reply.type(type).sendFile(name, DIR) : reply.type(type).header('content-length', statSync(path.join(DIR, name)).size).send(createReadStream(path.join(DIR, name)));
}
