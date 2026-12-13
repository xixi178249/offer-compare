/**
 * 主观分敏感性的离线自测。
 * 要证明的事：把自评拉平后重算一遍，能发现"结论其实是自评推出来的"这种情况。
 */
import { createOffer } from '../src/domain/offers.js';
import { rankOffers } from '../src/domain/scoring.js';
import {
  NEUTRAL_SUBJECTIVE,
  SUBJECTIVE_FIELDS,
  subjectiveSensitivity,
  sensitivityText,
} from '../src/domain/sensitivity.js';

let pass = 0;
let fail = 0;
function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${name} ${extra}`);
  }
}

const W = { income: 1, time: 1, living: 1, growth: 100, stability: 1 };

/* 制造一个"只有自评撑着结论"的局面：
   A 岗位匹配 100 / 团队 100，但平台层级低一级；B 自评中性，平台层级最高。 */
const A = createOffer(
  {
    cityId: 'hangzhou',
    company: '甲公司',
    baseMonthly: 20000,
    companyTier: 4,
    roleFit: 100,
    teamQuality: 100,
    targetIndustry: 'internet',
  },
  'a',
);
const B = createOffer(
  {
    cityId: 'hangzhou',
    company: '乙公司',
    baseMonthly: 20000,
    companyTier: 5,
    roleFit: NEUTRAL_SUBJECTIVE,
    teamQuality: NEUTRAL_SUBJECTIVE,
    targetIndustry: 'internet',
  },
  'b',
);

const sens = subjectiveSensitivity([A, B], W);

console.log('\n[1] 结构');

ok('自评字段是两个', SUBJECTIVE_FIELDS.length === 2);
ok('两个字段合计占成长 54%', Math.abs(SUBJECTIVE_FIELDS.reduce((s, f) => s + f.weightInDim, 0) - 0.54) < 1e-9);
ok('返回三个变体（两个单项 + 一个全拉平）', sens.variants.length === 3);
ok('第三个是合在一起拉平', sens.combined.combined === true);
ok(
  '变体带字段名',
  sens.variants.every((v) => typeof v.label === 'string' && v.label.length > 0),
);
ok(
  '变体带拉平后的第一名',
  sens.variants.every((v) => typeof v.top === 'string'),
);
ok('主观分占份额是 0.54', Math.abs(sens.subjectiveShare - 0.54) < 1e-9);

console.log('\n[2] 真的能抓到翻转');

ok('原排名第一名是甲公司（自评高）', sens.baseTop.includes('甲'), sens.baseTop);
const flip = sens.variants.find((v) => v.combined);
ok('两项一起拉平后换成乙公司', flip && flip.top.includes('乙'), flip && flip.top);
ok('单项拉平不足以翻盘（说明合力的确更强）', sens.variants.filter((v) => !v.combined && v.changed).length === 0);
ok('被判定为翻转', sens.stable === false && sens.changed.length >= 1);

const after = rankOffers(
  [A, B].map((o) => ({ ...o, roleFit: NEUTRAL_SUBJECTIVE, teamQuality: NEUTRAL_SUBJECTIVE })),
  W,
);
ok('拉平后两家几乎同分', Math.abs(after.rows[0].score - after.rows[1].score) < 6, `${after.margin}`);
ok('拉平后领先方确实换了人', after.rows[0].offer.company.includes('乙'));

console.log('\n[3] 文案');

const text = sensitivityText(sens);
ok('说清了是自评推动的', text.includes('变成') || text.includes('推动'), text);
ok('提到中性分', text.includes(String(NEUTRAL_SUBJECTIVE)));
ok('名字出现在文案里', text.includes('甲') || text.includes('乙'));

const stableCase = subjectiveSensitivity(
  [
    createOffer(
      { cityId: 'hangzhou', company: '丙', baseMonthly: 30000, roleFit: 70, teamQuality: 70, companyTier: 4 },
      'c',
    ),
    createOffer(
      { cityId: 'hangzhou', company: '丁', baseMonthly: 12000, roleFit: 70, teamQuality: 70, companyTier: 2 },
      'd',
    ),
  ],
  { income: 100, time: 10, living: 10, growth: 10, stability: 10 },
);
ok('一家明显更强时不翻转', stableCase.stable === true);
ok('稳定文案说"仍是"', sensitivityText(stableCase).includes('仍是'), sensitivityText(stableCase));

console.log('\n[4] 边界');

const none = subjectiveSensitivity(
  [
    createOffer({ cityId: 'hangzhou', baseMonthly: 20000 }, 'e'),
    createOffer({ cityId: 'hangzhou', baseMonthly: 15000 }, 'f'),
  ],
  W,
);
ok('都没填自评也不炸', Array.isArray(none.variants) && none.variants.length === 3);
ok('一份都没有时也给出结论', typeof none.baseTop === 'string');

const emptyCase = subjectiveSensitivity([], W);
ok('空输入不抛错', emptyCase.variants.every((v) => v.top === '') && emptyCase.stable === true);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
