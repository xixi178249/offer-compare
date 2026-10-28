/** 临时探针：P0 改动后的数字复核（用完即删） */
import { createOffer } from '../src/domain/offers.js';
import { rankOffers, scoreOffer } from '../src/domain/scoring.js';
import { DEMO_OFFERS, DEMO_OFFERS_PARTIAL, DEFAULT_WEIGHTS, PERSONAS } from '../src/data/presets.js';

const f = (n, d = 1) => (n == null || Number.isNaN(n) ? '—' : Number(n).toFixed(d));
const offers = DEMO_OFFERS.map((o, i) => createOffer(o, `d${i}`));

function show(ranked, label) {
  console.log(`\n== ${label} ==`);
  for (const r of ranked.rows) {
    const d = r.dims;
    console.log(
      `${r.rank + 1}. ${r.metrics.city.name.padEnd(3)} 综合 ${f(r.score)} | 收${f(d.income.score)} 时${f(d.time.score)} 住${f(d.living.score)} 长${f(d.growth.score)} | 结余 ${f(r.metrics.disposable, 0)} 公积金 ${f(r.metrics.fundMonthly, 0)} 结余率 ${f(r.metrics.savingsRate == null ? null : r.metrics.savingsRate * 100, 0)}% 年包 ${f(r.metrics.grossAnnual / 10000, 1)}万 | ${r.level.code} 置信 ${r.confidence}`,
    );
  }
  console.log(`   margin ${f(ranked.margin, 2)}  skipped ${ranked.skipped.length}`);
}

show(rankOffers(offers, DEFAULT_WEIGHTS), '均衡权重');
for (const p of PERSONAS) {
  const r = rankOffers(offers, p.weights);
  console.log(
    `  ${p.name.padEnd(4)} → ${r.rows.map((x) => `${x.metrics.city.name}${f(x.score)}`).join(' / ')}  (margin ${f(r.margin, 2)})`,
  );
}

const base = rankOffers(offers, DEFAULT_WEIGHTS);
const chengdu = base.rows.find((r) => r.metrics.city.id === 'chengdu').score;
console.log(`\n  深圳（基准 ${f(base.rows.find((r) => r.metrics.city.id === 'shenzhen').score)}）加薪曲线：`);
for (const sal of [20000, 25000, 30000, 40000, 50000, 70000, 100000, 200000]) {
  const s = scoreOffer({ ...offers[0], baseMonthly: sal }, DEFAULT_WEIGHTS);
  console.log(`   月薪 ${sal / 10000}万 → 综合 ${f(s.score)} 收入维 ${f(s.dims.income.score)} (成都 ${f(chengdu)})`);
}

const partial = DEMO_OFFERS_PARTIAL.map((o, i) => createOffer(o, `p${i}`));
show(rankOffers(partial, DEFAULT_WEIGHTS), '缺数据演示');
const noPay = rankOffers(
  [
    createOffer({ ...DEMO_OFFERS[0], baseMonthly: null }, 'n1'),
    createOffer({ ...DEMO_OFFERS[1], baseMonthly: null }, 'n2'),
  ],
  DEFAULT_WEIGHTS,
);
console.log(
  `\n  两份都缺月薪 → rows ${noPay.rows.length} skipped ${noPay.skipped.length} 首个 level ${noPay.skipped[0].level.code}/${noPay.skipped[0].level.label}`,
);

const bad = scoreOffer(
  createOffer({ baseMonthly: -15000, commuteMinutes: -30, workStart: 19, workEnd: 9, overtimeHoursWeekly: 100 }, 'bad'),
  DEFAULT_WEIGHTS,
);
console.log(
  `\n  非法输入 → 综合 ${f(bad.score)} 收入 ${f(bad.dims.income.score)} 时间 ${f(bad.dims.time.score)} issues ${bad.issues.length}`,
);
for (const i of bad.issues) console.log(`   · [${i.level}] ${i.text}`);
