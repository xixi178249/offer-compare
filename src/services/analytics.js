/**
 * 访问统计：默认关着，一行配置才打开。
 *
 * 为什么默认关：这是纯前端、无后台的工具，任何人拿到链接就能用。
 * 默认往第三方发请求属于"替用户做主"，所以这里做成显式开关：
 * 在 CONFIG 里填上 provider 和站点 id，才会注入脚本；否则 track() 什么都不做。
 *
 * 支持两种常见方案（都不需要自己写后端）：
 *   - plausible: https://plausible.io/js/script.js
 *   - umami:     https://<你的域名>/script.js
 *
 * 只记录"哪一步发生了"，不记录任何输入内容（薪资、公司名一律不发）。
 */

export const CONFIG = {
  provider: '', // '' | 'plausible' | 'umami'
  id: '', // 站点域名（plausible）或 website id（umami）
  src: '', // umami 自托管时填 script 地址
};

const queue = [];
let loaded = false;

function scriptSrc() {
  if (!CONFIG.provider || !CONFIG.id) return '';
  if (CONFIG.src) return CONFIG.src;
  if (CONFIG.provider === 'plausible') return 'https://plausible.io/js/script.js';
  return '';
}

export function initAnalytics() {
  if (typeof document === 'undefined') return false;
  const src = scriptSrc();
  if (!src) return false;
  const el = document.createElement('script');
  el.defer = true;
  el.src = src;
  el.dataset.domain = CONFIG.id;
  if (CONFIG.provider === 'umami') el.dataset.websiteId = CONFIG.id;
  document.head.append(el);
  loaded = true;
  for (const [name, props] of queue.splice(0)) send(name, props);
  return true;
}

function send(name, props) {
  const w = typeof window !== 'undefined' ? window : null;
  if (!w) return;
  try {
    if (w.plausible) return w.plausible(name, props ? { props } : undefined);
    if (w.umami) return w.umami.track(name, props);
  } catch {
    /* 统计失败不该影响页面 */
  }
}

/** 埋点只用来回答一个问题：人是在哪一步走掉的 */
export function track(name, props = null) {
  if (!CONFIG.provider) return;
  if (!loaded) {
    queue.push([name, props]);
    return;
  }
  send(name, props);
}

export const EVENTS = {
  land: 'land',
  step2: 'step2_start',
  calibStart: 'calib_start',
  calibDone: 'calib_done',
  reportView: 'report_view',
  exportData: 'export_data',
  importData: 'import_data',
  copySummary: 'copy_summary',
  llmCall: 'llm_call',
};
