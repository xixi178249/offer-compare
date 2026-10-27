/**
 * 校准用的"画像"：只给四个维度的分数，不给公司名。
 * 这样每一轮都是纯粹的取舍题（钱 vs 时间），不会被"大厂光环"干扰。
 *
 * 设计原则（很重要，直接影响能不能反推出权重）：
 *   1) 每一轮只让两个维度拉开 40 分以上的差距，另外两个维度基本打平（±3），
 *      这样每轮只提供一条干净的信息："这两个维度你更在乎哪个"。
 *   2) 四个两两组合各出现一次，再加两轮三方权衡，覆盖均匀。
 *   3) 最后两轮是复测：同一对画像左右互换后再问一次，用来检测一致性与位置偏好。
 */

export const PROFILE_PAIRS = [
  {
    id: 'income-time',
    probe: '收入 vs 时间',
    a: { income: 88, time: 32, living: 71, growth: 62 },
    b: { income: 48, time: 88, living: 69, growth: 60 },
  },
  {
    id: 'income-living',
    probe: '收入 vs 居住',
    a: { income: 92, time: 52, living: 41, growth: 66 },
    b: { income: 51, time: 54, living: 92, growth: 64 },
  },
  {
    id: 'income-growth',
    probe: '收入 vs 成长',
    a: { income: 86, time: 46, living: 64, growth: 39 },
    b: { income: 45, time: 44, living: 66, growth: 88 },
  },
  {
    id: 'time-living',
    probe: '时间 vs 居住',
    a: { income: 62, time: 90, living: 43, growth: 58 },
    b: { income: 60, time: 41, living: 91, growth: 56 },
  },
  {
    id: 'time-growth',
    probe: '时间 vs 成长',
    a: { income: 56, time: 88, living: 62, growth: 38 },
    b: { income: 58, time: 39, living: 60, growth: 90 },
  },
  {
    id: 'living-growth',
    probe: '居住 vs 成长',
    a: { income: 66, time: 54, living: 90, growth: 40 },
    b: { income: 64, time: 56, living: 42, growth: 92 },
  },
  {
    id: 'money-vs-life',
    probe: '综合取舍',
    a: { income: 94, time: 22, living: 56, growth: 50 },
    b: { income: 54, time: 78, living: 84, growth: 62 },
  },
  {
    id: 'balanced-vs-spiky',
    probe: '全能 vs 偏科',
    a: { income: 72, time: 64, living: 76, growth: 86 },
    b: { income: 88, time: 44, living: 56, growth: 58 },
  },
  /* 复测：同一对画像左右互换 */
  {
    id: 'income-time',
    probe: '收入 vs 时间（复测）',
    repeat: true,
    a: { income: 48, time: 88, living: 69, growth: 60 },
    b: { income: 88, time: 32, living: 71, growth: 62 },
  },
  {
    id: 'income-growth',
    probe: '收入 vs 成长（复测）',
    repeat: true,
    a: { income: 45, time: 44, living: 66, growth: 88 },
    b: { income: 86, time: 46, living: 64, growth: 39 },
  },
];

/** 一句话画像，帮用户快速抓到这一边"是什么味道" */
export const FLAVOR_HIGH = { income: '钱多', time: '时间多', living: '住得好', growth: '成长快' };
export const FLAVOR_LOW = { income: '钱少', time: '没时间', living: '住得将就', growth: '成长慢' };

export function profileFlavor(profile) {
  const entries = Object.entries(profile).sort((x, y) => y[1] - x[1]);
  const top = entries[0][0];
  const bottom = entries[entries.length - 1][0];
  return `${FLAVOR_HIGH[top]} · ${FLAVOR_LOW[bottom]}`;
}
