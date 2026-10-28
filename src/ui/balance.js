import { h, svgEl as s } from './dom.js';
import { tipOn } from './tip.js';
import { DIM_KEYS } from '../domain/scoring.js';
import { DIM_MAP } from '../data/presets.js';
import { offerTitle } from '../domain/offers.js';

const W = 640;
const H = 382;
const PX = 320;
const PY = 104;
const HALF = 218;
const ROPE = 60;
const KOEF = 0.54;
const BLOCK_W = 86;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const short = (text, n = 11) => (text.length > n ? `${text.slice(0, n)}…` : text);

function pan(row, dir, angle) {
  const rad = (angle * Math.PI) / 180;
  const endX = PX + dir * HALF * Math.cos(rad);
  const endY = PY + dir * HALF * Math.sin(rad);
  const plateY = endY + ROPE;
  const g = s('g', { class: 'pan' });

  g.appendChild(s('line', { x1: endX - 26, y1: endY, x2: endX - 26, y2: plateY, class: 'rope' }));
  g.appendChild(s('line', { x1: endX + 26, y1: endY, x2: endX + 26, y2: plateY, class: 'rope' }));

  // 色块：高度 = 权重 × 维度得分，堆叠在托盘上
  const blocks = [];
  let cursor = plateY - 4;
  for (const dim of DIM_KEYS) {
    const weight = row.usedWeights[dim] ?? 0;
    const score = row.dims[dim]?.score;
    if (!weight || score == null) continue;
    const contrib = weight * score;
    const bh = Math.max(3, contrib * KOEF);
    const y = cursor - bh;
    const block = s('rect', {
      x: endX - BLOCK_W / 2,
      y,
      width: BLOCK_W,
      height: bh,
      rx: 3,
      fill: DIM_MAP[dim].color,
      'fill-opacity': 0.92,
      class: 'block',
    });
    tipOn(
      block,
      () =>
        `<div class="tip-h">${DIM_MAP[dim].name}<span>${offerTitle(row.offer, row.rank)}</span></div>
         <div class="tip-s">权重 ${Math.round(weight * 100)}% × 得分 ${score.toFixed(1)} = <b>${contrib.toFixed(1)}</b></div>`,
    );
    if (bh >= 15) {
      block.appendChild(
        s(
          'text',
          { x: endX, y: y + bh / 2 + 3.4, class: 'block-label', 'text-anchor': 'middle' },
          `${DIM_MAP[dim].short} ${Math.round(score)}`,
        ),
      );
    }
    blocks.push(block);
    cursor = y - 2;
  }
  g.append(...blocks);

  g.appendChild(s('rect', { x: endX - 52, y: plateY, width: 104, height: 8, rx: 4, class: 'plate' }));
  g.appendChild(
    s(
      'text',
      { x: endX, y: plateY + 26, class: 'pan-name', 'text-anchor': 'middle' },
      short(offerTitle(row.offer, row.rank)),
    ),
  );
  g.appendChild(
    s('text', { x: endX, y: plateY + 44, class: 'pan-score', 'text-anchor': 'middle' }, `${row.score.toFixed(1)} 分`),
  );
  return g;
}

/** 决策天平：横梁倾斜角 = 分差，吊盘上堆"权重 × 得分"的色块 */
export function renderBalance(A, B) {
  const delta = A.score - B.score;
  const angle = clamp((B.score - A.score) * 1.4, -11, 11);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'balance-svg', role: 'img', 'aria-label': '决策天平' });

  svg.appendChild(s('line', { x1: PX, y1: PY + 4, x2: PX, y2: 318, class: 'post' }));
  svg.appendChild(s('ellipse', { cx: PX, cy: 322, rx: 54, ry: 9, class: 'base' }));
  svg.appendChild(
    s('polygon', { points: `${PX - 11},${PY + 5} ${PX + 11},${PY + 5} ${PX},${PY - 7}`, class: 'pivot' }),
  );

  const beam = s('g', { transform: `rotate(${angle.toFixed(2)} ${PX} ${PY})` });
  beam.appendChild(
    s('rect', { x: PX - HALF - 6, y: PY - 4.5, width: (HALF + 6) * 2, height: 9, rx: 4.5, class: 'beam' }),
  );
  svg.appendChild(beam);

  svg.appendChild(pan(A, -1, angle));
  svg.appendChild(pan(B, 1, angle));

  const winner = delta >= 0 ? A : B;
  const winnerName = offerTitle(winner.offer, winner.rank);
  svg.appendChild(
    s('text', { x: PX, y: PY - 30, class: 'delta-num', 'text-anchor': 'middle' }, `${Math.abs(delta).toFixed(1)} 分`),
  );
  svg.appendChild(
    s(
      'text',
      { x: PX, y: PY - 12, class: 'delta-cap', 'text-anchor': 'middle' },
      delta >= 0 ? '← 左侧更优' : '右侧更优 →',
    ),
  );
  svg.appendChild(
    s(
      'text',
      { x: PX, y: 356, class: 'balance-note', 'text-anchor': 'middle' },
      `色块面积 = 权重 × 维度得分，合计即综合分（${short(winnerName, 14)} 更优）`,
    ),
  );

  return h('div', { class: 'balance' }, svg);
}
