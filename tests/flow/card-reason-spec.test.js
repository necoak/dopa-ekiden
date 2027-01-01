'use strict';
// 声の札の「おすすめ」と理由の一言が、3枚の％と食い違わないか（持ち主：qa）。
// 正は docs/backlog.md の T-649 の完了条件2と、D-066 (2)（「前を抜く」「守れる」と言うのは、その％が3枚の中でもいちばんのときだけ）。
// 画面の一言は reason.key ごとに1つ（chase「前を抜くなら、これがいちばん」・guard「順位を守るなら、これがいちばん」…）。
// 1区の前は「8位以内で渡す％」（top8）を、前を抜く％の代わりに比べる。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

test('T-649 の2：おすすめは1枚。理由の一言は、3枚の％と食い違わない', () => {
  const D = loadEngineFast();
  const margin = D.config.call.adviceMargin;
  const seen = { sure: 0, slip: 0, chase: 0, guard: 0, both: 0, even: 0 };
  const n = (x) => x || 0; // いない相手の％（null）は 0
  for (let seed = 1; seed <= 60; seed += 1) {
    let state = D.engine.create({ seed, mode: D.config.modes[0].key, school: D.engine.suggestSchool(seed) });
    const ai = { recruit: 'advised', place: 'advised', menu: 'advised', lineup: 'advised', call: ['advised', 'dealer', 'random'][seed % 3], swap: 'advised' };
    for (let guard = 0; guard < 500; guard += 1) {
      const view = D.engine.view(state);
      if (view.phase === 'race' && !view.race.done) {
        const { choices, plain, next } = view.race;
        const where = `seed ${seed}・${view.year}年目・${next}区`;
        assert.equal(choices.length, 3, where);
        assert.equal(new Set(choices.map((c) => c.call)).size, 3, `${where}：同じ札が並んでいる`);
        const best = choices.filter((c) => c.best);
        assert.equal(best.length, 1, where);
        assert.deepEqual(choices.map((c) => Boolean(c.reason)), choices.map((c) => c.best), where);
        const [b] = best;
        const front = (c) => n(c.pass) + n(c.top8);
        const key = b.reason.key;
        seen[key] += 1;
        if (key === 'sure') assert.ok(['super', 'dopa'].includes(b.rare), where);
        if (key === 'chase') {
          assert.ok(front(b) > front(plain), `${where}：前を抜く％が、声なしより増えていない`);
          assert.ok(choices.every((c) => front(c) <= front(b)), `${where}：「前を抜くなら、これがいちばん」なのに、もっと高い札がある`);
        }
        if (key === 'guard') {
          assert.ok(n(b.passed) < n(plain.passed), `${where}：抜かれる％が、声なしより減っていない`);
          assert.ok(choices.every((c) => n(c.passed) >= n(b.passed)), `${where}：「順位を守るなら、これがいちばん」なのに、もっと低い札がある`);
        }
        if (key === 'slip') assert.ok(b.slip < plain.slip, `${where}：転倒の％が減っていない`);
        if (key === 'both') {
          // 「つり合いがいちばん」：差がないとみなす幅（adviceMargin）より上の札はない
          const score = (c) => front(c) - n(c.passed);
          assert.ok(choices.every((c) => score(c) <= score(b) + margin), `${where}：つり合いのもっとよい札がある`);
        }
      }
      const action = D.sim.choose(state, ai);
      if (!action) break;
      state = D.engine.apply(state, action).state;
    }
  }
  for (const [k, count] of Object.entries(seen)) assert.ok(count > 0, `${k} の場面がない`);
});
