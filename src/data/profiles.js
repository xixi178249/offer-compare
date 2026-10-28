/**
 * 校准用的"画像"：只给五个维度的分数，不给公司名。
 * 这样每一轮都是纯粹的取舍题（钱 vs 时间），不会被"大厂光环"干扰。
 *
 * 设计原则（很重要，直接影响能不能反推出权重）：
 *   1) 每一轮只让两个维度拉开 40 分以上的差距，其余维度基本打平（±4），
 *      这样每轮只提供一条干净的信息："这两个维度你更在乎哪个"。
 *   2) 两两组合尽量铺开，另加两轮"钱 vs 稳"与"稳 vs 时间"——1.8.0 加了
 *      稳定性维度之后，最常见的真实纠结就是这两组（体制内 vs 大厂）。
 *   3) 最后两轮是复测：同一对画像左右互换后再问一次，用来检测一致性与位置偏好。
 */

export const PROFILE_PAIRS = [
  {
    id: 'income-time',
    probe: '收入 vs 时间',
    a: { income: 88, time: 32, living: 71, growth: 62, stability: 58 },
    b: { income: 48, time: 88, living: 69, growth: 60, stability: 58 },
  },
  {
    id: 'income-living',
    probe: '收入 vs 居住',
    a: { income: 92, time: 52, living: 41, growth: 66, stability: 56 },
    b: { income: 51, time: 54, living: 92, growth: 64, stability: 56 },
  },
  {
    id: 'income-growth',
    probe: '收入 vs 成长',
    a: { income: 86, time: 46, living: 64, growth: 39, stability: 60 },
    b: { income: 45, time: 44, living: 66, growth: 88, stability: 60 },
  },
  {
    id: 'time-living',
    probe: '时间 vs 居住',
    a: { income: 62, time: 90, living: 43, growth: 58, stability: 57 },
    b: { income: 60, time: 41, living: 91, growth: 56, stability: 57 },
  },
  {
    id: 'time-growth',
    probe: '时间 vs 成长',
    a: { income: 56, time: 88, living: 62, growth: 38, stability: 59 },
    b: { income: 58, time: 39, living: 60, growth: 90, stability: 59 },
  },
  {
    id: 'living-growth',
    probe: '居住 vs 成长',
    a: { income: 66, time: 54, living: 90, growth: 40, stability: 58 },
    b: { income: 64, time: 56, living: 42, growth: 92, stability: 58 },
  },
  {
    /* 体制内 vs 大厂：钱和稳不能兼得的那道题 */
    id: 'income-stability',
    probe: '收入 vs 稳定',
    a: { income: 90, time: 48, living: 62, growth: 60, stability: 30 },
    b: { income: 52, time: 52, living: 64, growth: 58, stability: 94 },
  },
  {
    /* 钱少但稳、时间多 vs 钱多但累、不稳 */
    id: 'money-vs-life',
    probe: '综合取舍',
    a: { income: 94, time: 22, living: 56, growth: 50, stability: 34 },
    b: { income: 54, time: 78, living: 84, growth: 62, stability: 86 },
  },
  {
    /* 稳定 vs 居住：体制内小城 vs 大城市租房 */
    id: 'stability-living',
    probe: '稳定 vs 居住',
    a: { income: 62, time: 56, living: 88, growth: 58, stability: 32 },
    b: { income: 60, time: 54, living: 44, growth: 60, stability: 90 },
  },
  {
    /* 成长 vs 稳定：大厂核心岗 vs 铁饭碗 */
    id: 'growth-stability',
    probe: '成长 vs 稳定',
    a: { income: 64, time: 52, living: 60, growth: 92, stability: 34 },
    b: { income: 62, time: 54, living: 62, growth: 50, stability: 92 },
  },
  {
    /* 时间 vs 稳定：955 但没编制 vs 编制但要值班 */
    id: 'time-stability',
    probe: '时间 vs 稳定',
    a: { income: 60, time: 90, living: 62, growth: 58, stability: 36 },
    b: { income: 62, time: 46, living: 60, growth: 60, stability: 88 },
  },
  {
    /* 同一个对比，换个幅度再问一次：给拟合多一点信息量 */
    id: 'income-time-2',
    probe: '收入 vs 时间（幅度小一点）',
    a: { income: 72, time: 62, living: 64, growth: 58, stability: 56 },
    b: { income: 60, time: 84, living: 62, growth: 60, stability: 58 },
  },
  {
    id: 'living-stability-2',
    probe: '居住 vs 稳定（幅度小一点）',
    a: { income: 62, time: 56, living: 82, growth: 60, stability: 62 },
    b: { income: 60, time: 54, living: 52, growth: 58, stability: 84 },
  },
  {
    /* 三方权衡：钱多但都累，钱少但都稳 */
    id: 'money-vs-rest-2',
    probe: '综合取舍（幅度小一点）',
    a: { income: 84, time: 38, living: 46, growth: 78, stability: 30 },
    b: { income: 62, time: 66, living: 70, growth: 60, stability: 76 },
  },
  /* 复测：同一对画像左右互换 */
  {
    id: 'income-time',
    probe: '收入 vs 时间（复测）',
    repeat: true,
    a: { income: 48, time: 88, living: 69, growth: 60, stability: 58 },
    b: { income: 88, time: 32, living: 71, growth: 62, stability: 58 },
  },
  {
    id: 'income-growth',
    probe: '收入 vs 成长（复测）',
    repeat: true,
    a: { income: 45, time: 44, living: 66, growth: 88, stability: 60 },
    b: { income: 86, time: 46, living: 64, growth: 39, stability: 60 },
  },
];

/**
 * 题库版本。题目一改，之前拟合出来的权重就不能再用了（题不一样，参数不可比），
 * 所以存进 localStorage 时带上版本号，版本对不上就把选择记录清掉并提示重测。
 */
export const PROFILE_VERSION = 3;

/** 一句话画像，帮用户快速抓到这一边"是什么味道" */
export const FLAVOR_HIGH = {
  income: '钱多',
  time: '时间多',
  living: '住得好',
  growth: '成长快',
  stability: '很稳',
};
export const FLAVOR_LOW = {
  income: '钱少',
  time: '没时间',
  living: '住得将就',
  growth: '成长慢',
  stability: '不稳',
};

export function profileFlavor(profile) {
  const entries = Object.entries(profile).sort((x, y) => y[1] - x[1]);
  const top = entries[0][0];
  const bottom = entries[entries.length - 1][0];
  return `${FLAVOR_HIGH[top]} · ${FLAVOR_LOW[bottom]}`;
}
