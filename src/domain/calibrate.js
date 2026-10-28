/**
 * 权重校准：从若干次强制二选一里反推隐含权重。
 *
 * 模型：P(选左边) = σ( Σ_d w_d · (S_left,d − S_right,d) / 15 )
 * 拟合：负对数似然 + 以自评为先验的二次惩罚，在单纯形上做网格搜索。
 *       只有 4 个参数、样本只有十来条，全局网格比梯度下降更稳，也不会卡在边界。
 * 归一：w 始终 Σw = 1，输出时乘以 100 变成"百分比权重"。
 */
import { DIM_KEYS } from './scoring.js';

const SCALE = 10; // 10 分的维度差约等于一个单位的效用（越小越"相信"选择记录）
const LAMBDA = 0.1; // 先验强度：越小越相信选择记录，越大越贴近自评
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const D = DIM_KEYS.length;

function normalize(vec) {
  const sum = vec.reduce((a, b) => a + b, 0);
  return sum > 0 ? vec.map((v) => v / sum) : vec.map(() => 1 / vec.length);
}

/** 把 0-1 的权重转成加起来正好 100 的整数百分比 */
const MIN_PCT = 4;
// 先验强度：16 轮二选一撑不起 5 个自由参数，偏差要往自评方向收一点，
// 否则一步就跨 20 分。这个值是按蒙特卡洛挑的（见 scripts/audit-model.mjs 第 7 节）。
// 不让某维归零：题库撑不起"一点都不在乎"这么强的结论

function toPct(vec) {
  const raw = normalize(vec).map((v) => Math.round(v * 100));
  for (let i = 0; i < D; i += 1) if (raw[i] < MIN_PCT) raw[i] = MIN_PCT;
  const diff = 100 - raw.reduce((a, b) => a + b, 0);
  if (diff !== 0) {
    let idx = 0;
    for (let i = 1; i < D; i += 1) if (raw[i] > raw[idx]) idx = i;
    raw[idx] = Math.max(MIN_PCT, raw[idx] + diff);
    const left = 100 - raw.reduce((a, b) => a + b, 0);
    if (left !== 0) raw[idx] += left;
  }
  return Object.fromEntries(DIM_KEYS.map((k, i) => [k, raw[i]]));
}

/** 先验：用户第二步自己拖的权重（0-100） */
export function priorVector(prior) {
  const v = DIM_KEYS.map((k) => Math.max(0, Number(prior?.[k]) || 0));
  return v.some((x) => x > 0) ? normalize(v) : DIM_KEYS.map(() => 1 / D);
}

/** 单纯形网格：把 units 份平均分给 D 个维度（不重不漏） */
function* simplexGrid(units) {
  const cur = new Array(D).fill(0);
  function* walk(i, left) {
    if (i === D - 1) {
      cur[i] = left;
      yield cur.map((v) => v / units);
      return;
    }
    for (let take = 0; take <= left; take += 1) {
      cur[i] = take;
      yield* walk(i + 1, left - take);
    }
  }
  yield* walk(0, units);
}

/** 在最优点附近按 1% 精度再搜一圈（保持 Σ=1） */
function* fineGrid(center, span) {
  const base = center.map((v) => Math.round(v * 100));
  const cur = new Array(D).fill(0);
  function* walk(i, used) {
    if (i === D - 1) {
      const last = -used;
      if (Math.abs(last) > span) return;
      const v = base[i] + last;
      if (v < 0) return;
      cur[i] = v;
      yield cur.map((x) => x / 100);
      return;
    }
    for (let d = -span; d <= span; d += 1) {
      const v = base[i] + d;
      if (v < 0) continue;
      cur[i] = v;
      yield* walk(i + 1, used + d);
    }
  }
  yield* walk(0, 0);
}

/**
 * @param {Array<{id:string,a:object,b:object,pick:'a'|'b'}>} choices
 * @param {object} prior 自评权重 {income,time,living,growth}: 0-100
 */
export function fitWeights(choices, prior, opts = {}) {
  const scale = opts.scale ?? SCALE;
  const lambda = opts.lambda ?? LAMBDA;
  const p0 = priorVector(prior);
  const list = Array.isArray(choices) ? choices.filter((c) => c && c.a && c.b) : [];

  if (!list.length) {
    return {
      weights: toPct(p0),
      raw: Object.fromEntries(DIM_KEYS.map((k, i) => [k, p0[i]])),
      accuracy: null,
      logLoss: null,
      samples: 0,
    };
  }

  // 每一行翻转成"选中的一边为正"，于是目标恒为 y = 1
  const X = list.map((c) => {
    const chosen = c.pick === 'a' ? c.a : c.b;
    const other = c.pick === 'a' ? c.b : c.a;
    return DIM_KEYS.map((k) => ((chosen[k] ?? 0) - (other[k] ?? 0)) / scale);
  });

  const nll = (w) => {
    let s = 0;
    for (const x of X) {
      const u = dot(w, x);
      s += u >= 0 ? Math.log1p(Math.exp(-u)) : -u + Math.log1p(Math.exp(u));
    }
    return s / X.length;
  };
  const objective = (w) => nll(w) + lambda * w.reduce((a, v, i) => a + (v - p0[i]) ** 2, 0);

  let best = p0.slice();
  let bestVal = objective(best);
  for (const w of simplexGrid(20)) {
    const v = objective(w);
    if (v < bestVal - 1e-12) {
      bestVal = v;
      best = w;
    }
  }
  for (const w of fineGrid(best, 5)) {
    const v = objective(w);
    if (v < bestVal - 1e-12) {
      bestVal = v;
      best = w;
    }
  }

  const hit = X.filter((x) => dot(best, x) > 0).length;
  return {
    weights: toPct(best),
    raw: Object.fromEntries(DIM_KEYS.map((k, i) => [k, best[i]])),
    accuracy: hit / X.length,
    logLoss: nll(best),
    samples: X.length,
  };
}

const sig = (p) => JSON.stringify(DIM_KEYS.map((k) => p[k]));

/**
 * 一致性：复测轮选的"内容"是否和首轮一致（左右互换不影响判断）。
 * sameSide 高 = 一直在点位置，而不是在点内容。
 */
export function consistencyOf(choices) {
  const first = new Map();
  let tested = 0;
  let kept = 0;
  let sideKept = 0;
  for (const c of Array.isArray(choices) ? choices : []) {
    if (!c?.a || !c?.b) continue;
    const chosen = c.pick === 'a' ? c.a : c.b;
    if (!first.has(c.id)) {
      first.set(c.id, { sig: sig(chosen), pick: c.pick });
      continue;
    }
    tested += 1;
    if (sig(chosen) === first.get(c.id).sig) kept += 1;
    if (c.pick === first.get(c.id).pick) sideKept += 1;
  }
  return {
    tested,
    rate: tested ? kept / tested : null,
    sameSide: tested ? sideKept / tested : null,
  };
}

/** 解读：变化最大的两个维度 */
export function describeShift(fitted, prior) {
  const rows = DIM_KEYS.map((k) => ({ k, delta: (fitted[k] ?? 0) - (prior[k] ?? 0) }));
  rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return rows.slice(0, 2).map((r) => ({ key: r.k, delta: Math.round(r.delta) }));
}
