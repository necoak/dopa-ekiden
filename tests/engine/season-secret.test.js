'use strict';
// 見せてはいけない値（docs/api.md 7節の表の1行ごと）。
// その値だけを変えた state から、同じ view と同じイベントが出ることを見る。
// 変えたことに意味があるのを確かめるため、見せてよくなったところで違いが出ることも見る。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, at } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const { season } = Dopa;
const newGame = (seed, over = {}) => season.create({ seed, mode: 'normal', school: { name: '青空大学', color: 'gold' }, ...over });
const copy = (v) => JSON.parse(JSON.stringify(v));
const sameView = (a, b, label) => assert.deepEqual(season.view(b), season.view(a), label);

// 途中の state をすべて集める（seed ごとに、でたらめに遊ぶ）
function walk(seeds, visit) {
  for (let seed = 0; seed < seeds; seed += 1) {
    const start = newGame(seed);
    visit(start, null, seed);
    play(Dopa, start, { choose: randomChooser(Dopa, seed), visit: (s, a, { state }) => visit(state, a, seed) });
  }
}

test('候補の5つの能力：入部するまで出ない（総合が同じなら view は同じ）。入らなかった候補は、ずっと出ない', () => {
  walk(8, (s) => {
    if (s.phase !== 'recruit') return;
    const other = copy(s);
    // 総合を変えずに、5つの能力だけを変える
    other.candidates.forEach((c, i) => {
      const total = Dopa.member.total(s.candidates[i]);
      const top = i + 1; // 能力の差のつき方も、候補ごとに変える
      const values = [top, -top, 0, 1 / 4, -1 / 4];
      Object.keys(c.abilities).forEach((key, k) => (c.abilities[key] = total + 1e-9 + values[k]));
      assert.notDeepEqual(season.view({ ...s, members: [c] }).members[0].abilities, season.view({ ...s, members: [s.candidates[i]] }).members[0].abilities);
    });
    sameView(s, other, '勧誘');
    // 入った3人の能力だけが、入部すると分かる（joined には総合まで）。入らなかった3人の違いは、このあとも出ない
    const picks = [0, 2, 4];
    const mixed = copy(s);
    for (const i of [1, 3, 5]) mixed.candidates[i] = other.candidates[i];
    assert.deepEqual(season.apply(mixed, { type: 'recruit', picks }), season.apply(s, { type: 'recruit', picks }));
    const [a, b] = [s, other].map((x) => season.apply(x, { type: 'recruit', picks }));
    assert.deepEqual(b.events, a.events);
    assert.notDeepEqual(season.view(b.state).members, season.view(a.state).members);
  });
});

test('当日の出来と役：その区間を走るまで出ない。補欠の出来は結果でも、悔いのほかには出ない', () => {
  let regretMoved = 0;
  walk(6, (s) => {
    if (s.phase !== 'race' && s.phase !== 'result') return;
    const ran = s.day.lineup.slice(0, s.day.calls.length);
    for (const form of [0, 0.9999]) {
      const other = copy(s);
      for (const id of Object.keys(other.day.forms)) if (!ran.includes(id)) other.day.forms[id] = form;
      if (s.phase === 'race') sameView(s, other, `${ran.length}区まで走った`);
      else {
        const [a, b] = [season.view(s), season.view(other)];
        if (JSON.stringify(a.result.regret) !== JSON.stringify(b.result.regret)) regretMoved += 1;
        assert.deepEqual({ ...b, result: { ...b.result, regret: null } }, { ...a, result: { ...a.result, regret: null } });
      }
      // 次の区間のイベントに、そのあとの区間と補欠の出来は出ない
      if (ran.length < 8) {
        const next = s.day.lineup[ran.length];
        other.day.forms[next] = s.day.forms[next];
        const [a, b] = [s, other].map((x) => step(Dopa, x, { type: 'run', call: null }));
        assert.deepEqual(b.events, a.events);
        sameView(a.state, b.state, `${ran.length + 1}区を走ったあと`);
      }
    }
  });
  assert.ok(regretMoved > 0, '補欠の出来は、悔いを変えることがある');
});

test('ライバルの力・適性・役：state にもタイムしか持たない', () => {
  let races = 0;
  walk(6, (s) => {
    if (!s.day) return;
    races += 1;
    assert.equal(s.day.rivals.length, 15);
    for (const r of s.day.rivals) assert.deepEqual(Object.keys(r), ['name', 'times']);
  });
  assert.ok(races > 0);
});

test('まだ走っていない区間のライバルのタイム：走るまで出ない（これからの順位・区間賞・区間新も）', () => {
  walk(6, (s) => {
    if (s.phase !== 'race') return;
    const n = s.day.calls.length;
    for (const time of [1, 99999]) {
      const change = (from) => {
        const other = copy(s);
        for (const r of other.day.rivals) for (let i = from; i < 8; i += 1) r.times[i] = time;
        return other;
      };
      sameView(s, change(n), `${n}区まで走った`);
      if (n === 8) return;
      const [x, y] = [s, change(n + 1)].map((v) => step(Dopa, v, { type: 'run', call: null }));
      assert.deepEqual(y.events, x.events, `${n + 1}区のイベント`);
      assert.notDeepEqual(step(Dopa, change(n), { type: 'run', call: null }).events, step(Dopa, s, { type: 'run', call: null }).events);
    }
  });
});

test('これからの区間で破ることになる記録も、走るまで出ない', () => {
  walk(4, (s) => {
    if (s.phase !== 'race') return;
    const other = copy(s);
    for (let i = s.day.calls.length; i < 8; i += 1) other.day.records[i] = 99999;
    sameView(s, other);
  });
});

test('予選会の点数・ぶれ・突破ライン：秒と見込みの % だけ', () => {
  // ラインとぶれを変えたエンジンで同じ state を見る。違ってよいのは見込みの % だけ
  const D = loadEngineFast();
  D.config.qualifier.line = 40.5;
  D.config.qualifier.spread = 9;
  D.config.qualifier.secPerPoint = 77;
  let moved = 0;
  walk(6, (s) => {
    const [a, b] = [season.view(s), D.season.view(s)];
    if (a.qualifyChance !== b.qualifyChance) moved += 1;
    assert.deepEqual({ ...b, qualifyChance: null }, { ...a, qualifyChance: null }, s.phase);
  });
  assert.ok(moved > 0);
  // state にも、出たあとの秒だけ
  const done = play(Dopa, newGame(1), { until: (s) => s.qualifier !== null });
  assert.deepEqual(Object.keys(done.qualifier), ['passed', 'marginSec']);
  // 同じ秒になる別の点数（1点＝10秒なので 0.01点 の違い）からは、同じイベント
  const before = play(Dopa, newGame(1), { until: at('qualifier') });
  const near = copy(before);
  near.members[0].abilities.speed += 1e-6;
  assert.deepEqual(season.apply(near, { type: 'qualify' }).events, season.apply(before, { type: 'qualify' }).events);
});

test('悔いの1区間：8区を走り終えたところではまだ出ない。結果に着いたら出る', () => {
  let shown = 0;
  for (let seed = 0; seed < 12; seed += 1) {
    const done = play(Dopa, newGame(seed), {
      choose: randomChooser(Dopa, seed),
      until: (s) => s.phase === 'contract' || (s.phase === 'race' && s.day.calls.length === 8),
    });
    if (done.phase === 'contract') continue;
    const regret = Dopa.race.regret(done.day, done.members);
    const v = season.view(done);
    assert.equal(v.result, null);
    assert.ok(!/regret|gainSec|reach|bench/.test(JSON.stringify(v)));
    const next = step(Dopa, done, { type: 'next' });
    assert.deepEqual(next.events, []);
    assert.deepEqual(season.view(next.state).result.regret, regret);
    if (regret) shown += 1;
  }
  assert.ok(shown > 0);
});

test('seed：どの局面の view にも、断ったときのイベントにも、大会の始まりにも出ない', () => {
  const phases = new Set();
  walk(6, (s) => {
    phases.add(s.phase);
    const other = { ...s, seed: 0x7fffffff };
    sameView(s, other, s.phase);
    assert.deepEqual(season.apply(other, { type: 'x' }).events, season.apply(s, { type: 'x' }).events);
    if (s.phase !== 'entry') return;
    // エントリーを決めると、出来とライバルが seed から決まる。走るまでは、違いが見えない
    const [a, b] = [s, other].map((x) => step(Dopa, x, season.actions(x)[0]));
    assert.notDeepEqual(b.state.day.forms, a.state.day.forms);
    assert.deepEqual(b.events, a.events);
    sameView(a.state, b.state, '大会の始まり');
  });
  assert.equal(phases.size, 7);
});
