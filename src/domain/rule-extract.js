/**
 * 规则抽取：不用模型、不发请求，用正则从一段文字里抠出能确定的那几个字段。
 *
 * 为什么要有这一层：
 *   「从聊天记录导入」如果必须先注册一个模型平台、再粘一个 sk- 开头的密钥，
 *   大部分人在这一步就走了。规则层能抽的字段少，但它是零成本的兜底：
 *   抽得到就填，抽不到就留空，绝不猜。
 *
 * 边界（写清楚比写全更重要）：
 *   · 只抽「原文里明写了数字/名词」的字段：城市、月薪、月数、年终、补贴、房租、
 *     通勤、作息、加班、年假、单位性质、用工性质、公司、岗位。
 *   · 主观分（岗位匹配 / 团队氛围）不抽——正则看不出你喜不喜欢这份工作，
 *     这类字段交给模型或你自己拖滑块。
 *   · 抽出来的值仍然走 normalizeExtraction：同样的钳制、同样的依据核对、同样标"待确认"。
 */
import { CITIES } from '../data/cities.js';
import { EMPLOYER_TYPES, EMPLOYMENTS } from '../data/employers.js';
import { normalizeExtraction } from './extract.js';

const UNIT = { 万: 1e4, w: 1e4, W: 1e4, 千: 1e3, k: 1e3, K: 1e3, 元: 1 };

const amount = (num, unit) => Math.round(Number(num) * (UNIT[unit] ?? 1));

/** 按顺序试每条规则，返回第一个命中（值不是 null）的结果。 */
function scan(text, rules) {
  for (const rule of rules) {
    const m = rule.re.exec(text);
    if (!m) continue;
    if (rule.guard && rule.guard(text, m)) continue;
    const value = rule.value(m);
    if (value == null || Number.isNaN(value)) continue;
    return { value, confidence: rule.confidence ?? 0.9, evidence: m[0].trim() };
  }
  return null;
}

/** 城市：直接找名字（含"市"后缀），最长命中优先，避免"南京"被"京"带偏。 */
function findCity(text) {
  let best = null;
  for (const c of CITIES) {
    if (c.generic) continue;
    for (const needle of [`${c.name}市`, c.name]) {
      if (!text.includes(needle)) continue;
      if (!best || needle.length > best.evidence.length) {
        best = { value: c.id, confidence: 0.92, evidence: needle };
      }
    }
  }
  return best;
}

const EMPLOYER_WORDS = [
  ['央企', 'soe-central'],
  ['国企', 'soe-local'],
  ['事业单位', 'public'],
  ['编制', 'public'],
  ['研究院', 'public'],
  ['研究所', 'public'],
  ['医院', 'public'],
  ['学校', 'public'],
  ['公务员', 'gov'],
  ['机关', 'gov'],
  ['外企', 'foreign'],
  ['私企', 'private'],
  ['互联网', 'private'],
  ['创业', 'startup'],
  ['外包', 'outsource'],
];

const EMPLOYMENT_WORDS = [
  ['编制内', 'bianzhi'],
  ['有编制', 'bianzhi'],
  ['正式', 'formal'],
  ['合同制', 'fixed-term'],
  ['实习', 'intern'],
  ['试用', 'intern'],
  ['外包', 'dispatch'],
  ['派遣', 'dispatch'],
  ['劳务', 'dispatch'],
];

function firstWord(text, table, confidence) {
  for (const [word, id] of table) {
    if (text.includes(word)) return { value: id, confidence, evidence: word };
  }
  return null;
}

/**
 * @param {string} text 聊天记录 / 邮件 / 转述
 * @returns {{result: ReturnType<typeof normalizeExtraction>, found: number}}
 */
export function ruleExtract(text = '') {
  const src = String(text || '');
  const fields = {};

  const put = (key, hit) => {
    if (hit) fields[key] = hit;
  };

  put('cityId', findCity(src));

  // 月薪：先看"月薪/base"锚点，再看 15k、2万，最后看 15-18k 区间（取低值）
  put(
    'baseMonthly',
    scan(src, [
      {
        re: /(?:月薪|base|底薪|基本工资|税前月薪)\s*[：:]?\s*(\d+(?:\.\d+)?)\s*(万|w|W|千|k|K|元)?/i,
        value: (m) => amount(m[1], m[2]),
        confidence: 0.95,
      },
      {
        re: /(\d+(?:\.\d+)?)\s*[-–~到至]\s*(\d+(?:\.\d+)?)\s*([kKwW千])(?!\s*薪)/,
        value: (m) => amount(m[1], m[3]),
        confidence: 0.8,
      },
      {
        re: /(?<!年|总|包|薪)\s*(\d+(?:\.\d+)?)\s*([kK千])\b/,
        value: (m) => amount(m[1], m[2]),
        confidence: 0.75,
      },
      {
        re: /(\d+(?:\.\d+)?)\s*万(?!\s*(?:年|总包|包))/,
        value: (m) => amount(m[1], '万'),
        confidence: 0.7,
        // 年包 30 万 / 年薪 25 万 是年薪，不是月薪
        guard: (text, m) => /年薪|年包|总包|package|到手年/i.test(text.slice(Math.max(0, m.index - 4), m.index)),
      },
      {
        re: /(\d{4,6})\s*元?\s*\/?\s*月/,
        value: (m) => Number(m[1]),
        confidence: 0.7,
      },
    ]),
  );

  // 发薪月数：×15 / 15 薪 / 15 个月
  put(
    'monthsPerYear',
    scan(src, [
      { re: /(?:×|x|X|\*|乘以)\s*(\d{2})\s*(?:薪)?/, value: (m) => Number(m[1]), confidence: 0.9 },
      { re: /(\d{2})\s*薪/, value: (m) => Number(m[1]), confidence: 0.9 },
      { re: /(\d{2})\s*个月(?:工资|薪)/, value: (m) => Number(m[1]), confidence: 0.8 },
    ]),
  );

  put(
    'bonusAnnual',
    scan(src, [
      {
        re: /(?:年终奖|年终|年底奖金|奖金)\s*[：:]?\s*(?:约|大概)?\s*(\d+(?:\.\d+)?)\s*(万|w|W|千|k|K|元)?/,
        value: (m) => amount(m[1], m[2]),
        confidence: 0.9,
      },
      {
        re: /(\d+(?:\.\d+)?)\s*万\s*(?:年终|奖金)/,
        value: (m) => amount(m[1], '万'),
        confidence: 0.85,
      },
    ]),
  );

  put(
    'subsidyMonthly',
    scan(src, [
      {
        re: /(?:补贴|补助|房补|饭补|餐补|交通补|通讯补)\s*[：:]?\s*(?:每月|月)?\s*(\d+(?:\.\d+)?)\s*(元|k|K|千)?/,
        value: (m) => amount(m[1], m[2]),
        confidence: 0.9,
      },
      {
        re: /(?:每月|月)\s*(\d+(?:\.\d+)?)\s*(元|k|K|千)?\s*(?:补贴|补助|房补|餐补|饭补)/,
        value: (m) => amount(m[1], m[2]),
        confidence: 0.85,
      },
    ]),
  );

  put(
    'rentMonthly',
    scan(src, [
      {
        re: /(?:房租|租金|租房)\s*[：:]?\s*(?:约|大概)?\s*(\d+(?:\.\d+)?)\s*(元|k|K|千)?/,
        value: (m) => amount(m[1], m[2]),
        confidence: 0.9,
      },
      {
        re: /(\d+(?:\.\d+)?)\s*(?:元)?\s*\/?\s*(?:月)?\s*(?:的)?(?:房租|租金)/,
        value: (m) => amount(m[1]),
        confidence: 0.8,
      },
    ]),
  );

  put(
    'commuteMinutes',
    scan(src, [
      {
        re: /(?:通勤|单程|车程)\s*[：:]?\s*(?:约|大概)?\s*(\d{1,3})\s*(?:分钟|min)/,
        value: (m) => Number(m[1]),
        confidence: 0.9,
      },
      { re: /(\d{1,3})\s*分钟\s*(?:通勤|地铁|车程|单程)/, value: (m) => Number(m[1]), confidence: 0.85 },
    ]),
  );

  // 作息：9:30-19:00 / 10 点到 8 点 / 9-19
  const hours = /(\d{1,2})\s*(?:[:：]\s*(\d{2})|点)?\s*[-—–~到至]\s*(\d{1,2})\s*(?:[:：]\s*(\d{2})|点)?/.exec(src);
  if (hours) {
    const start = Number(hours[1]);
    const end = Number(hours[3]);
    const looksLikeClock = /点|[:：]/.test(hours[0]);
    if (start <= 23 && end <= 24 && (looksLikeClock || (start <= 12 && end >= 13))) {
      // 「10 点到 8 点」= 早上十点到晚上八点：下班小于上班就补 12 小时
      const fixedEnd = end < start ? end + 12 : end;
      fields.workStart = { value: start, confidence: 0.8, evidence: hours[0].trim() };
      fields.workEnd = { value: fixedEnd, confidence: 0.8, evidence: hours[0].trim() };
    }
  }

  put(
    'overtimeHoursWeekly',
    scan(src, [
      {
        re: /(?:每周加班|加班)\s*(?:约|平均)?\s*(\d{1,2})\s*(?:小时|h|个?钟头)/,
        value: (m) => Number(m[1]),
        confidence: 0.9,
      },
      { re: /(\d{1,2})\s*(?:小时|h)\s*(?:\/周|每周)?\s*加班/, value: (m) => Number(m[1]), confidence: 0.85 },
    ]),
  );

  put(
    'annualLeaveDays',
    scan(src, [
      { re: /年假\s*[：:]?\s*(?:约)?\s*(\d{1,3})\s*天/, value: (m) => Number(m[1]), confidence: 0.9 },
      { re: /(\d{1,3})\s*天\s*年假/, value: (m) => Number(m[1]), confidence: 0.85 },
    ]),
  );

  put(
    'company',
    scan(src, [
      {
        re: /(?:公司|入职|单位|签)\s*[：:]?\s*([\u4e00-\u9fa5A-Za-z]{2,20}(?:公司|集团|研究院|研究所|银行|电网|大学|医院|中心|所))/,
        value: (m) => m[1],
        confidence: 0.75,
      },
    ]),
  );

  put(
    'role',
    scan(src, [
      {
        re: /(?:岗位|职位|offer|做)\s*[：:]?\s*([\u4e00-\u9fa5A-Za-z]{2,12}(?:工程师|产品经理|运营|设计师|算法|开发|分析师|研究员|经理))/i,
        value: (m) => m[1],
        confidence: 0.75,
      },
    ]),
  );

  put('employerType', firstWord(src, EMPLOYER_WORDS, 0.75));
  put('employment', firstWord(src, EMPLOYMENT_WORDS, 0.75));

  const result = normalizeExtraction({ fields }, src);
  return { result, found: Object.keys(fields).length };
}

/** 给 UI 用的一句话说明：规则层能干什么、不能干什么。 */
export const RULE_NOTE = '规则抽取不发任何请求：只认明写的数字和名词，抽不到就留空（主观分不猜）。';
export const RULE_LABELS = { employer: EMPLOYER_TYPES.length, employment: EMPLOYMENTS.length };
