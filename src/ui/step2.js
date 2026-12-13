import { h, ICONS, num, paintRange } from './dom.js';
import { store } from './store.js';
import { DIMENSIONS, PERSONAS } from '../data/presets.js';
import { DIM_KEYS, normalizeWeights, rankOffers } from '../domain/scoring.js';
import { offerTitle, offerCityName } from '../domain/offers.js';
import { SERIES_COLORS } from './radar.js';

const DIM_ICON = {
  income: ICONS.piggy,
  time: ICONS.clock,
  living: ICONS.home,
  growth: ICONS.trend,
  stability: ICONS.shield,
};

export function renderStep2(root) {
  const weights = { ...store.state.selfWeights };
  const calibrated = store.state.elicit?.done;

  const head = h(
    'div',
    { class: 'step-head' },
    h('p', { class: 'eyebrow', text: 'STEP 2 / 4 · 偏好权重' }),
    h('h1', {}, '同一个 Offer，在不同人眼里分数不同'),
    h(
      'p',
      { class: 'lede' },
      '权重只改变"综合分"的加总方式，不改变任何一项的原始得分。拖动看看排名什么时候翻转 —— 那才是你真正在意的东西。',
    ),
    calibrated
      ? h(
          'p',
          { class: 'calib-hint' },
          '你已经校准过。这里改的是「自评权重」，改完会切回自评口径；实测权重仍保留，可在结果页随时对比。',
        )
      : null,
  );

  /* 人格预设 */
  const chipEls = {};
  const personaRow = h('div', { class: 'persona-row' });
  for (const p of PERSONAS) {
    const btn = h(
      'button',
      { class: `persona${store.state.persona === p.id ? ' on' : ''}`, attrs: { type: 'button' } },
      h('b', { text: p.name }),
      h('span', { text: p.hint }),
    );
    btn.addEventListener('click', () => {
      store.setWeights(p.weights, p.id);
    });
    chipEls[p.id] = btn;
    personaRow.appendChild(btn);
  }

  /* 权重滑块 */
  const shareEls = {};
  const valueEls = {};
  const sliderEls = {};

  const syncShare = () => {
    const norm = normalizeWeights(weights);
    for (const d of DIMENSIONS) shareEls[d.id].textContent = `${Math.round(norm[d.id] * 100)}%`;
    renderPreview();
  };

  const rows = DIMENSIONS.map((d) => {
    shareEls[d.id] = h('span', { class: 'w-share', text: '' });
    valueEls[d.id] = h('b', { class: 'w-num', text: String(weights[d.id] ?? 50) });
    const inp = h('input', {
      class: 'range',
      type: 'range',
      min: '0',
      max: '100',
      step: '1',
      value: weights[d.id] ?? 50,
    });
    paintRange(inp);
    sliderEls[d.id] = inp;
    inp.addEventListener('input', () => {
      weights[d.id] = Number(inp.value);
      paintRange(inp);
      valueEls[d.id].textContent = inp.value;
      store.patchWeights(weights, 'custom');
      for (const [id, btn] of Object.entries(chipEls)) btn.classList.toggle('on', id === 'custom');
      syncShare();
    });
    return h(
      'div',
      { class: 'w-row', style: { '--c': d.color } },
      h('span', { class: 'w-ic', html: DIM_ICON[d.id] }),
      h(
        'div',
        { class: 'w-main' },
        h(
          'div',
          { class: 'w-top' },
          h('span', { class: 'w-name', text: d.name }),
          h('span', { class: 'w-q', text: d.question }),
        ),
        h('div', { class: 'w-slider' }, inp),
      ),
      h('div', { class: 'w-val' }, valueEls[d.id], shareEls[d.id]),
    );
  });

  /* 实时预览 */
  const preview = h('div', { class: 'preview' });

  function renderPreview() {
    const ranked = rankOffers(store.state.offers, weights);
    const nodes = [
      h('div', { class: 'pv-head' }, h('span', {}, '当前权重下的排序'), h('em', {}, '实时')),
      ...ranked.rows
        .slice(0, 3)
        .map((r, i) =>
          h(
            'div',
            { class: 'pv-row' },
            h('span', { class: 'pv-rank', text: String(i + 1) }),
            h(
              'div',
              { class: 'pv-main' },
              h(
                'div',
                { class: 'pv-top' },
                h('span', { class: 'pv-name', text: offerTitle(r.offer, r.rank) }),
                h('span', { class: 'pv-city', text: offerCityName(r.offer) }),
                h('span', { class: 'pv-score', text: num(r.score, 1) }),
              ),
              h(
                'div',
                { class: 'pv-bar' },
                h('i', { style: { width: `${r.score}%`, background: SERIES_COLORS[i % SERIES_COLORS.length] } }),
              ),
            ),
          ),
        ),
    ];
    if (ranked.isTie) {
      nodes.push(
        h('p', {
          class: 'pv-note',
          text: `前两名只差 ${ranked.margin.toFixed(1)} 分，基本打平 —— 别纠结排名，去看取舍项。`,
        }),
      );
    }
    preview.replaceChildren(...nodes);
  }

  const foot = h(
    'div',
    { class: 'footbar' },
    h(
      'button',
      { class: 'btn ghost', attrs: { type: 'button' }, on: { click: () => store.setStep(1) } },
      h('span', { class: 'btn-ic flip', html: ICONS.arrow }),
      h('span', { text: '上一步' }),
    ),
    h(
      'button',
      { class: 'btn primary', attrs: { type: 'button' }, on: { click: () => store.setStep(3) } },
      h('span', { text: '下一步：校准' }),
      h('span', { class: 'btn-ic', html: ICONS.arrow }),
    ),
  );

  root.append(
    head,
    h(
      'div',
      { class: 'card persona-card' },
      h(
        'div',
        { class: 'card-h' },
        h('h3', {}, '选一个"你是谁"'),
        h('span', { class: 'card-sub', text: '点击套用预设权重，之后可以手动微调' }),
      ),
      personaRow,
    ),
    h(
      'div',
      { class: 'card weight-card' },
      h(
        'div',
        { class: 'card-h' },
        h('h3', {}, '五个维度，谁更重要'),
        h('span', { class: 'card-sub', text: '0 = 完全不在乎，100 = 极其重要' }),
      ),
      h('div', { class: 'w-list' }, rows),
      h('p', {
        class: 'w-note',
        text: '这五个加权滑块是你的。维度内部那 18 个子指标的相对权重是作者定的（加班占时间 28%、年假 22%、岗位匹配占成长 32%、房租收入比占居住 35%……），不随你改——这是整套模型里最主观的一处，所以写在这里，而不是藏在代码里。',
      }),
    ),
    h('div', { class: 'card pv-card' }, preview),
    foot,
  );

  syncShare();
  void DIM_KEYS;
}
