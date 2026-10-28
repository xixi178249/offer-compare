import { h, ICONS } from './dom.js';
import { DATA_ASOF, DATA_SOURCES, DATA_LIMITS } from '../data/sources.js';

/**
 * 「数据口径」弹层。
 *
 * 面试第一问通常是"这些数据哪来的"，把答案放在页脚一伸手就能点到的地方，
 * 比写在 README 里有用——README 只有你自己看。
 */

const KIND_LABEL = {
  estimate: '估计值',
  public: '公开资料',
  rule: '按规则算',
};

function closeModal(mask) {
  mask.remove();
  document.removeEventListener('keydown', onKey);
}

function onKey(ev) {
  if (ev.key !== 'Escape') return;
  const mask = document.querySelector('.modal-mask.about-mask');
  if (mask) closeModal(mask);
}

function sourceItem(item) {
  return h(
    'li',
    { class: 'src-item' },
    h(
      'div',
      { class: 'src-head' },
      h('b', {}, item.title),
      h('span', { class: `src-kind ${item.kind}` }, KIND_LABEL[item.kind] || item.kind),
      h('span', { class: 'src-date' }, `数据截至 ${item.asOf}`),
    ),
    h('p', { class: 'src-detail' }, item.detail),
  );
}

export function openAbout(startTab = 'sources') {
  const existing = document.querySelector('.modal-mask.about-mask');
  if (existing) closeModal(existing);

  const body = h('div', { class: 'about-body' });

  const panels = {
    sources: () => [
      h(
        'p',
        { class: 'about-lede' },
        `这个工具里出现的每一个数字，要么是你自己填的，要么下面这些来源。整体口径：${DATA_ASOF}。`,
      ),
      h('ul', { class: 'src-list' }, ...DATA_SOURCES.map(sourceItem)),
    ],
    limits: () => [
      h('p', { class: 'about-lede' }, '做不到的事，写在这里，比藏起来强。'),
      h('ul', { class: 'limit-list' }, ...DATA_LIMITS.map((t) => h('li', {}, t))),
    ],
    privacy: () => [
      h('p', { class: 'about-lede' }, '没有账号、没有后台、没有埋点（除非部署者自己打开，见 README）。'),
      h(
        'ul',
        { class: 'limit-list' },
        h('li', {}, '你填的公司、岗位、薪资只存在这台机器的浏览器里（localStorage）。'),
        h('li', {}, '唯一会离开这台机器的，是你主动点「从聊天记录导入」并把密钥填上时发出去的那段文本。'),
        h('li', {}, '密钥也只存在你的浏览器里，项目没有服务器可以代你保管。'),
        h('li', {}, '随时可以点页脚的「导出」把数据拿走，或清空浏览器数据彻底删掉。'),
      ),
    ],
  };

  function paint(tab) {
    body.replaceChildren(...panels[tab]());
    for (const btn of tabs.querySelectorAll('.seg-btn')) {
      btn.classList.toggle('on', btn.dataset.tab === tab);
    }
  }

  const tabs = h(
    'div',
    { class: 'seg about-tabs' },
    ...['sources', 'limits', 'privacy'].map((tab) =>
      h('button', {
        class: 'seg-btn',
        text: tab === 'sources' ? '数据从哪来' : tab === 'limits' ? '做不到的' : '隐私',
        dataset: { tab },
        on: { click: () => paint(tab) },
      }),
    ),
  );

  const mask = h(
    'div',
    {
      class: 'modal-mask about-mask',
      on: {
        click: (ev) => {
          if (ev.target === mask) closeModal(mask);
        },
      },
    },
    h(
      'div',
      { class: 'modal about-modal', attrs: { role: 'dialog', 'aria-label': '数据口径' } },
      h(
        'div',
        { class: 'modal-head' },
        h(
          'div',
          {},
          h('div', { class: 'modal-t' }, '数据口径'),
          h('div', { class: 'modal-sub' }, '这些数字是怎么来的，以及它不能干什么'),
        ),
        h('button', {
          class: 'modal-x',
          html: ICONS.close,
          attrs: { 'aria-label': '关闭' },
          on: { click: () => closeModal(mask) },
        }),
      ),
      tabs,
      body,
      h(
        'div',
        { class: 'modal-foot' },
        h('span', { class: 'muted' }, '口径有错、数字过时，都请在仓库里开 issue 骂我。'),
      ),
    ),
  );

  document.body.append(mask);
  paint(panels[startTab] ? startTab : 'sources');
  document.addEventListener('keydown', onKey);
  return mask;
}
