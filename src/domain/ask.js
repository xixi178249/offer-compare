/**
 * A · 给 HR / 未来主管的问题清单
 *
 * 纯函数，不联网。思路：模型已经知道自己哪里是"猜的"——每个子指标都带
 * status（known / default / missing），缺的地方就是该问的地方。
 * 所以问题清单不需要模型生成，它可以被推导出来；模型只负责把推导结果写成话术。
 *
 * 每条问题都带 why（为什么问这条，引用真实数字）和 to（该问谁）。
 * 这样即使用户把话术删光，也还剩下一个能照着问的清单。
 *
 * 另一种"猜"的来源：新建 Offer 的表单会预填一批默认值（13 薪、每周 8 小时加班、
 * 8 天年假、平台层级 3、岗位匹配 60…）。这些值在数据里算"已知"，但其实是我们的默认值。
 * 所以这里额外比对 EMPTY_OFFER：值还等于预设默认值的字段，也要进问题清单。
 */
import { EMPTY_OFFER } from './offers.js';

const WT = { p1: 1, p2: 2, p3: 3 };

function subsOf(row) {
  if (!row || !row.dims) return [];
  return Object.values(row.dims).flatMap((d) => d.subs || []);
}

function subOf(row, key) {
  return subsOf(row).find((s) => s.key === key) || null;
}

function fieldStatus(metrics, key) {
  return metrics?.statuses?.[key] || metrics?.resolved?.status?.[key] || 'unknown';
}

/** 这个字段的值还是表单预填的默认值吗？（默认值在数据里算 known，但对我们来说仍然是猜的） */
function atDefault(row, key) {
  const offer = row?.offer;
  if (!offer || !(key in EMPTY_OFFER)) return false;
  return offer[key] === EMPTY_OFFER[key];
}

function money(x) {
  if (x == null || !Number.isFinite(x)) return '—';
  return `¥${Math.round(x).toLocaleString('en-US')}`;
}

export const TOPICS = {
  money: { id: 'money', name: '钱', dim: 'income' },
  time: { id: 'time', name: '时间', dim: 'time' },
  living: { id: 'living', name: '住与通勤', dim: 'living' },
  growth: { id: 'growth', name: '成长', dim: 'growth' },
  stability: { id: 'stability', name: '稳定性', dim: 'stability' },
  process: { id: 'process', name: '流程与条款', dim: null },
};

/**
 * 用一份已评分的 Offer 推出问题清单。
 * @param {object} row scoreOffer 的结果（含 dims / metrics / level / coverage）
 * @param {object} [ctx] { counterfactual, hukouNote, isPartial }
 * @returns {Array<{id,topic,to,priority,question,why}>}
 */
export function buildQuestions(row, ctx = {}) {
  const items = [];
  const m = row?.metrics || null;
  const push = (id, topic, to, priority, question, why) => {
    items.push({ id, topic, to, priority: WT[priority] || 2, question, why: why || '' });
  };

  if (!m) return items;

  // —— 收入结构：最容易被"总包"糊弄的地方
  if (row.comparable === false || m.resolved?.base == null) {
    push(
      'base',
      'money',
      'hr',
      'p1',
      '这个岗位的月 base 是多少？发几个月？',
      '没有月薪，整份 Offer 进不了比较——月薪是模型的锚点，缺了不猜。',
    );
  } else {
    const months = fieldStatus(m, 'monthsPerYear');
    if (months !== 'known' || atDefault(row, 'monthsPerYear')) {
      push(
        'months',
        'money',
        'hr',
        'p1',
        `月薪发 ${m.resolved?.months ?? 13} 个月是默认按 13 薪算的，实际是几个月？`,
        `发薪月数直接乘在 base 上：从 13 薪变成 12 薪，年包少 ${money((m.resolved?.base || 0) * 1)}，收入维度会明显掉分。`,
      );
    }
    const bonus = fieldStatus(m, 'bonusAnnual');
    if (bonus !== 'known' || atDefault(row, 'bonusAnnual')) {
      push(
        'bonus',
        'money',
        'hr',
        'p1',
        '年终奖是写进合同的固定金额，还是按绩效浮动？去年实际发了多少？',
        '年终奖现在按 0 算。它是"承诺"还是"可能"，决定了这份年包该不该当真。',
      );
    }
    const subsidy = fieldStatus(m, 'subsidyMonthly');
    if (subsidy !== 'known' || atDefault(row, 'subsidyMonthly')) {
      push(
        'subsidy',
        'money',
        'hr',
        'p2',
        '有餐补、交通补、租房补、通讯补吗？合计每月多少？',
        '补贴按月发、不计入社保基数，它比同等金额的 base 更"到手"。',
      );
    }
  }

  // —— 时间：加班这一项占时间维度 28%
  const ot = subOf(row, 'overtime');
  if (!ot || ot.status !== 'known' || atDefault(row, 'overtimeHoursWeekly')) {
    push(
      'overtime',
      'time',
      'manager',
      'p1',
      '团队平时几点下班？上周最晚一次是几点？周末要值班或 on-call 吗？',
      `每周加班按 ${m.resolved?.overtime ?? 8} 小时默认值算的，它占时间维度的 28%。这一项问错，整块时间分就错了。`,
    );
  }
  const leave = subOf(row, 'leave');
  if (!leave || leave.status !== 'known' || atDefault(row, 'annualLeaveDays')) {
    push(
      'leave',
      'time',
      'hr',
      'p2',
      '年假除了法定部分有补充年假吗？能连着休吗？',
      `年假按 ${m.resolved?.leave ?? 8} 天估的，占时间维度 22%。能不能连休，决定这 8 天到底值不值钱。`,
    );
  }
  if (fieldStatus(m, 'weekendDuty') !== 'known' && m.resolved?.weekendDuty) {
    push(
      'duty',
      'time',
      'manager',
      'p2',
      '周末值班怎么轮？有调休或补贴吗？',
      '周末值班每周要额外扣 6 小时可支配时间。',
    );
  }

  // —— 住与通勤
  const rent = subOf(row, 'rentRatio');
  if (!rent || rent.status !== 'known') {
    push(
      'rent',
      'living',
      'hr',
      'p1',
      '有宿舍、人才公寓或租房补贴吗？办公地点在哪个园区？',
      '房租现在是按城市中位数估的，占居住维度 35%。公司给不给住，比多给 1000 块工资更值钱。',
    );
  }
  const commute = subOf(row, 'commute');
  if (!commute || commute.status !== 'known') {
    push(
      'commute',
      'living',
      'manager',
      'p2',
      '办公地点是固定的吗？会不会换园区或长期驻场？单程通勤大概多久？',
      `通勤按 ${m.resolved?.commute ?? 0} 分钟估的；每周来回十趟，单程多 20 分钟就是每周多花 3 小时。`,
    );
  }

  // —— 成长：三项主观字段
  const tier = subOf(row, 'tier');
  if (!tier || tier.status !== 'known' || atDefault(row, 'companyTier')) {
    push(
      'tier',
      'growth',
      'manager',
      'p2',
      '这个岗位汇报给谁？团队多少人？这个业务线在公司里是主力还是边缘？',
      '平台层级现在按"中厂"默认值算的，占成长维度 24%。',
    );
  }
  const team = subOf(row, 'team');
  if (!team || team.status !== 'known' || atDefault(row, 'teamQuality')) {
    push(
      'team',
      'growth',
      'manager',
      'p3',
      '团队近一年有人走吗？为什么走？带我的人是专职带还是兼着带？',
      '团队氛围现在按默认值算的，占成长维度 22%；这条只有面到人才能问出来。',
    );
  }
  push(
    'role',
    'growth',
    'manager',
    'p2',
    '入职前三个月具体交付什么？试用期考核标准写在哪？',
    '岗位匹配度是我自己估的（占成长 32%）。把它换成"三个月要交付的东西"，才知道估得准不准。',
  );

  // —— 稳定性（第 5 维）
  const employment = fieldStatus(m, 'employment');
  if (employment !== 'known') {
    push(
      'contract',
      'stability',
      'hr',
      'p1',
      '这个岗位是编制内、正式合同，还是外包 / 劳务派遣？劳动合同跟哪家公司签？',
      '用工性质决定稳定性维度最大的一项（34%）。同样的岗位，编制和派遣是两回事。',
    );
  }
  const employer = fieldStatus(m, 'employerType');
  if (employer !== 'known') {
    push(
      'employer',
      'stability',
      'hr',
      'p2',
      '单位是什么性质？央企 / 地方国企 / 事业单位 / 民企？上级单位是谁？',
      '单位性质占稳定性 26%，它决定"单位会不会突然不存在"。',
    );
  }
  const hukou = ctx.hukouNote;
  if (hukou && hukou.level === 'hard') {
    push(
      'hukou',
      'stability',
      'hr',
      'p2',
      '今年的落户名额还有吗？排队大概多久？集体户口还是落到人才中心？',
      hukou.text || '这座城市落户是硬的，编制和名额经常绑在一起。',
    );
  }

  // —— 反事实指向的那一项，就是真正该谈的东西
  const cf = ctx.counterfactual;
  if (cf && cf.varKey === 'baseMonthly' && Number.isFinite(cf.target)) {
    push(
      'ask-base',
      'money',
      'hr',
      'p1',
      `base 能不能提到 ${money(Math.round(cf.target / 500) * 500)}？`,
      `算过了：到 ${money(Math.round(cf.target / 500) * 500)} 两者就打平；再往上才真正领先。所以这是最低要价，不是漫天要价。`,
    );
  } else if (cf && cf.varKey === 'overtimeHoursWeekly') {
    push(
      'ask-hours',
      'time',
      'manager',
      'p1',
      `每周加班能不能压到 ${Math.round(cf.target)} 小时以内？`,
      `算过了：加班压到 ${Math.round(cf.target)} 小时/周，两者就打平。这条比要钱更容易谈成。`,
    );
  } else if (cf && cf.varKey === 'commuteMinutes') {
    push(
      'ask-commute',
      'living',
      'manager',
      'p2',
      `有没有可能把工位安排到离我近的办公点？单程 ${Math.round(cf.target)} 分钟以内就能打平。`,
      '通勤是唯一"不花钱就能谈"的变量：换个工位、换个班车线路都算。',
    );
  }

  // —— 恒定要问的条款
  push(
    'written',
    'process',
    'hr',
    'p1',
    'offer 里写不写清楚 base、奖金规则、股票归属和试用期工资比例？试用期多久？',
    '口头承诺不算数。这一条问完，前面所有数字才有意义。',
  );

  items.sort((a, b) => a.priority - b.priority);
  const seen = new Set();
  return items.filter((it) => (seen.has(it.id) ? false : seen.add(it.id)));
}

const TO_LABEL = { hr: 'HR', manager: '未来主管', self: '自己查' };

/** 把问题清单排成可以直接照着问的文本（没密钥时的兜底话术）。 */
export function questionsTemplate(items) {
  const groups = new Map();
  for (const it of items) {
    if (!groups.has(it.to)) groups.set(it.to, []);
    groups.get(it.to).push(it);
  }
  const order = ['hr', 'manager', 'self'];
  const blocks = [];
  for (const to of order) {
    const list = groups.get(to);
    if (!list || !list.length) continue;
    blocks.push(`【问${TO_LABEL[to]}】`);
    list.forEach((it, i) => {
      blocks.push(`${i + 1}. ${it.question}`);
    });
    blocks.push('');
  }
  return blocks.join('\n').trim();
}

/** 问题清单的统计，界面上显示"其中 N 条是必须先问的"。 */
export function summarizeQuestions(items) {
  const p1 = items.filter((i) => i.priority === 1).length;
  const byTopic = {};
  for (const it of items) byTopic[it.topic] = (byTopic[it.topic] || 0) + 1;
  return { total: items.length, p1, byTopic };
}
