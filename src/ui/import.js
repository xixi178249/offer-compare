/**
 * 「从聊天记录导入」弹层。
 * 交互原则：模型只负责填格子，人负责确认；抽错的地方标黄，抽不到的留空。
 */
import { h, ICONS, toast } from './dom.js';
import { store } from './store.js';
import { SAMPLE_TEXT, normalizeExtraction } from '../domain/extract.js';
import { ruleExtract, RULE_NOTE } from '../domain/rule-extract.js';
import { PROVIDERS, clearConfig, extractFields, loadConfig, resolveEndpoint, saveConfig } from '../services/llm.js';

const STATUS_TEXT = {
  ok: { text: '已识别', cls: 'ok' },
  low: { text: '待确认', cls: 'warn' },
  clamped: { text: '已修正', cls: 'info' },
  missing: { text: '未提到', cls: 'gray' },
};

export function openImport() {
  if (store.state.offers.length >= 4) {
    toast('已经 4 份了，先删一份再导入');
    return;
  }

  const cfg = loadConfig();
  let last = null;

  const mask = h('div', { class: 'modal-mask' });
  const closeBtn = h('button', {
    class: 'modal-x',
    attrs: { type: 'button', 'aria-label': '关闭' },
    html: ICONS.close,
  });
  const title = h('h2', { class: 'modal-t', text: '从聊天记录导入' });
  const sub = h('p', {
    class: 'modal-sub',
    text: '粘贴 HR 的聊天记录、邮件或口头转述。先用规则抽（不联网、不用密钥），抽不动的再让模型读；抽不到就留空——这个系统不会替你猜月薪。',
  });

  /* --- 输入 --- */
  const area = h('textarea', {
    class: 'modal-area',
    rows: '7',
    placeholder: '例：产品经理，base 15k×15，杭州，每月 1000 房补，10 点上班 8 点走，大小周……',
  });
  const sampleBtn = h('button', { class: 'link-btn', attrs: { type: 'button' }, text: '用示例文本试试' });
  sampleBtn.addEventListener('click', () => {
    area.value = SAMPLE_TEXT;
    area.focus();
  });

  /* --- 配置 --- */
  const providerSel = h('select', { class: 'inp sel' });
  Object.values(PROVIDERS).forEach((p) => {
    const opt = h('option', { value: p.id, text: p.name });
    if (p.id === cfg.provider) opt.selected = true;
    providerSel.append(opt);
  });
  const keyInput = h('input', { class: 'inp', type: 'password', value: cfg.key || '', placeholder: 'sk-...' });
  const modelInput = h('input', {
    class: 'inp',
    type: 'text',
    value: cfg.model || '',
    placeholder: '模型名，留空用默认',
  });
  const urlInput = h('input', {
    class: 'inp',
    type: 'text',
    value: cfg.baseUrl || '',
    placeholder: 'Base URL，留空用默认',
  });
  const hintText = h('p', { class: 'cfg-hint', text: PROVIDERS[cfg.provider]?.hint || '' });

  providerSel.addEventListener('change', () => {
    const p = PROVIDERS[providerSel.value];
    hintText.textContent = p.hint;
    modelInput.placeholder = `模型名，默认 ${p.model || '自定义'}`;
    urlInput.placeholder = `Base URL，默认 ${p.baseUrl || '自定义'}`;
  });

  const cfgBox = h(
    'details',
    { class: 'cfg' },
    h('summary', {}, '接口配置', h('span', { class: 'cfg-tag', text: '密钥只存在本机浏览器' })),
    h(
      'div',
      { class: 'cfg-grid' },
      h('label', { class: 'cfg-fld' }, h('span', {}, '服务商'), providerSel),
      h('label', { class: 'cfg-fld' }, h('span', {}, '密钥'), keyInput),
      h('label', { class: 'cfg-fld' }, h('span', {}, '模型'), modelInput),
      h('label', { class: 'cfg-fld' }, h('span', {}, 'Base URL'), urlInput),
    ),
    hintText,
    h(
      'p',
      { class: 'cfg-note' },
      '这个项目没有服务器：请求由浏览器直连模型厂商，密钥存在 localStorage，随时可以点下面的按钮删掉。',
    ),
    (() => {
      const clear = h('button', { class: 'link-btn danger', attrs: { type: 'button' }, text: '清除本机密钥' });
      clear.addEventListener('click', () => {
        clearConfig();
        keyInput.value = '';
        toast('已清除本机保存的密钥');
      });
      return clear;
    })(),
  );

  /* --- 状态与结果 --- */
  const status = h('p', { class: 'modal-status' });
  const resultBox = h('div', { class: 'ext-result' });

  const runBtn = h(
    'button',
    { class: 'btn primary', attrs: { type: 'button' } },
    h('span', { class: 'btn-ic', html: ICONS.spark }),
    h('span', { text: '解析并填入' }),
  );

  function currentConfig() {
    return {
      provider: providerSel.value,
      key: keyInput.value.trim(),
      model: modelInput.value.trim(),
      baseUrl: urlInput.value.trim(),
    };
  }

  const ruleBtn = h(
    'button',
    { class: 'btn ghost', attrs: { type: 'button' }, title: RULE_NOTE },
    h('span', { class: 'btn-ic', html: ICONS.search || ICONS.spark }),
    h('span', { text: '不用密钥·按规则抽' }),
  );
  ruleBtn.addEventListener('click', () => {
    const text = area.value.trim();
    if (text.length < 4) {
      status.className = 'modal-status is-error';
      status.textContent = '先粘贴一段聊天记录，或者点上面的「用示例文本试试」。';
      return;
    }
    const { result, found } = ruleExtract(text);
    last = result;
    renderResult(result, { model: '规则抽取（不发请求）', ms: 0 });
    status.className = 'modal-status';
    status.textContent = found
      ? `规则抽到 ${found} 个字段——对着原文核一遍再填，抽不到的可以手填。`
      : '规则一个字段都没认出来，试试下面的模型解析，或者直接手填。';
  });

  function setBusy(busy) {
    runBtn.disabled = busy;
    runBtn.querySelector('span:last-child').textContent = busy ? '解析中…' : '解析并填入';
    if (busy) status.className = 'modal-status';
  }

  function renderResult(res, meta) {
    const byRule = /规则/.test(meta?.model || '');
    const counts = res.fields.reduce((acc, f) => ({ ...acc, [f.status]: (acc[f.status] || 0) + 1 }), {});
    const head = h(
      'div',
      { class: 'ext-head' },
      h('b', { text: `识别到 ${res.filled} / ${res.total} 个字段` }),
      h('span', {
        class: 'ext-meta',
        text: [meta.model, meta.ms ? `${(meta.ms / 1000).toFixed(1)}s` : '', counts.low ? `${counts.low} 项待确认` : '']
          .filter(Boolean)
          .join(' · '),
      }),
    );

    const rows = res.fields
      .filter((f) => f.status !== 'missing')
      .map((f) =>
        h(
          'li',
          { class: `ext-row is-${STATUS_TEXT[f.status]?.cls || 'gray'}` },
          h('span', { class: 'ext-k', text: f.label }),
          h('span', { class: 'ext-v', text: f.display }),
          h('span', {
            class: `ext-tag ${STATUS_TEXT[f.status]?.cls || 'gray'}`,
            text: STATUS_TEXT[f.status]?.text || f.status,
          }),
          f.subjective
            ? h('span', {
                class: 'ext-tag info',
                text: '推断',
                attrs: {
                  title: byRule
                    ? '这一项是规则按关键词猜的，原文里没有明确数字；填进去之后表单里会标出来。'
                    : '这一项是模型根据原文信号推断的，不是原文里的数字；填进去之后表单里会标出来。',
                },
              })
            : null,
          f.evidence ? h('span', { class: 'ext-ev', text: f.evidence, attrs: { title: f.evidence } }) : null,
        ),
      );

    const emptyRow = h('p', {
      class: 'ext-empty',
      text: '这段文字里没有认出任何字段——可能是格式太偏，或者模型没按格式返回。',
    });
    const issues = res.issues.length
      ? h(
          'ul',
          { class: 'ext-issues' },
          res.issues.map((i) =>
            h('li', {}, h('span', { class: 'i-ic', html: ICONS.info }), h('span', { text: i.text })),
          ),
        )
      : null;

    const applyBtn = h(
      'button',
      { class: 'btn primary', attrs: { type: 'button' } },
      h('span', { text: '填到这张表里' }),
    );
    applyBtn.addEventListener('click', () => {
      const ok = store.addOffer(res.patch);
      if (ok) {
        close();
        toast(`已填入 ${res.filled} 个字段，剩下的可以手填`);
      } else {
        toast('已经 4 份了，先删一份再导入');
      }
    });

    resultBox.replaceChildren(
      head,
      rows.length ? h('ul', { class: 'ext-list' }, rows) : emptyRow,
      issues || '',
      h(
        'div',
        { class: 'ext-foot' },
        h('span', {
          class: 'ext-note',
          text: res.subjective
            ? `标了「推断」的 ${res.subjective} 项（岗位匹配 / 团队氛围 / 单位性质 / 用工性质）是${
                byRule ? '规则按关键词猜的' : '模型读出来的判断'
              }，不是原文数字，请重点核这几项。`
            : '低置信度的值会用黄标提醒，请对着原文核一遍再往下走。',
        }),
        applyBtn,
      ),
    );
    resultBox.classList.add('on');
    resultBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  runBtn.addEventListener('click', async () => {
    const text = area.value.trim();
    if (text.length < 8) {
      status.className = 'modal-status is-error';
      status.textContent = '先粘贴一段聊天记录，或者点上面的「用示例文本试试」。';
      return;
    }
    const next = currentConfig();
    const endpoint = resolveEndpoint(next);
    if (!endpoint.ready) {
      cfgBox.open = true;
      status.className = 'modal-status is-error';
      status.textContent =
        endpoint.model && endpoint.base
          ? '还差一个密钥。填在「接口配置」里，只会存在你这台机器上。'
          : '「接口配置」里还缺 Base URL 或模型名。';
      return;
    }
    saveConfig(next);
    setBusy(true);
    status.textContent = '正在读这段文字…';
    try {
      const out = await extractFields(text, { config: next });
      const res = normalizeExtraction(out.payload, text);
      last = res;
      renderResult(res, out);
      status.textContent = res.filled ? '检查一遍，确认无误再填入。' : '没抽到字段，看看原文是不是缺关键信息。';
      status.className = 'modal-status';
    } catch (err) {
      status.className = 'modal-status is-error';
      status.textContent = err.message || '解析失败';
      if (err.code === 'NO_KEY') cfgBox.open = true;
    } finally {
      setBusy(false);
    }
  });

  /* --- 组装 --- */
  const panel = h(
    'div',
    { class: 'modal' },
    closeBtn,
    title,
    sub,
    h('div', { class: 'modal-tools' }, sampleBtn),
    area,
    cfgBox,
    h('div', { class: 'modal-actions' }, ruleBtn, runBtn, status),
    resultBox,
    h(
      'p',
      { class: 'modal-foot' },
      '提示：模型只负责抽字段。分数、排名、解释仍然由本地那套确定性模型算——同样的输入永远得到同样的结果。',
    ),
  );

  function close() {
    document.removeEventListener('keydown', onKey);
    mask.remove();
  }
  function onKey(ev) {
    if (ev.key === 'Escape') close();
  }

  closeBtn.addEventListener('click', close);
  mask.addEventListener('click', (ev) => {
    if (ev.target === mask) close();
  });
  document.addEventListener('keydown', onKey);

  mask.append(panel);
  document.body.append(mask);
  area.focus();
  return last;
}
