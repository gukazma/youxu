/** 放在反向代理后面、部署在公司外面时的行为。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.PM_TRUST_PROXY = '1';
const { app, call, ok, PW } = await import('./helper.ts');
const login = (username: string, password: string, ip: string, proto = 'https') => app.inject({ method: 'POST', url: '/api/login', payload: { username, password }, headers: { 'x-forwarded-for': ip, 'x-forwarded-proto': proto } });

test('走 HTTPS 时登录 Cookie 只在 HTTPS 下发送', async () => {
  assert.match(String((await login('dev1', PW, '203.0.113.5')).headers['set-cookie']), /Secure/);
  assert.doesNotMatch(String((await login('dev1', PW, '203.0.113.5', 'http')).headers['set-cookie']), /Secure/);
});
test('按真实 IP 限制试密码，不会连累别处的同事', async () => {
  for (let i = 0; i < 8; i++) await login('dev2', 'wrong-pass', '203.0.113.9');
  assert.equal((await login('dev2', PW, '203.0.113.9')).statusCode, 429);
  assert.equal((await login('dev2', PW, '198.51.100.7')).statusCode, 200);
});
test('健康检查带版本号，和页面拿到的一致', async () => {
  const h = (await app.inject({ url: '/healthz' })).json();
  assert.equal(h.ok, true); assert.match(h.version, /^\d+\.\d+\.\d+$/);
  assert.equal((await call(null, 'GET', '/boot')).body.version, h.version);
});
test('部署在 Linux 上时，看不到的内网路径不算丢', async () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...real, value: 'linux' });
  try {
    for (const location of ['D:\\delivery\\a.zip', '\\\\nas\\share\\b.zip']) assert.equal((await ok('dev1', 'POST', '/assets', { name: location, kind: 'package', location })).check.status, 'unknown');
  } finally { Object.defineProperty(process, 'platform', real); }
  const meta = await ok('dev1', 'POST', '/assets', { name: 'meta', kind: 'other', location: 'http://100.100.100.200/latest/meta-data/' });
  assert.equal(meta.check.message, '这个地址不做检查');
});
