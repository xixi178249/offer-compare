/**
 * 领域逻辑自测（不依赖浏览器，直接 node 跑）
 * 覆盖：税后估算、维度合成、缺失降级、归因、反事实临界点
 */
import assert from 'node:assert/strict';
import { createOffer, resolveOffer } from '../src/domain/offers.js';
import { computeMetrics, estimateNet, curve, CURVES } from '../src/domain/metrics.js';
import { rankOffers, scoreOffer, normalizeWeights, degradeLevel } from '../src/domain/scoring.js';
import { buildReport, contributions } from '../src/domain/explain.js';
import { DEMO_OFFERS, DEMO_OFFERS_PARTIAL, DEFAULT_WEIGHTS, PERSONAS } from '../src/data/presets.js';
import { CITY_MAP } from '../src/data/cities.js';

let pass = 0;
const results = [];
function check(name, fn) {
  try {
    fn();
    pass += 1;
    results.push(`  ✓ ${name}`);
  } catch (err) {
    results.push(`  ✗ ${name}\n      ${err.message}`);
    process.exitCode = 1;
  }
}

const offers = DEMO_OFFERS.map((o, i) => createOffer(o, `demo-${i}`));

console.log('\n== 1. 基础工具 ==');
check('curve 端点与插值', () => {
  assert.equal(curve(0, CURVES.disposable), 0);
  assert.equal(curve(6000, CURVES.disposable), 33);
  assert.equal(curve(-100, CURVES.disposable), 0);
  assert.equal(curve(99999, CURVES.disposable), 100);
  const mid = curve(4000, CURVES.disposable);
  assert.ok(mid > 15 && mid < 33, `插值应落在 15-33 之间，实际 ${mid}`);
});

check('权重归一化', () => {
  const w = normalizeWeights(DEFAULT_WEIGHTS);
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `加权和应为 1，实际 ${sum}`);
  const zero = normalizeWeights({ income: 0, time: 0, living: 0, growth: 0 });
  assert.ok(Math.abs(Object.values(zero).reduce((a, b) => a + b, 0) - 1) < 1e-9, '全 0 权重应退回等权');
});

check('税后估算量级合理（年包 32.4 万，深圳）', () => {
  const city = CITY_MAP.shenzhen;
  const n = estimateNet(20000 * 14 + 20000 + 2000 * 12, city);
  assert.ok(n.netMonthly > 16000 && n.netMonthly < 23000, `税后月薪应落在 16k-23k，实际 ${n.netMonthly.toFixed(0)}`);
  assert.ok(n.tax > 0 && n.social > 0 && n.fund > 0);
  assert.ok(n.netAnnual < n.grossAnnual);
});

console.log('\n== 2. 单份 Offer 解析 ==');
const m0 = computeMetrics(offers[0]);
check('深圳 offer 租金属 default（城市中位数）', () => {
  assert.equal(m0.statuses.rentMonthly, 'default');
  assert.equal(m0.resolved.rent, CITY_MAP.shenzhen.rentShare);
});
check('18 个子指标齐全（五维）', () => {
  assert.equal(m0.subs.length, 18);
  assert.deepEqual([...new Set(m0.subs.map((s) => s.dim))].sort(), ['growth', 'income', 'living', 'stability', 'time']);
});
check('子指标权重在同一维度内和为 1', () => {
  for (const dim of ['income', 'time', 'living', 'growth', 'stability']) {
    const sum = m0.subs.filter((s) => s.dim === dim).reduce((a, s) => a + s.weight, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `${dim} 权重和应为 1，实际 ${sum}`);
  }
});
check('每周自由时间公式正确（9→19.5 点，加班 12h）', () => {
  // 5×(19.5-9-1)=47.5 + 12 = 59.5 工作；通勤 45×2×5/60=7.5；周末值班 -6
  const expect = 168 - 56 - 21 - 59.5 - 7.5 - 6;
  assert.ok(Math.abs(m0.discretionary - expect) < 1e-6, `期望 ${expect}，实际 ${m0.discretionary}`);
});

console.log('\n== 3. 打分与排名 ==');
const ranked = rankOffers(offers, DEFAULT_WEIGHTS);
check('分数落在 0-100 且降序', () => {
  assert.equal(ranked.rows.length, 4);
  for (const r of ranked.rows) {
    assert.ok(r.score >= 0 && r.score <= 100, `分数越界: ${r.score}`);
  }
  for (let i = 1; i < ranked.rows.length; i += 1) {
    assert.ok(ranked.rows[i - 1].score >= ranked.rows[i].score, '排名没有按分数降序');
  }
});
check('完整数据应为 A 级', () => {
  assert.equal(ranked.rows[0].level.code, 'A', `期望 A，实际 ${ranked.rows[0].level.code}`);
});
check('置信度在 0-100', () => {
  for (const r of ranked.rows) assert.ok(r.confidence > 0 && r.confidence <= 100);
});

// 换人格权重，验证结论会随偏好变化
check('搞钱型权重下深圳领先，生活型权重下成都上升', () => {
  const money = rankOffers(offers, PERSONAS.find((p) => p.id === 'money').weights);
  const life = rankOffers(offers, PERSONAS.find((p) => p.id === 'life').weights);
  const moneyTop = money.rows[0].metrics.city.id;
  const lifeRankOfChengdu = life.rows.findIndex((r) => r.metrics.city.id === 'chengdu');
  assert.equal(moneyTop, 'shenzhen', `搞钱型应选深圳，实际 ${moneyTop}`);
  assert.ok(lifeRankOfChengdu <= 1, `生活型下成都应进入前二，实际第 ${lifeRankOfChengdu + 1}`);
});

console.log('\n== 4. 缺失数据 → 降级 / 不可比 ==');
const partial = DEMO_OFFERS_PARTIAL.map((o, i) => createOffer(o, `partial-${i}`));
const rankedPartial = rankOffers(partial, DEFAULT_WEIGHTS);
check('缺月薪的 Offer 不参与排名，只进 skipped', () => {
  assert.equal(rankedPartial.rows.length, 2, `应只有 2 份参与排名，实际 ${rankedPartial.rows.length}`);
  assert.equal(rankedPartial.skipped.length, 1);
  const row = rankedPartial.skipped[0];
  assert.equal(row.offer.id, 'partial-2');
  assert.equal(row.comparable, false);
  assert.equal(row.score, null, '不可比的 Offer 不应有综合分');
  assert.equal(row.level.code, 'D');
});
check('居住数据缺失的 Offer 仍给分，但等级降到 B/C', () => {
  const row = rankedPartial.rows.find((r) => r.offer.id === 'partial-0');
  assert.ok(row.dims.living.score != null, '居住维仍应可算（用估算+已知混合）');
  assert.ok(['B', 'C'].includes(row.level.code), `期望 B/C，实际 ${row.level.code}`);
  assert.ok(row.dims.income.missingSubs.length + row.dims.living.missingSubs.length > 0, '应记录缺失子指标');
});
check('其余维度仍给出可用分数', () => {
  const row = rankedPartial.rows.find((r) => r.offer.id === 'partial-0');
  const others = ['time', 'living', 'growth'].filter((k) => row.dims[k].score != null);
  assert.equal(others.length, 3, '其他三个维度应仍然可算');
});
check('degradeLevel 边界', () => {
  assert.equal(degradeLevel(1, 0).code, 'A');
  assert.equal(degradeLevel(0.8, 0).code, 'B');
  assert.equal(degradeLevel(0.9, 1).code, 'C');
  assert.equal(degradeLevel(0.3, 2).code, 'D');
});

console.log('\n== 5. 解释与反事实 ==');
const report = buildReport(ranked, DEFAULT_WEIGHTS);
check('归因贡献之和 ≈ 总分差', () => {
  const A = ranked.rows[0];
  const B = ranked.rows[1];
  const c = contributions(A, B);
  const sum = c.reduce((s, x) => s + x.contribution, 0);
  assert.ok(
    Math.abs(sum - (A.score - B.score)) < 0.6,
    `贡献和 ${sum.toFixed(2)} vs 分差 ${(A.score - B.score).toFixed(2)}`,
  );
});
check('理由文案含真实数字', () => {
  assert.ok(report.reasons.length >= 2, `理由条数 ${report.reasons.length}`);
  assert.match(report.reasons[0].text, /¥|%|h|分钟|分/);
});
check('反事实给出临界点', () => {
  assert.ok(report.counterfactual, '应能找到打平点');
  assert.match(report.counterfactual.text, /打平/);
});
check('打平后重算确实接近相等', () => {
  const cf = report.counterfactual;
  const rowSelf = ranked.rows.find((r) => report.rows.indexOf(r) === (r === report.A ? 0 : 1));
  void rowSelf;
  // 用变量名回放：把 selfName 对应的 offer 改到 target 再比
  const selfIsA =
    report.counterfactual.selfName === report.A.metrics.city.name + ' · Offer 1' ||
    report.rows.findIndex((r) => (r.offer.company ? `${r.offer.company} · ${r.offer.role}` : null) === cf.selfName) ===
      0 ||
    cf.selfName.includes(report.A.offer.company || '###');
  const idx = selfIsA ? 0 : 1;
  const target = ranked.rows[idx];
  const other = ranked.rows[1 - idx];
  const mutated = { ...target.offer };
  if (cf.varKey === 'baseMonthly') mutated.baseMonthly = Math.round(cf.target);
  else if (cf.varKey === 'rentMonthly') {
    mutated.rentMode = 'manual';
    mutated.rentMonthly = Math.round(cf.target);
  } else if (cf.varKey === 'overtimeHoursWeekly') mutated.overtimeHoursWeekly = Math.round(cf.target * 10) / 10;
  else if (cf.varKey === 'commuteMinutes') mutated.commuteMinutes = Math.round(cf.target);
  else if (cf.varKey === 'roleFit') mutated.roleFit = Math.round(cf.target);
  const s = scoreOffer(mutated, DEFAULT_WEIGHTS).score;
  assert.ok(Math.abs(s - other.score) < 0.5, `打平后应接近，实际 ${s.toFixed(2)} vs ${other.score.toFixed(2)}`);
});
check('非量化因素被提示', () => {
  assert.ok(Array.isArray(report.nonQuant), 'nonQuant 应为数组');
});
check('估算字段会被写进 warnings', () => {
  const hasEstimateNote = report.warnings.some((w) => /估算/.test(w.text));
  assert.ok(hasEstimateNote, '应提示哪些字段用了城市中位数');
});

console.log('\n== 6. 稳定性 ==');
check('单份 offer 不报错', () => {
  const r = rankOffers([offers[0]], DEFAULT_WEIGHTS);
  assert.equal(r.rows.length, 1);
  assert.equal(r.margin, 0);
});
check('全部缺月薪：不给分、全部进 skipped、不崩溃', () => {
  const bad = [
    createOffer({ ...DEMO_OFFERS[0], baseMonthly: null }, 'x1'),
    createOffer({ ...DEMO_OFFERS[1], baseMonthly: null }, 'x2'),
  ];
  const r = rankOffers(bad, DEFAULT_WEIGHTS);
  assert.equal(r.rows.length, 0);
  assert.equal(r.skipped.length, 2);
  for (const row of r.skipped) {
    assert.equal(row.score, null);
    assert.equal(row.level.code, 'D');
  }
});
check('极端值不产生 NaN', () => {
  const weird = createOffer({ baseMonthly: 1e7, overtimeHoursWeekly: 0, commuteMinutes: 0, rentMonthly: 0 }, 'w');
  const s = scoreOffer(weird, DEFAULT_WEIGHTS);
  assert.ok(Number.isFinite(s.score), `score 非法: ${s.score}`);
  for (const d of Object.values(s.dims)) {
    if (d.score != null)
      assert.ok(Number.isFinite(d.score) && d.score >= 0 && d.score <= 100, `维度分越界: ${d.id}=${d.score}`);
  }
});
check('resolveOffer 不修改入参', () => {
  const o = createOffer({ baseMonthly: 15000 }, 'imm');
  const snapshot = JSON.stringify(o);
  resolveOffer(o);
  assert.equal(JSON.stringify(o), snapshot);
});

console.log('\n== 7. P0：输入钳制 / 收入去饱和 / 公积金 / 不可比 ==');
check('负数月薪不会比 0 月薪更高', () => {
  const neg = scoreOffer(createOffer({ ...DEMO_OFFERS[0], baseMonthly: -15000 }, 'neg'), DEFAULT_WEIGHTS);
  const zero = scoreOffer(createOffer({ ...DEMO_OFFERS[0], baseMonthly: 0 }, 'zero'), DEFAULT_WEIGHTS);
  assert.ok(neg.comparable, '有月薪（哪怕是负数）仍然可比');
  assert.ok(
    neg.issues.some((i) => i.key === 'baseMonthly'),
    '应记录一条越界提示',
  );
  assert.ok(neg.score <= zero.score + 1e-9, `负数不应比 0 高：${neg.score} vs ${zero.score}`);
});
check('下班早于上班被拦下（不产生虚假自由时间）', () => {
  const bad = computeMetrics(createOffer({ ...DEMO_OFFERS[0], workStart: 19, workEnd: 9 }, 'w'));
  assert.ok(
    bad.issues.some((i) => i.key === 'workEnd'),
    '应提示上下班时间矛盾',
  );
  assert.ok(bad.discretionary < 60, `自由时间不应虚高，实际 ${bad.discretionary}`);
  assert.equal(bad.resolved.workStart, 9);
  assert.equal(bad.resolved.workEnd, 19);
});
check('公积金计入可支配收入', () => {
  const m = computeMetrics(createOffer({ ...DEMO_OFFERS[0] }, 'f'));
  assert.ok(m.fundMonthly > 0);
  assert.ok(Math.abs(m.disposable - (m.cashMonthly + m.fundMonthly - m.resolved.rent - m.resolved.living)) < 1e-6);
  assert.ok(Math.abs(m.savingsRate - m.disposable / m.takeHomeMonthly) < 1e-9);
});
check('收入维度不再在 2 万处饱和：加薪 50% 至少值 2 分', () => {
  const a = scoreOffer({ ...DEMO_OFFERS[0], baseMonthly: 20000 }, DEFAULT_WEIGHTS);
  const b = scoreOffer({ ...DEMO_OFFERS[0], baseMonthly: 30000 }, DEFAULT_WEIGHTS);
  assert.ok(a.dims.income.score < 80, `2 万月薪的收入分不应接近满分，实际 ${a.dims.income.score.toFixed(1)}`);
  assert.ok(b.score - a.score >= 2, `月薪 +50% 的综合分增益 ${(b.score - a.score).toFixed(2)} 太小`);
});

console.log(results.join('\n'));
console.log(`\n${pass} passed${process.exitCode ? '，有失败项' : '，全部通过'}`);
