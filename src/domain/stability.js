/**
 * 第 5 维 · 稳定性
 *
 * 这一维只回答一个问题：这份工作"明年还在"的概率，以及万一不在的时候有多疼。
 * 四个子指标都能追溯到用户填的东西或公开名录，没有一项来自"感觉"：
 *
 *   用工保障 .34  编制 / 正式 / 固定期限 / 试用 / 派遣   ← 用户选
 *   单位性质 .26  机关、事业、央企、国企、外企、民企、创业、外包 ← 用户选（可按公司名匹配名录）
 *   收入结构 .22  固定部分占年包多少（base×月数 ÷ 年包）  ← 从已有数字算
 *   落户与身份 .18 城市落户难度，体制内单位再加一点      ← 城市底表
 *
 * 为什么不做"公司稳定性打分"：那需要逐家核实经营状况，纯前端做不到，模型会编。
 * 所以这里宁可只给"单位性质"这一层粗粒度判断，并把公开事实写成可以点开出处的小卡片。
 */
import { EMPLOYER_MAP, EMPLOYMENT_MAP, matchEmployer } from '../data/employers.js';

export const STABILITY_SUBS = [
  { key: 'contract', label: '用工保障', weight: 0.34 },
  { key: 'employer', label: '单位性质', weight: 0.26 },
  { key: 'fixedPay', label: '收入结构', weight: 0.22 },
  { key: 'hukou', label: '落户与身份', weight: 0.18 },
];

function lerp(x, points) {
  if (!Number.isFinite(x)) return 50;
  if (x <= points[0][0]) return points[0][1];
  const last = points[points.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < points.length; i += 1) {
    const [x1, y1] = points[i];
    if (x <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return last[1];
}

const FIXED_RATIO_CURVE = [
  [0.5, 25],
  [0.6, 40],
  [0.7, 55],
  [0.8, 70],
  [0.9, 84],
  [1, 95],
];

const HUKOU_SCORE = { easy: 88, medium: 68, hard: 42, unknown: 70 };

const money = (x) => (Number.isFinite(x) ? `¥${Math.round(x).toLocaleString('en-US')}` : '—');

/**
 * 算出稳定性维度的四个子指标。
 * @param {object} resolved resolveOffer 的结果
 * @returns {Array<{key,dim,label,weight,unit,value,display,score,status,note}>}
 */
export function stabilitySubs(resolved) {
  const out = [];
  if (!resolved) return out;

  // 1) 用工保障
  const emp = EMPLOYMENT_MAP[resolved.employment] || null;
  {
    const known = Boolean(emp) && resolved.status?.employment === 'known';
    out.push({
      key: 'contract',
      dim: 'stability',
      label: '用工保障',
      weight: 0.34,
      unit: '分',
      value: emp ? emp.score : null,
      display: emp ? emp.short : '未填',
      score: emp ? emp.score : 45,
      status: known ? 'known' : 'default',
      note: emp ? emp.note : '没选用工性质，按"固定期限合同"估的（45 分）',
    });
  }

  // 2) 单位性质
  const org = EMPLOYER_MAP[resolved.employerType] || null;
  {
    const known = Boolean(org) && resolved.status?.employerType === 'known';
    const matched = matchEmployer(resolved.company || '');
    out.push({
      key: 'employer',
      dim: 'stability',
      label: '单位性质',
      weight: 0.26,
      unit: '分',
      value: org ? org.score : null,
      display: org ? org.short : '未填',
      score: org ? org.score : 55,
      status: known ? 'known' : 'default',
      note: org
        ? org.note
        : matched
          ? `没选单位性质；按公司名看像「${EMPLOYER_MAP[matched.typeId]?.name || matched.typeId}」（${matched.evidence}）`
          : '没选单位性质，按民企估的（58 分左右）',
    });
  }

  // 3) 收入结构：固定部分 / 年包
  {
    const base = resolved.base;
    const months = resolved.months ?? 12;
    const fixed = Number.isFinite(base) ? base * months : null;
    const gross = Number.isFinite(fixed) ? fixed + (resolved.bonus || 0) + (resolved.subsidy || 0) * 12 : null;
    const ratio = gross && gross > 0 ? Math.min(1, fixed / gross) : null;
    /* 没有月薪就真的算不出占比：给 null，让维度覆盖率自己去降，而不是编一个 50 */
    const score = ratio == null ? null : Math.round(lerp(ratio, FIXED_RATIO_CURVE));
    out.push({
      key: 'fixedPay',
      dim: 'stability',
      label: '收入结构',
      weight: 0.22,
      unit: '%',
      value: ratio == null ? null : Math.round(ratio * 100),
      display: ratio == null ? '—' : `${Math.round(ratio * 100)}% 固定`,
      score,
      status: ratio == null ? 'missing' : 'known',
      note:
        ratio == null
          ? '没有月薪，算不出固定部分占比'
          : `固定 ${money(fixed)} / 年包 ${money(gross)}；固定的部分越大，裁员或降薪时越不慌`,
    });
  }

  // 4) 落户与身份
  {
    const level = resolved.city?.hukou || 'unknown';
    let score = HUKOU_SCORE[level] ?? HUKOU_SCORE.unknown;
    const orgId = resolved.employerType;
    const bonus = ['gov', 'public', 'soe-central', 'soe-local'].includes(orgId) ? 8 : 0;
    score = Math.min(100, score + bonus);
    out.push({
      key: 'hukou',
      dim: 'stability',
      label: '落户与身份',
      weight: 0.18,
      unit: '分',
      value: score,
      display: `${resolved.city?.short || resolved.city?.name || '—'} · ${level === 'easy' ? '好落' : level === 'hard' ? '难落' : '一般'}`,
      score,
      status: 'known',
      note: bonus ? '体制内 / 国企单位通常更容易拿到集体户口和名额' : '落户难度来自城市底表',
    });
  }

  return out;
}

/** 给界面用的一句话判断。 */
export function stabilityLabel(score) {
  if (!Number.isFinite(score)) return '未知';
  if (score >= 85) return '很稳';
  if (score >= 70) return '比较稳';
  if (score >= 55) return '一般';
  if (score >= 40) return '偏不稳';
  return '不稳';
}
