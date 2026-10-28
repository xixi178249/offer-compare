/**
 * B+C · 换个人讲一遍 + 谈薪邮件
 *
 * 纯函数。两份输出都只用"已经算完的结论"重排措辞：
 * 排名、分差、折算成钱的差距、反事实算出的目标数字——一个都不重新计算，也不新增。
 * 有密钥时 services/narrate.js 会让模型把这里的结构写成更自然的话；没密钥时直接用模板。
 * 换句话说：模型改的是语气，不是结论。
 */
import { equivalences } from './equivalence.js';

export const AUDIENCES = [
  {
    id: 'self',
    name: '给自己',
    hint: '一页纸版本：差别到底在哪，我该盯住哪一条',
    tone: '短句，先说结论',
  },
  {
    id: 'parents',
    name: '给父母',
    hint: '回答"稳不稳定、钱够不够、是不是正经工作"',
    tone: '别用术语，讲清楚为什么不选看起来更好的那个',
  },
  {
    id: 'partner',
    name: '给伴侣',
    hint: '钱、时间、通勤三件事怎么落到具体生活上',
    tone: '具体到每周几次晚饭、多久回一次家',
  },
];

const money = (x) => (Number.isFinite(x) ? `¥${Math.round(x).toLocaleString('en-US')}` : '—');
const h1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : '—');

function offerName(row) {
  const o = row?.offer || {};
  const city = row?.metrics?.city?.name || '';
  const parts = [o.company, o.role].filter(Boolean);
  if (parts.length) return parts.join(' · ');
  return city ? `${city}的这份` : '这份 Offer';
}

function weeklyFree(row) {
  const v = row?.metrics?.discretionary;
  return Number.isFinite(v) ? v : null;
}

/** 结构化摘要：所有受众版本共用的事实底稿。 */
export function audienceFacts(report) {
  const rows = report?.rows || [];
  const A = report?.A || rows[0] || null;
  const B = report?.B || rows[1] || null;
  if (!A || !B) return null;
  const eq = (() => {
    try {
      return equivalences(A, B, report.weights || A.weightNorm || {});
    } catch {
      return null;
    }
  })();
  return {
    winnerName: offerName(A),
    loserName: offerName(B),
    winnerScore: A.score,
    loserScore: B.score,
    gap: Number.isFinite(report.margin) ? report.margin : Math.abs((A.score || 0) - (B.score || 0)),
    isTie: Boolean(report.isTie),
    moneyGap: eq && Number.isFinite(eq.net) ? eq.net : null,
    rate: eq && Number.isFinite(eq.rate) ? eq.rate : null,
    saturated: Boolean(eq?.saturated),
    freeA: weeklyFree(A),
    freeB: weeklyFree(B),
    wins: (report.reasons || []).filter((r) => r.tone === 'pro'),
    loses: (report.reasons || []).filter((r) => r.tone === 'con'),
    warnings: report.warnings || [],
    counterfactual: report.counterfactual || null,
  };
}

/**
 * 某个受众版本的三句话 + 两条补充。
 * @returns {{audience:string, headline:string, points:Array<{tone:string,text:string}>, caveat:string}|null}
 */
export function audienceBrief(report, audienceId = 'self') {
  const f = audienceFacts(report);
  if (!f) return null;
  const audience = AUDIENCES.find((a) => a.id === audienceId) || AUDIENCES[0];
  const points = [];
  let headline = '';
  let caveat = '';

  const gapLine = f.isTie
    ? `两者几乎打平，只差 ${h1(f.gap)} 分`
    : `「${f.winnerName}」比「${f.loserName}」高 ${h1(f.gap)} 分`;

  if (audience.id === 'self') {
    headline = `${gapLine}。${f.loses.length ? '但真正要盯的是下面那条减分项。' : ''}`;
    for (const r of f.wins.slice(0, 2)) points.push({ tone: 'pro', text: r.text });
    for (const r of f.loses.slice(0, 2)) points.push({ tone: 'con', text: r.text });
    if (Number.isFinite(f.moneyGap) && f.moneyGap > 0) {
      points.push({
        tone: 'fact',
        text: `把分差折成钱：约 ${money(f.moneyGap)}/月（每 1 分 ≈ ${money(f.rate)}/月）。${f.saturated ? '注意这份已在收入曲线的高位，折算会偏乐观。' : ''}`,
      });
    }
    caveat = '分数只对"你填的这份数据 + 现在这组权重"负责。换一份数据，结论可以变——这正是它该被核对的地方。';
  }

  if (audience.id === 'parents') {
    headline = `${gapLine}。不是"更好的那个"，是"更划算的那个"。`;
    if (Number.isFinite(f.freeA) && Number.isFinite(f.freeB)) {
      const diff = Math.abs(f.freeA - f.freeB);
      points.push({
        tone: 'fact',
        text: `每周自己的时间：「${f.winnerName}」${h1(f.freeA)} 小时，「${f.loserName}」${h1(f.freeB)} 小时，差 ${h1(diff)} 小时。`,
      });
    }
    if (Number.isFinite(f.moneyGap) && f.moneyGap > 0) {
      points.push({
        tone: 'fact',
        text: `差距折成钱是 ${money(f.moneyGap)}/月；这个数字是"补齐它"的代价，不是凭空多出来的收入。`,
      });
    }
    for (const r of f.wins.slice(0, 1)) points.push({ tone: 'pro', text: r.text });
    for (const w of f.warnings.slice(0, 1)) points.push({ tone: 'warn', text: w.text });
    caveat = '这个比较不预测哪份"更有前途"，只把两份 Offer 写在纸面上的条件换算成同一把尺子。';
  }

  if (audience.id === 'partner') {
    headline = `${gapLine}。差别主要在${f.loses[0] ? '一条减分项' : '钱和时间'}上。`;
    if (Number.isFinite(f.freeA)) {
      const dinners = Math.round((f.freeA - f.freeB) / 3);
      points.push({
        tone: 'fact',
        text: `每周可支配时间差 ${h1(Math.abs(f.freeA - f.freeB))} 小时——按每次晚饭 3 小时算，差 ${Math.abs(dinners)} 个晚上。`,
      });
    }
    if (Number.isFinite(f.moneyGap) && f.moneyGap > 0) {
      points.push({
        tone: 'fact',
        text: `钱上的差是 ${money(f.moneyGap)}/月，够${f.moneyGap > 6000 ? '覆盖一份房租还有余' : '贴补不少日常开销'}。`,
      });
    }
    for (const r of f.loses.slice(0, 1)) points.push({ tone: 'con', text: r.text });
    caveat = '这些数字来自我填的 Offer 条件，通勤和加班如果谈得下来，结论会变。';
  }

  return { audience: audience.name, headline, points, caveat };
}

/** 谈薪时该要多少：优先用反事实算出来的那个数，其次用折算差额。 */
export function negotiationFacts(report) {
  const rows = report?.rows || [];
  const A = report?.A || rows[0] || null;
  const B = report?.B || rows[1] || null;
  if (!A || !B) return null;
  const cf = report.counterfactual;
  const winner = offerName(A);
  const loser = offerName(B);
  const loserBase = B?.metrics?.resolved?.base ?? null;

  /* 谈薪只谈「涨」。
     反事实给出的目标有时是"赢家降薪多少能打平"——那是复盘用的数字，
     拿去谈判会变成给自己减薪，所以只在「改变的是落后那一方、而且是往上调」时才采用。 */
  const round500 = (n) => Math.round(n / 500) * 500;
  const cfIsRaiseForLoser =
    cf && cf.varKey === 'baseMonthly' && Number.isFinite(cf.target) && String(cf.selfName || '') === String(loser);
  const cfRaiseRatio = cf && Number.isFinite(cf.cur) && cf.cur > 0 ? cf.target / cf.cur - 1 : 0;

  let target = null;
  let basis = '';
  if (cfIsRaiseForLoser && cfRaiseRatio > 0.01) {
    target = round500(cf.target);
    basis = `反事实算过：月薪从 ${money(cf.cur)} 提到 ${money(target)}（+${Math.round(cfRaiseRatio * 100)}%），两者的分数就打平了。`;
  } else if (Number.isFinite(loserBase)) {
    const eq = (() => {
      try {
        return equivalences(A, B, report.weights || A.weightNorm || {});
      } catch {
        return null;
      }
    })();
    const gap = Math.abs((A.score || 0) - (B.score || 0));
    if (eq && Number.isFinite(eq.net) && eq.net > 0) {
      target = round500(loserBase + eq.net);
      basis = `把这 ${h1(gap)} 分的差距折成钱，大约 ${money(eq.net)}/月。`;
    } else {
      target = round500(loserBase * 1.08);
      basis = `分差没有便宜到能精确折算，先按 +8% 试——这也是最常见的涨幅档位。`;
    }
  }

  /* 保底：任何情况下都不能把「目标」算成比现在更低。 */
  if (Number.isFinite(target) && Number.isFinite(loserBase)) {
    target = Math.max(target, round500(loserBase * 1.05));
  }

  if (report.isTie) {
    basis = `这两份在当前权重下几乎打平（差 ${h1(Math.abs((A.score || 0) - (B.score || 0)))} 分）。谈薪的杠杆不是补分差，而是你手上还有另一份 offer。${basis ? ' ' + basis : ''}`;
  }

  const asks = [];
  if (Number.isFinite(target)) {
    asks.push({ label: '月薪 base', value: money(target), why: basis });
  }
  const cfHours = cf && cf.varKey === 'overtimeHoursWeekly' ? cf : null;
  if (cfHours) {
    asks.push({
      label: '每周加班',
      value: `${Math.round(cfHours.target)} 小时以内`,
      why: '这一项不用加预算，只需要排班——通常比要钱容易谈成。',
    });
  }
  if (Number.isFinite(A?.metrics?.resolved?.leave)) {
    asks.push({
      label: '年假',
      value: `${A.metrics.resolved.leave} 天起`,
      why: '写进合同的年假比口头答应的"不忙就能休"值钱。',
    });
  }

  return {
    winner,
    loser,
    target,
    targetRaw: Number.isFinite(target) ? target : null,
    basis,
    asks,
    walkAway: Number.isFinite(target)
      ? `${money(target)} 是打平线，不是理想值。低于这条线，选另一份更划算——除非有不进模型的东西值得你让步。`
      : '',
  };
}

/** 没密钥时的邮件骨架：数字都算好了，只留语气给人调。 */
export function negotiationTemplate(report) {
  const f = negotiationFacts(report);
  if (!f) return '';
  const lines = [];
  lines.push(`主题：关于 ${f.winner} 的 offer 期望`);
  lines.push('');
  lines.push('您好，');
  lines.push('');
  lines.push(`感谢贵司的 offer，我对 ${f.winner} 这个岗位很有意愿，想就薪资细节沟通一下。`);
  if (Number.isFinite(f.target)) {
    lines.push('');
    lines.push(`我目前的期望是月薪 ${money(f.target)}。${f.basis}`);
  }
  if (f.asks.length > 1) {
    lines.push('');
    lines.push('如果预算上确实紧，也可以在这些方面协商：');
    for (const a of f.asks.slice(1)) lines.push(`· ${a.label}：${a.value}`);
  }
  lines.push('');
  lines.push('以上都是可以谈的，我更看重能不能把这个岗位做好。期待您的回复。');
  lines.push('');
  lines.push('此致');
  return lines.join('\n');
}
