import { computeMetrics } from './metrics.js';
import { completeness } from './offers.js';
import { DIMENSIONS } from '../data/presets.js';

export const DIM_KEYS = DIMENSIONS.map((d) => d.id);

const STATUS_WEIGHT = { known: 1, default: 0.75, missing: 0 };

/**
 * 权重归一化：滑块是 0-100 的"相对重要性"，计算时归一。
 * 全 0 时退回等权，避免除以 0。
 */
export function normalizeWeights(weights) {
  const raw = Object.fromEntries(DIM_KEYS.map((k) => [k, Math.max(0, Number(weights?.[k]) || 0)]));
  const sum = DIM_KEYS.reduce((s, k) => s + raw[k], 0);
  if (sum <= 0) return Object.fromEntries(DIM_KEYS.map((k) => [k, 1 / DIM_KEYS.length]));
  return Object.fromEntries(DIM_KEYS.map((k) => [k, raw[k] / sum]));
}

/**
 * 单份 Offer 打分：维度分 → 综合分 + 覆盖率
 * 覆盖率 = Σ(维度权重 × 维度覆盖率)，缺失的维度直接按 0 计入分母。
 */
export function scoreOffer(offer, weights) {
  const metrics = computeMetrics(offer);
  const weightNorm = normalizeWeights(weights);
  const dims = {};

  for (const dim of DIM_KEYS) {
    const subs = metrics.subs.filter((s) => s.dim === dim);
    let wSum = 0;
    let acc = 0;
    let covSum = 0;
    for (const s of subs) {
      const cov = STATUS_WEIGHT[s.status] ?? 0;
      covSum += s.weight * cov;
      if (cov > 0 && s.score != null && Number.isFinite(s.score)) {
        wSum += s.weight * cov;
        acc += s.weight * cov * s.score;
      }
    }
    const score = wSum > 0 ? acc / wSum : null;
    dims[dim] = {
      id: dim,
      score,
      coverage: covSum,
      subs,
      excluded: score == null,
      estimatedSubs: subs.filter((s) => s.status === 'default'),
      missingSubs: subs.filter((s) => s.status === 'missing'),
    };
  }

  // 有没有月薪，决定这份 Offer 是否可比较（不是"分数高低"，是"能不能比"）
  const comparable = metrics.resolved.base != null;
  let wTotal = 0;
  let acc = 0;
  let covTotal = 0;
  let covDenom = 0;
  for (const k of DIM_KEYS) {
    const w = weightNorm[k];
    covDenom += w;
    covTotal += w * dims[k].coverage;
    if (dims[k].score != null && w > 0) {
      wTotal += w;
      acc += w * dims[k].score;
    }
  }
  const score = comparable && wTotal > 0 ? acc / wTotal : null;
  const coverage = covDenom > 0 ? covTotal / covDenom : 0;
  const excludedDims = DIM_KEYS.filter((k) => dims[k].score == null && weightNorm[k] > 0);
  const usedWeights = Object.fromEntries(
    DIM_KEYS.map((k) => [k, wTotal > 0 && dims[k].score != null ? weightNorm[k] / wTotal : 0]),
  );

  // 缺月薪 = 缺模型的锚点。收入维剔掉之后剩下的三维全靠默认值，
  // 给这种 Offer 一个"看起来很精确"的 59 分并让它参与排名，是假精确。
  const level = comparable
    ? degradeLevel(coverage, excludedDims.length)
    : {
        code: 'D',
        label: '信息不足',
        tone: 'danger',
        message: '没有月薪：不参与排名，只保留在清单里。月薪是模型的锚点，缺了不猜。',
      };

  return {
    offer,
    metrics,
    weightNorm,
    usedWeights,
    dims,
    score,
    coverage,
    excludedDims,
    comparable,
    issues: metrics.issues ?? [],
    completeness: completeness(offer),
    level,
  };
}

/**
 * 降级分级（就是简历里说的"数据缺失场景下展示基础分析结果"）
 *   A 完整      → 正常排名
 *   B 部分估算  → 部分指标用城市中位数补齐，分数照给，但要标出来
 *   C 基础分析  → 有维度被整体剔除，剩余维度按权重重新归一化
 *   D 数据不足  → 只给"方向性判断"，不给精确排名
 */
export function degradeLevel(coverage, excludedCount) {
  if (coverage < 0.45 || excludedCount >= 2) {
    return {
      code: 'D',
      label: '数据不足',
      tone: 'danger',
      message: '关键字段缺失过多，当前结果只能作为方向参考，不建议据此做决定。',
    };
  }
  if (coverage < 0.7 || excludedCount === 1) {
    return {
      code: 'C',
      label: '基础分析',
      tone: 'warn',
      message: '有维度缺失，已从排名中剔除，剩余维度按权重重新归一化。',
    };
  }
  if (coverage < 0.9) {
    return {
      code: 'B',
      label: '部分估算',
      tone: 'info',
      message: '部分指标使用了城市中位数补齐，结论方向可靠、精度有限。',
    };
  }
  return { code: 'A', label: '数据完整', tone: 'ok', message: '所有维度均由你填写的数据计算得出。' };
}

/** 排名：分数倒序，并算出与第一名的差距。没有月薪的 Offer 单独放到 skipped 里。 */
export function rankOffers(offers, weights) {
  const scored = offers.map((o) => scoreOffer(o, weights));
  const rows = scored.filter((r) => r.comparable && r.score != null);
  const skipped = scored.filter((r) => !r.comparable || r.score == null);
  rows.sort((a, b) => b.score - a.score);
  const top = rows[0]?.score ?? null;
  rows.forEach((r, i) => {
    r.rank = i;
    r.gapToTop = top == null ? null : top - r.score;
    r.gapToNext = i === 0 ? null : rows[i - 1].score - r.score; // 与上一名（更高分）的差距
    r.gapToBelow = i + 1 < rows.length ? r.score - rows[i + 1].score : null; // 与下一名（更低分）的差距
  });
  const margin = rows.length > 1 ? rows[0].score - rows[1].score : 0;
  rows.forEach((r) => {
    // 置信度看"离最近的那个名次有多远"：第 3、4 名不该借用第一名的分差。
    const gaps = [r.gapToNext, r.gapToBelow].filter((g) => g != null && Number.isFinite(g));
    r.nearestGap = gaps.length ? Math.min(...gaps) : 10; // 只有一份时没有邻居，按"不确定"兜底
    r.confidence = confidenceOf(r, r.nearestGap);
  });
  return { rows, skipped, margin, isTie: margin < 2.5, weightNorm: normalizeWeights(weights) };
}

/**
 * 置信度：数据覆盖率（占大头）+ 与最近名次的差距 + 用户填表完整度
 * 差距小不代表"错"，只代表"别信排名，要信解释"。
 * gap 是"离最近的那个名次有多远"，不是"离第一名有多远"。
 */
export function confidenceOf(row, gap) {
  const marginPart = Math.min(1, Math.max(0, gap) / 10);
  const conf = 0.55 * row.coverage + 0.25 * marginPart + 0.2 * (row.completeness ?? 0.5);
  return Math.round(Math.min(0.99, Math.max(0.05, conf)) * 100);
}

export function confidenceLabel(conf) {
  if (conf >= 78) return { text: '高', tone: 'ok' };
  if (conf >= 58) return { text: '中', tone: 'info' };
  return { text: '低', tone: 'warn' };
}
