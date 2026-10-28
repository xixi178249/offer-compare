/**
 * 导出 / 导入。
 *
 * 为什么要这个：
 *   1. 数据只在 localStorage 里，换个浏览器、清一次缓存就没了；
 *   2. 找人实测时，被试点一下"导出"，把一段文字发回来，比截图好整理一万倍。
 *
 * 这里保持纯函数：不碰 DOM、不读 localStorage，方便直接在 node 里测。
 */

const APP = 'offer-compare';
export const EXPORT_FORMAT = 1;

const OFFER_KEYS = [
  'cityId',
  'company',
  'role',
  'baseMonthly',
  'monthsPerYear',
  'bonusAnnual',
  'subsidyMonthly',
  'rentMode',
  'rentMonthly',
  'livingMonthly',
  'commuteMinutes',
  'areaM2',
  'workStart',
  'workEnd',
  'workDays',
  'overtimeHoursWeekly',
  'annualLeaveDays',
  'weekendDuty',
  'companyTier',
  'roleFit',
  'teamQuality',
  'targetIndustry',
  'employerType',
  'employment',
];

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function pickOffer(offer) {
  const out = { id: offer.id };
  for (const key of OFFER_KEYS) {
    const v = offer[key];
    out[key] = typeof v === 'number' ? num(v) : v === undefined ? null : v;
  }
  out.fieldSource = offer.fieldSource && typeof offer.fieldSource === 'object' ? { ...offer.fieldSource } : {};
  return out;
}

/**
 * state → 可粘贴的导出对象。
 * `result` 是可选的（有就一起带上，方便回看当时的排名；不影响导入）。
 */
export function buildExport(state, result = null, version = '') {
  if (!state || !Array.isArray(state.offers)) throw new Error('没有可导出的数据');
  return {
    app: APP,
    format: EXPORT_FORMAT,
    version: version || '',
    exportedAt: new Date().toISOString(),
    offers: state.offers.map(pickOffer),
    weights: {
      self: { ...(state.selfWeights || {}) },
      fitted: state.fittedWeights ? { ...state.fittedWeights } : null,
      source: state.weightSource === 'fitted' ? 'fitted' : 'self',
    },
    elicit: {
      choices: Array.isArray(state.elicit?.choices) ? state.elicit.choices.map((c) => ({ ...c })) : [],
      done: Boolean(state.elicit?.done),
      accuracy: num(state.elicit?.accuracy),
      consistency: num(state.elicit?.consistency),
      samples: num(state.elicit?.samples),
    },
    result: result
      ? {
          rows: (result.rows || []).map((r) => ({
            name: r.offer?.company || r.offer?.role || '未命名',
            cityId: r.offer?.cityId || null,
            score: num(r.score),
            coverage: num(r.coverage),
            level: r.level?.code || null,
            dims: Object.fromEntries(Object.entries(r.dims || {}).map(([k, d]) => [k, num(d?.score)])),
          })),
          margin: num(result.margin),
          isTie: Boolean(result.isTie),
        }
      : null,
  };
}

/** 导出成一段文本（直接下载 .json 也行，微信里发文字更省事） */
export function exportToText(state, result, version) {
  return JSON.stringify(buildExport(state, result, version), null, 2);
}

/* ------------------------------ 只读分享链接 ------------------------------ */

const LINK_PREFIX = 'v1.';

/** 字符串 → base64url（不用 btoa 直接喂中文：先过 UTF-8 字节） */
function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const bin = atob(b64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * 把当前的表和权重编进链接。
 * 只带"能重现结论"的东西：Offer 字段 + 两套权重。不带排名结果——
 * 排名要用对方的浏览器重算一遍，结论才对得上（也顺带说明它不是截图）。
 */
export function encodeShare(state, version = '') {
  const payload = buildExport(state, null, version);
  return LINK_PREFIX + toBase64Url(JSON.stringify(payload));
}

/** 解码分享串；返回和 parseImport 一样的 { ok, data? , error? } */
export function decodeShare(token) {
  if (typeof token !== 'string' || !token) return { ok: false, error: '链接里没有内容' };
  const body = token.startsWith(LINK_PREFIX) ? token.slice(LINK_PREFIX.length) : token;
  let text;
  try {
    text = fromBase64Url(body);
  } catch {
    return { ok: false, error: '这段分享串读不出来，可能被聊天软件截断过' };
  }
  if (text.length > 20000) return { ok: false, error: '分享串太长了，可能不是本工具生成的' };
  return parseImport(text);
}

export function shareLink(state, version = '') {
  const base = typeof location === 'undefined' ? '' : `${location.origin}${location.pathname}`;
  return `${base}#r=${encodeShare(state, version)}`;
}

/**
 * 段落 → state 补丁。宽容一点：允许整段 JSON，也允许前后带几句解释文字。
 * 返回 { ok, data?, error? }，不抛异常（导入失败不该让页面崩）。
 */
export function parseImport(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: '还没有内容' };
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return { ok: false, error: '没找到 JSON 对象' };
  let data;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch (err) {
    return { ok: false, error: `这段不是合法 JSON：${err.message}` };
  }
  if (!data || typeof data !== 'object') return { ok: false, error: '内容不是一个对象' };
  if (data.app && data.app !== APP) return { ok: false, error: `这是「${data.app}」的数据，不是本工具的` };
  if (!Array.isArray(data.offers) || data.offers.length === 0) return { ok: false, error: '里面没有 offers' };

  const offers = data.offers
    .filter((o) => o && typeof o === 'object')
    .slice(0, 4)
    .map((o) => {
      const copy = {};
      for (const key of OFFER_KEYS) if (key in o) copy[key] = o[key];
      if (o.id) copy.id = String(o.id);
      if (o.fieldSource && typeof o.fieldSource === 'object') copy.fieldSource = { ...o.fieldSource };
      return copy;
    });
  if (offers.length < 2) return { ok: false, error: '至少要两个 offer 才能比较' };

  const weights = data.weights || {};
  const self = weights.self && typeof weights.self === 'object' ? { ...weights.self } : null;
  const fitted = weights.fitted && typeof weights.fitted === 'object' ? { ...weights.fitted } : null;

  return {
    ok: true,
    data: {
      offers,
      selfWeights: self,
      fittedWeights: fitted,
      weightSource: weights.source === 'fitted' && fitted ? 'fitted' : 'self',
      elicit: data.elicit && typeof data.elicit === 'object' ? data.elicit : null,
      exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : null,
      version: typeof data.version === 'string' ? data.version : '',
    },
  };
}

/** 浏览器里下载成文件 */
export function downloadText(text, filename) {
  if (typeof document === 'undefined') return false;
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

export function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}
