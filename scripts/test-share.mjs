/**
 * 导出 / 导入的自测。
 * 这两条路径最容易出的事是：导出看着正常，导回来却少了字段——
 * 所以这里做的是"往返"断言，而不是"导出的 JSON 里有没有某个键"。
 */

import { buildExport, exportToText, parseImport, EXPORT_FORMAT } from '../src/services/share.js';

let passed = 0;
const fails = [];
function ok(name, cond, extra = '') {
  if (cond) {
    passed += 1;
    return;
  }
  fails.push(`${name}${extra ? ` — ${extra}` : ''}`);
}

const offer = (id, patch = {}) => ({
  id,
  cityId: 'hangzhou',
  company: '某公司',
  role: '产品经理',
  baseMonthly: 15000,
  monthsPerYear: 15,
  bonusAnnual: 10000,
  subsidyMonthly: 1000,
  rentMode: 'share',
  rentMonthly: 2500,
  livingMonthly: 2400,
  commuteMinutes: 35,
  workStart: 9,
  workEnd: 19,
  workDays: 5,
  overtimeHoursWeekly: 9,
  annualLeaveDays: 8,
  weekendDuty: false,
  companyTier: 3,
  roleFit: 88,
  teamQuality: 75,
  targetIndustry: 'internet',
  employerType: 'private',
  employment: 'formal',
  fieldSource: { roleFit: 'llm' },
  ...patch,
});

const state = {
  offers: [
    offer('a'),
    offer('b', { cityId: 'shenzhen', company: '某研究所', employerType: 'public', employment: 'bianzhi' }),
  ],
  selfWeights: { income: 50, time: 50, living: 50, growth: 50, stability: 50 },
  fittedWeights: { income: 22, time: 42, living: 28, growth: 8, stability: 40 },
  weightSource: 'fitted',
  elicit: { choices: [{ id: 'r1', a: {}, b: {}, pick: 'a' }], done: true, accuracy: 1, consistency: 1, samples: 10 },
};

/* [1] 导出结构 */
const out = buildExport(
  state,
  {
    rows: [
      { offer: state.offers[0], score: 71.2, coverage: 0.9, level: { code: 'A' }, dims: { income: { score: 70 } } },
    ],
    margin: 3.1,
    isTie: false,
  },
  '1.9.0',
);
ok('导出带 app 名', out.app === 'offer-compare');
ok('导出带格式版本', out.format === EXPORT_FORMAT);
ok('导出带应用版本', out.version === '1.9.0');
ok('导出时间可解析', !Number.isNaN(Date.parse(out.exportedAt)));
ok('导出两份 offer', out.offers.length === 2);
ok('保留用工性质', out.offers[1].employment === 'bianzhi');
ok('保留单位性质', out.offers[1].employerType === 'public');
ok('保留模型来源', out.offers[0].fieldSource.roleFit === 'llm');
ok('带上了排名结果', Array.isArray(out.result?.rows) && out.result.rows.length === 1);
ok('排名里的分是数字', typeof out.result.rows[0].score === 'number');

/* [2] 往返 */
const text = exportToText(state, null, '1.9.0');
const back = parseImport(text);
ok('导回来的文本能解析', back.ok === true, back.error);
ok('导回两份 offer', back.ok && back.data.offers.length === 2);
ok('导回保留自评权重', back.ok && back.data.selfWeights.income === 50);
ok('导回保留实测权重', back.ok && back.data.fittedWeights.time === 42);
ok('导回保留权重口径', back.ok && back.data.weightSource === 'fitted');
ok('导回保留校准记录', back.ok && back.data.elicit.done === true && back.data.elicit.choices.length === 1);
ok('导回保留版本号', back.ok && back.data.version === '1.9.0');

/* [3] 宽容度：前后带解释文字 */
const noisy = '帮你测试的数据：\n' + text + '\n麻烦看看我的第一名哈哈哈';
ok('前后有闲话也能认', parseImport(noisy).ok === true);

/* [4] 拒绝不合法的输入 */
ok('空字符串报错', parseImport('').ok === false);
ok('纯文本报错', parseImport('随便写点什么').ok === false);
ok('坏 JSON 报错', parseImport('{"offers": [').ok === false);
ok('别的应用的数据被拒', parseImport('{"app":"other","offers":[{},{}]}').ok === false);
ok('只有一份 offer 被拒', parseImport(JSON.stringify({ app: 'offer-compare', offers: [offer('x')] })).ok === false);
ok('没有 offers 字段被拒', parseImport('{"app":"offer-compare"}').ok === false);

/* [5] 清洗：多余字段不进来，缺字段不变成 undefined */
const dirty = parseImport(
  JSON.stringify({
    app: 'offer-compare',
    offers: [offer('a', { evil: 'x', baseMonthly: 15000 }), offer('b', { baseMonthly: null })],
    weights: { self: { income: 80 } },
  }),
);
ok('清洗后仍能解析', dirty.ok === true);
ok('多余字段被丢掉', dirty.ok && !('evil' in dirty.data.offers[0]));
ok('空月薪保持 null', dirty.ok && dirty.data.offers[1].baseMonthly === null);
ok('缺省权重不当成 0', dirty.ok && dirty.data.offers[0].time === undefined);

/* [6] 不写 NaN */
const nanOut = buildExport({ offers: [offer('a', { baseMonthly: undefined }), offer('b')] });
ok('缺值导成 null 而不是 NaN', JSON.parse(JSON.stringify(nanOut)).offers[0].baseMonthly === null);

console.log(`\n${passed} passed, ${fails.length} failed`);
if (fails.length) {
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
}
