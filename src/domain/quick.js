// 先出结果，再谈精确。
//
// 评审里最重的一条是：表单太重，用户在第一屏就流失。
// 所以第 1 步的入口改成「城市 + 公司 + 月薪」，三格就能出粗版结论；
// 这里只负责两件纯计算的事：
//   1. quickReady：够不够开始比较（至少两份有月薪，和评分层的硬规则一致）
//   2. gapPlan：这份 Offer 还有哪些项是估算/缺失的，按影响排序，供结果页提示补齐
//
// 注意：这里不产生任何分数，也不估算"补齐能加几分"。
// 分数只由 scoring.js 算；这里的"影响"是子指标权重，不是分数增量。

import { DIM_MAP } from '../data/presets.js';
import { isBlank } from './offers.js';
import { DIM_KEYS } from './scoring.js';

/** 第一屏只要这三样就能出结果 */
export const QUICK_FIELDS = ['cityId', 'company', 'baseMonthly'];

/** 补这一项该去哪问 —— 一句人话，不给用户留"我该填什么"的空 */
const TIPS = {
  rentMonthly: '问 HR 有没有宿舍/房补，或按同城租金填',
  rentMode: '整租还是合租，决定面积推断',
  livingMonthly: '吃饭交通这些，按自己习惯估一个数',
  commuteMinutes: '地图查一下单程通勤',
  overtimeHoursWeekly: '问在职的人，一周大概加几个小时',
  workStart: '作息直接问 HR',
  workEnd: '作息直接问 HR',
  workDays: '大小周、单休都算进来',
  annualLeaveDays: 'offer 或员工手册里写着',
  monthsPerYear: '几个月薪，问清楚是 12 还是 13/14/15',
  bonusAnnual: '年终奖写没写进 offer，差别很大',
  subsidyMonthly: '房补、餐补、交通补，按月加总',
  employerType: '单位性质：机关/事业/央企/地方国企/外企/民企/创业/外包',
  employment: '编制、正式合同、外包派遣，别按公司名想当然',
  roleFit: '这份工作和你能力的匹配度，自己打 0–100',
  teamQuality: '团队氛围，自己打 0–100',
  areaM2: '住多大，填了就不用按租住方式推断',
};

/** 至少两份填了月薪才能比较（月薪是模型的锚点，缺了不猜） */
export function quickReady(offers) {
  return offers.filter((o) => !isBlank(o.baseMonthly)).length >= 2;
}

/**
 * 每份 Offer 还差什么。
 * @param {Array} rows scoreOffer 的结果数组（含 dims）
 * @returns {{offers: Array, total: number, dims: Array<{dim:string,label:string,count:number}>}}
 */
export function gapPlan(rows = []) {
  const dimCount = new Map();

  const offers = rows.map((row) => {
    const items = [];
    for (const dim of DIM_KEYS) {
      const d = row.dims?.[dim];
      if (!d) continue;
      const bucket = [
        ...(d.missingSubs || []).map((s) => ({ ...s, status: 'missing' })),
        ...(d.estimatedSubs || []).map((s) => ({ ...s, status: 'default' })),
      ];
      for (const sub of bucket) {
        items.push({
          key: sub.key,
          label: sub.label,
          dim,
          dimLabel: DIM_MAP[dim]?.short || dim,
          weight: sub.weight ?? 0,
          status: sub.status,
          tip: TIPS[sub.key] || '',
        });
      }
    }

    // 权重大的先补：同样花一分钟，先补影响大的
    items.sort((a, b) => b.weight - a.weight);
    const seen = new Set();
    const unique = items.filter((it) => (seen.has(it.key) ? false : seen.add(it.key)));

    for (const it of unique) dimCount.set(it.dim, (dimCount.get(it.dim) || 0) + 1);

    return {
      id: row.offer?.id,
      name: row.offer?.company || row.offer?.role || `第 ${(row.rank ?? 0) + 1} 份 Offer`,
      rank: row.rank,
      items: unique.slice(0, 4),
      total: unique.length,
      estimated: unique.filter((it) => it.status === 'default').length,
      missing: unique.filter((it) => it.status === 'missing').length,
      completeness: row.completeness ?? null,
    };
  });

  const dims = [...dimCount.entries()]
    .map(([dim, count]) => ({ dim, label: DIM_MAP[dim]?.short || dim, count }))
    .sort((a, b) => b.count - a.count);

  return {
    offers,
    total: offers.reduce((s, o) => s + o.total, 0),
    dims,
  };
}

/** 一句话概括，给结果页当副标题 */
export function gapHeadline(plan) {
  if (!plan || !plan.total) return '每一项都是你填的，结论里没有估算。';
  const dimText = plan.dims.length
    ? `主要在${plan.dims.map((d) => d.label).join('、')}这 ${plan.dims.length} 个维度上。`
    : '';
  return `还有 ${plan.total} 项是估算或缺失，${dimText}补上就重算，不用重填。`;
}
