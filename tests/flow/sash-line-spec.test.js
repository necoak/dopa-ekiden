'use strict';
// 襷がつながらない線と「あと」（T-640、D-048。持ち主：qa）。境目をちょうどに作って、画面の文字と印を見る。
// 正は docs/game-design.md 6節「予選会・シード権・繰り上げ」、docs/backlog.md の T-640 の完了条件4〜6。
//   - 襷を渡すときに先頭から8分（480秒）以上遅れていたら、次の区間は襷がつながらない
//   - 順位表は、先頭から8分の所に線。だれも超えていなければ、いちばん下
//   - 自分は線まで「あと ○分○秒」。1分を切ったら強く。超えたら「襷がつながらない」
//   - 4区から5区は翌日の出発なので数えない。4区と8区の走者のあいだは、線も「あと」も出さない
// 実際の遊びで出る局面は ui-race-spec（画面の文字の全部）と motion-spec（段ごと）が見る。
// ここでは、ライバルの秒だけを書き換えて、自分と先頭の差を1秒きざみで決める。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-play.js', 'flow.js', 'samples.js', 'race-runner.js', 'race-view.js', 'race-board.js', 'screen-race.js'];
const LINE_TEXT = 'ここから襷がつながらない';
const LOST_TEXT = '襷がつながらない（繰り上げスタート）';
const copy = (x) => JSON.parse(JSON.stringify(x));
const sum = (a) => a.reduce((x, y) => x + y, 0);

function element(tag) {
  const node = {
    tag,
    attrs: {},
    on: {},
    childNodes: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.childNodes.push(c); return c; },
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; },
    insertBefore(c, ref) { this.childNodes.splice(this.childNodes.indexOf(ref), 0, c); return c; },
    addEventListener(type, fn) { this.on[type] = fn; },
  };
  Object.defineProperty(node, 'textContent', {
    set(v) { node.childNodes = [{ text: String(v) }]; },
    get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
  });
  return node;
}

function loadUi() {
  const D = loadEngineFast();
  const box = { Dopa: D, scrollTo() {} };
  const doc = withSvg({ activeElement: null, createElement: element, createTextNode: (s) => ({ text: String(s) }) });
  for (const name of UI_FILES) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, doc);
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  D.ui.redraw = () => {};
  D.ui.show = () => {};
  return { D, ui: D.ui };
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

// 次に走る区間が next（1〜8。9 は全部走り終えた）の大会の state を、本当に遊んで作る
function statesByNext(D) {
  const out = {};
  const ai = { recruit: 'total', policy: 'random', lineup: 'fit', call: 'none' };
  let state = D.engine.create({ seed: 1, mode: 'normal', school: D.engine.suggestSchool(1) });
  for (let guard = 0; D.engine.actions(state).length && Object.keys(out).length < 9; guard += 1) {
    assert.ok(guard < 1000);
    if (state.phase === 'race') out[state.day.calls.length + 1] = out[state.day.calls.length + 1] || copy(state);
    state = D.engine.apply(state, D.sim.choose(state, ai)).state;
  }
  assert.deepEqual(Object.keys(out).map(Number), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  return out;
}

// 走り終えた区間の合計で、自分が先頭からちょうど gap 秒後ろになるように、ライバルの秒を書き換える。
// others は、先頭から何秒後ろの校を置くか（先頭の校は 0）。残りの校は、先頭から 1〜15 秒に固める
function withGap(D, state, gap, others = []) {
  const changed = copy(state);
  const n = changed.day.calls.length;
  const mine = sum(D.engine.view(state).race.runs.map((r) => r.time));
  const leader = mine - gap;
  const behind = [0, ...others];
  changed.day.rivals.forEach((t, i) => {
    const target = leader + (i < behind.length ? behind[i] : 1 + (i % 15 === 0 ? 1 : 0));
    t.times[0] += target - sum(t.times.slice(0, n));
    t.accidents = [];
  });
  const view = D.engine.view(changed);
  const me = view.race.standings.find((t) => t.isMine);
  assert.equal(me.gapSec, gap, '局面の作り方（自分と先頭の差）');
  return { state: changed, view };
}

function screen(ui, state) {
  ui.app.state = state;
  const local = {};
  const render = () => ui.findScreen('race').render(local);
  const tree = render();
  return { tree, render };
}

// 順位表（または「これまで」の全16校）の、線の上の校・下の校・印の付いた行
function lineOf(container) {
  const out = { lines: 0, above: [], below: [], marked: [] };
  (function walk(node) {
    if ('text' in node) return;
    const cls = (node.className || '').split(' ');
    if (cls.includes('cutoff')) { assert.equal(node.textContent, LINE_TEXT); out.lines += 1; return; }
    if (cls.includes('row')) {
      const name = byClass(node, 'row-name')[0].textContent;
      out[out.lines ? 'below' : 'above'].push(name);
      if ('data-over' in node.attrs) out.marked.push(name);
      return;
    }
    node.childNodes.forEach(walk);
  })(container);
  return out;
}
const marginOf = (tree) => {
  const found = byClass(tree, 'margin');
  assert.ok(found.length <= 1);
  return found[0] ? { text: found[0].textContent, hurry: 'data-hurry' in found[0].attrs } : null;
};

test('T-640 の4〜6：数える区間（1〜3・5〜7区の走者）の線と「あと」は、8分ちょうど・1分・首位で決まりのとおり。超えたら「襷がつながらない」', () => {
  const { D, ui } = loadUi();
  const states = statesByNext(D);
  // 自分の差（秒）→ 「あと」の文字と強さ。null は、襷がつながらない
  const CASES = [
    [0, '線まであと 8分', false],
    [1, '線まであと 7分59秒', false],
    [99, '線まであと 6分21秒', false], // 完了条件5の例
    [420, '線まであと 1分', false], // ちょうど1分は、まだ切っていない
    [421, '線まであと 59秒', true],
    [479, '線まであと 1秒', true],
    [480, null, false], // 8分ちょうど（480秒以上）は、つながらない
    [481, null, false],
    [900, null, false],
  ];
  for (const next of [2, 3, 6, 7]) {
    for (const [gap, text, hurry] of CASES) {
      const where = `${next}区の前・差${gap}秒`;
      // ほかの校：479（線の上）・480・481（線の下）
      const { state, view } = withGap(D, states[next], gap, [479, 480, 481]);
      const { tree, render } = screen(ui, state);
      const got = lineOf(byClass(tree, 'rows')[0]);
      const late = view.race.standings.filter((t) => t.gapSec >= 480).map((t) => t.name);
      assert.ok(late.length >= 2, where);
      assert.equal(got.lines, 1, where);
      assert.deepEqual(got.below, late, `${where}：線の下は、先頭から480秒以上の校`);
      assert.deepEqual(got.marked, late, `${where}：超えた行の印`);
      assert.equal(got.above.length + got.below.length, 16, where);
      const margin = marginOf(tree);
      const lost = tree.textContent.includes(LOST_TEXT);
      if (text === null) assert.deepEqual([margin, lost], [null, true], where);
      else assert.deepEqual([margin, lost], [{ text, hurry }, false], where);
      // 「これまで」の全16校にも、同じ線
      byKey(tree, 'log-open').on.click();
      const log = lineOf(byClass(render(), 'past-rows')[0]);
      assert.deepEqual([log.lines, log.below, log.marked], [1, late, late], `${where}・これまで`);
    }
    // だれも超えていなければ、線は表のいちばん下
    const { state } = withGap(D, states[next], 100, [479]);
    const got = lineOf(byClass(screen(ui, state).tree, 'rows')[0]);
    assert.deepEqual([got.lines, got.above.length, got.below, got.marked], [1, 16, [], []], `${next}区の前・だれも超えていない`);
  }
});

test('T-640 の5：4区と8区の走者のあいだ（4区の前・8区の前）と、全部走ったあとは、超えた校がいても、線も「あと」も出ない', () => {
  const { D, ui } = loadUi();
  const states = statesByNext(D);
  for (const next of [4, 8, 9]) {
    for (const gap of [0, 100, 421, 479, 480, 700]) {
      const where = `${next}区の前・差${gap}秒`;
      const { state, view } = withGap(D, states[next], gap, [479, 480, 600]);
      assert.ok(view.race.standings.some((t) => t.gapSec >= 480), where);
      const { tree, render } = screen(ui, state);
      const got = lineOf(byClass(tree, 'rows')[0]);
      assert.deepEqual([got.lines, got.marked, marginOf(tree)], [0, [], null], where);
      assert.doesNotMatch(tree.textContent, /線まで|あと |線の後ろ|ここから襷がつながらない/, where);
      // 襷がつながらない知らせは、4区の走者（3区からの襷）と8区の走者（7区からの襷）には、いままでどおり出る
      assert.equal(tree.textContent.includes(LOST_TEXT), next !== 9 && gap >= 480, where);
      byKey(tree, 'log-open').on.click();
      const log = lineOf(byClass(render(), 'past-rows')[0]);
      assert.deepEqual([log.lines, log.marked], [0, []], `${where}・これまで`);
    }
  }
});

test('T-640 の5：5区の前は、4区から5区の差を数えない。超えていても「襷がつながらない」と言わず、線の後ろ何秒かを出す', () => {
  const { D, ui } = loadUi();
  const states = statesByNext(D);
  const CASES = [[100, '線まであと 6分20秒', false], [479, '線まであと 1秒', true], [480, '線の後ろ 0秒', true], [507, '線の後ろ 27秒', true], [700, '線の後ろ 3分40秒', true]];
  for (const [gap, text, hurry] of CASES) {
    const where = `5区の前・差${gap}秒`;
    const { state, view } = withGap(D, states[5], gap, [480, 600]);
    assert.equal(view.race.nextHandoffLost, false, where);
    const { tree } = screen(ui, state);
    assert.ok(!tree.textContent.includes(LOST_TEXT), where);
    const got = lineOf(byClass(tree, 'rows')[0]);
    const late = view.race.standings.filter((t) => t.gapSec >= 480).map((t) => t.name);
    assert.deepEqual([got.lines, got.below, got.marked], [1, late, late], where);
    assert.deepEqual(marginOf(tree), { text, hurry }, where);
  }
});

test('T-640 の5：1区の前は、順位表がないので、線も「あと」も出ない', () => {
  const { D, ui } = loadUi();
  const { tree } = screen(ui, statesByNext(D)[1]);
  assert.deepEqual([byClass(tree, 'teams').length, byClass(tree, 'cutoff').length, byClass(tree, 'margin').length], [0, 0, 0]);
  assert.doesNotMatch(tree.textContent, /線まで|線の後ろ|襷がつながらない/);
});

test('T-640 の5・6：数える繰り上げの線は、エンジンの境目（480秒以上、4区と8区のあとは数えない）と同じ', () => {
  const { D } = loadUi();
  const states = statesByNext(D);
  for (let next = 2; next <= 8; next += 1) {
    for (const [gap, over] of [[479, false], [480, true]]) {
      const { view } = withGap(D, states[next], gap);
      // 次に走る区間の走者へ、襷がつながらないか（4区→5区は数えない）
      assert.equal(view.race.nextHandoffLost, over && next !== 5, `${next}区の前・差${gap}`);
      assert.equal(view.race.handoff.counts, next !== 4 && next !== 8, `${next}区の前`);
    }
  }
});
