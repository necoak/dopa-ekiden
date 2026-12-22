'use strict';
// 企画書から書いたテスト（持ち主：qa）。テンプレートの見本のゲームのもの。
//
// ここは `docs/game-design.md` の文章だけから期待値を書き、実装（src/engine/）の中身は見ない。
// 数字は企画書の表から写す（config.js から読まない。config と企画書が食い違ったら、ここが落ちて知らせる）。
// 新しいゲームでは、企画書の節ごとに、この形で書き直す（テスト名に節の名前を入れる）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');

const Dopa = loadEngine();

// 企画書「1. 概要・コンセプト」「2. 基本ゲームループ」
const TURNS = 10;
const GOAL = 45;
// 企画書「3. 選手作成」
const START = [10, 25];
const CAP = 100;
// 企画書「7. 保存」
const MAX_RECORDS = 20;

function play(seed, mode) {
  let state = Dopa.engine.create({ seed, mode });
  let spins = 0;
  while (state.phase === 'play') {
    state = Dopa.engine.apply(state, { type: 'spin' }).state;
    spins += 1;
  }
  return { state, spins, view: Dopa.engine.view(state) };
}

test('1・2節：10回スピンすると結果になり、総合が45以上ならクリア、未満なら届かず', () => {
  let cleared = 0;
  let missed = 0;
  for (let seed = 1; seed <= 300; seed += 1) {
    const r = play(seed, 'normal');
    assert.equal(r.spins, TURNS);
    assert.equal(r.view.phase, 'result');
    assert.equal(r.view.result.cleared, r.view.total >= GOAL, `seed ${seed}：総合 ${r.view.total}`);
    if (r.view.result.cleared) cleared += 1;
    else missed += 1;
  }
  assert.ok(cleared > 0 && missed > 0, 'クリアと届かずの両方が出る');
});

test('3節：初期能力は各能力 10〜25、能力は100を超えない', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const start = Dopa.engine.view(Dopa.engine.create({ seed }));
    for (const a of start.abilities) assert.ok(a.value >= START[0] && a.value <= START[1], `${a.label}=${a.value}`);
    for (const a of play(seed, 'easy').view.abilities) assert.ok(a.value <= CAP, `${a.label}=${a.value}`);
  }
});

test('4節：能力は3つ（パワー・スピード・スタミナ）で、G〜Sで見せる。総合は平均の切り捨て', () => {
  const v = play(5, 'normal').view;
  assert.deepEqual(Array.from(v.abilities, (a) => a.label), ['パワー', 'スピード', 'スタミナ']); // vm の中の配列はこちらの realm に写して比べる
  const ranks = [['S', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['F', 20], ['G', 0]];
  for (const a of v.abilities) assert.equal(a.rank, ranks.find(([, min]) => a.value >= min)[0]);
  const sum = v.abilities.reduce((s, a) => s + a.value, 0);
  assert.ok(Math.abs(v.total - Math.floor(sum / 3)) <= 1, '総合は能力の平均（切り捨て。内部は小数のことがある）');
});

test('5節：1スピンで能力1つにつきリールが1本止まり、伸びは役の幅に入る', () => {
  const growth = { none: [0, 0], small: [1, 2], mid: [3, 4], big: [5, 6], huge: [8, 10], dopa: [14, 16] };
  let state = Dopa.engine.create({ seed: 77 });
  for (let i = 0; i < TURNS; i += 1) {
    const r = Dopa.engine.apply(state, { type: 'spin' });
    const reels = r.events.filter((e) => e.type === 'reelStopped');
    assert.equal(reels.length, 3);
    for (const e of reels) {
      const [lo, hi] = growth[e.tier];
      // 上限100で切られたときだけ、幅より小さくてよい
      assert.ok((e.growth >= lo && e.growth <= hi) || e.after === CAP, `${e.tier} の伸び ${e.growth}`);
    }
    state = r.state;
  }
});

test('6節：接待は通常よりクリアしやすい', () => {
  let normal = 0;
  let easy = 0;
  for (let seed = 1; seed <= 1000; seed += 1) {
    if (play(seed, 'normal').view.result.cleared) normal += 1;
    if (play(seed, 'easy').view.result.cleared) easy += 1;
  }
  assert.ok(easy > normal, `接待 ${easy} / 通常 ${normal}`);
});

test('7節：名鑑に残るのはクリアした選手だけで、20人まで（古い順に消す）', () => {
  const records = [];
  for (let seed = 1; records.length < MAX_RECORDS + 5 && seed < 5000; seed += 1) {
    const r = play(seed, 'easy');
    const rec = Dopa.save.toRecord(r.state);
    assert.equal(rec !== null, r.view.result.cleared);
    if (rec) records.push(rec);
  }
  const back = Dopa.save.parse(Dopa.save.serialize(records)).records;
  assert.equal(back.length, MAX_RECORDS);
  assert.equal(back[0].id, records[records.length - MAX_RECORDS].id, '残るのは新しいほうの20人');
});
