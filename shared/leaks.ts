/** 哪些字眼算“内部的”：源码位置、内网地址、口令。经验的公开部分不许写，AI 说出来的也要抹掉。 */
import { tr } from './i18n.ts';
const RULES: [RegExp, string][] = [
  [/(?:[\w.-]+[\\/])*[\w-]+\.(?:cpp|cc|cxx|hpp|hxx|h|cu|cuh|hlsl|glsl|cs|cmake|vcxproj)\b(?::\d+)?/gi, tr('源码文件')],
  [/\b\w+(?:::~?\w+)+(?:\([^)\n]*\))?/g, tr('函数名')],
  [/\b[a-z]+[A-Z]\w*\([^)\n]*\)/g, tr('函数名')],
  [/#include\s*[<"][^>"\n]*[>"]/g, tr('源码')],
  [/https?:\/\/[^\s)）]*(?:\.git\b|\/(?:src|commit|pulls?|issues)\/|gitea|:3000)[^\s)）]*/gi, tr('仓库地址')],
  [/\\\\[\w.-]+\\[^\s，。；]*/g, tr('内网路径')],
  [/\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?::\d+)?\b/g, tr('内网地址')],
  [/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{10,64}\b/g, tr('提交号或机器码')],
  [/(?:password|passwd|token|secret|api[_-]?key|密码|口令|密钥)\s*[:=：]\s*[^\s，。；]{4,}/gi, tr('口令')],
];
export function leaks(text: string): { what: string; text: string }[] {
  const out = new Map<string, string>();
  for (const [re, what] of RULES) for (const m of text.matchAll(re)) if (!out.has(m[0])) out.set(m[0], what);
  return [...out].map(([t, what]) => ({ what, text: t }));
}
export const mask = (text: string): string => RULES.reduce((s, [re]) => s.replace(re, tr('（已隐去）')), text);
