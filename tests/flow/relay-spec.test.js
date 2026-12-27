'use strict';
// 本番の中継の窓（T-637。持ち主：qa）のうち、文字ではなく「走者がどこに立ち、だれとすれ違うか」と、足の動きを許す印。
// 正は docs/backlog.md の T-637 の完了条件2・3・14・16・19 と、docs/api.md 9節（data-running）。
// 走者の横の場所は、style の --x（窓の左端が0、右端が1）と --from（動く前の場所）で読み、校の前後は大会の中の値から数え直す。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { withSvg } = require('./fake-svg.js');
const { teamsAt, windowOf } = require('./relay-expected.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'parts-choose.js', 'flow.js', 'motion.js', 'samples.js', 'race-runner.js', 'race-view.js', 'race-board.js', 'screen-race.js'];
const BEATS = ['reel', 'slip', 'gap', 'rank', 'sash', 'sky'];
const SEEDS = 200;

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
  const env = { calm: false, listeners: {}, root: element('div') };
  const doc = withSvg({
    activeElement: null,
    hidden: false,
    createElement: element,
    createTextNode: (s) => ({ text: String(s) }),
    getElementById: () => env.root,
    addEventListener() {},
  });
  const box = {
    Dopa: D,
    scrollTo() {},
    matchMedia: () => ({ matches: env.calm }),
    addEventListener(type, fn) { (env.listeners[type] = env.listeners[type] || []).push(fn); },
  };
  const performance = { now: () => 1234.6 };
  for (const name of UI_FILES) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document', 'setTimeout', 'clearTimeout', 'performance'], { filename: `src/ui/${name}` })(box, doc, () => 1, () => {}, performance);
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  return { D, ui: D.ui, env };
}

const find = (node, match, out = []) => {
  if (!('text' in node)) {
    if (match(node)) out.push(node);
    node.childNodes.forEach((c) => find(c, match, out));
  }
  return out;
};
const has = (node, c) => (node.className || '').split(' ').includes(c);
const byClass = (node, c) => find(node, (n) => has(n, c));
const prop = (style, name) => {
  const m = new RegExp(`--${name}: (-?[0-9.]+)`).exec(style || '');
  return m ? Number(m[1]) : null;
};
// 窓の走者（16人の横並びは含まない）と、札の横の場所
function read(tree) {
  const road = byClass(tree, 'racers').filter((n) => !has(n, 'pack'))[0];
  return {
    racers: !road ? [] : byClass(road, 'racer').map((n) => ({
      name: n.attrs['data-runner'], leaving: has(n, 'leaving'), mine: 'data-mine' in n.attrs, over: 'data-over' in n.attrs, enter: 'data-enter' in n.attrs,
      x: prop(n.attrs.style, 'x'), from: prop(n.attrs.style, 'from'), surge: prop(n.attrs.style, 'surge') || 0,
    })),
    pins: byClass(tree, 'pin').map((n) => prop(n.attrs.style, 'x')),
  };
}
const level = (sec) => (sec <= 10 ? 0 : sec <= 60 ? 1 : 2);

test('T-637 の2・3・14・19：走者は順位の順に右ほど前で、札の下にいる。差の分かる組は差が小さいほど近い。gap の段は、本当に抜いた・抜かれた校とだけすれ違う', () => {
  const { D, ui } = load();
  ui.redraw = () => {};
  ui.show = () => {};
  const seen = { screens: 0, up: 0, down: 0, same: 0, through: 0, leaving: 0, levels: [0, 0, 0] };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    let state = D.engine.create({ seed, mode: seed % 3 ? 'normal' : 'easy', school: D.engine.suggestSchool(seed) });
    const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: seed % 4 === 0 ? 'random' : 'fit', call: 'advised' };
    while (D.engine.actions(state).length) {
      const action = D.sim.choose(state, ai);
      if (state.phase === 'race' && action.type === 'run') {
        ui.app.state = state;
        const before = D.engine.view(state);
        const old = read(ui.findScreen('race').render({}));
        const res = D.engine.apply(state, action);
        const after = D.engine.view(res.state);
        ui.app.state = res.state;
        const n = after.race.runs.length;
        const me = after.school.name;
        const times = after.race.runs.map((x) => x.time);
        const teams = teamsAt(res.state, me, times, n);
        const win = windowOf(teams);
        const where = `seed ${seed}・${after.year}年目・${n}区`;
        const fin = read(ui.findScreen('race').render({}));
        seen.screens += 1;

        assert.equal(fin.racers.length, 4, where);
        const dx = [1, 2, 3].map((k) => fin.racers[k].x - fin.racers[k - 1].x);
        for (const d of dx) assert.ok(d > 0.1, `${where}：並びが順位の順でないか、重なる ${dx}`);
        fin.racers.forEach((r, k) => assert.ok(Math.abs(r.x - fin.pins[k]) <= 0.046, `${where}：走者が札の下にいない`));
        // 差が view にある組（自分の前後と、先頭との組）は、3段階で、近い段ほど狭い。足した校どうしは、差が view にないので見ない
        const known = [1, 2, 3].filter((k) => win[k].mine || win[k - 1].mine || win[k].rank === 1)
          .map((k) => ({ lv: level(win[k - 1].total - win[k].total), d: dx[k - 1] }));
        for (const a of known) {
          seen.levels[a.lv] += 1;
          for (const b of known) if (a.lv < b.lv) assert.ok(a.d <= b.d - 0.005, `${where}：差の小さい組のほうが近くない ${JSON.stringify(known)}`);
        }

        const cue = { name: 'gap', step: 0, before, events: res.events, live: true, reached: (b) => BEATS.indexOf(b) <= BEATS.indexOf('gap'), find: (t) => res.events.filter((e) => e.type === t)[0], elapsed: () => 0 };
        const gap = read(ui.findScreen('race').render({}, cue));
        const main = gap.racers.filter((r) => !r.leaving);
        // gap の終わりと、番号が付いたあとで、走者がほとんど飛ばない
        main.forEach((r, k) => assert.ok(Math.abs(r.x - fin.racers[k].x) <= 0.05, `${where}：gap の終わりから番号が付くまでに走者が飛ぶ ${r.x} → ${fin.racers[k].x}`));
        const mine = main.find((r) => r.mine);
        if (n < 2) { state = res.state; continue; }
        const was = teamsAt(res.state, me, times, n - 1);
        const oldWin = windowOf(was);
        const at = (ts, name) => ts.find((t) => t.name === name).rank;
        const up = at(was, me) - at(teams, me);
        seen[up > 0 ? 'up' : up < 0 ? 'down' : 'same'] += 1;
        let passed = false;
        for (const r of gap.racers.filter((x) => !x.mine)) {
          const fromAhead = r.from > mine.from;
          const toAhead = r.x > mine.x;
          let name = r.name;
          if (r.leaving && !r.enter) { // 前の窓にいて、出ていく校：前の場所から名前が分かる（止まっていた校は、少し後ろから）
            const k = old.racers.findIndex((o) => Math.abs(o.x - r.from) < 0.0006 || Math.abs(o.x - 0.04 - r.from) < 0.0015);
            assert.ok(k >= 0, `${where}：出ていく走者の始まりが、前の窓のどこでもない ${r.from}`);
            name = oldWin[k].name;
          }
          if (r.leaving) seen.leaving += 1;
          if (name) {
            const wasAhead = at(was, name) < at(was, me);
            const isAhead = at(teams, name) < at(teams, me);
            assert.deepEqual([fromAhead, toAhead], [wasAhead, isAhead], `${where}：${name} の動く向きが、本当の前後と違う`);
            assert.equal(r.over, !wasAhead && isAhead, `${where}：${name} の「抜いていく」の印`);
            if (up > 0 && wasAhead && !isAhead) passed = true;
            if (up < 0 && !wasAhead && isAhead) passed = true;
          } else { // 窓の外から出て、通り過ぎるだけの校：順位の動いた向きに、本当にすれ違った校がいるときだけ
            seen.through += 1;
            assert.deepEqual([fromAhead, toAhead], [up > 0, up < 0], `${where}：通り過ぎる走者の向き`);
            assert.ok(was.some((t) => !t.mine && (t.rank < at(was, me)) === (up > 0) && (at(teams, t.name) < at(teams, me)) === (up < 0)), where);
            passed = true;
          }
          // 自分の大学が一度大きく出る（下がる）ぶんで、抜いていない校を追い越して見えない
          if (mine.surge > 0 && fromAhead && toAhead) assert.ok(r.x - mine.x > mine.surge, `${where}：前にいる校を、いちど追い越して見える`);
          if (mine.surge < 0 && !fromAhead && !toAhead) assert.ok(mine.x - r.x > -mine.surge, `${where}：後ろにいる校に、いちど抜かれて見える`);
        }
        if (up) assert.ok(passed, `${where}：順位が ${up} 動いたのに、だれも抜かない・抜かれない`);
      }
      state = D.engine.apply(state, action).state;
    }
  }
  assert.ok(seen.screens > 4000 && seen.up > 500 && seen.down > 500 && seen.same > 500 && seen.through > 20 && seen.leaving > 500 && seen.levels.every((n) => n > 100), JSON.stringify(seen));
});

test('T-637 の16・22（api.md 9節の data-running）：足を動かす印は、本番の画面で、動きを減らす設定でなく、人が1回でも押したあとだけ。#app の中身は印で変わらない', () => {
  const { D, ui, env } = load();
  let state = D.engine.create({ seed: 1, mode: 'normal', school: D.engine.suggestSchool(1) });
  while (state.phase !== 'race') state = D.engine.apply(state, D.sim.choose(state, { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' })).state;
  ui.app.state = state;
  const press = (isTrusted) => (env.listeners.click || []).forEach((fn) => fn({ isTrusted }));
  const marks = () => [env.root.getAttribute('data-running'), env.root.getAttribute('style')];
  const inner = () => JSON.stringify(env.root.childNodes);

  ui.show('race'); // 開いただけ（見本・自己テスト・基準画像と同じ）
  assert.deepEqual(marks(), [null, null]);
  const still = inner();
  press(false); // click()（自己テスト、早送り）では付かない
  ui.redraw();
  assert.deepEqual(marks(), [null, null]);
  press(true);
  assert.equal(marks()[0], 'true');
  assert.match(marks()[1], /^--clock: -\d+ms$/);
  ui.redraw(); // 声を選んで描き直しても、時計は先に進めた値になる（足が最初に戻らない）
  assert.deepEqual(marks(), ['true', '--clock: -1235ms']);
  assert.equal(inner(), still, '印のあるなしで、中身が変わった');
  env.calm = true;
  ui.redraw();
  assert.deepEqual(marks(), [null, null], '動きを減らす設定なのに、印が付く');
  env.calm = false;
  ui.redraw();
  assert.equal(marks()[0], 'true');
  ui.app.state = D.engine.create({ seed: 1, mode: 'normal', school: D.engine.suggestSchool(1) });
  ui.registerScreen('other', { render: () => element('div') });
  ui.show('other');
  assert.deepEqual(marks(), [null, null], '本番でない画面に、印が残る');
});

test('T-637 の16・18（api.md 9節）：本番の CSS の終わらない動きは、#app[data-running] の中にだけ書かれている', () => {
  const dir = path.join(ROOT, 'src', 'styles');
  let found = 0;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.css'))) {
    const css = fs.readFileSync(path.join(dir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*(?:\binfinite\b|var\(--(?:beat|other)\))[^{}]*)\}/g)) {
      const selectors = m[1].trim();
      if (/\.spin::before$/.test(selectors)) continue; // 回る窓の帯（もとからある）
      found += 1;
      assert.ok(selectors.split(',').every((s) => /^\s*\[data-running\] /.test(s)), `${name}: ${selectors}`);
    }
  }
  assert.ok(found >= 12, `終わらない動きが ${found} 件`);
});
