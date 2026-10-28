/**
 * 第三步：N 轮强制二选一（N = PROFILE_PAIRS.length），用来反推权重。
 *
 * 这里刻意不显示公司、城市、薪资这些"故事"，
 * 只给五个维度的分数条——否则用户会去选"看起来体面"的那份，而不是自己真正想要的。
 */
import { h } from './dom.js';
import { store } from './store.js';
import { DIM_KEYS } from '../domain/scoring.js';
import { DIM_MAP } from '../data/presets.js';
import { PROFILE_PAIRS, profileFlavor } from '../data/profiles.js';
import { fitWeights, consistencyOf } from '../domain/calibrate.js';

const TOTAL = PROFILE_PAIRS.length;

/* 键盘：←/1 选左，→/2 选右。全局只绑一次，页面上没有 .calib-arena 时自动不生效。 */
let keysBound = false;
let locked = false;

function onKey(ev) {
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
  const tag = (ev.target?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
  const arena = document.querySelector('.calib-arena');
  if (!arena) return;
  let side = -1;
  if (ev.key === 'ArrowLeft' || ev.key === '1') side = 0;
  else if (ev.key === 'ArrowRight' || ev.key === '2') side = 1;
  if (side < 0) return;
  const card = arena.querySelectorAll('.prof-card')[side];
  if (!card) return;
  ev.preventDefault();
  card.click();
}

function bindKeys() {
  if (keysBound) return;
  keysBound = true;
  document.addEventListener('keydown', onKey);
}

/**
 * 选中后先亮一下被选的卡片（190ms），再写状态。
 * 一是给"我确实点了这个"的确认感，二是挡住连点：否则一次双击会记两条选择。
 */
function pick(node, side, pair) {
  if (locked) return;
  locked = true;

  const arena = document.querySelector('.calib-arena');
  arena?.classList.add('locked');
  node.classList.add('picked');

  const choice = { id: pair.id, a: pair.a, b: pair.b, pick: side };
  const all = [...store.state.elicit.choices, choice];

  window.setTimeout(() => {
    locked = false;
    if (all.length >= TOTAL) {
      store.completeCalibration(choice, fitWeights(all, store.state.selfWeights), consistencyOf(all));
    } else {
      store.recordChoice(choice);
    }
  }, 190);
}

function sideCard(profile, side, pair) {
  const dims = DIM_KEYS.map((k) =>
    h(
      'li',
      { class: 'pc-dim' },
      h(
        'span',
        { class: 'pc-dn' },
        h('i', { class: 'dot', style: { background: DIM_MAP[k].color } }),
        DIM_MAP[k].short,
      ),
      h('div', { class: 'pc-bar' }, h('i', { style: { width: `${profile[k]}%`, background: DIM_MAP[k].color } })),
      h('b', { class: 'pc-dv', text: String(profile[k]) }),
    ),
  );

  const node = h(
    'button',
    {
      class: 'prof-card',
      attrs: { type: 'button', 'aria-label': `选择方案 ${side.toUpperCase()}` },
    },
    h(
      'div',
      { class: 'pc-head' },
      h('span', { class: 'pc-tag', text: `方案 ${side.toUpperCase()}` }),
      h('span', { class: 'pc-flavor', text: profileFlavor(profile) }),
    ),
    h('ul', { class: 'pc-dims' }, dims),
    h('span', { class: 'pc-pick', text: '选这个 →' }),
  );

  node.addEventListener('click', () => pick(node, side, pair));
  return node;
}

export function renderCalibrate(root) {
  const state = store.state;
  const elicit = state.elicit;
  const idx = Math.min(elicit.choices.length, TOTAL);

  const head = h(
    'header',
    { class: 'rep-head calib-head' },
    h('p', { class: 'eyebrow', text: `STEP 3 / 4 · 偏好校准 · ${idx} / ${TOTAL}` }),
    h('h1', {}, `别急着说自己看重什么，先选 ${TOTAL} 次`),
    h(
      'p',
      { class: 'lede' },
      `下面的两份"画像"各有长短，没有正确答案。按直觉点，选你此刻真的愿意去的那份——${TOTAL} 次之后，系统会算出你实际在权衡什么，并和第二步的自评对比。`,
    ),
  );

  if (elicit.done) {
    const fit = state.fittedWeights || state.selfWeights;
    root.append(
      head,
      h(
        'section',
        { class: 'card done-card' },
        h('div', { class: 'done-ic' }, '✓'),
        h('h3', {}, '校准完成'),
        h('p', { class: 'muted' }, '实测权重已经算好，结果页可以看到它和自评的差别，也可以随时切回自评。'),
        h(
          'div',
          { class: 'done-bars' },
          DIM_KEYS.map((k) =>
            h(
              'div',
              { class: 'db-row' },
              h('span', { class: 'db-name', text: DIM_MAP[k].name }),
              h('div', { class: 'db-bar' }, h('i', { style: { width: `${fit[k]}%`, background: DIM_MAP[k].color } })),
              h('b', { text: `${fit[k]}%` }),
            ),
          ),
        ),
        h(
          'div',
          { class: 'done-actions' },
          h(
            'button',
            { class: 'btn primary', attrs: { type: 'button' }, on: { click: () => store.setStep(4) } },
            '去看结果 →',
          ),
          h(
            'button',
            { class: 'btn ghost', attrs: { type: 'button' }, on: { click: () => store.resetCalibration() } },
            '重新校准',
          ),
        ),
      ),
    );
    return;
  }

  const pair = PROFILE_PAIRS[Math.min(idx, TOTAL - 1)];
  if (!pair || idx >= TOTAL) {
    // 极端情况：上次校准中途崩了，记录攒满但没出结果
    root.append(
      head,
      h(
        'section',
        { class: 'card done-card' },
        h('div', { class: 'done-ic' }, '!'),
        h('h3', {}, '上次校准没走完'),
        h('p', { class: 'muted' }, '已经攒满了选择记录，但没有算出结果。重新开始一次就好。'),
        h(
          'div',
          { class: 'done-actions' },
          h(
            'button',
            { class: 'btn primary', attrs: { type: 'button' }, on: { click: () => store.resetCalibration() } },
            '重新校准',
          ),
          h(
            'button',
            { class: 'btn ghost', attrs: { type: 'button' }, on: { click: () => store.setStep(4) } },
            '先看结果',
          ),
        ),
      ),
    );
    return;
  }
  const dots = Array.from({ length: TOTAL }, (_, i) =>
    h('i', { class: `pdot${i < idx ? ' on' : i === idx ? ' now' : ''}` }),
  );

  const arena = h(
    'section',
    { class: 'calib-arena' },
    h(
      'div',
      { class: 'progress' },
      h('div', { class: 'pdots' }, dots),
      h('span', { class: 'ptext', text: `第 ${idx + 1} 题 · ${pair.probe}` }),
    ),
    h(
      'div',
      { class: 'prof-grid' },
      sideCard(pair.a, 'a', pair),
      h('div', { class: 'vs-mid', text: 'VS' }),
      sideCard(pair.b, 'b', pair),
    ),
    h(
      'div',
      { class: 'calib-footbar' },
      h(
        'p',
        { class: 'muted small' },
        '点击卡片即选中，也可以按 ← / → 或 1 / 2。两轮复测是故意的：同一对画像会左右互换再问一次，用来检查你是不是在点位置。',
      ),
      h(
        'button',
        { class: 'link-btn', attrs: { type: 'button' }, on: { click: () => store.setStep(4) } },
        '跳过校准，直接用自评权重',
      ),
    ),
  );

  bindKeys();
  root.append(head, arena);
}
