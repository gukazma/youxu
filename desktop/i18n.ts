/** The client is built for one team's server, so its language is fixed when it is built: npm run desktop -- --lang zh. English by default. */
import { en } from './en.ts';

declare const __UI_LANG__: string;
// Tests run the source without building it, and set PM_LANG instead.
export const UI = (typeof __UI_LANG__ === 'string' ? __UI_LANG__ : process.env.PM_LANG) === 'zh' ? 'zh' : 'en', LOCALE = UI === 'zh' ? 'zh-CN' : 'en-US';
export const tr = (key: string, ...args: unknown[]): string => ((UI === 'en' && en[key]) || key).replace(/\{(\d+)(?:\|([^|{}]*)\|([^|{}]*))?\}/g, (m, i: string, one?: string, many?: string) => (Number(i) >= args.length ? m : one !== undefined ? (Number(args[Number(i)]) === 1 ? one : many!) : String(args[Number(i)])));
