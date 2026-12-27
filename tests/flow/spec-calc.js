'use strict';
// 期待値を、企画書（docs/game-design.md）と約束（docs/api.md 11.5・11.6節）の表から組み直す道具（持ち主：qa）。
// src/engine/ の計算は呼ばない。config も読まない（値を壊したときに、一緒にゆるまないように）。
// 使う側は recruit-grid-spec・like-spec・menu-spec・money-spec・face-spec。

const ABILITIES = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];

// 企画書6節の区間の表（効く能力の重みと、係数）
const SECTIONS = [
  { no: 1, w: { nerve: 0.6, speed: 0.4 }, coef: 1.0 },
  { no: 2, w: { speed: 0.5, stamina: 0.5 }, coef: 2.5 },
  { no: 3, w: { speed: 0.6, rough: 0.4 }, coef: 1.5 },
  { no: 4, w: { mountain: 1 }, coef: 4.0 },
  { no: 5, w: { mountain: 0.5, rough: 0.5 }, coef: 2.5 },
  { no: 6, w: { speed: 0.6, rough: 0.4 }, coef: 1.5 },
  { no: 7, w: { stamina: 1 }, coef: 2.5 },
  { no: 8, w: { nerve: 0.5, stamina: 0.5 }, coef: 2.0 },
];

// 企画書4節の8段階
const RANKS = [[80, 'S'], [70, 'A'], [60, 'B'], [50, 'C'], [40, 'D'], [30, 'E'], [20, 'F'], [0, 'G']];
// 画面に出す整数は切り捨て（api.md 11.6節の例「45 ＋ 16.9 ＝ 61.9 → 61」）
const show = (x) => Math.floor(x + 1e-9);
const rankOf = (x) => RANKS.find(([min]) => show(x) >= min)[1];
const shown = (x) => ({ value: show(x), rank: rankOf(x) });

const total = (abilities) => ABILITIES.reduce((sum, a) => sum + abilities[a], 0) / ABILITIES.length;
const fit = (abilities, section) => Object.entries(section.w).reduce((sum, [a, w]) => sum + abilities[a] * w, 0);
const fits = (abilities) => SECTIONS.map((s) => fit(abilities, s));

// 企画書3節の素質の表・見立ての表・型の表
const PACE_TIMES = { genius: 1.25, early: 0.7, normal: 1, late: 1.8, lazy: 0.4 };
const HIT_PACES = ['genius', 'late']; // 開いたときに「当たり」になる素質（mood: hit）
const READS = {
  finished: { early: 0.9, genius: 0.1 },
  promising: { early: 0.7, genius: 0.3 },
  steady: { normal: 1 },
  upside: { late: 0.45, normal: 0.4, lazy: 0.15 },
  gamble: { late: 0.5, lazy: 0.5 },
};
const TYPES = {
  sprint: { bonus: { speed: 28 }, suits: '2,3,6' },
  distance: { bonus: { speed: 16, stamina: 16 }, suits: '2,7' },
  marathon: { bonus: { stamina: 28 }, suits: '7' },
  mountain: { bonus: { mountain: 28 }, suits: '4' },
  rough: { bonus: { rough: 16, nerve: 16 }, suits: '1,5,8' },
};
const readPaceTimes = (read) => Object.entries(READS[read]).reduce((sum, [p, prob]) => sum + PACE_TIMES[p] * prob, 0);
// その部員の素質の倍率。開いていない新入生は、見立ての期待値
const paceTimesOf = (m, hidden) => (hidden ? readPaceTimes(m.read) : PACE_TIMES[m.pace]);

// 企画書5節の練習の役の表（通常の確率と、伸びの幅）
const REEL = [
  { grow: 0, prob: 0.2 },
  { grow: 1.5, prob: 0.42 },
  { grow: 3.5, prob: 0.24 },
  { grow: 5.5, prob: 0.1 },
  { grow: 9, prob: 0.035, huge: true },
  { grow: 15, prob: 0.005, huge: true },
];
const SPREAD_MEAN = (0.8 + 1.44) / 2; // 部員ごとのぶれ
const AWAKE_MEAN = 0.04 * 8 * (2 / 5); // 覚醒：4% で、5つのうち2つが +8
const CAP = 100;
const YEARS = 10; // 監督は最長10年（企画書7節、D-061）
// 高いほど伸びにくい（企画書5節、D-069）：能力が 80 から上のぶんは、伸びが半分。覚醒の +8 には掛けない
const SLOW_FROM = 80;
const raised = (v, g) => (v >= SLOW_FROM ? v + g / 2 : v + g <= SLOW_FROM ? v + g : SLOW_FROM + (v + g - SLOW_FROM) / 2);
// その人が走れる正月は、今年も入れて、あと何回か（契約の終わりか、卒業の早いほう）
const yearsLeft = (year, grade) => Math.min(YEARS - year + 1, 4 - grade + 1);

// 特大以上の重みを hugeTimes 倍にしたとき（接待は3、海外は3。掛け合わせる）の、1本の役の平均
const hugeProduct = (mode, place) => (mode === 'easy' ? 3 : 1) * PLACES[place].huge;
const weights = (times) => REEL.map((t) => t.prob * (t.huge ? times : 1));
function rollMean(times) {
  const w = weights(times);
  const sum = w.reduce((a, b) => a + b, 0);
  return REEL.reduce((acc, t, i) => acc + t.grow * w[i], 0) / sum;
}
function hugeProb(times) {
  const w = weights(times);
  return REEL.reduce((acc, t, i) => acc + (t.huge ? w[i] : 0), 0) / w.reduce((a, b) => a + b, 0);
}

// 企画書5節「夏の予算」の表（D-069・D-071）
const every = (x) => Object.fromEntries(ABILITIES.map((a) => [a, x]));
const PLACES = {
  home: { cost: 0, income: 0, times: every(1), huge: 1, injury: 1, sponsors: 0 },
  cross: { cost: 100, income: 0, times: { ...every(1), mountain: 1.8, rough: 1.8 }, huge: 1, injury: 1, sponsors: 0 },
  altitude: { cost: 100, income: 0, times: { ...every(1), stamina: 2.2, speed: 1.6 }, huge: 1, injury: 2, sponsors: 0 },
  abroad: { cost: 330, income: 0, times: every(1.6), huge: 3, injury: 1, sponsors: 0 },
  sales: { cost: 0, income: 80, times: every(0.9), huge: 1, injury: 1, sponsors: 1 },
};
const PLACE_ORDER = ['home', 'cross', 'altitude', 'abroad', 'sales'];

// 個人メニューの倍率（api.md 11.6節の表）：効く能力が1つなら 1.8／0.8、2つなら 1.6／0.6。no が null なら全部 1
function menuTimes(no) {
  if (!no) return every(1);
  const effective = Object.keys(SECTIONS[no - 1].w);
  const [hit, rest] = effective.length === 1 ? [1.8, 0.8] : [1.6, 0.6];
  return Object.fromEntries(ABILITIES.map((a) => [a, effective.includes(a) ? hit : rest]));
}

// 1回の練習の期待値で、能力を伸ばす。
// round：行き先の key か、'camp'（まだ行き先を選んでいない夏。合宿2つの倍率の平均で、役は自校と同じ）
function grow(abilities, { round = 'home', mode = 'normal', menu = null, paceTimes = 1 }) {
  const camp = round === 'camp';
  const place = camp ? PLACES.home : PLACES[round];
  const times = camp ? Object.fromEntries(ABILITIES.map((a) => [a, (PLACES.cross.times[a] + PLACES.altitude.times[a]) / 2])) : place.times;
  const w = weights(hugeProduct(mode, camp ? 'home' : round));
  const sum = w.reduce((a, b) => a + b, 0);
  const own = menuTimes(menu);
  // 100 で止めるぶんは、役ごとに引く（出た役ごとに止まるので、「平均を足してから止める」より正しい期待値）
  return Object.fromEntries(
    ABILITIES.map((a) => {
      const room = CAP - abilities[a];
      const gain = REEL.reduce((acc, t, i) => acc + (w[i] / sum) * Math.min(room, raised(abilities[a], t.grow * times[a] * own[a] * SPREAD_MEAN * paceTimes) - abilities[a]), 0);
      return [a, abilities[a] + Math.min(room, gain + AWAKE_MEAN)];
    }),
  );
}

// 何回かの回を続けて。rest が正なら、はじめの回は伸びない（故障中）
function growRounds(abilities, rounds, options, rest = 0) {
  return rounds.reduce((acc, round, i) => (i < rest ? acc : grow(acc, { ...options, round })), abilities);
}

const YEAR = ['home', 'camp', 'home']; // 春・夏・秋

// いちばん速い並び：Σ 係数 × 適性 が最大の置き方。people[i] は8区間の適性。8人に足りない区間は適性0の人が入る。
// → { score, at: [区間ごとの people の番号か null] }
function bestLineup(people) {
  const n = people.length;
  const size = 1 << SECTIONS.length;
  let best = new Float64Array(size).fill(-Infinity);
  best[0] = 0;
  const pick = [];
  for (let p = 0; p < n; p += 1) {
    const next = Float64Array.from(best);
    const chosen = new Int8Array(size).fill(-1);
    for (let mask = 0; mask < size; mask += 1) {
      if (best[mask] === -Infinity) continue;
      for (let s = 0; s < SECTIONS.length; s += 1) {
        if (mask & (1 << s)) continue;
        const to = mask | (1 << s);
        const value = best[mask] + SECTIONS[s].coef * people[p][s];
        if (value > next[to]) {
          next[to] = value;
          chosen[to] = s;
        }
      }
    }
    pick.push(chosen);
    best = next;
  }
  let mask = 0;
  for (let m = 0; m < size; m += 1) if (best[m] > best[mask]) mask = m;
  const at = SECTIONS.map(() => null);
  const score = best[mask];
  for (let p = n - 1; p >= 0; p -= 1) {
    const s = pick[p][mask];
    if (s >= 0) {
      at[s] = p;
      mask ^= 1 << s;
    }
  }
  return { score, at };
}

// 8区間の並び（people の番号か null）の Σ 係数 × 適性
const scoreOf = (people, at) => at.reduce((sum, p, s) => sum + (p === null ? 0 : SECTIONS[s].coef * people[p][s]), 0);

module.exports = {
  ABILITIES, SECTIONS, PACE_TIMES, HIT_PACES, READS, TYPES, PLACES, PLACE_ORDER, YEAR, CAP, YEARS, SLOW_FROM, raised, yearsLeft,
  show, rankOf, shown, total, fit, fits, paceTimesOf, readPaceTimes, rollMean, hugeProb, hugeProduct, menuTimes, grow, growRounds, bestLineup, scoreOf,
};
