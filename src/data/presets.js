/**
 * 人格化权重预设 + 演示数据
 * ------------------------------------------------------------------
 * 权重四维：income 收入成本 / time 时间自由 / living 居住舒适 / growth 职业成长
 * 原始权重是 0-100 的滑块值，计算时会归一化，所以不必凑成 100。
 */

export const DIMENSIONS = [
  {
    id: 'income',
    name: '收入成本',
    short: '收入',
    color: '#4F5DFF',
    desc: '税后现金流减去房租与生活成本后，真正能存下的钱。',
    question: '一年下来，我能攒多少？',
  },
  {
    id: 'time',
    name: '时间自由',
    short: '时间',
    color: '#0EA5A4',
    desc: '扣除工作与通勤后，每周可自由支配的小时数。',
    question: '我下班后还有没有自己的生活？',
  },
  {
    id: 'living',
    name: '居住舒适',
    short: '居住',
    color: '#F59E0B',
    desc: '房租收入比、住得开不开、通勤长短与城市宜居度。',
    question: '住得舒不舒服、通勤累不累？',
  },
  {
    id: 'growth',
    name: '职业成长',
    short: '成长',
    color: '#EC4899',
    desc: '岗位匹配、平台层级、团队质量与本地行业密度。',
    question: '三年后我值多少钱？',
  },
];

export const DIM_MAP = Object.fromEntries(DIMENSIONS.map((d) => [d.id, d]));

export const PERSONAS = [
  {
    id: 'balanced',
    name: '均衡型',
    hint: '四个维度同等重要，适合还没想清楚优先级的人',
    weights: { income: 50, time: 50, living: 50, growth: 50 },
  },
  {
    id: 'money',
    name: '搞钱型',
    hint: '先攒第一桶金，接受加班与通勤',
    weights: { income: 90, time: 20, living: 25, growth: 55 },
  },
  {
    id: 'life',
    name: '生活型',
    hint: '下班后有生活，拒绝用健康换钱',
    weights: { income: 40, time: 85, living: 80, growth: 30 },
  },
  {
    id: 'growth',
    name: '成长型',
    hint: '看三年后的自己，愿意为平台和赛道让渡短期收益',
    weights: { income: 40, time: 35, living: 30, growth: 95 },
  },
  {
    id: 'stable',
    name: '求稳型',
    hint: '不折腾，落户、编制、生活半径优先',
    weights: { income: 60, time: 55, living: 60, growth: 40 },
  },
];

/** 默认权重 = 均衡型 */
export const DEFAULT_WEIGHTS = { ...PERSONAS[0].weights };

/** 演示场景 A：三个城市的真实取舍（钱多 / 平台 / 生活） */
export const DEMO_OFFERS = [
  {
    cityId: 'shenzhen',
    company: '某硬件大厂',
    role: '结构工程师',
    baseMonthly: 20000,
    monthsPerYear: 14,
    bonusAnnual: 20000,
    subsidyMonthly: 2000,
    rentMode: 'share',
    rentMonthly: null,
    livingMonthly: null,
    workStart: 9,
    workEnd: 19.5,
    workDays: 5,
    overtimeHoursWeekly: 12,
    annualLeaveDays: 5,
    weekendDuty: true,
    commuteMinutes: 45,
    companyTier: 4,
    roleFit: 62,
    teamQuality: 70,
    targetIndustry: 'hardware',
  },
  {
    cityId: 'hangzhou',
    company: '某互联网大厂',
    role: '产品经理',
    baseMonthly: 15000,
    monthsPerYear: 15,
    bonusAnnual: 10000,
    subsidyMonthly: 1000,
    rentMode: 'share',
    rentMonthly: null,
    livingMonthly: null,
    workStart: 10,
    workEnd: 20,
    workDays: 5,
    overtimeHoursWeekly: 9,
    annualLeaveDays: 8,
    weekendDuty: false,
    commuteMinutes: 35,
    companyTier: 3,
    roleFit: 88,
    teamQuality: 75,
    targetIndustry: 'internet',
  },
  {
    cityId: 'chengdu',
    company: '某研究所',
    role: '算法工程师',
    baseMonthly: 12000,
    monthsPerYear: 13,
    bonusAnnual: 30000,
    subsidyMonthly: 600,
    rentMode: 'share',
    rentMonthly: null,
    livingMonthly: null,
    workStart: 8.5,
    workEnd: 17.5,
    workDays: 5,
    overtimeHoursWeekly: 4,
    annualLeaveDays: 15,
    weekendDuty: false,
    commuteMinutes: 25,
    companyTier: 2,
    roleFit: 70,
    teamQuality: 62,
    targetIndustry: 'biotech',
  },
];

/** 演示场景 B：三种"数据不完整"一次看全 —— 估算(B) / 缺失(C) / 不可比(D) */
export const DEMO_OFFERS_PARTIAL = [
  {
    ...DEMO_OFFERS[0],
    // 月薪给了，但居住侧全空：房租没定、城市支出和通勤都不知道
    rentMode: 'manual',
    rentMonthly: null,
    livingMonthly: null,
    commuteMinutes: null,
  },
  {
    ...DEMO_OFFERS[1],
    overtimeHoursWeekly: null,  // 加班情况不清楚 → 用默认值估算
    teamQuality: null,
  },
  {
    ...DEMO_OFFERS[2],
    baseMonthly: null,          // 月薪还在谈 → 不参与排名
  },
];
