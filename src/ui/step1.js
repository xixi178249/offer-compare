import { h, ICONS, paintRange, toast } from './dom.js';
import { store, TEST_MODE } from './store.js';
import { openImport } from './import.js';
import { quickCard } from './quick.js';
import { openImportData } from './dataio.js';
import { CITIES, INDUSTRIES, CITY_MAP } from '../data/cities.js';
import { EMPLOYER_TYPES, EMPLOYER_MAP, EMPLOYMENTS, matchEmployer } from '../data/employers.js';
import { DEMO_OFFERS } from '../data/presets.js';
import { TIER_LABELS, completeness, isBlank } from '../domain/offers.js';
import { computeMetrics } from '../domain/metrics.js';
import { EXTRACT_FIELDS } from '../domain/extract.js';

const SRC_LABEL = Object.fromEntries(EXTRACT_FIELDS.map((f) => [f.key, f.label]));

const k = (n) => {
  if (n == null || Number.isNaN(n)) return '—';
  const sign = n < 0 ? '-' : '';
  const v = Math.abs(n);
  return v >= 1000 ? `${sign}¥${(v / 1000).toFixed(1)}k` : `${sign}¥${Math.round(v)}`;
};

function numInput({ value, placeholder, step = '1', min = '0', max, suffix, prefix, onInput }) {
  const inp = h('input', {
    class: 'inp',
    type: 'number',
    inputmode: 'decimal',
    value: value ?? '',
    placeholder: placeholder ?? '',
    attrs: { min, step, ...(max != null ? { max } : {}) },
  });
  inp.addEventListener('input', () => {
    const v = inp.value.trim();
    onInput(v === '' ? null : Number(v));
  });
  return h(
    'span',
    { class: 'ctl' },
    prefix ? h('span', { class: 'pre', text: prefix }) : null,
    inp,
    suffix ? h('span', { class: 'suf', text: suffix }) : null,
  );
}

function selectInput({ value, options, onChange }) {
  const sel = h('select', { class: 'inp sel' });
  for (const o of options) sel.appendChild(h('option', { value: o.value, text: o.label }));
  sel.value = String(value ?? '');
  sel.addEventListener('change', () => onChange(sel.value));
  return h('span', { class: 'ctl ctl-sel' }, sel);
}

function rangeInput({ value, min = 0, max = 100, step = 1, onInput }) {
  const out = h('span', { class: 'rv', text: String(value ?? 0) });
  const inp = h('input', { class: 'range', type: 'range', min, max, step, value: value ?? 0 });
  paintRange(inp);
  inp.addEventListener('input', () => {
    paintRange(inp);
    out.textContent = inp.value;
    onInput(Number(inp.value));
  });
  return h('span', { class: 'ctl range-ctl' }, inp, out);
}

function toggleInput({ value, onChange }) {
  const btn = h(
    'button',
    {
      class: `switch${value ? ' on' : ''}`,
      attrs: { type: 'button', role: 'switch', 'aria-checked': String(Boolean(value)) },
    },
    h('i'),
  );
  btn.addEventListener('click', () => {
    const next = !btn.classList.contains('on');
    btn.classList.toggle('on', next);
    btn.setAttribute('aria-checked', String(next));
    onChange(next);
  });
  return btn;
}

function fld(label, ctl, hint, wide) {
  return h(
    'div',
    { class: `fld${wide ? ' wide' : ''}` },
    h('span', { class: 'fld-l' }, label, hint ? h('em', { class: 'fld-h', text: hint }) : null),
    ctl,
  );
}

/* ------------------------------ 单张 Offer 卡 ------------------------------ */

function buildCard(offer, index) {
  const set = (patch) => {
    store.patchOffer(offer.id, patch);
    refresh();
  };
  const city = CITY_MAP[offer.cityId] || CITIES[0];

  const snap = h('div', { class: 'snap' });
  const meter = h('i', { class: 'meter-fill' });

  const rentInput = numInput({
    value: offer.rentMonthly,
    placeholder: String((offer.rentMode === 'whole' ? city.rentWhole : city.rentShare) ?? ''),
    step: '100',
    prefix: '¥',
    onInput: (v) => set({ rentMonthly: v }),
  });

  const segBtns = {};
  const seg = h('div', { class: 'seg' });
  for (const [mode, label] of [
    ['share', '合租'],
    ['whole', '整租'],
  ]) {
    const b = h('button', {
      class: `seg-btn${offer.rentMode === mode ? ' on' : ''}`,
      attrs: { type: 'button' },
      text: label,
    });
    b.addEventListener('click', () => {
      for (const [m, btn] of Object.entries(segBtns)) btn.classList.toggle('on', m === mode);
      const c = CITY_MAP[offer.cityId] || CITIES[0];
      rentInput.querySelector('input').placeholder = String((mode === 'whole' ? c.rentWhole : c.rentShare) ?? '');
      set({ rentMode: mode });
    });
    segBtns[mode] = b;
    seg.appendChild(b);
  }

  const adv = h('div', { class: 'adv' });
  // 单位性质靠名字猜的结果要给人看：猜错比不猜更糟
  const empHint = h('p', { class: 'emp-hint muted', style: { flexBasis: '100%' } });
  const paintEmpHint = () => {
    const hit = matchEmployer(offer.company || '');
    empHint.textContent = hit
      ? `按公司名猜的：${hit.evidence} → ${EMPLOYER_MAP[hit.typeId]?.name ?? hit.typeId}（来源：${hit.source?.label ?? '内置关键词规则'}，${hit.source?.date ?? '无标注日期'}）。猜错请自己改。`
      : '没认出来，请自己选——稳定性分数有一半来自这一项。';
  };
  const issuesBox = h('div', { class: 'oc-issues' });
  const moreBtn = h(
    'button',
    { class: 'more', attrs: { type: 'button' } },
    h('span', { text: '更多参数' }),
    h('span', { class: 'chev', text: '▾' }),
  );
  moreBtn.addEventListener('click', () => {
    const open = !adv.classList.contains('open');
    adv.classList.toggle('open', open);
    moreBtn.classList.toggle('open', open);
  });

  /* 模型推断过的字段（聊天记录导入）：卡头给一个小标，提醒不是用户亲手填的 */
  const srcKeys = Object.keys(offer.fieldSource || {}).filter((k) => SRC_LABEL[k]);
  const srcChip = srcKeys.length
    ? h('span', {
        class: 'src-chip',
        text: `含 ${srcKeys.length} 项模型推断`,
        attrs: { title: `来自聊天记录导入：${srcKeys.map((k) => SRC_LABEL[k]).join('、')}` },
      })
    : null;

  const el = h(
    'article',
    { class: 'card oc' },
    h(
      'div',
      { class: 'oc-head' },
      h('span', { class: 'oc-idx', text: `0${index + 1}` }),
      h(
        'span',
        { class: 'oc-city' },
        selectInput({
          value: offer.cityId,
          options: CITIES.map((c) => ({ value: c.id, label: c.name })),
          onChange: (v) => {
            const c = CITY_MAP[v] || CITIES[0];
            rentInput.querySelector('input').placeholder = String(
              (offer.rentMode === 'whole' ? c.rentWhole : c.rentShare) ?? '',
            );
            livingInput.querySelector('input').placeholder = String(c.living ?? '');
            set({ cityId: v });
          },
        }),
        offer.cityId === 'other' ? h('i', { class: 'city-hint', text: '房租与生活费自己填' }) : null,
      ),
      h('input', {
        class: 'oc-company',
        type: 'text',
        value: offer.company || '',
        placeholder: '公司名称（可留空）',
        maxlength: 24,
        on: {
          input: (e) => {
            const company = e.target.value;
            store.patchOffer(offer.id, { company });
            // 公司名能对上央企名录/机构关键词就顺手填单位性质；对不上就不动，别猜。
            // 用户自己动过下拉（employerTouched）之后就再也不覆盖——他改完又被名字改回去是更糟的 bug。
            const cur = store.getOffer(offer.id);
            if (cur && !cur.employerType && !cur.employerTouched) {
              const hit = matchEmployer(company);
              if (hit) store.patchOffer(offer.id, { employerType: hit.typeId });
            }
            paintEmpHint();
          },
        },
      }),
      h('input', {
        class: 'oc-role',
        type: 'text',
        value: offer.role || '',
        placeholder: '岗位，例如：产品经理 / 算法工程师',
        maxlength: 24,
        on: { input: (e) => store.patchOffer(offer.id, { role: e.target.value }) },
      }),
      store.state.offers.length > 2
        ? h('button', {
            class: 'oc-del',
            attrs: { type: 'button', title: '删除这份 Offer' },
            html: ICONS.close,
            on: {
              click: () => {
                store.removeOffer(offer.id);
                toast('已删除');
              },
            },
          })
        : null,
    ),
    h(
      'div',
      { class: 'oc-grid' },
      fld(
        '月薪',
        numInput({
          value: offer.baseMonthly,
          placeholder: '税前',
          step: '500',
          prefix: '¥',
          suffix: '/月',
          onInput: (v) => set({ baseMonthly: v }),
        }),
      ),
      fld(
        '发薪月数',
        numInput({
          value: offer.monthsPerYear,
          step: '0.5',
          suffix: '个月',
          onInput: (v) => set({ monthsPerYear: v }),
        }),
      ),
      fld('房租', h('span', { class: 'ctl rent-ctl' }, seg, rentInput), '留空用城市中位数', true),
      fld(
        '每周加班',
        numInput({
          value: offer.overtimeHoursWeekly,
          step: '1',
          suffix: '小时',
          onInput: (v) => set({ overtimeHoursWeekly: v }),
        }),
      ),
      fld(
        '单程通勤',
        numInput({
          value: offer.commuteMinutes,
          step: '5',
          suffix: '分钟',
          onInput: (v) => set({ commuteMinutes: v }),
        }),
      ),
      fld(
        '公司层级',
        selectInput({
          value: offer.companyTier,
          options: Object.entries(TIER_LABELS).map(([v, label]) => ({ value: v, label: `${v} · ${label}` })),
          onChange: (v) => set({ companyTier: Number(v) }),
        }),
        '影响背书与议价',
      ),
      fld('岗位匹配度', rangeInput({ value: offer.roleFit, onInput: (v) => set({ roleFit: v }) }), '0-100 主观打分'),
    ),
    moreBtn,
    adv,
    issuesBox,
    h('div', { class: 'oc-foot' }, h('div', { class: 'meter' }, meter), snap),
  );

  const livingInput = numInput({
    value: offer.livingMonthly,
    placeholder: String(city.living ?? ''),
    step: '100',
    prefix: '¥',
    onInput: (v) => set({ livingMonthly: v }),
  });

  adv.append(
    h(
      'div',
      { class: 'oc-grid' },
      fld(
        '年终奖',
        numInput({
          value: offer.bonusAnnual,
          placeholder: '0',
          step: '1000',
          prefix: '¥',
          onInput: (v) => set({ bonusAnnual: v ?? 0 }),
        }),
      ),
      fld(
        '每月补贴',
        numInput({
          value: offer.subsidyMonthly,
          placeholder: '0',
          step: '100',
          prefix: '¥',
          onInput: (v) => set({ subsidyMonthly: v ?? 0 }),
        }),
      ),
      fld('城市月支出', livingInput, '留空用城市均值'),
      fld(
        '年假天数',
        numInput({
          value: offer.annualLeaveDays,
          step: '1',
          suffix: '天',
          onInput: (v) => set({ annualLeaveDays: v }),
        }),
      ),
      fld(
        '上下班',
        h(
          'span',
          { class: 'ctl time-ctl' },
          h('input', {
            class: 'inp tiny',
            type: 'number',
            value: offer.workStart ?? '',
            step: '0.5',
            attrs: { min: '0', max: '23.5' },
            on: { input: (e) => set({ workStart: e.target.value === '' ? null : Number(e.target.value) }) },
          }),
          h('span', { class: 'sep', text: '—' }),
          h('input', {
            class: 'inp tiny',
            type: 'number',
            value: offer.workEnd ?? '',
            step: '0.5',
            attrs: { min: '0', max: '24' },
            on: { input: (e) => set({ workEnd: e.target.value === '' ? null : Number(e.target.value) }) },
          }),
          h('span', { class: 'suf', text: '点' }),
        ),
      ),
      fld(
        '每周工作天数',
        numInput({ value: offer.workDays, step: '0.5', suffix: '天', onInput: (v) => set({ workDays: v }) }),
      ),
      fld(
        '周末值班',
        h(
          'span',
          { class: 'ctl' },
          toggleInput({ value: offer.weekendDuty, onChange: (v) => set({ weekendDuty: v }) }),
        ),
        '双休不打卡可不填',
      ),
      fld('团队氛围', rangeInput({ value: offer.teamQuality, onInput: (v) => set({ teamQuality: v }) })),
      fld(
        '居住面积',
        numInput({ value: offer.areaM2, step: '5', suffix: '㎡', onInput: (v) => set({ areaM2: v }) }),
        '留空按租住方式推断',
      ),
      fld(
        '单位性质',
        selectInput({
          value: offer.employerType || '',
          options: [{ value: '', label: '不确定' }, ...EMPLOYER_TYPES.map((e) => ({ value: e.id, label: e.name }))],
          onChange: (v) => {
            set({ employerType: v || null, employerTouched: true });
            paintEmpHint();
          },
        }),
      ),
      fld(
        '用工性质',
        selectInput({
          value: offer.employment || '',
          options: [{ value: '', label: '不确定' }, ...EMPLOYMENTS.map((e) => ({ value: e.id, label: e.name }))],
          onChange: (v) => set({ employment: v || null }),
        }),
        '编制 / 正式 / 外包，别按公司名想当然',
      ),
      empHint,
      fld(
        '目标行业',
        selectInput({
          value: offer.targetIndustry,
          options: INDUSTRIES.map((i) => ({ value: i.id, label: i.name })),
          onChange: (v) => set({ targetIndustry: v }),
        }),
      ),
    ),
  );

  function refresh() {
    let m = null;
    try {
      m = computeMetrics(offer);
    } catch {
      m = null;
    }
    const fill = Math.round(completeness(offer) * 100);
    meter.style.width = `${fill}%`;
    meter.style.background = fill >= 80 ? 'var(--ok)' : fill >= 45 ? 'var(--accent)' : 'var(--warn)';

    // 越界/自相矛盾的输入：不静默吞掉，也不让它变成高分
    const issues = m?.issues ?? [];
    el.classList.toggle(
      'has-error',
      issues.some((i) => i.level === 'error'),
    );
    issuesBox.replaceChildren(
      ...(issues.length
        ? [
            h(
              'ul',
              { class: 'issue-list' },
              ...issues
                .slice(0, 4)
                .map((i) =>
                  h(
                    'li',
                    { class: i.level === 'error' ? 'is-error' : 'is-warn' },
                    h('span', { class: 'i-ic', html: ICONS.warn }),
                    h('span', { text: i.text }),
                  ),
                ),
            ),
            issues.length > 4 ? h('p', { class: 'issue-more', text: `还有 ${issues.length - 4} 条提示` }) : null,
          ].filter(Boolean)
        : []),
    );

    if (!m || isBlank(offer.baseMonthly)) {
      snap.innerHTML = `<span class="muted">填入月薪即可出结果</span><span class="dot-sep"></span><span class="muted">完整度 ${fill}%</span>`;
      return;
    }
    const est = m.subs.filter((s) => s.status === 'default').length;
    const miss = m.subs.filter((s) => s.status === 'missing').length;
    snap.innerHTML = `
      <span><em>税后</em>${k(m.cashMonthly)}/月</span>
      <span><em>公积金</em>${k(m.fundMonthly)}</span>
      <span><em>月结余</em>${k(m.disposable)}</span>
      <span><em>每周可支配</em>${Math.round(m.discretionary)}h</span>
      <span class="muted">完整度 ${fill}%${est ? ` · ${est} 项估算` : ''}${miss ? ` · ${miss} 项缺失` : ''}</span>`;
  }

  refresh();
  paintEmpHint();
  if (srcChip) el.querySelector('.oc-head')?.append(srcChip);
  return el;
}

/* ------------------------------ 整页 ------------------------------ */

export function renderStep1(root) {
  const ready = store.state.offers.filter((o) => !isBlank(o.baseMonthly)).length;

  const head = h(
    'div',
    { class: 'step-head' },
    h('p', { class: 'eyebrow', text: 'STEP 1 / 4 · 信息录入' }),
    h('h1', {}, '先把 Offer 摆上桌'),
    h(
      'p',
      { class: 'lede' },
      '五类信息决定你的分数：收入、时间、居住、成长、稳定。拿不准的先留空，系统会用城市中位数补齐并在结果里标出来。',
    ),
  );

  const toolbar = h(
    'div',
    { class: 'toolbar' },
    h(
      'div',
      { class: 'chips' },
      h('button', {
        class: 'chip chip-accent',
        attrs: { type: 'button' },
        text: '从聊天记录导入',
        on: { click: () => openImport() },
      }),
      h('button', {
        class: 'chip',
        attrs: { type: 'button' },
        text: '导入数据',
        on: {
          click: () =>
            openImportData((data) => {
              if (!store.importState(data)) toast('这份数据不完整，至少要两个 Offer');
            }),
        },
      }),
      // 实测模式下不给示例：既不污染体验，也防止把示例当成自己的数据
      ...(TEST_MODE
        ? []
        : [
            h('button', {
              class: `chip${store.state.demo === 'full' ? ' on' : ''}`,
              attrs: { type: 'button' },
              text: `载入示例（${DEMO_OFFERS.length} 份）`,
              on: {
                click: () => {
                  store.loadDemo('full');
                  toast('已载入示例数据');
                },
              },
            }),
            h('button', {
              class: `chip${store.state.demo === 'partial' ? ' on' : ''}`,
              attrs: { type: 'button' },
              text: '演示：缺数据降级',
              on: {
                click: () => {
                  store.loadDemo('partial');
                  toast('已载入缺数据版本，看结果页的降级提示');
                },
              },
            }),
          ]),
      h('button', {
        class: 'chip',
        attrs: { type: 'button' },
        text: '清空重填',
        on: {
          click: () => {
            store.reset();
            toast('已清空');
          },
        },
      }),
    ),
    h('span', { class: 'count', text: `${store.state.offers.length} / 4 份` }),
  );

  const grid = h(
    'div',
    { class: 'offer-grid' },
    store.state.offers.map((o, i) => buildCard(o, i)),
  );

  const addRow =
    store.state.offers.length < 4
      ? h(
          'button',
          { class: 'add-offer', attrs: { type: 'button' } },
          h('span', { class: 'add-ic', html: ICONS.plus }),
          h('span', {}, '添加第 ', h('b', { text: String(store.state.offers.length + 1) }), ' 份 Offer'),
        )
      : null;

  if (addRow) {
    addRow.addEventListener('click', () => store.addOffer());
  }

  const hintText = (n) =>
    n >= 2 ? `已有 ${n} 份 Offer 可以比较。` : '至少填两份 Offer 的月薪，才能开始比较（月薪是模型的锚点，缺了不猜）。';

  const footHint = h('p', { class: 'foot-hint', text: hintText(ready) });
  const nextBtn = h(
    'button',
    {
      class: 'btn primary',
      attrs: { type: 'button', ...(ready < 2 ? { disabled: 'true' } : {}) },
      on: { click: () => store.setStep(2) },
    },
    h('span', { text: '下一步：设定偏好' }),
    h('span', { class: 'btn-ic', html: ICONS.arrow }),
  );

  document.addEventListener('offer-change', () => {
    if (!nextBtn.isConnected) return;
    const n = store.state.offers.filter((o) => !isBlank(o.baseMonthly)).length;
    nextBtn.disabled = n < 2;
    footHint.textContent = hintText(n);
  });

  const foot = h('div', { class: 'footbar' }, footHint, nextBtn);

  root.append(head, quickCard(), toolbar, grid, addRow || '', foot);
}
