import { DIM_KEYS, scoreOffer } from './scoring.js';
import { DIM_MAP } from '../data/presets.js';
import { offerTitle, offerCityName } from './offers.js';
import { fmtMoney } from './metrics.js';

/**
 * Explainability 模块
 * ------------------------------------------------------------------
 * 三类产出，从粗到细：
 *   1) 归因（Attribution）：哪个维度、哪个子指标贡献了分差，附上真实数值对照。
 *   2) 反事实（Counterfactual）：改哪个条件、改到多少，结论会翻转 —— 这是"可复盘"的关键。
 *   3) 置信度与警告：数据够不够、哪些是估算、哪些因素没进模型。
 *
 * 全部是确定性模板 + 真实数值，没有"AI 编理由"的空间。
 */

const signed = (n, digits = 1) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(digits)}`;

/** 维度贡献分解：usedWeights 在公共维度上重新归一，保证 Σ贡献 ≈ 总分差 */
export function contributions(A, B) {
  const common = DIM_KEYS.filter((k) => A.dims[k].score != null && B.dims[k].score != null);
  const wsum = common.reduce((s, k) => s + A.weightNorm[k], 0) || 1;
  return common
    .map((k) => {
      const w = A.weightNorm[k] / wsum;
      const dScore = A.dims[k].score - B.dims[k].score;
      return {
        dim: k,
        label: DIM_MAP[k].name,
        weight: w,
        scoreA: A.dims[k].score,
        scoreB: B.dims[k].score,
        delta: dScore,
        contribution: w * dScore,
        driver: pickDriver(A.dims[k].subs, B.dims[k].subs),
      };
    })
    .sort((a, b) => b.contribution - a.contribution);
}

/** 在某一维度里，找出"分差最大且双方都有数"的子指标，用来解释为什么是这个维度 */
/**
 * 贡献之和与总分差的差额。
 * 维度不全（一方缺月薪/缺某一维）时两边分母不同，Σ贡献 ≠ 分差——
 * 这个残差要显式说出来，不能让它变成一个看不见的误差。
 */
export function contributionGap(A, B) {
  const items = contributions(A, B);
  const sum = items.reduce((s, c) => s + c.contribution, 0);
  const total = A.score - B.score;
  const commonDims = DIM_KEYS.filter((k) => A.dims[k].score != null && B.dims[k].score != null);
  return {
    items,
    sum,
    total,
    residual: total - sum,
    commonDims,
    droppedDims: DIM_KEYS.filter((k) => !commonDims.includes(k)),
  };
}

function pickDriver(subsA, subsB) {
  const mapB = Object.fromEntries(subsB.map((s) => [s.key, s]));
  const pairs = subsA
    .filter((s) => s.score != null && mapB[s.key]?.score != null)
    .map((s) => ({
      a: s,
      b: mapB[s.key],
      gap: (s.score - mapB[s.key].score) * s.weight,
    }))
    .sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap));
  if (!pairs.length) return null;
  const top = pairs[0];
  return {
    label: top.a.label,
    aText: top.a.display,
    bText: top.b.display,
    aScore: top.a.score,
    bScore: top.b.score,
    gap: top.gap,
    note: top.a.note,
  };
}

/** 把贡献转成人话（对比双方的名称由报告头与卡片标题给出，这里不再重复） */
export function reasonText(c) {
  const d = c.driver;
  const headline = `${c.label} ${signed(c.contribution)} 分`;
  if (!d) return `${headline}（该维度缺少可比数据）`;
  const detail = `${d.label} ${d.aText}，对方 ${d.bText}（子项得分 ${Math.round(d.aScore)} vs ${Math.round(d.bScore)}）`;
  const verdict = c.contribution >= 0 ? '拉开差距' : '被对方反超';
  return `${headline}：${verdict}，关键在${detail}。`;
}

/* ------------------------------ 反事实：临界点搜索 ------------------------------ */

const VARS = [
  {
    key: 'baseMonthly',
    label: '月薪',
    apply: (o, v) => ({ ...o, baseMonthly: Math.round(v) }),
    current: (o) => o.baseMonthly,
    range: (o) => [o.baseMonthly * 0.5, o.baseMonthly * 1.8],
    format: (v) => fmtMoney(v),
    dir: (v, cur) => (v > cur ? '提到' : '降到'),
    step: (v, cur) => `${v >= cur ? '+' : '−'}${Math.abs(Math.round((v / cur - 1) * 100))}%`,
  },
  {
    key: 'rentMonthly',
    label: '月租',
    // 只改租金，不改租住方式：改了 rentMode 会让"居住面积"从 14㎡ 跳到 55㎡，
    // 分数就会在阈值处跳一下，二分搜索会收敛到一个假的无差异点。
    apply: (o, v) => ({ ...o, rentMonthly: Math.round(v) }),
    current: (o, r) => r.rent,
    range: (o, r) => [r.rent * 0.4, r.rent * 1.8],
    format: (v) => `${fmtMoney(v)}/月`,
    dir: (v, cur) => (v > cur ? '涨到' : '降到'),
    step: (v, cur) => `${v >= cur ? '+' : '−'}${Math.abs(Math.round((v / cur - 1) * 100))}%`,
  },
  {
    key: 'overtimeHoursWeekly',
    label: '每周加班',
    apply: (o, v) => ({ ...o, overtimeHoursWeekly: Math.round(v * 10) / 10 }),
    current: (o) => o.overtimeHoursWeekly,
    range: () => [0, 30],
    format: (v) => `${Math.round(v * 10) / 10} 小时/周`,
    dir: (v, cur) => (v > cur ? '涨到' : '降到'),
    step: () => '',
  },
  {
    key: 'commuteMinutes',
    label: '单程通勤',
    apply: (o, v) => ({ ...o, commuteMinutes: Math.round(v) }),
    current: (o) => o.commuteMinutes,
    range: () => [10, 90],
    format: (v) => `${Math.round(v)} 分钟`,
    dir: (v, cur) => (v > cur ? '涨到' : '降到'),
    step: () => '',
  },
  {
    key: 'roleFit',
    label: '岗位匹配',
    apply: (o, v) => ({ ...o, roleFit: Math.round(v) }),
    current: (o) => o.roleFit,
    range: () => [0, 100],
    format: (v) => `${Math.round(v)} 分`,
    dir: (v, cur) => (v > cur ? '提到' : '降到'),
    step: () => '',
  },
];

/**
 * 在给定变量上二分搜索"打平点"。
 * 返回 null 表示该变量在合理区间内无法翻转结论。
 */
function searchRoot(v, lo, hi) {
  const fLo = v(lo);
  const fHi = v(hi);
  if (fLo == null || fHi == null) return null;
  if (Math.sign(fLo) === Math.sign(fHi)) return null;
  let a = lo;
  let b = hi;
  let fa = fLo;
  for (let i = 0; i < 44; i += 1) {
    const mid = (a + b) / 2;
    const fm = v(mid);
    if (fm == null) return null;
    if (Math.sign(fm) === Math.sign(fa)) {
      a = mid;
      fa = fm;
    } else {
      b = mid;
    }
  }
  return (a + b) / 2;
}

/**
 * 找出"最省力"的翻转条件：对所有可调变量 × 双方 offer 试一遍，
 * 取相对变化最小的那个。
 */
export function findCounterfactual(A, B, weights) {
  if (!A || !B || A.score == null || B.score == null) return null;
  let best = null;

  for (const side of ['A', 'B']) {
    const self = side === 'A' ? A : B;
    const other = side === 'A' ? B : A;
    for (const def of VARS) {
      const cur = def.current(self.offer, self.metrics.resolved);
      if (cur == null || !Number.isFinite(cur)) continue;
      const [lo, hi] = def.range(self.offer, self.metrics.resolved);
      if (!(hi > lo)) continue;
      const f = (val) => {
        const mutated = def.apply(self.offer, val);
        const s = scoreOffer(mutated, weights);
        if (s.score == null) return null;
        return s.score - other.score;
      };
      const root = searchRoot(f, lo, hi);
      if (root == null) continue;
      const rel = Math.abs(root - cur) / Math.max(1, Math.abs(cur));
      const candidate = { ...def, side, root, cur, rel };
      if (!best || rel < best.rel) best = candidate;
    }
  }
  if (!best) return null;
  if (best.rel < 0.012) return null; // 已经打平，不用给反事实

  const selfName = best.side === 'A' ? offerTitle(A.offer, 0) : offerTitle(B.offer, 1);
  const winner = best.side === 'A' ? B : A;
  return {
    varKey: best.key,
    selfName,
    winnerName: offerTitle(winner.offer, 0),
    cur: best.cur,
    target: best.root,
    text: `若「${selfName}」的${best.label}从 ${best.format(best.cur)} ${best.dir(best.root, best.cur)} ${best.format(best.root)}${best.step(best.root, best.cur) ? `（${best.step(best.root, best.cur)}）` : ''}，两者将打平。`,
    short: `${best.label} ${best.format(best.cur)} → ${best.format(best.root)}`,
  };
}

/* ------------------------------ 组装最终报告 ------------------------------ */

export function buildReport(ranked, weights) {
  const { rows, margin, isTie } = ranked;
  if (!rows.length) return null;
  const A = rows[0];
  const B = rows[1];
  const nameA = offerTitle(A.offer, 0);
  const nameB = B ? offerTitle(B.offer, 1) : null;

  const gapInfo = B ? contributionGap(A, B) : null;
  const contribs = gapInfo ? gapInfo.items : [];
  const pros = contribs.filter((c) => c.contribution > 0.05).slice(0, 2);
  const cons = contribs
    .filter((c) => c.contribution < -0.05)
    .sort((a, b) => a.contribution - b.contribution)
    .slice(0, 1);

  const reasons = [
    ...pros.map((c) => ({ tone: 'pro', text: reasonText(c) })),
    ...cons.map((c) => ({ tone: 'con', text: reasonText(c) })),
  ];

  const warnings = [];
  for (const r of rows) {
    if (r.excludedDims.length) {
      const names = r.excludedDims.map((k) => DIM_MAP[k].name).join('、');
      warnings.push({
        tone: 'warn',
        text: `「${offerTitle(r.offer, r.rank)}」的${names}维度数据不足，已从排名中剔除，其余维度按权重重新归一化。`,
      });
    }
    const est = Object.entries(r.dims)
      .flatMap(([, d]) => d.estimatedSubs.map((s) => ({ dim: d.id, sub: s })))
      .slice(0, 3);
    if (est.length) {
      const uniq = [...new Set(est.map((e) => e.sub.label))];
      warnings.push({
        tone: 'info',
        text: `「${offerTitle(r.offer, r.rank)}」的${uniq.join('、')}使用了城市中位数估算（${offerCityName(r.offer)}），可填写实际值提高精度。`,
      });
    }
  }
  if (isTie && rows.length > 1) {
    warnings.push({
      tone: 'warn',
      text: `前两名分差只有 ${margin.toFixed(1)} 分（< 2.5 分），属于平局：不要看排名，去看下面的取舍项。`,
    });
  }

  // 维度不齐时的残差：不说清楚，读者会以为"贡献加起来正好等于分差"
  if (gapInfo && Math.abs(gapInfo.residual) > 0.3) {
    const dropped = gapInfo.droppedDims.map((k) => DIM_MAP[k].name).join('、');
    warnings.push({
      tone: 'warn',
      text: `这次对比只覆盖 ${gapInfo.commonDims.length}/${DIM_KEYS.length} 个维度（${dropped}不可比），有 ${Math.abs(gapInfo.residual).toFixed(1)} 分差额来自维度不齐，不是谁更好。`,
    });
  }

  // 缺月薪的 Offer 不参与排名（模型不给假精确的分数），但必须在报告里点名
  const skipped = ranked.skipped ?? [];
  if (skipped.length) {
    const names = skipped.map((r) => `「${offerTitle(r.offer, 0)}」`).join('、');
    warnings.push({
      tone: 'warn',
      text: `${names}没有填月薪，未参与排名。收入是这套模型的锚点，缺了就不猜；补齐后会自动加入比较。`,
    });
  }

  // 非量化因素：不参与打分，但必须提示，否则就是"假精确"
  const nonQuant = [...new Set(rows.map((r) => r.metrics.city.id))]
    .map((id) => rows.find((r) => r.metrics.city.id === id).metrics.city)
    .filter((c) => c.hukou !== 'easy')
    .map((c) => `${c.name}：${c.hukouNote}`);

  const headline = B
    ? isTie
      ? `「${nameA}」综合 ${A.score.toFixed(1)} 分，与「${nameB}」几乎打平（仅差 ${margin.toFixed(1)} 分）。`
      : `「${nameA}」综合 ${A.score.toFixed(1)} 分，领先「${nameB}」${margin.toFixed(1)} 分。`
    : `「${nameA}」综合 ${A.score.toFixed(1)} 分；再加一份 Offer 即可做对比。`;

  const summary = [
    B && pros.length
      ? `优势在${pros.map((p) => p.label).join('和')}，${cons.length ? `代价是${cons.map((c) => c.label).join('')}` : '没有明显短板'}。`
      : '',
  ]
    .filter(Boolean)
    .join('');

  return {
    rows,
    A,
    B,
    margin,
    isTie,
    headline,
    summary,
    reasons,
    warnings,
    nonQuant,
    gapInfo,
    counterfactual: B ? findCounterfactual(A, B, weights) : null,
  };
}
