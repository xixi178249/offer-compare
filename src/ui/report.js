import { copyText, h, ICONS, num, toast } from './dom.js';
import { store } from './store.js';
import { DIM_KEYS, rankOffers, confidenceLabel } from '../domain/scoring.js';
import { buildReport, contributionGap, reasonText, findCounterfactual } from '../domain/explain.js';
import { offerTitle, offerCityName } from '../domain/offers.js';
import { DIM_MAP } from '../data/presets.js';
import { renderRadar, SERIES_COLORS } from './radar.js';
import { renderBalance } from './balance.js';
import { calibrationCard, moneyCard } from './insight.js';
import { gapCard } from './quick.js';
import { askCard, talkCard } from './coach.js';
import { audienceBrief } from '../domain/talk.js';
import { sensitivityCard } from './sensitivity.js';
import { exportToText, downloadText, stamp, shareLink } from '../services/share.js';
import { track, EVENTS } from '../services/analytics.js';
import { APP_VERSION } from '../data/changelog.js';

const short = (t, n = 12) => (t.length > n ? `${t.slice(0, n)}…` : t);

function levelBadge(level) {
  return h('span', { class: `badge ${level.tone}`, attrs: { title: level.message } }, level.label);
}

function scoreBar(score, color) {
  return h('div', { class: 'bar' }, h('i', { style: { width: `${Math.max(2, score)}%`, background: color } }));
}

/* ------------------------------ 排名卡 ------------------------------ */

function rankCard(rows, colors) {
  return h(
    'section',
    { class: 'card rank-card' },
    h(
      'div',
      { class: 'card-h' },
      h('h3', {}, '综合排名'),
      h('span', { class: 'card-sub', text: '分数 = Σ 维度得分 × 权重' }),
    ),
    h(
      'div',
      { class: 'rank-list' },
      rows.map((r, i) =>
        h(
          'div',
          { class: `rank-row${i === 0 ? ' top' : ''}` },
          h('span', { class: 'rk-no', text: String(i + 1) }),
          h(
            'div',
            { class: 'rk-main' },
            h(
              'div',
              { class: 'rk-top' },
              h('span', { class: 'rk-name', text: offerTitle(r.offer, r.rank) }),
              h('span', { class: 'rk-city', text: offerCityName(r.offer) }),
              levelBadge(r.level),
            ),
            scoreBar(r.score, colors[i % colors.length]),
            h(
              'div',
              { class: 'rk-sub' },
              h('span', {}, `${num(r.score, 1)} 分`),
              i > 0
                ? h('span', { class: 'minus', text: `落后 ${num(r.gapToTop, 1)} 分` })
                : h('span', { class: 'plus', text: '首选' }),
              h('span', {
                attrs: {
                  title: `置信度 = 覆盖率×0.55 + 离最近名次的差距×0.25 + 填写完整度×0.2；这次最近名次差 ${num(r.nearestGap, 1)} 分`,
                },
                text: `· 置信度 ${r.confidence}（${confidenceLabel(r.confidence).text}）`,
              }),
              r.gapToBelow != null
                ? h('span', { class: 'muted', text: `· 距下一名 ${num(r.gapToBelow, 1)} 分` })
                : null,
            ),
          ),
        ),
      ),
    ),
  );
}

/* ------------------------------ 解释卡 ------------------------------ */

function explainCard(A, B, weightNorm) {
  const gapInfo = contributionGap(A, B);
  const contribs = gapInfo.items;
  const pros = contribs.filter((c) => c.contribution > 0.05).slice(0, 2);
  const cons = contribs
    .filter((c) => c.contribution < -0.05)
    .sort((a, b) => a.contribution - b.contribution)
    .slice(0, 1);
  const nameA = offerTitle(A.offer, A.rank);
  const nameB = offerTitle(B.offer, B.rank);
  const cf = findCounterfactual(A, B, weightNorm);

  const reasonList = [
    ...pros.map((c) => ({ tone: 'pro', text: reasonText(c) })),
    ...cons.map((c) => ({ tone: 'con', text: reasonText(c) })),
  ];

  const cfNode = cf
    ? h(
        'div',
        { class: 'cf' },
        h('span', { class: 'cf-ic', html: ICONS.spark }),
        h(
          'div',
          {},
          h('div', { class: 'cf-k', text: '反事实：改一个数，结论就变了' }),
          h('p', { class: 'cf-t', text: cf.text }),
        ),
      )
    : h(
        'div',
        { class: 'cf quiet' },
        h('span', { class: 'cf-ic', html: ICONS.info }),
        h(
          'div',
          {},
          h('p', {
            class: 'cf-t',
            text: '在合理区间内，单改一项参数都无法翻转结论 —— 这不是"差一点"，是结构性的差异。',
          }),
        ),
      );

  return h(
    'section',
    { class: 'card explain-card' },
    h(
      'div',
      { class: 'card-h' },
      h('h3', {}, '为什么是这个结果'),
      h('span', { class: 'card-sub', text: `对比：${short(nameA, 14)} vs ${short(nameB, 14)}` }),
    ),
    h(
      'div',
      { class: 'reasons' },
      reasonList.map((r) =>
        h(
          'div',
          { class: `reason ${r.tone}` },
          h('span', { class: 'r-ic', html: r.tone === 'pro' ? ICONS.check : ICONS.warn }),
          h('p', { text: r.text }),
        ),
      ),
    ),
    cfNode,
    h(
      'div',
      { class: 'cf-foot' },
      h('span', {
        text:
          Math.abs(gapInfo.residual) > 0.3
            ? `归因口径：维度贡献 = 归一化权重 × 维度分差；这次只覆盖 ${gapInfo.commonDims.length}/5 个维度，未覆盖的 ${Math.abs(gapInfo.residual).toFixed(1)} 分来自维度不齐（不是谁更好）。`
            : '归因口径：维度贡献 = 归一化权重 × 维度分差，合计与总分差一致。',
      }),
    ),
  );
}

/* ------------------------------ 明细表 ------------------------------ */

function matrix(rows) {
  const head = h(
    'thead',
    {},
    h(
      'tr',
      {},
      h('th', { class: 'mx-name' }, '维度 / 指标'),
      rows.map((r, i) =>
        h(
          'th',
          {},
          h('span', { class: 'th-name', text: short(offerTitle(r.offer, r.rank), 10) }),
          h('i', { class: 'th-dot', style: { background: SERIES_COLORS[i % SERIES_COLORS.length] } }),
        ),
      ),
    ),
  );

  const body = h('tbody', {});
  for (const dim of DIM_KEYS) {
    const d = DIM_MAP[dim];
    const anyScore = rows.some((r) => r.dims[dim].score != null);
    body.appendChild(
      h(
        'tr',
        { class: 'dim-tr' },
        h(
          'td',
          {},
          h('span', { class: 'dim-dot', style: { background: d.color } }),
          h('b', { text: d.name }),
          h('em', { text: `权重 ${Math.round((rows[0].weightNorm[dim] ?? 0) * 100)}%` }),
        ),
        rows.map((r) => {
          const s = r.dims[dim].score;
          return h(
            'td',
            {},
            s == null
              ? h('span', { class: 'na', text: '剔除' })
              : h(
                  'span',
                  { class: 'mx-score' },
                  h('b', { text: num(s, 1) }),
                  h('i', { class: 'mx-mini' }, h('u', { style: { width: `${s}%`, background: d.color } })),
                ),
          );
        }),
      ),
    );
    if (!anyScore) continue;
    const subs = rows[0].dims[dim].subs;
    for (const sub of subs) {
      body.appendChild(
        h(
          'tr',
          { class: 'sub-tr' },
          h('td', {}, h('span', { class: 'sub-label', text: sub.label })),
          rows.map((r) => {
            const s = r.dims[dim].subs.find((x) => x.key === sub.key);
            if (!s) return h('td', {}, '—');
            const tag =
              s.status === 'default'
                ? h('i', { class: 'tag est', text: '估' })
                : s.status === 'missing'
                  ? h('i', { class: 'tag miss', text: '缺' })
                  : null;
            return h(
              'td',
              {},
              h(
                'span',
                { class: 'sub-val' },
                h('span', { class: 'sv-text', text: s.display ?? '—' }),
                s.score == null ? null : h('span', { class: 'sv-score', text: String(Math.round(s.score)) }),
                tag,
              ),
            );
          }),
        ),
      );
    }
  }

  const table = h('table', { class: 'mx' }, head, body);
  const btn = h('button', { class: 'chip', attrs: { type: 'button' }, text: '展开子指标' });
  btn.addEventListener('click', () => {
    const on = table.classList.toggle('expand');
    btn.textContent = on ? '收起子指标' : '展开子指标';
  });

  return h(
    'section',
    { class: 'card table-card' },
    h('div', { class: 'card-h' }, h('h3', {}, '维度与指标明细'), h('div', { class: 'card-tools' }, btn)),
    h('div', { class: 'table-wrap' }, table),
    h(
      'p',
      { class: 'table-foot' },
      '「估」= 用城市中位数补齐，参与打分但置信度打折；「缺」= 无依据，该子指标退出计算。',
    ),
  );
}

/* ------------------------------ 报告页 ------------------------------ */

export function renderReport(root) {
  const state = store.state;
  const ranked = rankOffers(state.offers, state.weights);
  const rows = ranked.rows;

  if (!rows.length) {
    const skipped = ranked.skipped ?? [];
    root.append(
      h(
        'div',
        { class: 'card empty' },
        h('h3', {}, skipped.length ? '这些 Offer 还没有月薪' : '还没有可比较的 Offer'),
        h(
          'p',
          {},
          skipped.length
            ? `${skipped.map((r) => `「${offerTitle(r.offer, 0)}」`).join('、')} 缺月薪，未参与排名。月薪是这套模型的锚点，缺了不猜——补齐后会自动加入比较。`
            : '回到第一步，至少填一份 Offer 的月薪。',
        ),
        h('button', {
          class: 'btn primary',
          attrs: { type: 'button' },
          text: '去填写',
          on: { click: () => store.setStep(1) },
        }),
      ),
    );
    return;
  }

  const report = buildReport(ranked, state.weights);
  const weights = state.weights;

  /* 打印时才显示的表头：标题 + 生成日期 */
  const printHead = h(
    'div',
    { class: 'print-head' },
    h('b', {}, '城市 Offer 决策对比'),
    h('span', {}, `${new Date().toLocaleDateString('zh-CN')} · 由 Offer Compare 依据填写数据计算，非预测`),
  );

  /* 头部 */
  const head = h(
    'header',
    { class: 'rep-head' },
    h('p', { class: 'eyebrow', text: 'STEP 4 / 4 · 分析结果' }),
    h('h1', {}, report.headline),
    h('p', { class: 'lede' }, report.summary || '下面是每个维度是怎么算出来的，以及什么条件下结论会翻转。'),
    h(
      'div',
      { class: 'head-badges' },
      h('span', { class: `badge ${report.A.level.tone}` }, `${report.A.level.label} · ${report.A.level.code}`),
      h(
        'span',
        { class: 'badge info' },
        `置信度 ${report.A.confidence} · ${confidenceLabel(report.A.confidence).text}`,
      ),
      report.isTie ? h('span', { class: 'badge warn' }, `前两名仅差 ${report.margin.toFixed(1)} 分`) : null,
      h(
        'span',
        { class: 'badge gray' },
        `${rows.length} 份参与比较${(ranked.skipped ?? []).length ? ` · ${ranked.skipped.length} 份缺月薪` : ''} · ${DIM_KEYS.length} 个维度`,
      ),
    ),
  );

  /* 排名 + 雷达 */
  const grid = h(
    'div',
    { class: 'rep-grid' },
    rankCard(rows, SERIES_COLORS),
    h(
      'section',
      { class: 'card radar-card' },
      h(
        'div',
        { class: 'card-h' },
        h('h3', {}, '五维雷达'),
        h('span', { class: 'card-sub', text: '同一把尺子，看谁在哪一维凸出' }),
      ),
      renderRadar(rows),
    ),
  );

  /* 缺月薪的 Offer：列出来，但不给分 */
  const skipped = ranked.skipped ?? [];
  const skippedNode = skipped.length
    ? h(
        'section',
        { class: 'card skip-card' },
        h(
          'div',
          { class: 'card-h' },
          h('h3', {}, '未参与比较'),
          h('span', { class: 'card-sub', text: '缺月薪 = 缺锚点，不给一个看起来精确的分数' }),
        ),
        h(
          'ul',
          { class: 'skip-list' },
          ...skipped.map((r) =>
            h(
              'li',
              {},
              h('b', { text: offerTitle(r.offer, 0) }),
              h('span', {
                class: 'skip-meta',
                text: `${offerCityName(r.offer)} · 完整度 ${Math.round(r.completeness * 100)}%`,
              }),
              h('span', { class: 'skip-tag', text: '缺月薪' }),
            ),
          ),
        ),
        h('p', { class: 'skip-foot', text: '补齐月薪后会自动进入排名；其余维度已经填了的数据不会丢。' }),
      )
    : null;

  /* 天平：可切换对比双方 */
  let pair = (state.pair || []).filter((id) => rows.some((r) => r.offer.id === id));
  if (pair.length !== 2) pair = rows.slice(0, 2).map((r) => r.offer.id);
  const rowA = rows.find((r) => r.offer.id === pair[0]) || rows[0];
  const rowB = rows.find((r) => r.offer.id === pair[1]) || rows[1];

  let balanceNode = null;
  let explainNode = null;
  let moneyNode = null;
  if (rowA && rowB) {
    const pick = (current, other, onPick) => {
      const sel = h('select', { class: 'inp sel slim' });
      for (const r of rows) {
        if (rows.length > 2 && r.offer.id === other.offer.id) continue;
        sel.appendChild(h('option', { value: r.offer.id, text: short(offerTitle(r.offer, r.rank), 14) }));
      }
      sel.value = current.offer.id;
      sel.addEventListener('change', () => {
        if (sel.value === other.offer.id) {
          toast('左右不能是同一份 Offer');
          sel.value = current.offer.id;
          return;
        }
        onPick(sel.value);
      });
      return sel;
    };
    const selA = pick(rowA, rowB, (id) => store.setPair([id, rowB.offer.id]));
    const selB = pick(rowB, rowA, (id) => store.setPair([rowA.offer.id, id]));
    balanceNode = h(
      'section',
      { class: 'card balance-card' },
      h(
        'div',
        { class: 'card-h' },
        h('h3', {}, '决策天平'),
        h('div', { class: 'card-tools pair-tools' }, selA, h('span', { class: 'vs', text: 'VS' }), selB),
      ),
      renderBalance(rowA, rowB),
    );
    explainNode = explainCard(rowA, rowB, weights);
    moneyNode = moneyCard(rowA, rowB, weights);
  }

  /* 置信度 / 警告 / 非量化 */
  const side = h(
    'section',
    { class: 'card side-card' },
    h('div', { class: 'card-h' }, h('h3', {}, '可信度与边界')),
    h(
      'div',
      { class: 'conf-block' },
      h('div', { class: 'conf-num' }, h('b', { text: String(report.A.confidence) }), h('span', {}, '/100')),
      h(
        'div',
        { class: 'conf-meta' },
        h('b', { text: `置信度${confidenceLabel(report.A.confidence).text}` }),
        h('span', { text: report.A.level.message }),
      ),
    ),
    report.warnings.length
      ? h(
          'ul',
          { class: 'warn-list' },
          report.warnings.map((w) =>
            h(
              'li',
              { class: `w-${w.tone}` },
              h('span', { class: 'w-ic', html: w.tone === 'warn' ? ICONS.warn : ICONS.info }),
              h('p', { text: w.text }),
            ),
          ),
        )
      : h('p', { class: 'muted', text: '没有任何估算或缺失，所有维度都来自你填的数据。' }),
    report.nonQuant.length
      ? h(
          'div',
          { class: 'nonquant' },
          h('div', { class: 'nq-k', text: '没进模型、但必须自己想的' }),
          h(
            'ul',
            {},
            report.nonQuant.map((t) => h('li', { text: t })),
          ),
          h('p', { class: 'nq-note', text: '落户、买房资格、家庭距离、行业周期这些无法量化，系统不给分，只提醒。' }),
        )
      : null,
  );

  const grid2 = h('div', { class: 'rep-grid2' }, explainNode, side);

  /* 表格 */
  const table = matrix(rows);

  /* 底部动作 */
  const shareBtn = h('button', {
    class: 'btn ghost',
    attrs: { type: 'button' },
    text: '复制分享链接',
    on: {
      click: async () => {
        const link = shareLink(state, APP_VERSION);
        const okay = await copyText(link);
        toast(okay ? '链接已复制：对方打开就是只读的同一份结果' : '复制失败了，可以手动选中地址栏');
        track(EVENTS.copySummary, { what: 'share' });
      },
    },
  });

  const copyShotBtn = h(
    'button',
    {
      class: 'btn ghost',
      attrs: { type: 'button', title: '把「给父母」那段话复制出来，再用「打印 / 存 PDF」整页存图' },
      on: {
        click: async () => {
          const brief = audienceBrief(report, 'parents');
          const lines = [brief.headline, ...brief.points.map((x) => '· ' + x.text), brief.caveat];
          const okay = await copyText(lines.filter(Boolean).join('\n'));
          toast(okay ? '「给父母」那段话已复制，截图用「打印 / 存 PDF」' : '复制失败，请手动选择文本');
        },
      },
    },
    h('span', { class: 'btn-ic', html: ICONS.copy }),
    h('span', { text: '分享给父母（截图）' }),
  );
  const actions = h(
    'div',
    { class: 'rep-actions' },
    h(
      'button',
      {
        class: 'btn ghost',
        attrs: { type: 'button', title: '导出一份 JSON：换设备恢复，或者发给帮你做测试的人' },
        on: {
          click: () => {
            downloadText(
              exportToText(state, { rows, margin: report.margin, isTie: report.isTie }, APP_VERSION),
              'offer-compare-' + stamp() + '.json',
            );
            track(EVENTS.exportData, { offers: rows.length });
            toast('已导出：表、权重和这次的排名都在里面');
          },
        },
      },
      h('span', { class: 'btn-ic', html: ICONS.download || ICONS.copy }),
      h('span', { text: '导出数据' }),
    ),
    h(
      'button',
      {
        class: 'btn ghost',
        attrs: { type: 'button' },
        on: {
          click: () => {
            const lines = [
              report.headline,
              '',
              ...rows.map(
                (r, i) =>
                  `${i + 1}. ${offerTitle(r.offer, r.rank)}（${offerCityName(r.offer)}）${r.score.toFixed(1)} 分`,
              ),
              '',
              '为什么：',
              ...report.reasons.map((r) => `· ${r.text}`),
              report.counterfactual ? `· ${report.counterfactual.text}` : '',
              '',
              '（由 Offer Compare 依据填写数据计算，非预测）',
            ].filter(Boolean);
            const text = lines.join('\n');
            navigator.clipboard?.writeText(text).then(
              () => toast('报告摘要已复制'),
              () => toast('复制失败，请手动选择文本'),
            );
          },
        },
      },
      h('span', { class: 'btn-ic', html: ICONS.copy }),
      h('span', { text: '复制摘要' }),
    ),
    shareBtn,
    copyShotBtn,
    store.state.readOnly
      ? null
      : h(
          'button',
          { class: 'btn ghost', attrs: { type: 'button' }, on: { click: () => store.setStep(1) } },
          h('span', { text: '调整输入' }),
        ),
    store.state.readOnly
      ? null
      : h(
          'button',
          { class: 'btn ghost', attrs: { type: 'button' }, on: { click: () => store.setStep(2) } },
          h('span', { text: '改权重' }),
        ),
    h(
      'button',
      { class: 'btn ghost print-only-btn', attrs: { type: 'button' }, on: { click: () => window.print() } },
      h('span', { class: 'btn-ic', html: ICONS.print || '' }),
      h('span', { text: '打印 / 存 PDF' }),
    ),
  );

  const shareNote = h('p', {
    class: 'share-note',
    text: '分享链接里编码了这几份 Offer 的原始数字（含薪资），对方打开会重算出同样的结果。要发到群里，先想想这些数字能不能给别人看。',
  });

  const gapNode = gapCard(report);
  const askNode = askCard(state, report);
  const talkNode = talkCard(state, report);
  const sensNode = sensitivityCard(state, report);

  root.append(
    ...[
      printHead,
      head,
      gapNode,
      calibrationCard(state),
      grid,
      skippedNode,
      balanceNode,
      grid2,
      moneyNode,
      sensNode,
      table,
      askNode,
      talkNode,
      actions,
      shareNote,
    ].filter(Boolean),
  );
}
