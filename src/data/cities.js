/**
 * 城市基础数据（Demo 用的静态种子值）
 * ------------------------------------------------------------------
 * rentWhole / rentShare : 整租一居 / 合租单间的月租金（元）
 * living                : 除房租外的月度生活成本（餐饮、交通、日用，元）
 * amenity               : 城市宜居度 0-100（医疗、气候、便利度、文娱的合成值）
 * commute               : 平均单程通勤（分钟），用于缺失时的兜底
 * fund                  : 公积金个人缴存比例（各城市/单位不同，这里取常见值）
 * hukou                 : 落户难度 hard | medium | easy，只作为"模型外提示"展示，不参与打分
 * industry              : 目标行业在本地的人才需求密度 0-100
 *
 * 说明：这些数字是可被替换的配置项，不追求统计精确，追求"同尺度可比"。
 * 真实产品里应替换为城市统计局/招聘平台的可更新数据源。
 */
export const CITIES = [
  {
    id: 'beijing',
    name: '北京',
    short: '京',
    rentWhole: 6500,
    rentShare: 3200,
    living: 3500,
    amenity: 88,
    commute: 55,
    fund: 0.12,
    hukou: 'hard',
    hukouNote: '落户需指标，应届生难度最高',
    industry: { internet: 96, hardware: 80, biotech: 85, finance: 95, media: 90 },
  },
  {
    id: 'shanghai',
    name: '上海',
    short: '沪',
    rentWhole: 6200,
    rentShare: 3100,
    living: 3600,
    amenity: 90,
    commute: 50,
    fund: 0.07,
    hukou: 'hard',
    hukouNote: '应届落户看 72 分积分，需提前规划',
    industry: { internet: 88, hardware: 78, biotech: 90, finance: 96, media: 88 },
  },
  {
    id: 'shenzhen',
    name: '深圳',
    short: '深',
    rentWhole: 5800,
    rentShare: 2900,
    living: 3400,
    amenity: 85,
    commute: 42,
    fund: 0.05,
    hukou: 'easy',
    hukouNote: '应届落户相对宽松，部分区有租房补贴',
    industry: { internet: 92, hardware: 95, biotech: 70, finance: 78, media: 72 },
  },
  {
    id: 'guangzhou',
    name: '广州',
    short: '穗',
    rentWhole: 4200,
    rentShare: 2100,
    living: 3000,
    amenity: 86,
    commute: 45,
    fund: 0.08,
    hukou: 'easy',
    hukouNote: '落户宽松，生活成本在一线里最低',
    industry: { internet: 72, hardware: 70, biotech: 75, finance: 70, media: 80 },
  },
  {
    id: 'hangzhou',
    name: '杭州',
    short: '杭',
    rentWhole: 4500,
    rentShare: 2300,
    living: 3100,
    amenity: 84,
    commute: 40,
    fund: 0.12,
    hukou: 'easy',
    hukouNote: '应届落户宽松，市区有人才补贴',
    industry: { internet: 90, hardware: 72, biotech: 68, finance: 74, media: 78 },
  },
  {
    id: 'chengdu',
    name: '成都',
    short: '蓉',
    rentWhole: 2800,
    rentShare: 1500,
    living: 2600,
    amenity: 82,
    commute: 35,
    fund: 0.08,
    hukou: 'easy',
    hukouNote: '落户宽松，薪资水平整体偏低',
    industry: { internet: 70, hardware: 66, biotech: 72, finance: 66, media: 82 },
  },
  {
    id: 'wuhan',
    name: '武汉',
    short: '汉',
    rentWhole: 2600,
    rentShare: 1400,
    living: 2500,
    amenity: 78,
    commute: 38,
    fund: 0.08,
    hukou: 'easy',
    hukouNote: '落户宽松，高校资源密集',
    industry: { internet: 64, hardware: 74, biotech: 76, finance: 64, media: 66 },
  },
  {
    id: 'nanjing',
    name: '南京',
    short: '宁',
    rentWhole: 3200,
    rentShare: 1700,
    living: 2700,
    amenity: 80,
    commute: 36,
    fund: 0.08,
    hukou: 'easy',
    hukouNote: '落户宽松，体制内与制造业机会多',
    industry: { internet: 66, hardware: 76, biotech: 74, finance: 70, media: 68 },
  },
  {
    id: 'xian',
    name: '西安',
    short: '安',
    rentWhole: 2400,
    rentShare: 1300,
    living: 2300,
    amenity: 76,
    commute: 34,
    fund: 0.08,
    hukou: 'easy',
    hukouNote: '落户宽松，军工与航天制造强',
    industry: { internet: 60, hardware: 80, biotech: 70, finance: 58, media: 64 },
  },
  {
    id: 'suzhou',
    name: '苏州',
    short: '苏',
    rentWhole: 2900,
    rentShare: 1550,
    living: 2800,
    amenity: 79,
    commute: 33,
    fund: 0.08,
    hukou: 'easy',
    hukouNote: '落户宽松，外企制造与生物医药集群',
    industry: { internet: 58, hardware: 86, biotech: 78, finance: 64, media: 58 },
  },
];

export const INDUSTRIES = [
  { id: 'internet', name: '互联网 / 软件' },
  { id: 'hardware', name: '硬件 / 制造' },
  { id: 'biotech', name: '生物医药' },
  { id: 'finance', name: '金融' },
  { id: 'media', name: '文娱 / 内容' },
];

// 口径与日期：这几个数字是"量级参考"，不是统计产品。写清楚比写得准更重要。
const CITY_BASIS = '整租/合租挂牌价中位数（公开租房平台，取整到百位）';
for (const c of CITIES) {
  c.asOf = '2026-10';
  c.basis = CITY_BASIS;
  c.confidence = 'estimate';
}

export const CITY_MAP = Object.fromEntries(CITIES.map((c) => [c.id, c]));
export const INDUSTRY_MAP = Object.fromEntries(INDUSTRIES.map((i) => [i.id, i]));

export const getCity = (id) => CITY_MAP[id] || CITIES[0];
