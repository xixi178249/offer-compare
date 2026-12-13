// 「先出结果」那层的纯函数自测：只验 quickReady / gapPlan / gapHeadline
// 不验 DOM（DOM 走 smoke），不验分数（分数在 test-domain）。

import { createOffer } from '../src/domain/offers.js';
import { rankOffers } from '../src/domain/scoring.js';
import { DEFAULT_WEIGHTS } from '../src/data/presets.js';
import { DEMO_OFFERS } from '../src/data/presets.js';
import { QUICK_FIELDS, gapHeadline, gapPlan, quickReady } from '../src/domain/quick.js';

let passed = 0;
const fails = [];

function ok(name, cond) {
  if (cond) passed += 1;
  else fails.push(name);
}

function rowsOf(offers) {
  return rankOffers(offers, DEFAULT_WEIGHTS).rows;
}

/* [1] quickReady：至少两份有月薪 */
ok(
  '只有城市和公司不算就绪',
  !quickReady([createOffer({ cityId: 'hangzhou' }, 'a'), createOffer({ cityId: 'shenzhen' }, 'b')]),
);
ok('一份月薪不够', !quickReady([createOffer({ baseMonthly: 15000 }, 'a'), createOffer({}, 'b')]));
ok('两份月薪就绪', quickReady([createOffer({ baseMonthly: 15000 }, 'a'), createOffer({ baseMonthly: 12000 }, 'b')]));
ok('QUICK_FIELDS 就是三样', QUICK_FIELDS.length === 3 && QUICK_FIELDS.includes('baseMonthly'));

/* [2] gapPlan：结构齐全 */
const demoRows = rowsOf(DEMO_OFFERS.map((o, i) => createOffer(o, `d${i}`)));
const plan = gapPlan(demoRows);
ok('每份参与排名的 Offer 都有一行', plan.offers.length === demoRows.length);
ok('演示数据确实有要补的项', plan.total > 0);
ok(
  'dims 汇总按数量降序',
  plan.dims.every((d, i) => i === 0 || plan.dims[i - 1].count >= d.count),
);
ok(
  '每一项字段齐全',
  plan.offers.every((o) =>
    o.items.every(
      (it) =>
        typeof it.key === 'string' &&
        typeof it.label === 'string' &&
        typeof it.dimLabel === 'string' &&
        (it.status === 'default' || it.status === 'missing') &&
        typeof it.weight === 'number' &&
        typeof it.tip === 'string',
    ),
  ),
);
ok(
  '每份最多列 4 项',
  plan.offers.every((o) => o.items.length <= 4),
);
ok(
  'total 不小于列出的条数',
  plan.offers.every((o) => o.total >= o.items.length),
);
ok(
  '同一份里 key 不重复',
  plan.offers.every((o) => new Set(o.items.map((i) => i.key)).size === o.items.length),
);
ok(
  '列出的项按权重降序',
  plan.offers.every((o) => o.items.every((it, i) => i === 0 || o.items[i - 1].weight >= it.weight)),
);
ok(
  'completeness 落在 0–1',
  plan.offers.every((o) => o.completeness == null || (o.completeness >= 0 && o.completeness <= 1)),
);

/* [3] 只填三样的 Offer：一定列得出居住/时间上的缺口 */
const thin = rowsOf([createOffer({ cityId: 'hangzhou', company: '某公司', baseMonthly: 15000 }, 't1')]);
const thinPlan = gapPlan(thin);
ok('只填三样也有一行', thinPlan.offers.length === 1);
ok('只填三样时缺口不少于 4 项', thinPlan.offers[0].total >= 4);
ok(
  '缺口里至少有一项是房租或通勤',
  thinPlan.offers[0].items.some((it) => ['rentMonthly', 'rentRatio', 'commuteMinutes', 'area'].includes(it.key)),
);
ok(
  '缺月薪的 Offer 不进 rows，也就没有 gapPlan 行',
  gapPlan(
    rankOffers([createOffer({ cityId: 'hangzhou' }, 'x'), createOffer({ baseMonthly: 10000 }, 'y')], DEFAULT_WEIGHTS)
      .rows,
  ).offers.length === 1,
);

/* [4] gapHeadline 两种口径 */
ok('没有缺口时说明没有估算', /没有估算/.test(gapHeadline({ total: 0, dims: [] })));
ok('有缺口时报总数', /项是估算或缺失/.test(gapHeadline(plan)) && gapHeadline(plan).includes(String(plan.total)));
ok('空输入不炸', gapHeadline(null) === '每一项都是你填的，结论里没有估算。');

if (fails.length) {
  console.error(`✗ ${fails.length} 条没过`);
  for (const f of fails) console.error('  -', f);
  process.exit(1);
}
console.log(`${passed} passed, 0 failed`);
