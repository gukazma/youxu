import { cpSync, readFileSync, rmSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const define = { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) };

/** 默认打包网页；--mode server 把后端连同依赖打成 .mjs，发布包里就不需要源码和 node_modules。 */
export default defineConfig(({ mode }) => mode === 'server' ? {
  // 文件名带哈希，先清空，免得上次的旧文件混进发布包
  plugins: [{ name: 'clean', buildStart: () => rmSync('release/server', { recursive: true, force: true }) }],
  define,
  publicDir: false,
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: true, target: 'node24', outDir: 'release/server', emptyOutDir: true, minify: true,
    rollupOptions: { input: { index: 'server/index.ts', extract: 'server/extract.ts', 'reset-password': 'scripts/reset-password.ts' }, output: { format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' } },
  },
} : {
  define,
  root: 'web',
  plugins: [react(), tailwindcss(), {
    // PDF 预览要用的中文字符映射、标准字体和解码器，跟着网页一起发布，不联外网
    name: 'pdf-data', apply: 'build', closeBundle: () => { for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(`node_modules/pdfjs-dist/${d}`, `dist/assets/pdfjs/${d}`, { recursive: true }); },
  }],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  server: { port: 5190, proxy: { '/api': 'http://127.0.0.1:8600', '/mcp': 'http://127.0.0.1:8600' } },
});
