import './styles.css';
import './styles-more.css';
import './styles-quick.css';
import { h, clear } from './ui/dom.js';
import { store, TEST_MODE } from './ui/store.js';
import { isBlank } from './domain/offers.js';
import { renderStep1 } from './ui/step1.js';
import { renderStep2 } from './ui/step2.js';
import { renderCalibrate } from './ui/calibrate.js';
import { renderReport } from './ui/report.js';
import { versionBadge, announceUpdate } from './ui/changelog.js';
import { openAbout } from './ui/about.js';
import { initAnalytics, track, EVENTS } from './services/analytics.js';

const STEPS = [
  { id: 1, name: '录入 Offer', hint: '城市与待遇' },
  { id: 2, name: '设定偏好', hint: '五个维度' },
  { id: 3, name: '校准权重', hint: '10 次选择' },
  { id: 4, name: '看结果', hint: '排名与解释' },
];

const app = document.querySelector('#app');
const stage = h('main', { class: 'stage wrap', id: 'stage' });

const readyCount = () => store.state.offers.filter((o) => !isBlank(o.baseMonthly)).length;

/* ------------------------------ 顶栏 ------------------------------ */

const navBtns = {};
const stepper = h('nav', { class: 'stepper', attrs: { 'aria-label': '步骤' } });

for (const s of STEPS) {
  const btn = h(
    'button',
    { class: 'step-btn', attrs: { type: 'button' } },
    h('span', { class: 'sb-no', text: String(s.id) }),
    h('span', { class: 'sb-txt' }, h('b', { text: s.name }), h('em', { text: s.hint })),
  );
  btn.addEventListener('click', () => {
    if (s.id > 1 && readyCount() < 2) return;
    store.setStep(s.id);
  });
  navBtns[s.id] = btn;
  stepper.appendChild(btn);
}

const topbar = h(
  'header',
  { class: 'topbar' },
  h(
    'div',
    { class: 'topbar-inner' },
    h(
      'div',
      { class: 'brand' },
      h('span', {
        class: 'brand-mark',
        html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v3"/><path d="M5 7h14"/><path d="M5 7 2.6 12.4a2.6 2.6 0 0 0 4.8 0L5 7Z"/><path d="M19 7l-2.4 5.4a2.6 2.6 0 0 0 4.8 0L19 7Z"/><path d="M9 20h6"/><path d="M12 7v13"/></svg>',
      }),
      h('div', { class: 'brand-txt' }, h('b', { text: 'Offer Compare' }), h('span', { text: '城市 Offer 决策辅助' })),
    ),
    stepper,
    h(
      'button',
      {
        class: 'reset-btn',
        attrs: { type: 'button', title: '清空所有数据，回到示例' },
        on: {
          click: () => {
            store.reset();
          },
        },
      },
      '重置',
    ),
  ),
);

/* ------------------------------ 页脚 ------------------------------ */

const sharedBar = store.state.readOnly
  ? h(
      'div',
      { class: 'banner shared' },
      h('b', {}, '这是一份分享来的结果'),
      h('span', { text: '数据来自对方的链接，你看到的是同一套算法重算出来的排名。改不了它，也不用改。' }),
    )
  : null;

const footer = h(
  'footer',
  { class: 'site-foot wrap' },
  h('p', {}, '决策辅助工具，不替代你自己的判断。分数是把你给的权重算清楚，选择权始终在你。'),
  h(
    'p',
    { class: 'muted' },
    '所有计算在浏览器本地完成，不上传任何数据；城市中位数等基准为公开数据估算，仅用于展示相对差异。',
  ),
  h(
    'div',
    { class: 'foot-links' },
    h('button', {
      class: 'foot-link',
      attrs: { type: 'button' },
      text: '数据从哪来',
      on: { click: () => openAbout('sources') },
    }),
    h('button', {
      class: 'foot-link',
      attrs: { type: 'button' },
      text: '我做不到的',
      on: { click: () => openAbout('limits') },
    }),
    h('button', {
      class: 'foot-link',
      attrs: { type: 'button' },
      text: '隐私',
      on: { click: () => openAbout('privacy') },
    }),
  ),
  versionBadge(),
);

/* ------------------------------ 首屏 ------------------------------ */

const hero = h(
  'section',
  { class: 'hero wrap' },
  TEST_MODE
    ? h(
        'div',
        { class: 'banner test' },
        h('b', {}, '体验模式'),
        h('span', {}, '没有预填示例，也不会碰你自己的存档。填两份 Offer 走完四步，大约 8 分钟。'),
      )
    : h(
        'div',
        { class: 'banner' },
        h('b', {}, '把几个 Offer 拆成五个能比较的数字'),
        h('span', {}, '收入 · 时间 · 居住 · 成长 · 稳定。打分全在本地算；模型只在输入端可选出现，不参与评分。'),
      ),
);

/* ------------------------------ 渲染 ------------------------------ */

function paintNav(step) {
  for (const s of STEPS) {
    const btn = navBtns[s.id];
    btn.classList.toggle('active', s.id === step);
    btn.classList.toggle('done', s.id < step);
    btn.disabled = s.id > 1 && readyCount() < 2;
  }
}

function render() {
  const step = store.state.step;
  clear(stage);
  paintNav(step);
  if (step === 1) renderStep1(stage);
  else if (step === 2) renderStep2(stage);
  else if (step === 3) renderCalibrate(stage);
  else renderReport(stage);
}

store.subscribe((_state, reason) => {
  if (['structure', 'step', 'pair', 'weights', 'calibrate'].includes(reason)) render();
});

document.addEventListener('offer-change', () => paintNav(store.state.step));

app.append(...[topbar, hero, sharedBar, stage, footer].filter(Boolean));
render();

// 版本变了就冒一句提示，告诉老用户"这次改了什么"，而不是怀疑自己记错了。
announceUpdate();

// 统计默认关着，部署者自己填了 provider 才会发请求（见 services/analytics.js）。
initAnalytics();
track(EVENTS.land, { test: TEST_MODE ? 1 : 0 });
const seen = new Set();
store.subscribe((s) => {
  if (s.step === 4 && !seen.has('report')) {
    seen.add('report');
    track(EVENTS.reportView, { offers: s.offers.length });
  }
});
