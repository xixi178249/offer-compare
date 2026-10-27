/**
 * 唯一会联网的地方：调用 OpenAI 兼容的 /chat/completions 做信息抽取。
 *
 * 三条硬约束（写在这里，免得以后自己忘了）：
 *   1. 这个项目没有服务器。请求是浏览器直连模型厂商，密钥只存在本机 localStorage；
 *      所以任何"帮你代调"的想法都会把用户的密钥塞进别人的日志里。
 *   2. 模型只做抽取，不参与打分。要让结果可复现、可解释，打分必须是纯函数。
 *   3. 没有密钥时整个功能优雅退化成手填——和这个项目其他地方的 Fallback 一个思路。
 */
import { buildMessages, parseModelJson } from '../domain/extract.js';

const KEY = 'offer-compare:llm';

export const PROVIDERS = {
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    hint: 'platform.deepseek.com 申请，sk- 开头',
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    hint: 'platform.openai.com 申请，sk- 开头',
  },
  custom: {
    id: 'custom',
    name: '自定义（OpenAI 兼容）',
    baseUrl: '',
    model: '',
    hint: '任何兼容 /chat/completions 的服务，比如自建的 Ollama / vLLM 网关',
  },
};

const DEFAULT_CONFIG = { provider: 'deepseek', baseUrl: '', model: '', key: '' };

export function loadConfig() {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_CONFIG };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved === 'object') return { ...DEFAULT_CONFIG, ...saved };
  } catch {
    /* 存档坏了就当没有 */
  }
  return { ...DEFAULT_CONFIG };
}

export function saveConfig(cfg) {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...DEFAULT_CONFIG, ...cfg }));
    return true;
  } catch {
    return false;
  }
}

export function clearConfig() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* 无痕模式下会抛，忽略 */
  }
}

export function resolveEndpoint(cfg) {
  const preset = PROVIDERS[cfg.provider] || PROVIDERS.deepseek;
  const base = (cfg.baseUrl || preset.baseUrl || '').trim().replace(/\/+$/, '');
  const model = (cfg.model || preset.model || '').trim();
  return { base, model, provider: preset, ready: Boolean(base && model && cfg.key) };
}

const ERROR_TEXT = {
  400: '请求被拒绝：可能是模型名写错，或该服务不支持 json 输出',
  401: '密钥无效或已过期',
  402: '账户余额不足',
  403: '密钥没有这个模型的权限',
  404: '接口地址不对：检查 Base URL（一般以 /v1 结尾）',
  429: '触发限流，等几十秒再试',
};

async function post(endpoint, key, body, signal) {
  const res = await fetch(`${endpoint}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      detail = j?.error?.message || j?.message || '';
    } catch {
      /* 有些网关报错返回的是 HTML */
    }
    const base = ERROR_TEXT[res.status] || `请求失败（HTTP ${res.status}）`;
    const err = new Error(detail ? `${base}：${detail}` : base);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/**
 * 抽一次。失败会抛出带人话 message 的 Error，调用方直接展示即可。
 * 注意：不要在异常里带上 key。
 */
export async function extractFields(text, opts = {}) {
  const cfg = { ...loadConfig(), ...(opts.config || {}) };
  const endpoint = resolveEndpoint(cfg);
  if (!endpoint.ready) {
    const err = new Error('还没有配置密钥和接口地址');
    err.code = 'NO_KEY';
    throw err;
  }

  const messages = buildMessages(text, opts);
  const body = {
    model: endpoint.model,
    messages,
    temperature: 0,
    max_tokens: 900,
    stream: false,
    response_format: { type: 'json_object' },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 60000);
  const started = Date.now();
  try {
    let data;
    try {
      data = await post(endpoint.base, cfg.key, body, controller.signal);
    } catch (err) {
      // 有些兼容实现不认 response_format，去掉再试一次
      if (err.status === 400) {
        const { response_format: _omit, ...loose } = body;
        data = await post(endpoint.base, cfg.key, loose, controller.signal);
      } else {
        throw err;
      }
    }
    const content = data?.choices?.[0]?.message?.content ?? '';
    return {
      payload: parseModelJson(content),
      raw: content,
      usage: data?.usage || null,
      ms: Date.now() - started,
      model: endpoint.model,
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeout = new Error('等太久了（60 秒），可能是网络或模型服务的问题');
      timeout.code = 'TIMEOUT';
      throw timeout;
    }
    if (err instanceof TypeError) {
      const net = new Error('连不上接口：检查网络，或者这个地址是否允许浏览器跨域访问（CORS）');
      net.code = 'NETWORK';
      throw net;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
