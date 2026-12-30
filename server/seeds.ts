/** 经验库的底子：几条谁都可能遇到的电脑和网络问题。换成你们自己产品的常见问题会更有用。 */
import { tr } from '../shared/i18n.ts';
interface Seed { key: string; kind: 'bug' | 'howto'; title: string; symptom: string; cause: string; fix: string; signals: string[] }
export const SEEDS: Seed[] = [
  { key: 'vcredist-missing', kind: 'howto', title: tr('缺少 VC++ 运行库，程序起不来'), symptom: tr('启动时提示缺少 DLL，或者窗口一闪就没了。'), cause: tr('电脑上没有 Visual C++ 2015-2022 运行库，或者版本太旧。'), fix: tr('到微软官网下载安装 x64 版的 Visual C++ 运行库，装完再启动一次。'), signals: ['VCRUNTIME140.dll', 'MSVCP140.dll', tr('缺少 DLL')] },
  { key: 'clock-wrong', kind: 'howto', title: tr('系统时间不对，网站打不开或登录不了'), symptom: tr('浏览器提示证书无效或“您的时钟快了、慢了”，登录后马上又退出。'), cause: tr('电脑的时间和标准时间差得太多，加密连接会被拒绝。'), fix: tr('核对日期、时间和时区，请这台电脑的管理员校正后再试。'), signals: [tr('证书无效'), tr('时钟'), 'ERR_CERT_DATE_INVALID'] },
  { key: 'disk-full', kind: 'bug', title: tr('磁盘空间不够，保存失败，错误 28'), symptom: tr('保存或导出到一半失败，错误码 28 或 ENOSPC。'), cause: tr('目标磁盘满了。'), fix: tr('1. 看目标磁盘还剩多少空间。\n2. 清理后重试，或者换一个盘保存。'), signals: ['28', 'ENOSPC', 'No space left', tr('磁盘已满')] },
  { key: 'oom', kind: 'bug', title: tr('处理大文件时失败：内存或显存不够'), symptom: tr('小文件正常，大文件跑到一半失败，信息里有 out of memory。'), cause: tr('这台电脑的内存或显存放不下这么多数据。'), fix: tr('1. 关掉其他占内存的程序再试。\n2. 还不行就把文件拆小，分几次处理。'), signals: ['out of memory', tr('内存不足'), tr('显存')] },
  { key: 'port-used', kind: 'bug', title: tr('服务起不来，提示端口被占用'), symptom: tr('启动后马上退出，信息里有 EADDRINUSE。'), cause: tr('同一个端口上已经有别的程序在运行，常见的是上一次没退干净。'), fix: tr('1. 先看是不是已经开着一份。\n2. 关掉占用端口的程序，或者换一个端口启动。'), signals: ['EADDRINUSE', tr('端口被占用')] },
  { key: 'no-permission', kind: 'howto', title: tr('提示没有权限，文件写不进去'), symptom: tr('保存、解压或更新时提示拒绝访问，信息里有 EACCES 或 EPERM。'), cause: tr('当前账号对这个文件夹没有写入权限，或者文件正被别的程序打开。'), fix: tr('1. 关掉正在用这个文件的程序。\n2. 换到自己的文档或桌面文件夹再试。'), signals: ['EACCES', 'EPERM', tr('拒绝访问')] },
  { key: 'checksum', kind: 'howto', title: tr('安装时提示校验失败'), symptom: tr('下载完提示校验失败、文件不一致，安装中止。'), cause: tr('下载途中文件坏了，或者磁盘满了。'), fix: tr('1. 看磁盘空间够不够。\n2. 删掉下载了一半的文件，重新下载。'), signals: [tr('校验失败'), 'sha256', 'checksum'] },
  { key: 'slow-download', kind: 'howto', title: tr('下载很慢，或者连不上'), symptom: tr('进度长期不动，或者提示连接超时。'), cause: tr('网络只能经代理上网，或者对方服务器太远。'), fix: tr('1. 换一个网络试试，比如手机热点。\n2. 公司网络要走代理的，问网络管理员要代理地址。'), signals: ['ETIMEDOUT', tr('连接超时'), tr('下载慢')] },
  { key: 'path-chinese', kind: 'howto', title: tr('路径里有中文或太长，程序读不到文件'), symptom: tr('同一个文件换个位置就能打开，放在原处就提示找不到。'), cause: tr('有些老程序认不了中文路径，或者路径超过 260 个字符。'), fix: tr('把文件挪到短一点的英文路径下再试，比如 D:\\work。'), signals: [tr('找不到文件'), tr('路径太长'), 'MAX_PATH'] },
];
