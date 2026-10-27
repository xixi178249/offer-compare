/**
 * 结果页的两个"说话"区块：
 *   askCard  —— A · 该问的问题（清单由模型缺口推导，话术可交给模型）
 *   talkCard —— B+C · 换个人讲一遍 + 谈薪邮件
 *
 * 两个区块都遵循同一条原则：先给模板，再给"让模型改一遍"的按钮。
 * 模型没配 / 调用失败时，界面必须显示"这是模板"，不能把模板冒充成模型输出。
 */
import { h, toast, ICONS } from './dom.js';
import { buildQuestions, questionsTemplate, summarizeQuestions } from '../domain/ask.js';
import { AUDIENCES, audienceBrief, negotiationFacts, negotiationTemplate } from '../domain/talk.js';
import { draftAudience, draftNegotiation, draftQuestions } from '../services/narrate.js';
import { isReady } from '../services/llm.js';

const TO_LABEL = { hr: '问 HR', manager: '问未来主管', self: '自己查' };
let audienceId = 'self';

function copyText(text) {
  const done = () => toast('已复制到剪贴板');
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function fallbackCopy(text, done) {
  const ta = h('textarea', { class: 'copy-sink' });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  try {
    document.execCommand('copy');
    done();
  } catch {
    toast('复制失败，手动选中吧');
  }
  ta.remove();
}

function sourceTag(source) {
  return h(
    'span',
    { class: `src-tag ${source === 'llm' ? 'is-llm' : 'is-tpl'}` },
    source === 'llm' ? '模型改写的' : '模板（结论一致）',
  );
}

/* ---------------------------------------------------------------- A · 问题清单 */

export function askCard(state, report) {
  const row = report?.rows?.[0];
  if (!row) return null;
  const items = buildQuestions(row, {
    counterfactual: report.counterfactual,
    hukouNote: report.nonQuant,
  });
  if (!items.length) return null;
  const stats = summarizeQuestions(items);

  const out = h('div', { class: 'coach-out', hidden: true });
  const outTag = h('div', { class: 'coach-out-h' });

  const groups = new Map();
  for (const it of items) {
    if (!groups.has(it.to)) groups.set(it.to, []);
    groups.get(it.to).push(it);
  }

  const list = h('div', { class: 'q-groups' });
  for (const to of ['hr', 'manager', 'self']) {
    const group = groups.get(to);
    if (!group) continue;
    const ol = h('ol', { class: 'q-list' });
    for (const it of group) {
      ol.append(
        h(
          'li',
          { class: `q-item p${it.priority}` },
          h(
            'div',
            { class: 'q-line' },
            h('span', { class: 'q-dot', title: it.priority === 1 ? '必须先问' : '可以后问' }),
            h('span', { class: 'q-text' }, it.question),
          ),
          it.why ? h('div', { class: 'q-why' }, it.why) : null,
        ),
      );
    }
    list.append(h('div', { class: 'q-group' }, h('div', { class: 'q-to' }, TO_LABEL[to] || '问 HR'), ol));
  }

  const btnLlm = h(
    'button',
    {
      class: 'btn ghost',
      on: {
        click: async () => {
          btnLlm.disabled = true;
          btnLlm.textContent = '正在写…';
          const res = await draftQuestions(items);
          out.textContent = res.text;
          out.hidden = false;
          outTag.replaceChildren(sourceTag(res.source), h('span', { class: 'src-note' }, res.source === 'llm' ? '内容来自模型，数字与清单一致' : res.note || ''));
          btnLlm.disabled = false;
          btnLlm.textContent = '让模型写成话术';
        },
      },
    },
    '让模型写成话术',
  );

  return h(
    'div',
    { class: 'card coach-ask' },
    h(
      'div',
      { class: 'card-h' },
      h('h2', {}, '该问的问题'),
      h('span', { class: 'card-sub' }, `${stats.total} 条，其中 ${stats.p1} 条必须先问`),
    ),
    h('p', { class: 'coach-lede' }, '问题不是凭空列的：凡是模型用默认值补过的字段、缺掉的字段、以及反事实指到的那一条，都在下面。'),
    list,
    h(
      'div',
      { class: 'coach-actions' },
      h('button', { class: 'btn primary', on: { click: () => copyText(questionsTemplate(items)) } }, '复制这份清单'),
      btnLlm,
      isReady() ? null : h('span', { class: 'coach-hint' }, '没配密钥也能问：点左边复制就是模板版。'),
    ),
    outTag,
    out,
  );
}

/* ------------------------------------------------------- B+C · 换个人讲 + 谈薪 */

export function talkCard(state, report) {
  const brief = audienceBrief(report, audienceId);
  if (!brief) return null;

  const body = h('div', { class: 'talk-body' });
  const tag = h('div', { class: 'coach-out-h' });

  function paint(res) {
    body.replaceChildren(
      h('p', { class: 'talk-headline' }, res.headline),
      h(
        'ul',
        { class: 'talk-points' },
        ...res.points.map((p) => h('li', { class: `tp ${p.tone}` }, h('span', { class: 'tp-dot' }), h('span', {}, p.text))),
      ),
      h('p', { class: 'talk-caveat' }, res.caveat),
    );
    tag.replaceChildren(sourceTag(res.source), res.source === 'llm' ? h('span', { class: 'src-note' }, '语气是模型写的，数字没动') : h('span', { class: 'src-note' }, res.note || ''));
  }
  paint({ ...brief, source: 'template' });

  const tabs = h(
    'div',
    { class: 'seg talk-tabs' },
    ...AUDIENCES.map((a) =>
      h(
        'button',
        {
          class: `seg-btn ${a.id === audienceId ? 'on' : ''}`,
          attrs: { title: a.hint },
          on: {
            click: () => {
              audienceId = a.id;
              const next = audienceBrief(report, a.id);
              tabs.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('on'));
              const btn = [...tabs.querySelectorAll('.seg-btn')][AUDIENCES.findIndex((x) => x.id === a.id)];
              btn?.classList.add('on');
              paint({ ...next, source: 'template' });
            },
          },
        },
        a.name,
      ),
    ),
  );

  const btnLlm = h(
    'button',
    {
      class: 'btn ghost',
      on: {
        click: async () => {
          btnLlm.disabled = true;
          btnLlm.textContent = '正在写…';
          const res = await draftAudience(report, audienceId);
          if (res) paint(res);
          btnLlm.disabled = false;
          btnLlm.textContent = '让模型改语气';
        },
      },
    },
    '让模型改语气',
  );

  const facts = negotiationFacts(report);
  const negOut = h('div', { class: 'coach-out', hidden: true });
  const negTag = h('div', { class: 'coach-out-h' });
  const negBtn = h(
    'button',
    {
      class: 'btn ghost',
      on: {
        click: async () => {
          negBtn.disabled = true;
          negBtn.textContent = '正在写…';
          const res = await draftNegotiation(report);
          negOut.textContent = res.text;
          negOut.hidden = false;
          negTag.replaceChildren(sourceTag(res.source), h('span', { class: 'src-note' }, res.source === 'llm' ? '数字来自反事实计算' : res.note || ''));
          negBtn.disabled = false;
          negBtn.textContent = '让模型写邮件';
        },
      },
    },
    '让模型写邮件',
  );

  const negBlock = facts
    ? h(
        'div',
        { class: 'neg-block' },
        h('div', { class: 'neg-h' }, '谈薪时该要多少'),
        h(
          'div',
          { class: 'neg-main' },
          h('div', { class: 'neg-num' }, facts.target != null ? `¥${facts.target.toLocaleString('en-US')}` : '—'),
          h('div', { class: 'neg-side' }, h('div', {}, facts.target != null ? '打平所需的月薪 base' : '这份的月薪已经是短板'), facts.basis ? h('div', { class: 'neg-basis' }, facts.basis) : null),
        ),
        facts.asks.length
          ? h('div', { class: 'neg-asks' }, ...facts.asks.map((a) => h('div', { class: 'neg-ask' }, h('b', {}, a.label), h('span', {}, a.value), a.why ? h('i', {}, a.why) : null)))
          : null,
        facts.walkAway ? h('p', { class: 'neg-walk' }, facts.walkAway) : null,
        h(
          'div',
          { class: 'coach-actions' },
          h('button', { class: 'btn primary', on: { click: () => copyText(negotiationTemplate(report)) } }, '复制邮件模板'),
          negBtn,
        ),
        negTag,
        negOut,
      )
    : null;

  return h(
    'div',
    { class: 'card coach-talk' },
    h('div', { class: 'card-h' }, h('h2', {}, '换个人讲一遍'), h('span', { class: 'card-sub' }, '结论不变，只换说法')),
    tabs,
    body,
    h(
      'div',
      { class: 'coach-actions' },
      h(
        'button',
        {
          class: 'btn primary',
          on: {
            click: () =>
              copyText(`${brief.headline}\n\n${brief.points.map((p) => `· ${p.text}`).join('\n')}\n\n${brief.caveat}`),
          },
        },
        '复制这段话',
      ),
      btnLlm,
      isReady() ? null : h('span', { class: 'coach-hint' }, '模板版已经能直接发；配了密钥可以让模型改得更像人话。'),
    ),
    tag,
    negBlock,
  );
}
