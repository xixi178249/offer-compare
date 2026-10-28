import { DEFAULT_WEIGHTS, DEMO_OFFERS, DEMO_OFFERS_PARTIAL } from '../data/presets.js';
import { PROFILE_PAIRS, PROFILE_VERSION } from '../data/profiles.js';
import { decodeShare } from '../services/share.js';
import { createOffer } from '../domain/offers.js';
import { fitWeights, consistencyOf } from '../domain/calibrate.js';

const STEPS = [1, 2, 3, 4];

/**
 * 体验 / 实测模式（?test=1）：
 *   - 不预填示例，开局就是两张空表；
 *   - 用自己的存档键，不碰你平时的数据。
 * 把 ...?test=1 发给被测的人，他看到的是一个干净的空白应用。
 */
function detectTestMode() {
  try {
    if (new URLSearchParams(location.search).get('test') === '1') return true;
    return new URLSearchParams(location.hash.replace(/^#/, '')).get('test') === '1';
  } catch {
    return false;
  }
}

export const TEST_MODE = detectTestMode();
const KEY = TEST_MODE ? 'offer-compare:v2:test' : 'offer-compare:v2';
const LEGACY_KEY = 'offer-compare:v1';

function emptyElicit() {
  return { choices: [], done: false, accuracy: null, consistency: null, samples: 0, version: PROFILE_VERSION };
}

function initialState() {
  return {
    step: 1,
    offers: TEST_MODE
      ? [createOffer({ cityId: 'hangzhou' }, 't1'), createOffer({ cityId: 'shenzhen' }, 't2')]
      : DEMO_OFFERS.map((o) => createOffer(o)),
    selfWeights: { ...DEFAULT_WEIGHTS },
    fittedWeights: null,
    weightSource: 'self',
    weights: { ...DEFAULT_WEIGHTS },
    persona: 'balanced',
    pair: null,
    demo: TEST_MODE ? 'test' : 'full',
    readOnly: false,
    elicit: emptyElicit(),
  };
}

function normalize(saved) {
  const base = initialState();
  if (!saved || typeof saved !== 'object' || !Array.isArray(saved.offers)) return base;
  const offers = saved.offers
    .filter((o) => o && typeof o === 'object')
    .slice(0, 4)
    .map((o) => createOffer(o));
  if (offers.length < 2) return base;

  const selfWeights = { ...base.selfWeights, ...(saved.selfWeights || saved.weights || {}) };
  const fittedWeights = saved.fittedWeights ? { ...saved.fittedWeights } : null;
  const state = {
    ...base,
    step: STEPS.includes(saved.step) ? saved.step : 1,
    offers,
    selfWeights,
    fittedWeights,
    weightSource: saved.weightSource === 'fitted' && fittedWeights ? 'fitted' : 'self',
    persona: saved.persona || 'custom',
    pair: Array.isArray(saved.pair) ? saved.pair : null,
    demo: saved.demo || 'custom',
    elicit: {
      ...emptyElicit(),
      ...(saved.elicit || {}),
      choices: Array.isArray(saved.elicit?.choices) ? saved.elicit.choices : [],
    },
  };
  state.weights = { ...(state.weightSource === 'fitted' ? fittedWeights : selfWeights) };

  // 题库升级或题目数量对不上：旧的选择记录不可比，清掉并留个标记让界面提示重测。
  // 不清就是"用旧题算新权重"，比没有更糟。
  if (state.elicit.version !== PROFILE_VERSION || state.elicit.choices.length > PROFILE_PAIRS.length) {
    state.elicit = { ...emptyElicit(), stale: true };
    state.fittedWeights = null;
    if (state.weightSource === 'fitted') {
      state.weightSource = 'self';
      state.weights = { ...state.selfWeights };
    }
  }
  return state;
}

/** 允许用链接直达某个步骤：index.html#step=3&demo=partial；#r=<分享串> 进只读模式 */
function applyHash(state) {
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));

  // 别人分享来的结果：只读。装进来是为了让对面看到"同一份数据、同一套算法"算出的结论，
  // 不是让他改我的表。
  const shared = params.get('r');
  if (shared) {
    const res = decodeShare(shared);
    if (res.ok) {
      state.offers = res.data.offers.map((o) => createOffer(o));
      if (res.data.selfWeights) state.selfWeights = { ...state.selfWeights, ...res.data.selfWeights };
      if (res.data.fittedWeights) state.fittedWeights = { ...res.data.fittedWeights };
      state.weightSource = res.data.fittedWeights ? 'fitted' : 'self';
      state.weights = { ...(state.weightSource === 'fitted' ? state.fittedWeights : state.selfWeights) };
      state.readOnly = true;
      state.demo = 'shared';
      state.step = 4;
    }
  }
  const demo = params.get('demo');
  if (demo === 'full' || demo === 'partial') {
    const list = demo === 'partial' ? DEMO_OFFERS_PARTIAL : DEMO_OFFERS;
    state.offers = list.map((o) => createOffer(o));
    state.demo = demo;
    state.pair = null;
  }
  const step = Number(params.get('step'));
  if (STEPS.includes(step)) state.step = step;

  // 截图 / 演示用：直接给出一份"已完成校准"的状态（内容一致，故一致率 100%）
  if (params.get('calib') === 'demo') {
    // 假设这个人嘴上说均衡，真实取舍偏生活：收入 22 / 时间 42 / 居住 28 / 成长 8
    const util = (x) => x.income * 22 + x.time * 42 + x.living * 28 + x.growth * 8;
    const choices = PROFILE_PAIRS.map((p) => ({
      id: p.id,
      a: p.a,
      b: p.b,
      pick: util(p.a) >= util(p.b) ? 'a' : 'b',
    }));
    const fitted = fitWeights(choices, state.selfWeights || DEFAULT_WEIGHTS);
    state.fittedWeights = fitted.weights;
    state.weightSource = 'fitted';
    state.weights = { ...fitted.weights };
    state.elicit = {
      choices,
      done: true,
      accuracy: fitted.accuracy,
      consistency: consistencyOf(choices),
      samples: fitted.samples,
    };
  }

  return state;
}

/** 老存档（v1）只有 weights，没有自评/实测之分：迁移时当成自评，然后清掉旧键 */
function readLegacy() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    localStorage.removeItem(LEGACY_KEY);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return applyHash(normalize(JSON.parse(raw)));
    const legacy = TEST_MODE ? null : readLegacy();
    const state = applyHash(legacy ? normalize(legacy) : initialState());
    if (legacy) localStorage.setItem(KEY, JSON.stringify(state));
    return state;
  } catch {
    return applyHash(initialState());
  }
}

const listeners = new Set();

export const store = {
  state: read(),

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  notify(reason) {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
    } catch {
      /* 隐私模式忽略 */
    }
    for (const fn of listeners) fn(this.state, reason);
  },

  persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
    } catch {
      /* ignore */
    }
  },

  /** 结构变化：需要整体重绘 */
  commit(reason = 'structure') {
    this.notify(reason);
  },

  setStep(step) {
    this.state.step = STEPS.includes(step) ? step : 1;
    this.commit('step');
    try {
      history.replaceState(null, '', `#step=${this.state.step}`);
    } catch {
      /* file:// 下忽略 */
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  getOffer(id) {
    return this.state.offers.find((o) => o.id === id);
  },

  /** 输入过程中的轻量更新：不重绘，避免输入框失焦 */
  patchOffer(id, patch) {
    const offer = this.getOffer(id);
    if (!offer) return;
    Object.assign(offer, patch);
    this.persist();
    document.dispatchEvent(new Event('offer-change'));
  },

  addOffer(patch) {
    if (this.state.offers.length >= 4) return false;
    this.state.offers.push(createOffer(patch || {}));
    this.state.demo = 'custom';
    this.commit('structure');
    return true;
  },

  removeOffer(id) {
    if (this.state.offers.length <= 2) return false;
    this.state.offers = this.state.offers.filter((o) => o.id !== id);
    if (this.state.pair) this.state.pair = this.state.pair.filter((p) => p !== id);
    this.state.demo = 'custom';
    this.commit('structure');
    return true;
  },

  /* --------------------------- 权重 --------------------------- */

  syncWeights() {
    const src =
      this.state.weightSource === 'fitted' && this.state.fittedWeights
        ? this.state.fittedWeights
        : this.state.selfWeights;
    this.state.weights = { ...src };
  },

  setWeights(weights, persona = 'custom') {
    this.state.selfWeights = { ...weights };
    this.state.weightSource = 'self';
    this.state.persona = persona;
    this.syncWeights();
    this.commit('weights');
  },

  /** 拖动滑块时用：只写状态，不触发重绘 */
  patchWeights(weights, persona = 'custom') {
    this.state.selfWeights = { ...weights };
    this.state.weightSource = 'self';
    this.state.persona = persona;
    this.syncWeights();
    this.persist();
  },

  setWeightSource(src) {
    if (src === 'fitted' && !this.state.fittedWeights) return false;
    this.state.weightSource = src === 'fitted' ? 'fitted' : 'self';
    this.syncWeights();
    this.commit('weights');
    return true;
  },

  /* ------------------------- 权重校准 ------------------------- */

  recordChoice(choice) {
    this.state.elicit.choices.push(choice);
    this.persist();
    this.commit('calibrate');
  },

  /** 最后一个选择：把"记录 + 出结果"合成一次提交，避免中间那帧渲染到不存在的题目 */
  completeCalibration(choice, fitted, consistency) {
    this.state.elicit.choices.push(choice);
    const e = this.state.elicit;
    e.done = true;
    e.accuracy = fitted.accuracy;
    e.samples = fitted.samples;
    e.consistency = consistency;
    this.state.fittedWeights = { ...fitted.weights };
    this.state.weightSource = 'fitted';
    this.syncWeights();
    this.state.step = 4;
    this.persist();
    this.commit('step');
    try {
      history.replaceState(null, '', '#step=4');
    } catch {
      /* file:// 下忽略 */
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  setElicitResult(fitted, consistency) {
    const e = this.state.elicit;
    e.done = true;
    e.accuracy = fitted.accuracy;
    e.samples = fitted.samples;
    e.consistency = consistency;
    this.state.fittedWeights = { ...fitted.weights };
    this.state.weightSource = 'fitted';
    this.syncWeights();
    this.commit('weights');
  },

  resetCalibration() {
    this.state.elicit = emptyElicit();
    this.state.fittedWeights = null;
    this.state.weightSource = 'self';
    this.syncWeights();
    this.commit('calibrate');
  },

  setPair(pair) {
    this.state.pair = pair;
    this.commit('pair');
  },

  loadDemo(kind) {
    // 实测模式不载入示例：一是避免把示例当成自己的数据，二是防止覆盖陌生人的填写
    if (TEST_MODE) return false;
    const list = kind === 'partial' ? DEMO_OFFERS_PARTIAL : DEMO_OFFERS;
    this.state.offers = list.map((o) => createOffer(o));
    this.state.demo = kind;
    this.state.pair = null;
    this.commit('structure');
  },

  /** 导入：用一份校验过的数据替换当前状态（两个以上 offer 才算数） */
  importState(data) {
    if (!data || !Array.isArray(data.offers) || data.offers.length < 2) return false;
    this.state.offers = data.offers.map((o) => createOffer(o));
    if (data.selfWeights) this.state.selfWeights = { ...this.state.selfWeights, ...data.selfWeights };
    this.state.fittedWeights = data.fittedWeights ? { ...data.fittedWeights } : null;
    this.state.weightSource = data.weightSource === 'fitted' && this.state.fittedWeights ? 'fitted' : 'self';
    if (data.elicit && typeof data.elicit === 'object') {
      this.state.elicit = {
        ...emptyElicit(),
        ...data.elicit,
        choices: Array.isArray(data.elicit.choices) ? data.elicit.choices : [],
      };
    }
    this.syncWeights();
    this.state.pair = null;
    this.state.demo = 'custom';
    this.state.step = 1;
    this.commit('structure');
    try {
      history.replaceState(null, '', '#step=1');
    } catch {
      /* file:// 下忽略 */
    }
    return true;
  },

  reset() {
    const fresh = initialState();
    this.state.offers = fresh.offers;
    this.state.selfWeights = fresh.selfWeights;
    this.state.fittedWeights = null;
    this.state.weightSource = 'self';
    this.state.weights = fresh.weights;
    this.state.persona = fresh.persona;
    this.state.pair = null;
    this.state.demo = fresh.demo;
    this.state.elicit = emptyElicit();
    this.state.step = 1;
    this.commit('structure');
  },
};
