/**
 * UI 冒烟：开一个 headless Edge，把四步走一遍，检查关键结构还在、控制台没有报错。
 * 用法：npm run smoke        （需要本地 dev/preview 服务在跑）
 *      OC_URL=http://localhost:4173 npm run smoke
 */
import { launch } from './lib/cdp.mjs';
import { PROFILE_PAIRS } from '../src/data/profiles.js';
import { DIMENSIONS } from '../src/data/presets.js';
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const BASE = process.env.OC_URL || 'http://localhost:5273';
let nav = 0;
const stepUrl = (n) => `${BASE}/?f=${Date.now()}&n=${(nav += 1)}#step=${n}`;
const fails = [];
const checks = [];

function ok(name, cond, detail = '') {
  checks.push({ name, ok: !!cond, detail });
  if (!cond) fails.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

const page = await launch({ width: 1440, height: 900 });
try {
  /* 第 1 步：录入 */
  await page.goto(stepUrl(1));
  const step1 = await page.evalJs(`(() => ({
    banner: (document.querySelector('.banner')?.textContent || '').trim().length,
    cards: document.querySelectorAll('.oc').length,
    chips: document.querySelectorAll('.chip').length,
    stepper: document.querySelectorAll('.step-btn').length,
    quick: document.querySelectorAll('.quick-row').length,
    quickDisabled: document.querySelector('.quick-go')?.disabled,
    ver: document.querySelector('.ver-no')?.textContent || '',
  }))()`);
  ok('首屏有说明条', step1.banner > 10, `banner 文本 ${step1.banner} 字`);
  ok('第 1 步至少两张 Offer 卡', step1.cards >= 2, `实际 ${step1.cards}`);
  ok('工具栏有快捷 chip', step1.chips >= 3, `实际 ${step1.chips}`);
  ok('顶部四步导航齐全', step1.stepper >= 4, `实际 ${step1.stepper}`);
  ok('第一屏有「只填三样」入口', step1.quick >= 2, `实际 ${step1.quick} 行`);
  ok('示例数据下三格入口直接可用', step1.quickDisabled === false, `disabled=${step1.quickDisabled}`);

  /* 体验模式：没有预填，月薪空着时按钮必须是禁用的 */
  await page.goto(`${BASE}/?f=${Date.now()}&n=${(nav += 1)}&test=1#step=1`);
  const test1 = await page.evalJs(`(() => ({
    quick: document.querySelectorAll('.quick-row').length,
    disabled: document.querySelector('.quick-go')?.disabled,
    cards: document.querySelectorAll('.oc').length,
  }))()`);
  ok('体验模式也有三格入口', test1.quick === 2, `实际 ${test1.quick}`);
  ok('体验模式月薪没填时按钮禁用', test1.disabled === true, `disabled=${test1.disabled}`);
  ok('体验模式不预填示例', test1.cards === 2, `实际 ${test1.cards} 张卡`);
  ok('页脚版本与 package.json 一致', step1.ver === `v${pkg.version}`, `页脚 ${step1.ver}，package ${pkg.version}`);

  /* 第 2 步：权重 */
  await page.goto(stepUrl(2));
  const step2 = await page.evalJs(`(() => ({
    rows: document.querySelectorAll('.w-row').length,
    sliders: document.querySelectorAll('.range').length,
    personas: document.querySelectorAll('[data-persona]').length || document.querySelectorAll('.persona').length,
  }))()`);
  ok('第 2 步每个维度一条权重', step2.rows === DIMENSIONS.length, `实际 ${step2.rows}，应为 ${DIMENSIONS.length}`);
  ok('滑块数量与维度一致', step2.sliders === DIMENSIONS.length, `实际 ${step2.sliders}`);

  /* 第 3 步：校准 */
  await page.goto(stepUrl(3));
  const step3 = await page.evalJs(`(() => ({
    cards: document.querySelectorAll('.prof-card').length,
    dots: document.querySelectorAll('.pdot').length,
    arena: document.querySelectorAll('.calib-arena').length,
    probe: (document.querySelector('.calib-probe, .prof-probe, .vs-mid, .ptext')?.textContent || '').trim().length,
  }))()`);
  ok('校准页一次只问一轮（两张卡）', step3.cards === 2, `实际 ${step3.cards}`);
  ok('校准页有题干', step3.probe > 4, `题干 ${step3.probe} 字`);
  ok('进度点与题库长度一致', step3.dots === PROFILE_PAIRS.length, `实际 ${step3.dots}，应为 ${PROFILE_PAIRS.length}`);
  ok('校准区渲染出来了', step3.arena === 1, `实际 ${step3.arena}`);

  /* 第 4 步：报告 */
  await page.goto(stepUrl(4));
  const step4 = await page.evalJs(`(() => ({
    polygons: document.querySelectorAll('svg polygon').length,
    actions: document.querySelectorAll('.rep-actions button').length,
    questions: document.querySelectorAll('.q-line').length,
    tabs: document.querySelectorAll('.talk-tabs .seg-btn').length,
    money: document.querySelectorAll('.neg-num').length,
    chips: document.querySelectorAll('.mx-tag, .src-chip').length,
    svg: document.querySelectorAll('svg').length,
  }))()`);
  ok('报告页画了雷达/天平', step4.svg >= 2, `实际 ${step4.svg} 个 svg`);
  ok('雷达有多边形', step4.polygons >= 1, `实际 ${step4.polygons}`);
  ok('底部动作按钮齐全', step4.actions >= 4, `实际 ${step4.actions}`);
  ok('问题清单至少 3 条', step4.questions >= 3, `实际 ${step4.questions}`);
  ok('三种受众切换在', step4.tabs === 3, `实际 ${step4.tabs}`);
  ok('谈薪数字在', step4.money >= 1, `实际 ${step4.money}`);

  /* 示例数据下的结果页：应该有「还差什么」卡 */
  await page.goto(`${BASE}/?f=${Date.now()}&n=${(nav += 1)}#step=4&demo=full&calib=demo`);
  const demo4 = await page.evalJs(`(() => ({
    gap: document.querySelectorAll('.gap-card').length,
    tags: document.querySelectorAll('.gap-tag').length,
    lede: (document.querySelector('.gap-lede')?.textContent || '').trim().length,
  }))()`);
  ok('示例数据下结果页有「还差什么」卡', demo4.gap === 1, `实际 ${demo4.gap}`);
  ok('缺口卡列出了估算/缺失项', demo4.tags >= 2, `实际 ${demo4.tags} 个标签`);
  ok('缺口卡有说明文字', demo4.lede > 10, `${demo4.lede} 字`);

  /* 点一下「复制分享链接」：这条以前会抛 copyText is not defined */
  const copyTry = await page.evalJs(`(async () => {
    const btn = [...document.querySelectorAll('.rep-actions button')].find((b) => b.textContent.includes('复制分享链接'));
    if (!btn) return { found: false };
    btn.click();
    await new Promise((r) => setTimeout(r, 400));
    const t = document.querySelector('.toast, #toast');
    return { found: true, toast: t ? (t.textContent || '').trim().length : 0 };
  })()`);
  ok('分享按钮点得动', copyTry.found, copyTry.found ? '' : '没找到按钮');
  ok('点完有提示（成功或失败都要说话）', (copyTry.toast || 0) > 2, `提示文本 ${copyTry.toast} 字`);

  /* 只读分享链接：拿一份自己生成的 token 打开 */
  const link = await page.evalJs(`(async () => {
    const share = await import('/src/services/share.js');
    const storeMod = await import('/src/ui/store.js');
    const s = storeMod.store.state;
    return location.origin + location.pathname + '#r=' + encodeURIComponent(share.encodeShare(s, 'smoke'));
  })()`);
  await page.goto(link);
  const shared = await page.evalJs(`(() => ({
    banner: document.querySelectorAll('.banner.shared').length,
    edits: [...document.querySelectorAll('.rep-actions button')].map((b) => b.textContent.trim()).filter((t) => /调整输入|改权重/.test(t)).length,
  }))()`);
  ok('分享链接打开后是只读', shared.banner === 1, `banner ${shared.banner}`);
  ok('只读时隐藏可编辑按钮', shared.edits === 0, `还剩 ${shared.edits} 个`);

  ok('控制台没有报错', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
} finally {
  await page.close();
}

for (const c of checks) console.log(`${c.ok ? '✓' : '✗'} ${c.name}${c.detail ? `（${c.detail}）` : ''}`);
console.log(`\n${checks.filter((c) => c.ok).length} / ${checks.length} 通过`);
if (fails.length) {
  console.log(`\n失败项：\n- ${fails.join('\n- ')}`);
  process.exit(1);
}
