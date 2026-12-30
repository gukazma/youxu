/**
 * 第一次先装依赖：cd desktop，设 ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/，再 npm install。
 * 打 Windows 客户端：npm run desktop            打成安装包 desktop/release/Youxu-Setup-版本.exe
 *                   npm run desktop -- --dir   只打成能直接运行的文件夹，测试用
 * 版本号写在 desktop/package.json，和网页的版本分开：平时更新网页，客户端不用重装。
 */
import { build as pack } from 'electron-builder';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

import { HTML } from './static.en.mjs';

// 客户端只连一台服务器，语言在打包时定：npm run desktop -- --lang zh，默认英文。
const UI = process.argv[process.argv.indexOf('--lang') + 1] === 'zh' ? 'zh' : 'en', NAME = UI === 'zh' ? '有序' : 'Youxu';
const here = import.meta.dirname, out = path.join(here, 'out'), pkg = JSON.parse(readFileSync(path.join(here, 'package.json'), 'utf8')), electron = JSON.parse(readFileSync(path.join(here, 'node_modules/electron/package.json'), 'utf8')).version;
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const one = (entry, format, file) => build({ configFile: false, root: here, logLevel: 'warn', define: { __UI_LANG__: JSON.stringify(UI), __DESKTOP_VERSION__: JSON.stringify(pkg.version) }, ssr: { noExternal: true, external: ['electron'], target: 'node' }, build: { ssr: entry, outDir: out, emptyOutDir: false, target: 'node22', minify: true, rollupOptions: { external: ['electron'], output: { format, entryFileNames: file, codeSplitting: false } } } });
await one('main.ts', 'es', 'main.mjs'); await one('preload.ts', 'cjs', 'preload.cjs'); await one('region.ts', 'cjs', 'region.cjs'); await one('lanpre.ts', 'cjs', 'lanpre.cjs'); await one('lanpage.ts', 'iife', 'lanpage.js');
cpSync(path.join(here, 'static'), out, { recursive: true });
if (UI === 'en') for (const f of ['lan.html', 'offline.html', 'region.html']) { let t = readFileSync(path.join(out, f), 'utf8'); for (const [a, b] of HTML) t = t.replaceAll(a, b); writeFileSync(path.join(out, f), t); }

writeFileSync(path.join(out, 'package.json'), JSON.stringify({ name: 'youxu', productName: NAME, version: pkg.version, description: UI === 'zh' ? '有序客户端' : 'Youxu client', author: 'youxu', main: 'main.mjs', type: 'module' }));

process.env.ELECTRON_MIRROR ||= 'https://npmmirror.com/mirrors/electron/'; process.env.ELECTRON_BUILDER_BINARIES_MIRROR ||= 'https://npmmirror.com/mirrors/electron-builder-binaries/';
await pack({
  win: [process.argv.includes('--dir') ? 'dir' : 'nsis'], x64: true, publish: 'never', projectDir: out,
  config: {
    appId: 'app.youxu.client', productName: NAME, electronVersion: electron, directories: { output: path.join(here, 'release') }, files: ['**/*'], npmRebuild: false, electronLanguages: ['zh-CN', 'en-US'], compression: 'maximum',
    win: { icon: path.join(out, 'icon.png'), executableName: 'Youxu' }, publish: [{ provider: 'generic', url: 'https://pm.example.com/download' }],
    // 装到当前用户，不用管理员权限；卸载时保留登录状态以外的东西都不留。
    nsis: { oneClick: true, perMachine: false, artifactName: 'Youxu-Setup-${version}.${ext}', shortcutName: NAME, deleteAppDataOnUninstall: true, installerLanguages: [UI === 'zh' ? 'zh_CN' : 'en_US'], language: UI === 'zh' ? '2052' : '1033' },
  },
});
