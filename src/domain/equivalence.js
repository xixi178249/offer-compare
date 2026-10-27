/**
 * 把"分差"换算成"月薪"。
 *
 * 思路：总分对月薪的局部斜率 = 多给 1 元月薪能买回多少分。
 * 于是某一维度的差距 × 斜率 = 要拿多少钱才能补上这一维。
 *
 * 这是"边际兑换率"，只在当前月薪附近成立；超过 ±30% 的涨薪幅度，
 * 收益曲线（个税、房租占比）会明显弯曲，所以卡片上必须写清适用区间。
 */
import { scoreOffer } from './scoring.js';
import { contributions } from './explain.js';

/** 月薪每 +1 元能涨多少分（取 +8% 或 +600 元的差分近似） */
export function salarySensitivity(row, weights) {
  const base = Number(row?.offer?.baseMonthly);
  if (!base || base <= 0 || row?.score == null) return null;
  const delta = Math.max(600, Math.round(base * 0.08));
  const bumped = scoreOffer({ ...row.offer, baseMonthly: base + delta }, weights);
  if (bumped?.score == null) return null;
  const gain = bumped.score - row.score;
  if (!(gain > 1e-6)) return null; // 已经饱和：再多钱也不加分
  return delta / gain;
}

/**
 * @returns {{rate:number|null, rows:Array, total:number, net:number, saturated:boolean}}
 */
export function equivalences(A, B, weights) {
  const contribs = contributions(A, B);
  const rate = salarySensitivity(B, weights) ?? salarySensitivity(A, weights);
  const rows = contribs.map((c) => ({
    ...c,
    money: rate == null ? null : c.contribution * rate,
  }));
  const total = rows.reduce((s, r) => s + Math.abs(r.money ?? 0), 0);
  const net = rows.reduce((s, r) => s + (r.money ?? 0), 0);
  return {
    rate,
    rows,
    total,
    net,
    /* 单维超过 6 万/月就认为线性外推已经不可信 */
    saturated: rows.some((r) => Math.abs(r.money ?? 0) > 60000),
  };
}

/** 便于测试：Σ(money) 应约等于 总分差 × 斜率 */
export function totalMoney(rows) {
  return rows.reduce((s, r) => s + (r.money ?? 0), 0);
}
