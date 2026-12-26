'use strict';
// 自動プレイ（docs/api.md 9.5節、docs/backlog.md「自動プレイの決め方」）と、tools/sim.mjs。

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { play, at, deepFreeze } = require('../helpers/season.js');
const { mixOf } = require('../helpers/naive-race.js');

const BASE = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
const create = (D, seed, mode = 'normal') => D.season.create({ seed, mode });
const walk = (D, seed, ai, visit, until) => play(D, create(D, seed), { choose: (_, s) => D.sim.choose(s, ai), visit, until });

// 触ったら落ちる state。seed を渡したときだけ、抽選の種の state.seed は読める（docs/api.md 9.5節）
const guarded = (seed) => new Proxy({}, {
  get(_, key) {
    if (key === 'seed' && seed !== undefined) return seed;
    throw new Error(`state.${String(key)} を読んだ`);
  },
  has() { throw new Error('state を調べた'); },
  ownKeys() { throw new Error('state を調べた'); },
});
const untouchable = guarded();
// 作った view を見せて、操作を1つ選ばせる。state に触ったら落ちる
function chooseFrom(view, ai) {
  const D = loadEngineFast();
  D.season.view = () => deepFreeze(structuredClone(view));
  return D.sim.choose(untouchable, { ...BASE, ...ai });
}

// ---- choose ----

test('choose が読むのは view だけ。state から読むのは、抽選で決めるときの種（state.seed）だけで、同じ操作を選ぶ', () => {
  const D = loadEngineFast();
  const ais = [BASE, { recruit: 'random', place: 'random', menu: 'none', lineup: 'random', call: 'random' }, { ...BASE, lineup: 'total', call: 'dealer' }, { ...BASE, menu: 'next' }, { ...BASE, menu: 'suit' }, { ...BASE, place: 'camp' }, { ...BASE, reader: true }, { ...BASE, call: 'early' }, { ...BASE, call: 'rarest' }, { ...BASE, call: 'advised', place: 'advised' }, { ...BASE, lineup: 'auto' }, { ...BASE, recruit: 'pace', place: 'cross' }, { ...BASE, recruit: 'type', place: 'use' }, { ...BASE, recruit: 'mark', place: 'sell' }, { ...BASE, recruit: 'gamble', place: 'sellAlways' }, { ...BASE, recruit: 'safe' }, { ...BASE, recruit: 'rough', lineup: 'forecast', call: 'snow', swap: 'morning' }];
  const phases = new Set();
  for (const ai of ais) {
    const E = loadEngineFast();
    let view = null;
    E.season.view = () => view;
    walk(D, 3, ai, (state, action) => {
      view = deepFreeze(D.season.view(state));
      phases.add(state.phase);
      // 抽選で決めるのは、夏の行き先と、勧誘・並べ方・札が random のとき。ほかは seed も読まない
      const draws = (action.type === 'train' && ai.place === 'random' && view.train.index === 2) || (action.type === 'recruit' && ai.recruit === 'random') || (action.type === 'enter' && ai.lineup === 'random') || (action.type === 'run' && ai.call === 'random');
      assert.deepEqual(E.sim.choose(draws ? guarded(state.seed) : untouchable, ai), action);
      assert.deepEqual(D.sim.choose(state, ai), action, '2回聞いても同じ');
    });
  }
  assert.equal(phases.size, 7);
  const end = walk(D, 3, BASE);
  assert.equal(D.sim.choose(end, BASE), null, '契約が終わっていれば null');
});

test('勧誘 total：見えている総合の高い順に3人。同じなら番号の小さいほう。random：重なりなしの3人を、かたよりなく', () => {
  const view = (totals) => ({ phase: 'recruit', year: 1, members: [], recruit: { pick: 3, candidates: totals.map((total, index) => ({ index, total })) } });
  const picks = (totals) => chooseFrom(view(totals), { recruit: 'total' }).picks;
  assert.deepEqual(picks([21, 33, 22, 45, 33, 33]), [3, 1, 4]);
  assert.deepEqual(picks([22, 22, 22, 22, 22, 22]), [0, 1, 2]);
  assert.deepEqual(picks([9, 20, 30, 40, 100, 100]), [4, 5, 3]);

  const D = loadEngineFast();
  const n = 3000;
  const counts = new Array(6).fill(0);
  for (let seed = 1; seed <= n; seed += 1) {
    const { picks } = D.sim.choose(create(D, seed), { ...BASE, recruit: 'random' });
    assert.equal(new Set(picks).size, 3);
    for (const i of picks) counts[i] += 1;
  }
  for (const c of counts) assert.ok(Math.abs(c / n - 0.5) < 0.04, counts.join());
});

// 勧誘の場面の view。list：候補の [総合, 見立て, 型]。weak：弱点の区間の番号
const recruitView = (year, list, { members = [], weak = [] } = {}) => {
  const { member } = loadEngineFast();
  return {
    phase: 'recruit', year, members,
    recruit: {
      pick: 3, weak: weak.map((no) => ({ no })),
      candidates: list.map(([total, read = 'steady', type = 'sprint'], index) => {
        const sections = member.viewSuits(type);
        return { index, total, read: member.viewRead(read), sections, marks: weak.filter((no) => sections.some((x) => x.no === no)).map((no) => ({ no })) };
      }),
    },
  };
};
// 見立てごとの、素質の倍率の期待値（企画書3節の2つの表から手で計算した）
const EXPECTED = { finished: 0.9 * 0.7 + 0.1 * 1.25, promising: 0.7 * 0.7 + 0.3 * 1.25, steady: 1, upside: 0.45 * 1.8 + 0.4 + 0.15 * 0.4, gamble: 0.5 * 1.8 + 0.5 * 0.4 };

test('勧誘 pace：総合 ＋ 1年の伸びの目安 × 残りの年 × 素質の倍率の期待値 の高い順。同じなら番号の小さいほう', () => {
  const { growthPerYear } = loadEngineFast().config.sim;
  // 残りの年は、その人の卒業まで（4年）。8年目からは、契約の終わりまで。ほかの見立てが、堅実の50と並ぶ点の、上と下を見る
  for (const [year, left] of [[1, 4], [2, 4], [6, 4], [7, 4], [8, 3], [9, 2], [10, 1]]) {
    for (const read of ['finished', 'promising', 'upside', 'gamble']) {
      const even = 50 + growthPerYear * left * (1 - EXPECTED[read]);
      const picks = (total) => chooseFrom(recruitView(year, [[50], [total, read], [0], [0], [99], [99]]), { recruit: 'pace' }).picks;
      assert.deepEqual(picks(even + 0.5), [4, 5, 1], `${year}年目 ${read}`);
      assert.deepEqual(picks(even - 0.5), [4, 5, 0], `${year}年目 ${read}`);
    }
  }
  assert.deepEqual(chooseFrom(recruitView(9, [[30], [31], [31], [31], [31], [30]]), { recruit: 'pace' }).picks, [1, 2, 3]);
});

test('勧誘 gamble・safe：賭けの大きい順・小さい順に3人。同じ大きさなら見積もりの高いほう、それも同じなら番号の小さいほう', () => {
  const picks = (recruit, list, year = 10) => chooseFrom(recruitView(year, list), { recruit }).picks;
  const list = [[30, 'steady'], [10, 'gamble'], [40, 'finished'], [20, 'upside'], [35, 'promising'], [12, 'gamble']];
  assert.deepEqual(picks('gamble', list), [5, 1, 4]);
  assert.deepEqual(picks('safe', list), [2, 0, 4]);
  // 中どうし：10年目は大器かも（総合が高い）、1年目は伸びしろ（化ける）が上になる差
  const mids = [[30, 'steady'], [31, 'promising'], [25, 'upside'], [31, 'steady'], [32, 'steady'], [10, 'gamble']];
  assert.deepEqual([picks('gamble', mids, 10), picks('gamble', mids, 1)], [[5, 1, 2], [5, 2, 1]]);
  assert.deepEqual(picks('gamble', new Array(6).fill([20, 'gamble'])), [0, 1, 2]);
  assert.deepEqual(picks('safe', new Array(6).fill([20, 'steady'])), [0, 1, 2]);
});

test('勧誘 mark：弱点の順に、印の付いた候補の中で見積もりがいちばん高い1人。もう取った人が持っていれば次へ。残りは見積もりの順', () => {
  const picks = (weak, list) => chooseFrom(recruitView(10, list, { weak }), { recruit: 'mark' }).picks;
  const list = [[50, 'steady', 'rough'], [49, 'steady', 'rough'], [20, 'steady', 'mountain'], [21, 'steady', 'mountain'], [19, 'steady', 'marathon'], [48, 'steady', 'rough']];
  assert.deepEqual(picks([], list), [0, 1, 5], '弱点がなければ pace と同じ');
  assert.deepEqual(picks([4], list), [3, 0, 1]);
  assert.deepEqual(picks([4, 7], list), [3, 4, 0]);
  assert.deepEqual(picks([7, 4], list), [4, 3, 0], '弱点の順');
  assert.deepEqual(picks([3, 4], list), [3, 0, 1], '印の付いた候補がいない弱点は飛ばす');
  // 2区と7区の両方に向く長距離型を取ったら、もう1つの弱点は飛ばす
  const both = [[30, 'steady', 'distance'], [25, 'steady', 'marathon'], [50, 'steady', 'mountain'], [49, 'steady', 'mountain'], [10, 'steady', 'sprint'], [48, 'steady', 'mountain']];
  assert.deepEqual(picks([7, 2], both), [0, 2, 3]);
  // 見積もりは素質の期待値も入れる：総合が同じなら、伸びしろ（1.27倍）が完成型（0.755倍）より上
  assert.deepEqual(picks([4], [[60], [59], [58], [30, 'finished', 'mountain'], [30, 'upside', 'mountain'], [57]]), [4, 0, 1]);
});

// 人（区間ごとの値の表）を区間に1人ずつ置いたときの、値の合計の最大。置かない人も、空く区間もあってよい
function largestTotal(rows) {
  const memo = new Map();
  const from = (m, used) => {
    if (m === rows.length) return 0;
    const key = m * 256 + used;
    if (!memo.has(key)) {
      let best = from(m + 1, used);
      rows[m].forEach((value, s) => {
        if (!(used & (1 << s))) best = Math.max(best, value + from(m + 1, used | (1 << s)));
      });
      memo.set(key, best);
    }
    return memo.get(key);
  };
  return from(0, 0);
}

// 1日の天候の割合（企画書6節の予報の表から手で計算した）：型の重み × 確率の合計
const SHARE = {
  hot: 0.15 * 0.6,
  rain: 0.35 * 0.1 + 0.18 * 0.55 + 0.12 * 0.15 + 0.15 * 0.05,
  snow: 0.2 * 0.25 + 0.18 * 0.15 + 0.12 * 0.5,
};

test('勧誘 type：この春の1年生が4年の正月（契約の終わりが先なら、10年目）にいる部員と合わせて、そのときの適性（天候の割合で混ぜたもの）× 係数 − 雪の転倒の合計の見積もりが、20通りの組でいちばん大きい', () => {
  const D = loadEngineFast();
  const { abilities, types, paces } = D.config.member;
  const { growthPerYear } = D.config.sim;
  // 開いている部員は本当の倍率、候補は見立ての期待値
  const timesOf = (person) => (person.read ? EXPECTED[person.read.key] : paces.find((p) => p.key === person.pace.key).growthTimes);
  const seen = new Array(10).fill(0);
  let differs = 0;
  for (let seed = 1; seed <= 12; seed += 1) {
    walk(D, seed, { ...BASE, recruit: 'type' }, (state, action) => {
      if (action.type !== 'recruit') return;
      const view = D.season.view(state);
      const left = Math.min(4, 11 - view.year); // 練習する年の数
      const row = (person, now) => {
        const grown = growthPerYear * left * timesOf(person);
        const last = (key) => Math.min(100, Math.max(1, now(key) + grown));
        const slip = Math.min(0.6, Math.max(0.02, 0.3 - (last('rough') - 50) * 0.01)) * 255; // 転倒の見込み × 平均の長さ
        return D.config.race.sections.map((s, i) => {
          const fit = s.weights.reduce((sum, w) => sum + w.weight * last(w.ability), 0);
          const mixed = Object.entries(SHARE).reduce((sum, [weather, share]) => {
            const [key, weight] = mixOf(i, weather);
            return key ? sum + share * weight * (last(key) - fit) : sum;
          }, fit);
          return s.secPerPoint * mixed - (i === 3 || i === 4 ? SHARE.snow * slip : 0);
        });
      };
      const stay = view.members.filter((m) => m.grade + left - 1 <= 4).map((m) => row(m, (key) => m.abilities.find((a) => a.key === key).value));
      assert.equal(stay.length, 3 * (4 - left));
      const rookies = view.recruit.candidates.map((c) => {
        const type = types.find((t) => t.key === state.candidates[c.index].type);
        const base = c.total - (type.bonus * type.abilities.length) / abilities.length;
        return row(c, (key) => base + (type.abilities.includes(key) ? type.bonus : 0));
      });
      const totalOf = (picks) => largestTotal([...stay, ...picks.map((i) => rookies[i])]);
      let best = 0;
      for (let a = 0; a < 6; a += 1) for (let b = a + 1; b < 6; b += 1) for (let c = b + 1; c < 6; c += 1) best = Math.max(best, totalOf([a, b, c]));
      assert.ok(Math.abs(totalOf(action.picks) - best) < 1e-6, `seed ${seed} ${view.year}年目`);
      assert.equal(new Set(action.picks).size, 3);
      seen[view.year - 1] += 1;
      const pace = D.sim.choose(state, { ...BASE, recruit: 'pace' }).picks;
      if (pace.slice().sort().join() !== action.picks.slice().sort().join()) differs += 1;
    });
  }
  assert.ok(seen.every((n) => n >= 8), seen.join());
  assert.ok(differs > 10, '見積もりだけで選ぶのとは違う組になる');
});

test('勧誘 type：総合と見立てが同じなら、型で足りない所を埋める。いる部員が変われば、選ぶ型も変わる', () => {
  const abilitiesOf = (high) => ['speed', 'stamina', 'mountain', 'rough', 'nerve'].map((key) => ({ key, value: high.includes(key) ? 80 : 50 }));
  const member = (high, i) => ({ id: `m${i}`, grade: 3, pace: { key: 'normal' }, read: null, abilities: abilitiesOf(high) });
  // 10年目の春。残る9人は、山か、山以外が高い
  const pickedTypes = (high) => {
    const list = ['sprint', 'mountain', 'marathon', 'mountain', 'sprint', 'marathon'].map((type) => [45, 'steady', type]);
    const { picks } = chooseFrom(recruitView(10, list, { members: Array.from({ length: 9 }, (_, i) => member(high, i)) }), { recruit: 'type' });
    return new Set(picks.map((i) => list[i][2]));
  };
  assert.ok(pickedTypes(['speed', 'stamina', 'rough', 'nerve']).has('mountain'), '山に強い人がいないので、山型を入れる');
  const others = pickedTypes(['mountain', 'rough']);
  assert.ok(others.has('sprint') && others.has('marathon'), '山は足りているので、スピードとスタミナを入れる');
});

test('行き先：key を渡すと、夏はいつもそこ。払えない夏と、春と秋は自校', () => {
  const D = loadEngineFast();
  for (const { key } of D.config.train.places) {
    let went = 0;
    for (let seed = 1; seed <= 5; seed += 1) {
      walk(D, seed, { ...BASE, place: key }, (state, action) => {
        if (action.type !== 'train') return;
        const open = D.season.actions(state).some((a) => a.place === key);
        assert.equal(action.place, open ? key : 'home');
        if (open) went += 1;
      });
    }
    assert.ok(went >= 10, key);
  }
});

// 練習の場面の view。secs：見込みの秒（並びは config の表の順。払えない行き先は並べない）、index：次が何回目か
const trainView = (amount, secs, { index = 2, year = 1, best = null, order = {} } = {}) => {
  const all = loadEngineFast().config.train.places.map(({ key, cost, income }, i) => ({ key, cost, income, sec: secs[i] }));
  const places = index === 2 ? all.filter((p) => p.cost <= amount) : all.slice(0, 1);
  const board = { menus: {}, places: places.map(({ key, sec }) => ({ key, sec, best: key === best, order: order[key] || null })) };
  return { phase: 'train', year, members: [], money: { amount, sponsors: 1, sponsorsMax: 5 }, train: { done: false, index, count: 3, places, menus: [], board, last: null } };
};
const pickPlace = (view, place) => chooseFrom(view, { place }).place;

test('行き先 use：夏に、営業を除いて費用がいちばん高い所。同じなら、速くなる見込みの大きいほう', () => {
  const [low, high] = [[50, 60, 70, 80, 99], [50, 70, 60, 80, 99]];
  for (const [amount, secs, want] of [[0, low, 'home'], [99, low, 'home'], [100, low, 'altitude'], [100, high, 'cross'], [329, high, 'cross'], [330, low, 'abroad'], [900, high, 'abroad']]) {
    assert.equal(pickPlace(trainView(amount, secs), 'use'), want, `${amount}万円`);
  }
  assert.equal(pickPlace(trainView(100, [50, 60, 60, 80, 99]), 'use'), 'cross', '秒も同じなら、表の先');
  for (const index of [1, 3]) for (const kind of ['use', 'sell', 'sellAlways', 'random', 'advised', 'camp', 'abroad']) assert.equal(pickPlace(trainView(900, low, { index }), kind), 'home');
});

test('行き先 sell は1年目の夏だけ、sellAlways は毎年の夏に営業。ほかの夏は use。advised はおすすめ、camp は合宿の札（なければおすすめ）', () => {
  const secs = [50, 60, 70, 80, 99];
  for (const year of [1, 2, 3, 4]) {
    assert.equal(pickPlace(trainView(120, secs, { year }), 'sell'), year === 1 ? 'sales' : 'altitude', `${year}年目`);
    assert.equal(pickPlace(trainView(120, secs, { year }), 'sellAlways'), 'sales');
  }
  const shown = { best: 'abroad', order: { abroad: 1, cross: 2, sales: 3 } };
  assert.equal(pickPlace(trainView(340, secs, shown), 'advised'), 'abroad');
  assert.equal(pickPlace(trainView(340, secs, shown), 'camp'), 'cross');
  assert.equal(pickPlace(trainView(60, secs, { best: 'home', order: { home: 1, sales: 2 } }), 'camp'), 'home');
  const D = loadEngineFast();
  for (const [place, years] of [['sell', [1]], ['sellAlways', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]], ['use', []], ['random', []]]) {
    for (const row of D.sim.careers({ n: 10, mode: 'normal', prestige: 0, ai: { ...BASE, place } })) {
      const sold = row.years.filter((y) => y.places.includes('sales'));
      assert.deepEqual(sold.map((y) => y.year), years.filter((no) => no <= row.years.length), place);
      assert.ok(row.years.every((y) => y.places.length === 3 && y.places[0] === 'home' && y.places[2] === 'home'), '春と秋は自校');
    }
  }
});

test('行き先 random：部費の足りる所から、かたよりなく（営業のほか）。払えないものも入れた4つを混ぜるので、同じ種なら、払えるようになっても行き先が替わるのは、そこが先頭のときだけ。年が変われば引きなおす', () => {
  const D = loadEngineFast();
  const counts = { 120: {}, 340: {} };
  let kept = 0;
  let moved = 0;
  const summers = Array.from({ length: 600 }, (_, seed) => play(D, create(D, seed), { until: (s) => s.phase === 'train' && s.train.done === 1 }));
  for (const s of summers) {
    const [some, all] = [120, 340].map((money) => D.sim.choose({ ...s, money }, BASE).place);
    counts[120][some] = (counts[120][some] || 0) + 1;
    counts[340][all] = (counts[340][all] || 0) + 1;
    if (all === some) kept += 1;
    else {
      moved += 1;
      assert.equal(all, 'abroad');
    }
  }
  assert.deepEqual([Object.keys(counts[120]).sort(), Object.keys(counts[340]).sort()], [['altitude', 'cross', 'home'], ['abroad', 'altitude', 'cross', 'home']]);
  for (const n of Object.values(counts[120])) assert.ok(Math.abs(n / 600 - 1 / 3) < 0.07, JSON.stringify(counts));
  for (const n of Object.values(counts[340])) assert.ok(Math.abs(n / 600 - 1 / 4) < 0.07, JSON.stringify(counts));
  assert.ok(kept > 400 && moved > 100);
  // 同じ契約の1年目と2年目の夏は、別の抽選（同じになるのは4回に1回）
  const pairs = summers.slice(0, 300).map((s) => [s, play(D, s, { until: (x) => x.phase === 'contract' || (x.year === 2 && x.phase === 'train' && x.train.done === 1) })]).filter(([, next]) => next.phase === 'train');
  const same = pairs.filter((pair) => new Set(pair.map((s) => D.sim.choose({ ...s, money: 340 }, BASE).place)).size === 1).length;
  assert.ok(pairs.length > 250 && Math.abs(same / pairs.length - 1 / 4) < 0.08, `${same} ${pairs.length}`);
});

test('個人メニュー：advised はおすすめ、none はなし、suit はいまの適性がいちばん高い区間、next は1〜3年を来年の並びの区間に。いつも12人ぶんで、残す人（keep）はいない', () => {
  const D = loadEngineFast();
  const seen = { moved: 0, bench: 0, last: 0 };
  for (let seed = 1; seed <= 12; seed += 1) {
    walk(D, seed, BASE, (state, action) => {
      if (action.type !== 'train') return;
      const { menus, grid, board } = D.season.view(state).train;
      const of = (menu) => {
        const chosen = D.sim.choose(state, { ...BASE, menu, place: 'home' });
        assert.deepEqual(Object.keys(chosen), ['type', 'place', 'menus', 'keep']);
        assert.deepEqual([chosen.place, chosen.keep, Object.keys(chosen.menus)], ['home', [], menu === 'none' ? [] : state.members.map((m) => m.id)]);
        return chosen.menus;
      };
      const suggested = Object.fromEntries(menus.map((m) => [m.memberId, m.suggested.no]));
      assert.deepEqual(of('advised'), suggested);
      assert.deepEqual(of('none'), {});
      assert.deepEqual(of('suit'), Object.fromEntries(grid.map(({ memberId, now }) => [memberId, now.findIndex((c) => c.value === Math.max(...now.map((x) => x.value))) + 1])));
      const next = of('next');
      const young = board.members.filter((m) => m.options[0].next);
      if (state.year === 10) {
        seen.last += 1;
        assert.equal(young.length, 0);
        return assert.deepEqual(next, suggested);
      }
      assert.equal(young.length, 9);
      const lineup = [1, 2, 3, 4, 5, 6, 7, 8].map((no) => young.filter((m) => next[m.memberId] === no));
      const total = (nos) => nos.reduce((sum, [m, no]) => sum + D.config.race.sections[no - 1].secPerPoint * m.options[no - 1].next.value, 0);
      // 8区間に1人ずつ。残りの1人と4年は、おすすめのまま
      const rest = young.filter((m) => next[m.memberId] === suggested[m.memberId]);
      assert.ok(lineup.every((people) => people.length >= 1), JSON.stringify(next));
      for (const { id, grade } of state.members) if (grade === 4) assert.equal(next[id], suggested[id]);
      // 見えている数の合計は、おすすめのメニューより小さくならない
      const runners = young.filter((m) => lineup[next[m.memberId] - 1].length === 1).map((m) => [m, next[m.memberId]]);
      assert.ok(total(runners) > 0);
      seen.moved += rest.length < 9;
      seen.bench += lineup.some((people) => people.length > 1);
      return undefined;
    });
  }
  assert.ok(Object.values(seen).every((n) => n > 10), JSON.stringify(seen));
});

test('決め方を省くか、知らない名前なら例外：行き先・個人メニュー・声の札。既定に落とさない', () => {
  const D = loadEngineFast();
  const spring = play(D, create(D, 1), { until: at('train') });
  const race = play(D, create(D, 1), { until: at('race') });
  for (const [state, key, reason] of [[spring, 'place', /行き先の決め方/], [spring, 'menu', /個人メニューの決め方/], [race, 'call', /声の札の決め方/]]) {
    for (const bad of [undefined, 'x', 'toString', null]) assert.throws(() => D.sim.choose(state, { ...BASE, [key]: bad }), reason, `${key} ${bad}`);
  }
});

test('reader：勧誘は2年目まで賭けの大きい3人、声の札は dealer。ほかは渡したとおり', () => {
  const D = loadEngineFast();
  const ai = { recruit: 'advised', place: 'advised', menu: 'advised', lineup: 'advised', call: 'advised', swap: 'advised' };
  const seen = { gamble: 0, advised: 0, deal: 0 };
  for (let seed = 1; seed <= 8; seed += 1) {
    walk(D, seed, { ...ai, reader: true }, (state, action) => {
      const usual = { ...ai, call: 'dealer', recruit: state.year <= 2 ? 'gamble' : 'advised' };
      assert.deepEqual(action, D.sim.choose(state, usual));
      if (action.type === 'recruit') seen[usual.recruit] += 1;
      if (action.type === 'deal') seen.deal += 1;
    });
  }
  assert.ok(Object.values(seen).every((n) => n > 5), JSON.stringify(seen));
});

// fits の sec の合計の最小を、全部の並びを試して出す（途中で、残りが全部いちばん速くても届かない枝だけを切る）
function smallestTotal(fits, prune) {
  const rows = Object.values(fits).map((f) => f.map((x) => x.sec));
  const floor = new Array(9).fill(0);
  for (let s = 7; s >= 0; s -= 1) floor[s] = floor[s + 1] + Math.min(...rows.map((r) => r[s]));
  let best = Infinity;
  const used = new Array(rows.length).fill(false);
  const place = (s, sum) => {
    if (s === 8) {
      best = Math.min(best, sum);
      return;
    }
    if (prune && sum + floor[s] >= best) return;
    for (let m = 0; m < rows.length; m += 1) {
      if (used[m]) continue;
      used[m] = true;
      place(s + 1, sum + rows[m][s]);
      used[m] = false;
    }
  };
  place(0, 0);
  return best;
}

test('並べ方 fit：entry.fits の sec の合計が、総当たりの最小と一致する（12人から60例、8人から枝を切らずに10例）', () => {
  const D = loadEngineFast();
  const totalOf = (fits, lineup) => lineup.reduce((sum, id, s) => sum + fits[id][s].sec, 0);
  let cases = 0;
  let injured = 0;
  for (let seed = 1; cases < 60; seed += 1) {
    walk(D, seed, BASE, (state, action) => {
      if (state.phase !== 'entry' || cases >= 60) return;
      const { fits, unavailable } = D.season.view(state).entry;
      assert.equal(new Set(action.lineup).size, 8);
      assert.equal(totalOf(fits, action.lineup), smallestTotal(fits, true), `seed ${seed} ${state.year}年目`);
      cases += 1;
      if (unavailable.length) injured += 1;
      if (cases <= 10) {
        const eight = Object.fromEntries(Object.entries(fits).slice(-8));
        const view = { ...D.season.view(state), entry: { ...D.season.view(state).entry, fits: eight } };
        assert.equal(totalOf(eight, chooseFrom(view).lineup), smallestTotal(eight, false));
      }
    });
  }
  assert.ok(injured > 0, '故障の部員がいる例も入っている');
});

test('並べ方 total：総合の高い順に1区から。random：走れる8人の抽選。auto：おまかせのまま', () => {
  const D = loadEngineFast();
  let seen = 0;
  const starts = new Set();
  for (let seed = 1; seed <= 60; seed += 1) {
    walk(D, seed, BASE, (state) => {
      if (state.phase !== 'entry') return;
      seen += 1;
      const view = D.season.view(state);
      const lineup = (kind) => D.sim.choose(state, { ...BASE, lineup: kind }).lineup;
      const able = view.members.filter((m) => m.canRun);
      const totals = lineup('total').map((id) => able.find((m) => m.id === id).total);
      assert.deepEqual(totals, able.map((m) => m.total).sort((a, b) => b - a).slice(0, 8));
      assert.deepEqual(lineup('auto'), view.entry.auto);
      const random = lineup('random');
      assert.ok(random.length === 8 && new Set(random).size === 8 && random.every((id) => able.some((m) => m.id === id)));
      starts.add(view.members.findIndex((m) => m.id === random[0]));
    });
  }
  assert.ok(seen > 100);
  assert.equal(starts.size, 12, 'でたらめの1区に、だれもが置かれうる');
});

// 本番の途中の view。cards：配られた札（先頭がおすすめ）
function raceView(cards, { next = 4, dealsLeft = 3 } = {}) {
  const { kinds } = loadEngineFast().config.call;
  const choices = cards.map((key, i) => ({ call: key, rare: kinds.find((k) => k.key === key).rare, best: i === 0 }));
  return { phase: 'race', year: 1, members: [], race: { done: false, next, dealsLeft, choices, nextSlip: null } };
}

test('札の決め方：none は声なし。advised はおすすめで、引き直さない。rarest はレア度の高い札（同じなら左）', () => {
  const choose = (cards, call, over) => chooseFrom(raceView(cards, over), { call });
  assert.deepEqual(choose(['push', 'calm', 'zone'], 'none'), { type: 'run', call: null });
  assert.deepEqual(choose(['push', 'calm', 'zone'], 'advised'), { type: 'run', call: 'push' });
  assert.deepEqual(choose(['push', 'calm', 'water'], 'advised'), { type: 'run', call: 'push' });
  assert.deepEqual(choose(['push', 'secret', 'zone'], 'rarest'), { type: 'run', call: 'zone' });
  assert.deepEqual(choose(['push', 'cheer', 'front'], 'rarest'), { type: 'run', call: 'cheer' });
  assert.deepEqual(choose(['calm', 'push', 'water'], 'rarest'), { type: 'run', call: 'calm' });
});

test('引き直し：dealer は4区から先、early は1区から。激レア以上が手になければ、残りがあるかぎり引き直し、あとはおすすめ', () => {
  const plain = ['push', 'cheer', 'front'];
  const from = { dealer: 4, early: 1 };
  for (const [call, first] of Object.entries(from)) {
    for (let next = 1; next <= 8; next += 1) {
      const run = { type: 'run', call: 'push' };
      const choose = (cards, dealsLeft) => chooseFrom(raceView(cards, { next, dealsLeft }), { call });
      for (const left of [1, 3]) assert.deepEqual(choose(plain, left), next >= first ? { type: 'deal' } : run, `${call} ${next}区`);
      assert.deepEqual(choose(plain, 0), run, '残り0');
      for (const card of ['secret', 'zone']) assert.deepEqual(choose(['push', card, 'calm'], 3), run, `${card} が手にある`);
    }
  }
});

test('札の random：3枚から、かたよりなく。実際の契約では、row の calls に札と引き直した回数が残る', () => {
  const D = loadEngineFast();
  const at = [0, 0, 0];
  for (let seed = 1; seed <= 60; seed += 1) {
    walk(D, seed, { ...BASE, call: 'random' }, (state, action) => {
      if (action.type === 'run') at[state.day.hand.indexOf(action.call)] += 1;
    });
  }
  const total = at.reduce((x, y) => x + y);
  for (const n of at) assert.ok(total > 1000 && Math.abs(n / total - 1 / 3) < 0.04, at.join());

  let dealt = 0;
  for (const call of ['none', 'advised', 'dealer', 'early']) {
    for (let seed = 1; seed <= 8; seed += 1) {
      const want = {};
      const ai = { ...BASE, call };
      walk(D, seed, ai, (state, action) => {
        const list = (want[state.year] = want[state.year] || []);
        if (action.type === 'run') list.push({ key: action.call, deals: state.day.deals[state.day.calls.length] });
      });
      for (const y of D.sim.career({ seed, mode: 'normal', prestige: 0, ai }).years) {
        assert.deepEqual(y.calls, want[y.year]);
        const deals = y.calls.reduce((sum, c) => sum + c.deals, 0);
        assert.ok(deals <= 3 && (['dealer', 'early'].includes(call) || deals === 0));
        dealt += deals;
      }
    }
  }
  assert.ok(dealt > 20);
});

// ---- 運は AI によらない ----

test('同じ seed なら、どの AI でもライバル・リール・当日の出来・候補の能力が同じ（I7 は同じ seed どうしで比べる）', () => {
  const D = loadEngineFast();
  D.config.title.nerveGain = 0; // 初めての区間賞の本番力は、走り方で変わる
  D.config.prestige.rookieBonusMax = 0; // 評判も、成績で動いて候補の能力に足される
  const record = (seed, ai) => {
    const out = {};
    walk(D, seed, ai, (state, action, { state: next }) => {
      const key = (what) => `${what}${state.year}`;
      if (action.type === 'recruit') out[key('候補')] = state.candidates.map((c) => [c.type, c.read, c.pace, c.abilities]);
      if (action.type === 'train') out[key('リール') + next.train.done] = next.train.last.reels.map((r) => [r.tier, r.base]);
      if (action.type === 'enter') {
        out[key('ライバル')] = next.day.rivals;
        out[key('出来')] = next.day.forms;
        out[key('部員')] = next.members.map((m) => [m.id, m.name, m.abilities, m.rest]);
      }
    });
    return out;
  };
  const same = (a, b, skip) => {
    let compared = 0;
    for (const key of Object.keys(a)) {
      if (!(key in b) || skip.some((s) => key.startsWith(s))) continue;
      assert.deepEqual(a[key], b[key], key);
      compared += 1;
    }
    assert.ok(compared >= 5);
  };
  const HOME = { ...BASE, place: 'home' };
  for (let seed = 1; seed <= 25; seed += 1) {
    const base = record(seed, HOME);
    // 声と並べ方だけが違うなら、部員の育ち方まで同じ（行き先は自校にそろえる。抽選だと、成績で部費が変わり、翌年の選べる所が違ってくる）
    for (const change of [{ call: 'early' }, { call: 'random' }, { lineup: 'random' }, { lineup: 'total' }]) same(base, record(seed, { ...HOME, ...change }), []);
    same(base, record(seed, { ...HOME, recruit: 'random' }), ['部員', '出来']);
  }
});

// ---- AI の抽選の種（H-012） ----

test('部員の名前は結果に関係しない：姓と名の一覧を入れ替えても、careers の結果が1つも変わらない', () => {
  const ais = [BASE, { recruit: 'random', place: 'random', menu: 'advised', lineup: 'random', call: 'random' }];
  const D = loadEngineFast();
  const nameOf = (E) => create(E, 1).members.map((m) => m.name).join();
  const rows = (E) => ais.map((ai) => E.sim.careers({ n: 50, mode: 'normal', prestige: 0, ai }));
  const want = rows(D);
  const { surnames, givenNames } = D.names;
  const changes = {
    一覧の並びを逆に: { surnames: surnames.slice().reverse(), givenNames: givenNames.slice().reverse() },
    姓の一覧と名の一覧を取り替え: { surnames: givenNames, givenNames: surnames },
  };
  for (const [what, lists] of Object.entries(changes)) {
    const E = loadEngineFast();
    Object.assign(E.names, structuredClone(lists));
    assert.notEqual(nameOf(E), nameOf(D), what);
    assert.deepEqual(rows(E), want, what);
  }
});

test('同じ seed で、選べる行き先が同じなら、勧誘・個人メニュー・並べ方・声の決め方が違っても、夏の行き先の抽選は同じ。seed が違えば変わる', () => {
  const D = loadEngineFast();
  const drawn = (seed, change) => {
    const out = {};
    walk(D, seed, { ...BASE, ...change }, (state, action) => {
      if (action.type === 'train' && state.train.done === 1) out[`${state.year}年目 ${D.season.actions(state).map((a) => a.place)}`] = action.place;
    });
    return out;
  };
  const all = new Set();
  let compared = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const base = drawn(seed, {});
    all.add(Object.values(base).join());
    for (const change of [{ recruit: 'random' }, { menu: 'none' }, { menu: 'suit' }, { lineup: 'random' }, { call: 'rarest' }, { recruit: 'random', lineup: 'total', call: 'dealer' }]) {
      const other = drawn(seed, change);
      // 解任で早く終わる年と、部費が違って選べる行き先が違う回は、片方にしかない
      for (const key of Object.keys(base).filter((k) => k in other)) {
        assert.equal(other[key], base[key], `seed ${seed} ${key}`);
        compared += 1;
      }
    }
  }
  assert.ok(compared > 40 * 6 * 2 && all.size > 20, `${compared} ${all.size}`);
});

// ---- career・careers・summary ----

test('career：api.md の形で、数え方が合う。同じ seed なら同じ結果', () => {
  const D = loadEngineFast();
  const endings = new Set();
  // 3つの終わり方が、いまの強さのつり合いによらず出るように、予選会とライバルを厳しくした組も回す
  const hard = loadEngineFast();
  hard.config.qualifier.line = 62;
  hard.config.race.rivals.weakest = 64;
  for (const [E, mode] of [[D, 'normal'], [D, 'easy'], [hard, 'normal']]) {
    for (const row of E.sim.careers({ n: 50, mode, prestige: 0, ai: BASE, seedFrom: 1000 })) {
      assert.deepEqual(Object.keys(row), ['seed', 'mode', 'ending', 'wins', 'seeds', 'bestRank', 'years', 'moneyLeft', 'spins', 'ended']);
      assert.deepEqual([row.mode, row.ended], [mode, true]);
      endings.add(row.ending);
      const ran = row.years.filter((y) => y.ran);
      assert.equal(row.wins, ran.filter((y) => y.rank === 1).length);
      assert.equal(row.seeds, ran.filter((y) => y.rank <= 8).length);
      assert.equal(row.bestRank, ran.length ? Math.min(...ran.map((y) => y.rank)) : null);
      assert.equal(row.spins, row.years.reduce((sum, y) => sum + y.spins, 0));
      row.years.forEach((y, i) => {
        assert.deepEqual(Object.keys(y), ['year', 'exempt', 'passed', 'ran', 'rank', 'spins', 'picked', 'fitSec', 'weak', 'marked', 'weather', 'power', 'calls', 'slips', 'swaps', 'rivalSlips', 'topSlip', 'handoffsLost', 'prestige', 'spared', 'places', 'huge', 'income', 'money', 'sponsors', 'menuSec']);
        assert.equal(Number.isInteger(y.menuSec), y.ran, '走らなかった年は null');
        assert.equal(y.picked.length, 3);
        assert.equal(Number.isInteger(y.fitSec), y.ran, '走らなかった年は null');
        if (!y.ran) assert.equal(y.fitSec, null);
        assert.equal(y.year, i + 1);
        assert.equal(y.passed === null, y.exempt, '免除の年は null');
        assert.equal(y.ran, y.exempt || y.passed);
        assert.equal(y.spins, y.exempt ? 11 : y.passed ? 12 : 4);
      });
    }
  }
  assert.deepEqual([...endings].sort(), ['dismissed', 'legend', 'retired']);
  const [a, b] = D.sim.careers({ n: 2, mode: 'normal', prestige: 0, ai: BASE, seedFrom: 7 });
  assert.deepEqual([a.seed, b.seed], [7, 8]);
  assert.deepEqual(D.sim.career({ seed: 8, mode: 'normal', prestige: 0, ai: BASE }), b);
  assert.equal(D.sim.careers({ n: 1, mode: 'normal', prestige: 0, ai: BASE })[0].seed, 1, 'seedFrom を省いたら1から');
});

test('career：picked は春に選んだ3人の型・見立て・本当の素質・印の有無、weak と marked はその春の弱点と印の付いた候補の数、fitSec は渡した並びの sec の合計', () => {
  const D = loadEngineFast();
  const recruits = ['total', 'pace', 'type', 'mark', 'gamble', 'safe', 'random'];
  const paces = new Set();
  for (let seed = 1; seed <= 28; seed += 1) {
    const rows = [];
    const ai = { ...BASE, recruit: recruits[seed % 7], lineup: seed % 2 ? 'auto' : 'fit' };
    walk(D, seed, ai, (state, action) => {
      const view = D.season.view(state);
      if (action.type === 'recruit') {
        const { weak, candidates } = view.recruit;
        rows.push({
          picked: action.picks.map((i) => {
            const { type, read, pace } = state.candidates[i];
            paces.add(pace);
            return { type, read, pace, marked: candidates[i].sections.some((x) => weak.some((w) => w.no === x.no)) };
          }),
          weak: weak.map((w) => w.no),
          marked: candidates.filter((c) => c.marks.length).length,
          fitSec: null,
        });
      }
      if (action.type === 'enter') {
        let sum = 0;
        action.lineup.forEach((id, i) => (sum += view.entry.fits[id][i].sec));
        rows[rows.length - 1].fitSec = sum;
      }
    });
    const { years } = D.sim.career({ seed, mode: 'normal', prestige: 0, ai });
    assert.deepEqual(years.map(({ picked, weak, marked, fitSec }) => ({ picked, weak, marked, fitSec })), rows);
  }
  assert.equal(paces.size, 5);
});

test('career：部費の数え（places・huge・income・money・sponsors・moneyLeft）が、契約をたどって数えたものと同じ', () => {
  const D = loadEngineFast();
  let abroad = 0;
  for (let seed = 1; seed <= 30; seed += 1) {
    const ai = { ...BASE, place: ['random', 'use', 'sell', 'sellAlways', 'home'][seed % 5], menu: seed % 6 ? 'advised' : 'none' };
    const want = [];
    const menuSec = [];
    const end = walk(D, seed, ai, (state, action, out) => {
      // money・sponsors は、年を終える直前のもの。income は、その春に増えた部費
      if (state.phase === 'recruit') want.push({ places: [], huge: [], income: state.money - (want.length ? want[want.length - 1].money : 0) });
      const year = want[want.length - 1];
      if (action.type === 'train') {
        year.places.push(action.place);
        year.huge.push(out.state.train.last.reels.some((r) => ['huge', 'dopa'].includes(r.tier)));
        if (action.place === 'abroad') abroad += 1;
      }
      Object.assign(year, { money: state.money, sponsors: state.sponsors });
      if (action.type === 'recruit') menuSec.push(null);
      if (state.phase === 'result') menuSec[menuSec.length - 1] = D.season.menuSec(state);
    });
    const row = D.sim.career({ seed, mode: 'normal', prestige: 0, ai });
    assert.deepEqual(row.years.map(({ places, huge, income, money, sponsors }) => ({ places, huge, income, money, sponsors })), want, `seed ${seed}`);
    assert.deepEqual(row.years.map((y) => y.menuSec), menuSec);
    if (ai.menu === 'none') assert.ok(menuSec.every((sec) => sec === null), 'だれもメニューを使わなければ null');
    assert.equal(row.moneyLeft, end.money);
    assert.equal(row.years[0].income, 120);
  }
  assert.ok(abroad > 5, `${abroad}`);
});

test('career：評判が候補の能力に効く', () => {
  const D = loadEngineFast();
  const rate = (prestige) => D.sim.summary(D.sim.careers({ n: 40, mode: 'normal', prestige, ai: BASE })).meanRank;
  assert.ok(rate(100) < rate(0) - 0.5);
});

test('summary：手で作った行のとおりに数える', () => {
  const D = loadEngineFast();
  const year = (y, kind, rank = null) => ({ year: y, exempt: kind === 'exempt', passed: kind === 'exempt' ? null : kind === 'pass', ran: kind !== 'fail', rank, spins: { exempt: 11, pass: 12, fail: 4 }[kind] });
  const row = (over, years) => ({ seed: 1, mode: 'normal', ending: 'retired', wins: 0, seeds: 0, bestRank: null, years, spins: 0, ended: true, ...over });
  const rows = [
    row({ ending: 'legend', wins: 2, seeds: 3 }, [year(1, 'pass', 8), year(2, 'exempt', 1), year(3, 'exempt', 1), year(4, 'exempt', 9)]),
    row({ ending: 'dismissed', wins: 1, seeds: 1 }, [year(1, 'pass', 1), year(2, 'exempt', 10), year(3, 'fail'), year(4, 'fail')]), // 優勝のあとの解任も、優勝に数える
    row({ ending: 'dismissed' }, [year(1, 'fail'), year(2, 'fail')]),
    row({ ending: 'retired' }, [year(1, 'fail'), year(2, 'pass', 16), year(3, 'pass', 12), year(4, 'pass', 11)]),
  ];
  const none = new Array(6).fill(null); // 5〜10年目
  assert.deepEqual(D.sim.summary(rows), {
    n: 4, winRate: 0.5, noSeedRate: 0.5, dismissedRate: 0.5, firstQualifierFailRate: 0.5,
    meanRank: (8 + 1 + 1 + 9 + 1 + 10 + 16 + 12 + 11) / 9, yearWinRate: 3 / 14, meanRankByYear: [4.5, 9, 6.5, 10, ...none],
    winsByYear: [{ n: 4, winRate: 0.25 }, { n: 4, winRate: 0.25 }, { n: 3, winRate: 1 / 3 }, { n: 3, winRate: 0 }, ...none.map(() => ({ n: 0, winRate: 0 }))], unfinished: 0, spinsOk: true,
  });
  const off = structuredClone(rows);
  off[0].years[1].spins = 12;
  off[1].ended = false;
  assert.deepEqual([D.sim.summary(off).spinsOk, D.sim.summary(off).unfinished], [false, 1]);
  assert.deepEqual(D.sim.summary([]), {
    n: 0, winRate: 0, noSeedRate: 0, dismissedRate: 0, firstQualifierFailRate: 0, meanRank: null,
    yearWinRate: 0, meanRankByYear: new Array(10).fill(null), winsByYear: new Array(10).fill({ n: 0, winRate: 0 }), unfinished: 0, spinsOk: true,
  });
});

// ---- tools/sim.mjs ----

const run = (...args) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test('tools/sim.mjs：I1〜I20 を1行ずつ出し、最後の行は「結果: 合格数/20 合格」。結果は分担の数で変わらない', () => {
  const small = run('--n', '30', '--workers', '1');
  const rows = small.out.split('\n').filter((l) => /^\| I\d/.test(l)).map((l) => l.split('|').map((c) => c.trim()));
  assert.deepEqual(rows.map((r) => r[1]), ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7', 'I8', 'I9', 'I10', 'I11', 'I12', 'I13', 'I14', 'I15', 'I16', 'I17', 'I18', 'I19', 'I20']);
  assert.deepEqual(rows.map((r) => r[3]), ['10〜20%', '5〜20%', '3〜10%', '15〜35%', '3位以上', '毎年よくなる', 'でたらめに 1pt以上、レア度の高い順に 0pt以上', '35〜55%', '20pt以上', '12・11・4 ちょうど', '2pt以上', '1pt以上', '見立てに +1pt未満、総合に 0pt以上', '0pt以上', '1.4倍以上', '0.5位以上', '1.0位以内', 'どれも 1pt以上', '0pt以上 / 0pt未満', '半分以下']);
  const passed = rows.filter((r) => r[5] === '合格').length;
  assert.ok(rows.every((r) => ['合格', '不合格'].includes(r[5])));
  assert.equal(small.out.trimEnd().split('\n').pop(), `結果: ${passed}/20 合格`);
  assert.equal(small.code, passed === 20 ? 0 : 1);
  assert.equal(rows[9][5], '合格');
  const strip = (text) => text.replace(/[\d.]+秒/, '');
  assert.equal(strip(run('--n', '30', '--workers', '3').out), strip(small.out));
});

test('tools/sim.mjs --skill-place use：腕を比べる7つだけを「使い切り」の組で測り、参考と出す。合格に数えず、終了コードは 1', () => {
  const lines = (out) => Object.fromEntries(out.split('\n').filter((l) => /^\| I\d/.test(l)).map((l) => l.split('|').map((c) => c.trim())).filter((c) => c.length === 7).map((c) => [c[1], c]));
  const usual = run('--n', '60');
  const swapped = run('--n', '60', '--skill-place', 'use');
  const [a, b] = [lines(usual.out), lines(swapped.out)];
  const skills = ['I5', 'I7', 'I11', 'I12', 'I13', 'I14', 'I16'];
  assert.match(swapped.out, /参考。合否に数えない/);
  assert.ok(!/参考。合否に数えない/.test(usual.out));
  for (const id of Object.keys(a)) {
    if (skills.includes(id)) {
      assert.match(b[id][5], /^参考（足り(ている|ない)）$/, id);
      assert.notEqual(b[id][4], a[id][4], id);
    } else if (id !== 'I10') assert.deepEqual(b[id], a[id], `${id} は変わらない`);
  }
  const passed = Object.values(b).filter((c) => c[5] === '合格').length;
  assert.equal(swapped.out.trimEnd().split('\n').pop(), `結果: ${passed}/20 合格`);
  assert.equal(swapped.code, 1);
  assert.equal(run('--n', '10', '--skill-place', 'home').code, 2);
});

test('tools/sim.mjs：--set で値を替え、--seed-from で別の人たちを測る。知らない道・種類の違う値は断る（終了コード2）', () => {
  const line = (r, id) => r.out.split('\n').find((l) => l.startsWith(`| ${id} `));
  const few = ['--n', '10']; // 1契約が10年なので、人数は少なく
  const all = run(...few, '--set', 'qualifier.line=-1000', '--set', 'call.kinds.push.weightTimes.brake=15');
  assert.match(all.out, /qualifier\.line：55\.2 → -1000/);
  assert.match(all.out, /call\.kinds\.push\.weightTimes\.brake：8 → 15/);
  assert.match(line(all, 'I4'), / 0\.0% /, 'だれも予選会に落ちない');
  assert.match(line(run(...few, '--set', 'qualifier.line=1000'), 'I3'), / 100\.0% /, '全員が解任');
  assert.notEqual(line(run(...few), 'I6'), line(run(...few, '--seed-from', '5000'), 'I6'));
  for (const bad of ['qualifier.lines=1', 'qualifier.line="52"', 'reel.tiers.x.prob=1', 'qualifier.line', 'race.tiers=1', 'qualifier.line=abc']) {
    const r = run(...few, '--set', bad);
    assert.equal(r.code, 2, bad);
    assert.ok(r.err.length > 0);
  }
  // 素質の確率は、2つ同時に替える（片方だけだと合計が1でなくなるので、測らない）
  const late = ['--set', 'member.tiers.low.reads.gamble.paces.late.prob=0.55'];
  const both = run(...few, ...late, '--set', 'member.tiers.low.reads.gamble.paces.lazy.prob=0.45');
  assert.match(both.out, /gamble\.paces\.late\.prob：0\.5 → 0\.55/);
  const half = run(...few, ...late);
  assert.equal(half.code, 2);
  assert.match(half.err, /合計が 1 でない/);
  // 予選落ちが1件もないと、その年のスピンの数を確かめていないので、I10 は合格にしない
  assert.match(line(all, 'I10'), /予選落ち 0件 .*\| 不合格 \|$/);
});

// 手で作った行：wins は優勝した人数、ranks は年ごとの順位（全員同じ。null は予選落ちの年）
// income は年ごとの収入、left は契約の終わりの残り
const people = (n, { wins = 0, ranks = [7, 6, 5, 4], income = 100, left = 50 } = {}) =>
  Array.from({ length: n }, (_, i) => ({
    ending: 'retired', wins: i < wins ? 1 : 0, seeds: 1, ended: true, moneyLeft: left,
    years: ranks.map((rank, y) => {
      const exempt = y > 0 && rank !== null;
      return { year: y + 1, exempt, passed: exempt ? null : rank !== null, ran: rank !== null, rank, spins: rank === null ? 4 : exempt ? 11 : 12, income };
    }),
  }));
const PLACE_GROUPS = ['home', 'cross', 'altitude', 'abroad', 'use', 'sell', 'sellAlways']; // I18〜I20
async function judgeWith(groups, skillPlace) {
  const D = loadEngineFast();
  const { judge } = await import(pathToFileURL(path.join(ROOT, 'tools', 'sim.mjs')).href);
  const rows = { fit: people(40), advised: people(40), anyCard: people(40), rarest: people(40), random: people(10), prestige: people(10), easy: people(10), ...groups() };
  rows.pace = rows.pace || rows.fit;
  for (const key of ['type', 'gamble', 'safe', 'mark']) rows[key] = rows[key] || rows.pace;
  for (const key of PLACE_GROUPS) rows[key] = rows[key] || rows.fit;
  rows.ready = rows.fit; // I15〜I17 は sim-weather.test.js
  const stats = Object.fromEntries(Object.entries(rows).map(([key, list]) => [key, D.sim.summary(list)]));
  return Object.fromEntries(judge(rows, stats, skillPlace).results.map((r) => [r.id, r]));
}

test('I9：差がちょうど 20pt なら合格、1人ぶんでも足りなければ不合格（小数の誤差で動かない）', async () => {
  for (let wins = 0; wins <= 32; wins += 4) {
    const at = async (easy, fit) => (await judgeWith(() => ({ fit: people(40, { wins: fit }), easy: people(10, { wins: easy }) }))).I9;
    const just = await at(wins / 4 + 2, wins);
    assert.equal(just.ok, true, `接待 ${wins / 4 + 2}/10、通常 ${wins}/40：${just.actual}`);
    assert.equal((await at(wins / 4 + 2, wins + 1)).ok, false, `通常 ${wins + 1}/40`);
  }
  assert.ok(0.3 - 0.1 < 0.2, '小数のまま引くと、ちょうどの差が足りなく見える例');
});

test('I5：平均順位の差がちょうど3位なら合格、少しでも足りなければ不合格（小数の誤差で動かない）', async () => {
  // 通常は 10人 × 1年で順位の合計が sum、でたらめはその全員が3位ずつ下
  const spread = (sum) => Array.from({ length: 10 }, (_, i) => people(1, { ranks: [Math.floor(sum / 10) + (i < sum % 10 ? 1 : 0)] })[0]);
  let slips = 0;
  for (let sum = 10; sum <= 120; sum += 1) {
    const at = async (random) => (await judgeWith(() => ({ fit: spread(sum), random: spread(random) }))).I5.ok;
    assert.equal(await at(sum + 30), true, `合計 ${sum}`);
    assert.equal(await at(sum + 29), false, `合計 ${sum}`);
    if ((sum + 30) / 10 - sum / 10 < 3) slips += 1;
  }
  assert.ok(slips > 0, '小数のまま引くと外れる例が入っている');
});

test('I10：3種類の年がどれも1件以上あり、数がちょうどのときだけ合格', async () => {
  const random = (ranks) => () => ({ random: people(10, { ranks }) });
  const all = (await judgeWith(random([null, 9, 9, 9]))).I10;
  assert.deepEqual([all.ok, all.actual], [true, '未完 0人 / 予選会あり 12、免除 11、予選落ち 4']);
  const noFail = (await judgeWith(random([9, 9, 9, 9]))).I10;
  assert.deepEqual([noFail.ok, noFail.actual], [false, '未完 0人 / 予選会あり 12、免除 11、予選落ち 0件']);
  const off = (await judgeWith(() => {
    const rows = people(10, { ranks: [null, 9, 9, 9] });
    rows[3].years[0].spins = 5;
    return { random: rows };
  })).I10;
  assert.deepEqual([off.ok, off.actual], [false, '未完 0人 / 予選会あり 12、免除 11、予選落ち 4・5']);
});

test('I11・I12：差が目標ちょうどで合格、1人ぶん足りなければ不合格。標準誤差が 0.3pt を超えたら、差が足りていても不合格', async () => {
  const n = 2000;
  const at = async (fit, pace, type) => {
    const got = await judgeWith(() => ({ fit: people(n, { wins: fit }), pace: people(n, { wins: pace }), type: people(n, { wins: type }) }));
    return [got.I11.ok, got.I12.ok];
  };
  // people は先頭から優勝させるので、差のある人だけが食い違う
  assert.deepEqual(await at(200, 240, 260), [false, true], '2pt 食い違うと、2000人では標準誤差が 0.31pt');
  assert.deepEqual(await at(200, 239, 258), [false, false]);
  const big = 8000;
  const wide = async (fit, pace, type) => {
    const got = await judgeWith(() => ({ fit: people(big, { wins: fit }), pace: people(big, { wins: pace }), type: people(big, { wins: type }) }));
    return [got.I11.ok, got.I12.ok];
  };
  assert.deepEqual(await wide(800, 960, 1040), [true, true]);
  assert.deepEqual(await wide(800, 959, 1038), [false, false]);
});

test('I7：でたらめの札に 1pt 以上、レア度の高い順に 0pt 以上なら合格。1人ぶんでも足りないか、標準誤差が 0.3pt を超えたら不合格', async () => {
  const at = async (n, advised, anyCard, rarest) => (await judgeWith(() => ({ advised: people(n, { wins: advised }), anyCard: people(n, { wins: anyCard }), rarest: people(n, { wins: rarest }) }))).I7.ok;
  assert.equal(await at(8000, 800, 720, 800), true);
  assert.equal(await at(8000, 800, 721, 800), false);
  assert.equal(await at(8000, 800, 720, 801), false);
  assert.equal(await at(100, 10, 5, 10), false);
});

test('I13・I14：賭けの大きい順・小さい順は pace に +1pt 未満、大きい順は総合の順に 0pt 以上。印の AI は pace に 0pt 以上。標準誤差も見る', async () => {
  const n = 8000;
  const at = async (wins) => {
    const rows = Object.fromEntries(Object.entries({ fit: 800, pace: 960, type: 1040, ...wins }).map(([key, w]) => [key, people(n, { wins: w })]));
    const got = await judgeWith(() => rows);
    return [got.I13.ok, got.I14.ok];
  };
  assert.deepEqual(await at({ gamble: 1039, safe: 700, mark: 960 }), [true, true], '線のすぐ内側');
  assert.deepEqual(await at({ gamble: 1040, safe: 700, mark: 959 }), [false, false], 'ちょうど +1pt は上回っている。印は1人ぶん負けている');
  assert.deepEqual(await at({ gamble: 900, safe: 1040 }), [false, true], '小さい順が上回る');
  assert.deepEqual(await at({ gamble: 800, safe: 900 }), [true, true], '総合の順と同じなら負けていない');
  assert.deepEqual(await at({ gamble: 799, safe: 900 }), [false, true], '総合の順に負ける');
  // 差が足りていても、標準誤差が 0.3pt を超えたら合格にしない
  const few = await judgeWith(() => ({ fit: people(500), pace: people(500, { wins: 50 }), type: people(500), gamble: people(500, { wins: 50 }), safe: people(500, { wins: 50 }), mark: people(500, { wins: 53 }) }));
  assert.deepEqual([few.I13.ok, few.I14.ok], [false, false]);
});

test('I18：使い切る AI が、4つの「いつも同じ行き先」のどれにも +1pt 以上で合格。1つでも1人ぶん足りないか、標準誤差が 0.3pt を超えたら不合格', async () => {
  const n = 8000;
  const at = async (wins, size = n) => {
    const rows = Object.fromEntries(Object.entries({ use: 1000, home: 100, cross: 920, altitude: 700, abroad: 920, ...wins }).map(([key, w]) => [key, people(size, { wins: Math.round((w * size) / n) })]));
    return (await judgeWith(() => ({ fit: people(size), ...rows }))).I18;
  };
  assert.equal((await at({ home: 800, altitude: 800 })).ok, true, 'ちょうど +1pt が2つ');
  for (const key of ['home', 'cross', 'altitude', 'abroad']) assert.equal((await at({ home: 800, altitude: 800, [key]: 921 })).ok, false, key);
  assert.equal((await at({ home: 100 })).ok, false, '自校との差 11pt は、8千人では標準誤差が 0.35pt');
  assert.equal((await at({ home: 100 }, 20000)).ok, true);
});

test('I19：1年目だけの営業は 0pt 以上、毎年の営業は 0pt 未満。I20：残りの平均が、最後の年の収入の平均の半分以下', async () => {
  const n = 8000;
  const at = async (sell, sellAlways) => (await judgeWith(() => ({ fit: people(n), use: people(n, { wins: 1000 }), sell: people(n, { wins: sell }), sellAlways: people(n, { wins: sellAlways }) }))).I19.ok;
  assert.deepEqual([await at(1000, 999), await at(999, 999), await at(1000, 1000), await at(1040, 700)], [true, false, false, true]);
  const money = async (use) => (await judgeWith(() => ({ use }))).I20;
  const half = await money(people(40, { income: 200, left: 100 }));
  assert.deepEqual([half.ok, half.actual], [true, '0.50（100.0万円 ÷ 200.0万円）']);
  assert.equal((await money([...people(39, { income: 200, left: 100 }), ...people(1, { income: 200, left: 101 })])).ok, false);
  // 最後の年の収入で割る（早く終わった契約は、その最後の年）
  const early = people(40, { income: 200, left: 60, ranks: [null, null] }).map((row) => ({ ...row, years: row.years.map((y, i) => ({ ...y, income: i ? 120 : 999 })) }));
  assert.equal((await money(early)).actual, '0.50（60.0万円 ÷ 120.0万円）');
});

test('skillPlace use：I11・I13 の「総合の高い順」、I5 の「合う区間」は use の組とくらべる（I7・I16 は、札を使う組どうし）。ほかの条件は fit のまま', async () => {
  const n = 8000;
  const rows = () => ({ fit: people(n, { wins: 1200 }), use: people(n, { wins: 1600 }), pace: people(n, { wins: 1760 }), gamble: people(n, { wins: 1599 }), advised: people(n, { wins: 1680 }), anyCard: people(n, { wins: 1600 }), rarest: people(n, { wins: 1600 }) });
  const [usual, swapped] = [await judgeWith(rows), await judgeWith(rows, 'use')];
  assert.match(usual.I11.actual, /^\+7\.0pt/);
  assert.match(swapped.I11.actual, /^\+2\.0pt.*（22\.0% と 20\.0%）$/);
  assert.match(swapped.I7.actual, /^でたらめに \+1\.0pt/);
  assert.deepEqual([swapped.I13.ok, swapped.I1.actual, usual.I1.actual], [false, '15.0%', '15.0%']);
  assert.deepEqual(Object.values(swapped).filter((r) => r.reference).map((r) => r.id), ['I5', 'I7', 'I11', 'I12', 'I13', 'I14', 'I16']);
  assert.ok(Object.values(usual).every((r) => !r.reference));
});
