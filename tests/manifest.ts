/** 编的启动器清单，样子和线上的一致：同一个安装包先发内测，转公测时换名字。 */
export interface V { ts: string; build?: string; channel: 'release' | 'beta' | 'test'; semver?: string; notes?: string; zh?: string; en?: string; changes?: object[] }
export const change = (type: string, zh: string, en?: string) => ({ type, zh, en, test: '内部测试要点', testEn: 'Internal test note' });
const versions = (dir: string, list: V[]) => list.map((v) => ({ version: v.ts, channel: v.channel, url: `${dir}/${v.build ?? v.ts}/App_${v.build ?? v.ts}.7z`, sha256: 'x', semver: v.semver, notes: v.notes, codename: v.zh, codenameEn: v.en, changes: v.changes, repos: [{ name: 'core', url: 'http://192.0.2.1/commit/abc' }] }));

const MASTER = [change('fix', '修复：导入图纸时闪退。', 'Fixed: crash when importing point clouds.'), change('feature', '支持直接导入 HEIC 照片。', 'HEIC photos can be imported directly.')];
export const sprout = (n: number, ts: string, semver: string, changes: object[] = MASTER): V => ({ ts, channel: 'test', semver, zh: `初芽 ${n}`, en: `Sprout ${n}`, changes });
export const beta = (n: number, ts: string, build: string, semver: string, changes: object[] = MASTER): V => ({ ts, build, channel: 'beta', semver, zh: `青禾 ${n}`, en: `Harvest R${n}`, changes });

export const cnBase = (): V[] => [beta(1, '20261228140700', '20261224160000', '3.4.208'), sprout(1125, '20261224160000', '3.4.208'), sprout(1120, '20261223174000', '3.4.203', [change('feature', '内测才有的功能。', 'Preview only feature.')])];
/** 两个品牌各一份。more 往主产品前面加新版本。 */
export function cn(master: V[] = cnBase(), extra: object[] = []): object {
  const suite = (id: string, name: string, dir: string, list: V[]) => ['std', 'ult'].map((e) => ({ id: `${id}-${e}`, name: `${name} V${list[0]?.semver ?? '3.4.208'} ${e.toUpperCase()}`, versions: versions(dir, list) }));
  return {
    schemaVersion: 1, catalog: [], plugins: [], products: [
      ...suite('master', '晴空Studio', 'clearsky', master),
      { id: 'storage', name: '库房Storage', versions: versions('storage', master) },
      { id: 'viewer', name: '看图Viewer', versions: versions('viewer', [{ ...beta(1, '20261228140710', '20261225182000', '0.21.0.3', [change('fix', '修复：打开大模型时黑屏。', 'Fixed: black screen on large models.')]) }]) },
      // 旧“画坊”比新的晚上架两分钟，但安装包早三个月。
      { id: 'toolbox', name: '画坊Toolbox', versions: versions('toolbox', [{ ...beta(1, '20261228140900', '20260930181000', ''), semver: undefined, notes: 'v0.47.0', changes: undefined }]) },
      ...suite('toolbox', '画坊Toolbox', 'toolbox', [{ ...beta(1, '20261228140720', '20261224155000', '0.50.65'), changes: undefined }]),
      ...extra,
    ],
  };
}
export const nimbus = (list: V[] = [beta(1, '20261228140730', '20261225124000', '3.4.211', [...MASTER, change('improvement', '这一条没有英文。')]), sprout(1127, '20261225124000', '3.4.211')]): object => ({ schemaVersion: 1, products: ['std', 'ult'].map((e) => ({ id: `nimbus-${e}`, name: `Nimbus Studio V3.4.211 ${e.toUpperCase()}`, versions: versions('nimbus', list) })) });
