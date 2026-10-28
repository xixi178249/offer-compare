/**
 * 临时审计脚本 2：排名行为、隐性定价、口径修正后的结论是否翻转。
 */
import { CURVES, curve } from '../src/domain/metrics.js';
import { scoreOffer, rankOffers } from '../src/domain/scoring.js';
import { fitWeights } from '../src/domain/calibrate.js';
import { salarySensitivity } from '../src/domain/equivalence.js';
import { createOffer, resolveOffer } from '../src/domain/offers.js';
import { DEMO_OFFERS, DEFAULT_WEIGHTS, PERSONAS } from '../src/data/presets.js';
import { PROFILE_PAIRS } from '../src/data/profiles.js';

const W = DEFAULT_WEIGHTS;
const say = (...a) => console.log(...a);
const f1 = (n) => (n == null ? '—' : Number(n).toFixed(1));
const f0 = (n) => (n == null ? '—' : Math.round(n).toLocaleString('zh-CN'));
const rule = (t) => say(`\n${'='.repeat(72)}\n${t}\n${'='.repeat(72)}`);
const nameOf = (r) => `${resolveOffer(r.offer).city.name}·${r.offer.company || r.offer.role || '—'}`;

const demo = DEMO_OFFERS.map((o) => createOffer(o));
const ranked = rankOffers(demo, W);

/* ------------------------------------------------------------------ A */
rule('A. 演示数据在均衡权重下的名次与诊断');
say('名次  城市·公司            综合分  覆盖率  等级  置信度');
ranked.rows.forEach((r) =>
  say(
    `${String(r.rank + 1).padEnd(4)}  ${nameOf(r).padEnd(20)} ${f1(r.score).padStart(6)}  ${(r.coverage * 100).toFixed(0).padStart(5)}%  ${r.level.code.padEnd(4)}  ${f1(r.confidence)}`,
  ),
);
say(`margin = ${f1(ranked.margin)}  isTie = ${ranked.isTie}`);

/* ------------------------------------------------------------------ B */
rule('B. 年终奖的正确增量测试（+20000 加到原有金额上）');
for (const r of ranked.rows) {
  const bonus0 = r.offer.bonusAnnual ?? 0;
  const s1 = scoreOffer({ ...r.offer, bonusAnnual: bonus0 + 20000 }, W);
  say(
    `${nameOf(r).padEnd(20)} 年终 ${f0(bonus0)} → ${f0(bonus0 + 20000)}：综合 ${f1(r.score)} → ${f1(s1.score)}（${(s1.score - r.score >= 0 ? '+' : '') + f1(s1.score - r.score)}），收入维 ${f1(r.dims.income.score)} → ${f1(s1.dims.income.score)}`,
  );
}
say('→ 年终奖的边际价值远低于月薪（税 + 不改变结余率口径的分母效应）');

/* ------------------------------------------------------------------ C */
rule('C. 空白 Offer 会排到第几名？（只填城市，其余全部留空）');
const blank = createOffer({ cityId: 'shenzhen', company: '', role: '' });
const withBlank = rankOffers([...demo, blank], W);
withBlank.rows.forEach((r) =>
  say(
    `${String(r.rank + 1).padEnd(4)} ${nameOf(r).padEnd(22)} ${f1(r.score).padStart(6)}  覆盖 ${(r.coverage * 100).toFixed(0)}%  ${r.level.code}`,
  ),
);
say('（空白单没有月薪 → 收入维被剔除；因为没有"缺数据就排后"的规则，它照样进入排名）');

/* ------------------------------------------------------------------ D */
rule('D. 要让结论翻转，需要改多少？（以第 2、3 名为参照，二分求无差异点）');
function bisect(fn, lo, hi, iters = 48) {
  let a = lo,
    b = hi;
  const fa = fn(a),
    fb = fn(b);
  if (fa * fb > 0) return null;
  for (let i = 0; i < iters; i += 1) {
    const m = (a + b) / 2;
    if (fn(a) * fn(m) <= 0) b = m;
    else a = m;
  }
  return (a + b) / 2;
}
const lead = ranked.rows[0];
const leadScore = lead.score;
for (const other of ranked.rows.slice(1)) {
  const gap = leadScore - other.score;
  const needSalary = bisect(
    (k) => scoreOffer({ ...other.offer, baseMonthly: (other.offer.baseMonthly ?? 0) + k }, W).score - leadScore,
    -10000,
    400000,
  );
  const needOvertime = bisect(
    (h) => scoreOffer({ ...other.offer, overtimeHoursWeekly: h }, W).score - leadScore,
    0,
    40,
  );
  const needCommute = bisect((m) => scoreOffer({ ...other.offer, commuteMinutes: m }, W).score - leadScore, 0, 120);
  const canFlip =
    scoreOffer({ ...other.offer, baseMonthly: (other.offer.baseMonthly ?? 0) + 400000 }, W).score >= leadScore;
  say(
    `${nameOf(other).padEnd(20)} 落后 ${f1(gap)} 分 → ${canFlip ? `月薪要 +¥${f0(needSalary)}（+${needSalary ? ((needSalary / (other.offer.baseMonthly || 1)) * 100).toFixed(0) : '—'}%）` : '月薪即使 +¥400,000 也翻不过来'} 或 加班降到 ${needOvertime == null ? '—' : f1(needOvertime) + ' h'} 或 通勤降到 ${needCommute == null ? '—' : f1(needCommute) + ' 分钟'}`,
  );
}

/* ------------------------------------------------------------------ E */
rule('E. 人格切换后冠军是否稳定（含 ±20% 权重抖动）');
let s = 11;
const rnd = () => {
  s = (s * 1103515245 + 12345) % 2147483648;
  return s / 2147483648;
};
for (const p of PERSONAS) {
  const base = rankOffers(demo, p.weights);
  let flips = 0;
  for (let i = 0; i < 800; i += 1) {
    const jitter = Object.fromEntries(Object.entries(p.weights).map(([k, v]) => [k, v * (0.8 + rnd() * 0.4)]));
    const rr = rankOffers(demo, jitter);
    if (rr.rows[0].offer.id !== base.rows[0].offer.id) flips += 1;
  }
  say(
    `${p.name.padEnd(4)} 冠军 ${nameOf(base.rows[0]).padEnd(20)} margin ${f1(base.margin).padStart(5)}  ±20% 抖动换人 ${((flips / 800) * 100).toFixed(1)}%`,
  );
}

/* ------------------------------------------------------------------ F */
rule('F. 置信度公式里的 margin 是全局的：第 3 名会沾第 1 名的光');
const nine = [];
for (let i = 0; i < 6; i += 1) {
  nine.push(
    createOffer({
      cityId: ['chengdu', 'hangzhou', 'shenzhen', 'beijing', 'wuhan', 'xian'][i],
      company: `公司${i + 1}`,
      baseMonthly: 18000 - i * 2000,
      rentMonthly: 2000 + i * 200,
      commuteMinutes: 20 + i * 5,
    }),
  );
}
const r6 = rankOffers(nine, W);
say(`margin(第1-第2) = ${f1(r6.margin)}`);
r6.rows.forEach((r) => {
  const own = r.rank === 0 ? 0 : r6.rows[r.rank - 1].score - r.score;
  say(
    `第${r.rank + 1}名 分数 ${f1(r.score).padStart(5)}  与上一名差 ${f1(own).padStart(5)}  置信度 ${f1(r.confidence)}`,
  );
});
say('→ 第 3 名以后自己的差距有多大，公式里根本没进；只有全局 top1-top2 的 margin 在起作用');

/* ------------------------------------------------------------------ G */
rule('G. 校准的稳健性：噪声 σ=5 分（更接近真实作答）');
const truth = { income: 55, time: 10, living: 12, growth: 23 };
function sim(trueW, noise, seed) {
  let st = seed;
  const r = () => {
    st = (st * 1103515245 + 12345) % 2147483648;
    return st / 2147483648;
  };
  const choices = PROFILE_PAIRS.map((p) => {
    const ua =
      (p.a.income * trueW.income + p.a.time * trueW.time + p.a.living * trueW.living + p.a.growth * trueW.growth) / 100;
    const ub =
      (p.b.income * trueW.income + p.b.time * trueW.time + p.b.living * trueW.living + p.b.growth * trueW.growth) / 100;
    const nz = (v) => v + (r() - 0.5) * 2 * noise;
    return { id: p.id, a: p.a, b: p.b, pick: nz(ua) >= nz(ub) ? 'a' : 'b' };
  });
  return fitWeights(choices, { income: 50, time: 50, living: 50, growth: 50 });
}
const N = 150;
const errs = [];
let within = 0;
let rankOk = 0;
for (let i = 0; i < N; i += 1) {
  const rr = sim(truth, 5, i * 7919 + 17);
  const e = Math.max(...Object.keys(truth).map((k) => Math.abs(rr.weights[k] - truth[k])));
  errs.push(e);
  if (e <= 10) within += 1;
  const order = Object.entries(rr.weights)
    .sort((x, y) => y[1] - x[1])
    .map(([k]) => k);
  if (order[0] === 'income' && order[3] === 'time') rankOk += 1;
}
errs.sort((a, b) => a - b);
say(`最大绝对误差中位数 ${f1(errs[Math.floor(N / 2)])}，90 分位 ${f1(errs[Math.floor(N * 0.9)])}`);
say(
  `四维全部 |err|≤10 的比例 ${((within / N) * 100).toFixed(0)}%；"收入第一、时间最后"排序正确的比例 ${((rankOk / N) * 100).toFixed(0)}%`,
);
say(`真值 ${JSON.stringify(truth)}`);

/* ------------------------------------------------------------------ H */
rule('H. 如果把公积金算进"自己的钱"，排名会变吗？');
function incomeWithFund(row) {
  const m = row.metrics;
  const disp = m.disposable + m.net.fundMonthly;
  const rate = (disp * 12) / m.grossAnnual;
  const score =
    curve(disp, CURVES.disposable) * 0.38 +
    curve(rate, CURVES.savingsRate) * 0.37 +
    curve(m.grossAnnual, CURVES.grossAnnual) * 0.25;
  return { disp, rate, score };
}
const wn = ranked.rows[0].weightNorm;
const recomputed = ranked.rows
  .map((r) => {
    const inc = incomeWithFund(r);
    const total =
      inc.score * wn.income +
      r.dims.time.score * wn.time +
      r.dims.living.score * wn.living +
      r.dims.growth.score * wn.growth;
    return { r, inc, total };
  })
  .sort((a, b) => b.total - a.total);
ranked.rows.forEach((r) => {
  const x = recomputed.find((y) => y.r.offer.id === r.offer.id);
  say(
    `${nameOf(r).padEnd(20)} 现口径 ${f1(r.score).padStart(5)} → 含公积金 ${f1(x.total).padStart(5)}（月结余 ${f0(r.metrics.disposable)} → ${f0(x.inc.disp)}，公积金 ${f0(r.metrics.net.fundMonthly)}/月）`,
  );
});
say(`修正后名次：${recomputed.map((x, i) => `${i + 1}.${nameOf(x.r)}`).join('  ')}`);
say(`（修正前：${ranked.rows.map((r, i) => `${i + 1}.${nameOf(r)}`).join('  ')}）`);

/* ------------------------------------------------------------------ I */
rule('I. 隐性定价：模型替你决定的兑换率（均衡权重）');
const anyRow = ranked.rows[0];
const baseSalary = anyRow.offer.baseMonthly;
const salRate = salarySensitivity(anyRow, W);
say(`1 个综合分 ≈ ¥${f1(salRate)}/月（在该 Offer 的薪资水平附近）`);
const dScore = (patch) => scoreOffer({ ...anyRow.offer, ...patch }, W).score - anyRow.score;
const per = (patch) => dScore(patch);
const salaryFor = (delta) =>
  bisect(
    (k) => scoreOffer({ ...anyRow.offer, baseMonthly: baseSalary + k }, W).score - (anyRow.score + delta),
    -50000,
    200000,
  );
for (const [label, delta] of [
  ['加班 +1h/周', per({ overtimeHoursWeekly: (anyRow.offer.overtimeHoursWeekly ?? 8) + 1 })],
  ['通勤 +1min', per({ commuteMinutes: (anyRow.offer.commuteMinutes ?? 30) + 1 })],
  ['年假 -1 天', per({ annualLeaveDays: Math.max(0, (anyRow.offer.annualLeaveDays ?? 8) - 1) })],
]) {
  say(
    `${label} 会让综合分 ${delta >= 0 ? '升' : '降'} ${f1(Math.abs(delta))} 分 ≈ 月薪 ±¥${f0(salaryFor(Math.abs(delta)))}`,
  );
}
say('（这三条换算关系用户从没同意过，是曲线形状决定的；校准只改 4 个维度权重，改不了它们）');

console.log('\n\n[审计 2 完成]');
