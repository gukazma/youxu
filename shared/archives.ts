import { tr } from './i18n.ts';
export const ARCHIVE_KINDS: Record<string, string> = { bid: tr('标书'), contract: tr('合同'), license: tr('资质证照'), quote: tr('报价'), plan: tr('方案'), delivery: tr('交付验收'), media: tr('图片影像'), finance: tr('财务票据'), hr: tr('人事行政'), other: tr('其他') };
const GUESS: [RegExp, string][] = [[/投标|招标|标书|中标|评标|\bbid\b|tender/i, 'bid'], [/合同|协议|补充条款|contract|agreement/i, 'contract'], [/资质|证书|执照|许可证|专利|著作权|软著|检测报告|certificate|licen[cs]e|patent/i, 'license'], [/报价|询价|价格|quote|quotation|\bprice/i, 'quote'], [/验收|交付|移交|竣工|acceptance|handover/i, 'delivery'], [/方案|规划|设计书|汇报|proposal|\bplan\b/i, 'plan'], [/发票|付款|收据|回单|对账|invoice|receipt|payment/i, 'finance'], [/劳动|简历|考勤|社保|工资|payroll|resume/i, 'hr'], [/\.(jpe?g|png|webp|gif|heic|bmp|tiff?|mp4|mov|webm)$/i, 'media']];
/** 按文件名猜分类，猜错了可以改。 */
export const guessKind = (names: string[]): string => GUESS.find(([re]) => names.some((n) => re.test(n)))?.[1] ?? 'other';
