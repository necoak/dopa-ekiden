'use strict';
// 画面から使う入口（docs/api.md 2・3節の Dopa.engine）と、Dopa に出ている名前。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

test('Dopa.engine は Dopa.season の8つの関数を指すだけ', () => {
  const D = loadEngineFast();
  assert.deepEqual(Object.keys(D.engine).sort(), ['actions', 'apply', 'create', 'profile', 'recruitBoard', 'suggestSchool', 'trainBoard', 'view']);
  for (const key of Object.keys(D.engine)) assert.equal(D.engine[key], D.season[key], key);
});

test('Dopa.save・Dopa.sim・Dopa.config に、docs/api.md と企画書にない名前がない', () => {
  const D = loadEngineFast();
  assert.deepEqual(Object.keys(D.save).sort(), ['carry', 'checkpoint', 'emptyProfile', 'pack', 'profileView', 'runView', 'settle', 'unpack']);
  assert.deepEqual(Object.keys(D.sim).sort(), ['career', 'careers', 'choose', 'summary']);
  assert.deepEqual(
    Object.keys(D.config).sort(),
    ['call', 'contract', 'member', 'modes', 'money', 'prestige', 'qualifier', 'race', 'ranks', 'recruit', 'reel', 'school', 'sim', 'storage', 'title', 'train', 'version'],
  );
  assert.deepEqual(Object.keys(D.config.storage).sort(), ['key', 'maxAlumni']);
});

test('Dopa.engine だけで、先頭の操作を選び続けると契約の終わりに着く（仮の画面と同じ進み方）。どの state も JSON にできる', () => {
  const D = loadEngineFast();
  for (const mode of ['normal', 'easy']) {
    for (let seed = 1; seed <= 30; seed += 1) {
      let state = D.engine.create({ seed, mode });
      let steps = 0;
      for (let actions = D.engine.actions(state); actions.length; actions = D.engine.actions(state)) {
        const out = D.engine.apply(state, actions[0]);
        assert.ok(!out.events.some((e) => e.type === 'rejected'), `${mode} ${seed} ${state.phase}`);
        state = out.state;
        assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
        steps += 1;
        assert.ok(steps <= 400, '400回以内に終わる');
      }
      assert.equal(D.engine.view(state).phase, 'contract');
    }
  }
});
