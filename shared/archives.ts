export const ARCHIVE_KINDS: Record<string, string> = { bid: '标书', contract: '合同', license: '资质证照', quote: '报价', plan: '方案', delivery: '交付验收', media: '图片影像', finance: '财务票据', hr: '人事行政', other: '其他' };
const GUESS: [RegExp, string][] = [[/投标|招标|标书|中标|评标/, 'bid'], [/合同|协议|补充条款/, 'contract'], [/资质|证书|执照|许可证|专利|著作权|软著|检测报告/, 'license'], [/报价|询价|价格/, 'quote'], [/验收|交付|移交|竣工/, 'delivery'], [/方案|规划|设计书|汇报/, 'plan'], [/发票|付款|收据|回单|对账/, 'finance'], [/劳动|简历|考勤|社保|工资/, 'hr'], [/\.(jpe?g|png|webp|gif|heic|bmp|tiff?|mp4|mov|webm)$/i, 'media']];
/** 按文件名猜分类，猜错了可以改。 */
export const guessKind = (names: string[]): string => GUESS.find(([re]) => names.some((n) => re.test(n)))?.[1] ?? 'other';
