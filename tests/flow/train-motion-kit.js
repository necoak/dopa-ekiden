'use strict';
// 練習と予選会の演出（T-402）のテスト3本の道具（持ち主：qa）。テストは入っていない。
// 偽の画面と時計（実際のブラウザでの押し方は tests/e2e/motion.e2e.mjs、見え方は自己テストと基準画像）。

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { hudText } = require('./hud-text');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'parts-choose.js', 'flow.js', 'motion.js', 'samples.js', 'screen-train.js', 'screen-qualifier.js'];
const LENGTH = { reel: 1000, huge: 500, dopa: 1000, open: 1200, awake: 400, wait: 800 }; // open は 1200 以下（api.md 9節「演出」）
const STEPS = { reel: 7, open: 3 }; // 段の区切りの数（素質は1人ずつ）
// 3節の素質の表と見立ての表。mood は api.md 9.5節（天才・晩成が当たり、早熟・凡才がふつう、サボり癖がはずれ）
const PACE_LABEL = { genius: '天才', early: '早熟', normal: '凡才', late: '晩成', lazy: 'サボり癖' };
const MOOD = { genius: 'hit', late: 'hit', early: 'even', normal: 'even', lazy: 'miss' };
const READ_LABEL = { finished: '完成型', promising: '大器かも', steady: '堅実', upside: '伸びしろ', gamble: '大ばくち' };
const SKIP = 'タップで飛ばす';
const GUARD = 400; // ミリ秒。D-024
const SEASONS = { spring: '春', summer: '夏', autumn: '秋', winter: '12月', newyear: '正月' };

const copy = (x) => JSON.parse(JSON.stringify(x));
// 契約が10年になったので、本数は前の4割（回数は前と同じくらい）
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

// ---- 偽の画面と時計（motion-spec.test.js と同じ形） ----

function element(tag) {
  const node = {
    tag,
    attrs: {},
    on: {},
    childNodes: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { this.childNodes.push(c); return c; },
    addEventListener(type, fn) { this.on[type] = fn; },
    contains: () => false,
  };
  Object.defineProperty(node, 'textContent', {
    set(v) { node.childNodes = v === '' ? [] : [{ text: String(v) }]; },
    get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
  });
  return node;
}

function load() {
  const D = loadEngineFast();
  const env = { now: 1000, timers: [], seq: 0, calm: false, listeners: {}, root: element('div') };
  const doc = {
    activeElement: null,
    hidden: false,
    createElement: element,
    createTextNode: (s) => ({ text: String(s) }),
    getElementById: () => env.root,
    addEventListener(type, fn) { (env.listeners[type] = env.listeners[type] || []).push(fn); },
  };
  const box = { Dopa: D, scrollTo() {}, matchMedia: () => ({ matches: env.calm }) };
  const setTimeoutFake = (fn, ms) => {
    env.seq += 1;
    env.timers.push({ id: env.seq, at: env.now + ms, fn });
    return env.seq;
  };
  const clearTimeoutFake = (id) => { env.timers = env.timers.filter((t) => t.id !== id); };
  const performance = { now: () => env.now };
  for (const name of UI_FILES) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document', 'setTimeout', 'clearTimeout', 'performance'], { filename: `src/ui/${name}` })(box, withSvg(doc), setTimeoutFake, clearTimeoutFake, performance);
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  D.ui.store = { save: () => true }; // 保存は、ここでは見ない
  for (const name of ['recruit', 'entry', 'race', 'result', 'review', 'contract']) D.ui.registerScreen(name, { render: () => element('div') });
  return { D, ui: D.ui, env };
}

function advance(env, ms) {
  const until = env.now + ms;
  for (;;) {
    env.timers.sort((a, b) => a.at - b.at || a.id - b.id);
    const next = env.timers[0];
    if (!next || next.at > until) break;
    env.timers.shift();
    env.now = next.at;
    next.fn();
  }
  env.now = until;
}

function click(env, node, isTrusted) {
  let stopped = false;
  const event = { isTrusted, target: node, preventDefault() {}, stopPropagation() { stopped = true; } };
  for (const fn of env.listeners.click || []) fn(event);
  if (!stopped && node && node.on.click) node.on.click(event);
}

function find(node, match, out = []) {
  if (!('text' in node)) {
    if (match(node)) out.push(node);
    node.childNodes.forEach((c) => find(c, match, out));
  }
  return out;
}
const byClass = (node, c) => find(node, (n) => (n.className || '').split(' ').includes(c));
const byKey = (node, key) => find(node, (n) => n.attrs['data-key'] === key)[0];
const dump = (node) => ('text' in node ? node.text : `<${node.tag} ${node.className || ''} ${node.checked ? 'checked ' : ''}${JSON.stringify(node.attrs)}>${node.childNodes.map(dump).join('')}</>`);
const textOf = (node, c) => byClass(node, c).map((n) => n.textContent);
// 行き先のカードは、ラジオボタン（parts.choose）
function pressRadio(env, key) {
  const node = byKey(env.root, key);
  assert.ok(node, `カードがない：${key}`);
  node.on.change({ target: node });
}

// 練習の画面は、結果 → 予算（夏）→ 個人メニュー、の順に押して進む（D-076）。個人メニュー（回す主ボタンがある所）まで進める。
// ここまでの押しは、どれも回さない（エンジンを呼ばない）。place を渡すと、夏の行き先を選ぶ
function toMenu(env, ui, place) {
  const train = ui.view().train; // state の done は回した数。終わったかは view の done
  if (train.done) return;
  const step = () => ui.app.local.step;
  if (!step() && train.last) click(env, byKey(env.root, 'go'), false); // 結果 → 次の選びへ
  const summer = byClass(env.root, 'choose').some((n) => n.attrs['data-size'] === 'card');
  if (summer) {
    if (place) pressRadio(env, `place-${place}`);
    click(env, byKey(env.root, 'go'), false); // 「〜に決める」
  } else assert.ok(!place, '行き先を選ぶ画面がない');
  assert.ok(byClass(env.root, 'openers').length === 1, '個人メニューの画面に着かない');
  advance(env, GUARD);
}

// ---- 1回を人が押して、段ごとの画面を全部取る ----

function watch(ui, env) {
  const stages = [];
  const t0 = env.now;
  click(env, byKey(env.root, 'go'), true);
  while (ui.app.cue) {
    const cue = ui.app.cue;
    assert.equal(env.timers.length, 1, '演出のタイマーはいつも1つ');
    stages.push({ beat: cue.name, step: cue.step, at: env.now - t0, tree: env.root.childNodes[0], dump: dump(env.root), attrs: copy(env.root.attrs) });
    advance(env, env.timers[0].at - env.now);
  }
  return { stages, end: env.now - t0, final: dump(env.root) };
}

// 練習と予選会の前まで画面の操作と同じエンジンで進め、そのたびに fn を呼ぶ（fn は state を進めない。進めるのはここ）
function eachSpin(D, ui, env, seeds, fn) {
  for (const seed of seeds) {
    // 総合の順（total）は低い段をほとんど選ばないので、大ばくち（gamble）も混ぜて、当たりとはずれを出す
    const ai = { recruit: ['random', 'total', 'gamble'][seed % 3], place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
    const mode = seed % 3 ? 'normal' : 'easy';
    ui.app.state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
    for (let guard = 0; D.engine.actions(ui.app.state).length; guard += 1) {
      assert.ok(guard < 1000, '契約が終わらない');
      const state = ui.app.state;
      const first = D.engine.actions(state)[0];
      const next = D.engine.apply(state, D.sim.choose(state, ai)).state;
      // 偽の時計の小数（1000/7 の足し算）で「ちょうど 0.4秒」が 0.39999… にならないように、整数のミリ秒から始める
      if (first.type === 'train' || first.type === 'qualify') {
        env.now = Math.ceil(env.now) + 5000;
        ui.show(state.phase);
        advance(env, GUARD);
        fn({ seed, state, type: first.type, where: `seed ${seed}・${state.year}年目・${first.type === 'train' ? `${D.engine.view(state).train.index}回目` : '予選会'}` });
      }
      ui.app.state = next;
    }
  }
}

const hud = (view) => hudText(view, SEASONS[view.season]);
// 夏の行き先の札（おすすめから順）。春と秋はない
const cardsOf = (train) => (train.board ? train.board.places.filter((p) => p.order).sort((a, b) => a.order - b.order).map((p) => p.key) : []);
const actionOf = (train, place) => ({ type: 'train', place, menus: Object.fromEntries(train.menus.map((m) => [m.memberId, m.suggested.no])), keep: [] });


module.exports = {
  LENGTH, STEPS, PACE_LABEL, MOOD, READ_LABEL, SKIP, GUARD, SEASONS, copy, range,
  load, advance, click, find, byClass, byKey, dump, textOf, pressRadio, toMenu, watch, eachSpin, hud, cardsOf, actionOf,
};
