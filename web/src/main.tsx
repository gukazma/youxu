import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '@fontsource-variable/noto-sans-sc';
import './app.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { qc } from './lib.ts';

const show = (page: ReactNode) => createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={qc}>{page}</QueryClientProvider></StrictMode>);
// 给客户看的版本页单独打包，打开时不用加载整个系统。
const path = location.pathname.match(/^\/v\/([\w-]+)/)?.[1];
if (path) void import('./Public.tsx').then(({ PublicPage }) => show(<PublicPage path={path} />));
else void import('./App.tsx').then(({ Main }) => show(<Main />));