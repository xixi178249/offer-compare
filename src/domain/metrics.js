import { resolveOffer } from './offers.js';
import { CITY_MAP } from '../data/cities.js';
import { stabilitySubs } from './stability.js';

/**
 * 指标层：把"一个 Offer"翻译成 14 个可比较的子指标
 * ------------------------------------------------------------------
 * 设计原则（也是这个系统能被解释的前提）：
 *   · 每根曲线都是"分段线性"，锚点写在代码里、也写在文档里 → 用户能追问"为什么 4000 块结余是 45 分"。
 *   · 子指标尽量是真实世界的量（元、小时、分钟、㎡），归一化只发生在最后一公里。
 *   · 每个子指标都带 status（known / default / missing），供上层做降级。
 */

/* ------------------------------ 基础工具 ------------------------------ */

/** 分段线性映射：x 落在 points 的锚点之间就线性插值，两端截断 */
export function curve(x, points) {
  if (x == null || !Number.isFinite(x)) return null;
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (x <= x1) {
      const t = (x - x0) / (x1 - x0);
      return y0 + (y1 - y0) * t;
    }
  }
  return points[points.length - 1][1];
}

const round1 = (n) => Math.round(n * 10) / 10;
const round0 = (n) => Math.round(n);
export const fmtMoney = (n) => {
  if (n == null || Number.isNaN(n)) return '—';
  const v = Math.round(n);
  return `${v < 0 ? '-' : ''}¥${Math.abs(v).toLocaleString('zh-CN')}`;
};

/* ------------------------------ 收入：税后估算 ------------------------------ */

// 综合所得年度税率表（2026 沿用）
const ANNUAL_BRACKETS = [
  [36000, 0.03, 0],
  [144000, 0.1, 2520],
  [300000, 0.2, 16920],
  [420000, 0.25, 31920],
  [660000, 0.3, 52920],
  [960000, 0.35, 85920],
  [Infinity, 0.45, 181920],
];

export function annualTax(taxable) {
  if (taxable <= 0) return 0;
  const [, rate, deduct] = ANNUAL_BRACKETS.find(([cap]) => taxable <= cap);
  return Math.max(0, taxable * rate - deduct);
}

/**
 * 税后年收入估算（够用就好的口径）
 * 五险一金个人部分：养老 8% + 医疗 2% + 失业 0.5%，公积金按城市常见比例
 * 专项附加扣除：租房 1500/月（应届生最常见的一项）
 * 简化点：不设缴费基数上限、不考虑年终奖单独计税 —— 会在文档里注明。
 */
export function estimateNet(grossAnnual, city) {
  const social = grossAnnual * 0.105;
  const fund = grossAnnual * (city?.fund ?? 0.08);
  const specialDeduction = 1500 * 12;
  const taxable = Math.max(0, grossAnnual - social - fund - 60000 - specialDeduction);
  const tax = annualTax(taxable);
  const netAnnual = grossAnnual - social - fund - tax;
  return {
    grossAnnual,
    social,
    fund,
    tax,
    taxable,
    netAnnual,
    netMonthly: netAnnual / 12,
    fundMonthly: fund / 12,
    taxMonthly: tax / 12,
  };
}

/* ------------------------------ 各维度的映射曲线 ------------------------------ */

export const CURVES = {
  // 月结余（元）：P0 重修 —— 原来 1.6 万就摸到 94 分、"多存一万"只值 2 分，
  // 于是 2 万月薪和 6 万月薪的结论几乎一样。现在把区分度铺满 3k–5w 区间。
  disposable: [
    [0, 0],
    [3000, 15],
    [6000, 33],
    [10000, 52],
    [15000, 66],
    [22000, 79],
    [32000, 90],
    [50000, 100],
  ],
  // 结余率（0-1）：高收入者普遍 >55%，原来的 55% 封顶让这一项对高薪完全失去区分度
  savingsRate: [
    [0, 0],
    [0.1, 20],
    [0.2, 40],
    [0.3, 56],
    [0.45, 70],
    [0.6, 82],
    [0.75, 91],
    [0.9, 97],
    [1, 100],
  ],
  // 年包（元）：作为"市场议价能力"的代理变量，顶端放到 160 万
  grossAnnual: [
    [100000, 18],
    [150000, 32],
    [200000, 44],
    [300000, 60],
    [450000, 76],
    [700000, 88],
    [1100000, 95],
    [1600000, 100],
  ],
  // 每周可自由支配小时
  freeHours: [
    [25, 2],
    [30, 15],
    [35, 32],
    [40, 48],
    [45, 62],
    [50, 75],
    [55, 85],
    [60, 93],
    [70, 100],
  ],
  // 每周加班小时（越少越好）
  overtime: [
    [0, 100],
    [4, 88],
    [8, 72],
    [12, 54],
    [16, 36],
    [22, 18],
    [30, 4],
  ],
  // 年假天数
  leave: [
    [0, 0],
    [5, 32],
    [10, 55],
    [15, 76],
    [20, 92],
    [25, 100],
  ],
  // 房租 / 税后月薪
  rentRatio: [
    [0.08, 100],
    [0.12, 96],
    [0.18, 87],
    [0.25, 72],
    [0.3, 59],
    [0.35, 45],
    [0.45, 22],
    [0.55, 6],
    [0.7, 0],
  ],
  // 单程通勤（分钟）
  commute: [
    [10, 100],
    [20, 90],
    [30, 78],
    [40, 66],
    [50, 53],
    [60, 40],
    [80, 20],
    [100, 6],
  ],
  // 城市宜居度
  amenity: [
    [70, 45],
    [75, 62],
    [80, 74],
    [85, 86],
    [90, 95],
    [95, 100],
  ],
  // 居住面积（㎡）
  area: [
    [8, 10],
    [12, 40],
    [16, 60],
    [25, 80],
    [40, 95],
    [60, 100],
  ],
  // 平台层级 1-5
  tier: [
    [1, 18],
    [2, 38],
    [3, 58],
    [4, 76],
    [5, 92],
  ],
};

const RANK = { missing: 0, default: 1, known: 2 };
/** 组合指标取最弱的那个输入状态 */
const worst = (...list) => list.reduce((a, b) => (RANK[b] < RANK[a] ? b : a), 'known');

/* ------------------------------ 子指标清单 ------------------------------ */

/**
 * 每个子指标：{ key, dim, label, weight, unit, value, score, status, note }
 * 权重在同一维度内归一化（这里直接写成和为 1）
 */
export function computeMetrics(offer) {
  const r = resolveOffer(offer);
  const { city } = r;

  // --- 收入 ---
  const grossAnnual = (r.base ?? 0) * (r.months ?? 12) + (r.bonus ?? 0) + (r.subsidy ?? 0) * 12;
  const net = r.base == null ? null : estimateNet(grossAnnual, city);
  // 公积金是"在账上但能用的钱"（租房、买房、退休都能取），不能当它不存在
  // —— 否则 12% 公积金比例的城市会被 5% 的城市白白压一头。
  const cashMonthly = net?.netMonthly ?? null;
  const fundMonthly = net?.fundMonthly ?? null;
  const takeHomeMonthly = net ? net.netMonthly + net.fundMonthly : null;
  const disposable =
    takeHomeMonthly != null && r.rent != null && r.living != null ? takeHomeMonthly - r.rent - r.living : null;
  const savingsRate = disposable != null && takeHomeMonthly > 0 ? disposable / takeHomeMonthly : null;
  const incomeStatus = r.status.baseMonthly;
  const grossStatus = worst(
    r.status.baseMonthly,
    r.status.monthsPerYear,
    r.status.bonusAnnual,
    r.status.subsidyMonthly,
  );

  const subs = [];

  subs.push({
    key: 'disposable',
    dim: 'income',
    label: '月结余',
    weight: 0.38,
    value: disposable,
    unit: '元/月',
    display: disposable == null ? '—' : `${fmtMoney(disposable)}/月`,
    score: curve(disposable, CURVES.disposable),
    status: disposable == null ? 'missing' : worst(incomeStatus, r.status.rentMonthly, r.status.livingMonthly),
    note:
      disposable == null
        ? '缺少月薪或成本数据'
        : `税后现金 ${fmtMoney(net.netMonthly)} + 公积金 ${fmtMoney(net.fundMonthly)} − 房租 ${fmtMoney(r.rent)} − 生活 ${fmtMoney(r.living)}`,
  });

  subs.push({
    key: 'savings',
    dim: 'income',
    label: '结余率',
    weight: 0.37,
    value: savingsRate,
    unit: '%',
    display: savingsRate == null ? '—' : `${round0(savingsRate * 100)}%`,
    score: curve(savingsRate, CURVES.savingsRate),
    status: savingsRate == null ? 'missing' : worst(incomeStatus, r.status.rentMonthly, r.status.livingMonthly),
    note: '结余 / 税后收入，衡量现金流的健康度',
  });

  subs.push({
    key: 'gross',
    dim: 'income',
    label: '年包竞争力',
    weight: 0.25,
    value: r.base == null ? null : grossAnnual,
    unit: '元/年',
    display: r.base == null ? '—' : `${(grossAnnual / 10000).toFixed(1)} 万`,
    score: r.base == null ? null : curve(grossAnnual, CURVES.grossAnnual),
    status: grossStatus,
    note: '月薪×月数 + 年终 + 补贴，代表市场议价能力',
  });

  // --- 时间 ---
  const weeklyWork =
    r.workDays != null && r.workStart != null && r.workEnd != null
      ? r.workDays * Math.max(0, r.workEnd - r.workStart - 1) + (r.overtime ?? 0) * 1
      : null;
  const commuteWeekly = r.commute != null ? (r.commute * 2 * (r.workDays ?? 5)) / 60 : null;
  const discretionary =
    weeklyWork != null && commuteWeekly != null
      ? Math.max(0, 168 - 56 - 21 - weeklyWork - commuteWeekly - (r.weekendDuty ? 6 : 0))
      : null;

  subs.push({
    key: 'freeHours',
    dim: 'time',
    label: '每周自由时间',
    weight: 0.5,
    value: discretionary,
    unit: '小时/周',
    display: discretionary == null ? '—' : `${round1(discretionary)} h`,
    score: curve(discretionary, CURVES.freeHours),
    status:
      discretionary == null
        ? 'missing'
        : worst(
            r.status.workStart,
            r.status.workEnd,
            r.status.workDays,
            r.status.overtimeHoursWeekly,
            r.status.commuteMinutes,
          ),
    note: '168h − 睡眠 56h − 家务 21h − 工作 − 通勤' + (r.weekendDuty ? ' − 周末值班 6h' : ''),
  });

  subs.push({
    key: 'overtime',
    dim: 'time',
    label: '每周加班',
    weight: 0.28,
    value: r.overtime,
    unit: '小时/周',
    display: r.overtime == null ? '—' : `${round1(r.overtime)} h`,
    score: curve(r.overtime, CURVES.overtime),
    status: r.status.overtimeHoursWeekly,
    note: '越少越好；超过 12h 会明显侵蚀恢复时间',
  });

  subs.push({
    key: 'leave',
    dim: 'time',
    label: '年假',
    weight: 0.22,
    value: r.leave,
    unit: '天',
    display: r.leave == null ? '—' : `${round1(r.leave)} 天`,
    score: curve(r.leave, CURVES.leave),
    status: r.status.annualLeaveDays,
    note: '应届生法定 5 天起，公司额外给多少是真实福利',
  });

  // --- 居住 ---
  const rentRatio = net && r.rent != null && net.netMonthly > 0 ? r.rent / net.netMonthly : null;

  subs.push({
    key: 'rentRatio',
    dim: 'living',
    label: '房租收入比',
    weight: 0.35,
    value: rentRatio,
    unit: '%',
    display: rentRatio == null ? '—' : `${round0(rentRatio * 100)}%`,
    score: curve(rentRatio, CURVES.rentRatio),
    status: rentRatio == null ? 'missing' : worst(incomeStatus, r.status.rentMonthly),
    note: '国际经验值 30% 是警戒线，超过 35% 压力明显',
  });

  subs.push({
    key: 'commute',
    dim: 'living',
    label: '单程通勤',
    weight: 0.25,
    value: r.commute,
    unit: '分钟',
    display: r.commute == null ? '—' : `${round0(r.commute)} 分钟`,
    score: curve(r.commute, CURVES.commute),
    status: r.status.commuteMinutes,
    note: '按每天往返 2 次计入时间成本',
  });

  subs.push({
    key: 'amenity',
    dim: 'living',
    label: '城市宜居度',
    weight: 0.2,
    value: city.amenity ?? null,
    unit: '分',
    display: city.amenity == null ? '—' : `${city.amenity} 分`,
    score: city.amenity == null ? null : curve(city.amenity, CURVES.amenity),
    status: city.amenity == null ? 'missing' : 'known',
    note:
      city.amenity == null
        ? `${city.name}：底表里没有这个城市，宜居度不给分（缺失不猜）`
        : `${city.name}：医疗、气候、便利度、文娱的合成值（城市级数据）`,
  });

  subs.push({
    key: 'area',
    dim: 'living',
    label: '居住面积',
    weight: 0.2,
    value: r.areaM2,
    unit: '㎡',
    display: r.areaM2 == null ? '—' : `约 ${r.areaM2} ㎡`,
    score: curve(r.areaM2, CURVES.area),
    status: r.areaM2 == null ? 'missing' : (r.status.areaM2 ?? 'default'),
    note: '整租一居约 55㎡、合租单间约 14㎡（按租金模式推断）',
  });

  // --- 成长 ---
  subs.push({
    key: 'roleFit',
    dim: 'growth',
    label: '岗位匹配',
    weight: 0.32,
    value: r.roleFit,
    unit: '分',
    display: r.roleFit == null ? '—' : `${round0(r.roleFit)} 分`,
    score: r.roleFit,
    status: r.status.roleFit,
    note: '岗位内容与你三年目标的一致性（自评）',
  });

  subs.push({
    key: 'tier',
    dim: 'growth',
    label: '平台层级',
    weight: 0.24,
    value: r.tier,
    unit: '级',
    display: r.tier == null ? '—' : `${r.tier} 级`,
    score: curve(r.tier, CURVES.tier),
    status: r.status.companyTier,
    note: '1 创业 / 3 中厂 / 5 顶级平台，决定下一份工作的起点',
  });

  subs.push({
    key: 'industry',
    dim: 'growth',
    label: '本地行业密度',
    weight: 0.22,
    value: city.industry?.[r.industry] ?? null,
    unit: '分',
    display: city.industry?.[r.industry] == null ? '—' : `${city.industry[r.industry]} 分`,
    score: city.industry?.[r.industry] == null ? null : city.industry[r.industry],
    status: city.industry?.[r.industry] == null ? 'missing' : 'known',
    note: `${city.name} 的该行业岗位密度，影响跳槽选择面`,
  });

  subs.push({
    key: 'team',
    dim: 'growth',
    label: '团队质量',
    weight: 0.22,
    value: r.teamQuality,
    unit: '分',
    display: r.teamQuality == null ? '—' : `${round0(r.teamQuality)} 分`,
    score: r.teamQuality,
    status: r.status.teamQuality,
    note: '直属 leader、组内水位、能不能学到东西（自评）',
  });

  /* 第 5 维：稳定性。四个子指标来自单位性质 / 用工性质 / 收入结构 / 落户难度，
     全部可追溯到用户填的字段或公开名录，没有一项是"感觉这家公司稳"。 */
  subs.push(...stabilitySubs(r));

  return {
    resolved: r,
    city,
    net,
    grossAnnual,
    netMonthly: net?.netMonthly ?? null,
    cashMonthly,
    fundMonthly,
    takeHomeMonthly,
    disposable,
    savingsRate,
    weeklyWork,
    commuteWeekly,
    discretionary,
    rentRatio,
    subs,
    statuses: r.status,
    issues: r.issues,
  };
}

export { CITY_MAP };
