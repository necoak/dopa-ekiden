'use strict';
// 自動で最後まで遊ぶ（docs/backlog.md T-103 完了条件2〜4）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineEven } = require('../helpers/engine.js');
const { first, randomChooser, play } = require('../helpers/season.js');

const Dopa = loadEngineEven(); // 強さ合わせの手を外す（でたらめに選んでも、3つの終わり方が全部出るように）
const { season } = Dopa;
const N = 500;
const VIEW_EVERY = 4; // view は重いので、4回に1回の人だけ1歩ごとに見る（形の検査は season-view.test.js）
const SPINS = ['train', 'qualify', 'run'];

function careers(chooserOf) {
  const endings = {};
  for (let seed = 0; seed < N; seed += 1) {
    const spins = new Array(10).fill(0);
    const watch = seed % VIEW_EVERY === 0;
    const end = play(Dopa, season.create({ seed, mode: seed % 2 ? 'easy' : 'normal' }), {
      choose: chooserOf(seed),
      visit: (s, a, { state }) => {
        if (SPINS.includes(a.type)) spins[s.year - 1] += 1;
        if (watch) season.view(state);
        if (state.members === s.members) return;
        const size = state.phase === 'recruit' ? 9 : 12;
        assert.equal(state.members.length, size);
        for (const grade of [1, 2, 3, 4]) {
          assert.equal(state.members.filter((m) => m.grade === grade).length, size === 9 && grade === 1 ? 0 : 3);
        }
        for (const m of state.members) {
          for (const key of Object.keys(m.abilities)) assert.ok(m.abilities[key] >= 1 && m.abilities[key] <= 100, `シード${seed} ${key}`);
        }
      },
    });
    assert.equal(end.phase, 'contract');
    // 1年のスピン：予選会ありで12、免除で11、落選の年は4
    end.history.forEach((y, i) => assert.equal(spins[i], y.exempt ? 11 : y.qualifier.passed ? 12 : 4, `シード${seed} ${y.year}年目`));
    assert.equal(end.history.length, end.ending === 'dismissed' ? end.year : 10);
    // シード権の翌年だけ免除
    end.history.forEach((y, i) => assert.equal(y.exempt, i > 0 && end.history[i - 1].seeded));
    endings[end.ending] = (endings[end.ending] || 0) + 1;
  }
  return endings;
}

test(`先頭の操作だけを選び続けても、${N}回すべてが契約の終わりに着く`, () => {
  assert.equal(Object.keys(careers(() => first)).length, 3, '終わり方3つが、それぞれ1回以上出る');
});

test(`でたらめに選んでも、${N}回すべてが契約の終わりに着く`, () => {
  assert.equal(Object.keys(careers((seed) => randomChooser(Dopa, seed))).length, 3);
});
