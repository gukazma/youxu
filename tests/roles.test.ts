/** 老数据升级：去掉“研发负责人”，“客户对接技术”改叫“技术”，已经有人在用的不硬删。 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const run = (dir: string, code: string) => execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', code], { env: { ...process.env, PM_DATA_DIR: dir }, encoding: 'utf8', cwd: path.join(import.meta.dirname, '..') }).trim();
/** 造一份旧版本的数据：结构版本退回 3，去掉那之后才有的表，放上旧角色。 */
const old = (inUse: boolean) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pm-roles-'));
  run(dir, `const { run, insert, closeDb } = await import('./server/db.ts'); const auth = await import('./server/auth.ts');
    run("UPDATE roles SET name='客户对接技术' WHERE key='support'"); const r = insert('roles', { key: 'rd_lead', name: '研发负责人', perms: '["task.work","queue.manage"]', builtin: 1 });
    auth.createUser(null, { username: 'a', name: '甲', title: '', password: 'test-only-pass', role_ids: [${inUse ? 'r' : '1'}] }); for (const t of ['viewers', 'explore_likes', 'explore_posts', 'explore_members', 'explorations', 'lan_devices', 'messages', 'chat_members', 'chats', 'archive_texts', 'archives', 'lesson_uses', 'lessons', 'pushes', 'robots', 'releases']) run('DROP TABLE ' + t); for (const c of ['estimate_note', 'ready_at', 'release_product', 'release_to', 'released_in']) run('ALTER TABLE tasks DROP COLUMN ' + c); run('UPDATE schema_version SET v=3'); closeDb();`);
  return JSON.parse(run(dir, `const { all } = await import('./server/db.ts'); await import('./server/auth.ts'); console.log(JSON.stringify(all('SELECT key, name, builtin FROM roles ORDER BY id')))`)) as { key: string; name: string; builtin: number }[];
};
test('没人用的“研发负责人”升级后消失', () => {
  assert.deepEqual(old(false).map((r) => r.name), ['管理员', '领导', '研发', '技术', '销售']);
});
test('还有人在用就留着，由管理员自己处理', () => {
  const r = old(true).find((x) => x.key === 'rd_lead')!;
  assert.equal(r.builtin, 0, '变成普通角色，可以改也可以删');
});