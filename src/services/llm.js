/**
 * 唯一会联网的地方：调用 OpenAI 兼容的 /chat/completions。
 *
 * 三条硬约束（写在这里，免得以后自己忘了）：
 *   1. 这个项目没有服务器。请求是浏览器直连模型厂商，密钥只存在本机 localStorage；
 *      所以任何"帮你代调"的想法都会把用户的密钥塞进别人的日志里。
 *   2. 模型不参与打分。分数链路（权重归一 → 维度分 → 排名 → 反事实）必须是纯函数，
 *      同输入同输出。模型只做两件事：把中文抽成字段，把算完的结论换个人话。
 *   3. 没有密钥时每个功能都要优雅退化成模板——和这个项目其他地方的 Fallback 一个思路。
 *
 * 1.8.0 起这里只提供通用的 chat()，每个功能自己的提示词在 services/narrate.js，
 * 抽取的提示词在 domain/extract.js。功能清单见 LLM_FEATURES。
 */
import { buildMessages, parseModelJson } from '../domain/extract.js';

const KEY = 'offer-compare:llm';

/**
 * 模型在这套系统里能做的四件事。每个功能单独可关、单独超时、单独降级。
 * scene 只是给界面分组用的标签，不参与逻辑。
 */
export const LLM_FEATURES = {
  extract: {
    id: 'extract',
    name: '从聊天记录抽字段',
    scene: '输入',
    json: true,
    temperature: 0,
    maxTokens: 900,
    fallback: '没有密钥也能手填，只是慢一点。',
  },
  questions: {
    id: 'questions',
    name: '给 HR 的问题清单',
    scene: '输出',
    json: true,
    temperature: 0.3,
    maxTokens: 800,
    fallback: '没有密钥时给的是模板问题，照样能问。',
  },
  audience: {
    id: 'audience',
    name: '换个人讲一遍',
    scene: '输出',
    json: true,
    temperature: 0.5,
    maxTokens: 900,
    fallback: '没有密钥时给的是模板措辞，结论一字不改。',
  },
  negotiate: {
    id: 'negotiate',
    name: '谈薪邮件',
    scene: '输出',
    json: false,
    temperature: 0.4,
    maxTokens: 900,
    fallback: '没有密钥时给的是填空模板，数字都算好了。',
  },
};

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

export function isReady(cfg) {
  return resolveEndpoint({ ...loadConfig(), ...(cfg || {}) }).ready;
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
 * 通用调用。所有功能都从这里走，方便统一限时、统一错误话术、统一记账。
 *
 * @param {object} opts
 * @param {Array<{role:string,content:string}>} opts.messages
 * @param {boolean} [opts.json] 要模型输出 JSON（自动带 response_format，400 时自动去掉重试）
 * @param {number} [opts.temperature]
 * @param {number} [opts.maxTokens]
 * @param {object} [opts.config] 覆盖已存的接口配置（评测脚本用）
 * @param {number} [opts.timeoutMs]
 * @returns {Promise<{content:string, data:any, usage:any, ms:number, model:string}>}
 */
export async function chat(opts = {}) {
  const feature = opts.feature ? LLM_FEATURES[opts.feature] : null;
  const cfg = { ...loadConfig(), ...(opts.config || {}) };
  const endpoint = resolveEndpoint(cfg);
  if (!endpoint.ready) {
    const err = new Error('还没有配置密钥和接口地址');
    err.code = 'NO_KEY';
    throw err;
  }

  const json = opts.json ?? feature?.json ?? false;
  const body = {
    model: endpoint.model,
    messages: opts.messages || [],
    temperature: opts.temperature ?? feature?.temperature ?? 0.3,
    max_tokens: opts.maxTokens ?? feature?.maxTokens ?? 800,
    stream: false,
  };
  if (json) body.response_format = { type: 'json_object' };

  const timeoutMs = opts.timeoutMs ?? 60000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    let data;
    try {
      data = await post(endpoint.base, cfg.key, body, controller.signal);
    } catch (err) {
      // 有些兼容实现不认 response_format，去掉再试一次
      if (err.status === 400 && body.response_format) {
        const { response_format: _omit, ...loose } = body;
        data = await post(endpoint.base, cfg.key, loose, controller.signal);
      } else {
        throw err;
      }
    }
    const content = data?.choices?.[0]?.message?.content ?? '';
    let parsed = null;
    if (json) {
      try {
        parsed = parseModelJson(content);
      } catch {
        parsed = null;
      }
    }
    return {
      content,
      data: parsed,
      usage: data?.usage || null,
      ms: Date.now() - started,
      model: endpoint.model,
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeout = new Error(`等太久了（${Math.round(timeoutMs / 1000)} 秒），可能是网络或模型服务的问题`);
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

/**
 * 抽一次。失败会抛出带人话 message 的 Error，调用方直接展示即可。
 * 注意：不要在异常里带上 key。
 */
export async function extractFields(text, opts = {}) {
  const messages = buildMessages(text, opts);
  const out = await chat({
    messages,
    feature: 'extract',
    json: true,
    temperature: 0,
    maxTokens: 900,
    config: opts.config,
    timeoutMs: opts.timeoutMs ?? 60000,
  });
  if (!out.data) {
    const err = new Error('模型没返回 JSON，重试一次试试');
    err.code = 'BAD_JSON';
    throw err;
  }
  return { payload: out.data, raw: out.content, usage: out.usage, ms: out.ms, model: out.model };
}
