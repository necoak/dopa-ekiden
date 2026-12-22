'use strict';
// エンジンの入口（docs/api.md 3節〜8節）のテスト。テンプレートの見本のゲームのもの。
// 新しいゲームでは、規則1つごとにテストを足す（同じシードなら同じ結果、state を書き換えない、は残す）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');

const Dopa = loadEngine();
const config = Dopa.config;

function playToEnd(seed, mode) {
  let state = Dopa.engine.create({ seed, mode, name: 'テスト' });
  const all = [];
  while (state.phase === 'play') {
    const r = Dopa.engine.apply(state, { type: 'spin' });
    all.push(...r.events);
    state = r.state;
  }
  return { state, events: all };
}

test('create：初期能力は決めた幅に入り、play から始まる', () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const s = Dopa.engine.create({ seed });
    assert.equal(s.phase, 'play');
    assert.equal(s.turn, 0);
    for (const key of config.abilityKeys) {
      assert.ok(s.abilities[key] >= config.player.startAbility[0] && s.abilities[key] <= config.player.startAbility[1], `${key}=${s.abilities[key]}`);
    }
  }
});

test('同じシードと同じ操作なら、同じ結果になる', () => {
  const a = playToEnd(42, 'normal');
  const b = playToEnd(42, 'normal');
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
});

test('apply は渡された state を書き換えない', () => {
  const s = Dopa.engine.create({ seed: 7 });
  const before = JSON.stringify(s);
  Dopa.engine.apply(s, { type: 'spin' });
  assert.equal(JSON.stringify(s), before);
});

test('state は JSON にできる素の値だけ', () => {
  const { state } = playToEnd(3, 'easy');
  // vm の中で作られた値は別の realm なので、JSON を通してこちらの realm で比べる
  assert.equal(JSON.stringify(JSON.parse(JSON.stringify(state))), JSON.stringify(Dopa.util.clone(state)));
  assert.equal(typeof state.rng, 'number');
});

test('1スピンで、能力1つにつきリール1本が止まる', () => {
  const s = Dopa.engine.create({ seed: 11 });
  const { events } = Dopa.engine.apply(s, { type: 'spin' });
  const reels = events.filter((e) => e.type === 'reelStopped');
  assert.deepEqual(reels.map((e) => e.ability), config.abilityKeys);
  for (const e of reels) assert.equal(e.after - e.before, e.growth);
});

test(`${config.game.turns}回スピンすると result になり、総合が目標以上ならクリア`, () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const { state, events } = playToEnd(seed, 'normal');
    assert.equal(state.turn, config.game.turns);
    assert.equal(state.phase, 'result');
    const view = Dopa.engine.view(state);
    assert.equal(state.cleared, view.total >= config.game.goalTotal);
    assert.equal(events.filter((e) => e.type === 'gameOver').length, 1);
  }
});

test('出せない操作は rejected を返し、例外を投げない', () => {
  const s = Dopa.engine.create({ seed: 1 });
  const r = Dopa.engine.apply(s, { type: 'finish' });
  assert.equal(r.state, s);
  assert.equal(r.events[0].type, 'rejected');
});

test('名前：空なら既定の名前、長ければ上限で切る', () => {
  assert.equal(Dopa.engine.create({ seed: 1, name: '  ' }).name, config.player.defaultName);
  const long = 'あ'.repeat(config.player.nameMaxLength + 5);
  assert.equal(Array.from(Dopa.engine.create({ seed: 1, name: long }).name).length, config.player.nameMaxLength);
});

test('保存：クリアした選手だけが名鑑に入り、文字列にして読み戻せる', () => {
  const records = [];
  for (let seed = 1; seed <= 60; seed += 1) {
    const { state } = playToEnd(seed, 'easy');
    const rec = Dopa.save.toRecord(state);
    assert.equal(rec !== null, state.cleared === true);
    if (rec) records.push(rec);
  }
  assert.ok(records.length > 0);
  const back = Dopa.save.parse(Dopa.save.serialize(records));
  assert.equal(back.broken, false);
  assert.deepEqual(JSON.parse(JSON.stringify(back.records)), JSON.parse(JSON.stringify(records.slice(-config.storage.maxRecords))));
});

test('保存：壊れたデータは例外を投げず broken で知らせる', () => {
  for (const text of ['{', 'null', '[]', '{"format":99,"records":[]}', '{"format":1,"records":[{"id":1}]}']) {
    const r = Dopa.save.parse(text);
    assert.equal(r.broken, true, text);
    assert.ok(Array.isArray(r.records));
  }
  assert.deepEqual(JSON.parse(JSON.stringify(Dopa.save.parse(null))), { records: [], broken: false });
});
