'use strict';
// 自動プレイとバランス検証のテスト3本（sim-spec・sim-measure-spec・sim-part-spec）の道具（持ち主：qa）。テストは入っていない。
// 決め方の表・数え方・合否の線の材料を、企画書と backlog と api.md から書く。

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { ROOT } = require('../helpers/engine.js');
const { load } = require('./entry.js');

const { D, game } = load();

// 企画書6節の区間の表：効く能力と係数
const SECTIONS = [
  [{ nerve: 0.6, speed: 0.4 }, 1.0], [{ speed: 0.5, stamina: 0.5 }, 2.5], [{ speed: 0.6, rough: 0.4 }, 1.5], [{ mountain: 1 }, 4.0],
  [{ mountain: 0.5, rough: 0.5 }, 2.5], [{ speed: 0.6, rough: 0.4 }, 1.5], [{ stamina: 1 }, 2.5], [{ nerve: 0.5, stamina: 0.5 }, 2.0],
];
// 決め方のテストの土台。行き先と個人メニューは api.md 11.6節「自動プレイ」
const BASE = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
// 企画書6節の予報の表（型の重みと天候の％）と天候の表（混ぜる能力と割合、役の重みの倍率）
const FORECASTS = [
  [35, { sunny: 70, cold: 20, rain: 10 }], [20, { sunny: 30, cold: 45, snow: 25 }], [18, { sunny: 20, cold: 10, rain: 55, snow: 15 }],
  [12, { sunny: 10, cold: 25, rain: 15, snow: 50 }], [15, { sunny: 35, hot: 60, rain: 5 }],
];
// 1日がその天候になる割合（backlog：晴れ 41%・寒い 21%・雨 16%・雪 14%・暑い 9%）
const SHARES = Object.fromEntries(['sunny', 'cold', 'hot', 'rain', 'snow'].map((k) => [k, FORECASTS.reduce((a, [w, o]) => a + w * (o[k] || 0), 0) / 10000]));
function effectOf(weather, no) {
  if (weather === 'cold') return { times: no === 1 || no === 5 ? { brake: 2 } : {} };
  if (weather === 'hot') return [2, 7, 8].includes(no) ? { mix: ['stamina', 0.3], times: { brake: 1.5 } } : { times: {} };
  if (weather === 'rain') return { mix: ['rough', no === 4 || no === 5 ? 0.15 : 0.1], times: no === 5 ? { brake: 2 } : {} };
  if (weather === 'snow') return { mix: ['rough', no === 4 || no === 5 ? 0.35 : 0.2], times: { brake: 1.5, fast: 1.5, blaze: 1.5 } };
  return { times: {} };
}
// 天候で適性が混ざるぶんの秒（晴れなら0）
function mixSec(no, abilities, weather) {
  const [weights, coef] = SECTIONS[no - 1];
  const fit = sum(Object.entries(weights).map(([k, w]) => abilities[k] * w));
  const { mix } = effectOf(weather, no);
  return mix ? -coef * ((fit * (1 - mix[1]) + abilities[mix[0]] * mix[1]) - fit) : 0;
}
// 5節の役の表と、本番力・声かけ・天候の重み → 役の秒数の平均
function tierSec(no, nerve, call, weather) {
  const { times } = effectOf(weather, no);
  const w = { brake: 5 * Math.max(0, 3.5 - (nerve / 100) * 5), hold: 25, good: 45, fast: 21, blaze: 4 };
  if (call === 'calm') { w.brake = 0; w.fast *= 0.5; w.blaze *= 0.5; }
  for (const [k, t] of Object.entries(times)) w[k] *= t;
  const sec = { brake: 90, hold: 20, good: 0, fast: -30, blaze: -60 };
  return sum(Object.keys(w).map((k) => w[k] * sec[k])) / sum(Object.values(w));
}
const MEAN_SLIP = (150 + 360) / 2; // 6節「アクシデント」の長さの平均
const slipChance = (rough) => Math.min(0.6, Math.max(0.02, 0.3 - (rough - 50) * 0.01));
// 企画書3節の型の表（足す数と向く区間）と、素質の表の倍率
const TYPES = {
  sprint: [['speed'], 28], distance: [['speed', 'stamina'], 16], marathon: [['stamina'], 28], mountain: [['mountain'], 28], rough: [['rough', 'nerve'], 16],
};
const SUITS = { sprint: '236', distance: '27', marathon: '7', mountain: '4', rough: '158' };
const GROWTH_TIMES = { genius: 1.25, early: 0.7, normal: 1, late: 1.8, lazy: 0.4 };
// 素質の倍率。開いていなければ、見立ての確率（％）からの期待値（backlog「自動プレイの決め方（改造）」の pace の行）
const times = (person) => (person.read ? person.read.odds.reduce((a, o) => a + o.percent * GROWTH_TIMES[o.key], 0) / 100 : GROWTH_TIMES[person.pace.key]);
// 見積もり＝総合 ＋ 1年の伸びの目安 10（config.sim）× 残りの年 × 倍率の期待値。
// 残りの年は、この春の新入生が4年の正月になるまで（10年目で契約が終わるなら、そこまで。api.md 11.7節「卒業で頭打ち」）
const yearsOfRookie = (year) => Math.min(4, 10 - year + 1);
const estimate = (year) => (c) => c.total + 10 * yearsOfRookie(year) * times(c);
// scores の順に大きいほうから。最後まで同じなら番号の小さいほう
const topThree = (list, ...scores) =>
  list.slice().sort((a, b) => scores.reduce((d, f) => d || f(b) - f(a), 0) || a.index - b.index).slice(0, 3).map((c) => c.index);
// 補強の印：弱点の順に1つずつ、その印の候補で見積もりがいちばん高い1人（もう取った人が持っていれば次へ）。残りは見積もりの順
function byMark(recruit, year) {
  const order = recruit.candidates.slice().sort((a, b) => estimate(year)(b) - estimate(year)(a) || a.index - b.index);
  const chosen = [];
  for (const w of recruit.weak) {
    const has = (c) => c.marks.some((m) => m.no === w.no);
    if (chosen.some(has) || chosen.length === 3) continue;
    const found = order.find((c) => has(c) && !chosen.includes(c));
    if (found) chosen.push(found);
  }
  for (const c of order) if (chosen.length < 3 && !chosen.includes(c)) chosen.push(c);
  return chosen.map((c) => c.index);
}
const expectedPicks = (recruit, year) => ({
  total: topThree(recruit.candidates, (c) => c.total),
  pace: topThree(recruit.candidates, estimate(year)),
  mark: byMark(recruit, year),
  gamble: topThree(recruit.candidates, (c) => c.read.stake.level, estimate(year)),
  safe: topThree(recruit.candidates, (c) => -c.read.stake.level, estimate(year)),
});
const sorted = (list) => list.slice().sort();
const ABILITY = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// 割り当て問題（ハンガリー法）。cost[区間][部員] の合計の最小。実装の並べ方とは別の解き方
// 値が数でないと下の探索が終わらないので、先に落とす（能力の key が食い違うと NaN になる。T-603 で1回起きた）
function cheapest(cost) {
  assert.ok(cost.every((row) => row.every(Number.isFinite)), '割り当ての値に、数でないものがある');
  const n = cost.length;
  const m = cost[0].length;
  const u = new Array(n + 1).fill(0);
  const v = new Array(m + 1).fill(0);
  const p = new Array(m + 1).fill(0);
  const way = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i += 1) {
    p[0] = i;
    let j0 = 0;
    const low = new Array(m + 1).fill(Infinity);
    const used = new Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j += 1) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < low[j]) [low[j], way[j]] = [cur, j0];
        if (low[j] < delta) [delta, j1] = [low[j], j];
      }
      assert.ok(Number.isFinite(delta), '割り当ての探索が進まない');
      for (let j = 0; j <= m; j += 1) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else low[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      p[j0] = p[way[j0]];
      j0 = way[j0];
    } while (j0);
  }
  let total = 0;
  for (let j = 1; j <= m; j += 1) if (p[j]) total += cost[p[j] - 1][j - 1];
  return total;
}

// 声の札の決め方（docs/api.md 11.5節「声の札」の自動プレイの表）。レア度は低い順
const RARES = ['normal', 'rare', 'super', 'dopa'];
// 'left' はいつも左の札（I8）。札の名前は「手にあれば必ず、なければおすすめ」（I10）。札の名前は企画書6節の7つ
const CARD_AIS = ['push', 'calm', 'water', 'cheer', 'front', 'secret', 'zone'];
const CALL_AIS = ['advised', 'dealer', 'early', 'rarest', 'random', 'left', ...CARD_AIS];

// 実力順位（backlog「段2の不変条件と、自動プレイ」）：天候も役もアクシデントもないときの合計で、16校を並べた順位。
// ライバルには、強さ合わせの手（config.race.rivals.paceSec。全区間がその秒だけ速い。api.md 11.5節）が入る
const BASE_SEC = [3750, 4080, 3690, 4350, 3600, 3780, 4380, 4140];
function powerRank(state) {
  const total = (fits) => sum(fits.map((fit, s) => Math.round(BASE_SEC[s] - SECTIONS[s][1] * (fit - 50))));
  const mine = total(state.day.lineup.map((id, s) => {
    const person = state.members.find((m) => m.id === id);
    return sum(Object.entries(SECTIONS[s][0]).map(([k, w]) => person.abilities[k] * w));
  }));
  return 1 + D.race.drawRivals(state.seed, state.year).filter((r) => total(r.fits) - D.config.race.rivals.paceSec * 8 < mine).length;
}

// 1契約を、イベントだけから数える
function count(seed, mode, prestige, ai) {
  let state = game.create({ seed, mode, carry: { prestige } });
  const row = { win: false, seeded: false, dismissed: false, failedFirst: false, ranks: [], years: [] };
  let spins = { train: 0, qualify: 0, run: 0, exempt: false, failed: false };
  row.income = state.money; // いまの年の春の収入（1年目は 120万円）
  const close = () => row.years.push(spins);
  const sky = {}; // いまの年に発表された天候
  row.races = []; // 正月ごと：{ out, back, rank, power }
  while (state.phase !== 'contract') {
    const out = game.apply(state, D.sim.choose(state, ai));
    assert.notEqual(out.state, state);
    state = out.state;
    if (out.events.some((e) => e.type === 'reelStopped')) spins.train += 1;
    for (const e of out.events) {
      if (e.type === 'sectionRun') spins.run += 1;
      if (e.type === 'qualified') {
        spins.qualify += 1;
        spins.failed = !e.passed;
        if (!e.passed && row.years.length === 0) row.failedFirst = true;
      }
      if (e.type === 'weatherSet') sky[e.leg] = e.weather.key;
      if (e.type === 'raceFinished') {
        row.races.push({ out: sky.out, back: sky.back, rank: e.rank, power: powerRank(state) });
        row.win = row.win || e.rank === 1;
        row.seeded = row.seeded || e.rank <= 8;
        row.ranks.push({ year: row.years.length + 1, rank: e.rank });
      }
      if (e.type === 'yearStarted') {
        row.income = e.income;
        close();
        spins = { train: 0, qualify: 0, run: 0, exempt: e.exempt, failed: false };
      }
      if (e.type === 'contractEnded') {
        row.moneyLeft = state.money;
        row.dismissed = e.ending === 'dismissed';
        close();
      }
    }
  }
  return row;
}

// 勧誘 type の見積もり（backlog「自動プレイの決め方（改造）」）を、このファイルで組み直す。
// 4年目の8区間の適性 × 係数の合計の最大。人が8人に満たなければ、置ける区間だけ。
// 段2：区間ごとの適性を予報の表から出した天候の割合で混ぜ、雪の4・5区の転倒の見込み × 平均の長さも足す（値の向きは「大きいほど速い」）
function bestValue(people) {
  if (!people.length) return 0;
  const cost = SECTIONS.map(([weights, k], s) => people.map((a) => -k * sum(Object.entries(weights).map(([key, w]) => a[key] * w))
    + sum(Object.entries(SHARES).map(([weather, share]) => share * (mixSec(s + 1, a, weather) + (weather === 'snow' && (s === 3 || s === 4) ? slipChance(a.rough) * MEAN_SLIP : 0))))));
  const table = people.length >= SECTIONS.length ? cost : people.map((_, j) => cost.map((row) => row[j]));
  return -cheapest(table);
}
const grownBy = (year, person) => 10 * yearsOfRookie(year) * times(person); // 1年の伸びの目安 10（config.sim）× 残りの年 × 倍率
const grow = (abilities, plus) => Object.fromEntries(ABILITY.map((k) => [k, Math.min(100, Math.max(1, abilities[k] + plus))]));
// 向く区間から型を引いて（型ごとに向く区間の組が違う）、総合から5つの能力を見積もる
function guess(candidate) {
  const nos = candidate.sections.map((s) => s.no).join('');
  const [type] = Object.entries(SUITS).find(([, list]) => list === nos);
  const [high, bonus] = TYPES[type];
  const base = candidate.total - (bonus * high.length) / 5;
  return Object.fromEntries(ABILITY.map((k) => [k, base + (high.includes(k) ? bonus : 0)]));
}
const triples = [];
for (let a = 0; a < 6; a += 1) for (let b = a + 1; b < 6; b += 1) for (let c = b + 1; c < 6; c += 1) triples.push([a, b, c]);

// api.md 11.6節「自動プレイ」の ai.place と ai.menu の表
const PLACE_AIS = ['random', 'home', 'cross', 'altitude', 'abroad', 'use', 'sell', 'sellAlways', 'advised', 'camp'];
const MENU_AIS = ['advised', 'none', 'suit', 'next', 'random'];

// ---- 企画書11節の「組」。おすすめのままの人は、勧誘・個人メニュー・夏の予算・並び・朝の2択・声の札の全部で、おすすめを選ぶ。評判0・通常から ----

const ADVISED = { recruit: 'advised', place: 'advised', menu: 'advised', lineup: 'advised', call: 'advised', swap: 'advised' };
const CHANCE = { recruit: 'random', place: 'random', menu: 'random', lineup: 'advised', call: 'random', swap: 'random' }; // I7：でたらめ（並びはいちばん速いもの）
// I10：いつも営業・いつも賭けの大きい候補・いつも同じ札（出たら必ず）
const FIXED = [['sales', { place: 'sellAlways' }, '営業'], ['gamble', { recruit: 'gamble' }, '賭けの大きい候補'], ['push', { call: 'push' }, '行け！'], ['calm', { call: 'calm' }, '落ち着け'],
  ['water', { call: 'water' }, '給水'], ['cheer', { call: 'cheer' }, '大声援'], ['front', { call: 'front' }, '前に付け'], ['secret', { call: 'secret' }, '秘策'], ['zone', { call: 'zone' }, 'ゾーン']];
const GROUPS_DOC = [
  ['advised', {}], ['chance', CHANCE], ['left', { call: 'left' }], ['plain', { menu: 'none' }], ['silent', { call: 'none', swap: 'none' }], // I13（D-075）
  ...FIXED.map(([key, over]) => [key, over]), ['famed', {}], ['easy', {}],
];

// 1年の表を足した、イベントからの数え（count の結果を、11節の言葉に直す）
function tally(rows) {
  const years = rows.flatMap((r) => r.years.map((y, i) => ({ ...y, year: i + 1, rank: (r.ranks.find((x) => x.year === i + 1) || {}).rank })));
  return { years, served: years.length, wins: years.filter((y) => y.rank === 1).length };
}
const winsOf = (r) => r.ranks.filter((x) => x.rank === 1).length;
const meanOfList = (list) => sum(list) / list.length;
// 同じ契約の年どうしは似るので、標準誤差は契約を単位に出す
const seOfPull = (pull) => Math.sqrt(sum(pull.map((v) => v * v)) / (pull.length - 1) / pull.length);
// 1年あたりの優勝（走れなかった年も数える）
function perYear(rows) {
  const served = sum(rows.map((r) => r.years.length));
  const mean = sum(rows.map(winsOf)) / served;
  return { mean, pull: rows.map((r) => ((winsOf(r) - mean * r.years.length) * rows.length) / served) };
}
// 同じシードどうし（少ないほうの人数にそろえる）の、差と比
const sameSeeds = (a, b) => { const n = Math.min(a.length, b.length); return [perYear(a.slice(0, n)), perYear(b.slice(0, n))]; };
function gapOf(a, b) {
  const [x, y] = sameSeeds(a, b);
  return { gap: x.mean - y.mean, se: seOfPull(x.pull.map((v, i) => v - y.pull[i])), a: x.mean, b: y.mean };
}
function ratioOf(a, b) {
  const [x, y] = sameSeeds(a, b);
  const times = x.mean / y.mean;
  return { times, se: seOfPull(x.pull.map((v, i) => (v - times * y.pull[i]) / y.mean)), a: x.mean, b: y.mean };
}

// 表の「実測」の欄の数を、順に取り出して、別に数えた値と比べる（表示の桁まで）
function sameNumbers(actual, values, where) {
  const shown = actual.match(/[+-]?\d+(\.\d+)?/g) || [];
  assert.equal(shown.length, values.length, `${where}：数の個数「${actual}」と ${JSON.stringify(values)}`);
  shown.forEach((text, i) => {
    const digits = (text.split('.')[1] || '').length;
    assert.ok(Math.abs(Number(text) - values[i]) <= 0.5 * 10 ** -digits + 1e-9, `${where}：${i + 1}つ目の数が ${text}、数え直しは ${values[i]}（${actual}）`);
  });
}

// ---- 合否の線（企画書11節の表） ----

const judgeTool = () => import(pathToFileURL(path.join(ROOT, 'tools', 'sim.mjs')).href);

function docRows() {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'game-design.md'), 'utf8');
  const section = doc.split('## 11. バランス設計')[1].split('\n## ')[0];
  return section.split('\n').filter((l) => /^\| I\d+ \|/.test(l)).map((l) => l.split('|').map((c) => c.trim())).map(([, id, condition, target]) => ({ id, condition, target }));
}

// judge に渡す、手で作った1人（10年）。wins は優勝の数。ranks を渡すと、その順位の年
const person = ({ wins = 0, ranks = null, spins = null, moneyLeft = 0, income = 200 } = {}) => {
  const list = ranks || Array.from({ length: 10 }, (_, i) => (i < wins ? 1 : 12));
  return {
    wins: list.filter((r) => r === 1).length,
    years: list.map((rank, i) => {
      const exempt = i > 0 && rank !== null && list[i - 1] !== null && list[i - 1] <= 8;
      const own = rank === null ? 4 : exempt ? 11 : 12;
      return { year: i + 1, exempt, passed: exempt ? null : rank !== null, ran: rank !== null, rank, spins: spins && spins[i] !== undefined ? spins[i] : own, income };
    }),
    moneyLeft,
    ended: true,
    ending: 'retired',
  };
};
// 全部で total 回の優勝を、n人（10年ずつ）にならして持たせる
const spread = (total, n = 1000, extra = {}) => Array.from({ length: n }, (_, i) => person({ wins: Math.floor(total / n) + (i < total % n ? 1 : 0), ...extra }));
const KEYS = GROUPS_DOC.map(([key]) => key);
// 組ごとの行と、数え上げた値（stats は条件ごとに書き換える）。はじめは、どの条件も線の内側
function material(over = {}) {
  const base = { advised: 1100, chance: 600, left: 900, plain: 800, famed: 1600, easy: 3300 };
  const rows = Object.fromEntries(KEYS.map((key) => [key, over[key] || spread(base[key] === undefined ? 1100 : base[key])]));
  const stat = () => ({
    n: 1000, winRate: 0.5, dismissedRate: 0.1, firstQualifierFailRate: 0.2, meanRankByYear: [8, 7, 6, 5, 5, 5, 5, 5, 5, 5],
    winsByYear: Array.from({ length: 10 }, () => ({ n: 1000, winRate: 0.1 })), unfinished: 0, spinsOk: true,
  });
  const stats = Object.fromEntries(KEYS.map((key) => [key, stat()]));
  return { rows, stats };
}

const judgeWith = async (over, patch) => {
  const { judge } = await judgeTool();
  const { rows, stats } = material(over);
  if (patch) patch(stats, rows);
  return Object.fromEntries(judge(rows, stats).results.map((r) => [r.id, r.ok]));
};

// ---- H-012：AI の抽選は名前に依らない（api.md 9.5節、backlog の T-603 の4） ----

const LOTTERY = { recruit: 'random', place: 'random', menu: 'advised', lineup: 'random', call: 'none' };

module.exports = {
  assert, fs, path, spawnSync, pathToFileURL, ROOT, load, D, game, SECTIONS, BASE, FORECASTS, SHARES, effectOf, mixSec, tierSec, MEAN_SLIP, slipChance, TYPES, SUITS, GROWTH_TIMES, times, yearsOfRookie, estimate, topThree, byMark, expectedPicks, sorted, ABILITY, sum, cheapest, RARES, CARD_AIS, CALL_AIS, BASE_SEC, powerRank, count, bestValue, grownBy, grow, guess, triples, PLACE_AIS, MENU_AIS, ADVISED, CHANCE, FIXED, GROUPS_DOC, tally, winsOf, meanOfList, seOfPull, perYear, sameSeeds, gapOf, ratioOf, sameNumbers, judgeTool, docRows, person, spread, KEYS, material, judgeWith, LOTTERY,
};
