/** 管理员也忘了密码时，在服务器上运行：npm run reset-password -- 用户名 */
import { tr } from './i18n.ts';
import { randomBytes } from 'node:crypto';
const { get, run } = await import('../server/db.ts');
const { hashPassword } = await import('../server/auth.ts');
const name = process.argv[2];
const u = name ? get<{ id: number; name: string }>('SELECT id, name FROM users WHERE username=?', name) : undefined;
if (!u) { console.error(name ? tr('没有用户名是「{0}」的账号。', name) : tr('用法：npm run reset-password -- 用户名')); process.exit(1); }
const pw = randomBytes(6).toString('base64url');
run('UPDATE users SET password_hash=?, must_change=1, active=1 WHERE id=?', hashPassword(pw), u.id);
run('DELETE FROM sessions WHERE user_id=?', u.id);
console.log(tr('{0} 的临时密码是 {1} ，登录后会要求改掉。', u.name, pw));
