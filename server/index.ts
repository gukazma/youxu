import { tr } from '../shared/i18n.ts';
import { writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { backupNow, buildApp } from './app.ts';
import { ensureSetupCode } from './auth.ts';
import { DATA_DIR, closeDb } from './db.ts';
import { checkStaleAssets } from './kb.ts';
import { sweepDrafts } from './media.ts';
import { readTexts } from './archives.ts';
import { seedLessons } from './lessons.ts';
import { syncAll } from './releases.ts';
import { rebuildIndex } from './search.ts';

const PORT = Number(process.env.PM_PORT || 8600);
const HOST = process.env.PM_HOST || '0.0.0.0';

seedLessons();
const n = rebuildIndex();
const app = await buildApp();
await app.listen({ port: PORT, host: HOST });
writeFileSync(path.join(DATA_DIR, 'server.pid'), String(process.pid));
console.log(tr('有序 已启动，索引 {0} 条，数据目录 {1}', n, DATA_DIR));
console.log(tr('  本机访问：http://127.0.0.1:{0}', PORT));
if (HOST === '0.0.0.0') for (const list of Object.values(networkInterfaces())) for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) console.log(tr('  局域网：  http://{0}:{1}', i.address, PORT));
const setupFile = ensureSetupCode();
if (setupFile) console.log(tr('  第一次使用：打开网页创建管理员，安装码在 {0}', setupFile));

async function daily(): Promise<void> {
  try { backupNow(); } catch (e) { console.error(tr('备份失败'), e); }
  try { sweepDrafts(); } catch (e) { console.error(tr('清理草稿图片失败'), e); }
  try { await checkStaleAssets(20); } catch (e) { console.error(tr('检查交付物失败'), e); }
}
setTimeout(daily, 5_000).unref();
setTimeout(() => void readTexts(), 15_000).unref();
setInterval(daily, 6 * 3600_000).unref();
const releases = () => { void syncAll().catch((e) => console.error(tr('同步版本失败'), e)); };
setTimeout(releases, 3_000).unref();
setInterval(releases, 5 * 60_000).unref();

// 不停机更新时新旧两个进程会同时跑几秒，切换完让新进程重读一遍，补上这几秒里的改动。
process.on('SIGHUP', () => { try { console.log(tr('重建索引 {0} 条', rebuildIndex())); } catch (e) { console.error(tr('重建索引失败'), e); } });

let closing = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => { if (closing) return; closing = true; setTimeout(() => app.server.closeAllConnections(), 20_000).unref(); await app.close(); closeDb(); process.exit(0); });
process.on('unhandledRejection', (e) => console.error('unhandledRejection', e));
