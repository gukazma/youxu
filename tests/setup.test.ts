import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const dir = (process.env.PM_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'pm-setup-')));
const { buildApp } = await import('../server/app.ts');
const { ensureSetupCode } = await import('../server/auth.ts');
const app = await buildApp();

test('第一次安装：要安装码，建好后直接登录，安装码作废', async () => {
  const file = path.join(dir, 'setup-code.txt');
  assert.equal(ensureSetupCode(), file);
  assert.equal((await app.inject('/api/boot')).json().needs_setup, true);
  const body = { name: '管理员', username: 'root', password: 'setup-test-pass', team: '测试团队' };
  const post = (payload: object) => app.inject({ method: 'POST', url: '/api/setup', payload });
  assert.equal((await post({ ...body, code: '00000000' })).statusCode, 400);
  assert.equal((await post({ ...body, password: '123', code: readFileSync(file, 'utf8') })).statusCode, 400);
  const r = await post({ ...body, code: readFileSync(file, 'utf8') });
  assert.equal(r.statusCode, 200, r.body);
  const boot = (await app.inject({ url: '/api/boot', cookies: { pm_sid: r.cookies[0].value } })).json();
  assert.equal(boot.needs_setup, false);
  assert.equal(boot.team, '测试团队');
  assert.ok(boot.me.perms.includes('admin'));
  assert.equal(existsSync(file), false);
  assert.equal(ensureSetupCode(), null);
});
