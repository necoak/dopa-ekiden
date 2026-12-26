'use strict';
// 部費とスポンサー、練習の行き先（企画書5節「練習の行き先」・7節「部費とスポンサー」、docs/api.md 11.3節、T-631・T-632）。
// 期待する数字は、企画書の表から写し、手で計算した。

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadEngineFast, loadEngineEven } = require('../helpers/engine.js');
const { step, randomChooser, play, at, deepFreeze, force } = require('../helpers/season.js');
const { contractsDigest, oldTraining } = require('../helpers/races.js');

const Dopa = loadEngineEven(); // 部費の決まりだけを見る（強さ合わせの手は外す）
const { season } = Dopa;
const newGame = (seed = 1, over = {}, D = Dopa) => D.season.create({ seed, mode: 'normal', school: { name: '青空大学', color: 'gold' }, ...over });
const year = (rank) => ({ ran: rank !== null, rank, seeded: rank !== null && rank <= 8, won: rank === 1 }); // null は予選落ち

// ---------------------------------------------------------------------------
// 収入とスポンサー
// ---------------------------------------------------------------------------

test('収入：成績ごとの額が表のとおり。境目は 1位と2位、3位と4位、8位と9位。先に社数、次に収入', () => {
  // はじめ1社。[順位, 社数, 今年の成績の分, 合計]
  for (const [rank, sponsors, result, income] of [
    [1, 3, 80, 240], [2, 2, 60, 200], [3, 2, 60, 200], [4, 2, 40, 180], [8, 2, 40, 180], [9, 1, 20, 140], [16, 1, 20, 140], [null, 0, 0, 100],
  ]) {
    assert.deepEqual(Dopa.money.budget(1, year(rank)), {
      income,
      items: [{ key: 'base', label: '大学から', amount: 100 }, { key: 'result', label: '今年の成績', amount: result }, { key: 'sponsor', label: 'スポンサー', amount: 20 * sponsors }],
      sponsors: { before: 1, after: sponsors, max: 5 },
    }, `${rank}位`);
  }
  // 1年目の春は「成績なし」：社数は減らず、大学 100 ＋ 1社 20
  const first = Dopa.money.budget(1, null);
  assert.deepEqual([first.income, first.items.map((x) => x.amount), first.sponsors], [120, [100, 0, 20], { before: 1, after: 1, max: 5 }]);
});

test('スポンサーは 0〜5社で止まる。上限・下限では before と after が同じ', () => {
  const after = (sponsors, rank) => Dopa.money.budget(sponsors, year(rank)).sponsors.after;
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => after(n, 1)), [2, 3, 4, 5, 5, 5], '優勝');
  assert.deepEqual([0, 4, 5].map((n) => after(n, 8)), [1, 5, 5], 'シード権');
  assert.deepEqual([0, 3, 5].map((n) => after(n, 9)), [0, 3, 5], '9位');
  assert.deepEqual([0, 1, 5].map((n) => after(n, null)), [0, 0, 4], '予選落ち');
  assert.equal(Dopa.money.budget(5, year(1)).income, 280);
});

test('1年目の春は 120万円と1社。行き先ごとに引かれ・足され、足りない行き先は選べない。残りは翌年に持ち越す', () => {
  let s = step(Dopa, newGame(), { type: 'recruit', picks: [0, 1, 2] }).state;
  assert.deepEqual([s.money, s.sponsors], [120, 1]);
  const after = (place) => step(Dopa, s, { type: 'train', place }).state;
  assert.deepEqual(['home', 'cross', 'altitude', 'abroad', 'sales'].map((place) => [after(place).money, after(place).sponsors]), [[120, 1], [70, 1], [70, 1], [20, 1], [180, 2]]);
  // 営業 → 海外 → クロカンで 120 ＋ 60 − 100 − 50 ＝ 30
  s = ['sales', 'abroad', 'cross'].reduce((x, place) => step(Dopa, x, { type: 'train', place }).state, s);
  assert.deepEqual([s.money, s.sponsors, s.train.sold], [30, 2, true]);
  // 9位以下・優勝・予選落ちの翌年
  for (const [make, sponsors, income] of [['lose', 2, 160], ['win', 4, 260], ['fail', 1, 120]]) {
    const D = loadEngineFast();
    if (make !== 'fail') force.pass(D);
    force[make](D);
    const events = [];
    const spring = play(D, s, { until: at('recruit', 2), visit: (_, a, out) => events.push(...out.events) });
    assert.deepEqual([spring.money, spring.sponsors, spring.train.sold], [30 + income, sponsors, false], make);
    assert.deepEqual(events.filter((e) => e.type === 'yearStarted'), [{ type: 'yearStarted', year: 2, exempt: make === 'win', income, money: 30 + income }]);
  }
});

test('営業：sponsored は reelStopped のあと、opened の前。上限なら before と after が同じで、行き先の sponsors は 0', () => {
  const s = step(Dopa, newGame(), { type: 'recruit', picks: [0, 1, 2] }).state;
  for (const [had, after] of [[0, 1], [1, 2], [4, 5], [5, 5]]) {
    const from = { ...s, sponsors: had };
    const sales = season.view(from).train.places.find((p) => p.key === 'sales');
    assert.equal(sales.sponsors, after - had);
    const out = step(Dopa, from, { type: 'train', place: 'sales' });
    assert.deepEqual(out.events.map((e) => e.type).slice(0, 7), [...Array(5).fill('reelStopped'), 'sponsored', 'opened']);
    assert.deepEqual(out.events[5], { type: 'sponsored', before: had, after, income: 60 });
    assert.deepEqual(season.view(out.state).train.last.sponsor, { before: had, after });
    assert.deepEqual(season.view(out.state).money, { amount: 180, sponsors: after, sponsorsMax: 5 });
  }
  const home = step(Dopa, s, { type: 'train', place: 'home' });
  assert.ok(!home.events.some((e) => e.type === 'sponsored'));
  assert.equal(home.state.train.last.sponsor, null);
});

// ---------------------------------------------------------------------------
// 選べる・選べない
// ---------------------------------------------------------------------------

test('断る4通り（知らない行き先・部費が足りない・今年2回目の営業・時期が違う）で、state は渡されたものそのまま', () => {
  const recruit = deepFreeze(newGame());
  const spring = deepFreeze(step(Dopa, recruit, { type: 'recruit', picks: [0, 1, 2] }).state);
  const poor = deepFreeze(step(Dopa, spring, { type: 'train', place: 'abroad' }).state); // 残り 20万円
  const sold = deepFreeze(step(Dopa, spring, { type: 'train', place: 'sales' }).state);
  const done = deepFreeze(play(Dopa, spring, { until: (s) => s.train.done === 3 }));
  const cases = [
    [spring, 'moon', '知らない行き先'], [poor, 'cross', '部費が足りない'], [poor, 'altitude', '部費が足りない'], [poor, 'abroad', '部費が足りない'],
    [sold, 'sales', '今年はもう行った'], [recruit, 'home', 'いまは出せない操作'], [done, 'home', 'いまは出せない操作'],
  ];
  for (const [state, place, reason] of cases) {
    const out = season.apply(state, { type: 'train', place });
    assert.equal(out.state, state);
    assert.deepEqual(out.events, [{ type: 'rejected', reason }]);
  }
  // ちょうどなら払える
  assert.equal(step(Dopa, { ...spring, money: 100 }, { type: 'train', place: 'abroad' }).state.money, 0);
  assert.equal(season.apply({ ...spring, money: 99 }, { type: 'train', place: 'abroad' }).events[0].reason, '部費が足りない');
});

test('1500契約：いつでも自校を選べて、部費は負にならず、出した行き先は全部そのまま通る。画面の「来年の部費」は、次の春に増える額と同じ', () => {
  let springs = 0;
  const seen = { money: 0, used: 0, failed: 0, cap: 0, last: 0 };
  for (let seed = 1; seed <= 1500; seed += 1) {
    const choose = randomChooser(Dopa, seed);
    let shown = null; // 今年の「来年の部費」
    const end = play(Dopa, newGame(seed, { mode: seed % 4 ? 'normal' : 'easy' }), {
      choose,
      visit: (s, a, { state, events }) => {
        assert.ok(Number.isInteger(state.money) && state.money >= 0 && state.sponsors >= 0 && state.sponsors <= 5);
        if (s.phase === 'train' && s.train.done < 3) {
          const open = season.actions(s);
          assert.deepEqual(open[0], { type: 'train', place: 'home' });
          for (const { key, blocked } of season.view(s, { lazy: true }).train.places) {
            assert.equal(open.some((x) => x.place === key), blocked === null);
            if (blocked) seen[blocked] += 1;
          }
          if (seed % 10 === 0) for (const x of open) step(Dopa, s, x);
        }
        if (state.phase === 'result' || (state.phase === 'qualifier' && state.qualifier)) {
          const view = season.view(state);
          const { budget } = view[state.phase];
          if (state.phase === 'qualifier' && state.qualifier.passed) return assert.equal(budget, null, '予選会に通った年');
          const ends = state.year === 4 || state.failStreak === 2;
          assert.equal(budget === null, ends);
          if (ends) seen.last += 1;
          shown = budget;
        }
        const started = events.find((e) => e.type === 'yearStarted');
        if (!started) return undefined;
        springs += 1;
        if (!shown.sponsors.after) seen.failed += 1;
        if (shown.sponsors.before === 5) seen.cap += 1;
        assert.equal(shown.items.reduce((sum, x) => sum + x.amount, 0), shown.income, '内訳の合計');
        assert.deepEqual([state.money - s.money, started.income, started.money], [shown.income, shown.income, state.money]);
        assert.deepEqual([shown.sponsors.before, shown.sponsors.after], [s.sponsors, state.sponsors]);
        return undefined;
      },
    });
    assert.equal(end.phase, 'contract');
  }
  assert.ok(springs > 3000 && Object.values(seen).every((n) => n > 10), JSON.stringify([springs, seen]));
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
