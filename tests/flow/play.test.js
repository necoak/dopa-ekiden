'use strict';
// 通しプレイの自動テスト（持ち主：qa）。エンジンを多数回最後まで遊ばせ、例外が出ないこと、
// 能力が 0〜上限に収まること、必ず結果に着くこと、保存データが壊れないことを確かめる。
// 新しいゲームでは、ランダムな操作（actions(state) から選ぶ）で遊ばせる形を残して、確かめる中身を足す。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngine } = require('../helpers/engine.js');

const Dopa = loadEngine();
const config = Dopa.config;
const RUNS = 2000;

test(`ランダムな操作で ${RUNS} 回最後まで遊ばせても壊れない`, () => {
  const pick = Dopa.rng.create('play-test');
  const records = [];
  for (let i = 0; i < RUNS; i += 1) {
    const mode = pick.pick(config.modes).key;
    let state = Dopa.engine.create({ seed: 10000 + i, mode, name: 'テスト' + i });
    let steps = 0;
    for (;;) {
      const actions = Dopa.engine.actions(state);
      if (!actions.length) break;
      const r = Dopa.engine.apply(state, pick.pick(actions));
      assert.ok(!r.events.some((e) => e.type === 'rejected'), 'actions が出した操作が断られた');
      state = r.state;
      steps += 1;
      assert.ok(steps < 1000, '終わらない');
      for (const key of config.abilityKeys) {
        const v = state.abilities[key];
        assert.ok(Number.isFinite(v) && v >= 0 && v <= config.player.abilityCap, `${key}=${v}`);
      }
    }
    assert.equal(state.phase, 'result');
    assert.equal(state.finished, true);
    const rec = Dopa.save.toRecord(state);
    if (rec) records.push(rec);
  }
  const back = Dopa.save.parse(Dopa.save.serialize(records));
  assert.equal(back.broken, false);
});
