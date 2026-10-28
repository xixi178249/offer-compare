import { h, toast, ICONS } from './dom.js';
import { parseImport } from '../services/share.js';
import { track, EVENTS } from '../services/analytics.js';

/**
 * 导入数据的弹层。
 *
 * 场景：换了台电脑 / 把测试数据从别人那儿收回来 / 误清缓存想恢复。
 * 支持两种输入：粘一段 JSON，或选一个之前导出的 .json 文件。
 */

export function openImportData(onDone) {
  const existing = document.querySelector('.modal-mask.import-mask');
  if (existing) existing.remove();

  const area = h('textarea', {
    class: 'modal-area',
    attrs: { rows: 8, placeholder: '把导出的那段 JSON 粘进来（以 { 开头就行），或者选一个 .json 文件。' },
  });
  const status = h('div', { class: 'modal-status' });

  const file = h('input', {
    type: 'file',
    class: 'modal-file',
    attrs: { accept: '.json,application/json' },
    on: {
      change: async (ev) => {
        const f = ev.target.files?.[0];
        if (!f) return;
        try {
          const text = await f.text();
          area.value = text;
          status.classList.remove('is-error');
          status.textContent = `读到了 ${f.name}（${(f.size / 1024).toFixed(1)} KB），点「导入」应用。`;
        } catch {
          status.classList.add('is-error');
          status.textContent = '文件读不出来，试试复制里面的文字。';
        }
      },
    },
  });

  function close() {
    mask.remove();
    document.removeEventListener('keydown', onKey);
  }

  function onKey(ev) {
    if (ev.key === 'Escape') close();
  }

  const apply = h('button', {
    class: 'btn primary',
    text: '导入',
    on: {
      click: () => {
        const res = parseImport(area.value);
        if (!res.ok) {
          status.classList.add('is-error');
          status.textContent = res.error;
          return;
        }
        track(EVENTS.importData, { offers: res.data.offers.length });
        onDone(res.data);
        toast('已导入 ' + res.data.offers.length + ' 份 Offer，替换掉当前的表');
        close();
      },
    },
  });

  const mask = h(
    'div',
    {
      class: 'modal-mask import-mask',
      on: {
        click: (ev) => {
          if (ev.target === mask) close();
        },
      },
    },
    h(
      'div',
      { class: 'modal', attrs: { role: 'dialog', 'aria-label': '导入数据' } },
      h(
        'div',
        { class: 'modal-head' },
        h(
          'div',
          {},
          h('div', { class: 'modal-t' }, '导入数据'),
          h('div', { class: 'modal-sub' }, '会替换当前页面上的四份 Offer 和权重'),
        ),
        h('button', { class: 'modal-x', html: ICONS.close, attrs: { 'aria-label': '关闭' }, on: { click: close } }),
      ),
      area,
      h(
        'div',
        { class: 'modal-tools' },
        h('label', { class: 'file-btn' }, '选一个 .json 文件', file),
        h('span', { class: 'muted' }, '数据只在你的浏览器里，不会上传。'),
      ),
      status,
      h(
        'div',
        { class: 'modal-actions' },
        h('button', { class: 'btn ghost', text: '取消', on: { click: close } }),
        apply,
      ),
    ),
  );

  document.body.append(mask);
  document.addEventListener('keydown', onKey);
  area.focus();
  return mask;
}
