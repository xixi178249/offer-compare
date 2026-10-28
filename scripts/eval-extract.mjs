/**
 * 抽取的联网评测：8 段真实的聊天记录风格文本 → 逐字段比对。
 *
 *   $env:DEEPSEEK_API_KEY="sk-..."        # 或 LLM_API_KEY
 *   node scripts/eval-extract.mjs
 *
 * 可选：LLM_BASE_URL / LLM_MODEL（兼容任何 OpenAI 风格接口，比如本地 Ollama 网关）。
 * 没有密钥时脚本什么也不发，只打印用法——npm test 里不含这个脚本。
 */
import { normalizeExtraction } from '../src/domain/extract.js';
import { extractFields } from '../src/services/llm.js';

const KEY = process.env.LLM_API_KEY || process.env.DEEPSEEK_API_KEY || '';
const BASE = process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1';
const MODEL = process.env.LLM_MODEL || 'deepseek-chat';

if (!KEY) {
  console.log(`
没找到密钥，联网评测跳过（离线断言仍然有效：node scripts/test-extract.mjs）

  PowerShell:  $env:DEEPSEEK_API_KEY="sk-..."; node scripts/eval-extract.mjs
  bash:        DEEPSEEK_API_KEY=sk-... node scripts/eval-extract.mjs

想换服务：  $env:LLM_BASE_URL="http://localhost:11434/v1"; $env:LLM_MODEL="qwen2.5"
`);
  process.exit(0);
}

/* 8 段故意写得"像人话"的文本：有口语、有省略、有歧义，覆盖不同写法。 */
const FIXTURES = [
  {
    id: 'hangzhou-pm',
    text: 'HR：同学你好，我们这边是杭州的岗位，产品经理。base 15k×15，另外每月 1000 房补。10 点上班，一般 8 点前后走，大小周，周末轮一次大概 4 小时。年终奖去年是 2 个月。公司在滨江，附近合租 2500 左右，通勤 25 分钟。年假 8 天。',
    expect: {
      cityId: 'hangzhou',
      role: '产品经理',
      baseMonthly: 15000,
      monthsPerYear: 15,
      subsidyMonthly: 1000,
      workStart: 10,
      workEnd: 20,
      rentMonthly: 2500,
      commuteMinutes: 25,
      annualLeaveDays: 8,
    },
  },
  {
    id: 'shenzhen-hardware',
    text: '深圳某硬件厂，结构工程师，月薪 20000，14 薪，年终奖 2 万，餐补 2000/月。每天 9 点到 21 点，周末经常值班。租房整租 5000，通勤 45 分钟。年假 5 天。',
    expect: {
      cityId: 'shenzhen',
      role: '结构工程师',
      baseMonthly: 20000,
      monthsPerYear: 14,
      bonusAnnual: 20000,
      subsidyMonthly: 2000,
      workStart: 9,
      workEnd: 21,
      rentMonthly: 5000,
      commuteMinutes: 45,
      annualLeaveDays: 5,
    },
  },
  {
    id: 'chengdu-research',
    text: '成都的研究所，算法岗，12k 一个月，13 薪，另有安家费 3 万（一次性的）。8:30 上班 17:30 下班，基本不加班。合租 1500。通勤 25 分钟。年假 15 天。',
    expect: {
      cityId: 'chengdu',
      role: '算法',
      baseMonthly: 12000,
      monthsPerYear: 13,
      workStart: 8,
      workEnd: 17,
      rentMonthly: 1500,
      commuteMinutes: 25,
      annualLeaveDays: 15,
    },
  },
  {
    id: 'beijing-finance',
    text: '北京金融街这边，量化研究，base 30k，18 薪，bonus 看业绩（去年给了 6 个月）。早上 8 点半到，晚上 9 点以后走。整租 8000，通勤 50 分钟。',
    expect: {
      cityId: 'beijing',
      role: '量化研究',
      baseMonthly: 30000,
      monthsPerYear: 18,
      workStart: 8,
      workEnd: 21,
      rentMonthly: 8000,
      commuteMinutes: 50,
    },
  },
  {
    id: 'vague-no-salary',
    text: '我们这边是做 SaaS 的，上海，希望你过来做增长。薪资面议，看能力，肯定不会亏待你。上班时间弹性，965。',
    expect: { cityId: 'shanghai', baseMonthly: null, monthsPerYear: null },
  },
  {
    id: 'guangzhou-ops',
    text: '广州，运营岗。试用期 8k，转正 10k，13 薪，包住（宿舍），通勤走路 10 分钟。9 点上班 6 点下班。',
    expect: {
      cityId: 'guangzhou',
      baseMonthly: 10000,
      monthsPerYear: 13,
      commuteMinutes: 10,
      workStart: 9,
      workEnd: 18,
    },
  },
  {
    id: 'wuhan-embedded',
    text: '武汉，嵌入式开发。税前 1.8 万，发 15 个月。公积金按 12% 交。早上 9 点，晚上 6 点半，双休。年假 10 天。房租 1800，单程 35 分钟。',
    expect: {
      cityId: 'wuhan',
      baseMonthly: 18000,
      monthsPerYear: 15,
      workStart: 9,
      workEnd: 18,
      annualLeaveDays: 10,
      rentMonthly: 1800,
      commuteMinutes: 35,
    },
  },
  {
    id: 'nanjing-range',
    text: '南京，测试开发，薪资 13-16k，14 薪。9 点到 7 点，偶尔加班。合租 2000，通勤 30 分钟。',
    expect: {
      cityId: 'nanjing',
      baseMonthly: 13000,
      monthsPerYear: 14,
      workStart: 9,
      workEnd: 19,
      rentMonthly: 2000,
      commuteMinutes: 30,
    },
  },
];

const near = (a, b) => {
  if (a == null && b == null) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.02);
  return String(a) === String(b);
};

const config = { provider: 'custom', baseUrl: BASE, model: MODEL, key: KEY };
const tally = new Map();
const rows = [];

for (const fx of FIXTURES) {
  process.stdout.write(`· ${fx.id} … `);
  try {
    const out = await extractFields(fx.text, { config });
    const res = normalizeExtraction(out.payload, fx.text);
    const bad = [];
    for (const [key, want] of Object.entries(fx.expect)) {
      const got = res.patch[key] ?? null;
      const stat = tally.get(key) || { hit: 0, total: 0, fp: 0 };
      stat.total += 1;
      if (want === null) {
        if (got !== null) {
          stat.fp += 1;
          bad.push(`${key} 不该有值却抽到 ${got}`);
        } else stat.hit += 1;
      } else if (near(got, want)) stat.hit += 1;
      else bad.push(`${key} 期望 ${want} 得到 ${got}`);
      tally.set(key, stat);
    }
    rows.push({ id: fx.id, ok: bad.length === 0, bad, filled: res.filled, ms: out.ms });
    console.log(
      bad.length ? `✗ ${bad.join('；')}` : `✓ ${res.filled}/${res.total} 字段 · ${(out.ms / 1000).toFixed(1)}s`,
    );
  } catch (err) {
    rows.push({ id: fx.id, ok: false, bad: [err.message], filled: 0, ms: 0 });
    console.log(`✗ 调用失败：${err.message}`);
  }
}

let hit = 0;
let total = 0;
let fp = 0;
console.log('\n字段            命中/期望   误抽');
for (const [key, s] of [...tally.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  hit += s.hit;
  total += s.total;
  fp += s.fp;
  const rate = s.total ? Math.round((s.hit / s.total) * 100) : 0;
  console.log(`${key.padEnd(16)}${String(`${s.hit}/${s.total}`).padEnd(11)}${s.fp || ''}  ${rate}%`);
}
console.log(`\n合计命中 ${hit}/${total}（${Math.round((hit / total) * 100)}%），误抽 ${fp} 条，模型 ${MODEL}`);

const fail = rows.filter((r) => !r.ok).length;
console.log(fail ? `有 ${fail} 段没全对，明细见上。` : '全部命中。');
process.exit(hit / total >= 0.8 ? 0 : 1);
