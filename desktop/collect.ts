/** 在本机收集信息。只读，不改任何东西；读不到的写“没读到”，不猜。要收集哪些软件和日志，在 collect.config.ts 里填。 */
import { tr, LOCALE } from './i18n.ts';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Fact, LocalFile } from '../shared/bridge.ts';
import { LOG_FILES, SOFTWARE } from './collect.config.ts';

/* ---------- 去掉不该带走的 ---------- */
/** 口令、链接参数和 Windows 用户名。 */
export const redact = (text: string): string => text
  .replace(/(Bearer\s+)\S+/gi, tr('$1[已隐去]'))
  .replace(/((?:token|password|passwd|secret|api[_-]?key|authorization|cookie)\s*["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi, tr('$1[已隐去]'))
  .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, tr('$1[已隐去]@'))
  .replace(/([?&][^=\s&]+)=([^&\s]+)/g, tr('$1=[已隐去]'))
  .replace(/([A-Z]:[\\/]Users[\\/])[^\\/\s"]+/gi, tr('$1[用户]'));
/** 报错摘要会发给 AI，再去掉源码文件名、函数名、提交号和内网地址。 */
export const forAi = (line: string): string => redact(line)
  .replace(/\b\w+(?:::~?\w+)+(?:\([^)]*\))?/g, ' ')
  .replace(/(?:[\w.-]+[\\/])*[\w-]+\.(?:cpp|cc|cxx|hpp|h|cs|java|py|ts|js)\b(?:[:(]\d+\)?)?/gi, '')
  .replace(/\\\\[\w.-]+/g, tr('\\\\[内网]')).replace(/\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?::\d+)?\b/g, tr('[内网]'))
  .replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{10,64}\b/g, '')
  .replace(/\s{2,}/g, ' ').trim();

/* ---------- 电脑 ---------- */
const run = (exe: string, args: string[], ms: number) => new Promise<string | null>((ok) => execFile(exe, args, { timeout: ms, windowsHide: true, maxBuffer: 4 << 20 }, (e, out) => ok(e ? null : out)));
interface Ps { os?: string; ver?: string; cores?: number; gpus?: { Name?: string; DriverVersion?: string }[]; disks?: { DeviceID?: string; Size?: number; FreeSpace?: number }[]; vc?: string; page?: number; apps?: { n?: string; v?: string }[] }
// 结果转成 base64 再输出，避开中文 Windows 的编码问题。
const SCRIPT = `$ErrorActionPreference='SilentlyContinue'
$o=Get-CimInstance Win32_OperatingSystem
$r=@{ os=$o.Caption; ver=$o.Version; cores=(Get-CimInstance Win32_Processor|Measure-Object NumberOfCores -Sum).Sum
 page=[math]::Round($o.TotalVirtualMemorySize/1MB)
 gpus=@(Get-CimInstance Win32_VideoController|Select-Object Name,DriverVersion)
 disks=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3'|Select-Object DeviceID,Size,FreeSpace)
 vc=(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x64').Version
 apps=@(Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'|Where-Object{$_.DisplayName}|ForEach-Object{@{n=$_.DisplayName;v=$_.DisplayVersion}})}
[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($r|ConvertTo-Json -Compress -Depth 4))))`;
let asked: Promise<Ps> | null = null;
const ps = () => (asked ??= run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], 25_000).then((s) => { try { return JSON.parse(Buffer.from(s!.trim(), 'base64').toString('utf8')) as Ps; } catch { return {}; } }).finally(() => setTimeout(() => { asked = null; }, 60_000).unref()));
const gb = (n: number) => `${(n / 1024 ** 3).toFixed(n < 10 * 1024 ** 3 ? 1 : 0)} GB`, none = tr('没读到');
const VIRTUAL = /idd|virtual|basic (display|render)|parsec|displaylink|remote|citrix|vmware|vnc/i;
export const parseSmi = (out: string) => out.split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim())).filter((c) => c[0] && c.length >= 3).map((c) => tr('{0}，显存 {1}，驱动 {2}', c[0], Number(c[2]) > 0 ? gb(Number(c[2]) * 1024 ** 2) : none, c[1]));
export async function pc(): Promise<Fact> {
  const [p, smi] = await Promise.all([ps(), run('nvidia-smi', ['--query-gpu=name,driver_version,memory.total', '--format=csv,noheader,nounits'], 6000)]);
  // Windows 自己报的显存超过 4 GB 会不准，所以显存只认显卡驱动给的。
  const gpus = smi ? parseSmi(smi) : (p.gpus ?? []).filter((g) => g.Name && !VIRTUAL.test(g.Name)).map((g) => tr('{0}，驱动 {1}', g.Name, g.DriverVersion ?? none));
  const cpu = os.cpus();
  return { key: 'pc', title: tr('电脑配置'), text: [
    tr('系统：{0}', p.os ? tr('{0}（{1}）', p.os.trim(), p.ver) : os.version()), tr('处理器：{0}，{1}{2} 线程', cpu[0]?.model.trim() ?? none, p.cores ? tr('{0} 核 ', p.cores) : '', cpu.length),
    tr('内存：{0}，现在空闲 {1}{2}', gb(os.totalmem()), gb(os.freemem()), p.page ? tr('，加虚拟内存共 {0} GB', p.page) : ''), ...(gpus.length ? gpus.map((g, i) => tr('显卡{0}：{1}', gpus.length > 1 ? ` ${i + 1}` : '', g)) : [tr('显卡：{0}', none)]),
    tr('硬盘剩余：{0}', p.disks?.map((d) => `${d.DeviceID} ${gb(d.FreeSpace ?? 0)} / ${gb(d.Size ?? 0)}`).join(tr('，')) || none), tr('VC++ 运行库：{0}', p.vc ?? tr('没装或没读到')),
  ].join('\n') };
}

/* ---------- 软件和日志 ---------- */
export async function software(match = SOFTWARE): Promise<Fact> {
  const apps = match ? ((await ps()).apps ?? []).filter((x) => x.n && match.test(x.n)).map((x) => tr('已安装：{0}{1}', x.n, x.v ? tr('，版本 {0}', x.v) : '')) : [];
  return { key: 'software', title: tr('软件版本'), text: [...new Set(apps)].join('\n') || (match ? tr('没有找到要排查的软件。') : tr('还没有设置要收集哪些软件。')) };
}
async function tail(file: string, max: number): Promise<string> {
  const h = await fs.open(file, 'r');
  try { const { size } = await h.stat(), n = Math.min(size, max), b = Buffer.alloc(n); await h.read(b, 0, n, size - n); return b.toString('utf8').replace(/^[^\n]*\n/, n < size ? '' : '$&'); } finally { await h.close(); }
}
/** 报错按内容合并，留最后出现的时间和次数。认得出时间就带上。 */
export function errors(log: string, max = 25): string[] {
  const seen = new Map<string, { n: number; at: string }>();
  for (const line of log.split('\n')) {
    if (!/\b(?:error|err|critical|fatal|exception)\b|错误|异常/i.test(line)) continue;
    const at = line.match(/\d\d:\d\d:\d\d/)?.[0] ?? '', text = forAi(line.replace(/\[?\d{4}-\d\d-\d\d[T ]?/, '').replace(/\[?\d\d:\d\d:\d\d[.,\d]*\]?Z?/, '')).slice(0, 300); if (!text) continue;
    const old = seen.get(text); seen.delete(text); seen.set(text, { n: (old?.n ?? 0) + 1, at });
  }
  return [...seen].slice(-max).map(([t, v]) => `${v.at ? `${v.at} ` : ''}${t}${v.n > 1 ? tr('（出现 {0} 次）', v.n) : ''}`);
}
export async function log(files = LOG_FILES): Promise<{ fact: Fact; files: LocalFile[] }> {
  const found: { file: string; at: number }[] = [];
  for (const f of files) { const file = f.replace(/%(\w+)%/g, (_, k) => process.env[k] ?? ''), s = await fs.stat(file).catch(() => null); if (s?.isFile()) found.push({ file, at: s.mtimeMs }); }
  const x = found.sort((a, b) => b.at - a.at)[0];
  if (!x) return { fact: { key: 'log', title: tr('最近的报错'), text: files.length ? tr('没有找到软件日志，这台电脑可能还没运行过。') : tr('还没有设置要读哪些日志。') }, files: [] };
  const text = await tail(x.file, 10 << 20);
  return {
    fact: { key: 'log', title: tr('最近的报错'), text: tr('{0}，最后写入 {1}\n{2}', path.basename(x.file), new Date(x.at).toLocaleString(LOCALE, { hour12: false }), errors(text).join('\n') || tr('日志里没有报错。')).slice(0, 7500) },
    files: [{ name: path.basename(x.file), mime: 'text/plain', data: new Uint8Array(Buffer.from(redact(text), 'utf8')) }],
  };
}
