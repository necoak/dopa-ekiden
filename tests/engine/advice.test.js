'use strict';
// 選びの材料（docs/api.md 11.6節、企画書3節「選び方」）：
// 練習の1回の見込みと、夏の「予算をどう使うか」の札（view.train.board の places）、結果の秒（view.train.last）、自動プレイの advised。
// 個人メニューそのもの（おすすめ・正月の見込み・持ち方・メニューなしとの差）は menu.test.js。
// 見込みと実際の5千回の比べは `node tests/helpers/advice-odds.js`。ここでは数を減らして回す。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, at, toSummer, force } = require('../helpers/season.js');
const { ADVISED, stateAt, trainOdds } = require('../helpers/advice-odds.js');

const Dopa = loadEngineFast();
const { season } = Dopa;
const copy = (v) => JSON.parse(JSON.stringify(v));
const near = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-9, `${label || ''} ${a} ${b}`);
const sumOf = (list) => list.reduce((a, b) => a + b, 0);

// 企画書の表を手で写したもの
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const WEIGHTS = [
  { nerve: 0.6, speed: 0.4 }, { speed: 0.5, stamina: 0.5 }, { speed: 0.6, rough: 0.4 }, { mountain: 1 },
  { mountain: 0.5, rough: 0.5 }, { speed: 0.6, rough: 0.4 }, { stamina: 1 }, { nerve: 0.5, stamina: 0.5 },
];
const SEC_PER_POINT = [1, 2.5, 1.5, 4, 2.5, 1.5, 2.5, 2];
const allOf = (times) => Object.fromEntries(KEYS.map((k) => [k, times]));
const TIMES = { home: {}, cross: { mountain: 1.8, rough: 1.8 }, altitude: { stamina: 2.2, speed: 1.6 }, abroad: allOf(1.6), sales: allOf(0.9) };
const BOOSTS = { cross: ['mountain', 'rough'], altitude: ['stamina', 'speed'], abroad: [], sales: [] }; // とくに伸ばす能力（その行き先の中で、倍率がいちばん低いものより高い）
const COSTS = { home: 0, cross: 100, altitude: 100, abroad: 330, sales: 0 };
const MOST = 330; // いちばん高い行き先
// 個人メニュー：めざす区間に効く能力は 1.6倍（1つだけの区間は 1.8倍）、ほかは 0.6倍（0.8倍）。no がなければ 1倍
const menuTimes = (no, k) => (!no ? 1 : Object.keys(WEIGHTS[no - 1]).length === 1 ? (WEIGHTS[no - 1][k] ? 1.8 : 0.8) : WEIGHTS[no - 1][k] ? 1.6 : 0.6);
const PACE_TIMES = { genius: 1.25, early: 0.7, normal: 1, late: 1.8, lazy: 0.4 };
const READ_TIMES = { finished: 0.755, promising: 0.865, steady: 1, upside: 1.27, gamble: 1.1 }; // 見立ての確率 × 倍率
// 役の伸びの平均 × ぶれの平均。特大（3.5% × 9）とドパ級（0.5% × 15）の重みが huge 倍のとき
const rollOf = (huge) => ((2.41 + (huge - 1) * (0.315 + 0.075)) / (1 + (huge - 1) * 0.04)) * 1.12;
const ROLL = rollOf(1);
// 能力 v に伸び g を足したあと：80 から上は、伸びが半分。100 で止まる
const raised = (v, g) => Math.min(100, v >= 80 ? v + g / 2 : v + g <= 80 ? v + g : 80 + (v + g - 80) / 2);
// 能力 v の、1回の伸びの平均（役ごとに数える。times：倍率の全部。huge：特大以上の重みの倍率）
const gainOf = (v, times, huge = 1) =>
  sumOf([[0.42, 1.5], [0.24, 3.5], [0.1, 5.5], [0.035 * huge, 9], [0.005 * huge, 15]].map(([p, g]) => (p / (1 + (huge - 1) * 0.04)) * (raised(v, g * 1.12 * times) - v)));
const WAKE = 0.128; // 覚醒：4% × 能力2つ ÷ 5 × 8

const fitOf = (abilities, i) => Object.entries(WEIGHTS[i]).reduce((sum, [k, w]) => sum + abilities[k] * w, 0);
// 練習の回を、何百契約ぶんか見て回る
function walk(phase, contracts, visit, ai) {
  for (let seed = 1; seed <= contracts; seed += 1) {
    const choose = ai ? (_, s) => Dopa.sim.choose(s, ai) : randomChooser(Dopa, seed);
    play(Dopa, season.create({ seed, mode: seed % 5 ? 'normal' : 'easy' }), { choose, visit: (s, action, out) => s.phase === phase && visit(s, action, out, season.view(s)) });
  }
}

// ---------------------------------------------------------------------------
// 1人の、1回の伸びの期待値
// ---------------------------------------------------------------------------

test('1人の1回の伸びの期待値：手計算。役 × 倍率 × 素質 ＋ 覚醒。80から上は伸びが半分、100で止まり、故障中は0', () => {
  const { train, config } = Dopa;
  const rolls = train.expectedRolls({ mode: config.modes[0] });
  near(rolls.reduce((sum, r) => sum + r.prob * r.growth, 0), ROLL);
  const round = (place) => ({ times: train.growthTimes(Dopa.util.find(config.train.places, place)), rolls });
  const flat = (value, over = {}) => ({ abilities: Object.fromEntries(KEYS.map((k) => [k, value])), rest: 0, paceTimes: 1, menuTimes: train.menuTimes(null), ...over });
  const gains = (person, at) => Object.fromEntries(KEYS.map((k) => [k, train.expectedGain(person, at, k)]));
  for (const [place, times] of Object.entries(TIMES)) {
    for (const paceTimes of [0.4, 1, 1.8]) {
      for (const no of [null, 1, 2, 3, 4, 5, 6, 7, 8]) {
        const got = gains(flat(10, { paceTimes, menuTimes: train.menuTimes(no) }), round(place));
        for (const k of KEYS) {
          const all = (times[k] || 1) * paceTimes * menuTimes(no, k);
          near(got[k], gainOf(10, all) + WAKE, `${place} ${no} ${k}`);
          // いちばん大きい伸び（ドパ級）でも 80 に届かない所では、役の平均 × 倍率
          if (15 * 1.12 * all < 70) near(got[k], ROLL * all + WAKE, `${place} ${no} ${k}`);
        }
      }
    }
  }
  assert.ok(KEYS.every((k) => train.expectedGain(flat(20, { rest: 1 }), round('altitude'), k) === 0));
  assert.ok(KEYS.every((k) => train.expectedGain(flat(100), round('altitude'), k) === 0));
  // 残り3点。1倍の能力：小は 1.68 の半分、中は 3.92 の半分、大（10%）は 6.16 の半分、ほかの 4% も入れて 3 で止まる
  near(train.expectedGain(flat(97), round('altitude'), 'nerve'), 0.42 * 0.84 + 0.24 * 1.96 + 0.14 * 3 + WAKE);
  // 80 をまたぐ伸び：79 から、小 1.68 なら 80 ＋ 0.34
  near(train.expectedGain(flat(79), round('home'), 'nerve'), 0.42 * 1.34 + 0.24 * 2.46 + 0.1 * 3.58 + 0.035 * 5.54 + 0.005 * 8.9 + WAKE);
  // 特大とドパ級の重みは、接待が3倍、海外も3倍、接待の海外は9倍
  const meanOf = (mode, hugeTimes) => train.expectedRolls({ mode: config.modes[mode], hugeTimes }).reduce((sum, r) => sum + r.prob * r.growth, 0);
  near(meanOf(1), rollOf(3));
  near(meanOf(0, 3), rollOf(3));
  near(meanOf(1, 3), rollOf(9));
});

// ---------------------------------------------------------------------------
// 練習
// ---------------------------------------------------------------------------

// 見込みの秒を、手で写した式で出す。menus：個人メニュー
function secsByHand(s, view, key, menus) {
  const huge = (s.mode === 'easy' ? 3 : 1) * (key === 'abroad' ? 3 : 1);
  return view.train.sections.map(({ runner }, i) => {
    const m = s.members.find((x) => x.id === runner.memberId);
    if (m.rest > 0) return 0;
    const pace = m.grade === 1 && s.train.done === 0 ? READ_TIMES[m.read] : PACE_TIMES[m.pace];
    const times = (k) => (TIMES[key][k] || 1) * menuTimes(menus[m.id], k) * pace;
    return SEC_PER_POINT[i] * fitOf(Object.fromEntries(KEYS.map((k) => [k, Math.min(100 - m.abilities[k], gainOf(m.abilities[k], times(k), huge) + WAKE)])), i);
  });
}

test('1回の見込み：並びは戦力の表の走者。区間ごとの秒が手計算（役 × 行き先 × メニュー × 素質）の四捨五入、合計がその和。春と秋は自校だけで、札も理由もない', () => {
  const seen = { spins: 0, byHand: 0, done: 0, usual: 0 };
  walk('train', 60, (s, action, out, view) => {
    const { sections, done, places, board } = view.train;
    assert.deepEqual(sections, Dopa.race.viewStrength(s.members));
    if (done) {
      seen.done += 1;
      return assert.deepEqual([places, board], [[], null]);
    }
    seen.spins += 1;
    const own = action.menus || {}; // でたらめなメニューと、メニューなし
    for (const { places: rows, menus } of [board, season.trainBoard(s, { menus: own })]) {
      assert.deepEqual(rows.map((p) => p.key), places.map((p) => p.key));
      for (const p of rows) {
        assert.equal(p.sec, sumOf(p.sections));
        assert.ok(p.sections.length === 8 && p.sections.every((x) => Number.isInteger(x) && x >= 0));
        secsByHand(s, view, p.key, menus).forEach((want, i) => {
          if (Math.abs((want % 1) - 0.5) < 1e-6) return; // ちょうど半分は、小数の誤差で分かれる
          assert.equal(p.sections[i], Math.round(want), `${p.key} ${i + 1}区`);
          seen.byHand += 1;
        });
      }
      if (s.train.done === 1) continue;
      seen.usual += 1;
      assert.deepEqual(rows.map((p) => [p.key, p.order, p.best, p.reason]), [['home', null, true, null]]);
    }
    return undefined;
  });
  assert.ok(seen.spins > 1000 && seen.byHand > 10000 && Object.values(seen).every((n) => n > 300), JSON.stringify(seen));
});

// 来年の夏に部費の足りる行き先：この夏の費用を引き、営業の分を足し、来年の春の収入（大学 100・評判・出場の 20・スポンサー）を足した額で
function laterByHand(s, key) {
  if (s.money >= MOST || s.year === 10) return [];
  const sponsors = Math.min(5, s.sponsors + (key === 'sales' ? 1 : 0));
  const amount = s.money - COSTS[key] + (key === 'sales' ? 80 : 0) + 100 + Math.floor(s.prestige / 2) + 20 + 20 * sponsors;
  return Object.keys(COSTS).filter((k) => COSTS[k] <= amount);
}

test('夏の札：合宿の1枚・海外・営業。合宿か海外が払えないときだけ、自校も。順・おすすめ・理由が、決まりのとおり。海外が払えない夏は、来年の夏も見る', () => {
  const seen = { save: 0, saveSales: 0, saveHome: 0, home: 0, weak: 0, fast: 0, swapped: 0, plainWeak: 0, two: 0, three: 0, noCamp: 0, noAbroad: 0, all: 0 };
  const look = (s, places, menus) => {
    const view = season.view(s);
    const { sections } = view.train;
    const open = Object.keys(COSTS).filter((key) => COSTS[key] <= s.money);
    assert.deepEqual(places.map((p) => p.key), open);
    const secOf = (key) => places.find((p) => p.key === key).sec;
    // 札
    const camp = open.includes('cross') && (secOf('altitude') > secOf('cross') ? 'altitude' : 'cross');
    const want = [...(open.length < 5 ? ['home'] : []), ...(camp ? [camp] : []), ...(open.includes('abroad') ? ['abroad'] : []), 'sales'];
    const cards = places.filter((p) => p.order !== null).sort((a, b) => a.order - b.order);
    assert.deepEqual(cards.map((p) => p.key).sort(), want.slice().sort());
    assert.deepEqual(cards.map((p) => p.order), [1, 2, 3].slice(0, cards.length));
    // 来年の夏まで見て前に出た札（save）を、もとの所（秒の順）に戻してから、いままでの決まりを見る
    const nextSec = (key) => Math.max(0, ...laterByHand(s, key).map((k) => sumOf(secsByHand(s, view, k, menus).map((x) => Math.round(x)))));
    const twoYears = (p) => p.sec + 1.1 * nextSec(p.key);
    const best = cards[0];
    if (best.reason.key === 'save') {
      seen.save += 1;
      if (best.key === 'sales') seen.saveSales += 1;
      if (best.key === 'home') seen.saveHome += 1;
      assert.ok(cards.slice(1).every((p) => twoYears(p) < twoYears(best) + 1e-9 || nextSec(p.key) <= nextSec(cards[1].key)), JSON.stringify(cards));
      assert.ok(s.money < MOST && s.year < 10);
      assert.equal(best.reason.section, null);
      assert.ok(COSTS[best.reason.place] > 0 && laterByHand(s, best.key).includes(best.reason.place));
      return assert.deepEqual(places.map((p) => p.best), places.map((p) => p.order === 1));
    }
    assert.equal(best.reason.place, null);
    if (s.money < MOST) assert.ok(cards.every((p) => twoYears(p) < twoYears(best) + 1e-9 || nextSec(p.key) <= nextSec(best.key)), '来年まで見ても、これがいちばん');
    seen[{ 2: 'two', 3: 'three' }[cards.length]] += 1;
    seen[{ 2: 'noCamp', 4: 'noAbroad', 5: 'all' }[open.length]] += 1;
    // 順：秒の大きい順。1つ目と2つ目の差が1割以内なら、いちばん補強したい区間の秒が大きいほうが先
    const gain = Math.max(...sections.filter((x) => x.weak).map((x) => x.gain));
    const weakest = sections.find((x) => x.weak && x.gain === gain);
    const at = weakest ? weakest.no - 1 : -1;
    const [first, second, third] = cards;
    const isSwapped = second.sec > first.sec || (second.sec === first.sec && open.indexOf(second.key) < open.indexOf(first.key));
    if (isSwapped) {
      seen.swapped += 1;
      assert.ok(second.sec - first.sec <= second.sec * 0.1 && first.sections[at] > second.sections[at]);
    } else if (weakest && first.sec - second.sec <= first.sec * 0.1) assert.ok(first.sections[at] >= second.sections[at]);
    if (third) assert.ok(Math.min(first.sec, second.sec) >= third.sec);
    // おすすめと理由
    assert.deepEqual(places.map((p) => p.best), places.map((p) => p.order === 1));
    assert.ok(places.every((p) => (p.reason === null) === !p.best));
    const { key, section } = first.reason;
    seen[key] += 1;
    assert.equal(key === 'home', first.key === 'home');
    if (key !== 'weak') {
      assert.equal(section, null);
      if (key === 'fast') assert.equal(first.sec, Math.max(...cards.map((p) => p.sec)), '本当にいちばん速い');
    } else {
      const { no, name, short } = weakest;
      assert.deepEqual(section, { no, name, short });
      assert.ok(first.sections[at] > 0);
      const helps = BOOSTS[first.key].some((k) => WEIGHTS[at][k]);
      assert.ok(helps || isSwapped, 'とくに伸ばす能力が効くか、1割以内の決まりで前に出たとき');
      seen.plainWeak += !helps;
    }
    return undefined;
  };
  // いまの数では、1つ目と2つ目の差が1割以内になることが、まずない（海外と合宿の差が大きい）。その決まりは、海外の倍率を 1.3 にして見る（あとの45契約）
  const { effects } = Dopa.config.train.places[3];
  const usual = [effects.map((e) => e.times), TIMES.abroad];
  const setAbroad = (times, byHand) => {
    effects.forEach((e, i) => (e.times = times[i]));
    TIMES.abroad = byHand;
  };
  for (let seed = 1; seed <= 60; seed += 1) {
    if (seed === 16) setAbroad(effects.map(() => 1.3), allOf(1.3));
    play(Dopa, season.create({ seed, mode: seed % 5 ? 'normal' : 'easy' }), {
      choose: randomChooser(Dopa, seed),
      visit: (s, action) => {
        if (s.phase !== 'train' || s.train.done !== 1) return;
        for (const money of [60, 99, 100, 120, 220, 329, 330, 900]) {
          const state = { ...s, money };
          const { board } = season.view(state).train;
          look(state, board.places, board.menus);
          look(state, season.trainBoard(state, { menus: action.menus || {} }).places, action.menus || {});
        }
      },
    });
  }
  setAbroad(...usual);
  assert.ok(Object.values(seen).every((n) => n > 10), JSON.stringify(seen));
});

test('手計算の例（docs/api.md 11.6節）：8人とも走る区間の適性が45、凡才。夏の5つの行き先の秒が、メニューなしと、走る区間のメニューで表のとおり', () => {
  const s = { ...copy(toSummer(Dopa, season.create({ seed: 1 }))), money: 340 };
  for (const m of s.members) Object.assign(m, { pace: 'normal', rest: 0, abilities: Object.fromEntries(KEYS.map((k) => [k, 45])) });
  const { sections } = season.view(s).train;
  const of = (menus) => Object.fromEntries(season.trainBoard(s, { menus }).places.map((p) => [p.key, [p.sec, p.sections]]));
  const runs = of(Object.fromEntries(sections.map((x) => [x.runner.memberId, x.no])));
  assert.deepEqual(Object.values(of({})).map(([sec]) => sec), [49, 67, 70, 96, 44]);
  assert.deepEqual(runs, {
    home: [81, [4, 11, 7, 20, 11, 7, 12, 9]], cross: [109, [4, 11, 9, 35, 20, 9, 12, 9]], altitude: [116, [5, 21, 9, 20, 11, 9, 27, 14]],
    abroad: [156, [9, 21, 13, 38, 21, 13, 24, 17]], sales: [73, [4, 10, 6, 18, 10, 6, 11, 8]],
  });
});

test('練習の結果：回す前の並びの人の、適性の前と後と、速くなった秒。合計は区間の和。見込みは、回す前に見せていた数（その行き先とメニューでの1回の見込み）', () => {
  const seen = { spins: 0, awakened: 0, resting: 0, moved: 0 };
  walk('train', 150, (s, action, out, view) => {
    if (action.type !== 'train') return;
    seen.spins += 1;
    const after = season.view(out.state).train;
    const { last } = after;
    assert.equal(last.expected, season.trainBoard(s, { menus: action.menus }).places.find((p) => p.key === action.place).sec);
    assert.equal(last.sec, last.sections.reduce((sum, r) => sum + r.sec, 0));
    assert.deepEqual(last.sections, view.train.sections.map(({ no, runner }, i) => {
      const [a, b] = [s, out.state].map((x) => fitOf(x.members.find((m) => m.id === runner.memberId).abilities, i));
      const shown = (v) => ({ value: Math.floor(v + 1e-9), rank: Dopa.util.rankOf(v + 1e-9) });
      const { memberId, ...before } = runner;
      const sec = last.sections[i].sec;
      assert.ok(Number.isInteger(sec) && Math.abs(sec - SEC_PER_POINT[i] * (b - a)) <= 0.5 + 1e-9);
      if (s.members.find((m) => m.id === memberId).rest > 0) {
        seen.resting += 1;
        assert.equal(sec, 0, '故障中は伸びない');
      }
      return { no, memberId, before, ...shown(b), sec };
    }));
    for (const { memberId, abilities } of last.awakened) {
      last.sections.forEach((r, i) => {
        const weight = abilities.reduce((sum, k) => sum + (WEIGHTS[i][k] || 0), 0);
        const [from, to] = [s, out.state].map((x) => x.members.find((m) => m.id === memberId).abilities);
        if (r.memberId !== memberId || weight === 0 || abilities.some((k) => to[k] === 100 || from[k] === 100)) return;
        seen.awakened += 1;
        assert.ok(r.sec >= Math.floor(SEC_PER_POINT[i] * 8 * weight), '覚醒の分も入る');
      });
    }
    seen.moved += after.sections.some((x, i) => x.runner.memberId !== last.sections[i].memberId); // いまの並びは、もう違うことがある
    // state に足すのは last の中だけ
    assert.deepEqual(Object.keys(out.state).sort(), Object.keys(s).sort());
    assert.deepEqual(Object.keys(out.state.train).sort(), Object.keys(s.train).sort());
  });
  assert.ok(seen.spins > 1000 && Object.values(seen).every((n) => n > 20), JSON.stringify(seen));
});

test('自動プレイ用に brief で回した state は、結果の秒がないだけで、ほかは同じ。秒のない last（前の版で回したもの）も、view が落ちない', () => {
  walk('train', 20, (s, action, out) => {
    if (action.type !== 'train') return;
    const { sections, sec, expected, extraSec, menus, ...rest } = out.state.train.last;
    const brief = season.apply(s, action, { brief: true });
    assert.deepEqual(brief.events, out.events);
    assert.deepEqual(brief.state, { ...out.state, train: { ...out.state.train, last: rest } });
    const view = season.view(brief.state);
    const { last } = view.train;
    assert.deepEqual([last.sections, last.sec, last.expected, last.extraSec, last.members.every((m) => m.menu === null)], [null, null, null, null, true]);
    const full = season.view(out.state);
    assert.deepEqual({ ...last, sections, sec, expected, extraSec, members: full.train.last.members }, full.train.last);
    assert.deepEqual({ ...view, train: { ...view.train, last: null } }, { ...full, train: { ...full.train, last: null } });
    // 続けて遊べて、次の結果には秒が付く
    const next = step(Dopa, brief.state, season.actions(brief.state)[0]).state;
    if (next.phase === 'train') assert.ok(Number.isInteger(next.train.last.sec));
  });
});

test('漏れない：入部してから最初の練習まで、新入生の素質を替えても、view.train と、どのメニューの trainBoard も変わらない。開いたあとは変わる', () => {
  const paces = Object.keys(PACE_TIMES);
  const seen = { closed: 0, opened: 0 };
  walk('train', 60, (s, action, out, view) => {
    const other = copy(s);
    for (const m of other.members) if (m.grade === 1) m.pace = paces[(paces.indexOf(m.pace) + 2) % 5];
    const all = (x, v) => JSON.stringify([v.train, ...(v.train.done ? [] : [{}, action.menus].map((menus) => season.trainBoard(x, { menus })))]);
    const [a, b] = [all(s, view), all(other, season.view(other))];
    if (s.train.done === 0) {
      seen.closed += 1;
      assert.equal(b, a);
      assert.deepEqual(Dopa.sim.choose(other, ADVISED), Dopa.sim.choose(s, ADVISED));
      const spun = season.apply(other, action).state.train.last;
      assert.equal(spun.expected, out.state.train.last.expected);
    } else seen.opened += a !== b;
  });
  assert.ok(seen.closed > 100 && seen.opened > 50, JSON.stringify(seen));
});

// ---------------------------------------------------------------------------
// 見込みが当たる
// ---------------------------------------------------------------------------

test('見込みが当たる（練習）：同じ場面から5千回ずつ回した平均と、合計が ±10% か ±2.5秒（8区間の四捨五入が重なるため）、区間は ±10% か ±1秒。おすすめのメニューと、メニューなしで', () => {
  let looked = 0;
  // 走者が 93 を超えている場面は、ここでは見ない：見込みは「ぶれの平均」で止まる所を数えるので、100 の近くでは1割ほど高く出る（1区間で1〜2秒）
  for (const [seed, year, done] of [[1, 1, 0], [6, 2, 1], [5, 3, 1], [5, 4, 2]]) {
    const s = { ...stateAt(Dopa, seed, year, done), money: 340 };
    for (const menus of [undefined, {}]) {
      for (const r of trainOdds(Dopa, s, 5000, menus)) {
        const label = `シード${seed} ${r.key} 見込み${r.sec} 実際${r.actual}`;
        assert.ok(Math.abs(r.sec - r.actual) <= Math.max(r.actual * 0.1, 2.5), label);
        r.sections.forEach((sec, i) => assert.ok(Math.abs(sec - r.actualSections[i]) <= Math.max(1, r.actualSections[i] * 0.1), `${label} ${i + 1}区 ${sec} ${r.actualSections[i]}`));
        looked += 1;
      }
    }
  }
  assert.equal(looked, 24);
});

// ---------------------------------------------------------------------------
// 自動プレイと、前の保存
// ---------------------------------------------------------------------------

test('自動プレイの advised：いつもおすすめを選ぶ。並びは entry.best、朝の入れ替えは race.advice があれば従う（省いたら、しない）', () => {
  const D = loadEngineFast();
  force.weather(D, 'snow'); // すすめが出るように
  const seen = {};
  for (const swap of ['advised', undefined]) {
    for (let seed = 1; seed <= 60; seed += 1) {
      play(D, D.season.create({ seed }), {
        choose: (_, s) => D.sim.choose(s, { ...ADVISED, call: 'advised', swap }),
        visit: (s, action) => {
          const { recruit, train, entry, race } = D.season.view(s);
          if (action.type === 'enter') assert.deepEqual(action.lineup, entry.best);
          if (race) assert.equal(action.type === 'swap', Boolean(swap && race.advice));
          if (action.type === 'swap') assert.deepEqual(action, { type: 'swap', section: race.advice.section, memberId: race.advice.in.id });
          if (action.type === 'recruit') {
            assert.ok(recruit);
            const picks = [];
            for (let n = 0; n < 3; n += 1) picks.push(D.season.recruitBoard(s, picks).suggest.index);
            assert.deepEqual(action.picks, picks);
          }
          if (action.type === 'train') {
            const { place, menus, places } = train.board;
            assert.deepEqual(action, { type: 'train', place, menus, keep: [] });
            assert.deepEqual([place, menus], [places.find((p) => p.best).key, Object.fromEntries(train.menus.map((m) => [m.memberId, m.suggested.no]))]);
          }
          seen[action.type] = (seen[action.type] || 0) + 1;
        },
      });
    }
  }
  assert.ok(seen.recruit > 400 && seen.train > 1200 && seen.swap > 5, JSON.stringify(seen));
  const row = Dopa.sim.career({ seed: 7, mode: 'normal', prestige: 0, ai: { ...ADVISED, call: 'advised' } });
  assert.ok(row.ended);
});

test('段1・段2で保存した途中の契約（201通り）が読めて、勧誘の表と見込みが出る。読み替えたものは、書き直しても1文字も変わらず、最後まで進める', () => {
  const read = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'helpers', name), 'utf8'));
  const old = read('save-stage1.json');
  const { format, profile, runs } = read('save-stage2.json');
  const texts = [JSON.stringify(old), ...runs.map((run) => JSON.stringify({ format, profile, run }))];
  assert.equal(texts.length, 201);
  texts.forEach((text, i) => {
    const got = Dopa.save.unpack(text);
    assert.equal(got.broken, false);
    const again = Dopa.save.pack(got); // 前の版は、いまの版に読み替わる（中身は save-stage1・2 のテスト）
    assert.deepEqual(Dopa.save.unpack(again), got);
    assert.equal(Dopa.save.pack(Dopa.save.unpack(again)), again);
    assert.equal(season.view(got.run).recruit.grid.candidates.length, 6);
    assert.ok(season.recruitBoard(got.run, []).suggest.reason);
    const end = play(Dopa, got.run, { choose: (_, s) => Dopa.sim.choose(s, ADVISED), until: (s) => i % 10 > 0 && at('qualifier')(s) });
    assert.ok(end.phase === 'contract' || end.train.last.sec >= 0);
  });
  // 練習の途中で版が替わったとき（last に、新しい項目がない）
  const s = stateAt(Dopa, 3, 2, 1);
  for (const key of ['sections', 'sec', 'expected', 'extraSec', 'menus']) delete s.train.last[key];
  const { last, board } = season.view(s).train;
  assert.deepEqual([last.sections, last.sec, last.expected, last.extraSec, board.places.filter((p) => p.best).length], [null, null, null, null, 1]);
  assert.equal(play(Dopa, s).phase, 'contract');
});
