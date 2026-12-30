/** 存在数据库里的密钥都先加密。加密用的钥匙在 data 目录里，不进数据库备份。 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.ts';

const KEY_FILE = path.join(DATA_DIR, 'secret.key');
function secret(): Buffer {
  if (!existsSync(KEY_FILE)) writeFileSync(KEY_FILE, randomBytes(32).toString('base64'), { mode: 0o600 });
  return Buffer.from(readFileSync(KEY_FILE, 'utf8'), 'base64');
}
export function seal(text: string): string {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', secret(), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function unseal(blob: string): string {
  const b = Buffer.from(blob, 'base64'), d = createDecipheriv('aes-256-gcm', secret(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
