import { readFileSync } from 'node:fs';
import path from 'node:path';

declare const __APP_VERSION__: string | undefined;
/** 打包时写进来；直接跑源码时读 package.json。 */
export const VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : JSON.parse(readFileSync(path.join(import.meta.dirname, '../package.json'), 'utf8')).version;
