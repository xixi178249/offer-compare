/**
 * 规则抽取的离线自测：不联网、不调模型，纯正则。
 * 断言的重点不是"抽得多"，而是"抽得准、抽不到就不填、依据能对回原文"。
 */
import { ruleExtract } from '../src/domain/rule-extract.js';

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

const pick = (text, key) => {
  const { result } = ruleExtract(text);
  const f = result.fields.find((x) => x.key === key);
  return f && f.status !== 'missing' ? f.value : null;
};
const patchOf = (text) => ruleExtract(text).result.patch;

console.log('\n[1] 月薪：人类写法');

ok('base 15k', pick('产品经理，base 15k×15，杭州', 'baseMonthly') === 15000);
ok('月薪 2 万', pick('月薪 2 万，清闲', 'baseMonthly') === 20000);
ok('月薪：18000', pick('月薪：18000 元', 'baseMonthly') === 18000);
ok('15-18k 取低值', pick('15-18k 之间，看面试', 'baseMonthly') === 15000);
ok('裸 18k 也能认', pick('只能说个大概 18k 吧', 'baseMonthly') === 18000);
ok('年包 30 万不算月薪', pick('年包 30 万', 'baseMonthly') === null);
ok('年薪 25 万不算月薪', pick('年薪 25 万到手', 'baseMonthly') === null);

console.log('\n[2] 月数 / 年终 / 补贴 / 房租');

ok('×15 是月数', pick('15k×15', 'monthsPerYear') === 15);
ok('15 薪', pick('15k，15 薪', 'monthsPerYear') === 15);
ok('年终奖 3 万', pick('年终奖 3 万', 'bonusAnnual') === 30000);
ok('房补 1000', pick('每月 1000 房补', 'subsidyMonthly') === 1000);
ok('补贴 800 元', pick('补贴 800 元', 'subsidyMonthly') === 800);
ok('房租 3000', pick('房租 3000，合租', 'rentMonthly') === 3000);
ok('租金：4500', pick('租金：4500 元/月', 'rentMonthly') === 4500);

console.log('\n[3] 通勤 / 作息 / 加班 / 年假');

ok('通勤 45 分钟', pick('通勤 45 分钟', 'commuteMinutes') === 45);
ok('30 分钟地铁', pick('30 分钟地铁', 'commuteMinutes') === 30);
ok('9:30-19:00', pick('9:30-19:00，弹性', 'workStart') === 9 && pick('9:30-19:00，弹性', 'workEnd') === 19);
ok('10 点到 8 点（晚上八点）', pick('10 点到 8 点', 'workEnd') === 20);
ok('每周加班 10 小时', pick('每周加班 10 小时', 'overtimeHoursWeekly') === 10);
ok('年假 15 天', pick('年假 15 天', 'annualLeaveDays') === 15);
ok('日期不会被当作息', pick('2026-12-13 入职', 'workStart') === null);

console.log('\n[4] 城市与单位');

ok('杭州', pick('base 15k，杭州', 'cityId') === 'hangzhou');
ok('杭州是杭州不是京', pick('南京', 'cityId') === 'nanjing');
ok('上海市', pick('上海市浦东', 'cityId') === 'shanghai');
ok('底表外的城市不认', pick('在某个小城市', 'cityId') === null);
ok('央企', pick('央企，稳定', 'employerType') === 'soe-central');
ok('事业单位', pick('事业单位研究员', 'employerType') === 'public');
ok('编制内', pick('编制内，不签三方', 'employment') === 'bianzhi');
ok('外包派遣', pick('外包派遣岗', 'employment') === 'dispatch');

console.log('\n[5] 兜底与依据');

const empty = ruleExtract('');
ok('空文本不炸', empty.found === 0 && empty.result.filled === 0);

const mixed = ruleExtract('杭州，base 15k×15，每月 1000 房补，通勤 35 分钟，年假 15 天');
ok('一句话抽到 6 项以上', mixed.result.filled >= 6, `实际 ${mixed.result.filled}`);
ok(
  '抽到的字段都带依据',
  mixed.result.fields.filter((f) => f.status !== 'missing').every((f) => Boolean(f.evidence)),
);
ok(
  '依据核对全部通过',
  mixed.result.fields.every((f) => f.evidenceOk !== false),
);
ok(
  '主观分不猜',
  patchOf('杭州 base 15k，团队氛围很好') === undefined ? false : !('teamQuality' in patchOf('团队氛围很好')),
);
ok(
  'patch 里没有空值',
  Object.values(patchOf('杭州 base 15k')).every((v) => v != null),
);
ok('没有密钥也照样出结果', mixed.result.filled > 0 && mixed.result.coverage > 0);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
