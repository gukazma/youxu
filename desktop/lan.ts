/**
 * 局域网直传：同一内网的客户端直接连，消息和文件都不经过服务器。
 * 发现：UDP 广播自己的设备编号和端口。连接：TCP，两边各用自己的私钥和对方登记过的公钥算出同一把会话密钥，
 * 算不出来的就解不开第一帧，所以冒充不了。之后每一帧都用 AES-256-GCM 加密，帧号进随机数，改动、重放都会失败。
 */
import { tr } from './i18n.ts';
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, randomUUID, type KeyObject } from 'node:crypto';
import dgram from 'node:dgram';
import { EventEmitter, once } from 'node:events';
import { createReadStream, createWriteStream, existsSync, mkdirSync, promises as fs } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

export interface Device { id: string; user_id: number; name: string; pub: string }
export interface Peer extends Device { host: string; port: number; pc: string; seen: number }
export interface Entry { path: string; size: number }
export interface Offer { id: string; from: Device; pc: string; entries: Entry[]; total: number }
export const PORT = 24260, MAGIC = 'youxu-lan-1';
const MAX_FRAME = 1 << 20, CHUNK = 256 * 1024, FRESH = 40_000;

/* ---------- 钥匙和加密通道 ---------- */
export function newKey(): { priv: string; pub: string } { const k = generateKeyPairSync('x25519'); return { priv: k.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'), pub: k.publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }; }
const priv = (s: string) => createPrivateKey({ key: Buffer.from(s, 'base64'), type: 'pkcs8', format: 'der' });
const pub = (s: string) => { const k = createPublicKey({ key: Buffer.from(s, 'base64'), type: 'spki', format: 'der' }); if (k.asymmetricKeyType !== 'x25519') throw new Error(tr('公钥不对')); return k; };

/** 加密后的帧：4 字节长度 + 密文 + 16 字节校验。类型 0 是 JSON，1 是文件内容。 */
class Pipe {
  private sock: net.Socket; private tx: Buffer; private rx: Buffer; private n = 0; private m = 0; private chunks: Buffer[] = []; private have = 0; private wake: (() => void) | null = null; private ended = false;
  constructor(sock: net.Socket, tx: Buffer, rx: Buffer, rest: Buffer) {
    this.sock = sock; this.tx = tx; this.rx = rx; if (rest.length) this.feed(rest);
    sock.on('data', (d) => this.feed(d)); const end = () => { this.ended = true; this.wake?.(); }; sock.on('end', end); sock.on('close', end); sock.on('error', end);
  }
  private feed(d: Buffer) { this.chunks.push(d); this.have += d.length; if (this.have > 8 * MAX_FRAME) this.sock.pause(); this.wake?.(); }
  private async take(size: number): Promise<Buffer | null> {
    while (this.have < size) { if (this.ended) return null; this.sock.resume(); await new Promise<void>((r) => { this.wake = r; }); this.wake = null; }
    const all = Buffer.concat(this.chunks), out = all.subarray(0, size), rest = all.subarray(size); this.chunks = rest.length ? [rest] : []; this.have = rest.length; return out;
  }
  private iv(n: number) { const b = Buffer.alloc(12); b.writeBigUInt64BE(BigInt(n), 4); return b; }
  async write(type: 0 | 1, data: Buffer): Promise<void> {
    const c = createCipheriv('aes-256-gcm', this.tx, this.iv(this.n++)), body = Buffer.concat([c.update(Buffer.concat([Buffer.from([type]), data])), c.final(), c.getAuthTag()]), head = Buffer.alloc(4); head.writeUInt32BE(body.length);
    if (this.ended || this.sock.destroyed) throw new Error(tr('对方断开了')); if (!this.sock.write(Buffer.concat([head, body]))) await Promise.race([once(this.sock, 'drain'), once(this.sock, 'close').then(() => { throw new Error(tr('对方断开了')); })]);
  }
  json(o: object) { return this.write(0, Buffer.from(JSON.stringify(o))); }
  async read(): Promise<{ type: number; data: Buffer } | null> {
    const h = await this.take(4); if (!h) return null; const size = h.readUInt32BE(); if (size < 17 || size > MAX_FRAME) throw new Error(tr('数据不对'));
    const b = await this.take(size); if (!b) return null; const d = createDecipheriv('aes-256-gcm', this.rx, this.iv(this.m++)); d.setAuthTag(b.subarray(-16)); const p = Buffer.concat([d.update(b.subarray(0, -16)), d.final()]); return { type: p[0], data: p.subarray(1) };
  }
  async message(): Promise<any> { const f = await this.read(); if (!f) throw new Error(tr('对方断开了')); if (f.type !== 0) throw new Error(tr('数据不对')); return JSON.parse(f.data.toString('utf8')); }
  close() { this.sock.end(); }
  kill() { this.sock.destroy(); }
}
interface Hello { v: string; id: string; eph: string; nonce: string }
async function line(sock: net.Socket): Promise<{ hello: Hello; rest: Buffer }> {
  let buf = Buffer.alloc(0);
  return new Promise((ok, no) => {
    const t = setTimeout(() => stop(new Error(tr('对方没有回应'))), 8000), stop = (e?: Error, v?: { hello: Hello; rest: Buffer }) => { clearTimeout(t); sock.off('data', on); sock.off('close', shut); sock.off('error', shut); if (e) no(e); else ok(v!); };
    const shut = () => stop(new Error(tr('连接断开了'))), on = (d: Buffer) => { buf = Buffer.concat([buf, d]); const i = buf.indexOf(10); if (i < 0) { if (buf.length > 2000) stop(new Error(tr('数据不对'))); return; } try { const h = JSON.parse(buf.subarray(0, i).toString()); if (h.v !== MAGIC) throw new Error(tr('版本不对')); sock.pause(); stop(undefined, { hello: h, rest: buf.subarray(i + 1) }); } catch (e) { stop(e as Error); } };
    sock.on('data', on); sock.on('close', shut); sock.on('error', shut);
  });
}
function secrets(me: KeyObject, peer: KeyObject, eph: KeyObject, peerEph: KeyObject, dial: Hello, answer: Hello): [Buffer, Buffer] {
  const ikm = Buffer.concat([diffieHellman({ privateKey: me, publicKey: peer }), diffieHellman({ privateKey: eph, publicKey: peerEph })]), salt = Buffer.from(dial.nonce + answer.nonce), info = `${MAGIC}|${dial.id}|${answer.id}|${dial.eph}|${answer.eph}`, k = Buffer.from(hkdfSync('sha256', ikm, salt, info, 64));
  return [k.subarray(0, 32), k.subarray(32)];
}

/* ---------- 收到的文件名 ---------- */
/** 对方给的路径只留安全的部分，绝不能写到收件文件夹外面。 */
export function safePath(p: string): string {
  const parts = p.split(/[\\/]+/).map((x) => x.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 180)).filter((x) => x && x !== '.' && x !== '..').map((x) => (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(x) ? `_${x}` : x));
  return parts.length ? path.join(...parts) : tr('未命名');
}
const free = (p: string): string => { if (!existsSync(p)) return p; const e = path.extname(p), b = p.slice(0, p.length - e.length); for (let i = 2; ; i++) if (!existsSync(`${b} (${i})${e}`)) return `${b} (${i})${e}`; };
/** 选了文件夹就把里面的都算上。 */
export async function expand(list: string[]): Promise<{ file: string; path: string; size: number }[]> {
  const out: { file: string; path: string; size: number }[] = [];
  const walk = async (file: string, rel: string) => { const s = await fs.lstat(file); if (s.isSymbolicLink()) return; if (s.isDirectory()) { for (const n of await fs.readdir(file)) await walk(path.join(file, n), path.posix.join(rel, n)); } else if (s.isFile()) out.push({ file, path: rel, size: s.size }); };
  for (const f of list) await walk(f, path.basename(f));
  return out;
}

/* ---------- 主体 ---------- */
export interface Options { id: string; priv: string; /** 登记过的设备。查不到的一概不理。 */ devices: () => Device[]; dir: () => string; port?: number; quiet?: boolean }
/** 事件：peers、unknown、refused(原因)、message(from, text, at)、offer(offer)、progress({id,done,total})、done({id,ok,files,error}) */
export class Lan extends EventEmitter {
  private o: Options; private udp: dgram.Socket | null = null; private tcp: net.Server | null = null; private timer: NodeJS.Timeout | null = null; private peers = new Map<string, Peer>(); private asks = new Map<string, (ok: boolean) => void>(); private live = new Map<string, Pipe>(); port = 0;
  constructor(o: Options) { super(); this.o = o; }
  async start(): Promise<void> {
    this.tcp = net.createServer((s) => void this.accept(s).catch((e) => { this.emit('refused', (e as Error).message); s.destroy(); }));
    for (let p = this.o.port ?? PORT; ; p++) try { await new Promise<void>((ok, no) => { this.tcp!.once('error', no); this.tcp!.listen(p, () => { this.tcp!.off('error', no); ok(); }); }); break; } catch (e) { if (p >= PORT + 9 || (this.o.port !== undefined && this.o.port !== PORT)) throw e; }
    this.port = (this.tcp.address() as net.AddressInfo).port;
    if (this.o.quiet) return;
    const u = this.udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    u.on('error', (e) => { this.emit('refused', e.message); }); u.on('message', (m, r) => this.heard(m, r.address));
    await new Promise<void>((ok) => u.bind(PORT, () => { u.setBroadcast(true); ok(); })); this.shout('hi'); this.timer = setInterval(() => { this.shout('hi'); this.sweep(); }, 12_000);
  }
  stop(): void { if (this.timer) clearInterval(this.timer); try { this.shout('bye'); } catch { /* 网络已经断了 */ } const u = this.udp; if (u) setTimeout(() => u.close(), 100); this.tcp?.close(); for (const p of this.live.values()) p.kill(); }
  private shout(type: string, to?: string): void {
    const m = Buffer.from(JSON.stringify({ v: MAGIC, type, id: this.o.id, port: this.port, pc: os.hostname().slice(0, 40) }));
    const list = to ? [to] : [...new Set(['255.255.255.255', ...Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address.split('.').map((x, k) => Number(x) | (~Number(i!.netmask.split('.')[k]) & 255)).join('.'))])];
    for (const a of list) this.udp?.send(m, PORT, a, () => {});
  }
  private heard(m: Buffer, host: string): void {
    let d: any; try { d = JSON.parse(m.toString('utf8')); } catch { return; }
    if (d?.v !== MAGIC || d.id === this.o.id || typeof d.id !== 'string') return;
    if (d.type === 'bye') { if (this.peers.delete(d.id)) this.emit('peers'); return; }
    // 名单里没有，可能是同事刚登录的新电脑，让外面去更新名单。
    if (!this.o.devices().some((x) => x.id === d.id)) { this.emit('unknown'); return; }
    const old = this.peers.has(d.id); if (this.meet(d.id, host, Number(d.port), String(d.pc ?? '')) && !old && d.type === 'hi') this.shout('here', host);
  }
  /** 只认登记过的设备。广播本身谁都能发，真假在连接时才验。 */
  meet(id: string, host: string, port: number, pc = ''): boolean {
    const dev = this.o.devices().find((x) => x.id === id); if (!dev || !(port > 0 && port < 65536)) return false;
    const old = this.peers.get(id); this.peers.set(id, { ...dev, host, port, pc: pc.slice(0, 40), seen: Date.now() }); if (!old || old.host !== host || old.port !== port) this.emit('peers'); return true;
  }
  private sweep(): void { let n = 0; for (const [k, p] of this.peers) if (Date.now() - p.seen > FRESH) { this.peers.delete(k); n++; } if (n) this.emit('peers'); }
  list(): Peer[] { return [...this.peers.values()].sort((x, y) => x.name.localeCompare(y.name, 'zh')); }
  /** 有人刚登记了新电脑时，重新招呼一遍。 */
  refresh(): void { if (this.udp) this.shout('hi'); }

  private async dial(id: string): Promise<Pipe> {
    const p = this.peers.get(id); if (!p) throw new Error(tr('对方不在这个局域网里，或者没开客户端'));
    const s = net.connect({ host: p.host, port: p.port }); s.setNoDelay(true);
    await new Promise<void>((ok, no) => { const t = setTimeout(() => { s.destroy(); no(new Error(tr('连不上对方的电脑，可能被防火墙拦了'))); }, 6000); s.once('connect', () => { clearTimeout(t); ok(); }); s.once('error', () => { clearTimeout(t); no(new Error(tr('连不上对方的电脑，可能被防火墙拦了'))); }); });
    s.on('error', () => {}); const e = newKey(), me: Hello = { v: MAGIC, id: this.o.id, eph: e.pub, nonce: randomBytes(16).toString('hex') }; s.write(`${JSON.stringify(me)}\n`);
    const { hello, rest } = await line(s); if (hello.id !== id) { s.destroy(); throw new Error(tr('对方的身份不对')); }
    const [a, b] = secrets(priv(this.o.priv), pub(p.pub), priv(e.priv), pub(hello.eph), me, hello), pipe = new Pipe(s, a, b, rest); s.resume();
    // 双方都解得开对方的第一帧，才算认出来了。
    try { await pipe.json({ t: 'hi' }); if ((await pipe.message()).t !== 'ok') throw new Error(); } catch { pipe.kill(); throw new Error(tr('对方的身份对不上，没有发送')); }
    return pipe;
  }
  private async accept(s: net.Socket): Promise<void> {
    s.on('error', () => {}); s.setNoDelay(true); const { hello, rest } = await line(s), from = this.o.devices().find((x) => x.id === hello.id); if (!from) throw new Error(tr('不认识的设备'));
    const e = newKey(), me: Hello = { v: MAGIC, id: this.o.id, eph: e.pub, nonce: randomBytes(16).toString('hex') }, [a, b] = secrets(priv(this.o.priv), pub(from.pub), priv(e.priv), pub(hello.eph), hello, me); s.write(`${JSON.stringify(me)}\n`);
    const p = new Pipe(s, b, a, rest); s.resume(); let first: any; try { first = await p.message(); } catch { throw new Error(tr('身份对不上')); } if (first.t !== 'hi') throw new Error(tr('身份对不上')); await p.json({ t: 'ok' });
    const m = await p.message();
    if (m.t === 'text') { this.emit('message', from, String(m.text).slice(0, 20_000), Date.now()); await p.json({ t: 'got' }); p.close(); }
    else if (m.t === 'files') await this.receive(p, from, m);
    else throw new Error(tr('数据不对'));
  }
  async text(to: string, text: string): Promise<void> { const p = await this.dial(to); await p.json({ t: 'text', text }); if ((await p.message()).t !== 'got') throw new Error(tr('对方没收到')); p.close(); }

  async send(to: string, list: string[]): Promise<string> {
    const files = await expand(list); if (!files.length) throw new Error(tr('里面没有文件')); if (files.length > 20_000) throw new Error(tr('文件太多了，先打个压缩包'));
    const total = files.reduce((n, f) => n + f.size, 0), id = randomUUID(), p = await this.dial(to); this.live.set(id, p);
    void (async () => {
      try {
        await p.json({ t: 'files', id, count: files.length, total, pc: os.hostname() });
        for (let i = 0; i < files.length; i += 500) await p.json({ e: files.slice(i, i + 500).map((f) => ({ path: f.path, size: f.size })) });
        const r = await p.message(); if (r.t !== 'yes') { this.emit('done', { id, ok: false, files: [], error: tr('对方没有接收') }); p.close(); return; }
        let done = 0, tick = 0;
        for (const f of files) { let left = f.size; for await (const c of createReadStream(f.file, { highWaterMark: CHUNK, ...(f.size ? { end: f.size - 1 } : {}) })) { const b = (c as Buffer).subarray(0, left); left -= b.length; await p.write(1, b); done += b.length; if (Date.now() - tick > 200) { tick = Date.now(); this.emit('progress', { id, done, total }); } } if (left) throw new Error(tr('{0} 读到一半变小了', f.path)); }
        const e = await p.message(); this.emit('progress', { id, done: total, total }); this.emit('done', { id, ok: e.t === 'done', files: [], error: e.t === 'done' ? '' : tr('对方没有收完整') }); p.close();
      } catch (e) { p.kill(); this.emit('done', { id, ok: false, files: [], error: (e as Error).message }); } finally { this.live.delete(id); }
    })();
    return id;
  }
  answer(id: string, ok: boolean): void { this.asks.get(id)?.(ok); }
  cancel(id: string): void { this.live.get(id)?.kill(); this.asks.get(id)?.(false); }
  private async receive(p: Pipe, from: Device, m: any): Promise<void> {
    const count = Number(m.count), id = `${from.id}:${String(m.id).slice(0, 60)}`, entries: Entry[] = []; if (!(count > 0 && count <= 20_000)) throw new Error(tr('数据不对'));
    while (entries.length < count) { const x = await p.message(); if (!Array.isArray(x.e) || !x.e.length) throw new Error(tr('数据不对')); for (const y of x.e) { const size = Number(y.size); if (!Number.isSafeInteger(size) || size < 0) throw new Error(tr('数据不对')); entries.push({ path: safePath(String(y.path)), size }); } }
    const total = entries.reduce((n, x) => n + x.size, 0), saved: string[] = []; let part = '';
    // 先问本人收不收，5 分钟不理就当不收。
    const yes = await new Promise<boolean>((ok) => { const t = setTimeout(() => ok(false), 5 * 60_000); this.asks.set(id, (v) => { clearTimeout(t); ok(v); }); this.emit('offer', { id, from, pc: String(m.pc ?? '').slice(0, 40), entries, total } satisfies Offer); }); this.asks.delete(id);
    if (!yes) { await p.json({ t: 'no' }).catch(() => {}); p.close(); this.emit('done', { id, ok: false, files: [], error: tr('没有接收') }); return; }
    this.live.set(id, p);
    try {
      const dir = this.o.dir(), space = await fs.statfs(existsSync(dir) ? dir : path.parse(dir).root).then((x) => x.bavail * x.bsize, () => Infinity); if (space < total + 100e6) { await p.json({ t: 'no' }); throw new Error(tr('硬盘空间不够')); }
      mkdirSync(dir, { recursive: true }); await p.json({ t: 'yes' });
      // 同一个文件夹里的东西要放在一起，所以只给最外层改名。
      const roots = new Map<string, string>(), place = (rel: string) => { const [top, ...more] = rel.split(path.sep); let r = roots.get(top); if (!r || !more.length) { r = free(path.join(dir, top)); if (more.length) roots.set(top, r); } return path.join(r, ...more); };
      let done = 0, tick = 0;
      for (const e of entries) {
        const file = place(e.path); if (!path.resolve(file).startsWith(path.resolve(dir) + path.sep)) throw new Error(tr('文件名不对'));
        mkdirSync(path.dirname(file), { recursive: true }); part = `${file}.youxu-part`; const w = createWriteStream(part); let left = e.size;
        try { while (left > 0) { const f = await p.read(); if (!f) throw new Error(tr('对方断开了')); if (f.type !== 1 || f.data.length > left) throw new Error(tr('数据不对')); left -= f.data.length; done += f.data.length; if (!w.write(f.data)) await once(w, 'drain'); if (Date.now() - tick > 200) { tick = Date.now(); this.emit('progress', { id, done, total }); } } } finally { w.end(); await once(w, 'close').catch(() => {}); }
        await fs.rename(part, file); part = ''; saved.push(file);
      }
      await p.json({ t: 'done' }); p.close(); this.emit('progress', { id, done: total, total }); this.emit('done', { id, ok: true, files: [...new Set([...roots.values(), ...saved.filter((x) => path.dirname(x) === dir)])], error: '' });
    } catch (e) { p.kill(); if (part) await fs.rm(part, { force: true }).catch(() => {}); this.emit('done', { id, ok: false, files: saved, error: (e as Error).message }); } finally { this.live.delete(id); }
  }
}
