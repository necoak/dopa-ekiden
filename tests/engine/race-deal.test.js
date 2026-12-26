'use strict';
// 声の札を配る・引き直す（docs/api.md 11.5節「声の札」、docs/backlog.md T-649 の完了条件 1・3・6・8・9）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, at, deepFreeze, force } = require('../helpers/season.js');
const { CARDS, weightsOf } = require('../helpers/naive-race.js');

const D = loadEngineFast();
force.pass(D);
const { race, season } = D;
const raceOf = (seed, year = 1) => {
  const entry = play(D, season.create({ seed }), { until: at('entry', year) });
  return step(D, entry, season.actions(entry)[0]);
};
const sorted = (hand) => [...hand].sort().join();
// 札を持てるだけの、空の大会（n 区間を走り終えたところ）
const blank = (n = 0) => ({ calls: Array(n).fill(null), hand: null, deals: Array(8).fill(0) });

test('8区間のどの前にも、違う札が3枚。イベント dealt は enter・run・deal のいちばん最後で、中身は手と同じ。8区のあとは配らない', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    let out = raceOf(seed);
    for (let section = 1; section <= 8; section += 1) {
      const { day } = out.state;
      assert.ok(day.hand.length === 3 && new Set(day.hand).size === 3 && day.hand.every((key) => CARDS.includes(key)));
      assert.deepEqual(day.deals, Array(8).fill(0));
      assert.deepEqual(out.events.at(-1), { type: 'dealt', section, cards: day.hand, again: false, left: 3 });
      assert.equal(out.events.filter((e) => e.type === 'dealt').length, 1);
      out = step(D, out.state, { type: 'run', call: day.hand[section % 3] });
    }
    assert.equal(out.state.day.hand, null);
    assert.ok(out.events.every((e) => e.type !== 'dealt'));
    assert.deepEqual(season.actions(out.state), [{ type: 'next' }]);
    const { choices, plain } = season.view(out.state).race;
    assert.deepEqual([choices, plain], [[], null]);
  }
});

test('引き直し：3枚とも配り直し、前と同じ3枚の組にはならない。1大会に3回で、どの区間で使ってもよい。変わるのは手と回数だけ。4回目は断る', () => {
  for (let seed = 1; seed <= 60; seed += 1) {
    let s = deepFreeze(raceOf(seed).state);
    const at3 = [seed % 8, (seed * 3) % 8, (seed * 5) % 8]; // 引き直す区間（0から数える）
    const want = Array(8).fill(0);
    let left = 3;
    for (let i = 0; i < 8; i += 1) {
      for (const _ of at3.filter((k) => k === i)) {
        const { state, events } = step(D, s, { type: 'deal' });
        want[i] += 1;
        left -= 1;
        assert.notEqual(sorted(state.day.hand), sorted(s.day.hand));
        assert.deepEqual(events, [{ type: 'dealt', section: i + 1, cards: state.day.hand, again: true, left }]);
        assert.deepEqual(state, { ...s, day: { ...s.day, hand: state.day.hand, deals: want } });
        assert.equal(season.view(state).race.dealsLeft, left);
        s = deepFreeze(state);
      }
      assert.equal(season.actions(s).some((a) => a.type === 'deal'), left > 0);
      if (left === 0) assert.equal(season.apply(s, { type: 'deal' }).events[0].type, 'rejected');
      if (i < 7) s = deepFreeze(step(D, s, { type: 'run', call: s.day.hand[0] }).state);
    }
    assert.equal(left, 0);
  }
});

test('札は、シード・年・区間・その区間で何回目の配りか、だけで決まる：並べ方・朝の入れ替え・使った札・ほかの区間での引き直しで変わらない', () => {
  let swapped = 0;
  for (let seed = 1; seed <= 20; seed += 1) {
    const hands = Array.from({ length: 8 }, () => new Map()); // 区間ごとの、何回目の配りか → 手
    for (let way = 0; way < 6; way += 1) {
      play(D, raceOf(seed).state, {
        choose: randomChooser(D, `${seed}-${way}`),
        until: (s) => s.phase !== 'race',
        visit: (s, a, { state }) => {
          if (a.type === 'swap') {
            swapped += 1;
            assert.deepEqual(state.day.hand, s.day.hand);
          }
          if (!state.day.hand) return;
          const i = state.day.calls.length;
          const nth = state.day.deals[i];
          assert.deepEqual(state.day.hand, hands[i].get(nth) || state.day.hand);
          hands[i].set(nth, state.day.hand);
        },
      });
    }
  }
  assert.ok(swapped > 10);
});

test('ほかの抽選は1つも動かない：札を何回引き直しても、天候・出来・転倒・ライバル・タイムが同じ。札の流れだけを替えると、変わるのは札だけ', () => {
  const E = loadEngineFast();
  force.pass(E);
  const { stream } = E.rng;
  E.rng.stream = (seed, ...labels) => (labels[0] === 'call' ? stream(seed, 'x', ...labels) : stream(seed, ...labels));
  const noCards = (view) => {
    const { choices, ...rest } = view.race || {};
    return { ...view, race: rest };
  };
  let differs = 0;
  for (let seed = 1; seed <= 30; seed += 1) {
    let a = raceOf(seed, 1 + (seed % 3)).state;
    const entry = play(E, E.season.create({ seed }), { until: at('entry', 1 + (seed % 3)) });
    let b = step(E, entry, E.season.actions(entry)[0]).state;
    let c = a;
    for (let i = 0; i < 8; i += 1) {
      if (sorted(a.day.hand) !== sorted(b.day.hand)) differs += 1;
      assert.deepEqual(noCards(E.season.view(b)), noCards(season.view(a)));
      if (i % 3 === 0) c = step(D, c, { type: 'deal' }).state;
      const run = { type: 'run', call: null };
      const outs = [step(D, a, run), step(E, b, run), step(D, c, run)];
      const others = outs.map((o) => o.events.filter((e) => e.type !== 'dealt'));
      assert.deepEqual(others[1], others[0]);
      assert.deepEqual(others[2], others[0]);
      [a, b, c] = outs.map((o) => o.state);
      const { hand, deals, ...rest } = c.day;
      const { hand: _, deals: none, ...plain } = a.day;
      assert.deepEqual(rest, plain);
    }
  }
  assert.ok(differs > 150);
});

test('先の区間の札と、引き直したあとの札は、view・actions・イベントのどこにもない。画面に出るのは、いまの手と札の説明だけ', () => {
  for (let seed = 1; seed <= 10; seed += 1) {
    let s = raceOf(seed).state;
    for (let i = 0; i < 8; i += 1) {
      const view = season.view(s);
      const { choices, calls, runs, ...rest } = view.race;
      assert.deepEqual(choices.map((c) => c.call), s.day.hand);
      assert.deepEqual(calls.map((c) => c.key), CARDS);
      assert.ok(!/"(hand|deals|share|dealt)":/.test(JSON.stringify(view)));
      for (const { label } of calls) assert.ok(!JSON.stringify(rest).includes(label));
      s = step(D, s, { type: 'run', call: s.day.hand[2] }).state;
    }
  }
});

// 出やすさの表（docs/backlog.md T-649）から、同じ札の入らない3枚の組の確率を数える
const SHARE = { push: 26, calm: 26, water: 20, cheer: 12, front: 10, secret: 5.3, zone: 0.7 };
function handOdds() {
  const cards = Object.fromEntries(CARDS.map((key) => [key, 0]));
  const some = { rare: 0, super: 0, dopa: 0 };
  for (const a of CARDS) for (const b of CARDS) for (const c of CARDS) {
    if (a === b || b === c || a === c) continue;
    const p = (((SHARE[a] / 100) * SHARE[b]) / (100 - SHARE[a]) * SHARE[c]) / (100 - SHARE[a] - SHARE[b]);
    const best = Math.max(...[a, b, c].map((key) => CARDS.indexOf(key)));
    for (const key of [a, b, c]) cards[key] += p / 3;
    if (best >= 3) some.rare += p;
    if (best >= 5) some.super += p;
    if (best >= 6) some.dopa += p;
  }
  return { cards, some };
}

test('出やすさ：5万回配って、札ごとの割合が表からの計算の ±0.5pt。レア以上のある組 79%、激レア以上 22%、ドパ級 2.8%（±0.7pt）。左の1枚は表のとおり', () => {
  const n = 50000;
  const { cards, some } = handOdds();
  const got = Object.fromEntries(CARDS.map((key) => [key, 0]));
  const left = { ...got };
  const have = { rare: 0, super: 0, dopa: 0 };
  for (let k = 0; k < n; k += 1) {
    const { hand } = race.deal(blank(k % 8), Math.floor(k / 32), 1 + (Math.floor(k / 8) % 4)).day;
    for (const key of hand) got[key] += 1;
    left[hand[0]] += 1;
    const best = Math.max(...hand.map((key) => CARDS.indexOf(key)));
    have.rare += best >= 3;
    have.super += best >= 5;
    have.dopa += best >= 6;
  }
  for (const key of CARDS) {
    assert.ok(Math.abs((100 * got[key]) / n / 3 - 100 * cards[key]) <= 0.5, `${key} ${got[key] / n / 3}（${cards[key]}）`);
    assert.ok(Math.abs((100 * left[key]) / n - SHARE[key]) <= 0.7, `左 ${key} ${left[key] / n}`);
  }
  for (const [key, percent] of [['rare', 79], ['super', 22], ['dopa', 2.8]]) {
    assert.ok(Math.abs(100 * some[key] - percent) < 0.5, `計算 ${key} ${some[key]}`);
    assert.ok(Math.abs((100 * have[key]) / n - 100 * some[key]) <= 0.7, `${key} ${have[key] / n}（${some[key]}）`);
  }
});

test('3枚とも損（声なしより平均の秒が遅い）の組は出ない：本番力1〜100・5つの天候・8区間・悪路のどれでも、損になりうる札は1種類まで', () => {
  const SEC = [90, 20, 0, -30, -60];
  const losers = new Set();
  for (const weather of ['sunny', 'cold', 'hot', 'rain', 'snow']) {
    for (let i = 0; i < 8; i += 1) {
      for (let nerve = 1; nerve <= 100; nerve += 1) {
        for (const slip of weather === 'snow' && (i === 3 || i === 4) ? [0.02, 0.3, 0.6] : [0]) {
          const mean = (call) => {
            const w = weightsOf(i, nerve, call, weather);
            return w.reduce((x, v, k) => x + v * SEC[k], 0) / w.reduce((x, v) => x + v) + 255 * slip * (call === 'calm' ? 0.5 : 1);
          };
          const lose = CARDS.filter((key) => mean(key) > mean(null) + 1e-9);
          assert.ok(lose.length <= 1, `${weather} ${i + 1}区 本番力${nerve}：${lose}`);
          lose.forEach((key) => losers.add(key));
        }
      }
    }
  }
  assert.deepEqual([...losers], ['push']);
});
