/**
 * 主观分的敏感性检查：你打的分，到底改变了结论没有？
 *
 * 为什么需要这一层：
 *   岗位匹配、团队氛围是 0-100 自评。人对被高看的公司会填 85、对被低看的填 60，
 *   模型于是把这份偏见算进分数，再以「综合领先 3.1 分」的口吻还给用户——
 *   这是决策工具最危险的失败模式：确认偏误的放大器。
 *
 * 这里的做法不是把主观分从模型里删掉（那会假装模型没有主观成分），而是：
 *   把主观分统一拉到中性值，重算一遍排名，告诉你结论会不会变。
 *   单项拉平和「全部拉平」都算，因为两份好感叠起来常常比单项更早翻盘。
 */
import { rankOffers } from './scoring.js';

/** 主观字段（用户自己拖的滑块），以及它们落在哪个维度。 */
export const SUBJECTIVE_FIELDS = [
  { key: 'roleFit', label: '岗位匹配', dim: 'growth', weightInDim: 0.32 },
  { key: 'teamQuality', label: '团队氛围', dim: 'growth', weightInDim: 0.22 },
];

/** 中性值：不是 0（否定），也不是 100（吹捧），就是"没意见"。 */
export const NEUTRAL_SUBJECTIVE = 60;

/** 要试的几种拉平方式：单项两个 + 合在一起一个。 */
const VARIANTS = [
  { label: '岗位匹配', keys: ['roleFit'] },
  { label: '团队氛围', keys: ['teamQuality'] },
  { label: '主观分全拉平', keys: ['roleFit', 'teamQuality'], combined: true },
];

function nameOf(row) {
  if (!row) return '';
  const o = row.offer;
  return o.company || '这份 Offer';
}

function neutralize(offers, keys) {
  return offers.map((o) => {
    const copy = { ...o };
    for (const k of keys) copy[k] = NEUTRAL_SUBJECTIVE;
    return copy;
  });
}

/**
 * @param {Array} offers 原始 offer 列表
 * @param {object} weights 权重
 */
export function subjectiveSensitivity(offers, weights) {
  const list = Array.isArray(offers) ? offers : [];
  const base = rankOffers(list, weights);
  const baseTop = nameOf(base.rows[0]);

  const variants = VARIANTS.map((v) => {
    const ranked = rankOffers(neutralize(list, v.keys), weights);
    const top = nameOf(ranked.rows[0]);
    return {
      label: v.label,
      keys: v.keys,
      combined: Boolean(v.combined),
      top,
      changed: base.rows.length > 0 && top !== baseTop,
      margin: ranked.margin,
      leadScore: ranked.rows[0] ? ranked.rows[0].score : null,
    };
  });

  const combined = variants[variants.length - 1];
  const changed = variants.filter((v) => v.changed);
  const anySubjective = list.some((o) => o.roleFit != null || o.teamQuality != null);

  return {
    baseTop,
    baseMargin: base.margin,
    variants,
    combined,
    changed,
    // 结论稳不稳，只看最保守的"全部拉平"这一种
    stable: !combined.changed,
    anySubjective,
    // 成长维度里主观分占的份额（权重固定，不随用户变化）
    subjectiveShare: SUBJECTIVE_FIELDS.reduce((s, f) => s + f.weightInDim, 0),
  };
}

/** 给 UI 的一段人话。 */
export function sensitivityText(sens) {
  if (!sens.anySubjective) return '这些 Offer 都没填主观分，排名完全来自可核对的数字。';
  if (sens.stable) {
    return (
      '把「岗位匹配」和「团队氛围」都拉到 ' +
      NEUTRAL_SUBJECTIVE +
      ' 分（中性），第一名仍是「' +
      sens.baseTop +
      '」——结论不靠你的好感撑着。'
    );
  }
  return (
    '把「' +
    sens.combined.label +
    '」拉到 ' +
    NEUTRAL_SUBJECTIVE +
    ' 分，第一名就从「' +
    sens.baseTop +
    '」变成「' +
    sens.combined.top +
    '」——这次的排名是被自评推动的，先别当成客观结论。'
  );
}
