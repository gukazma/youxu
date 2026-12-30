import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.PM_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'pm-test-'));
// 版本清单默认不读，测试里用假的地址。
process.env.PM_MANIFEST_CLEARSKY = 'https://example.com/clearsky/manifest.json'; process.env.PM_MANIFEST_NIMBUS = 'https://example.com/nimbus/manifest.json';
const { buildApp } = await import('../server/app.ts');
const auth = await import('../server/auth.ts');
const { get } = await import('../server/db.ts');
export const app = await buildApp();
// 测试客户端断开时偶尔会多开一条空连接，不等它。
app.addHook('preClose', async () => { setTimeout(() => app.server.closeAllConnections(), 1000).unref(); });
export const DATA = process.env.PM_DATA_DIR!;

export const PW = 'test-only-pass';
const role = (key: string) => get<{ id: number }>('SELECT id FROM roles WHERE key=?', key)!.id;
export const ids: Record<string, number> = {};
const people: [string, string, string[]][] = [
  ['admin', '管理员甲', ['admin']], ['boss', '领导甲', ['leader']], ['lead', '领导乙', ['leader']], ['dev1', '研发甲', ['dev']],
  ['dev2', '研发乙', ['dev']], ['sup', '技术甲', ['support']], ['sale', '销售甲', ['sales']], ['sale2', '销售乙', ['sales']],
];
for (const [username, name, roles] of people) ids[username] = auth.createUser(null, { username, name, title: '', password: PW, role_ids: roles.map(role) });

const cookies: Record<string, string> = {};
export async function call(who: string | null, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: object, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  if (who && !cookies[who]) {
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { username: who, password: PW } });
    if (r.statusCode !== 200) throw new Error(`login ${who}: ${r.body}`);
    cookies[who] = r.cookies[0].value;
  }
  const r = await app.inject({ method, url: `/api${url}`, payload: body, headers, cookies: who ? { pm_sid: cookies[who] } : {} });
  let parsed: any; try { parsed = JSON.parse(r.body); } catch { parsed = r.body; }
  return { status: r.statusCode, body: parsed };
}
export async function ok(who: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: object): Promise<any> {
  const r = await call(who, method, url, body);
  if (r.status !== 200) throw new Error(`${who} ${method} ${url} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
export const newTask = async (title: string, assignee: string | null, days = 1, extra: object = {}) => (await ok('lead', 'POST', '/tasks', { title, assignee_id: assignee ? ids[assignee] : null, estimate_days: days, ...extra })).id as number;
