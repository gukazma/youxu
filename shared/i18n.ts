/**
 * The interface language. One server speaks one language: set PM_LANG to en (default) or zh, or start with --lang zh.
 * Source text is Chinese and doubles as the key; English lives in ./en/*.ts. In the browser the language comes from <html lang>.
 */
export type UiLang = 'zh' | 'en';
declare const process: { env: Record<string, string | undefined>; argv: string[] };

function choose(): UiLang {
  if (typeof document !== 'undefined') return document.documentElement.lang.startsWith('zh') ? 'zh' : 'en';
  const i = process.argv.indexOf('--lang'), v = i > 0 ? process.argv[i + 1] : process.env.PM_LANG;
  // Child processes read the same setting.
  return (process.env.PM_LANG = v?.toLowerCase().startsWith('zh') ? 'zh' : 'en') as UiLang;
}
export const UI: UiLang = choose();
export const LOCALE = UI === 'zh' ? 'zh-CN' : 'en-US';

const dict: Record<string, string> = UI === 'zh' ? {} : { ...(typeof document !== 'undefined' ? (await import('./en/web.ts')).en : (await import('./en/server.ts')).en) };
export const add = (more: Record<string, string>): void => { if (UI !== 'zh') Object.assign(dict, more); };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** {0} is the first value, {0|day|days} picks by number, {0#month} turns 1 into Jan. A key may start with where it is used, as in "Kb.tsx#str|…". */
export function tr(key: string, ...args: unknown[]): string {
  const text = dict[key] ?? key.replace(/^(?:[A-Za-z]+\.tsx?(?:#(?:jsx|attr|str|tpl))?|jsx|attr|str|tpl)\|/, '');
  return text.replace(/\{(\d+)(?:(#month)|\|([^|{}]*)\|([^|{}]*))?\}/g, (m, i: string, month?: string, one?: string, many?: string) => (Number(i) >= args.length ? m : month ? MONTHS[Number(args[Number(i)]) - 1] : one !== undefined ? (Number(args[Number(i)]) === 1 ? one : many!) : String(args[Number(i)])));
}
