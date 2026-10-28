/**
 * 三个"把算完的结论说成人话"的功能。
 *
 * 共同约束（每个提示词里都会再说一次）：
 *   · 只能使用给定的事实和数字，不得新增任何数字、公司信息或结论；
 *   · 不许改结论、不许改排名、不许补一个"我觉得"；
 *   · 没有密钥 / 调用失败 → 直接返回模板，并把 source 标成 'template'，
 *     界面据此显示"这是模板，不是模型写的"。宁可丑，也不能撒谎。
 */
import { chat, isReady, loadConfig, LLM_FEATURES } from './llm.js';
import { questionsTemplate } from '../domain/ask.js';
import { audienceBrief, negotiationFacts, negotiationTemplate } from '../domain/talk.js';

const SHARED = [
  '你是一名求职顾问，帮助候选人把已经算好的决策结论说清楚。',
  '硬规则：只能使用用户给出的数字与事实。不要新增任何数字、比例、公司信息、地名或时间。',
  '不要改变任何结论（谁更优、差多少分、该要多少钱）。不要编造"行业惯例""市场价"。',
  '不要使用"我觉得""据了解""一般来说"。不要输出 markdown 标题以外的格式。',
].join('\n');

const TO_LABEL = { hr: 'HR', manager: '未来主管', self: '自己查' };

function noKeyResult(fallback) {
  return { ...fallback, source: 'template', note: '没有配置密钥，这是模板' };
}

/**
 * A：把问题清单写成可以直接发出去的话术。
 * 清单本身（问什么、为什么问）由 domain/ask.js 推导，模型只改措辞。
 */
export async function draftQuestions(items, opts = {}) {
  const template = { text: questionsTemplate(items), groups: null };
  if (!items || !items.length) return { ...template, source: 'template' };
  if (!isReady(opts.config)) return noKeyResult(template);

  const payload = items.map((it) => ({ id: it.id, to: TO_LABEL[it.to] || 'HR', question: it.question, why: it.why }));
  const messages = [
    {
      role: 'system',
      content: `${SHARED}\n\n任务：把这些"该问的问题"改写成候选人可以直接照着问的口语版本。每组一个问题数组，id 必须原样保留，不要合并或删除条目。输出 JSON：{"intro":"一句开场","groups":[{"to":"HR","items":[{"id":"...","question":"..."}]}]}`,
    },
    {
      role: 'user',
      content: `问题清单（JSON）：\n${JSON.stringify(payload, null, 2)}\n\n只有 ${items.length} 条，全部保留。问题要短，能一口气问完；不要解释为什么问。`,
    },
  ];

  try {
    const out = await chat({ messages, feature: 'questions', json: true, config: opts.config });
    const data = out.data;
    if (!data || !Array.isArray(data.groups)) throw new Error('模型没按格式返回');
    const byId = new Map(items.map((it) => [it.id, it]));
    const lines = [];
    if (data.intro) lines.push(String(data.intro).trim(), '');
    for (const g of data.groups) {
      const list = (g.items || []).filter((x) => byId.has(x.id));
      if (!list.length) continue;
      lines.push(`【问${g.to || 'HR'}】`);
      list.forEach((x, i) => lines.push(`${i + 1}. ${String(x.question || byId.get(x.id).question).trim()}`));
      lines.push('');
    }
    const text = lines.join('\n').trim();
    if (!text) throw new Error('模型返回空内容');
    return { text, groups: data.groups, source: 'llm', model: out.model, ms: out.ms };
  } catch (err) {
    return { ...template, source: 'template', note: err?.message || '调用失败，用模板' };
  }
}

/**
 * B：同一份结论，换个人讲。
 * 结构和数字由 domain/talk.js 的 audienceBrief 给，模型只管语气。
 */
export async function draftAudience(report, audienceId, opts = {}) {
  const brief = audienceBrief(report, audienceId);
  if (!brief) return null;
  const template = { ...brief };
  if (!isReady(opts.config)) return noKeyResult(template);

  const payload = {
    audience: brief.audience,
    headline: brief.headline,
    points: brief.points.map((p) => ({ tone: p.tone, text: p.text })),
    caveat: brief.caveat,
  };
  const messages = [
    {
      role: 'system',
      content: `${SHARED}\n\n任务：把这份结论改写成"讲给${brief.audience}听"的版本。保持 headline 一句、points 三条以内、caveat 一句。数字必须与输入完全一致（可以换写法，比如 3,200 写成三千二，但不能改数值）。输出 JSON：{"headline":"...","points":[{"tone":"pro|con|fact|warn","text":"..."}],"caveat":"..."}`,
    },
    { role: 'user', content: `事实底稿（JSON）：\n${JSON.stringify(payload, null, 2)}` },
  ];

  try {
    const out = await chat({ messages, feature: 'audience', json: true, config: opts.config });
    const d = out.data;
    if (!d || !d.headline) throw new Error('模型没按格式返回');
    const points = (Array.isArray(d.points) ? d.points : [])
      .filter((p) => p && p.text)
      .slice(0, 4)
      .map((p) => ({ tone: ['pro', 'con', 'fact', 'warn'].includes(p.tone) ? p.tone : 'fact', text: String(p.text) }));
    return {
      audience: brief.audience,
      headline: String(d.headline),
      points: points.length ? points : brief.points,
      caveat: String(d.caveat || brief.caveat),
      source: 'llm',
      model: out.model,
    };
  } catch (err) {
    return { ...template, source: 'template', note: err?.message || '调用失败，用模板' };
  }
}

/**
 * C：谈薪邮件。数字全部来自 negotiationFacts（反事实 / 折算），模型只写语气。
 */
export async function draftNegotiation(report, opts = {}) {
  const facts = negotiationFacts(report);
  const template = { text: negotiationTemplate(report) };
  if (!facts || !template.text) return { ...template, source: 'template' };
  if (!isReady(opts.config)) return noKeyResult(template);

  const payload = {
    岗位: facts.winner,
    对比的另一份: facts.loser,
    期望月薪: facts.target,
    依据: facts.basis,
    可以谈的其他项: facts.asks.slice(1).map((a) => `${a.label}：${a.value}`),
    底线说明: facts.walkAway,
  };
  const messages = [
    {
      role: 'system',
      content: `${SHARED}\n\n任务：写一封中文谈薪邮件，200 字以内，礼貌、不卑不亢、不卖惨、不威胁。必须出现"期望月薪"这个数字，且与输入完全一致。不要编造"其他 offer"或"市场行情"。输出纯文本（可以有主题行），不要 JSON。`,
    },
    { role: 'user', content: `事实（JSON）：\n${JSON.stringify(payload, null, 2)}` },
  ];

  try {
    const out = await chat({ messages, feature: 'negotiate', json: false, config: opts.config });
    const text = String(out.content || '').trim();
    if (!text) throw new Error('模型返回空内容');
    return { text, source: 'llm', model: out.model, ms: out.ms };
  } catch (err) {
    return { ...template, source: 'template', note: err?.message || '调用失败，用模板' };
  }
}

/** 界面用：当前能不能用模型版。 */
export function featureStatus() {
  const cfg = loadConfig();
  const ready = isReady(cfg);
  return Object.values(LLM_FEATURES).map((f) => ({ ...f, ready }));
}
