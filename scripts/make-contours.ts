/**
 * 画出界面里用的等高线底纹：web/src/contours.svg。
 *   node scripts/make-contours.ts
 * 地形是用几个导出山头加起伏编出来的，不是真实地图。每隔四条加粗一条，和地形图的画法一样。
 */
import { tr } from './i18n.ts';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const W = 1280, H = 960, S = 10, LEVELS = 26;
const hills = [[260, 240, 210, 1.0], [470, 330, 150, 0.55], [980, 250, 260, 0.95], [860, 620, 190, 0.8], [330, 760, 260, 0.9], [620, 540, 130, -0.35], [1180, 820, 200, 0.75], [660, 90, 160, 0.4], [60, 520, 160, 0.45]];
const height = (x: number, y: number) =>
  hills.reduce((s, [cx, cy, r, h]) => s + h * Math.exp(-((x - cx) ** 2 + ((y - cy) * 1.15) ** 2) / (2 * r * r)), 0)
  + 0.05 * Math.sin(x / 83 + y / 140) + 0.045 * Math.cos(y / 71 - x / 190) + 0.02 * Math.sin((x + y) / 37);

const nx = W / S + 1, ny = H / S + 1, g = Array.from({ length: ny }, (_, j) => Array.from({ length: nx }, (_, i) => height(i * S, j * S)));
const flat = g.flat(), lo = Math.min(...flat), hi = Math.max(...flat);
type P = [number, number];
const key = (p: P) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;

/** 行进方格法求一条等高线，再把小段首尾相连。 */
function lines(level: number): P[][] {
  const seg: [P, P][] = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const [a, b, c, d] = [g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]], x = i * S, y = j * S, t = (p: number, q: number) => ((level - p) / (q - p)) * S;
    const top: P = [x + t(a, b), y], right: P = [x + S, y + t(b, c)], bottom: P = [x + t(d, c), y + S], left: P = [x, y + t(a, d)];
    const code = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
    const table: Record<number, [P, P][]> = { 1: [[left, bottom]], 2: [[bottom, right]], 3: [[left, right]], 4: [[top, right]], 5: [[left, top], [bottom, right]], 6: [[top, bottom]], 7: [[left, top]], 8: [[left, top]], 9: [[top, bottom]], 10: [[left, bottom], [top, right]], 11: [[top, right]], 12: [[left, right]], 13: [[bottom, right]], 14: [[left, bottom]] };
    seg.push(...(table[code] ?? []));
  }
  const at = new Map<string, number[]>();
  seg.forEach((s, n) => s.forEach((p) => at.set(key(p), [...(at.get(key(p)) ?? []), n])));
  const used = new Set<number>(), out: P[][] = [];
  const walk = (line: P[]) => { for (;;) { const end = line.at(-1)!, n = at.get(key(end))?.find((k) => !used.has(k)); if (n === undefined) return; used.add(n); line.push(key(seg[n][0]) === key(end) ? seg[n][1] : seg[n][0]); } };
  seg.forEach((s, n) => { if (used.has(n)) return; used.add(n); const line = [...s]; walk(line); line.reverse(); walk(line); if (line.length > 6) out.push(line); });
  return out;
}
/** 隔点取样，再用二次曲线连起来，线条更圆顺，文件也更小。 */
function smooth(line: P[]): string {
  const closed = key(line[0]) === key(line.at(-1)!), p = line.filter((_, i) => i % 2 === 0 || i === line.length - 1), n = (v: number) => String(Math.round(v)), mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (closed) { const q = p.slice(0, -1), m = q.map((x, i) => mid(x, q[(i + 1) % q.length])); return `M${n(m[0][0])} ${n(m[0][1])}${q.map((_, i) => { const c = q[(i + 1) % q.length], e = m[(i + 1) % q.length]; return `Q${n(c[0])} ${n(c[1])} ${n(e[0])} ${n(e[1])}`; }).join('')}Z`; }
  return `M${n(p[0][0])} ${n(p[0][1])}${p.slice(1, -1).map((c, i) => { const e = i === p.length - 3 ? p.at(-1)! : mid(c, p[i + 2]); return `Q${n(c[0])} ${n(c[1])} ${n(e[0])} ${n(e[1])}`; }).join('')}`;
}
const thin: string[] = [], bold: string[] = [];
for (let k = 1; k < LEVELS; k++) (k % 5 === 0 ? bold : thin).push(...lines(lo + ((hi - lo) * (k - 0.45)) / LEVELS).map(smooth));
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" fill="none" stroke="#000"><path stroke-width=".9" stroke-opacity=".62" d="${thin.join('')}"/><path stroke-width="1.7" d="${bold.join('')}"/></svg>`;
const file = path.resolve(import.meta.dirname, '../web/src/contours.svg');
writeFileSync(file, svg);
console.log(tr('{0}  {1} KB，细线 {2} 条，粗线 {3} 条', file, (svg.length / 1024).toFixed(0), thin.length, bold.length));
