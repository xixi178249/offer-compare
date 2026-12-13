import { getCity, CITY_MAP } from '../data/cities.js';
import { EMPLOYER_MAP, EMPLOYMENT_MAP } from '../data/employers.js';

/**
 * Offer 的数据模型
 * ------------------------------------------------------------------
 * 一个 Offer = 一份"城市 × 岗位 × 收入 × 时间 × 居住 × 成长"的快照。
 * 所有数值字段都可以为空（null），空值走三层 Fallback：
 *   1) known   用户填的
 *   2) default 用城市/行业中位数补齐（参与打分，置信度打折）
 *   3) missing 没有任何依据 → 该指标退出计算，维度覆盖率下降
 *
 * 注意：baseMonthly 没有 default 层。月薪是这个模型的锚点，
 * 它缺失时不猜，直接把"收入成本"维度整体剔出排名 —— 这是设计选择，不是偷懒。
 */

export const TIER_LABELS = {
  1: '小型 / 创业',
  2: '成长期',
  3: '中厂 / 腰部',
  4: '头部大厂',
  5: '顶级平台',
};

let seq = 0;
export const nextId = () => `offer-${Date.now().toString(36)}-${(seq += 1)}`;

export const EMPTY_OFFER = {
  cityId: 'hangzhou',
  company: '',
  role: '',
  // 收入
  baseMonthly: null,
  monthsPerYear: 13,
  bonusAnnual: 0,
  subsidyMonthly: 0,
  // 居住成本
  rentMode: 'share', // share 合租 | whole 整租 | manual 手动填租金
  rentMonthly: null,
  livingMonthly: null,
  commuteMinutes: null,
  // 时间
  workStart: 9,
  workEnd: 19,
  workDays: 5,
  overtimeHoursWeekly: 8,
  annualLeaveDays: 8,
  weekendDuty: false,
  // 成长
  companyTier: 3,
  roleFit: 60,
  teamQuality: 60,
  targetIndustry: 'internet',
  // 居住面积：留空就按租住方式推断（14㎡ 合租 / 55㎡ 整租），填了就用填的
  areaM2: null,
  // 稳定性（第 5 维）：这两项没有兜底，没填就是没填
  employerType: null,
  employment: null,
};

export function createOffer(patch = {}, id) {
  return { id: id || nextId(), ...EMPTY_OFFER, ...patch };
}

export const isBlank = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
export const isFilled = (v) => !isBlank(v);

/** 把输入值安全转成数字，空 -> null */
export function toNumber(v) {
  if (isBlank(v)) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[,¥\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/**
 * 合理区间：超出的值一律钳制并记一条 issue。
 * 这些上下界不是"业务规则"，而是"输入错误"和"极端但真实"的分界线
 * —— 比如月薪 -15000、19 点上班 9 点下班，都不该变成高分。
 */
export const FIELD_RANGES = {
  baseMonthly: [0, 500000],
  monthsPerYear: [1, 24],
  bonusAnnual: [0, 3000000],
  subsidyMonthly: [0, 100000],
  rentMonthly: [0, 200000],
  livingMonthly: [0, 100000],
  commuteMinutes: [0, 240],
  workStart: [0, 23],
  workEnd: [1, 24],
  workDays: [1, 7],
  overtimeHoursWeekly: [0, 60],
  annualLeaveDays: [0, 60],
  roleFit: [0, 100],
  teamQuality: [0, 100],
  companyTier: [1, 5],
  areaM2: [5, 200],
};

const FIELD_LABELS = {
  baseMonthly: '月薪',
  monthsPerYear: '发薪月数',
  bonusAnnual: '年终奖',
  subsidyMonthly: '每月补贴',
  rentMonthly: '房租',
  livingMonthly: '城市月支出',
  commuteMinutes: '单程通勤',
  workStart: '上班时间',
  workEnd: '下班时间',
  workDays: '每周工作天数',
  overtimeHoursWeekly: '每周加班',
  annualLeaveDays: '年假',
  roleFit: '岗位匹配度',
  teamQuality: '团队氛围',
  companyTier: '公司层级',
  areaM2: '居住面积',
};

const showNum = (n) => (Number.isInteger(n) ? n.toLocaleString('zh-CN') : String(Math.round(n * 100) / 100));

/**
 * 把用户填的原始 Offer 解析成"用于计算的完整字段 + 每个字段的来源状态"。
 * 返回值多一个 issues 数组：{ key, level: 'error'|'warn', text }
 */
export function resolveOffer(offer) {
  const city = getCity(offer.cityId);
  const status = {};
  const issues = [];

  const clampField = (key, value) => {
    const range = FIELD_RANGES[key];
    if (!range) return value;
    const [lo, hi] = range;
    if (value < lo || value > hi) {
      const fixed = Math.min(hi, Math.max(lo, value));
      issues.push({
        key,
        level: 'error',
        text: `${FIELD_LABELS[key] ?? key} ${showNum(value)} 超出合理范围（${showNum(lo)}–${showNum(hi)}），已按 ${showNum(fixed)} 计算`,
      });
      return fixed;
    }
    return value;
  };

  const pick = (key, fallback, mode = 'default') => {
    const raw = toNumber(offer[key]);
    if (raw !== null) {
      status[key] = 'known';
      return clampField(key, raw);
    }
    if (fallback === null || fallback === undefined) {
      status[key] = 'missing';
      return null;
    }
    status[key] = mode;
    return fallback;
  };

  const base = pick('baseMonthly', null); // 不兜底
  const months = pick('monthsPerYear', 13);
  const bonus = pick('bonusAnnual', 0);
  const subsidy = pick('subsidyMonthly', 0);

  // 租金：手动填 > 租金模式对应的城市中位 > 缺失
  let rent;
  const manualRent = toNumber(offer.rentMonthly);
  if (manualRent !== null) {
    rent = clampField('rentMonthly', manualRent);
    status.rentMonthly = 'known';
  } else if (offer.rentMode === 'whole') {
    // 「其他城市」没有底表数字：这时只能等用户自己填，不拿别的城市顶替
    rent = city.rentWhole ?? null;
    status.rentMonthly = rent == null ? 'missing' : 'default';
  } else if (offer.rentMode === 'share') {
    rent = city.rentShare ?? null;
    status.rentMonthly = rent == null ? 'missing' : 'default';
  } else {
    rent = null;
    status.rentMonthly = 'missing';
  }

  const living = pick('livingMonthly', city.living);
  const commute = pick('commuteMinutes', city.commute);
  let workStart = pick('workStart', 9);
  let workEnd = pick('workEnd', 19);
  // 下班必须晚于上班：否则 168 小时里"工作时间"会变成 0，自由时间虚高
  if (!(workEnd - workStart >= 2)) {
    issues.push({
      key: 'workEnd',
      level: 'error',
      text: `上班 ${showNum(workStart)} 点 / 下班 ${showNum(workEnd)} 点：下班得比上班晚 2 小时以上，已按 9:00–19:00 计算`,
    });
    workStart = 9;
    workEnd = 19;
    status.workStart = 'default';
    status.workEnd = 'default';
  }
  const workDays = pick('workDays', 5);
  const overtime = pick('overtimeHoursWeekly', 8);
  const leave = pick('annualLeaveDays', 8);
  const weekendDuty = isBlank(offer.weekendDuty) ? false : Boolean(offer.weekendDuty);
  if (isBlank(offer.weekendDuty)) status.weekendDuty = 'default';
  else status.weekendDuty = 'known';

  const tier = pick('companyTier', 3);
  const roleFit = pick('roleFit', 60);
  const teamQuality = pick('teamQuality', 60);
  const industry = offer.targetIndustry || 'internet';

  // 稳定性：只接受底表里的枚举值，认不出来就算没填（不瞎猜单位性质）
  const employerType = EMPLOYER_MAP[offer.employerType] ? offer.employerType : null;
  status.employerType = employerType ? 'known' : 'missing';
  const employment = EMPLOYMENT_MAP[offer.employment] ? offer.employment : null;
  status.employment = employment ? 'known' : 'missing';

  // "住得开不开"：用户填了面积就用它；没填才按租住方式推断
  // （整租一居 ≈ 55㎡、合租单间 ≈ 14㎡）。推断值只是代理变量，状态标 default，
  // 不会再因为"手动填租金"而让面积从 14 跳到 55——那会让分数在阈值处不连续。
  let areaM2;
  const manualArea = toNumber(offer.areaM2);
  if (manualArea !== null) {
    areaM2 = clampField('areaM2', manualArea);
    status.areaM2 = 'known';
  } else {
    if (offer.rentMode === 'whole') areaM2 = 55;
    else if (offer.rentMode === 'share') areaM2 = 14;
    else if (rent != null && city.rentWhole != null) areaM2 = rent >= city.rentWhole * 0.7 ? 55 : 14;
    else areaM2 = null;
    status.areaM2 = areaM2 != null ? 'default' : 'missing';
  }

  return {
    city,
    industry,
    base,
    months,
    bonus,
    subsidy,
    rent,
    living,
    commute,
    areaM2,
    workStart,
    workEnd,
    workDays,
    overtime,
    leave,
    weekendDuty,
    tier,
    roleFit,
    teamQuality,
    employerType,
    employment,
    status,
    issues,
  };
}

const CORE_KEYS = [
  'baseMonthly',
  'monthsPerYear',
  'rentMonthly',
  'livingMonthly',
  'commuteMinutes',
  'overtimeHoursWeekly',
  'annualLeaveDays',
  'roleFit',
  'companyTier',
];

/** 填写完整度 0-1（只统计核心字段，用于置信度里的"人类努力"项） */
export function completeness(offer) {
  const known = CORE_KEYS.filter((k) => !isBlank(offer[k])).length;
  return known / CORE_KEYS.length;
}

/** 展示用标题：优先用户输入的"公司 · 岗位"，否则"城市 · Offer N" */
export function offerTitle(offer, index) {
  const city = CITY_MAP[offer.cityId]?.name || '未选城市';
  const parts = [offer.company?.trim(), offer.role?.trim()].filter(Boolean);
  if (parts.length) return parts.join(' · ');
  return `${city} · Offer ${index + 1}`;
}

export function offerCityName(offer) {
  return CITY_MAP[offer.cityId]?.name || '未选城市';
}
