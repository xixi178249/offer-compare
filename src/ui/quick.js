import { h, toast } from './dom.js';
import { store } from './store.js';
import { CITIES } from '../data/cities.js';
import { gapHeadline, gapPlan, quickReady } from '../domain/quick.js';

/* --------------------------- 第一屏：三格出结果 --------------------------- */

function citySelect(offer) {
  const sel = h(
    'select',
    { class: 'inp quick-city' },
    CITIES.map((c) =>
      h('option', { value: c.id, text: c.name, ...(c.id === offer.cityId ? { selected: 'true' } : {}) }),
    ),
  );
  sel.addEventListener('change', () => store.patchOffer(offer.id, { cityId: sel.value }));
  return sel;
}

function textInput({ value, placeholder, onInput, type = 'text', step, min, max, cls = '' }) {
  const inp = h('input', {
    class: `inp ${cls}`.trim(),
    type,
    ...(type === 'number' ? { inputmode: 'decimal', step: step || '1' } : {}),
    value: value ?? '',
    placeholder: placeholder || '',
    attrs: { ...(min != null ? { min } : {}), ...(max != null ? { max } : {}) },
  });
  inp.addEventListener('input', () => {
    const raw = inp.value.trim();
    onInput(type === 'number' ? (raw === '' ? null : Number(raw)) : raw);
  });
  return inp;
}

function quickRow(offer, index) {
  return h(
    'div',
    { class: 'quick-row' },
    h('span', { class: 'quick-no', text: String(index + 1) }),
    citySelect(offer),
    textInput({
      value: offer.company,
      placeholder: '公司名（可不填）',
      onInput: (v) => store.patchOffer(offer.id, { company: v }),
    }),
    textInput({
      value: offer.baseMonthly,
      placeholder: '月薪，如 15000',
      type: 'number',
      min: '0',
      onInput: (v) => store.patchOffer(offer.id, { baseMonthly: v }),
    }),
  );
}

export function quickCard() {
  const offers = store.state.offers;
  const ready = quickReady(offers);

  const btn = h(
    'button',
    { class: 'btn primary quick-go', attrs: { type: 'button' }, on: { click: () => go() } },
    h('span', { text: ready ? '看粗版结果' : '填两份月薪就能看结果' }),
  );

  function sync() {
    if (!btn.isConnected) return;
    const now = quickReady(store.state.offers);
    btn.firstChild.textContent = now ? '看粗版结果' : '填两份月薪就能看结果';
    btn.disabled = !now;
  }

  document.addEventListener('offer-change', sync);
  // 挂到 DOM 之后再同步一次：此刻 btn 还没进文档，isConnected 是 false
  queueMicrotask(sync);

  function go() {
    if (!quickReady(store.state.offers)) {
      toast('至少两份要填月薪，月薪是模型的锚点');
      return;
    }
    store.setStep(4);
  }

  return h(
    'section',
    { class: 'quick-card' },
    h(
      'div',
      { class: 'quick-head' },
      h('h2', { text: '只填三样，先看结果' }),
      h('p', {
        class: 'quick-lede',
        text: '城市、公司、月薪。房租、加班、单位性质先留空——系统按城市中位数估算，并在结果里逐项标出来。',
      }),
    ),
    h(
      'div',
      { class: 'quick-rows' },
      offers.map((o, i) => quickRow(o, i)),
    ),
    h(
      'div',
      { class: 'quick-foot' },
      btn,
      h('span', { class: 'quick-hint', text: '已经填过的细项不会被覆盖；下面的大表单是给想一次填细的人准备的。' }),
    ),
  );
}

/* --------------------------- 结果页：还差什么 --------------------------- */

export function gapCard(report) {
  const plan = gapPlan(report?.rows || []);
  if (!plan.total) return null;

  const rows = plan.offers.filter((o) => o.items.length);
  if (!rows.length) return null;

  return h(
    'section',
    { class: 'card gap-card' },
    h('h3', { text: '还差这几项，结论会更稳' }),
    h('p', { class: 'gap-lede', text: gapHeadline(plan) }),
    h(
      'ul',
      { class: 'gap-list' },
      rows.map((o) =>
        h(
          'li',
          {},
          h('span', { class: 'gap-name', text: o.name }),
          h(
            'span',
            { class: 'gap-items' },
            o.items.map((it) =>
              h('span', {
                class: `gap-tag is-${it.status}`,
                text: `${it.dimLabel} · ${it.label}${it.status === 'default' ? '（估算）' : '（缺）'}`,
                attrs: it.tip ? { title: it.tip } : {},
              }),
            ),
            o.total > o.items.length
              ? h('span', { class: 'gap-more', text: `还有 ${o.total - o.items.length} 项` })
              : '',
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'gap-foot' },
      h('button', {
        class: 'btn ghost',
        attrs: { type: 'button' },
        text: '回去补这几项',
        on: { click: () => store.setStep(1) },
      }),
      h('span', { class: 'gap-note', text: '补齐后不用重填别的，结果会立刻重算。' }),
    ),
  );
}
