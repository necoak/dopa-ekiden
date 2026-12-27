'use strict';
// 声の札（T-649）と、区間エントリー・朝のすすめ（T-642）を、約束の文から数え直す（持ち主：qa）。
//
// 期待値は docs/game-design.md 5節「声の札」・docs/backlog.md T-649 の「直しの案」・docs/api.md 11.5節（D-060・D-065・D-066）と、
// 6節の区間・天候・アクシデントの表から、このファイルに書き直した式で作る。src/engine の式は使わない。
// エンジンから借りるのは、遊ぶための入口（engine・sim）と、札を配る入口（race.start・race.deal）、乱数の流れの差し替え口だけ。

const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./entry.js');

const { D, game } = load();
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// ---- 表 ----
// 区間：[係数, 効く能力]
const SECTIONS = [
  [1.0, { nerve: 0.6, speed: 0.4 }], [2.5, { speed: 0.5, stamina: 0.5 }], [1.5, { speed: 0.6, rough: 0.4 }], [4.0, { mountain: 1 }],
  [2.5, { mountain: 0.5, rough: 0.5 }], [1.5, { speed: 0.6, rough: 0.4 }], [2.5, { stamina: 1 }], [2.0, { nerve: 0.5, stamina: 0.5 }],
];
const WEATHERS = ['sunny', 'cold', 'hot', 'rain', 'snow'];
const TIERS = ['brake', 'hold', 'good', 'fast', 'blaze'];
const SEC = [90, 20, 0, -30, -60];
// 札：[key, 出やすさ（1枚の重み）, レア度, 役の倍率（悪い順）]
const CARDS = [
  ['push', 26, 'normal', [8, 0.6, 1, 4, 4]],
  ['calm', 26, 'normal', [0, 0.5, 1, 0.7, 0.7]],
  ['water', 20, 'normal', [0.5, 0.6, 1, 1.2, 1.2]],
  ['cheer', 12, 'rare', [1, 1, 1, 2.5, 2.5]],
  ['front', 10, 'rare', [1, 1, 1, 1.4, 1.4]], // ブレーキと粘りの重みは、先に好走へ移す
  ['secret', 5.3, 'super', [0, 0, 0, 1, 1]],
  ['zone', 0.7, 'dopa', [0, 0, 0, 0, 1]],
];
const KEYS = CARDS.map((c) => c[0]);
const WATER_HOT = [0, 0.6, 1, 1.8, 1.8];
const RARES = ['normal', 'rare', 'super', 'dopa'];
const rareOf = (key) => RARES.indexOf(CARDS.find((c) => c[0] === key)[2]);

// 天候：[混ぜる能力と割合, 役の倍率（悪い順）]
function effect(weather, no) {
  const none = [1, 1, 1, 1, 1];
  if (weather === 'cold') return [null, no === 1 || no === 5 ? [2, 1, 1, 1, 1] : none];
  if (weather === 'hot') return [2, 7, 8].includes(no) ? [['stamina', 0.3], [1.5, 1, 1, 1, 1]] : [null, none];
  if (weather === 'rain') return [['rough', no === 4 || no === 5 ? 0.15 : 0.1], no === 5 ? [2, 1, 1, 1, 1] : none];
  if (weather === 'snow') return [['rough', no === 4 || no === 5 ? 0.35 : 0.2], [1.5, 1, 1, 1.5, 1.5]];
  return [null, none];
}

// 役の確率（悪い順に5つ）
function probs(no, nerve, call, weather) {
  let w = [5 * Math.max(0, 3.5 - (nerve / 100) * 5), 25, 45, 21, 4];
  if (call === 'front') w = [0, 0, w[0] + w[1] + w[2], w[3], w[4]];
  if (call !== null) {
    const times = call === 'water' && weather === 'hot' ? WATER_HOT : CARDS.find((c) => c[0] === call)[3];
    w = w.map((x, i) => x * times[i]);
  }
  w = w.map((x, i) => x * effect(weather, no)[1][i]);
  const total = sum(w);
  return w.map((x) => x / total);
}

const slippery = (weather, no) => weather === 'snow' && (no === 4 || no === 5);
const slipChance = (rough, call) => Math.min(0.6, Math.max(0.02, 0.3 - (rough - 50) * 0.01)) * (call === 'calm' ? 0.5 : 1);
const MEAN_SLIP = 255; // 150〜360 の整数の平均
const fitOf = (a, no) => sum(Object.entries(SECTIONS[no - 1][1]).map(([k, w]) => a[k] * w));
function fitUnder(a, no, weather) {
  const [mix] = effect(weather, no);
  return mix ? fitOf(a, no) * (1 - mix[1]) + a[mix[0]] * mix[1] : fitOf(a, no);
}
const tierMean = (no, nerve, call, weather) => sum(probs(no, nerve, call, weather).map((p, i) => p * SEC[i]));
// 1区間の「平均の秒」（声の分と、転倒の見込みの分）
const meanSec = (no, a, call, weather) => tierMean(no, a.nerve, call, weather) + (slippery(weather, no) ? slipChance(a.rough, call) * MEAN_SLIP : 0);

// 役とアクシデントを合わせた秒の分布 → [[秒, 確率]]（秒の小さい順）
function dist(no, nerve, rough, call, weather) {
  const out = new Map();
  const add = (sec, p) => p > 0 && out.set(sec, (out.get(sec) || 0) + p);
  const chance = slippery(weather, no) ? slipChance(rough, call) : 0;
  probs(no, nerve, call, weather).forEach((p, i) => {
    add(SEC[i], p * (1 - chance));
    if (chance) for (let len = 150; len <= 360; len += 1) add(SEC[i] + len, (p * chance) / 211);
  });
  return [...out].sort((a, b) => a[0] - b[0]);
}
// P(相手の役の秒 < x)、P(相手の役の秒 >= x)。分布は秒の小さい順
function cumulate(list) {
  const secs = list.map((e) => e[0]);
  const acc = [0];
  for (const [, p] of list) acc.push(acc[acc.length - 1] + p);
  return (x) => {
    let lo = 0;
    let hi = secs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (secs[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return acc[lo];
  };
}

// 見込み。mine：うちの見えている強さ。rival：相手の見えている強さ。(自分のタイム − 相手のタイム) = −係数×(強さの差) + 自分の秒 − 相手の秒 + 相手の速さの手
// 得意な天候（T-651。D-068：60秒。ライバルにも20%ずつ）。相手の得意な天候は、平均の秒ではなく
// 「20%の確率で60秒速い」を2通りに分けて足す（api.md 11.6節「作ってみて決まったこと」）。自分の分は分かっているので、そのまま
const LIKE_SEC = 60;
const RIVAL_LIKE_SHARE = (weather) => (weather === 'sunny' ? 0 : 0.2);
const likeSecOf = (view, id, weather) => {
  const { like } = view.members.find((m) => m.id === id);
  return like && like.key === weather ? LIKE_SEC : 0;
};

function makeOdds(no, person, mine, weather, call, ownLike) {
  const coef = SECTIONS[no - 1][0];
  const pace = D.config.race.rivals.paceSec - ownLike;
  const share = RIVAL_LIKE_SHARE(weather);
  const myDist = dist(no, person.nerve, person.rough, call, weather);
  const rivalCdf = (value) => cumulate(dist(no, 50, 50 + 0.5 * (value - 50), null, weather));
  // P(自分 − 相手 <= limit) ＝ 相手の秒 >= base + 自分の秒 − limit
  const atMost = (limit, value, cdf) => sum(myDist.map(([sec, p]) => {
    const base = -coef * (mine - value) + sec + pace - limit - 1e-7;
    return p * ((1 - share) * (1 - cdf(base)) + share * (1 - cdf(base + LIKE_SEC)));
  }));
  return {
    pass: (value, gap) => atMost(-gap, value, rivalCdf(value)), // 同じ秒なら自分が上
    passed: (value, gap) => 1 - atMost(gap, value, rivalCdf(value)),
    top8: (values) => {
      const cdfs = values.map((v) => [v, rivalCdf(v)]);
      return sum(myDist.map(([sec, p]) => {
        let count = [1]; // 自分より速い校の数の分布
        for (const [value, cdf] of cdfs) {
          const base = -coef * (mine - value) + sec + pace - 1e-7; // 相手の秒 − 速さの手 が、自分より小さい
          const faster = (1 - share) * cdf(base) + share * cdf(base + LIKE_SEC);
          const next = new Array(count.length + 1).fill(0);
          count.forEach((q, k) => { next[k] += q * (1 - faster); next[k + 1] += q * faster; });
          count = next;
        }
        return p * sum(count.slice(0, 8));
      }));
    },
  };
}

// ---- 遊んで、本番の場面を集める ----
function forced(key) {
  const one = load();
  const real = one.D.race.drawSky;
  one.D.race.drawSky = (seed, year) => {
    const sky = real(seed, year);
    return { out: { ...sky.out, weather: key }, back: { ...sky.back, weather: key } };
  };
  return one;
}
const LINEUPS = ['fit', 'auto', 'random'];
function eachRace(E, from, n, visit) {
  for (let seed = from; seed < from + n; seed += 1) {
    const ai = { recruit: 'total', place: 'random', menu: 'advised', lineup: LINEUPS[seed % 3], call: ['advised', 'random', 'dealer'][seed % 3], swap: seed % 2 ? 'none' : 'morning' };
    let state = E.game.create({ seed, mode: 'normal' });
    for (;;) {
      const action = E.D.sim.choose(state, ai);
      if (!action) break;
      const out = E.game.apply(state, action);
      assert.ok(!out.events.some((e) => e.type === 'rejected'));
      if (state.phase === 'race' || state.phase === 'entry') visit({ state, action, out, seed });
      state = out.state;
    }
  }
}

// ---- 1. 出やすさ ----
function exactShares() {
  const inHand = Object.fromEntries(KEYS.map((k) => [k, 0]));
  const atLeast = [0, 0, 0, 0];
  const draw = (left, hand, p) => {
    if (hand.length === 3) {
      hand.forEach((c) => (inHand[c[0]] += p));
      const top = Math.max(...hand.map((c) => RARES.indexOf(c[2])));
      for (let r = 0; r <= top; r += 1) atLeast[r] += p;
      return;
    }
    const total = sum(left.map((c) => c[1]));
    for (const c of left) draw(left.filter((x) => x !== c), [...hand, c], (p * c[1]) / total);
  };
  draw(CARDS, [], 1);
  return { inHand, atLeast };
}

test('声の札の出やすさ：5万回配って、札ごとの割合が重みから数えた値と±0.5pt。同じ札は並ばない。レア以上79%・激レア以上22%・ドパ級2.8%', () => {
  const { inHand, atLeast } = exactShares();
  assert.ok(Math.abs(atLeast[1] - 0.79) <= 0.007 && Math.abs(atLeast[2] - 0.22) <= 0.007 && Math.abs(atLeast[3] - 0.028) <= 0.007, `重みから数えた値 ${atLeast}`);
  const members = D.engine.create({ seed: 1, mode: 'normal' }).members;
  const lineup = members.slice(0, 8).map((m) => m.id);
  const base = D.race.start({ seed: 1, year: 1, members, lineup });
  const seen = Object.fromEntries(KEYS.map((k) => [k, 0]));
  const rare = [0, 0, 0, 0];
  const N = 50000;
  for (let i = 0; i < N; i += 1) {
    const { day } = D.race.deal(base, 100000 + i, 1 + (i % 4));
    assert.equal(new Set(day.hand).size, 3, `${day.hand}`);
    day.hand.forEach((k) => (seen[k] += 1));
    const top = Math.max(...day.hand.map(rareOf));
    for (let r = 0; r <= top; r += 1) rare[r] += 1;
  }
  for (const k of KEYS) assert.ok(Math.abs(seen[k] / N - inHand[k]) <= 0.005, `${k}：${seen[k] / N}（重みから ${inHand[k]}）`);
  for (let r = 1; r < 4; r += 1) assert.ok(Math.abs(rare[r] / N - atLeast[r]) <= 0.007, `レア度${r}以上 ${rare[r] / N}（${atLeast[r]}）`);
});

test('引き直し：前と同じ3枚の組にはならない（順を替えただけも含む）。同じシードなら同じ札で、並びを替えても変わらない', () => {
  const members = D.engine.create({ seed: 2, mode: 'normal' }).members;
  const lineup = members.slice(0, 8).map((m) => m.id);
  let redrawn = 0;
  for (let seed = 1; seed <= 4000; seed += 1) {
    let a = D.race.deal(D.race.start({ seed, year: 1, members, lineup }), seed, 1).day;
    let b = D.race.deal(D.race.start({ seed, year: 1, members, lineup: lineup.slice().reverse() }), seed, 1).day;
    assert.deepEqual(a.hand, b.hand);
    for (let k = 0; k < 3; k += 1) {
      const was = a.hand.slice().sort().join();
      a = D.race.deal(a, seed, 1).day;
      b = D.race.deal(b, seed, 1).day;
      assert.notEqual(a.hand.slice().sort().join(), was, `seed ${seed}：${k + 1}回目の引き直しで同じ組`);
      assert.deepEqual(a.hand, b.hand);
      redrawn += 1;
    }
  }
  assert.equal(redrawn, 12000);
});

// ---- 2. 効き方 ----
test('効き方：本番力1〜100 × 天候5つ × 8区間 × 声なしと札7種の役の確率が、表と同じ。3枚とも損をする組は出ない', () => {
  const losing = new Set();
  const own = D.config.race.sections;
  for (let nerve = 1; nerve <= 100; nerve += 1) {
    for (const weather of WEATHERS) {
      for (let no = 1; no <= 8; no += 1) {
        for (const call of [null, ...KEYS]) {
          const got = D.slot.raceProbabilities(nerve, call, D.race.effectOn(own[no - 1], weather).tierTimes, weather);
          probs(no, nerve, call, weather).forEach((p, i) => assert.ok(Math.abs(got[i].prob - p) < 1e-9, `本番力${nerve} ${weather} ${no}区 ${call} ${TIERS[i]}：${got[i].prob}（表から ${p}）`));
        }
        for (const rough of slippery(weather, no) ? [1, 30, 50, 70, 100] : [50]) {
          const plain = meanSec(no, { nerve, rough }, null, weather);
          const bad = KEYS.filter((k) => meanSec(no, { nerve, rough }, k, weather) > plain + 1e-9);
          bad.forEach((k) => losing.add(k));
          assert.ok(bad.length < 3, `本番力${nerve} ${weather} ${no}区 悪路${rough}：損の札が ${bad}`);
        }
      }
    }
  }
  // 企画書5節「損になりうるのは行け！だけ」
  assert.deepEqual([...losing], ['push']);
});

// ---- 3. 見込み・おすすめ・理由・効いた秒 ----
test('本番の場面：3枚と声なしの「抜く・抜かれる・8位以内・転倒」の％、おすすめ、理由、走ったあとの効いた秒が、約束から数え直した値と同じ', () => {
  const odds_ = { n: 0, sunny: 0, max: 0, at: '' };
  const seen = { percents: 0, liked: 0, screens: 0, first: 0, snow: 0, pass: 0, passed: 0, near: 0, reasons: {}, ran: 0, swapped: 0, deal: 0 };
  const check = (E) => ({ state, action, out, seed }) => {
    if (state.phase !== 'race' || state.day.calls.length >= 8) return;
    const v = E.game.view(state).race;
    const i = state.day.calls.length;
    const no = i + 1;
    const weather = state.day.weather[i < 4 ? 'out' : 'back'];
    const who = state.members.find((m) => m.id === state.day.lineup[i]);
    const where = `seed ${seed} ${state.year}年目 ${no}区 ${weather}`;
    assert.deepEqual(v.choices.map((c) => c.call), state.day.hand, where);
    v.choices.forEach((c) => assert.equal(RARES.indexOf(c.rare), rareOf(c.call), where));
    assert.equal(v.dealsMax, 3);
    assert.equal(v.dealsLeft, 3 - sum(state.day.deals), where);
    if (action.type === 'deal') seen.deal += 1;
    if (action.type === 'swap') {
      // 朝の入れ替えをしても、札は替わらない
      assert.deepEqual(out.state.day.hand, state.day.hand, where);
      seen.swapped += 1;
    }
    if (action.type === 'run') {
      const run = E.game.view(out.state).race.runs[i];
      const [luck, length] = state.day.slips[who.id];
      const form = state.day.forms[who.id];
      const timeSec = (call) => {
        let edge = 0;
        const p = probs(no, who.abilities.nerve, call, weather);
        let t = p.findIndex((x) => x > 0 && form < (edge += x));
        if (t < 0) t = 4;
        const fell = slippery(weather, no) && luck < slipChance(who.abilities.rough, call);
        const coef = SECTIONS[i][0];
        const liked = likeSecOf(E.game.view(state), who.id, weather);
        if (liked) seen.liked += 1;
        return Math.round(D.config.race.sections[i].baseSec - coef * (fitUnder(who.abilities, no, weather) - 50) + SEC[t] + (fell ? 150 + Math.floor(length * 211) : 0) - liked);
      };
      assert.equal(run.time, timeSec(action.call), where);
      assert.equal(run.callSec, action.call === null ? null : timeSec(action.call) - timeSec(null), `${where}：効いた秒`);
      seen.ran += 1;
    }
    // ％は、同じ場面を何度も数えないように、区間が進む操作のときだけ
    if (action.type !== 'run' || (seed % 3 !== 0 && weather !== 'snow')) return;
    seen.screens += 1;
    const value = (name) => v.field.rows.find((r) => r.name === name).value;
    const mine = v.field.rows.find((r) => r.isMine).value;
    // ％のずれは数えて、最後にまとめて落とす（おすすめ・理由・効いた秒の確かめが、％の不具合で止まらないように）
    const percent = (got, p, label) => {
      seen.percents += 1;
      const d = Math.abs(got - p * 100);
      if (d <= 0.5 + 1e-6) return;
      odds_.n += 1;
      if (weather === 'sunny') odds_.sunny += 1;
      if (d > odds_.max) Object.assign(odds_, { max: d, at: `${where} ${label}：画面 ${got}、数え直し ${(p * 100).toFixed(1)}` });
    };
    for (const c of [...v.choices, { call: null, ...v.plain }]) {
      const odds = makeOdds(no, who.abilities, mine, weather, c.call, likeSecOf(E.game.view(state), who.id, weather));
      if (i === 0) {
        percent(c.top8, odds.top8(v.field.rows.filter((r) => !r.isMine).map((r) => r.value)), `${c.call} 8位以内`);
        assert.deepEqual([c.pass, c.passed], [null, null]);
        seen.first += 1;
      } else {
        assert.equal(c.top8, null, where);
        if (v.ahead) { percent(c.pass, odds.pass(value(v.ahead.name), v.ahead.gapSec), `${c.call} 抜く`); seen.pass += 1; } else assert.equal(c.pass, null);
        if (v.behind) { percent(c.passed, odds.passed(value(v.behind.name), v.behind.gapSec), `${c.call} 抜かれる`); seen.passed += 1; } else assert.equal(c.passed, null);
      }
      if (slippery(weather, no)) {
        percent(c.slip, slipChance(who.abilities.rough, c.call), `${c.call} 転倒`);
        seen.snow += 1;
      } else assert.equal(c.slip, null, where);
    }
    // おすすめ：抜く − 抜かれる（1区は8位以内）がいちばん大きい札。差が2以内なら平均の秒が速いほう、それも同じなら左
    const score = (c) => (i === 0 ? c.top8 : (c.pass || 0) - (c.passed || 0));
    const top = Math.max(...v.choices.map(score));
    const close = v.choices.filter((c) => top - score(c) <= 2);
    const want = close.reduce((a, b) => (meanSec(no, who.abilities, b.call, weather) < meanSec(no, who.abilities, a.call, weather) - 1e-9 ? b : a));
    assert.deepEqual(v.choices.filter((c) => c.best).map((c) => c.call), [want.call], `${where}：おすすめ`);
    if (close.length > 1 && want !== v.choices.reduce((a, b) => (score(b) > score(a) ? b : a))) seen.near += 1;
    // 理由：おすすめの札だけ。上から見て最初に当てはまるもの。「前を抜く」「守れる」は、その％が3枚の中でもいちばんのときだけ
    v.choices.forEach((c) => assert.equal(c.reason === null, !c.best, where));
    const best = v.choices.find((c) => c.best);
    const forward = i === 0 ? 'top8' : 'pass';
    const chase = best[forward] === null ? 0 : best[forward] - v.plain[forward];
    const guard = best.passed === null ? 0 : v.plain.passed - best.passed;
    // 「いちばん」と言うのは、3枚の中でいちばんで、3枚とも同じではないときだけ（D-069 (6)、H-029）
    const leads = v.choices.every((c) => (c[forward] || 0) <= (best[forward] || 0)) && v.choices.some((c) => (c[forward] || 0) < (best[forward] || 0));
    const holds = v.choices.every((c) => (c.passed || 0) >= (best.passed || 0)) && v.choices.some((c) => (c.passed || 0) > (best.passed || 0));
    const canChase = chase > 0 && leads;
    const canGuard = guard > 0 && holds;
    let key;
    if (rareOf(best.call) >= RARES.indexOf('super')) key = 'sure';
    else if (best.slip !== null && best.slip < v.plain.slip) key = 'slip';
    else if (canChase && (chase >= guard || !canGuard)) key = 'chase';
    else if (canGuard) key = 'guard';
    else key = chase > 0 || guard > 0 ? 'both' : 'even';
    assert.equal(best.reason.key, key, `${where}：理由（抜く ${chase}・守り ${guard}）`);
    seen.reasons[key] = (seen.reasons[key] || 0) + 1;
  };
  eachRace({ D, game }, 500, 90, check({ D, game }));
  const snow = forced('snow');
  eachRace(snow, 900, 12, check(snow));
  const hot = forced('hot');
  eachRace(hot, 950, 12, check(hot));
  assert.ok(seen.screens > 700 && seen.first > 200 && seen.snow > 60 && seen.pass > 2000 && seen.passed > 2000 && seen.near > 20 && seen.ran > 2000 && seen.swapped > 20 && seen.deal > 50 && seen.liked > 100, JSON.stringify(seen));
  for (const key of ['sure', 'slip', 'chase', 'guard', 'both', 'even']) assert.ok(seen.reasons[key] > 0, `理由 ${key} が出ていない ${JSON.stringify(seen.reasons)}`);
  assert.deepStrictEqual(odds_, { n: 0, sunny: 0, max: 0, at: '' }, `％が約束と違う ${odds_.n}/${seen.percents}（晴れ ${odds_.sunny}）`);
});

// ---- 4. 漏れない・ほかの抽選を動かさない ----
test('先の札は view のどこにも出ない：札の流れだけを別のものに替えても、同じ state の view と操作は同じで、違うのは配ったあとの札だけ。札はほかの抽選を動かさない', () => {
  const other = load();
  const real = other.D.rng.stream;
  other.D.rng.stream = (seed, ...labels) => (labels[0] === 'call' ? real(seed, 'qa-other-cards', ...labels) : real(seed, ...labels));
  const strip = (race) => ({ ...race, choices: [], plain: null });
  const noDealt = (events) => events.filter((e) => e.type !== 'dealt');
  const seen = { same: 0, differs: 0, run: 0, deal: 0 };
  eachRace({ D, game }, 1300, 30, ({ state, action, out }) => {
    assert.deepStrictEqual(other.game.view(state), game.view(state));
    assert.deepStrictEqual(other.game.actions(state), game.actions(state));
    seen.same += 1;
    // 次の区間より先の札を持たない
    if (state.phase === 'race') {
      assert.ok(state.day.hand === null || state.day.hand.length === 3);
      assert.equal(Object.keys(state.day).filter((k) => /hand|card/i.test(k)).join(), 'hand');
    }
    if (action.type === 'swap') return;
    const alt = other.game.apply(state, action);
    if (action.type === 'run') {
      const [a, b] = [alt.out || alt, out];
      // 走った結果（タイム・順位）は、札の流れによらない。ランナーの声は、渡した札のまま
      assert.deepStrictEqual(noDealt(a.events), noDealt(b.events));
      const [va, vb] = [other.game.view(a.state), game.view(b.state)];
      assert.deepStrictEqual(strip(va.race), strip(vb.race));
      seen.run += 1;
      if (b.state.day.hand && a.state.day.hand.join() !== b.state.day.hand.join()) seen.differs += 1;
      const dealt = b.events.filter((e) => e.type === 'dealt');
      if (b.state.day.hand) assert.deepStrictEqual(dealt.map((e) => [e.section, e.cards, e.again]), [[b.state.day.calls.length + 1, b.state.day.hand, false]]);
      else assert.equal(dealt.length, 0);
      if (dealt.length) assert.equal(b.events.at(-1).type, 'dealt', 'dealt は run のいちばん最後');
    }
    if (action.type === 'deal') {
      assert.deepStrictEqual(out.events.map((e) => [e.type, e.section, e.again, e.left]), [['dealt', state.day.calls.length + 1, true, 3 - sum(out.state.day.deals)]]);
      assert.deepStrictEqual(strip(game.view(out.state).race).runs, strip(game.view(state).race).runs);
      assert.deepStrictEqual({ ...out.state, day: { ...out.state.day, hand: null, deals: null } }, { ...state, day: { ...state.day, hand: null, deals: null } }, '引き直しで、札と回数のほかは何も変わらない');
      seen.deal += 1;
    }
  });
  assert.ok(seen.same > 500 && seen.run > 400 && seen.differs > 200 && seen.deal > 10, JSON.stringify(seen));
});

// ---- 5. T-642：いちばん速い並びと、朝のすすめ ----
// 区間 nos に、people から重なりなく置くときの、cost の合計の最小
function cheapest(cost) {
  let best = new Map([[0, 0]]);
  for (const row of cost) {
    const next = new Map();
    for (const [mask, total] of best) {
      row.forEach((c, k) => {
        if (mask & (1 << k)) return;
        const m = mask | (1 << k);
        if (!next.has(m) || total + c < next.get(m)) next.set(m, total + c);
      });
    }
    best = next;
  }
  return Math.min(...best.values());
}

test('T-642：区間エントリーの並びは、走れる部員のいちばん速い並び（天候は見ない）。朝のすすめは、区間の期待値が15秒以上よくなる朝だけで、いちばんよくなる組', () => {
  const seen = { entry: 0, hurt: 0, morning: 0, advised: 0, none: 0, reasons: {} };
  const check = (E) => ({ state, seed }) => {
    const v = E.game.view(state);
    if (state.phase === 'entry') {
      const able = state.members.filter((m) => m.rest === 0);
      const sec = (m, i) => -SECTIONS[i][0] * (fitOf(m.abilities, i + 1) - 50);
      const least = cheapest(SECTIONS.map((_, i) => able.map((m) => sec(m, i))));
      assert.equal(new Set(v.entry.best).size, 8);
      const got = sum(v.entry.best.map((id, i) => sec(able.find((m) => m.id === id), i)));
      assert.ok(got - least < 1e-6, `seed ${seed} ${state.year}年目：並び ${got}、最小 ${least}`);
      seen.entry += 1;
      if (able.length < state.members.length) seen.hurt += 1;
      return;
    }
    if (state.phase !== 'race') return;
    const race = v.race;
    if (!race.swap) {
      assert.equal(race.advice, null);
      return;
    }
    seen.morning += 1;
    const weather = state.day.weather[race.swap.leg];
    const person = (id) => state.members.find((m) => m.id === id).abilities;
    const expected = (id, no) => -SECTIONS[no - 1][0] * (fitUnder(person(id), no, weather) - 50) + meanSec(no, person(id), null, weather) - likeSecOf(v, id, weather);
    const pairs = race.swap.sections.flatMap((no) => race.swap.bench.map((id) => ({ no, id, out: state.day.lineup[no - 1], gain: expected(state.day.lineup[no - 1], no) - expected(id, no) })));
    const top = Math.max(...pairs.map((p) => p.gain));
    const where = `seed ${seed} ${state.year}年目 ${state.day.calls.length + 1}区の前（${weather}）`;
    if (top < 15) {
      assert.equal(race.advice, null, `${where}：よくなるのは ${top}秒`);
      seen.none += 1;
      return;
    }
    const a = race.advice;
    assert.ok(a, `${where}：${top}秒よくなるのに、すすめがない`);
    const pick = pairs.find((p) => p.no === a.section && p.id === a.in.id && p.out === a.out.id);
    assert.ok(pick && top - pick.gain < 1e-6, `${where}：すすめがいちばんよい組でない`);
    assert.equal(a.sec, Math.round(top), where);
    if (slippery(weather, a.section)) assert.deepEqual(a.slip, { out: Math.round(slipChance(person(a.out.id).rough, null) * 100), in: Math.round(slipChance(person(a.in.id).rough, null) * 100) }, where);
    else assert.equal(a.slip, null, where);
    // 理由が、数と食い違わない
    assert.ok(['slip', 'weather', 'like', 'fast'].includes(a.reason.key), where);
    if (a.reason.key === 'like') assert.ok(likeSecOf(v, a.in.id, weather) > 0 && likeSecOf(v, a.out.id, weather) === 0, `${where}：理由が like`);
    assert.equal(a.like !== null, likeSecOf(v, a.in.id, weather) > 0, `${where}：すすめの like`);
    if (a.reason.key === 'slip') assert.ok(slippery(weather, a.section) && a.slip.out > a.slip.in, where);
    if (a.reason.key === 'weather') assert.notEqual(effect(weather, a.section)[0], null, where);
    seen.reasons[a.reason.key] = (seen.reasons[a.reason.key] || 0) + 1;
    seen.advised += 1;
  };
  eachRace({ D, game }, 2000, 40, check({ D, game }));
  // すすめは、ふつうの天候ではまれ。雪の日で、並びを おまかせ と でたらめ にした契約を足して見る
  const snow = forced('snow');
  eachRace(snow, 2100, 30, check(snow));
  assert.ok(seen.entry > 150 && seen.hurt > 10 && seen.morning > 200 && seen.advised > 20 && seen.none > 50, JSON.stringify(seen));
});
