/**
 * 「更新记录」弹层 + 版本标记。
 * 目的：每次改动都能在页面上看见——不是悄悄改了代码，用户还得去翻 README。
 */
import { h, ICONS, toast } from './dom.js';
import { APP_VERSION, LATEST, RELEASES } from '../data/changelog.js';

const SEEN_KEY = 'offer-compare:seen-version'; // 决定要不要冒一句 toast
const OPEN_KEY = 'offer-compare:opened-version'; // 决定页脚还剩不剩「新」标记

function readKey(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeKey(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 无痕模式忽略 */
  }
}

/** 页脚「新」标记：这次版本还没点开过更新记录。 */
export function hasUnseenVersion() {
  return readKey(OPEN_KEY) !== APP_VERSION;
}

/**
 * 第一次来的访客不挂「新」标记——他没有什么"错过"的更新，
 * 一进门就顶着个「新」更像营销弹窗。标记只留给升级上来的老用户。
 */
const FIRST_VISIT = !readKey(SEEN_KEY) && !readKey(OPEN_KEY);

/** 首屏提示：老用户（本地已有记录）升级后冒一句，省得以为"什么都没更新"。 */
export function announceUpdate() {
  const seen = readKey(SEEN_KEY);
  if (seen === APP_VERSION) return;
  writeKey(SEEN_KEY, APP_VERSION);
  if (seen) toast(`已更新到 v${APP_VERSION} · ${LATEST.title}`);
}

export function openChangelog() {
  const mask = h('div', { class: 'modal-mask' });
  const closeBtn = h('button', {
    class: 'modal-x',
    attrs: { type: 'button', 'aria-label': '关闭' },
    html: ICONS.close,
  });

  const list = h(
    'ol',
    { class: 'log-list' },
    RELEASES.map((rel) =>
      h(
        'li',
        { class: `log-item${rel.version === APP_VERSION ? ' is-current' : ''}` },
        h(
          'div',
          { class: 'log-head' },
          h('b', { class: 'log-v', text: `v${rel.version}` }),
          h('span', { class: 'log-t', text: rel.title }),
          rel.version === APP_VERSION ? h('span', { class: 'badge ok', text: '当前版本' }) : null,
        ),
        h(
          'ul',
          { class: 'log-pts' },
          rel.points.map((p) => h('li', { text: p })),
        ),
      ),
    ),
  );

  const panel = h(
    'div',
    { class: 'modal log-modal' },
    closeBtn,
    h('h2', { class: 'modal-t', text: '更新记录' }),
    h('p', {
      class: 'modal-sub',
      text: '每次改动都会在这儿留一条。版本号按功能阶段递增，不是发布时间；点右上角「重置」只清 Offer 数据。',
    }),
    list,
    h('p', {
      class: 'modal-foot',
      text: '完整的技术变更见仓库根目录的 CHANGELOG.md，这里只写你在界面上能感觉到的那部分。',
    }),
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
  writeKey(OPEN_KEY, APP_VERSION);
  closeBtn.focus();
  return list;
}

/** 页脚那一行：版本号 + 更新记录入口 + 「新」标记（点开后就地消失）。 */
export function versionBadge() {
  const dot = hasUnseenVersion() && !FIRST_VISIT ? h('span', { class: 'ver-dot', text: '新' }) : null;
  const btn = h('button', { class: 'ver-btn', attrs: { type: 'button' }, text: '更新记录' });
  btn.addEventListener('click', () => {
    openChangelog();
    dot?.remove();
  });
  return h(
    'p',
    { class: 'ver-line' },
    h('span', { class: 'ver-no', text: `v${APP_VERSION}` }),
    h('span', { class: 'dot-sep', text: '·' }),
    btn,
    dot,
  );
}
