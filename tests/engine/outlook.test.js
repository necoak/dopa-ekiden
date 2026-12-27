'use strict';
// 秋に突破する見込み（企画書5節「練習の行き先」、docs/api.md 11.3節の chance・qualifyChance、T-632 完了条件1〜3）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast, loadEngineEven } = require('../helpers/engine.js');
const { step, randomChooser, play, toSummer, at } = require('../helpers/season.js');
const { measureOutlook, outlookProblems } = require('../helpers/outlook.js');

const Dopa = loadEngineEven(); // 予選会の見込みだけを見る（強さ合わせの手は外す。免除の年が、ほとんどなくなるため）
const { season } = Dopa;
const copy = (v) => JSON.parse(JSON.stringify(v));
const PACES = ['genius', 'early', 'normal', 'late', 'lazy'];

test('自校の見込みと qualifyChance は、いつも同じ数。受ける行き先の全部に付く。免除の年・勧誘・予選会のあとは null。秋の練習のあとは、いまの力での見込み', () => {
  const seen = { exempt: 0, trained: 0, open: 0, summer: 0 };
  for (let seed = 0; seed < 40; seed += 1) {
    play(Dopa, season.create({ seed, mode: seed % 2 ? 'easy' : 'normal' }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, a, { state }) => {
        const v = season.view(state);
        if (state.phase !== 'train' && !(state.phase === 'qualifier' && !state.qualifier)) return assert.equal(v.qualifyChance, null, state.phase);
        if (state.exempt) {
          seen.exempt += 1;
          assert.equal(v.qualifyChance, null);
          return assert.ok(!v.train.board || v.train.board.places.every((p) => p.chance === null));
        }
        if (state.phase === 'qualifier' || v.train.done) {
          seen.trained += 1;
          // 手で数えた：走れる部員の総合の上位8人の平均が、53.5 からぶれ 3 のいくつ分上か
          const totals = state.members.filter((m) => m.rest === 0).map((m) => Object.values(m.abilities).reduce((x, y) => x + y, 0) / 5).sort((x, y) => y - x);
          const z = (totals.slice(0, 8).reduce((x, y) => x + y, 0) / 8 - 53.5) / 3;
          return assert.equal(v.qualifyChance, Math.min(99, Math.max(1, Math.round(Dopa.util.normalCdf(z) * 100))));
        }
        seen.open += 1;
        seen.summer += v.train.places.length > 1;
        const { places } = v.train.board;
        assert.deepEqual([places[0].key, places[0].chance], ['home', v.qualifyChance]);
        return assert.ok(places.every((p) => p.chance >= 1 && p.chance <= 99));
      },
    });
  }
  assert.ok(Object.values(seen).every((n) => n > 30), JSON.stringify(seen));
});

test('見込みが当たる：1年目の春・夏・秋の回の前で、行き先ごとに（個人メニューはおすすめと、得意を伸ばすの2通り）、平均 ±4pt、5つの帯のそれぞれ ±8pt（人の少ない帯は見ない）', () => {
  // 2万契約では node tests/helpers/outlook.js（帯は800人以上）。ここは3千契約で、帯は300人以上
  for (const menu of ['advised', 'suit']) assert.deepEqual(outlookProblems(measureOutlook(Dopa, { n: 3000, menu }), 300), [], menu);
});

test('見込みは config から導く：確率・倍率・ライン・ぶれを大きく動かしても、そのとおりに当たる。覚えた分布も作り直す', () => {
  const changes = {
    故障が多い: (c) => (c.train.injury.prob = 0.12),
    覚醒が多い: (c) => (c.train.awakening.prob = 0.2),
    役の伸びが大きい: (c) => {
      c.reel.tiers[1].growth = [3, 5];
      c.qualifier.line = 60;
    },
    海外の倍率が大きい: (c) => {
      c.train.places[3].hugeTimes = 9;
      c.qualifier.line = 57;
    },
    予選会のぶれとライン: (c) => Object.assign(c.qualifier, { spread: 6, line: 53 }),
    伸びのぶれが広い: (c) => (c.train.memberSpread = [0.2, 2.6]),
  };
  const usual = measureOutlook(Dopa, { n: 1 });
  for (const [name, change] of Object.entries(changes)) {
    const D = loadEngineFast();
    assert.deepEqual(measureOutlook(D, { n: 1 }), usual); // 先に、もとの値で分布を覚えさせる
    change(D.config);
    assert.deepEqual(outlookProblems(measureOutlook(D, { n: 1500 }), 300), [], name); // 1500契約で、平均の標準誤差が 1.3pt ほど
  }
});

test('素質を漏らさない：開いていない素質だけを替えた state で、view と actions が1文字も変わらない。seed だけを替えても、行き先と見込みは同じ', () => {
  let closed = 0;
  for (let seed = 1; seed <= 25; seed += 1) {
    play(Dopa, season.create({ seed, mode: seed % 3 ? 'normal' : 'easy' }), {
      choose: randomChooser(Dopa, seed),
      until: at('contract'),
      visit: (s, a, { state }) => {
        if (state.phase !== 'train') return;
        const all = (x) => JSON.stringify([season.view(x), season.actions(x)]);
        if (state.train.done === 0) {
          for (const shift of [1, 2, 3, 4]) {
            const other = copy(state);
            for (const m of other.members.filter((x) => x.grade === 1)) m.pace = PACES[(PACES.indexOf(m.pace) + shift) % 5];
            assert.equal(all(other), all(state));
          }
          if (!state.exempt) closed += 1;
        }
        const pick = (x) => JSON.stringify([season.view(x).train.board, season.view(x).train.menus, season.view(x).qualifyChance]);
        for (const other of [1, 999, 4294967295]) assert.equal(pick({ ...state, seed: other }), pick(state));
      },
    });
  }
  assert.ok(closed > 30, `${closed}`);
  // 1回練習して開いたあとは、素質で見込みが変わる（上の確かめが、見込みの違いを見つけられる）
  const opened = step(Dopa, step(Dopa, season.create({ seed: 1 }), { type: 'recruit', picks: [0, 1, 2] }).state, { type: 'train', place: 'home' }).state;
  const lazy = copy(opened);
  for (const m of lazy.members) m.pace = 'lazy';
  assert.ok(season.view(lazy).qualifyChance < season.view(opened).qualifyChance);
});

test('見込みは、部員の順によらない。計算で state も config も変わらない', () => {
  const state = { ...toSummer(Dopa, step(Dopa, season.create({ seed: 8 }), { type: 'recruit', picks: [1, 3, 5] }).state), money: 340 };
  const before = JSON.stringify([state, Dopa.config]);
  const { menus } = season.view(state).train.board;
  const chances = (s) => season.trainBoard(s, { menus }).places.map((p) => p.chance);
  const want = chances(state);
  assert.equal(want.length, 5);
  assert.deepEqual(chances({ ...state, members: state.members.slice().reverse() }), want);
  assert.deepEqual(chances(state), want);
  assert.equal(JSON.stringify([state, Dopa.config]), before);
});
