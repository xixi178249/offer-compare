/**
 * 形状测试：随机造 200 份 Offer，走一遍 解析 → 指标 → 打分 → 排名，
 * 只断言"结构还在、数字还算得出来"，不预测具体分数。
 * 用法：node scripts/test-shape.mjs
 */
import { createOffer, resolveOffer } from '../src/domain/offers.js';
import { computeMetrics } from '../src/domain/metrics.js';
import { DIM_KEYS, normalizeWeights, rankOffers, scoreOffer } from '../src/domain/scoring.js';
import { CITIES } from '../src/data/cities.js';
import { EMPLOYER_TYPES, EMPLOYMENTS } from '../src/data/employers.js';
import { INDUSTRIES } from '../src/data/cities.js';

let failed = 0;
let passed = 0;
function ok(name, cond, detail = '') {
  if (cond) passed += 1;
  else {
    failed += 1;
    console.log(`✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/* 固定种子的伪随机，跑出来可复现 */
let seed = 20261028;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const maybe = (v) => (rnd() < 0.18 ? null : v);
const int = (lo, hi) => Math.round(lo + rnd() * (hi - lo));

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const STATUS = new Set(['known', 'default', 'missing']);

function makeOffer(i) {
  const rentMode = pick(['share', 'whole', 'manual']);
  return createOffer(
    {
      cityId: pick(CITIES).id,
      company: `公司${i}`,
      role: '工程师',
      baseMonthly: maybe(int(0, 400000)),
      monthsPerYear: maybe(int(1, 24)),
      bonusAnnual: maybe(int(0, 500000)),
      subsidyMonthly: maybe(int(0, 8000)),
      rentMode,
      rentMonthly: rentMode === 'manual' ? maybe(int(0, 60000)) : maybe(int(0, 20000)),
      livingMonthly: maybe(int(0, 20000)),
      commuteMinutes: maybe(int(0, 200)),
      workStart: maybe(int(6, 12)),
      workEnd: maybe(int(16, 24)),
      workDays: maybe(int(3, 7)),
      overtimeHoursWeekly: maybe(int(0, 40)),
      annualLeaveDays: maybe(int(0, 40)),
      weekendDuty: rnd() < 0.3,
      companyTier: maybe(int(1, 5)),
      roleFit: maybe(int(0, 100)),
      teamQuality: maybe(int(0, 100)),
      targetIndustry: pick(INDUSTRIES).id,
      employerType: maybe(pick(EMPLOYER_TYPES).id),
      employment: maybe(pick(EMPLOYMENTS).id),
      areaM2: maybe(int(5, 200)),
    },
    `s${i}`,
  );
}

const offers = Array.from({ length: 200 }, (_, i) => makeOffer(i));

for (const o of offers) {
  const r = resolveOffer(o);
  /* 解析结果里凡是数字，都必须是有限数 */
  for (const [k, v] of Object.entries(r)) {
    if (typeof v === 'number') ok(`resolve.${k} 是有限数`, Number.isFinite(v), `${k}=${v}`);
  }
  for (const [k, v] of Object.entries(r.status)) ok(`status.${k} 取值合法`, STATUS.has(v), `${k}=${v}`);

  const m = computeMetrics(o);
  ok('子指标不为空', m.subs.length > 0);
  for (const dim of DIM_KEYS) {
    const list = m.subs.filter((x) => x.dim === dim);
    if (!list.length) continue;
    const sum = list.reduce((acc, x) => acc + x.weight, 0);
    ok(`${dim} 维度内子指标权重和 ≈ 1`, Math.abs(sum - 1) < 0.001, `${sum}`);
  }
  for (const s of m.subs) {
    /* 缺月薪时收入维的子指标会是 null，这是设计，不是 bug */
    if (s.status === 'missing') ok(`sub.${s.key}.score 缺数据时为 null`, s.score == null, `${s.key}=${s.score}`);
    else ok(`sub.${s.key}.score 在 0–100`, isNum(s.score) && s.score >= 0 && s.score <= 100, `${s.key}=${s.score}`);
    ok(`sub.${s.key}.status 合法`, STATUS.has(s.status), `${s.key}=${s.status}`);
  }
  ok('metrics 里不该有 NaN', !Object.values(m).some((v) => typeof v === 'number' && Number.isNaN(v)));

  const one = scoreOffer(o, { income: 30, time: 30, living: 20, growth: 10, stability: 10 });
  ok(
    '五个维度都在',
    DIM_KEYS.every((k) => one.dims[k]),
    DIM_KEYS.join(','),
  );
  ok('coverage 在 0–1', one.coverage >= 0 && one.coverage <= 1, `${one.coverage}`);
  ok('等级合法', ['A', 'B', 'C', 'D'].includes(one.level.code), one.level.code);
  if (r.base == null) ok('没有月薪就不给分', one.score == null, `${one.score}`);
  else ok('有月薪就要有分', isNum(one.score), `${one.score}`);
}

const w = normalizeWeights({
  income: rnd() * 100,
  time: rnd() * 100,
  living: 0,
  growth: rnd() * 100,
  stability: rnd() * 100,
});
ok('权重归一后和为 1', Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 1) < 0.001);
ok(
  '全 0 权重退成等权',
  Math.abs(normalizeWeights({ income: 0, time: 0, living: 0, growth: 0, stability: 0 }).income - 0.2) < 0.001,
);

const ranked = rankOffers(offers, { income: 20, time: 20, living: 20, growth: 20, stability: 20 });
ok('排名不空', ranked.rows.length > 0, `${ranked.rows.length} 行`);
ok(
  '排名升了序',
  ranked.rows.every((r, i) => i === 0 || ranked.rows[i - 1].score >= r.score),
);
ok(
  '每行都有置信度',
  ranked.rows.every((r) => isNum(r.confidence) && r.confidence >= 0 && r.confidence <= 100),
);
ok(
  '每行都有最近名次差',
  ranked.rows.every((r) => isNum(r.nearestGap)),
);
ok(
  '跳过的是真缺月薪',
  ranked.skipped.every((r) => r.metrics.resolved.base == null),
);

console.log(`\n${passed} passed, ${failed} failed（200 份随机 Offer）`);
if (failed) process.exit(1);
