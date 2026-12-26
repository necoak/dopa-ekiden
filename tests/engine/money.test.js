'use strict';
// 部費とスポンサー、練習の行き先（企画書5節「練習の行き先」・7節「部費とスポンサー」、docs/api.md 11.3節、T-631・T-632）。
// 期待する数字は、企画書の表から写し、手で計算した。

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadEngineFast, loadEngineEven } = require('../helpers/engine.js');
const { step, randomChooser, play, toSummer, at, deepFreeze, force } = require('../helpers/season.js');
const { contractsDigest, oldTraining } = require('../helpers/races.js');

const Dopa = loadEngineEven(); // 部費の決まりだけを見る（強さ合わせの手は外す）
const { season } = Dopa;
const newGame = (seed = 1, over = {}, D = Dopa) => D.season.create({ seed, mode: 'normal', school: { name: '青空大学', color: 'gold' }, ...over });
const year = (rank) => ({ ran: rank !== null, rank, seeded: rank !== null && rank <= 8, won: rank === 1 }); // null は予選落ち

// ---------------------------------------------------------------------------
// 収入とスポンサー
// ---------------------------------------------------------------------------

test('収入：成績ごとの額が表のとおり。境目は 1位と2位、3位と4位、8位と9位。先に社数、次に収入', () => {
  // はじめ1社、評判 37（1につき 0.5万円。切り捨てて 18）。[順位, 社数, 今年の成績の分, 合計]
  for (const [rank, sponsors, result, income] of [
    [1, 3, 80, 258], [2, 2, 60, 218], [3, 2, 60, 218], [4, 2, 40, 198], [8, 2, 40, 198], [9, 1, 20, 158], [16, 1, 20, 158], [null, 0, 0, 118],
  ]) {
    assert.deepEqual(Dopa.money.budget(1, year(rank), 37), {
      income,
      items: [{ key: 'base', label: '大学から', amount: 100 }, { key: 'reputation', label: '評判', amount: 18 }, { key: 'result', label: '今年の成績', amount: result }, { key: 'sponsor', label: 'スポンサー', amount: 20 * sponsors }],
      sponsors: { before: 1, after: sponsors, max: 5 },
    }, `${rank}位`);
  }
  // 1年目の春は「成績なし」：社数は減らず、大学 100 ＋ 1社あたり 20 ＋ 引き継いだ評判の分
  const first = Dopa.money.budget(1, null, 0);
  assert.deepEqual([first.income, first.items.map((x) => x.amount), first.sponsors], [120, [100, 0, 0, 20], { before: 1, after: 1, max: 5 }]);
  assert.deepEqual([0, 1, 2, 99, 100].map((prestige) => Dopa.money.budget(1, null, prestige).income), [120, 120, 121, 169, 170]);
  assert.equal(newGame(1, { carry: { prestige: 100 } }).money, 190, 'はじめは2社');
});

test('スポンサーは 0〜5社で止まる。上限・下限では before と after が同じ', () => {
  const after = (sponsors, rank) => Dopa.money.budget(sponsors, year(rank), 0).sponsors.after;
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => after(n, 1)), [2, 3, 4, 5, 5, 5], '優勝');
  assert.deepEqual([0, 4, 5].map((n) => after(n, 8)), [1, 5, 5], 'シード権');
  assert.deepEqual([0, 3, 5].map((n) => after(n, 9)), [0, 3, 5], '9位');
  assert.deepEqual([0, 1, 5].map((n) => after(n, null)), [0, 0, 4], '予選落ち');
  assert.equal(Dopa.money.budget(5, year(1), 100).income, 330);
});

test('1年目の春は 140万円と2社。夏の行き先ごとに引かれ・足され、残りは翌年に持ち越す', () => {
  let s = toSummer(Dopa, newGame());
  assert.deepEqual([s.money, s.sponsors], [140, 2]);
  const after = (place) => step(Dopa, { ...s, money: 340 }, { type: 'train', place }).state;
  assert.deepEqual(['home', 'cross', 'altitude', 'abroad', 'sales'].map((place) => [after(place).money, after(place).sponsors]), [[340, 2], [240, 2], [240, 2], [10, 2], [420, 3]]);
  s = step(Dopa, s, { type: 'train', place: 'sales' }).state; // 140 ＋ 80
  assert.deepEqual([s.money, s.sponsors], [220, 3]);
  // 9位以下・優勝・予選落ちの翌年
  for (const [make, sponsors, income] of [['lose', 3, 180], ['win', 5, 286], ['fail', 2, 140]]) {
    const D = loadEngineFast();
    if (make !== 'fail') force.pass(D);
    force[make](D);
    const events = [];
    const spring = play(D, s, { until: at('recruit', 2), visit: (_, a, out) => events.push(...out.events) });
    assert.deepEqual([spring.money, spring.sponsors], [220 + income, sponsors], make);
    assert.deepEqual(events.filter((e) => e.type === 'yearStarted'), [{ type: 'yearStarted', year: 2, exempt: make === 'win', income, money: 220 + income }]);
  }
});

test('営業：sponsored は、5つの reelStopped のすぐあと。上限なら before と after が同じで、行き先の sponsors は 0', () => {
  const s = toSummer(Dopa, newGame());
  for (const [had, after] of [[0, 1], [1, 2], [4, 5], [5, 5]]) {
    const from = { ...s, sponsors: had };
    const sales = season.view(from).train.places.find((p) => p.key === 'sales');
    assert.equal(sales.sponsors, after - had);
    const out = step(Dopa, from, { type: 'train', place: 'sales' });
    assert.deepEqual(out.events.map((e) => e.type).slice(0, 6), [...Array(5).fill('reelStopped'), 'sponsored']);
    assert.deepEqual(out.events[5], { type: 'sponsored', before: had, after, income: 80 });
    assert.deepEqual(season.view(out.state).train.last.sponsor, { before: had, after });
    assert.deepEqual(season.view(out.state).money, { amount: 220, sponsors: after, sponsorsMax: 5 });
  }
  const home = step(Dopa, s, { type: 'train', place: 'home' });
  assert.ok(!home.events.some((e) => e.type === 'sponsored'));
  assert.equal(home.state.train.last.sponsor, null);
});

// ---------------------------------------------------------------------------
// 選べる・選べない
// ---------------------------------------------------------------------------

test('断る：知らない行き先・春と秋の自校のほか・部費が足りない・時期が違う。state は渡されたものそのまま', () => {
  const recruit = deepFreeze(newGame());
  const spring = deepFreeze({ ...step(Dopa, recruit, { type: 'recruit', picks: [0, 1, 2] }).state, money: 900 });
  const summer = deepFreeze(toSummer(Dopa, spring));
  const autumn = deepFreeze(step(Dopa, summer, { type: 'train', place: 'sales' }).state);
  const done = deepFreeze(step(Dopa, autumn, { type: 'train', place: 'home' }).state);
  const only = '行き先を選べるのは夏だけ';
  const cases = [
    [spring, 'moon', '知らない行き先'], [summer, undefined, '知らない行き先'], [autumn, 'toString', '知らない行き先'],
    ...['cross', 'altitude', 'abroad', 'sales'].flatMap((place) => [[spring, place, only], [autumn, place, only]]), [{ ...spring, money: 0 }, 'cross', only],
    [{ ...summer, money: 99 }, 'cross', '部費が足りない'], [{ ...summer, money: 99 }, 'altitude', '部費が足りない'], [{ ...summer, money: 329 }, 'abroad', '部費が足りない'],
    [recruit, 'home', 'いまは出せない操作'], [done, 'home', 'いまは出せない操作'],
  ];
  for (const [state, place, reason] of cases) {
    const out = season.apply(state, { type: 'train', place });
    assert.equal(out.state, state);
    assert.deepEqual(out.events, [{ type: 'rejected', reason }]);
  }
  // ちょうどなら払える
  for (const [money, place] of [[100, 'cross'], [100, 'altitude'], [330, 'abroad']]) assert.equal(step(Dopa, { ...summer, money }, { type: 'train', place }).state.money, 0);
});

test('500契約：いつでも自校を選べて、部費は負にならず、出した行き先は全部そのまま通る。画面の「来年の部費」は、次の春に増える額と同じ', () => {
  let springs = 0;
  const seen = { some: 0, all: 0, failed: 0, last: 0 };
  let cap = 0; // 上限の5社で迎える年
  for (let seed = 1; seed <= 500; seed += 1) {
    const choose = randomChooser(Dopa, seed);
    let shown = null; // 今年の「来年の部費」
    const end = play(Dopa, newGame(seed, { mode: seed % 4 ? 'normal' : 'easy' }), {
      choose,
      visit: (s, a, { state, events }) => {
        assert.ok(Number.isInteger(state.money) && state.money >= 0 && state.sponsors >= 0 && state.sponsors <= 5);
        if (s.phase === 'train' && s.train.done < 3) {
          const open = season.actions(s);
          const keys = season.view(s, { lazy: true }).train.places.map((p) => p.key);
          assert.deepEqual(open, keys.map((place) => ({ type: 'train', place })));
          assert.equal(keys[0], 'home');
          if (s.train.done !== 1) assert.equal(keys.length, 1, '春と秋は自校だけ');
          else {
            assert.ok(keys.includes('sales'));
            assert.deepEqual(keys, ['home', 'cross', 'altitude', 'abroad', 'sales'].filter((key) => ({ cross: 100, altitude: 100, abroad: 330 }[key] || 0) <= s.money));
            // 部費は毎年 100万円以上入るので、合宿の 100万円が払えない夏は来ない
            seen[{ 4: 'some', 5: 'all' }[keys.length]] += 1;
          }
          if (seed % 10 === 0) for (const x of open) step(Dopa, s, x);
        }
        if (state.phase === 'result' || (state.phase === 'qualifier' && state.qualifier)) {
          const view = season.view(state);
          const { budget } = view[state.phase];
          if (state.phase === 'qualifier' && state.qualifier.passed) return assert.equal(budget, null, '予選会に通った年');
          const ends = state.year === 10 || (state.failStreak >= 2 && state.prestige < 40);
          assert.equal(budget === null, ends);
          if (ends) seen.last += 1;
          shown = budget;
        }
        if (state.phase === 'review') assert.deepEqual(season.view(state).review.budget, shown, '更新の画面も同じ');
        const started = events.find((e) => e.type === 'yearStarted');
        if (!started) return undefined;
        springs += 1;
        if (!shown.sponsors.after) seen.failed += 1;
        if (shown.sponsors.before === 5) cap += 1;
        assert.equal(shown.items.reduce((sum, x) => sum + x.amount, 0), shown.income, '内訳の合計');
        assert.deepEqual([state.money - s.money, started.income, started.money], [shown.income, shown.income, state.money]);
        assert.deepEqual([shown.sponsors.before, shown.sponsors.after], [s.sponsors, state.sponsors]);
        return undefined;
      },
    });
    assert.equal(end.phase, 'contract');
  }
  assert.ok(springs > 2000 && cap > 0 && Object.values(seen).every((n) => n > 10), JSON.stringify([springs, cap, seen]));
});

// ---------------------------------------------------------------------------
// 乱数の流れ（コミット 62ab55f と比べる）
// ---------------------------------------------------------------------------

test('海外のほかの行き先の役は、コミット 62ab55f の役と同じ（2モード × 2000シード × 4年 × 3回）', () => {
  // 答えは、そのコミットのエンジンで同じものを数えた
  const WANT = 'd59b03001a9bc86347726b2d61d7fa2903fd5bb7cc096452808480d72dec6866';
  for (const place of ['home', 'cross', 'altitude', 'sales']) {
    const hash = crypto.createHash('sha256');
    for (const mode of Dopa.config.modes) {
      for (let seed = 1; seed <= 2000; seed += 1) {
        for (let y = 1; y <= 4; y += 1) {
          for (let index = 1; index <= 3; index += 1) {
            hash.update(JSON.stringify(Dopa.train.spin({ seed, year: y, index, mode, place, members: [] }).result.reels.map((r) => [r.ability, r.tier, r.base])));
          }
        }
      }
    }
    assert.equal(hash.digest('hex'), WANT, place);
  }
});

test('海外の役は、どのリールも自校と同じかよい（1万回 × 2モード）。特大以上の割合は 11.1%・27.3%', () => {
  const tierNo = (key) => Dopa.config.reel.tiers.findIndex((t) => t.key === key);
  for (const [i, percent] of [[0, 11.1], [1, 27.3]]) {
    const mode = Dopa.config.modes[i];
    let huge = 0;
    let better = 0;
    let risen = 0; // 自校なら伸びなし、海外なら小
    const small = { 1: 0, 2: 0 };
    for (let seed = 1; seed <= 10000; seed += 1) {
      const [home, abroad] = ['home', 'abroad'].map((place) => Dopa.train.spin({ seed, year: 1 + (seed % 4), index: 1 + (seed % 3), mode, place, members: [] }).result.reels);
      abroad.forEach((r, k) => {
        assert.ok(tierNo(r.tier) >= tierNo(home[k].tier) && r.base >= home[k].base, `${seed}`);
        if (r.tier === home[k].tier) assert.equal(r.base, home[k].base);
        else better += 1;
        if (r.tier === 'small' && home[k].tier === 'none') {
          risen += 1;
          small[r.base] += 1;
        }
        if (tierNo(r.tier) >= 4) huge += 1;
      });
    }
    assert.ok(Math.abs(huge / 500 - percent) < 0.5, `${huge / 500}%`);
    assert.ok(better > 2000);
    assert.ok(risen > 500 && Math.abs(small[1] / risen - 0.5) < 0.06, `伸びにかたよりがない ${JSON.stringify(small)}`);
  }
});

test('行き先の表を段2の方針に差し替えると、コミット 62ab55f と、300契約の部員・天候・ライバル・タイム・順位・悔いが全部同じ', () => {
  // 答えは、そのコミットのエンジンに contractsDigest(D, 1, 300) をかけて取った。乱数の流れが増えたり、引く数や順が変わったりすると、違う値になる
  const D = loadEngineEven();
  // バランスの調整で動かす数は、そのコミットの値に戻してから比べる
  const { race, qualifier, member } = D.config;
  race.rivals.weakest = 55;
  qualifier.line = 55.2;
  Object.assign(member.rookie, { abilitySpread: 3, personSpread: 2 });
  member.paces.find((p) => p.key === 'late').growthTimes = 1.8;
  race.likes.sec = 0; // 得意な天候は、そのコミットにはない（付くだけで、ほかの抽選を動かさないことも、ここで分かる）
  assert.deepEqual(contractsDigest(D, 1, 300, oldTraining(D)), { digest: 'bf9556fe96eadb51e8f64da19dd9faf265310f56fffdc0ada68f9c8cb6d139ee', races: 1036, regrets: 991 });
});
