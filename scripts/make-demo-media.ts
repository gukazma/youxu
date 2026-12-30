/** 生成演示用的图片和视频（程序画的示意场景，不是真实项目）。需要本机有 Edge：node scripts/make-demo-media.ts */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const OUT = path.join(import.meta.dirname, 'demo-media');
mkdirSync(OUT, { recursive: true });

function scenes(part: string) {
  type V = [number, number, number];
  interface Box { x: number; y: number; z: number; w: number; d: number; h: number; c: [number, number, number]; win?: boolean }
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const park: Box[] = [], harbor: Box[] = [], trees: V[] = [];
  const add = (l: Box[], x: number, y: number, w: number, d: number, h: number, c: [number, number, number], win = true, z = 0) => l.push({ x, y, z, w, d, h, c, win });
  for (const [x, y, w, d, h] of [[-30, -26, 14, 10, 26], [-10, -28, 10, 10, 34], [8, -26, 16, 9, 18], [30, -26, 10, 14, 22], [-32, 6, 10, 18, 15], [-14, 8, 14, 12, 12], [12, 6, 12, 16, 20], [31, 8, 10, 12, 30]]) {
    add(park, x, y, w, d, h, rnd() > 0.5 ? [232, 236, 238] : [214, 224, 228]);
    add(park, x + 1, y + 1, w * 0.3, d * 0.3, 1.6, [180, 190, 194], false, h);
  }
  for (let i = 0; i < 90; i++) { const x = -44 + rnd() * 88, y = -44 + rnd() * 88; if (![...park].some((b) => x > b.x - b.w / 2 - 2 && x < b.x + b.w / 2 + 2 && y > b.y - b.d / 2 - 2 && y < b.y + b.d / 2 + 2) && Math.abs(y + 9) > 4 && Math.abs(x) > 3) trees.push([x, y, 2 + rnd() * 2.4]); }
  const paint: [number, number, number][] = [[196, 88, 62], [58, 112, 150], [224, 168, 72], [92, 140, 110], [210, 210, 204]];
  for (let r = 0; r < 5; r++) for (let k = 0; k < 7; k++) { const n = 1 + Math.floor(rnd() * 4); for (let i = 0; i < n; i++) add(harbor, -34 + k * 8, -34 + r * 7.5, 7, 2.8, 2.8, paint[Math.floor(rnd() * 5)], false, i * 2.8); }
  for (const x of [-24, 0, 24]) { for (const [dx, dy] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) add(harbor, x + dx, 12 + dy, 1, 1, 22, [214, 120, 56], false); add(harbor, x, 16, 2, 34, 1.6, [224, 132, 64], false, 22); }
  add(harbor, 30, -30, 14, 10, 9, [222, 228, 230]);
  add(harbor, -6, 32, 46, 9, 4, [70, 84, 96], false); add(harbor, -24, 32, 6, 7, 9, [238, 240, 240], true, 4);
  for (let k = 0; k < 6; k++) add(harbor, -12 + k * 6, 32, 5.4, 6, 3 + Math.floor(rnd() * 2) * 3, paint[k % 5], false, 4);

  const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true })!;
  function draw(kind: 'park' | 'harbor', yaw: number, pitch: number, zoom: number, opt: { explode?: number; tiles?: boolean; route?: number } = {}) {
    const W = cv.width, H = cv.height, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    /** 先绕竖轴转 yaw，再俯视 pitch；第三个值是离镜头的远近，用来决定先画谁。 */
    const to = (p: V): [number, number, number] => { const x = p[0] * cy - p[1] * sy, y = p[0] * sy + p[1] * cy, z = p[2] - 6, dep = y * cp - z * sp, k = (zoom * W) / (170 + dep); return [W / 2 + x * k, H * 0.52 - (z * cp + y * sp) * k, dep]; };
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#bcd3dc'); sky.addColorStop(1, '#eef3f1'); g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const poly = (pts: V[], fill: string, stroke?: string, lw = 1) => { g.beginPath(); pts.forEach((p, i) => { const q = to(p); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.closePath(); g.fillStyle = fill; g.fill(); if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } };
    const flat = (x0: number, y0: number, x1: number, y1: number, c: string) => poly([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]], c);
    if (kind === 'park') { flat(-48, -48, 48, 48, '#b9cfae'); flat(-48, -12, 48, -6, '#d5d8d6'); flat(-2.6, -48, 2.6, 48, '#d5d8d6'); flat(-44, 24, -6, 42, '#a5c39a'); flat(10, 26, 40, 42, '#9fc4d2'); } else { flat(-48, -48, 48, 24, '#cfd2cd'); flat(-48, 24, 48, 48, '#86b0c2'); }
    const boxes = kind === 'park' ? park : harbor, L: V = [0.5, -0.35, 0.79];
    for (const b of boxes) { const s = 0.45, h = b.z + b.h, x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, y0 = b.y - b.d / 2, y1 = b.y + b.d / 2, ox = -h * s, oy = h * s * 0.7; poly([[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x1 + ox, y1 + oy, 0], [x0 + ox, y1 + oy, 0], [x0 + ox, y0 + oy, 0]], 'rgba(30,50,45,.13)'); }
    const items: { dep: number; f: () => void }[] = [];
    if (kind === 'park') for (const t of trees) items.push({ dep: to([t[0], t[1], 0])[2], f: () => { const a = to([t[0], t[1], 0.4]), b = to([t[0], t[1], t[2] * 1.6]), r = Math.abs(a[1] - b[1]) * 0.36; g.fillStyle = '#6f9b6c'; g.beginPath(); g.ellipse(b[0], (a[1] + b[1]) / 2, r, Math.abs(a[1] - b[1]) / 2, 0, 0, 7); g.fill(); g.fillStyle = '#86b07f'; g.beginPath(); g.ellipse(b[0] - r * 0.25, (a[1] + b[1]) / 2 - r * 0.3, r * 0.6, r * 0.7, 0, 0, 7); g.fill(); } });
    for (const b of boxes) {
      const floors = opt.explode && b.win && b.x > -20 && b.x < 0 && b.h > 20 ? 6 : 1;
      for (let k = 0; k < floors; k++) {
        const fh = b.h / floors, z0 = b.z + k * fh + (floors > 1 ? k * opt.explode! : 0), z1 = z0 + fh * (floors > 1 ? 0.92 : 1), x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, y0 = b.y - b.d / 2, y1 = b.y + b.d / 2;
        const faces: { n: V; p: V[] }[] = [{ n: [0, 0, 1], p: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] }, { n: [0, -1, 0], p: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] }, { n: [0, 1, 0], p: [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]] }, { n: [-1, 0, 0], p: [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]] }, { n: [1, 0, 0], p: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]] }];
        items.push({ dep: to([b.x, b.y, 0])[2] - (z0 + 0.01) * 0.08, f: () => { for (const f of faces) {
          if (f.n[2] === 0 && f.n[0] * sy + f.n[1] * cy >= 0) continue;
          const l = 0.62 + 0.4 * Math.max(0, f.n[0] * L[0] + f.n[1] * L[1] + f.n[2] * L[2]), hot = floors > 1; const c = (hot ? [150, 206, 184] : b.c).map((v) => Math.min(255, Math.round(v * l)));
          poly(f.p, `rgb(${c})`, opt.tiles ? 'rgba(20,90,70,.55)' : 'rgba(40,60,55,.18)', opt.tiles ? 1.4 : 0.8);
          if (b.win && f.n[2] === 0 && !opt.tiles) { const rows = Math.max(1, Math.round((z1 - z0) / 3)), cols = Math.max(2, Math.round((f.n[0] ? b.d : b.w) / 2.6)), [a, bb] = [f.p[0], f.p[1]]; for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) { const u0 = (q + 0.22) / cols, u1 = (q + 0.78) / cols, w0 = z0 + ((r + 0.25) / rows) * (z1 - z0), w1 = z0 + ((r + 0.75) / rows) * (z1 - z0), P = (u: number, z: number): V => [a[0] + (bb[0] - a[0]) * u, a[1] + (bb[1] - a[1]) * u, z]; poly([P(u0, w0), P(u1, w0), P(u1, w1), P(u0, w1)], `rgba(78,112,124,${0.42 + 0.18 * l})`); } }
          if (opt.tiles) { const [a, bb, c2, d2] = f.p; for (let u = 1; u < 4; u++) { const m = (p: V, q: V, t: number): V => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]; const p1 = to(m(a, bb, u / 4)), p2 = to(m(d2, c2, u / 4)), p3 = to(m(a, d2, u / 4)), p4 = to(m(bb, c2, u / 4)); g.strokeStyle = 'rgba(20,90,70,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(p1[0], p1[1]); g.lineTo(p2[0], p2[1]); g.moveTo(p3[0], p3[1]); g.lineTo(p4[0], p4[1]); g.stroke(); } }
        } } });
      }
    }
    items.sort((a, b) => b.dep - a.dep).forEach((i) => i.f());
    if (opt.route !== undefined) {
      const pts: V[] = [[-40, -38, 30], [38, -38, 30], [38, -20, 30], [-40, -20, 30], [-40, 0, 30], [38, 0, 30], [38, 20, 30], [-40, 20, 30]];
      g.lineWidth = 3; g.strokeStyle = '#e07a1f'; g.beginPath(); pts.forEach((p, i) => { const q = to(p); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.stroke();
      const seg = opt.route * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(seg)), t = seg - i, a = pts[i], b = pts[i + 1], q = to([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 30]);
      for (const p of pts) { const s = to(p); g.fillStyle = '#fff'; g.beginPath(); g.arc(s[0], s[1], 5, 0, 7); g.fill(); g.stroke(); }
      g.fillStyle = '#b4520a'; g.beginPath(); g.arc(q[0], q[1], 11, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.stroke();
    }
  }
  const b64 = (blob: Blob) => new Promise<string>((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(blob); });
  const still = async (w: number, h: number, q: number, fn: () => void) => { cv.width = w; cv.height = h; fn(); return b64(await new Promise<Blob>((r) => cv.toBlob((x) => r(x!), 'image/webp', q))); };
  const film = async (sec: number, fn: (t: number) => void) => {
    cv.width = 1280; cv.height = 720; fn(0);
    const rec = new MediaRecorder(cv.captureStream(30), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 2_200_000 }), parts: Blob[] = []; rec.ondataavailable = (e) => parts.push(e.data);
    const end = new Promise((r) => (rec.onstop = r)); rec.start(500); const t0 = performance.now();
    await new Promise<void>((r) => { const f = () => { const t = (performance.now() - t0) / 1000 / sec; if (t >= 1) return r(); fn(t); requestAnimationFrame(f); }; f(); }); rec.stop(); await end; return b64(new Blob(parts, { type: 'video/webm' }));
  };
  return (async () => {
    const out: Record<string, string> = {};
    if (part === 'park') { out['park-orbit.webm'] = await film(8, (t) => draw('park', 0.2 + t * Math.PI * 0.9, 0.56, 1.3)); return out; }
    if (part === 'harbor') { out['harbor-flight.webm'] = await film(8, (t) => draw('harbor', 0.35 + t * 0.5, 0.6, 1.2, { route: t })); return out; }
    const shots: Record<string, () => void> = { 'park-overview': () => draw('park', 0.62, 0.62, 1.25), 'park-floors': () => draw('park', 0.3, 0.42, 1.75, { explode: 2.6 }), 'park-tiles': () => draw('park', -0.55, 0.66, 1.25, { tiles: true }), 'harbor-route': () => draw('harbor', 0.5, 0.62, 1.2, { route: 0.4 }), 'harbor-near': () => draw('harbor', -0.7, 0.4, 1.65) };
    for (const [k, fn] of Object.entries(shots)) { out[`${k}.webp`] = await still(1600, 1000, 0.84, fn); out[`${k}.thumb.webp`] = await still(800, 500, 0.8, fn); }
    out['park-orbit.thumb.webp'] = await still(800, 450, 0.8, () => draw('park', 0.2, 0.56, 1.3)); out['harbor-flight.thumb.webp'] = await still(800, 450, 0.8, () => draw('harbor', 0.35, 0.6, 1.2, { route: 0.3 }));
    return out;
  })();
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const files: Record<string, string> = Object.assign({}, ...(await Promise.all(['stills', 'park', 'harbor'].map(async (part) => { const page = await (await browser.newContext()).newPage(); await page.setContent('<body></body>'); return (await page.evaluate(`(${scenes.toString()})('${part}')`)) as Record<string, string>; }))));
for (const [k, v] of Object.entries(files)) { writeFileSync(path.join(OUT, k), Buffer.from(v, 'base64')); console.log(k, Math.round((v.length * 0.75) / 1024), 'KB'); }
await browser.close();
