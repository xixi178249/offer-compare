/**
 * 实测回收：把被试点"导出数据"拿回来的 JSON 汇成一张表。
 *
 * 用法：
 *   node scripts/summarize-tests.mjs <文件或目录> [...] [--md out.md] [--json]
 *
 * 它回答"实测到底测出了什么"这个问题，只做四件事：
 *   1. 每个人：自评权重 vs 10 轮校准后的实测权重，差在哪一维；
 *   2. 结论有没有被自己推翻（用自评权重排第一的，和用实测权重排第一的是不是同一份）；
 *   3. 全组：哪一维最常被低估 / 高估（中位数），翻转率是多少；
 *   4. 数据质量：他到底填了几份、五维覆盖够不够、有没有认真填单位性质。
 *
 * 为什么不在页面里做：这是"你自己看"的东西，跑在 node 里最省事，
 * 而且不需要为了它给产品加一个后台。
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseImport } from '../src/services/share.js';
import { rankOffers, normalizeWeights } from '../src/domain/scoring.js';
import { DIMENSIONS } from '../src/data/presets.js';

const DIM_KEYS = DIMENSIONS.map((d) => d.id);
const DIM_NAME = Object.fromEntries(DIMENSIONS.map((d) => [d.id, d.name]));

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
const mdIndex = argv.indexOf('--md');
const mdPath = mdIndex >= 0 ? argv[mdIndex + 1] : null;
const mdValueIndex = mdIndex >= 0 ? mdIndex + 1 : -1;
const targets = argv.filter((a, i) => !a.startsWith('--') && i !== mdValueIndex);

if (!targets.length) {
  console.error('用法：node scripts/summarize-tests.mjs <文件或目录> [...] [--md out.md] [--json]');
  process.exit(1);
}

/* ---------- 收集文件 ---------- */

function collect(target) {
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) return [target];
  return fs
    .readdirSync(target)
    .filter((f) => f.toLowerCase().endsWith('.json'))
    .sort()
    .map((f) => path.join(target, f));
}

const files = targets.flatMap(collect);
if (!files.length) {
  console.error('没找到 .json 文件');
  process.exit(1);
}

/* ---------- 逐份解析 ---------- */

const pct = (w) => Object.fromEntries(DIM_KEYS.map((k) => [k, Math.round((w[k] || 0) * 100)]));
const median = (arr) => {
  const a = arr.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};

const rows = [];
const bad = [];

for (const file of files) {
  const label = path.basename(file).replace(/\.json$/i, '');
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    bad.push({ label, error: `读不了：${err.message}` });
    continue;
  }
  const res = parseImport(text);
  if (!res.ok) {
    bad.push({ label, error: res.error });
    continue;
  }

  const { offers, selfWeights, fittedWeights, elicit, exportedAt, version } = res.data;
  const self = pct(normalizeWeights(selfWeights || {}));
  const fitted = fittedWeights ? pct(normalizeWeights(fittedWeights)) : null;

  const rankSelf = rankOffers(offers, selfWeights || {});
  const rankFit = rankOffers(offers, fittedWeights || selfWeights || {});
  const topSelf = rankSelf.rows[0];
  const topFit = rankFit.rows[0];
  const nameOf = (r) => (r ? r.offer?.company || r.offer?.role || r.offer?.cityId || '未命名' : '—');

  const delta = fitted ? Object.fromEntries(DIM_KEYS.map((k) => [k, fitted[k] - self[k]])) : null;
  const ranked = delta
    ? DIM_KEYS.map((k) => ({ key: k, d: delta[k] })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    : [];

  const noSalary = offers.filter((o) => o.baseMonthly === null || o.baseMonthly === undefined).length;
  const withEmployer = offers.filter((o) => o.employerType).length;

  rows.push({
    label,
    exportedAt,
    version,
    offerCount: offers.length,
    noSalary,
    withEmployer,
    self,
    fitted,
    delta,
    topSelf: nameOf(topSelf),
    topFit: nameOf(topFit),
    flip: Boolean(topSelf && topFit && nameOf(topSelf) !== nameOf(topFit)),
    tieSelf: Boolean(rankSelf.isTie),
    tieFit: Boolean(rankFit.isTie),
    accuracy: elicit?.accuracy ?? null,
    consistency: elicit?.consistency ?? null,
    calibrated: Boolean(elicit?.done && fitted),
  });
}

/* ---------- 汇总 ---------- */

const good = rows.filter((r) => r.calibrated);
const flips = good.filter((r) => r.flip).length;
const flipRate = good.length ? Math.round((flips / good.length) * 100) : null;

const dimStats = DIM_KEYS.map((k) => {
  const deltas = good.map((r) => r.delta[k]);
  return {
    key: k,
    name: DIM_NAME[k],
    medianDelta: median(deltas),
    medianAbs: median(deltas.map((d) => Math.abs(d))),
    under: deltas.filter((d) => d > 0).length,
    over: deltas.filter((d) => d < 0).length,
  };
});
const byAbs = [...dimStats].sort((a, b) => b.medianAbs - a.medianAbs);
const mostUnder = [...dimStats].sort((a, b) => b.medianDelta - a.medianDelta)[0];
const mostOver = [...dimStats].sort((a, b) => a.medianDelta - b.medianDelta)[0];

/* ---------- 打印 ---------- */

const pad = (s, n) => {
  const str = String(s);
  let w = 0;
  for (const ch of str) w += /[\u4e00-\u9fa5（）·、，。：；！？]/.test(ch) ? 2 : 1;
  return str + ' '.repeat(Math.max(0, n - w));
};

console.log(`\n实测回收：${rows.length} 人${bad.length ? `（另有 ${bad.length} 份读不了）` : ''}\n`);

if (rows.length) {
  console.log(pad('被测', 14) + pad('份数', 6) + pad('校准', 6) + pad('自评第一', 20) + pad('实测第一', 20) + '翻转');
  console.log('-'.repeat(74));
  for (const r of rows) {
    console.log(
      pad(r.label, 14) +
        pad(r.offerCount, 6) +
        pad(r.calibrated ? '是' : '否', 6) +
        pad(r.topSelf.slice(0, 9), 20) +
        pad(r.topFit.slice(0, 9), 20) +
        (r.calibrated ? (r.flip ? '是' : '') : '')
    );
  }
}

if (good.length) {
  console.log(`\n结论翻转：${flips} / ${good.length} 人（${flipRate}%）——用自评权重排第一的，换实测权重后不是同一个`);
  console.log('\n各维偏移（实测 − 自评，百分点；正=被低估）：');
  for (const s of byAbs) {
    const md = s.medianDelta ?? 0;
    const bar = '█'.repeat(Math.min(20, Math.round(Math.abs(md) / 2)));
    console.log(`  ${pad(s.name, 8)} ${md > 0 ? '+' : ''}${md}${' '.repeat(4)}${md > 0 ? bar : ''}${md < 0 ? bar : ''}  （低估 ${s.under} 人 / 高估 ${s.over} 人）`);
  }
  console.log(`\n最常被低估：${mostUnder.name}（+${mostUnder.medianDelta} 个百分点）`);
  console.log(`最常被高估：${mostOver.name}（${mostOver.medianDelta} 个百分点）`);
  const accs = good.map((r) => r.accuracy).filter((v) => Number.isFinite(v));
  const cons = good.map((r) => r.consistency).filter((v) => Number.isFinite(v));
  if (accs.length) console.log(`校准样本内自洽度中位数：${Math.round(median(accs) * 100)}%（4 参数 / 10 样本，必然偏高，别当准确率）`);
  if (cons.length) console.log(`复测一致率中位数：${Math.round(median(cons) * 100)}%`);
}

const uncal = rows.filter((r) => !r.calibrated).length;
if (uncal) console.log(`\n没做完校准：${uncal} 人（他们只贡献了自评权重，翻转率不算他们）`);
const lazy = rows.filter((r) => r.offerCount < 2);
if (lazy.length) console.log(`⚠ 少于两份 Offer：${lazy.map((r) => r.label).join('、')}（这份数据其实没法排名）`);
const noEmployer = rows.filter((r) => r.withEmployer === 0);
if (noEmployer.length) console.log(`ℹ 没填单位性质：${noEmployer.map((r) => r.label).join('、')}（稳定性分是按缺省 55 算的）`);

if (bad.length) {
  console.log('\n读不了的：');
  for (const b of bad) console.log(`  ${b.label}：${b.error}`);
}

/* ---------- 落盘 ---------- */

const md = [];
md.push('# 实测回收表', '');
md.push(`生成时间：${new Date().toLocaleString('zh-CN')}`);
md.push(`样本：${rows.length} 人（完成校准 ${good.length} 人）`, '');
if (rows.length) {
  md.push('| 被测 | 份数 | 完成校准 | 自评权重下的第一名 | 实测权重下的第一名 | 结论翻转 | 自洽度 | 复测一致 |');
  md.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rows) {
    const acc = Number.isFinite(r.accuracy) ? `${Math.round(r.accuracy * 100)}%` : '—';
    const con = Number.isFinite(r.consistency) ? `${Math.round(r.consistency * 100)}%` : '—';
    md.push(
      `| ${r.label} | ${r.offerCount} | ${r.calibrated ? '是' : '否'} | ${r.topSelf} | ${r.topFit} | ${r.calibrated && r.flip ? '**是**' : '否'} | ${acc} | ${con} |`
    );
  }
  md.push('');
}
if (good.length) {
  md.push('## 汇总', '');
  md.push(`- 结论翻转：**${flips} / ${good.length}**（${flipRate}%）`);
  for (const s of byAbs) {
    md.push(`- ${s.name}：实测 − 自评 中位数 **${s.medianDelta > 0 ? '+' : ''}${s.medianDelta}** 个百分点（低估 ${s.under} 人 / 高估 ${s.over} 人）`);
  }
  md.push('');
  md.push(`> 一句话结论：${mostUnder.name}最常被低估（${mostUnder.medianDelta > 0 ? '+' : ''}${mostUnder.medianDelta}），${mostOver.name}最常被高估（${mostOver.medianDelta}）；每 ${Math.max(1, Math.round(good.length / Math.max(1, flips)))} 个人里就有 1 个被自己的实测权重推翻了原本的选择。`);
}

if (mdPath) {
  fs.writeFileSync(mdPath, md.join('\n') + '\n');
  console.log(`\n已写入 ${mdPath}`);
}
if (flags.has('--json')) {
  console.log('\n' + JSON.stringify({ rows, dimStats, flips, flipRate, bad }, null, 2));
}
