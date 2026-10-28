import { h, svgEl as s, num } from './dom.js';
import { tipOn } from './tip.js';
import { DIM_MAP, DIMENSIONS } from '../data/presets.js';
import { offerTitle, offerCityName } from '../domain/offers.js';

const W = 460;
const H = 336;
const CX = 230;
const CY = 162;
const R = 102;

export const SERIES_COLORS = ['#4F5DFF', '#F97316', '#0FA97F', '#8B5CF6'];

/**
 * 轴由 DIMENSIONS 生成：加第 5 维（稳定性）时这里自动变成五边形，
 * 不用再手写角度。第一个维度固定在正上方，顺时针排。
 */
const AXES = DIMENSIONS.map((d, i) => {
  const angle = -Math.PI / 2 + (i * Math.PI * 2) / DIMENSIONS.length;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
  return {
    key: d.id,
    angle,
    label: d.name,
    anchor,
    lx: anchor === 'middle' ? 0 : cos > 0 ? 14 : -14,
    ly: Math.abs(cos) < 0.2 ? (sin > 0 ? 24 : -14) : 4,
  };
});

const pt = (radius, angle) => ({ x: CX + Math.cos(angle) * radius, y: CY + Math.sin(angle) * radius });

function dimTip(row, dimKey) {
  const d = row.dims[dimKey];
  const name = offerTitle(row.offer, row.rank);
  const subs = d.subs
    .map((sub) => {
      const flag =
        sub.status === 'default'
          ? ' <i class="est">估算</i>'
          : sub.status === 'missing'
            ? ' <i class="miss">缺失</i>'
            : '';
      return `<div class="tip-row"><span>${sub.label}</span><b>${sub.display ?? '—'}</b><em>${sub.score == null ? '—' : Math.round(sub.score)}</em>${flag}</div>`;
    })
    .join('');
  return `<div class="tip-h">${name}<span>${offerCityName(row.offer)}</span></div>
    <div class="tip-s"><b>${d.score.toFixed(1)}</b> / 100 · ${DIM_MAP[dimKey].name}</div>${subs}`;
}

/** 雷达图：一份 offer 一条多边形，轴数跟着 DIMENSIONS 走 */
export function renderRadar(rows) {
  const list = rows.slice(0, 4);
  const svg = s('svg', {
    viewBox: `0 0 ${W} ${H}`,
    class: 'radar-svg',
    role: 'img',
    'aria-label': `${DIMENSIONS.length} 维雷达图`,
  });

  // 底纹：4 圈 + N 轴
  const grid = s('g', { class: 'grid' });
  for (const level of [0.25, 0.5, 0.75, 1]) {
    const points = AXES.map((a) => pt(R * level, a.angle))
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    grid.appendChild(s('polygon', { points, class: level === 1 ? 'ring ring-outer' : 'ring' }));
  }
  for (const a of AXES) {
    const p = pt(R, a.angle);
    grid.appendChild(s('line', { x1: CX, y1: CY, x2: p.x, y2: p.y, class: 'axis' }));
  }
  for (const [level, label] of [
    [0.5, '50'],
    [1, '100'],
  ]) {
    const p = pt(R * level, -Math.PI / 2);
    grid.appendChild(s('text', { x: p.x + 7, y: p.y, class: 'tick', 'text-anchor': 'start' }, label));
  }
  svg.appendChild(grid);

  // 轴标签
  for (const a of AXES) {
    const p = pt(R, a.angle);
    svg.appendChild(
      s(
        'text',
        {
          x: p.x + a.lx,
          y: p.y + a.ly,
          class: 'axis-label',
          'text-anchor': a.anchor,
        },
        a.label,
      ),
    );
  }

  // 数据层：倒序画，让第一名在最上层
  const series = s('g', { class: 'series-layer' });
  [...list].reverse().forEach((row) => {
    const color = SERIES_COLORS[list.indexOf(row) % SERIES_COLORS.length];
    const pts = AXES.map((a) => {
      const score = row.dims[a.key]?.score;
      return pt(((score ?? 0) / 100) * R, a.angle);
    });
    series.appendChild(
      s('polygon', {
        points: pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '),
        fill: color,
        'fill-opacity': 0.1,
        stroke: color,
        'stroke-width': 2,
        'stroke-linejoin': 'round',
        class: 'series',
      }),
    );
    pts.forEach((p, i) => {
      const axis = AXES[i];
      const dot = s('circle', {
        cx: p.x,
        cy: p.y,
        r: 3.6,
        fill: color,
        stroke: '#fff',
        'stroke-width': 1.8,
        class: 'vertex',
      });
      const hit = s('circle', { cx: p.x, cy: p.y, r: 13, fill: 'transparent', class: 'hit' });
      tipOn(hit, () => dimTip(row, axis.key));
      series.appendChild(dot);
      series.appendChild(hit);
    });
  });
  svg.appendChild(series);

  const legend = h(
    'div',
    { class: 'radar-legend' },
    list.map((row, i) =>
      h(
        'div',
        { class: 'lg-item' },
        h('span', { class: 'lg-dot', style: { background: SERIES_COLORS[i % SERIES_COLORS.length] } }),
        h('span', { class: 'lg-name', text: offerTitle(row.offer, row.rank) }),
        h('span', { class: 'lg-score', text: num(row.score, 1) }),
      ),
    ),
  );

  return h('div', { class: 'radar' }, svg, legend);
}
