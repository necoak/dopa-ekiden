'use strict';
// 選びの材料（docs/api.md 11.5節「T-639 の決まり」、企画書3節「選び方」）：勧誘の案（view.recruit.plans）、
// 練習の見込みとすすめる3枚（view.train.places・sections）、結果の秒（view.train.last の sections・sec・expected）、自動プレイの advised。
// 見込みと実際の5千回の比べは `node tests/helpers/advice-odds.js`。ここでは数を減らして回す。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, at, deepFreeze, force } = require('../helpers/season.js');
const { ADVISED, mean, stateAt, trainOdds, recruitOdds } = require('../helpers/advice-odds.js');

const Dopa = loadEngineFast();
const { season } = Dopa;
const copy = (v) => JSON.parse(JSON.stringify(v));
const near = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-9, `${label || ''} ${a} ${b}`);

// 企画書の表を手で写したもの
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const WEIGHTS = [
  { nerve: 0.6, speed: 0.4 }, { speed: 0.5, stamina: 0.5 }, { speed: 0.6, rough: 0.4 }, { mountain: 1 },
  { mountain: 0.5, rough: 0.5 }, { speed: 0.6, rough: 0.4 }, { stamina: 1 }, { nerve: 0.5, stamina: 0.5 },
];
const SEC_PER_POINT = [1, 2.5, 1.5, 4, 2.5, 1.5, 2.5, 2];
const allOf = (times) => Object.fromEntries(KEYS.map((k) => [k, times]));
const TIMES = { home: {}, cross: { mountain: 1.8, rough: 1.8 }, altitude: { stamina: 2.2, speed: 1.6 }, abroad: allOf(1.3), sales: allOf(0.5) };
const BOOSTS = { cross: ['mountain', 'rough'], altitude: ['stamina', 'speed'], abroad: KEYS }; // 1倍より伸びる能力
const PACE_TIMES = { genius: 1.25, early: 0.7, normal: 1, late: 1.8, lazy: 0.4 };
const READ_TIMES = { finished: 0.755, promising: 0.865, steady: 1, upside: 1.27, gamble: 1.1 }; // 見立ての確率 × 倍率
const STAKES = { finished: 1, promising: 2, steady: 1, upside: 2, gamble: 3 };
// 役の伸びの平均 × ぶれの平均。特大（3.5% × 9）とドパ級（0.5% × 15）の重みが huge 倍のとき
const rollOf = (huge) => ((2.41 + (huge - 1) * (0.315 + 0.075)) / (1 + (huge - 1) * 0.04)) * 1.12;
const ROLL = rollOf(1);
const WAKE = 0.128; // 覚醒：4% × 能力2つ ÷ 5 × 8

const fitOf = (abilities, i) => Object.entries(WEIGHTS[i]).reduce((sum, [k, w]) => sum + abilities[k] * w, 0);
const totalOf = (m) => KEYS.reduce((sum, k) => sum + m.abilities[k], 0) / 5;
// 勧誘の春・練習の回を、何百契約ぶんか見て回る
function walk(phase, contracts, visit, ai) {
  for (let seed = 1; seed <= contracts; seed += 1) {
    const choose = ai ? (_, s) => Dopa.sim.choose(s, ai) : randomChooser(Dopa, seed);
    play(Dopa, season.create({ seed, mode: seed % 5 ? 'normal' : 'easy' }), { choose, visit: (s, action, out) => s.phase === phase && visit(s, action, out, season.view(s)) });
  }
}

// ---------------------------------------------------------------------------
// 1人の、1回の伸びの期待値
// ---------------------------------------------------------------------------

test('1人の1回の伸びの期待値：手計算。役 × 倍率 × 素質 ＋ 覚醒。100で止まり、故障中は0', () => {
  const { train, config } = Dopa;
  const rolls = train.expectedRolls({ mode: config.modes[0] });
  near(rolls.reduce((sum, r) => sum + r.prob * r.growth, 0), ROLL);
  const round = (place) => ({ times: train.growthTimes(Dopa.util.find(config.train.places, place)), rolls });
  const flat = (value, over = {}) => ({ abilities: Object.fromEntries(KEYS.map((k) => [k, value])), rest: 0, paceTimes: 1, ...over });
  for (const [place, times] of Object.entries(TIMES)) {
    for (const paceTimes of [0.4, 1, 1.8]) {
      const got = train.expectedGains(flat(10, { paceTimes }), round(place));
      for (const k of KEYS) near(got[k], ROLL * (times[k] || 1) * paceTimes + WAKE, `${place} ${k}`);
    }
  }
  assert.ok(KEYS.every((k) => train.expectedGains(flat(20, { rest: 1 }), round('altitude'))[k] === 0));
  assert.ok(KEYS.every((k) => train.expectedGains(flat(100), round('altitude'))[k] === 0));
  // 残り3点。1倍の能力：小 1.68、ほかの伸びる役（38%）は 3 で止まる
  near(train.expectedGains(flat(97), round('altitude')).nerve, 0.42 * 1.68 + 0.38 * 3 + WAKE);
  // 特大とドパ級の重みは、接待が3倍、海外も3倍、接待の海外は9倍
  const meanOf = (mode, hugeTimes) => train.expectedRolls({ mode: config.modes[mode], hugeTimes }).reduce((sum, r) => sum + r.prob * r.growth, 0);
  near(meanOf(1), rollOf(3));
  near(meanOf(0, 3), rollOf(3));
  near(meanOf(1, 3), rollOf(9));
});

// ---------------------------------------------------------------------------
// 練習
// ---------------------------------------------------------------------------

// 見込みの秒を、手で写した式で出す（100 に近い人がいる区間は null）
function secsByHand(s, view, key) {
  const roll = rollOf((s.mode === 'easy' ? 3 : 1) * (key === 'abroad' ? 3 : 1));
  return view.train.sections.map(({ runner }, i) => {
    const m = s.members.find((x) => x.id === runner.memberId);
    if (m.rest > 0) return 0;
    const pace = m.grade === 1 && s.train.done === 0 ? READ_TIMES[m.read] : PACE_TIMES[m.pace];
    if (KEYS.some((k) => WEIGHTS[i][k] && m.abilities[k] + 16 * 1.12 * 2.2 * pace + 1 > 100)) return null;
    return SEC_PER_POINT[i] * fitOf(Object.fromEntries(KEYS.map((k) => [k, roll * (TIMES[key][k] || 1) * pace + WAKE])), i);
  });
}

test('練習の見込み：並びは戦力の表の走者。区間ごとの秒が手計算の四捨五入、合計がその和。すすめる3枚の順と理由が、決まりのとおり。選べない行き先には、見込みも順もない', () => {
  const seen = { spins: 0, byHand: 0, weak: 0, fast: 0, swapped: 0, done: 0, blocked: 0, five: 0, two: 0, three: 0 };
  walk('train', 150, (s, action, out, view) => {
    const { sections, done } = view.train;
    const places = view.train.places.filter((p) => !p.blocked);
    assert.deepEqual(sections, Dopa.race.viewStrength(s.members));
    if (done) {
      seen.done += 1;
      assert.deepEqual(view.train.places, []);
      return;
    }
    seen.spins += 1;
    seen.five += places.length === 5;
    for (const p of view.train.places.filter((x) => x.blocked)) {
      seen.blocked += 1;
      assert.deepEqual([p.sec, p.sections, p.order, p.best, p.reason], [null, null, null, false, null]);
    }
    for (const p of places) {
      assert.equal(p.sec, p.sections.reduce((a, b) => a + b, 0));
      assert.ok(p.sections.length === 8 && p.sections.every((x) => Number.isInteger(x) && x >= 0));
      secsByHand(s, view, p.key).forEach((want, i) => {
        if (want === null || Math.abs((want % 1) - 0.5) < 1e-6) return; // ちょうど半分は、小数の誤差で分かれる
        assert.equal(p.sections[i], Math.round(want), `${p.key} ${i + 1}区`);
        seen.byHand += 1;
      });
    }
    // すすめる順：秒の大きい3つ。1つ目と2つ目の差が1割以内なら、いちばん弱い区間の秒が大きいほうが先
    const cards = places.filter((p) => p.order !== null).sort((a, b) => a.order - b.order);
    assert.deepEqual(cards.map((p) => p.order), [1, 2, 3].slice(0, places.length));
    seen[{ 2: 'two', 3: 'three' }[cards.length]] += 1; // 部費が足りない回は、自校と営業の2枚だけ。1枚になることはない
    const top = places.slice().sort((a, b) => b.sec - a.sec).slice(0, 3);
    assert.deepEqual(cards.map((p) => p.sec).sort((a, b) => b - a), top.map((p) => p.sec));
    const gain = Math.max(...sections.filter((x) => x.weak).map((x) => x.gain));
    const weakest = sections.find((x) => x.weak && x.gain === gain);
    const [first, second, third] = cards;
    if (second.sec > first.sec) {
      seen.swapped += 1;
      assert.ok(second.sec - first.sec <= second.sec * 0.1 && first.sections[weakest.no - 1] > second.sections[weakest.no - 1]);
    } else if (weakest && first.sec !== second.sec && first.sec - second.sec <= first.sec * 0.1) {
      assert.ok(first.sections[weakest.no - 1] >= second.sections[weakest.no - 1]);
    }
    if (third) assert.ok(Math.min(first.sec, second.sec) >= third.sec);
    // おすすめと理由
    assert.deepEqual(places.map((p) => p.best), places.map((p) => p.order === 1));
    assert.ok(places.every((p) => (p.reason === null) === !p.best));
    seen[first.reason.key] += 1;
    if (first.reason.key === 'weak') {
      const { no, name, short } = weakest;
      assert.deepEqual(first.reason.section, { no, name, short });
      assert.ok(first.sections[no - 1] > 0 && BOOSTS[first.key].some((k) => WEIGHTS[no - 1][k]), '伸ばす能力が、その区間に効く');
    } else {
      assert.equal(first.reason.key, 'fast');
      assert.equal(first.reason.section, null);
      assert.equal(first.sec, Math.max(...places.map((p) => p.sec)), '本当にいちばん速い');
    }
  });
  assert.ok(seen.spins > 1000 && seen.byHand > 10000 && Object.values(seen).every((n) => n > 50), JSON.stringify(seen));
});

test('練習の結果：回す前の並びの人の、適性の前と後と、速くなった秒。合計は区間の和。見込みは、回す前に見せていた数', () => {
  const seen = { spins: 0, awakened: 0, resting: 0, moved: 0 };
  walk('train', 150, (s, action, out, view) => {
    if (action.type !== 'train') return;
    seen.spins += 1;
    const after = season.view(out.state).train;
    const { last } = after;
    assert.equal(last.expected, view.train.places.find((p) => p.key === action.place).sec);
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
    const { sections, sec, expected, ...rest } = out.state.train.last;
    const brief = season.apply(s, action, { brief: true });
    assert.deepEqual(brief.events, out.events);
    assert.deepEqual(brief.state, { ...out.state, train: { ...out.state.train, last: rest } });
    const view = season.view(brief.state);
    assert.deepEqual([view.train.last.sections, view.train.last.sec, view.train.last.expected], [null, null, null]);
    const full = season.view(out.state);
    assert.deepEqual({ ...view.train.last, sections, sec, expected }, full.train.last);
    assert.deepEqual(view.train.places, full.train.places);
    // 続けて遊べて、次の結果には秒が付く
    const next = step(Dopa, brief.state, season.actions(brief.state)[0]).state;
    if (next.phase === 'train') assert.ok(Number.isInteger(next.train.last.sec));
  });
});

// ---------------------------------------------------------------------------
// 勧誘の案
// ---------------------------------------------------------------------------

const setOf = (picks) => picks.slice().sort().join();
const suits = (c, no) => c.sections.some((x) => x.no === no);
// 企画書3節・backlog「自動プレイの決め方」から書き直した、3つの選び方
function picksByHand({ candidates, weak }, year) {
  const estimate = (c) => c.total + 10 * (5 - year) * READ_TIMES[c.read.key];
  const best = (list, ...keys) => list.slice().sort((a, b) => keys.map((k) => k(b) - k(a)).find((d) => Math.abs(d) > 1e-9) || a.index - b.index);
  const fill = [];
  for (const { no } of weak) if (!fill.some((c) => suits(c, no))) fill.push(...best(candidates.filter((c) => suits(c, no)), estimate).slice(0, 1));
  fill.push(...best(candidates.filter((c) => !fill.includes(c)), estimate).slice(0, 3 - fill.length));
  const indexes = (list) => list.slice(0, 3).map((c) => c.index);
  return { fill: indexes(fill), now: indexes(best(candidates, (c) => c.total)), gamble: indexes(best(candidates, (c) => STAKES[c.read.key], estimate)) };
}

test('勧誘の案：2つか3つで、どの2つも1人以上違う。おすすめは1つで先頭（最後の年は now、ほかは fill）。中身は印・総合・賭けの決め方のまま', () => {
  const seen = { springs: 0, two: 0, three: 0, last: 0, fill: 0, fillNext: 0, unmarked: 0, onTarget: 0 };
  walk('recruit', 400, (s, action, out, { year, recruit }) => {
    seen.springs += 1;
    const { plans, candidates, weak, sections } = recruit;
    const main = year === 4 ? 'now' : 'fill';
    seen.last += year === 4;
    seen[plans.length === 2 ? 'two' : 'three'] += 1;
    assert.ok(plans.length === 2 || plans.length === 3);
    assert.equal(new Set(plans.map((p) => setOf(p.picks))).size, plans.length);
    assert.deepEqual(plans.map((p) => p.best), plans.map((_, i) => i === 0));
    const order = [main, ...['fill', 'now', 'gamble'].filter((k) => k !== main)];
    assert.deepEqual(plans.map((p) => p.key), order.filter((k) => plans.some((p) => p.key === k)));
    assert.equal(plans[0].key, main);

    const want = picksByHand(recruit, year);
    const marked = candidates.some((c) => c.marks.length);
    for (const p of plans) {
      assert.ok(p.picks.length === 3 && new Set(p.picks).size === 3);
      if (p.key !== 'fill') assert.deepEqual([p.picks, p.reason], [want[p.key], { key: p.key, section: null }]);
      assert.ok(season.apply(s, { type: 'recruit', picks: p.picks }).state !== s, 'そのまま操作に渡せる');
    }
    // なくなった案は、先にある案と同じ3人
    const fill = plans.find((p) => p.key === 'fill');
    for (const key of ['now', 'gamble']) if (!plans.some((p) => p.key === key)) assert.ok(plans.some((p) => setOf(p.picks) === setOf(want[key])), key);
    if (!fill) return;
    const { key, section } = fill.reason;
    seen[key] += 1;
    if (marked) assert.deepEqual(fill.picks, want.fill);
    else seen.unmarked += 1;
    // 理由の区間に向く子が入っている。fillNext なら、いちばん弱い区間に向く子は1人もいない。飛ばした区間にも、向く子はいない
    assert.ok(suits(candidates.find((c) => c.index === fill.picks[0]), section.no));
    assert.deepEqual(section, (({ no, name, short }) => ({ no, name, short }))(sections[section.no - 1]));
    assert.equal(key, weak.length === 0 || section.no === weak[0].no ? 'fill' : 'fillNext');
    const nos = weak.map((w) => w.no);
    const line = [...nos, ...sections.filter((x) => !nos.includes(x.no)).sort((a, b) => b.gain - a.gain || a.no - b.no).map((x) => x.no)];
    for (const no of line.slice(0, line.indexOf(section.no))) assert.ok(!candidates.some((c) => suits(c, no)), `${no}区`);
    seen.onTarget += fill.next.length > 0 && fill.next[0].no === section.no;
  });
  assert.ok(seen.springs > 1000 && Object.values(seen).every((n) => n > 50), JSON.stringify(seen));
});

test('案の見込み：来年走る所・最後の総合・当たりとはずれが、手で書き直した式と、全部の春で合う', () => {
  const TIERS = [[0.42, 1.5], [0.24, 3.5], [0.1, 5.5], [0.035, 9], [0.005, 15]]; // 役の確率と、伸びの真ん中
  const MEAN_TIMES = { speed: 3.6 / 3, stamina: 4.2 / 3, mountain: 3.8 / 3, rough: 3.8 / 3, nerve: 1 }; // 自校・クロカン・高所の倍率の平均
  const TYPES = { '2,3,6': ['speed', 28], '2,7': ['speed stamina', 16], 7: ['stamina', 28], 4: ['mountain', 28], '1,5,8': ['rough nerve', 16] };
  // years 年ぶん、1年に3回ずつ回す。100 で止まる。rest 回は休む
  const grow = (abilities, pace, years, rest = 0) => {
    const now = { ...abilities };
    for (let n = rest; n < years * 3; n += 1) {
      for (const k of KEYS) {
        const times = MEAN_TIMES[k] * pace * 1.12;
        const got = TIERS.reduce((sum, [prob, growth]) => sum + prob * Math.min(100 - now[k], growth * times), 0);
        now[k] = Math.min(100, now[k] + got + WAKE);
      }
    }
    return now;
  };
  const show = (v) => Math.floor(v);
  const seen = { plans: 0, spread: 0, last: 0, empty: 0, rested: 0, capped: 0 };
  walk('recruit', 200, (s, action, out, { year, mode, recruit }) => {
    if (mode.key !== 'normal') return;
    const starts = new Map(recruit.candidates.map((c) => {
      const [names, bonus] = TYPES[c.sections.map((x) => x.no).join()];
      const list = names.split(' ');
      return [c.index, Object.fromEntries(KEYS.map((k) => [k, c.total - (bonus * list.length) / 5 + (list.includes(k) ? bonus : 0)]))];
    }));
    const toNext = year === 4 ? 1 : 2;
    const stays = s.members.filter((m) => year === 4 || m.grade < 4).map((m) => ({ id: m.id, abilities: grow(m.abilities, PACE_TIMES[m.pace], toNext, m.rest) }));
    seen.rested += s.members.some((m) => m.rest > 0);
    seen.capped += stays.some((m) => KEYS.some((k) => m.abilities[k] > 99));
    seen.last += year === 4;
    for (const plan of recruit.plans) {
      seen.plans += 1;
      const picked = plan.picks.map((index) => recruit.candidates.find((c) => c.index === index));
      const end = picked.map((c) => grow(starts.get(c.index), READ_TIMES[c.read.key], 5 - year));
      assert.equal(plan.grown.value, show(mean(end.map((abilities) => totalOf({ abilities })))));
      assert.equal(plan.grown.rank, Dopa.util.rankOf(plan.grown.value));

      // 走る所：理由の区間が先で、あとは区間の順。値は、伸ばしたあとの適性
      const nos = plan.next.map((n) => n.no);
      const target = plan.reason.section && nos.includes(plan.reason.section.no) ? plan.reason.section.no : null;
      assert.deepEqual(nos, [...(target ? [target] : []), ...nos.filter((no) => no !== target).sort()]);
      assert.equal(new Set(plan.next.map((n) => n.id)).size, plan.next.length);
      if (year < 4) assert.ok(plan.next.length === 2 || plan.next.length === 3, '9人のうち8人が走るので、必ず2人か3人');
      else seen.empty += plan.next.length === 0;
      const joined = picked.map((c) => ({ id: c.id, abilities: grow(starts.get(c.index), READ_TIMES[c.read.key], toNext) }));
      for (const n of plan.next) assert.ok(joined.some((p) => p.id === n.id) && n.rank === Dopa.util.rankOf(n.value));
      const runners = Dopa.race.viewStrength([...stays, ...joined]).map((x) => x.runner);
      assert.deepEqual(plan.next.slice().sort((a, b) => a.no - b.no), runners.flatMap((r, i) => (joined.some((p) => p.id === r.memberId) ? [{ no: i + 1, id: r.memberId, value: r.value, rank: r.rank }] : [])));

      // 賭け：いちばん大きい1人の、当たりの素質の平均と、残りの平均
      assert.equal(plan.spread !== null, plan.key === 'gamble');
      if (!plan.spread) continue;
      const c = picked.find((x) => x.index === plan.spread.index);
      assert.equal(STAKES[c.read.key], Math.max(...picked.map((x) => STAKES[x.read.key])));
      assert.equal(plan.spread.percent, { promising: 30, upside: 45, gamble: 50 }[c.read.key]);
      assert.ok(plan.spread.hit.value > plan.spread.miss.value);
      const totals = (key) => grow(starts.get(c.index), PACE_TIMES[key], 5 - year);
      const missOf = { gamble: [['lazy', 1]], upside: [['normal', 40 / 55], ['lazy', 15 / 55]], promising: [['early', 1]] }[c.read.key];
      const hitOf = c.read.key === 'promising' ? 'genius' : 'late';
      seen.spread += 1;
      assert.equal(plan.spread.hit.value, show(totalOf({ abilities: totals(hitOf) })));
      assert.equal(plan.spread.miss.value, show(missOf.reduce((sum, [key, share]) => sum + share * totalOf({ abilities: totals(key) }), 0)));
    }
  });
  assert.ok(seen.plans > 1000 && Object.values(seen).every((n) => n > 30), JSON.stringify(seen));
});

test('漏れない：候補の5つの能力と素質だけを替えても（総合の見える数は同じ）、案・おすすめ・見込み・自動プレイのおすすめが1文字も変わらない', () => {
  const paces = Object.keys(PACE_TIMES);
  const seen = { springs: 0, moved: 0 };
  walk('recruit', 120, (s, action, out, view) => {
    seen.springs += 1;
    const want = JSON.stringify(view);
    const change = (edit) => {
      const other = copy(s);
      other.candidates.forEach(edit);
      return other;
    };
    [1, 2, 3, 4].forEach((n) => {
      const other = change((c, i) => {
        const total = Math.floor(Dopa.member.total(c)) + [0.02, 0.35, 0.7, 0.98][(n + i) % 4]; // 見えない小数も替える
        const values = [n, -2 * n, 7, n - 7, 0];
        KEYS.forEach((k, j) => (c.abilities[k] = total + values[(j + i) % 5]));
        c.pace = paces[(paces.indexOf(c.pace) + n) % 5];
      });
      assert.equal(JSON.stringify(season.view(deepFreeze(other))), want);
      assert.deepEqual(Dopa.sim.choose(other, ADVISED), Dopa.sim.choose(s, ADVISED));
    });
    // 見えている総合が替われば、案の見込みも変わる（比べ方に意味がある）
    const strong = change((c) => KEYS.forEach((k) => (c.abilities[k] = Math.min(100, c.abilities[k] + 10))));
    seen.moved += JSON.stringify(season.view(strong).recruit.plans) !== JSON.stringify(view.recruit.plans);
  });
  assert.ok(seen.springs > 300 && seen.moved === seen.springs, JSON.stringify(seen));
});

test('漏れない：入部してから最初の練習まで、新入生の素質を替えても、練習の見込みとおすすめが変わらない。開いたあとは変わる', () => {
  const paces = Object.keys(PACE_TIMES);
  const seen = { closed: 0, opened: 0 };
  walk('train', 60, (s, action, out, view) => {
    const other = copy(s);
    for (const m of other.members) if (m.grade === 1) m.pace = paces[(paces.indexOf(m.pace) + 2) % 5];
    const [a, b] = [view, season.view(other)].map((v) => JSON.stringify([v.train.places, v.train.sections]));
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

test('見込みが当たる（練習）：同じ場面から1200回ずつ回した平均と、合計が ±10% 以内（営業は、四捨五入のぶんも）。区間は ±10% か、四捨五入のぶん（1秒）以内', () => {
  let looked = 0;
  for (const [seed, year, done] of [[1, 1, 0], [3, 2, 0], [5, 3, 1], [8, 4, 2]]) {
    for (const r of trainOdds(Dopa, stateAt(Dopa, seed, year, done), 1200)) {
      const label = `シード${seed} ${r.key} 見込み${r.sec} 実際${r.actual}`;
      // 営業は合計が20秒ほどしかないので、8区間の四捨五入が重なったぶん（2.5秒）まで
      assert.ok(Math.abs(r.sec - r.actual) <= Math.max(r.actual * 0.1, r.key === 'sales' ? 2.5 : 0), label);
      r.sections.forEach((sec, i) => assert.ok(Math.abs(sec - r.actualSections[i]) <= Math.max(1, r.actualSections[i] * 0.1), `${label} ${i + 1}区 ${sec} ${r.actualSections[i]}`));
      looked += 1;
    }
  }
  assert.ok(looked >= 14, `${looked}`); // 払えない行き先は数えない
});

test('見込みが当たる（勧誘）：来年の適性・最後の総合・賭けの当たりとはずれが、320契約の平均と ±10% 以内。当たる割合も、見せた確率のとおり', () => {
  const groups = {};
  const luck = [];
  recruitOdds(Dopa, 1, 320, (row) => {
    for (const name of [row.kind, `${row.kind}${row.year}`]) (groups[name] = groups[name] || []).push(row);
    if (row.percent) luck.push((row.kind === 'hit' ? 100 : 0) - row.percent);
  });
  for (const [name, rows] of Object.entries(groups)) {
    const [expected, actual] = ['expected', 'actual'].map((key) => mean(rows.map((r) => r[key])));
    assert.ok(rows.length > 30 && Math.abs(expected - actual) <= actual * 0.1, `${name} ${rows.length}件 見込み${expected} 実際${actual}`);
  }
  assert.equal(Object.keys(groups).length, 20);
  assert.ok(Math.abs(mean(luck)) < 9, `${mean(luck)}`); // 約460件。標準誤差は 2.3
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
          if (action.type === 'recruit') assert.deepEqual(action.picks, recruit.plans[0].picks);
          if (action.type === 'train') assert.equal(action.place, train.places.find((p) => p.order === 1).key);
          seen[action.type] = (seen[action.type] || 0) + 1;
        },
      });
    }
  }
  assert.ok(seen.recruit > 400 && seen.train > 1200 && seen.swap > 5, JSON.stringify(seen));
  const row = Dopa.sim.career({ seed: 7, mode: 'normal', prestige: 0, ai: { ...ADVISED, call: 'advised' } });
  assert.ok(row.ended);
});

test('段1・段2で保存した途中の契約（201通り）が読めて、案と見込みが出る。読み替えたものは、書き直しても1文字も変わらず、最後まで進める', () => {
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
    const { recruit } = season.view(got.run);
    assert.ok(recruit.plans.length >= 2 && recruit.plans[0].best);
    const end = play(Dopa, got.run, { choose: (_, s) => Dopa.sim.choose(s, ADVISED), until: (s) => i % 10 > 0 && at('qualifier')(s) });
    assert.ok(end.phase === 'contract' || end.train.last.sec >= 0);
  });
  // 練習の途中で版が替わったとき（last に、新しい項目がない）
  const s = stateAt(Dopa, 3, 2, 1);
  for (const key of ['sections', 'sec', 'expected']) delete s.train.last[key];
  const { last, places } = season.view(s).train;
  assert.deepEqual([last.sections, last.sec, last.expected, places.filter((p) => p.best).length], [null, null, null, 1]);
  assert.equal(play(Dopa, s).phase, 'contract');
});
