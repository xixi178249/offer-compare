/**
 * 结果页的「主观分敏感性」卡片。
 * 只做一件事：把自评拉平再算一遍，明确告诉用户结论稳不稳。
 */
import { h } from './dom.js';
import {
  SUBJECTIVE_FIELDS,
  NEUTRAL_SUBJECTIVE,
  subjectiveSensitivity,
  sensitivityText,
} from '../domain/sensitivity.js';

function rowsOf(sens) {
  return sens.variants.map((v) =>
    h(
      'li',
      { class: `sens-row${v.changed ? ' is-flip' : ''}` },
      h('span', { class: 'sens-k', text: v.label }),
      h('span', { class: 'sens-v', text: v.top ? `第一名：${v.top}` : '—' }),
      h('span', { class: `sens-tag${v.changed ? ' danger' : ' ok'}`, text: v.changed ? '翻转' : '不变' }),
    ),
  );
}

/** 同城比较时，居住维度里"城市本身"那部分没有差异，得说清楚。 */
function cityNote(offers) {
  const cities = new Set(offers.map((o) => o.cityId));
  if (cities.size !== 1) return null;
  return h('p', {
    class: 'sens-city',
    text: cities.has('other')
      ? '这几份都在「其他城市」：宜居度和行业密度没有底表数据，居住维度只剩你自己填的通勤、房租和面积。'
      : '这几份都在同一座城市：宜居度和行业密度是同一份数据，居住维度实际只在比通勤、房租和面积。',
  });
}

export function sensitivityCard(state, report) {
  const offers = report?.rows?.map((r) => r.offer) ?? state.offers;
  if (!offers.length) return null;
  const sens = subjectiveSensitivity(offers, state.weights);

  return h(
    'div',
    { class: `card sens-card${sens.stable ? '' : ' is-flip'}` },
    h(
      'div',
      { class: 'card-h' },
      h('h3', {}, '你的感受，改变了结论吗'),
      h('span', { class: 'card-sub', text: `主观分拉平到 ${NEUTRAL_SUBJECTIVE} 分后重算一遍` }),
    ),
    h('p', { class: 'sens-lede', text: sensitivityText(sens) }),
    sens.anySubjective ? h('ul', { class: 'sens-list' }, rowsOf(sens)) : null,
    h('p', {
      class: 'sens-note',
      text: `「职业成长」里有 ${Math.round(sens.subjectiveShare * 100)}% 是你自己打的（${SUBJECTIVE_FIELDS.map(
        (f) => `${f.label} ${Math.round(f.weightInDim * 100)}%`,
      ).join(' + ')}）。觉得不服，就回第 1 步把滑块拉到你觉得公道的值——结论会跟着变，这正是它诚实的地方。`,
    }),
    cityNote(offers),
  );
}
