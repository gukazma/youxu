/** 把打包好的后端和网页装进 release/youxu-版本.tar.gz，发布包里不含源码。先跑 npm run package。 */
import { tr } from './i18n.ts';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'release');
const version: string = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version, name = `youxu-${version}`, dir = path.join(out, name);
for (const need of ['dist/index.html', 'release/server/index.mjs']) if (!existsSync(path.join(root, need))) throw new Error(tr('缺 {0}，先运行 npm run package', need));
rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
cpSync(path.join(root, 'dist'), path.join(dir, 'dist'), { recursive: true });
cpSync(path.join(out, 'server'), path.join(dir, 'server'), { recursive: true });
// 换行统一成 LF，免得在 Windows 上打的包到 Linux 里出错。
for (const f of ['deploy/Dockerfile', 'deploy/docker-compose.yml', 'CHANGELOG.md']) writeFileSync(path.join(dir, path.basename(f)), readFileSync(path.join(root, f), 'utf8').replaceAll('\r\n', '\n'));
writeFileSync(path.join(dir, 'VERSION'), version);

const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
const leaked = files.filter((f) => /\.(ts|tsx|map|db)$|node_modules|\.env/.test(path.relative(dir, f)));
if (leaked.length) throw new Error(tr('发布包里混进了不该有的文件：{0}', leaked.slice(0, 5).join(tr('、'))));
execFileSync('tar', ['-czf', `${name}.tar.gz`, name], { cwd: out, stdio: 'inherit' });
const file = path.join(out, `${name}.tar.gz`), sha = createHash('sha256').update(readFileSync(file)).digest('hex');
writeFileSync(`${file}.sha256`, `${sha}  ${name}.tar.gz\n`);
console.log(tr('{0}.tar.gz  {1} MB，{2} 个文件\nsha256 {3}', name, (statSync(file).size / 1048576).toFixed(1), files.length, sha));
