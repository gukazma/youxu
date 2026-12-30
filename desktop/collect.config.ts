/**
 * 反馈助手在客户电脑上能收集什么，在这里填。每一项都会先问用户，点了才读。
 * 都不填也能用，只收集电脑配置和截图。
 */

/** 已安装程序里，名字对得上的才列出来，比如 /你的软件名/i。 */
export const SOFTWARE: RegExp | null = null;
/** 要读的日志文件，取最近写过的那一个。可以用环境变量，比如 '%ProgramData%\\YourApp\\logs\\app.log'。 */
export const LOG_FILES: string[] = [];
