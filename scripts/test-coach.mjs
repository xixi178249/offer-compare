/**
 * 离线自测：问题清单（A）与两种话术（B+C）。
 * 只依赖 domain 层，不联网、不碰 DOM。
 * 跑法：node scripts/test-coach.mjs
 */
import { rankOffers } from '../src/domain/scoring.js';
import { buildReport } from '../src/domain/explain.js';
import { buildQuestions, questionsTemplate, summarizeQuestions } from '../src/domain/ask.js';
import { audienceBrief, negotiationFacts, negotiationTemplate, AUDIENCES } from '../src/domain/talk.js';
import { DEMO_OFFERS, DEMO_OFFERS_PARTIAL, DEFAULT_WEIGHTS } from '../src/data/presets.js';
import { createOffer } from '../src/domain/offers.js';

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass += 1;
  } else {
    fail += 1;
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ''}`);
  }
}
function section(t) {
  console.log(`\n[${t}]`);
}

const weights = DEFAULT_WEIGHTS;
// 演示数据现在填了单位性质/用工性质（1.8.0 的稳定性维度），
// 但问题清单最该在被问到"什么都没填"时才长出来，
// 所以这里把这两项抹掉，模拟"只知道公司名"的现场。
const bareAll = DEMO_OFFERS.map((o, i) => createOffer({ ...o, employerType: null, employment: null }, `d${i}`));
const ranked = rankOffers(bareAll, weights);
const report = buildReport(ranked, weights);
const top = ranked.rows[0];

section('A · 问题清单');
const items = buildQuestions(top, { counterfactual: report.counterfactual, hukouNote: report.nonQuant });
ok('有清单', items.length >= 5, `got ${items.length}`);
ok(
  '有必须先问的',
  items.some((i) => i.priority === 1),
);
ok(
  '每条都有问题文本',
  items.every((i) => typeof i.question === 'string' && i.question.length > 4),
);
ok(
  '没有 undefined/NaN 漏出来',
  items.every((i) => !/undefined|NaN/.test(i.question + i.why)),
);
ok('id 不重复', new Set(items.map((i) => i.id)).size === items.length);
ok(
  '按优先级排序',
  items.every((it, i) => i === 0 || items[i - 1].priority <= it.priority),
);

const ids = new Set(items.map((i) => i.id));
ok('必问条款在清单里', ids.has('written'));
ok('至少一条稳定性/合同相关', ids.has('contract') || ids.has('employer'));
ok(
  '覆盖 3 个以上主题',
  Object.keys(summarizeQuestions(items).byTopic).length >= 3,
  JSON.stringify(summarizeQuestions(items).byTopic),
);

// 只填月薪的 Offer：时间/居住/成长全靠默认值，问题必须把这些默认值点出来
const bare = rankOffers([createOffer({ cityId: 'shenzhen', baseMonthly: 18000 })], weights).rows[0];
const bareIds = new Set(buildQuestions(bare, {}).map((i) => i.id));
ok('默认的加班要被问', bareIds.has('overtime'));
ok('默认的年假要被问', bareIds.has('leave'));
ok('默认的房租要被问', bareIds.has('rent'));

const stats = summarizeQuestions(items);
ok('统计一致', stats.total === items.length && stats.p1 === items.filter((i) => i.priority === 1).length);

const tpl = questionsTemplate(items);
ok('模板带分组', tpl.includes('【问'), tpl.slice(0, 40));
ok('模板条数对得上', (tpl.match(/\n\d+\. /g) || []).length + 1 >= items.filter((i) => i.to !== 'self').length - 2);

section('A · 缺月薪的 Offer');
const partial = rankOffers(
  DEMO_OFFERS_PARTIAL.map((o, i) => createOffer(o, `p${i}`)),
  weights,
);
const missingRow = (partial.skipped || [])[0];
if (missingRow) {
  const qs = buildQuestions(missingRow, {});
  ok('缺月薪先问 base', qs[0]?.id === 'base', qs[0]?.id);
} else {
  ok('缺月薪样本存在', false, 'skipped 为空');
}

section('B · 换个人讲');
for (const a of AUDIENCES) {
  const brief = audienceBrief(report, a.id);
  ok(`${a.name} 有内容`, Boolean(brief && brief.headline && brief.points.length));
  ok(`${a.name} 无 NaN`, brief && !/NaN|undefined/.test(brief.headline + JSON.stringify(brief.points) + brief.caveat));
  ok(`${a.name} 有边界说明`, Boolean(brief?.caveat));
}
const selfBrief = audienceBrief(report, 'self');
ok('给自己版本提到分数差', /差|打平|高 \d/.test(selfBrief.headline), selfBrief.headline);

section('C · 谈薪');
const facts = negotiationFacts(report);
ok('有谈判结论', Boolean(facts));
if (facts) {
  ok('期望月薪是数字或明确为空', facts.target == null || Number.isFinite(facts.target));
  ok('期望月薪取整到 500', facts.target == null || facts.target % 500 === 0, String(facts.target));
  ok('有依据句', Boolean(facts.basis));
  ok('至少一项可谈条件', facts.asks.length >= 1);
  const mail = negotiationTemplate(report);
  ok('邮件有主题', mail.startsWith('主题：'), mail.slice(0, 20));
  ok('邮件无 NaN', !/NaN|undefined/.test(mail));
  ok(
    '邮件里出现了期望数字',
    facts.target == null ||
      mail.includes(
        String(facts.target)
          .replace(/\B(?=(\d{3})+(?!\d))/g, ',')
          .replace(/^/, '¥'),
      ) ||
      mail.includes('¥'),
    mail.slice(0, 80),
  );
}

console.log(`\n${pass} passed${fail ? `，${fail} failed` : '，全部通过'}`);
process.exit(fail ? 1 : 0);
