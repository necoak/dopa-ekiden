'use strict';
// 部費・スポンサー・夏の行き先の費用（企画書5節「夏の予算」と7節「部費とスポンサー」、docs/api.md 11.3節・11.6節・11.7節、backlog T-631・T-632）。
// 費用はクロカン・高所 100、海外 330、営業 ＋80。予算には評判 × 0.5（端数は切り捨て）が入る。
// 続投・解任と評判の数え方は contract-spec。ここは、金額の内訳と、行き先の費用と収入、画面どうしが同じ額かを見る。
// 金額はここに書く（config は読まない）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngineFast } = require('../helpers/engine.js');
const C = require('./spec-calc.js');
const { walk } = require('./spec-play.js');

const D = loadEngineFast();
const YEARS = C.YEARS;
const plain = (x) => JSON.parse(JSON.stringify(x));
const create = (seed, mode = 'normal') => D.engine.create({ seed, mode, school: { name: '遠野', color: 'white' } });
const clamp = (x) => Math.min(5, Math.max(0, x));
const clamp2 = (x) => Math.min(100, Math.max(0, x)); // 評判

// 企画書7節：今年の成績（終わった年の記録の1行）と、動いたあとの評判から、来年の部費
function budgetOf(sponsors, row, reputation = 0) {
  let result = 0;
  let change = 0;
  if (row) {
    if (!row.ran) change -= 1;
    else {
      result = row.rank === 1 ? 80 : row.rank <= 3 ? 60 : row.rank <= 8 ? 40 : 20;
      if (row.rank <= 8) change += 1;
      if (row.rank === 1) change += 1;
    }
  }
  const after = clamp(sponsors + change);
  const items = [
    { key: 'base', label: '大学から', amount: 100 },
    { key: 'reputation', label: '評判', amount: Math.floor(reputation * 0.5) },
    { key: 'result', label: '今年の成績', amount: result },
    { key: 'sponsor', label: 'スポンサー', amount: 20 * after },
  ];
  return { income: items.reduce((n, i) => n + i.amount, 0), items, sponsors: { before: sponsors, after, max: 5 } };
}

test('企画書7節：成績ごとの収入とスポンサーの増減。境目（優勝と2位、3位と4位、8位と9位）と、0社・5社で止まる', () => {
  for (let sponsors = 0; sponsors <= 5; sponsors += 1) {
    for (const rank of [null, 1, 2, 3, 4, 8, 9, 16]) {
      const row = rank === null ? { ran: false, rank: null, seeded: false, won: false } : { ran: true, rank, seeded: rank <= 8, won: rank === 1 };
      for (const reputation of [0, 1, 2, 39, 40, 99, 100]) {
        assert.deepStrictEqual(plain(D.money.budget(sponsors, row, reputation)), budgetOf(sponsors, row, reputation), `${sponsors}社 ${rank}位 評判${reputation}`);
      }
    }
  }
  const first = create(1);
  assert.deepStrictEqual([first.money, first.sponsors], [140, 2], '1年目の春は 140万円・2社（成績なし。社数は減らない）');
});

test('T-631の2・3、T-632の4・5：600契約（10年まで）。行き先の費用と収入、営業、画面に出す来年の部費と実際に入る額、残りの持ち越し', () => {
  const rng = D.rng.stream(1, 'qa-money');
  const seen = { years: 0, sales: 0, capped: 0, qualifierBudget: 0, dismissed: 0, places: {}, results: {}, carried: 0, zero: 0 };
  for (let seed = 1; seed <= 600; seed += 1) {
    let state = create(seed, seed % 3 === 0 ? 'easy' : 'normal');
    let shownBudget = null; // この年の、画面に出した来年の部費
    let shownEarly = null; // 結果・予選会の view のもの
    while (state.phase !== 'contract') {
      const view = D.engine.view(state, { lazy: true });
      const actions = D.engine.actions(state);
      let action = actions[0];
      if (state.phase === 'recruit' || (state.phase === 'train' && action.type === 'train') || state.phase === 'race') action = actions[rng.int(actions.length)];
      // 営業へ寄せて、社数の上限と下限に当てる
      if (action.type === 'train' && seed % 5 === 0 && actions.some((a) => a.place === 'sales')) action = actions.find((a) => a.place === 'sales');
      const out = D.engine.apply(state, action);
      const next = out.state;
      const at = `seed ${seed} ${state.year}年目`;
      assert.ok(Number.isInteger(next.money) && next.money >= 0 && next.sponsors >= 0 && next.sponsors <= 5, `${at} ${next.money} ${next.sponsors}`);
      assert.deepStrictEqual(plain(view.money), { amount: state.money, sponsors: state.sponsors, sponsorsMax: 5 }, at);
      if (action.type === 'train') {
        const place = C.PLACES[action.place];
        seen.places[action.place] = (seen.places[action.place] || 0) + 1;
        assert.equal(next.money, state.money - place.cost + place.income, `${at} ${action.place}`);
        assert.equal(next.sponsors, clamp(state.sponsors + place.sponsors), `${at} ${action.place}`);
        const sponsored = out.events.filter((e) => e.type === 'sponsored');
        assert.equal(view.train.places.find((p) => p.key === action.place).sponsors, next.sponsors - state.sponsors, at);
        if (action.place === 'sales') {
          seen.sales += 1;
          if (next.sponsors === state.sponsors) seen.capped += 1;
          assert.deepStrictEqual(plain(sponsored), [{ type: 'sponsored', before: state.sponsors, after: next.sponsors, income: 80 }], at);
          assert.deepStrictEqual(plain(D.engine.view(next).train.last.sponsor), { before: state.sponsors, after: next.sponsors }, at);
          const types = out.events.map((e) => e.type);
          assert.ok(types.lastIndexOf('reelStopped') < types.indexOf('sponsored') && (types.indexOf('opened') < 0 || types.indexOf('sponsored') < types.indexOf('opened')), `${at} ${types}`);
        } else assert.equal(sponsored.length, 0, at);
      } else if (!out.events.some((e) => e.type === 'yearStarted')) {
        assert.deepStrictEqual([next.money, next.sponsors], [state.money, state.sponsors], `${at} ${action.type} で部費が動いた`);
      }
      if (state.phase === 'recruit') assert.equal(view.qualifyChance, null, at);
      // 結果・予選会の view の来年の部費と、契約更新の画面の予算は同じ。内訳は、動いたあとの評判で数え直す
      if (next.phase === 'result') shownEarly = plain(D.engine.view(next).result.budget);
      if (next.phase === 'qualifier' && action.type === 'qualify') {
        shownEarly = plain(D.engine.view(next).qualifier.budget);
        if (next.qualifier.passed) assert.equal(shownEarly, null, at);
      }
      if (next.phase === 'review') {
        const { review } = D.engine.view(next);
        const row = review.result === 'failed' ? { ran: false } : { ran: true, rank: review.rank };
        const want = review.verdict === 'dismissed' ? null : budgetOf(next.sponsors, row, review.reputation.after);
        assert.deepStrictEqual(plain(review.budget), want, `${at} 契約更新の予算`);
        assert.deepStrictEqual(shownEarly, want, `${at} 結果・予選会の view の予算`);
        shownBudget = want;
        if (want && !row.ran) seen.qualifierBudget += 1;
        if (review.verdict === 'dismissed') seen.dismissed += 1;
      }
      if (next.phase === 'result' && next.year === YEARS) assert.equal(shownEarly, null, `${at} 最後の年`);
      const started = out.events.find((e) => e.type === 'yearStarted');
      if (started) {
        seen.years += 1;
        assert.ok(shownBudget, `${at} 画面に部費が出ていない`);
        assert.equal(next.money, state.money + shownBudget.income, `${at} 残り＋収入`);
        assert.equal(next.sponsors, shownBudget.sponsors.after, at);
        assert.deepStrictEqual([started.income, started.money], [shownBudget.income, next.money], at);
        const result = shownBudget.items.find((i) => i.key === 'result').amount;
        seen.results[result] = (seen.results[result] || 0) + 1;
        if (state.money > 0) seen.carried += 1;
        else seen.zero += 1;
        shownBudget = null;
      }
      state = next;
    }
  }
  for (const key of ['years', 'sales', 'capped', 'qualifierBudget', 'dismissed', 'carried']) assert.ok(seen[key] > 0, `${key} ${JSON.stringify(seen)}`);
  assert.deepStrictEqual(Object.keys(seen.places).sort(), [...C.PLACE_ORDER].sort());
  console.log(`# 年 ${seen.years}、営業 ${seen.sales}（上限 ${seen.capped}）、収入の内訳 ${JSON.stringify(seen.results)}`);
});

test('行き先の札の中身（費用・倍率・故障・大当たりの％・増える社数）は、企画書の表のとおり', () => {
  for (const mode of ['normal', 'easy']) {
    let state = create(2, mode);
    state = D.engine.apply(state, D.engine.actions(state)[0]).state;
    state = D.engine.apply(state, D.engine.actions(state)[0]).state;
    for (const sponsors of [0, 4, 5]) {
      const places = D.engine.view({ ...state, money: 500, sponsors }).train.places;
      assert.deepStrictEqual(plain(places.map((p) => p.key)), C.PLACE_ORDER);
      for (const p of places) {
        const want = C.PLACES[p.key];
        const times = Object.fromEntries(C.ABILITIES.map((a) => [a, (p.effects.find((e) => e.ability === a) || { times: 1 }).times]));
        const jackpot = Math.round((1 - (1 - C.hugeProb(C.hugeProduct(mode, p.key))) ** 5) * 100);
        assert.deepStrictEqual([p.cost, p.income, p.injuryTimes, p.jackpot, p.sponsors], [want.cost, want.income, want.injury, jackpot, Math.min(want.sponsors, 5 - sponsors)], `${mode} ${p.key} ${sponsors}社`);
        assert.deepStrictEqual(times, want.times, p.key);
      }
    }
  }
  assert.deepStrictEqual([Math.round((1 - 0.96 ** 5) * 100), Math.round((1 - (1 - 0.12 / 1.08) ** 5) * 100)], [18, 45], '企画書の 18% → 45%');
});

test('T-631の5：行き先で、引く数と順は変わらない。自校・クロカン・高所・営業の役は同じ、海外はどのリールも自校以上。高所で故障する人は、自校の故障する人を含む', () => {
  const order = ['伸びなし', '小', '中', '大', '特大', 'ドパ級'];
  const huge = { normal: [0, 0], easy: [0, 0] };
  let injuries = [0, 0];
  for (let seed = 1; seed <= 5000; seed += 1) {
    const mode = seed % 2 ? 'normal' : 'easy';
    let state = create(seed, mode);
    state = D.engine.apply(state, D.engine.actions(state)[0]).state;
    state = D.engine.apply(state, D.engine.actions(state)[0]).state;
    state = { ...state, money: 500 };
    const run = Object.fromEntries(C.PLACE_ORDER.map((place) => [place, D.season.apply(state, { type: 'train', place }, { brief: true })]));
    const reels = (place) => run[place].events.filter((e) => e.type === 'reelStopped').map((e) => [e.ability, e.tierLabel, e.base]);
    const hurt = (place) => run[place].events.filter((e) => e.type === 'injured').map((e) => e.memberId);
    for (const place of ['cross', 'altitude', 'sales']) assert.deepStrictEqual(reels(place), reels('home'), `seed ${seed} ${place}`);
    for (const place of ['cross', 'sales', 'abroad']) assert.deepStrictEqual(hurt(place), hurt('home'), `seed ${seed} ${place} の故障`);
    assert.ok(hurt('home').every((id) => hurt('altitude').includes(id)), `seed ${seed} 高所の故障`);
    reels('abroad').forEach(([ability, tier], i) => {
      assert.ok(order.indexOf(tier) >= order.indexOf(reels('home')[i][1]), `seed ${seed} ${ability} 海外 ${tier} < 自校 ${reels('home')[i][1]}`);
      huge[mode][0] += order.indexOf(tier) >= 4 ? 1 : 0;
      huge[mode][1] += 1;
    });
    injuries = [injuries[0] + hurt('home').length, injuries[1] + hurt('altitude').length];
  }
  for (const [mode, want] of [['normal', 0.111], ['easy', 0.273]]) {
    const rate = huge[mode][0] / huge[mode][1];
    assert.ok(Math.abs(rate - want) < 0.008, `${mode} 海外の特大以上 ${(rate * 100).toFixed(1)}%`);
  }
  assert.ok(Math.abs(injuries[1] / injuries[0] - 2) < 0.3, `高所の故障 ${injuries[1]}/${injuries[0]}`);
});

test('T-631の7（版4の読み替え。手元の200通り）：社数と評判は終わった年の成績を順に当てて数え直し、部費はその春の収入だけ。menus・lastRanks・base はない形から始まる', () => {
  const { format, profile, runs } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'helpers', 'save-stage2.json'), 'utf8'));
  const BY_YEAR = { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 };
  const key = (r) => (!r.ran ? 'failed' : r.rank === 1 ? 'won' : r.rank <= 3 ? 'top3' : r.rank <= 8 ? 'seeded' : 'ran');
  let checked = 0;
  runs.forEach((old, i) => {
    let sponsors = 2; // 企画書7節：はじめ2社から、終わった年の成績を順に当てる
    let reputation = old.prestige;
    let budget = budgetOf(sponsors, null, reputation);
    for (const row of old.history) {
      reputation = clamp2(reputation + BY_YEAR[key(row)]);
      budget = budgetOf(sponsors, row, reputation);
      sponsors = budget.sponsors.after;
    }
    const read = D.save.unpack(JSON.stringify({ format, profile, run: old }));
    assert.equal(read.broken, false, `版4 ${i}`);
    assert.deepStrictEqual(
      [read.run.v, read.run.money, read.run.sponsors, read.run.prestige, plain(read.run.menus), read.run.lastRanks, read.run.train.base],
      [5, budget.income, sponsors, reputation, {}, null, null],
      `版4 ${i}`,
    );
    const view = D.engine.view(read.run);
    assert.ok(view.members.every((m) => !m.last || !m.last.ran || m.last.rank === null), '版4からは区間順位が出ない');
    checked += 1;
  });
  assert.ok(checked >= 200, String(checked));
});

test('T-631の7：おかしな money・sponsors の保存は、run を捨てて broken。名鑑・記録・名門度は残る', () => {
  const state = create(3);
  const profile = { ...D.save.emptyProfile(), prestige: 42 };
  assert.equal(D.save.unpack(D.save.pack({ profile, run: state })).broken, false);
  for (const change of [{ money: -1 }, { money: 1.5 }, { money: '100' }, { money: null }, { sponsors: 6 }, { sponsors: -1 }, { sponsors: 1.5 }]) {
    const read = D.save.unpack(D.save.pack({ profile, run: { ...state, ...change } }));
    assert.deepStrictEqual([read.run, read.broken, read.profile.prestige], [null, true, 42], JSON.stringify(change));
  }
});

test('D-063・T-643b の10：去年の区間と区間順位。1年生・1年目・予選落ちの翌年は出ない。控えは ran: false。版5の往復で同じ', () => {
  const seen = { ran: 0, bench: 0, none: 0, failedYear: 0 };
  for (let seed = 1; seed <= 150; seed += 1) {
    let lineup = null; // 去年の正月の [memberId, 区間順位]
    let pending = null;
    walk(D, {
      seed,
      onState(state) {
        const view = D.engine.view(state);
        for (const m of view.members) {
          const grade = m.grade;
          if (!lineup || grade === 1) {
            assert.equal(m.last, null, `seed ${seed} ${state.year}年目 ${m.id}`);
            seen.none += 1;
          } else {
            const i = lineup.findIndex(([id]) => id === m.id);
            const want = i < 0 ? { ran: false } : { ran: true, section: i + 1, rank: lineup[i][1] };
            const got = m.last.ran ? { ran: true, section: m.last.section.no, rank: m.last.rank } : plain(m.last);
            assert.deepStrictEqual(got, want, `seed ${seed} ${state.year}年目 ${m.id}`);
            seen[i < 0 ? 'bench' : 'ran'] += 1;
          }
        }
      },
      onStep(before, action, after) {
        // 結果（か、落ちた予選会）で次へ。去年の並びは、翌年の春から
        if (action.type === 'next' && (before.phase === 'result' || (before.phase === 'qualifier' && !before.qualifier.passed))) {
          pending = before.phase === 'result' ? D.engine.view(before).race.runs.map((r) => [r.memberId, r.sectionRank]) : null;
          if (before.phase !== 'result') seen.failedYear += 1;
        }
        if (after.year === before.year) return;
        lineup = pending;
        const read = D.save.unpack(D.save.pack({ profile: D.save.emptyProfile(), run: after }));
        assert.deepStrictEqual(plain(read.run), plain(after), `seed ${seed}`);
      },
    });
  }
  assert.ok(seen.ran > 0 && seen.bench > 0 && seen.failedYear > 0, JSON.stringify(seen));
});
