/**
 * 报告页里的两块"新东西"：
 *   1) calibrationCard —— 自评权重 vs 二选一题库反推出来的权重，并允许一键切换用哪套算结论
 *   2) moneyCard      —— 把五维分差折算成"每月差多少钱"
 */
import { h } from './dom.js';
import { store } from './store.js';
import { DIM_KEYS, normalizeWeights } from '../domain/scoring.js';
import { DIM_MAP } from '../data/presets.js';
import { PROFILE_PAIRS } from '../data/profiles.js';
import { offerTitle } from '../domain/offers.js';
import { equivalences } from '../domain/equivalence.js';
import { describeShift } from '../domain/calibrate.js';

const short = (t, n = 12) => (t.length > n ? `${t.slice(0, n)}…` : t);
const yuan = (n) => `¥${Math.round(Math.abs(n)).toLocaleString('zh-CN')}`;

/* ------------------------------ 权重校准 ------------------------------ */

export function calibrationCard(state) {
  const elic = state.elicit || {};
  if (!elic.done || !state.fittedWeights) {
    return h(
      'section',
      { class: 'card calib-card empty-calib' },
      h(
        'div',
        { class: 'calib-empty' },
        h(
          'div',
          { class: 'ce-txt' },
          h('b', {}, '还没测过"你实际怎么选"'),
          h('p', {}, '现在的分数只用你自己拖的权重。做几轮二选一，可以反推出你真正在意的排序——很多人会和自评差很远。'),
        ),
        h(
          'button',
          { class: 'btn primary sm', attrs: { type: 'button' }, on: { click: () => store.setStep(3) } },
          h('span', { text: '去校准' }),
        ),
      ),
    );
  }

  const selfPct = Object.fromEntries(
    DIM_KEYS.map((k) => [k, Math.round(normalizeWeights(state.selfWeights)[k] * 100)]),
  );
  const self = selfPct;
  const fit = state.fittedWeights;
  const shift = describeShift(fit, self);
  const shiftText = shift
    .map((s) => `${DIM_MAP[s.key].name} ${s.delta >= 0 ? '+' : '−'}${Math.abs(s.delta)}`)
    .join('，');
  const cons = elic.consistency;
  const usingFit = state.weightSource === 'fitted';

  const peak = Math.max(10, ...DIM_KEYS.flatMap((k) => [self[k] ?? 0, fit[k] ?? 0]));
  const pctOfPeak = (v) => (v / peak) * 100;

  const rows = DIM_KEYS.map((k) => {
    const a = self[k] ?? 0;
    const b = fit[k] ?? 0;
    const delta = b - a;
    const line = (cls, width, value) =>
      h(
        'div',
        { class: 'cmp-line' },
        h('div', { class: `cmp-bar ${cls}` }, h('i', { style: { width: `${Math.min(100, pctOfPeak(width))}%` } })),
        h('span', { class: 'cmp-v', text: String(value) }),
      );
    return h(
      'li',
      { class: 'cmp-row' },
      h(
        'span',
        { class: 'cmp-name' },
        h('i', { class: 'dot', style: { background: DIM_MAP[k].color } }),
        DIM_MAP[k].name,
      ),
      h('div', { class: 'cmp-bars' }, line('self', a, a), line('fit', b, b)),
      h(
        'span',
        { class: `cmp-delta ${Math.abs(delta) < 5 ? 'flat' : delta > 0 ? 'up' : 'down'}` },
        `${delta >= 0 ? '+' : '−'}${Math.abs(delta)}`,
      ),
    );
  });

  const srcBtn = (key, label) =>
    h(
      'button',
      {
        class: `seg-btn${state.weightSource === key ? ' on' : ''}`,
        attrs: { type: 'button' },
        on: {
          click: () => {
            if (store.setWeightSource(key) === false) return;
          },
        },
      },
      label,
    );

  return h(
    'section',
    { class: 'card calib-card' },
    h(
      'div',
      { class: 'card-h' },
      h('h3', {}, '你以为的 vs 你选的'),
      h('span', {
        class: 'card-sub',
        text: `${PROFILE_PAIRS.length} 次二选一反推 · 右侧数字为权重占比 % · 主要变化：${shiftText}`,
      }),
    ),
    h(
      'div',
      { class: 'cmp-legend' },
      h('span', { class: 'lg self' }, '自评权重'),
      h('span', { class: 'lg fit' }, '实测权重'),
    ),
    h('ul', { class: 'cmp-list' }, rows),
    h(
      'div',
      { class: 'calib-foot' },
      h(
        'div',
        { class: 'calib-meta' },
        cons && cons.rate != null
          ? h(
              'span',
              { class: `badge ${cons.rate >= 0.7 ? 'ok' : 'warn'}` },
              `复测一致率 ${Math.round(cons.rate * 100)}%`,
            )
          : null,
        cons && cons.tested > 0 && cons.sameSide === 1 ? h('span', { class: 'badge warn' }, '两次都点了同一侧') : null,
        elic.accuracy != null
          ? h('span', { class: 'badge gray' }, `模型自洽度 ${Math.round(elic.accuracy * 100)}%`)
          : null,
        h('span', { class: 'muted small' }, '权重只看方向：≥20 分的偏差比较可信，15 分和 20 分分不开'),
      ),
      h(
        'div',
        { class: 'src-toggle' },
        h('span', { class: 'st-label', text: '用哪套算结论' }),
        h('div', { class: 'seg' }, srcBtn('fitted', '实测'), srcBtn('self', '自评')),
      ),
    ),
    usingFit
      ? h('p', { class: 'calib-note' }, '当前用实测权重。切换成自评，可以看到"如果按你以为的重要程度"排名会怎么变。')
      : h('p', { class: 'calib-note' }, '当前用自评权重。切成实测，大概率会看到排名变化——这就是"说"和"选"的差别。'),
    h(
      'button',
      { class: 'link-btn', attrs: { type: 'button' }, on: { click: () => store.resetCalibration() } },
      '重新校准',
    ),
  );
}

/* ------------------------------ 折算成钱 ------------------------------ */

export function moneyCard(A, B, weights) {
  const eq = equivalences(A, B, weights);
  if (!eq.rate) {
    return h(
      'section',
      { class: 'card money-card' },
      h('div', { class: 'card-h' }, h('h3', {}, '折算成月薪')),
      h('p', { class: 'muted' }, '这两份 Offer 的收入数据不足，无法给出"多少钱能补上差距"的估算。'),
    );
  }

  const nameA = short(offerTitle(A.offer, A.rank), 14);
  const nameB = short(offerTitle(B.offer, B.rank), 14);

  const rows = eq.rows
    .slice()
    .sort((x, y) => Math.abs(y.money) - Math.abs(x.money))
    .map((r) => {
      const lead = r.contribution >= 0 ? nameA : nameB;
      return h(
        'tr',
        {},
        h('td', {}, h('i', { class: 'dot', style: { background: DIM_MAP[r.dim].color } }), DIM_MAP[r.dim].name),
        h('td', { class: 'mono' }, `${r.contribution >= 0 ? '+' : '−'}${Math.abs(r.contribution).toFixed(1)} 分`),
        h('td', { class: 'muted' }, lead),
        h(
          'td',
          { class: `money ${r.money >= 0 ? 'pos' : 'neg'}` },
          `${r.money >= 0 ? '价值' : '落后'} ${yuan(r.money)}`,
        ),
      );
    });

  return h(
    'section',
    { class: 'card money-card' },
    h(
      'div',
      { class: 'card-h' },
      h('h3', {}, '把差距折算成月薪'),
      h('span', { class: 'card-sub', text: `以「${nameB}」的月薪为标尺 · 每 1 分 ≈ ${yuan(eq.rate)}/月` }),
    ),
    h(
      'p',
      { class: 'money-lede' },
      `${nameA} 综合领先 `,
      h('b', {}, `${Math.abs(A.score - B.score).toFixed(1)} 分`),
      '，如果只谈钱，相当于每月多拿 ',
      h('b', { class: 'pos' }, yuan(Math.abs(eq.net))),
      '。五个维度各占多少，见下表。',
    ),
    h(
      'table',
      { class: 'money-table' },
      h(
        'thead',
        {},
        h('tr', {}, h('th', {}, '维度'), h('th', {}, '分差'), h('th', {}, '谁占优'), h('th', {}, '折合月薪')),
      ),
      h('tbody', {}, rows),
      h(
        'tfoot',
        {},
        h(
          'tr',
          {},
          h('td', { colspan: '2' }, '合计'),
          h('td', { class: 'muted' }, '≈ 总分差'),
          h('td', { class: `money ${eq.net >= 0 ? 'pos' : 'neg'}` }, yuan(eq.net)),
        ),
      ),
    ),
    h(
      'p',
      { class: 'money-note' },
      '算法：把"月薪再涨多少能让总分打平"当作汇率，再乘各维度的分差。它只在当前月薪附近成立——涨薪超过 30% 时，个税和房租占比会把这条直线掰弯。',
      eq.saturated ? ' 表中存在超过 ¥6 万的折算，说明该维度差距已超出线性外推的可信范围，仅作示意。' : '',
    ),
  );
}
