/**
 * 1.11.0 修复的自测：置信度、归因残差、面积连续性、分享链接、题库版本。
 * 只测纯函数（不碰 localStorage / DOM），所以能在 node 里直跑。
 */
import { createOffer, resolveOffer, EMPTY_OFFER, FIELD_RANGES } from '../src/domain/offers.js';
import { rankOffers } from '../src/domain/scoring.js';
import { contributionGap, findCounterfactual } from '../src/domain/explain.js';
import { DEMO_OFFERS, DIMENSIONS } from '../src/data/presets.js';
import { PROFILE_PAIRS, PROFILE_VERSION } from '../src/data/profiles.js';
import { encodeShare, decodeShare, buildExport } from '../src/services/share.js';

let pass = 0;
let fail = 0;
const ok = (name, cond) => {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${name}`);
  }
};
const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;

const weights = { income: 50, time: 50, living: 50, growth: 50, stability: 50 };
const offers = DEMO_OFFERS.map((o, i) => createOffer(o, `f${i}`));
const ranked = rankOffers(offers, weights);
const rows = ranked.rows;

console.log('\n[1] 置信度看"离最近名次"');
ok('四份 Offer 的置信度不再全部相同', new Set(rows.map((r) => r.confidence)).size > 1);
ok('最后一名的 gapToBelow 为空', rows.at(-1).gapToBelow === null);
ok('第一名没有 gapToNext', rows[0].gapToNext === null);
ok(
  'nearestGap 等于上下两个邻居的较小值',
  rows.every((r) => {
    const gaps = [r.gapToNext, r.gapToBelow].filter((g) => g != null);
    if (!gaps.length) return r.nearestGap === 10;
    return near(r.nearestGap, Math.min(...gaps), 1e-9);
  }),
);
ok(
  '置信度在 0–100',
  rows.every((r) => r.confidence >= 0 && r.confidence <= 100),
);
ok(
  '第二名和第三名的置信度可以不同（旧实现里它们必然相同）',
  rows[1].confidence !== rows[2].confidence || rows[1].nearestGap !== rows[2].nearestGap,
);

console.log('\n[2] 归因残差闭合');
const gapSame = contributionGap(rows[0], rows[1]);
ok('贡献之和 + 残差 = 总分差', near(gapSame.sum + gapSame.residual, gapSame.total, 1e-6));
ok('维度齐全时残差为 0', Math.abs(gapSame.residual) < 1e-6);
const noSalary = createOffer({ ...DEMO_OFFERS[2], baseMonthly: null }, 'x');
const rankWithMissing = rankOffers([createOffer(DEMO_OFFERS[0], 'a'), noSalary], weights);
ok('缺月薪的那份被排除在排名外', rankWithMissing.skipped.length === 1 && rankWithMissing.rows.length === 1);
const onlyOne = rankWithMissing.rows[0];
ok('只剩一份时不报错、没有残差可算', onlyOne.score != null);

console.log('\n[3] 面积可以自己填，反事实不再让面积跳变');
const withArea = resolveOffer(createOffer({ ...DEMO_OFFERS[0], areaM2: 92 }, 'area'));
ok('填了面积就用填的', withArea.areaM2 === 92 && withArea.status.areaM2 === 'known');
ok(
  '面积超范围会被钳制',
  resolveOffer(createOffer({ ...DEMO_OFFERS[0], areaM2: 999 }, 'area2')).areaM2 === FIELD_RANGES.areaM2[1],
);
const share0 = resolveOffer(createOffer({ ...DEMO_OFFERS[0], areaM2: null, rentMode: 'share' }, 's0'));
ok('没填面积时仍按租住方式推断', share0.areaM2 === 14 && share0.status.areaM2 === 'default');
ok('面积不在 EMPTY_OFFER 里兜底成数字', EMPTY_OFFER.areaM2 === null);

// 租金从 0.4× 扫到 1.8×，综合分不该跳
const A = createOffer({ ...DEMO_OFFERS[0], rentMode: 'share', rentMonthly: null }, 'c1');
const B = createOffer(DEMO_OFFERS[1], 'c2');
let maxJump = 0;
let prev = null;
for (let k = 0.4; k <= 1.8; k += 0.05) {
  const rent = Math.round((A.rentMode === 'share' ? 2300 : 2300) * k);
  const mutated = { ...A, rentMonthly: rent };
  const r = rankOffers([mutated, B], weights).rows[0];
  const s = r.score;
  if (prev != null) maxJump = Math.max(maxJump, Math.abs(s - prev));
  prev = s;
}
ok('沿租金扫描，相邻两点综合分跳变 < 3 分', maxJump < 3);

const cf = findCounterfactual(rankOffers([A, B], weights).rows[0], rankOffers([A, B], weights).rows[1], weights);
ok('反事实仍然给得出来（或明确说打不平）', cf === null || typeof cf.varKey === 'string');

console.log('\n[4] 分享链接可编可解');
const state = {
  offers: DEMO_OFFERS.slice(0, 3).map((o, i) => createOffer(o, `sh${i}`)),
  selfWeights: weights,
  fittedWeights: null,
  weightSource: 'self',
  elicit: { choices: [], done: false, version: PROFILE_VERSION },
};
const token = encodeShare(state, '1.11.0');
ok('编出来的串以 v1. 开头', token.startsWith('v1.'));
ok('串里没有换行与空格（能塞进链接）', !/[\s]/.test(token));
const back = decodeShare(token);
ok('解得回来', back.ok === true);
ok('Offer 份数一致', back.ok && back.data.offers.length === 3);
ok('权重一致', back.ok && back.data.selfWeights.income === 50);
ok('带版本号，能看出是哪个版本导的', back.ok && back.data.version === '1.11.0');
ok('坏串不抛错，只报错', decodeShare('v1.这不是base64').ok === false);
ok('空串报错', decodeShare('').ok === false);
const exported = buildExport(state, null, '1.11.0');
ok('导出的 JSON 里 Offers 数量正确', exported.offers.length === 3);

console.log('\n[5] 题库版本');
ok('PROFILE_VERSION 是 3（题库第三次改动）', PROFILE_VERSION === 3);
ok('题库扩容到 16 轮', PROFILE_PAIRS.length === 16);
ok(
  '每一轮都带五个维度',
  PROFILE_PAIRS.every((p) => DIMENSIONS.every((d) => typeof p.a[d.id] === 'number' && typeof p.b[d.id] === 'number')),
);
ok('稳定性至少出现在 3 轮里', PROFILE_PAIRS.filter((p) => Math.abs(p.a.stability - p.b.stability) >= 30).length >= 3);
ok('两轮复测仍然左右互换', PROFILE_PAIRS.filter((p) => p.repeat).length === 2);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
