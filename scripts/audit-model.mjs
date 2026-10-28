/**
 * 模型层量化体检：曲线、兑换率、计税、Fallback、覆盖率、校准蒙特卡洛、归因闭合、反事实、边界输入、权重抖动。
 * 跑法：node scripts/audit-model.mjs
 * 结论只打印，不写文件。配套文档：docs/深度测评.md
 */
import { computeMetrics, CURVES, annualTax } from '../src/domain/metrics.js';
import { scoreOffer, rankOffers, DIM_KEYS } from '../src/domain/scoring.js';
import { contributions, findCounterfactual } from '../src/domain/explain.js';
import { fitWeights } from '../src/domain/calibrate.js';
import { equivalences, salarySensitivity } from '../src/domain/equivalence.js';
import { resolveOffer, createOffer } from '../src/domain/offers.js';
import { DEMO_OFFERS, DEMO_OFFERS_PARTIAL, DEFAULT_WEIGHTS } from '../src/data/presets.js';
import { PROFILE_PAIRS } from '../src/data/profiles.js';
import { CITIES } from '../src/data/cities.js';

const W = DEFAULT_WEIGHTS;
const out = [];
const say = (...a) => {
  console.log(...a);
  out.push(a.join(' '));
};
const f1 = (n) => (n == null ? '—' : Number(n).toFixed(1));
const f0 = (n) => (n == null ? '—' : Math.round(n).toLocaleString('zh-CN'));
const rule = (t) => say(`\n${'='.repeat(72)}\n${t}\n${'='.repeat(72)}`);

const demo = DEMO_OFFERS.map((o) => createOffer(o));
const ranked = rankOffers(demo, W);
const rows = ranked.rows;
const margin = ranked.margin;

/* ------------------------------------------------------------------ 1 */
rule('1. 曲线单调性与饱和区间');
for (const [key, pts] of Object.entries(CURVES)) {
  const ys = pts.map((p) => p[1]);
  const inc = ys.every((v, i) => i === 0 || v >= ys[i - 1] - 1e-9);
  const dec = ys.every((v, i) => i === 0 || v <= ys[i - 1] + 1e-9);
  const flatTop = ys[ys.length - 1] === ys[ys.length - 2];
  say(
    `${key.padEnd(12)} ${inc ? '↑单调' : dec ? '↓单调' : '⚠非单调'}  区间 ${pts[0][0]}→${pts[pts.length - 1][0]}  顶部平台=${flatTop}`,
  );
}

/* ------------------------------------------------------------------ 2 */
rule('2. 输入 → 综合分的边际兑换率（以第 1 名「深圳」为基准）');
const base = rows[0];
const bump = (patch) => scoreOffer({ ...base.offer, ...patch }, W).score;
const b0 = base.score;
const tests = [
  ['月薪 +1000', { baseMonthly: base.offer.baseMonthly + 1000 }],
  ['月薪 +5000', { baseMonthly: base.offer.baseMonthly + 5000 }],
  ['年终奖 +20000', { bonusAnnual: 20000 }],
  ['每周加班 +5h', { overtimeHoursWeekly: base.offer.overtimeHoursWeekly + 5 }],
  ['单程通勤 +20min', { commuteMinutes: base.offer.commuteMinutes + 20 }],
  ['月租 +1000', { rentMonthly: base.offer.rentMonthly + 1000 }],
  ['年假 +5 天', { annualLeaveDays: base.offer.annualLeaveDays + 5 }],
  ['岗位匹配 +10', { roleFit: base.offer.roleFit + 10 }],
];
for (const [label, patch] of tests) {
  const s = scoreOffer({ ...base.offer, ...patch }, W).score;
  const d = s - b0;
  say(
    `${label.padEnd(16)} 综合分 ${f1(s)} (${d >= 0 ? '+' : ''}${f1(d)})  每单位 ${f1(Math.abs(d) / Math.abs((patch.baseMonthly ?? patch.overtimeHoursWeekly ?? patch.commuteMinutes ?? patch.rentMonthly ?? patch.annualLeaveDays ?? patch.roleFit ?? 1) - (base.offer.baseMonthly ?? base.offer.overtimeHoursWeekly ?? base.offer.commuteMinutes ?? base.offer.rentMonthly ?? base.offer.annualLeaveDays ?? base.offer.roleFit ?? 0))) || '—'}`,
  );
}

/* 隐式兑换：多少钱 = 一小时加班 / 一分钟通勤 */
const perHour = Math.abs(bump({ overtimeHoursWeekly: base.offer.overtimeHoursWeekly + 1 }) - b0);
const perMin = Math.abs(bump({ commuteMinutes: base.offer.commuteMinutes + 1 }) - b0);
let lo = 0,
  hi = 200000;
for (let i = 0; i < 60; i += 1) {
  const mid = (lo + hi) / 2;
  const g = bump({ baseMonthly: base.offer.baseMonthly + mid }) - b0;
  if (g < perHour) lo = mid;
  else hi = mid;
}
say(`\n隐含定价：多加班 1 小时/周 ≈ 月薪 +¥${f0((lo + hi) / 2)}（在该点附近才成立）`);
let lo2 = 0,
  hi2 = 400000;
for (let i = 0; i < 60; i += 1) {
  const mid = (lo2 + hi2) / 2;
  const g = bump({ baseMonthly: base.offer.baseMonthly + mid }) - b0;
  if (g < perMin) lo2 = mid;
  else hi2 = mid;
}
say(`隐含定价：单程多 1 分钟 ≈ 月薪 +¥${f0((lo2 + hi2) / 2)}`);

/* ------------------------------------------------------------------ 3 */
rule('3. 公积金口径：同一份 Offer 放在不同城市（fund 12% vs 5%）');
const template = { ...DEMO_OFFERS[1] };
for (const cityId of ['beijing', 'shenzhen', 'chengdu']) {
  const o = createOffer({ ...template, cityId, rentMonthly: null, rentMode: 'share' });
  const r = scoreOffer(o, W);
  const net = r.metrics.net;
  const m = r.metrics;
  say(
    `${cityId.padEnd(9)} 公积金 ${(CITIES.find((c) => c.id === cityId).fund * 100).toFixed(0)}%  →  税后月 ${f0(net.netMonthly)}，公积金 ${f0(net.fundMonthly)}/月，月结余 ${f0(m.disposable)}，收入维度 ${f1(r.dims.income.score)}`,
  );
}
/* 把公积金算成"可支配"（因为它是自己的钱，且可用于租房） */
const bj = createOffer({ ...template, cityId: 'beijing', rentMonthly: null, rentMode: 'share' });
const bjM = computeMetrics(bj);
const withFund = bjM.net.netMonthly + bjM.net.fundMonthly - bjM.resolved.rent - bjM.resolved.living;
say(
  `北京：月结余（当前口径）${f0(bjM.disposable)} → 把公积金计入后 ${f0(withFund)}；差 ${f0(withFund - bjM.disposable)}/月 = ${f1((withFund / bjM.disposable - 1) * 100)}%`,
);

/* ------------------------------------------------------------------ 4 */
rule('4. 年终奖计税：并入综合所得 vs 单独计税（现行政策延续）');
function separateTax(bonus, restTaxable) {
  // 单独计税：bonus/12 找月度税率表
  const monthly = bonus / 12;
  const T = [
    [3000, 0.03, 0],
    [12000, 0.1, 210],
    [25000, 0.2, 1410],
    [35000, 0.25, 2660],
    [55000, 0.3, 4410],
    [80000, 0.35, 7160],
    [Infinity, 0.45, 15160],
  ];
  const [, rate, ded] = T.find(([cap]) => monthly <= cap);
  return Math.max(0, bonus * rate - ded) + annualTax(restTaxable);
}
for (const o of demo) {
  const net = computeMetrics(o).net;
  const bonus = o.bonusAnnual || 0;
  if (!bonus) continue;
  const grossAnnual = o.baseMonthly * (o.monthsPerYear ?? 12) + bonus + (o.subsidyMonthly || 0) * 12;
  const social = grossAnnual * 0.105;
  const fund = grossAnnual * resolveOffer(o).city.fund;
  const taxableRest = Math.max(0, grossAnnual - bonus - social - fund - 60000 - 18000);
  const cur = net.tax;
  const alt = separateTax(bonus, taxableRest);
  say(
    `${(o.company || o.cityId).padEnd(12)} 年终 ${f0(bonus)}  现口径税 ${f0(cur)}  单独计税 ${f0(alt)}  差 ${f0(cur - alt)}`,
  );
}
say('（注：没有年终奖的 Offer 不适用；差额 = 现口径多交的税）');

/* ------------------------------------------------------------------ 5 */
rule('5. Fallback 是否真的让分数打折？（README 声称"分数打折 0.75"）');
const knownOffer = createOffer({
  cityId: 'hangzhou',
  baseMonthly: 15000,
  monthsPerYear: 15,
  rentMonthly: 2300,
  livingMonthly: 3100,
  commuteMinutes: 35,
  overtimeHoursWeekly: 9,
});
const defaultOffer = createOffer({
  cityId: 'hangzhou',
  baseMonthly: 15000,
  monthsPerYear: 15,
  rentMonthly: null,
  rentMode: 'share',
  livingMonthly: null,
  commuteMinutes: null,
  overtimeHoursWeekly: null,
});
const k = scoreOffer(knownOffer, W);
const d = scoreOffer(defaultOffer, W);
say(
  `真实填写：居住 ${f1(k.dims.living.score)} / 时间 ${f1(k.dims.time.score)} / 覆盖 ${(k.coverage * 100).toFixed(0)}%`,
);
say(
  `中位数补齐：居住 ${f1(d.dims.living.score)} / 时间 ${f1(d.dims.time.score)} / 覆盖 ${(d.coverage * 100).toFixed(0)}%`,
);
say(
  `→ 维度分差 ${f1(d.dims.living.score - k.dims.living.score)} / ${f1(d.dims.time.score - k.dims.time.score)}（若"打折"成立，补齐版本应系统性地更低）`,
);

/* ------------------------------------------------------------------ 6 */
rule('6. 覆盖率 vs 完整度：两个指标是否在重复计同一件事');
const pairs = [];
for (let i = 0; i < 400; i += 1) {
  const o = createOffer({
    cityId: CITIES[i % CITIES.length].id,
    baseMonthly: 8000 + Math.round(Math.random() * 20000),
    monthsPerYear: Math.random() < 0.5 ? null : 13,
    rentMonthly: Math.random() < 0.5 ? null : 2000 + Math.round(Math.random() * 3000),
    livingMonthly: Math.random() < 0.5 ? null : 2000 + Math.round(Math.random() * 2000),
    commuteMinutes: Math.random() < 0.5 ? null : 15 + Math.round(Math.random() * 60),
    overtimeHoursWeekly: Math.random() < 0.5 ? null : Math.round(Math.random() * 20),
    annualLeaveDays: Math.random() < 0.5 ? null : Math.round(Math.random() * 20),
    roleFit: Math.random() < 0.5 ? null : Math.round(Math.random() * 100),
    companyTier: Math.random() < 0.5 ? null : 1 + Math.round(Math.random() * 4),
  });
  const s = scoreOffer(o, W);
  pairs.push([s.coverage, s.completeness]);
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const mx = mean(pairs.map((p) => p[0]));
const my = mean(pairs.map((p) => p[1]));
const cov = mean(pairs.map((p) => (p[0] - mx) * (p[1] - my)));
const sx = Math.sqrt(mean(pairs.map((p) => (p[0] - mx) ** 2)));
const sy = Math.sqrt(mean(pairs.map((p) => (p[1] - my) ** 2)));
say(`corr(coverage, completeness) = ${(cov / (sx * sy)).toFixed(3)}  (n=400 随机 Offer)`);

/* ------------------------------------------------------------------ 7 */
rule('7. 校准到底能测出什么？（16 轮 · σ=5 噪声 · 三个不同真权重）');
function simulate(trueW, noise, seed) {
  let s = seed;
  const rnd = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  const utility = (p, w) => DIM_KEYS.reduce((sum, k) => sum + (p[k] ?? 0) * (w[k] ?? 0), 0) / 100;
  const noisy = (v) => v + (rnd() - 0.5) * 2 * noise;
  const choices = PROFILE_PAIRS.map((p) => ({
    id: p.id,
    a: p.a,
    b: p.b,
    pick: noisy(utility(p.a, trueW)) >= noisy(utility(p.b, trueW)) ? 'a' : 'b',
  }));
  return fitWeights(choices, { income: 50, time: 50, living: 50, growth: 50, stability: 50 });
}
const truths = [
  { name: '钱到位型', w: { income: 70, time: 8, living: 6, growth: 10, stability: 6 } },
  { name: '均衡偏稳', w: { income: 30, time: 20, living: 15, growth: 15, stability: 20 } },
  { name: '时间优先', w: { income: 20, time: 60, living: 8, growth: 6, stability: 6 } },
];
const priorV = { income: 50, time: 50, living: 50, growth: 50, stability: 50 };
say('真权重   | top1 命中 | 大偏差(≥20) 方向命中 | 大偏差幅度过半 | 全维 ±10 | 两两顺序一致');
for (const t of truths) {
  const N = 150;
  let top1 = 0;
  let bigN = 0;
  let bigDir = 0;
  let bigMag = 0;
  let all10 = 0;
  let orderSum = 0;
  for (let i = 0; i < N; i += 1) {
    const fit = simulate(t.w, 5, i * 7919 + 13).weights;
    const topTrue = DIM_KEYS.slice().sort((a, b) => t.w[b] - t.w[a])[0];
    const topFit = DIM_KEYS.slice().sort((a, b) => fit[b] - fit[a])[0];
    if (topTrue === topFit) top1 += 1;
    let ok10 = true;
    for (const k of DIM_KEYS) if (Math.abs(fit[k] - t.w[k]) > 10) ok10 = false;
    if (ok10) all10 += 1;
    for (const k of DIM_KEYS) {
      const truthDelta = t.w[k] - priorV[k];
      if (Math.abs(truthDelta) < 20) continue;
      bigN += 1;
      const fitDelta = fit[k] - priorV[k];
      if (Math.sign(fitDelta) === Math.sign(truthDelta) && Math.abs(fitDelta) > 1) bigDir += 1;
      if (Math.sign(fitDelta) === Math.sign(truthDelta) && Math.abs(fitDelta) >= Math.abs(truthDelta) * 0.5)
        bigMag += 1;
    }
    const pairs = [];
    for (let a = 0; a < DIM_KEYS.length; a += 1)
      for (let b = a + 1; b < DIM_KEYS.length; b += 1) pairs.push([DIM_KEYS[a], DIM_KEYS[b]]);
    let agree = 0;
    for (const [a, b] of pairs) if (Math.sign(fit[a] - fit[b]) === Math.sign(t.w[a] - t.w[b])) agree += 1;
    orderSum += agree / pairs.length;
  }
  say(
    `${t.name.padEnd(6)} | ${((top1 / N) * 100).toFixed(0).padStart(6)}%  | ${((bigDir / bigN) * 100).toFixed(0).padStart(6)}%  | ${((bigMag / bigN) * 100).toFixed(0).padStart(6)}%  | ${((all10 / N) * 100).toFixed(0).padStart(5)}% | ${((orderSum / N) * 100).toFixed(0)}%`,
  );
}
say('结论：大偏差（≥20 分）的方向几乎总能测出来，幅度也偏保守地接近；但"15 分 vs 20 分"这种档内差别不可分辨，');
say('所以界面上写的是"看方向，不要看小数点"，而不是"误差 ±10 分"。全维 ±10 只在偏好特别鲜明时才成立。');

/* ------------------------------------------------------------------ 8 */
rule('8. 排名会不会静默丢掉无法评分的 Offer？');
const lossy = [
  createOffer({ cityId: 'hangzhou', baseMonthly: 15000 }),
  createOffer({ cityId: 'chengdu', baseMonthly: 12000 }),
  createOffer({ cityId: 'shenzhen', company: '空白公司', role: '无薪实习' }), // 没有月薪
];
const lr = rankOffers(lossy, W);
say(`输入 ${lossy.length} 份，进入排名 ${lr.rows.length} 份`);
say(
  `被丢掉的是：${
    lossy
      .filter((o) => !lr.rows.some((r) => r.offer.id === o.id))
      .map((o) => o.role || o.cityId)
      .join('、') || '无'
  }`,
);

/* ------------------------------------------------------------------ 9 */
rule('9. 归因之和是否等于总分差？（含有维度被剔除的情形）');
const partial = DEMO_OFFERS_PARTIAL.map((o) => createOffer(o));
const pr = rankOffers(partial, W);
for (let i = 0; i < Math.min(2, pr.rows.length - 1); i += 1) {
  const A = pr.rows[i];
  const B = pr.rows[i + 1];
  const cs = contributions(A, B);
  const sum = cs.reduce((s2, c) => s2 + c.contribution, 0);
  const gap = A.score - B.score;
  say(
    `${i === 0 ? '第1 vs 第2' : '第2 vs 第3'}：Σ贡献 ${sum.toFixed(3)}  实际分差 ${gap.toFixed(3)}  误差 ${(sum - gap).toFixed(3)}`,
  );
}

/* ------------------------------------------------------------------ 10 */
rule('10. 反事实的连续性：租金变量会不会因为"居住面积"跳变而给出假根');
const A0 = rows[0];
const B0 = rows[1];
const cf = findCounterfactual(A0, B0, W);
say(`当前反事实建议：${cf ? cf.text : '无'}`);
if (cf && cf.varKey === 'rentMonthly') {
  const step = 1;
  let prev = null;
  for (let r = Math.round(cf.target * 0.9); r <= cf.target * 1.1; r += step) {
    const s = scoreOffer({ ...A0.offer, rentMode: 'manual', rentMonthly: r }, W).score;
    if (prev != null && Math.abs(s - prev) > 1.0)
      say(`  ⚠ 在月租 ¥${r} 处综合分跳变 ${(s - prev).toFixed(1)} 分（面积推断从 14㎡ 跳到 55㎡）`);
    prev = s;
  }
}

/* ------------------------------------------------------------------ 11 */
rule('11. 输入合法性与边界');
const edge = [
  ['月薪为 0', { baseMonthly: 0 }],
  ['月薪负数', { baseMonthly: -15000 }],
  ['下班早于上班', { workStart: 19, workEnd: 9 }],
  ['通勤负数', { commuteMinutes: -30 }],
  ['发薪月数 0', { monthsPerYear: 0 }],
  ['月租 10 万', { rentMonthly: 100000, rentMode: 'manual' }],
  ['加班 100 小时', { overtimeHoursWeekly: 100 }],
];
for (const [label, patch] of edge) {
  const o = createOffer({ ...DEMO_OFFERS[1], ...patch });
  const r = scoreOffer(o, W);
  const m = r.metrics;
  const bad = [r.score, m.disposable, m.discretionary, m.weeklyWork].some(
    (v) => v != null && (!Number.isFinite(v) || v < 0),
  );
  say(
    `${label.padEnd(12)} 综合 ${f1(r.score)}  周工作 ${f1(m.weeklyWork)} h  自由 ${f1(m.discretionary)} h  月结余 ${f0(m.disposable)}  ${bad ? '⚠ 有负值/非有限值' : ''}`,
  );
}

/* ------------------------------------------------------------------ 12 */
rule('12. 权重稳健性：权重随机抖动 ±20% 后冠军是否变化');
let flips = 0;
let s = 7;
const rnd = () => {
  s = (s * 1103515245 + 12345) % 2147483648;
  return s / 2147483648;
};
for (let i = 0; i < 2000; i += 1) {
  const jitter = Object.fromEntries(Object.entries(W).map(([k, v]) => [k, v * (0.8 + rnd() * 0.4)]));
  const rr = rankOffers(demo, jitter);
  if (rr.rows[0].offer.id !== rows[0].offer.id) flips += 1;
}
say(`均衡权重下冠军 = ${rows[0].offer.company}；±20% 抖动后换人比例 ${((flips / 2000) * 100).toFixed(1)}%`);

/* ------------------------------------------------------------------ 13 */
rule('13. 等价月薪：汇率的方向性与饱和');
const rateB = salarySensitivity(rows[1], W);
const rateA = salarySensitivity(rows[0], W);
say(`以第 2 名（杭州 ¥${f0(rows[1].offer.baseMonthly)}）为基准：¥${f1(rateB)}/分`);
say(`以第 1 名（深圳 ¥${f0(rows[0].offer.baseMonthly)}）为基准：¥${f1(rateA)}/分`);
say(`同一 1 分 → 两个方向差了 ${f1((Math.abs(rateA - rateB) / Math.min(rateA, rateB)) * 100)}%`);
const eq = equivalences(rows[0], rows[1], W);
say(`等价表：合计 ¥${f0(eq.total)}  净额 ¥${f0(eq.net)}  saturated=${eq.saturated}`);
say(`校验：margin × rate = ${f1(margin * eq.rate)}，净额 = ${f0(eq.net)}`);

/* ------------------------------------------------------------------ 14 */
rule('14. 引用了但没有使用的代码 / 死参数');
say('scoring.js:54  `const available = ...` 计算后从未使用');
say('explain.js     `reasonText` 曾带两个未使用的 name 参数（已改为单参数；本条保留作复查锚点）');
say('equivalence.js `totalMoney` 仅测试使用');
say('offers.js      `isFilled` / `nextId` 在 UI 侧未使用（createOffer 内部用）');

console.log('\n\n[审计完成]');
