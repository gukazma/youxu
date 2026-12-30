/** 客户端给网页用的接口。只有这些，而且只读：读电脑配置、软件版本、软件日志，截图和弹系统通知。 */
export interface Fact { key: string; title: string; text: string }
export interface LocalFile { name: string; mime: string; data: Uint8Array<ArrayBuffer> }
export interface Bridge {
  info(): Promise<{ version: string; hotkey: string; hotkeyOk: boolean }>;
  pc(): Promise<Fact>;
  software(): Promise<Fact>;
  /** 最近的报错摘要（已去掉用户名、口令和源码位置），以及脱敏后的完整日志。 */
  log(): Promise<{ fact: Fact; files: LocalFile[] }>;
  /** 收起窗口，框选屏幕上的一块。取消返回 null。 */
  screenshot(): Promise<LocalFile | null>;
  notify(title: string, link: string): void;
  /** 打开局域网窗口。1.1.0 起才有，旧客户端没有这一项。 */
  lan?(): void;
  onOpen(fn: (what: 'assist' | 'shot') => void): () => void;
}
