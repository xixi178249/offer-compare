/**
 * 方案 1（权重反推）+ 方案 2（等价月薪）的离线自测。
 * node scripts/test-calibrate.mjs
 */
import { fitWeights, consistencyOf, describeShift } from '../src/domain/calibrate.js';
import { equivalences, salarySensitivity } from '../src/domain/equivalence.js';
import { PROFILE_PAIRS } from '../src/data/profiles.js';
import { DIM_KEYS, rankOffers, scoreOffer } from '../src/domain/scoring.js';
import { DEMO_OFFERS } from '../src/data/presets.js';

let pass = 0;
let fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${name} ${extra}`);
  }
};

/* --------------------------- 伪随机 --------------------------- */
let seed = 20261023;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/** 模拟一个"真权重是 truth"的用户：按期望效用选，偶尔（noise 越大越随意）会手滑 */
function simulate(truth, noise = 0) {
  return PROFILE_PAIRS.map((p) => {
    const u = DIM_KEYS.reduce((s, k) => s + (truth[k] ?? 0) * (p.a[k] - p.b[k]), 0);
    const pickA = noise ? rnd() < sigmoid(u / noise) : u > 0;
    return { id: p.id, a: p.a, b: p.b, pick: pickA ? 'a' : 'b' };
  });
}

const vec = (w) => DIM_KEYS.map((k) => w[k] ?? 0);
const mae = (x, y) => vec(x).reduce((s, v, i) => s + Math.abs(v - vec(y)[i]), 0) / vec(x).length;

/* --------------------------- 权重反推 --------------------------- */

console.log('\n[权重反推]');
{
  const truth = { income: 0.55, time: 0.1, living: 0.12, growth: 0.23 };
  const prior = { income: 40, time: 55, living: 60, growth: 95 }; // 自评：以为自己最看重成长
  const choices = simulate(truth);
  const fitted = fitWeights(choices, prior);
  const err = mae(fitted.weights, { income: 55, time: 10, living: 12, growth: 23 });
  ok(
    '能从 10 次选择里大致还原真权重（平均误差 < 16 分）',
    err < 16,
    `误差 ${err.toFixed(1)} 分，拟合 ${JSON.stringify(fitted.weights)}`,
  );
  ok('权重归一后加总为 100', DIM_KEYS.reduce((s, k) => s + fitted.weights[k], 0) === 100);
  ok(
    '反推结果把收入排到第一',
    fitted.weights.income === Math.max(...vec(fitted.weights)),
    JSON.stringify(fitted.weights),
  );
  ok(
    '与自评出现明显偏移（成长被下调）',
    fitted.weights.growth - prior.growth < -15,
    `成长 ${fitted.weights.growth} vs 自评 ${prior.growth}`,
  );
  const shift = describeShift(fitted.weights, prior);
  ok('describeShift 返回 2 条最大偏移', shift.length === 2, JSON.stringify(shift));
  ok('训练集上的解释力不错', fitted.accuracy >= 0.9, `accuracy=${fitted.accuracy?.toFixed(2)}`);
}

{
  // 极端用户：只看钱
  const choices = PROFILE_PAIRS.map((p) => ({
    id: p.id,
    a: p.a,
    b: p.b,
    pick: p.a.income >= p.b.income ? 'a' : 'b',
  }));
  const fitted = fitWeights(choices, { income: 25, time: 25, living: 25, growth: 25 });
  ok(
    '只看钱的用户，收入权重最高',
    fitted.weights.income === Math.max(...vec(fitted.weights)),
    JSON.stringify(fitted.weights),
  );
  ok('只看钱的用户，收入权重超过 35', fitted.weights.income >= 35, `income=${fitted.weights.income}`);
}

{
  // 无样本时退回先验
  const fitted = fitWeights([], { income: 10, time: 20, living: 30, growth: 40, stability: 25 });
  ok(
    '没有选择记录时等于先验',
    (() => {
      const keys = Object.keys(fitted.weights);
      const vals = keys.map((k) => fitted.weights[k]);
      const sum = vals.reduce((a, b) => a + b, 0);
      const maxKey = keys[vals.indexOf(Math.max(...vals))];
      const minKey = keys[vals.indexOf(Math.min(...vals))];
      return Math.abs(sum - 100) <= 2 && maxKey === 'growth' && minKey === 'income';
    })(),
    JSON.stringify(fitted.weights),
  );
  ok('样本数为 0 时不报错', fitted.samples === 0 && fitted.accuracy === null);
}

/* --------------------------- 一致性 --------------------------- */

console.log('\n[一致性]');
{
  const base = PROFILE_PAIRS.find((p) => p.id === 'income-time' && !p.repeat);
  const swap = PROFILE_PAIRS.find((p) => p.id === 'income-time' && p.repeat);
  ok(
    '复测轮确实是同一对画像左右互换',
    JSON.stringify(swap.a) === JSON.stringify(base.b) && JSON.stringify(swap.b) === JSON.stringify(base.a),
  );

  const consistent = [
    { id: base.id, a: base.a, b: base.b, pick: 'a' },
    { id: swap.id, a: swap.a, b: swap.b, pick: 'b' }, // 左边换成另一侧后改选右边 = 同一份内容
  ];
  const c = consistencyOf(consistent);
  ok('换了位置仍选同一份内容 → 一致率 100%', c.rate === 1, JSON.stringify(c));
  ok('此时没有位置偏好', c.sameSide === 0, JSON.stringify(c));

  const sticky = [
    { id: base.id, a: base.a, b: base.b, pick: 'a' },
    { id: swap.id, a: swap.a, b: swap.b, pick: 'a' },
  ];
  const c2 = consistencyOf(sticky);
  ok('复测死点左边 → 识别为位置偏好', c2.sameSide === 1 && c2.rate === 0, JSON.stringify(c2));
}

/* --------------------------- 等价月薪 --------------------------- */

console.log('\n[等价月薪]');
{
  const weights = { income: 50, time: 50, living: 50, growth: 50 };
  const ranked = rankOffers(DEMO_OFFERS, weights);
  const [A, B] = ranked.rows;
  const eq = equivalences(A, B, weights);

  ok('能算出"每分多少钱"的汇率', eq.rate > 0 && Number.isFinite(eq.rate), `rate=${Math.round(eq.rate)} 元/分`);
  ok('汇率处在合理区间（500–20000 元/分）', eq.rate > 500 && eq.rate < 20000, String(Math.round(eq.rate)));
  ok('五个维度都有折算结果', eq.rows.length === 5 && eq.rows.every((r) => r.money != null));

  const sumMoney = eq.rows.reduce((s, r) => s + r.money, 0);
  const expect = (A.score - B.score) * eq.rate;
  ok('折算总额 ≈ 总分差 × 汇率', Math.abs(sumMoney - expect) < 1e-6, `${sumMoney.toFixed(1)} vs ${expect.toFixed(1)}`);
  ok(
    '维度折算的符号与贡献一致',
    eq.rows.every((r) => Math.sign(r.money) === Math.sign(r.contribution) || Math.abs(r.contribution) < 1e-9),
  );
  ok(
    '领先方的维度折出正数（可以用钱换）',
    eq.rows.filter((r) => r.contribution > 0.1).every((r) => r.money > 0),
  );
}

{
  // 收入饱和：月薪涨了分不涨 → 不能给汇率
  const weights = { income: 100, time: 0, living: 0, growth: 0 };
  const rich = { ...DEMO_OFFERS[0], baseMonthly: 260000 };
  const row = scoreOffer(rich, weights);
  const s = salarySensitivity(row, weights);
  ok('高薪饱和时汇率返回 null 而不是 Infinity', s === null || Number.isFinite(s), String(s));
}

{
  // 缺月薪时不该崩：P0 之后这种 Offer 直接不参与排名
  const weights = { income: 50, time: 50, living: 50, growth: 50 };
  const broken = { ...DEMO_OFFERS[1], baseMonthly: null };
  const ranked = rankOffers([DEMO_OFFERS[0], broken], weights);
  ok(
    '缺月薪的 offer 不进可比较行列',
    ranked.rows.length === 1 && ranked.skipped.length === 1,
    `rows ${ranked.rows.length} / skipped ${ranked.skipped.length}`,
  );
  const eq = equivalences(ranked.rows[0], ranked.rows[0], weights);
  ok(
    '单份 Offer 的折算不出 NaN',
    eq.rows.every((r) => r.money == null || Number.isFinite(r.money)),
  );
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
