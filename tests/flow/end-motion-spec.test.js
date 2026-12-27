'use strict';
// 大会の結果（悔いの1区間）・契約更新（評判の棒）・監督のまとめ（名将の祝い）の演出（T-404・T-650）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 6節・7節・10節、docs/api.md 9節「演出」・11.7節、D-024・D-061、docs/backlog.md の M4（E1〜E7、T-404 の1〜3）。
// 本物のエンジンで多くの契約を進め、大会の結果に着く押しと、契約の判定に着く押しのたびに、段ごとの画面の全部の文字と属性を見る。
// 時間は偽の時計で進める（実際のブラウザでの押し方は tests/e2e/motion.e2e.mjs、見え方は自己テストと基準画像）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'parts-choose.js', 'flow.js', 'motion.js', 'samples.js', 'screen-train.js', 'screen-qualifier.js', 'race-runner.js', 'race-view.js', 'race-board.js', 'screen-race.js', 'screen-result.js', 'screen-review.js', 'screen-contract.js'];
const SKIP = 'タップで飛ばす';
const GUARD = 400; // ミリ秒。D-024

const copy = (x) => JSON.parse(JSON.stringify(x));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

// ---- 偽の画面と時計（train-motion-spec.test.js と同じ形） ----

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
    createElementNS: (ns, tag) => element(tag),
    createTextNode: (s) => ({ text: String(s) }),
    getElementById: () => env.root,
    addEventListener(type, fn) { (env.listeners[type] = env.listeners[type] || []).push(fn); },
  };
  withSvg(doc);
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
    vm.compileFunction(code, ['globalThis', 'document', 'setTimeout', 'clearTimeout', 'performance'], { filename: `src/ui/${name}` })(box, doc, setTimeoutFake, clearTimeoutFake, performance);
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  D.ui.store = { save: () => true }; // 保存は、ここでは見ない
  for (const name of ['title', 'recruit', 'entry']) D.ui.registerScreen(name, { render: () => element('div') });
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
const byClass = (node, c) => find(node, (n) => (n.className || n.attrs.class || '').split(' ').includes(c));
const byKey = (node, key) => find(node, (n) => n.attrs['data-key'] === key)[0];
const dump = (node) => ('text' in node ? node.text : `<${node.tag} ${node.className || ''} ${JSON.stringify(node.attrs)}>${node.childNodes.map(dump).join('')}</>`);

// ---- 主ボタンを人が1回押して、段ごとの画面を全部取る ----

function watch(ui, env) {
  const stages = [];
  const t0 = env.now;
  click(env, byKey(env.root, 'go'), true);
  while (ui.app.cue) {
    const cue = ui.app.cue;
    assert.equal(env.timers.length, 1, '演出のタイマーはいつも1つ');
    stages.push({ beat: cue.name, step: cue.step, at: env.now - t0, tree: env.root.childNodes[0], text: env.root.textContent, dump: dump(env.root), attrs: copy(env.root.attrs) });
    advance(env, env.timers[0].at - env.now);
  }
  return { stages, end: env.now - t0, screen: ui.app.screen, final: dump(env.root), finalText: env.root.textContent };
}

// 契約をエンジンで進め、大会の結果・契約更新・監督のまとめに着く押しの手前で fn を呼ぶ（画面は出して、連打よけの外にしてから）
function eachEnd(D, ui, env, seeds, fn) {
  for (const seed of seeds) {
    const ai = { recruit: seed % 2 ? 'total' : 'random', place: 'random', menu: 'advised', lineup: ['fit', 'auto', 'total', 'random'][seed % 4], call: ['none', 'advised', 'rarest'][seed % 3] };
    const mode = seed % 3 ? 'normal' : 'easy';
    ui.app.state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed) });
    for (let guard = 0; D.engine.actions(ui.app.state).length; guard += 1) {
      assert.ok(guard < 1000, '契約が終わらない');
      const state = ui.app.state;
      const next = D.engine.apply(state, D.sim.choose(state, ai)).state;
      const view = D.engine.view(state);
      const after = D.engine.view(next).phase;
      if (view.phase !== after && ['result', 'review', 'contract'].includes(after)) {
        env.now += 5000;
        ui.show(view.phase);
        advance(env, GUARD);
        fn({ seed, state, from: view.phase, to: after, next, where: `seed ${seed}・${state.year}年目・${view.phase} → ${after}` });
        // 次へ：演出のタイマーを残さない
        env.timers = [];
        ui.app.cue = null;
      }
      ui.app.state = next;
    }
  }
}

// 押す前に戻す
function restore(ui, env, start) {
  env.timers = []; // 前の押しが始めた演出（大会の結果から名将の祝いへ、など）は残さない
  ui.app.state = copy(start);
  env.now += 5000;
  ui.show(start.phase);
  advance(env, GUARD);
}

// エンジンの view を書き換えて、同じ押しをもう一度見る
function altered(D, ui, env, start, change) {
  const real = D.engine.view;
  D.engine.view = (s) => {
    const v = real(s);
    change(v);
    return v;
  };
  try {
    restore(ui, env, start);
    return watch(ui, env);
  } finally {
    D.engine.view = real;
  }
}

test('T-404 の1〜3 と E1・E2・E5・E7：大会の結果は悔いの段、契約更新は評判の棒の段、監督のまとめは名将だけ祝いの段を通り、前の段には文も秒も名将も出ず、終わると演出のない画面と同じ', () => {
  const { D, ui, env } = load();
  const seen = { result: 0, swap: 0, bench: 0, perfect: 0, reach: 0, review: 0, rise: 0, legend: 0, retired: 0, dismissed: 0, fromQualifier: 0, qualifierReview: 0 };
  eachEnd(D, ui, env, range(1, 600), ({ state, from, to, next, where }) => {
    const start = copy(state);
    const view1 = D.engine.view(next);
    // この押しの前の画面には、名将もクリアも祝いもない
    assert.equal(byClass(env.root, 'cheer').length, 0, where);
    assert.doesNotMatch(env.root.textContent, /名将|クリア/, `${where}：押す前に出ている`);
    const got = watch(ui, env);
    assert.deepEqual(copy(ui.app.state), copy(next), `${where}：エンジンへの渡し方`);
    assert.equal(got.screen, to, where);
    ui.show(to);
    assert.equal(got.final, dump(env.root), `${where}：最後の見た目`);
    assert.doesNotMatch(got.final, /data-beat|data-live|aria-busy|waiting|"cheer|regret-wait|タップで飛ばす/, where);

    const cleared = to === 'contract' && view1.contract.cleared;
    const risen = to === 'review' && view1.review.reputation.delta !== 0;
    const beats = to === 'result' ? ['regret0', 'regret1'] : cleared ? ['cheer0'] : risen ? ['rise0'] : [];
    assert.deepEqual(got.stages.map((s) => `${s.beat}${s.step}`), beats, `${where}：段`);
    const total = to === 'result' ? 800 : cleared ? 1200 : risen ? 600 : 0;
    assert.equal(got.end, total, `${where}：段の長さの合計`);
    for (const s of got.stages) {
      const at = `${where}・${s.beat}${s.step}`;
      assert.deepEqual([s.attrs['data-screen'], s.attrs['data-beat'], s.attrs['data-live'], s.attrs['aria-busy']], [to, s.beat, 'true', 'true'], at);
      const primary = find(s.tree, (x) => 'data-primary' in x.attrs);
      assert.equal(primary.length, 1, at);
      assert.equal(primary[0].textContent, SKIP, at);
    }

    if (to === 'result') {
      seen.result += 1;
      const regret = view1.result.regret;
      seen[regret ? regret.kind : 'perfect'] += 1;
      if (regret && regret.reach) seen.reach += 1;
      const [first, second] = got.stages;
      assert.equal(first.at, 0, where);
      assert.equal(second.at, 400, where);
      // 前の半分：悔いの札は、見出しと前置きと「？」だけ。総合順位は見えている
      const card = byClass(first.tree, 'regret');
      assert.equal(card.length, 1, where);
      assert.equal(card[0].textContent, '悔いの1区間その日の出来のまま、1か所だけ替えると\u00a0？\u00a0\u00a0\u00a0', where);
      assert.match(byClass(first.tree, 'outcome-rank').map((n) => n.textContent).join(), new RegExp(`${view1.result.rank}位`), where);
      assert.doesNotMatch(first.text, /秒速くて|これ以上の並びはなかった|悔いなし|名将|クリア/, where);
      // 後の半分：最後の見た目と、主ボタンの文字だけが違う
      const label = view1.result.isLastYear ? '監督のまとめへ' : '契約更新へ';
      assert.equal(second.text.replace(SKIP, label), got.finalText, where);
      assert.doesNotMatch(second.text, /名将|クリア/, where);
      // E7：悔いの中身を何に変えても（悔いなしにしても）、前の半分は1文字も1属性も変わらない
      const [m, n] = view1.members;
      const fake = [
        null,
        { kind: 'bench', gainSec: 4321, rank: 1, reach: 'win', a: { section: 7, memberId: m.id, name: '別 人' }, b: { section: null, memberId: n.id, name: '影 武者' } },
        { kind: 'swap', gainSec: 1234, rank: 2, reach: null, a: { section: 2, memberId: m.id, name: '別 人' }, b: { section: 8, memberId: n.id, name: '影 武者' } },
      ];
      for (const alt of fake) {
        const other = altered(D, ui, env, start, (v) => { if (v.result) v.result.regret = alt; });
        assert.equal(other.stages[0].dump, first.dump, `${where}：悔いが前の段に出ている`);
        if (alt) assert.notEqual(other.final, got.final, `${where}：書き換えが効いていない`);
      }
      return;
    }

    if (to === 'review') {
      seen.review += 1;
      if (from === 'qualifier') seen.qualifierReview += 1;
      if (risen) {
        // 評判の棒が動くあいだ、字ははじめから出ている（主ボタンの文字だけが違う）
        const [stage] = got.stages;
        const label = view1.review.verdict === 'dismissed' ? '監督のまとめへ' : '来年の春へ';
        assert.equal(stage.text.replace(SKIP, label), got.finalText, where);
        seen.rise += 1;
      }
      return;
    }

    seen[view1.contract.ending] += 1;
    if (from === 'qualifier') {
      // 予選会から名将になる道（優勝のあと、10年目の予選会に落ちる）は、本物の進め方ではまれなので、view を名将に書き換えて、
      // 予選会のボタンからも祝いを通ること（押したときの event が渡っていること）を確かめる
      const forced = altered(D, ui, env, start, (v) => { if (v.contract) Object.assign(v.contract, { ending: 'legend', endingLabel: '名将', cleared: true }); });
      assert.deepEqual(forced.stages.map((x) => `${x.beat}${x.step}`), ['cheer0'], `${where}：予選会からの祝い`);
      seen.fromQualifier += 1;
    }
    assert.equal(cleared, view1.contract.ending === 'legend', where);
    if (!cleared) return;
    const c = view1.contract;
    const stage = got.stages[0];
    const years = c.years.map((y) => `${y.year}年目${y.ran ? `${y.rank}位` : '予選落ち'}${y.won ? '優勝' : ''}`).join('');
    assert.equal(byClass(stage.tree, 'cheer')[0].textContent, `${years}${view1.school.name}名将クリア総合優勝${c.wins}回`, where);
    assert.equal(byClass(stage.tree, 'cheer')[0].attrs['data-sash'], view1.school.color, where);
    // 祝いのあいだは、結果カードがまだない
    assert.equal(stage.text.includes('評判'), false, `${where}：結果カードが先に出ている`);
    assert.equal(got.finalText.includes('評判'), true, where);
    // 名将でない終わり方に変えると、段を1つも通らない
    const plain = altered(D, ui, env, start, (v) => { if (v.contract) v.contract.cleared = false; });
    assert.deepEqual([plain.stages.length, plain.end], [0, 0], where);
  });
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k} の場面がない（${JSON.stringify(seen)}）`);
  console.log(`結果と契約の演出：${JSON.stringify(seen)}`);
});

test('T-404 の E3・E4：始まって0.4秒は何も起きない→どこを押しても飛ぶだけ→0.4秒は主ボタンが効かない→1回で進む', () => {
  const { D, ui, env } = load();
  const real = D.engine.apply;
  const seen = { result: 0, cheer: 0, review: 0 };
  let turn = 0;
  eachEnd(D, ui, env, range(2001, 2080), ({ state, to, next, where }) => {
    const cleared = to === 'contract' && D.engine.view(next).contract.cleared;
    if (to === 'contract' && !cleared) return;
    if (to === 'review' && !D.engine.view(next).review.reputation.delta) return;
    const start = copy(state);
    const whole = watch(ui, env);
    let applied = 0;
    D.engine.apply = (s, a) => { applied += 1; return real(s, a); };
    const restart = () => {
      restore(ui, env, start);
      click(env, byKey(env.root, 'go'), true);
      applied = 0;
      assert.ok(ui.app.cue, where);
    };
    // 進んだかどうか：結果と契約更新は next がエンジンに渡って次の画面へ（名将なら、その先で祝いが始まる）。監督のまとめはタイトルへ
    const moved = () => (to === 'contract' ? ui.app.screen === 'title' : applied === 1 && ui.app.screen !== to);
    const press = (k) => click(env, k === null ? env.root : byKey(env.root, k), true);
    const key = turn % 2 ? 'go' : null;
    turn += 1;
    try {
      // 早い押し
      restart();
      press(key);
      advance(env, 1);
      press(key);
      assert.ok(ui.app.cue, `${where}：早い押しで飛んだ`);
      assert.deepEqual([applied, ui.app.screen], [0, to], where);
      // そのあとの押し：最後の見た目になるだけ
      advance(env, GUARD);
      press(key);
      assert.equal(ui.app.cue, null, `${where}：飛ばない`);
      assert.equal(dump(env.root), whole.final, `${where}：飛ばしたあと`);
      assert.deepEqual([applied, ui.app.screen], [0, to], `${where}：飛ばすと同時に進んだ`);
      assert.equal(env.timers.length, 0, where);
      // 0.4秒は主ボタンが効かず、過ぎれば1回で進む
      advance(env, GUARD - 1);
      press('go');
      assert.deepEqual([applied, ui.app.screen], [0, to], `${where}：飛ばしてすぐ進んだ`);
      advance(env, 1);
      press('go');
      assert.ok(moved(), `${where}：進まない`);
      // 終わるまで待っても同じ
      restart();
      advance(env, whole.end + GUARD - 1);
      press('go');
      assert.deepEqual([applied, ui.app.screen], [0, to], `${where}：終わってすぐ進んだ`);
      advance(env, 1.5);
      press('go');
      assert.ok(moved(), `${where}：待っても進まない`);
    } finally {
      D.engine.apply = real;
      ui.app.state = copy(start);
    }
    seen[to === 'contract' ? 'cheer' : to] += 1;
  });
  assert.ok(seen.result > 100 && seen.cheer > 3 && seen.review > 100, JSON.stringify(seen));
});

test('T-404 の E6：動きを減らす設定と click() では、段を1つも通らず、同じ画面に着く', () => {
  const { D, ui, env } = load();
  const seen = { result: 0, cheer: 0, review: 0 };
  eachEnd(D, ui, env, range(3001, 3080), ({ state, to, next, where }) => {
    const start = copy(state);
    for (const [calm, trusted] of [[true, true], [false, false]]) {
      env.calm = calm;
      restore(ui, env, start);
      click(env, byKey(env.root, 'go'), trusted);
      assert.deepEqual([ui.app.cue, env.timers.length, env.root.getAttribute('data-beat'), ui.app.screen], [null, 0, null, to], where);
      const shown = dump(env.root);
      ui.show(to);
      assert.equal(shown, dump(env.root), where);
    }
    env.calm = false;
    ui.app.state = copy(start);
    if (to !== 'contract') seen[to] += 1;
    else if (D.engine.view(next).contract.cleared) seen.cheer += 1;
  });
  assert.ok(seen.result > 100 && seen.cheer > 3 && seen.review > 100, JSON.stringify(seen));
});
