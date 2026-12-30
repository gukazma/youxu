/** The English texts: complete, with matching placeholders, and really used when the server runs in English. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { en as desktop } from '../desktop/en.ts';
import { en as scripts } from '../scripts/en.ts';
import { en as server } from '../shared/en/server.ts';
import { en as web } from '../shared/en/web.ts';

const root = path.resolve(import.meta.dirname, '..'), HAN = /\p{Script=Han}/u, all = { web, server, scripts, desktop };
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (['node_modules', 'release', 'out', 'en'].includes(e.name) ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));

test('no English text contains Chinese, and placeholders match', () => {
  for (const [area, dict] of Object.entries(all)) for (const [zh, en] of Object.entries(dict)) {
    assert.ok(!HAN.test(en), `${area}: ${en}`);
    const has = (s: string) => new Set([...s.matchAll(/\{(\d+)/g)].map((m) => m[1])), a = has(zh);
    for (const i of has(en)) assert.ok(a.has(i) || en.includes('{0|'), `${area}: {${i}} is not in ${zh}`);
  }
});

test('every text used in the code has an English version', () => {
  for (const [dirs, dict] of [[['web/src', 'shared'], web], [['server', 'shared'], server], [['scripts'], { ...server, ...scripts }], [['desktop'], desktop]] as [string[], Record<string, string>][]) for (const f of dirs.flatMap((d) => walk(path.join(root, d)))) {
    for (const m of readFileSync(f, 'utf8').matchAll(/\btr\('((?:[^'\\]|\\.)*)'/g)) { const key = m[1].replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c)); assert.ok(Object.hasOwn(dict, key), `${path.relative(root, f)}: ${key}`); }
  }
});

test('the server speaks English by default and Chinese when asked', () => {
  const say = (...a: string[]) => execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', "const { add, tr, UI } = await import('./shared/i18n.ts'); add((await import('./shared/en/web.ts')).en); console.log(UI, tr('请先登录。'), tr('{0} 天前', 1), tr('{0} 天前', 3), tr('{0}{1}月{2}日', '', 1, 8), tr('Kb.tsx#str|经验'));", '--', ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, PM_LANG: '' } }).trim();
  assert.equal(say(), 'en Please sign in first. 1 day ago 3 days ago Jan 8 Lessons');
  assert.equal(say('--lang', 'zh'), 'zh 请先登录。 1 天前 3 天前 1月8日 经验');
});
