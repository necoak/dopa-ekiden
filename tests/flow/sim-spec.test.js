'use strict';
// 自動プレイとバランス検証（持ち主：qa）。企画書11節、docs/backlog.md「自動プレイの決め方」「自動プレイの決め方（改造）」
// 「段2の不変条件と、自動プレイ」、docs/api.md 9.5節・11.2節から書く。
//
// - 決め方：Dopa.sim.choose の操作を、このファイルで決め方の表から書いた選びと1手ずつ突き合わせる
// - 数え方：tools/sim.mjs の I1〜I20 の表の値と合否を、少ない人数でイベントから別に数えて突き合わせる
// - 合否の線：tools/sim.mjs の judge の番号・目標・境目を、企画書11節の表の「目標」の列から読んで確かめる
//   （平均どうしの差で決める I5・I9 は、BigInt の分数で数えた答えと突き合わせる）

const test = require('node:test');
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
// 行き先と個人メニューは api.md 11.6節「自動プレイ」（I1〜I20 は、おすすめのメニュー）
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
const CALL_AIS = ['advised', 'dealer', 'early', 'rarest', 'random'];

test('決め方の表のとおり：勧誘・並べ方（fit は別の解き方の最小と一致）・声の札。60契約', () => {
  const seen = { fit: 0, advised: 0, dealer: 0, early: 0, rarest: 0, random: 0, dealtDealer: 0, dealtEarly: 0, waited: 0, notBest: 0 };
  for (let seed = 1; seed <= 60; seed += 1) {
    const ai = { ...BASE, call: CALL_AIS[seed % CALL_AIS.length] };
    let state = game.create({ seed: 7000 + seed, mode: seed % 4 ? 'normal' : 'easy' });
    while (state.phase !== 'contract') {
      const v = game.view(state);
      const action = D.sim.choose(state, ai);
      if (v.phase === 'recruit') {
        // 勧誘 total：見えている総合の高い順に3人。同じなら番号の小さいほう
        const top = v.recruit.candidates.slice().sort((a, b) => b.total - a.total || a.index - b.index).slice(0, 3);
        assert.deepEqual(action.picks.slice().sort(), top.map((c) => c.index).sort());
        assert.throws(() => D.sim.choose(state, { ...ai, recruit: 'rumor' }), '段1の別名の AI は T-621 で消した');
      }
      if (v.phase === 'entry') {
        const able = v.members.filter((m) => m.canRun);
        const of = (lineup) => sum(lineup.map((id, s) => v.entry.fits[id][s].sec));
        assert.equal(of(action.lineup), cheapest(SECTIONS.map((_, s) => able.map((m) => v.entry.fits[m.id][s].sec))), `seed ${seed}`);
        // 企画書11節の「適性×係数の合計がいちばん大きい」とは、秒の丸め（8区間で最大8秒）の分しか違わない
        const value = (id, s) => {
          const person = state.members.find((m) => m.id === id);
          return sum(Object.entries(SECTIONS[s][0]).map(([k, w]) => person.abilities[k] * w)) * SECTIONS[s][1];
        };
        const best = -cheapest(SECTIONS.map((_, s) => able.map((m) => -value(m.id, s))));
        assert.ok(best - sum(action.lineup.map(value)) <= 8 + 1e-9);
        const total = D.sim.choose(state, { ...ai, lineup: 'total' }).lineup.map((id) => able.find((m) => m.id === id).total);
        assert.deepEqual(total, able.map((m) => m.total).sort((a, b) => b - a).slice(0, 8));
        assert.deepEqual(D.sim.choose(state, { ...ai, lineup: 'auto' }).lineup, v.entry.auto);
        seen.fit += 1;
      }
      if (v.phase === 'race' && !v.race.done) {
        const { next, choices, dealsLeft } = v.race;
        const best = choices.find((c) => c.best).call;
        const hand = choices.map((c) => c.call);
        const rank = (c) => RARES.indexOf(c.rare);
        // 'dealer' は4区から、'early' は1区から、手に激レア以上がなければ引き直す（残りがあるかぎり）
        const redeal = dealsLeft > 0 && (ai.call === 'early' || (ai.call === 'dealer' && next >= 4)) && choices.every((c) => rank(c) < RARES.indexOf('super'));
        const where = `seed ${seed} ${v.year}年目 ${next}区（${ai.call}）`;
        if (redeal) {
          assert.deepEqual(action, { type: 'deal' }, where);
          seen[ai.call === 'dealer' ? 'dealtDealer' : 'dealtEarly'] += 1;
        } else {
          assert.equal(action.type, 'run', where);
          if (ai.call === 'advised' || ai.call === 'dealer' || ai.call === 'early') assert.equal(action.call, best, where);
          if (ai.call === 'rarest') assert.equal(action.call, choices.reduce((a, c) => (rank(c) > rank(a) ? c : a)).call, where); // 同じなら左
          if (ai.call === 'random') {
            assert.ok(hand.includes(action.call), where);
            assert.deepEqual(D.sim.choose(state, ai), action, `${where}：同じ state で違う選び`);
          }
          if (action.call !== best) seen.notBest += 1;
          if (ai.call === 'dealer' && next < 4 && choices.every((c) => rank(c) < RARES.indexOf('super')) && dealsLeft > 0) seen.waited += 1;
          seen[ai.call] += 1;
        }
        assert.deepEqual(D.sim.choose(state, { ...ai, call: 'none' }), { type: 'run', call: null });
        assert.deepEqual(D.sim.choose(state, { ...ai, call: 'advised' }), { type: 'run', call: best }, `${where}：おすすめの人は引き直さない`);
      }
      state = game.apply(state, action).state;
    }
  }
  assert.ok(seen.fit > 80 && CALL_AIS.every((k) => seen[k] > 100) && seen.dealtDealer > 20 && seen.dealtEarly > 20 && seen.waited > 50 && seen.notBest > 50, JSON.stringify(seen));
});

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

test('段2の決め方：並べ方 forecast（予報での秒の期待値が最小）・札 snow（雪の峠で「落ち着け」が手にあれば、それ）・入れ替え morning（1秒以上よくなるいちばんの1つ）。160契約', () => {
  assert.deepEqual(Object.values(SHARES).map((x) => Math.round(x * 100)), [41, 21, 9, 16, 14]);
  const seen = { lineup: 0, differs: 0, snowCalm: 0, snowNone: 0, swap: 0, stay: 0 };
  for (let seed = 1; seed <= 160; seed += 1) {
    // 並べ方を forecast にすると朝の入れ替えはまれなので、半分は おまかせ（天候も秒も見ない）の並びで入れ替えを多く出す
    const ai = { ...BASE, lineup: seed <= 60 ? 'forecast' : 'auto', call: 'snow', swap: 'morning' };
    let state = game.create({ seed: 8100 + seed, mode: 'normal' });
    while (state.phase !== 'contract') {
      const v = game.view(state);
      const action = D.sim.choose(state, ai);
      const person = (id) => Object.fromEntries(v.members.find((m) => m.id === id).abilities.map((a) => [a.key, a.value]));
      if (v.phase === 'entry' && ai.lineup === 'forecast') {
        const able = v.members.filter((m) => m.canRun);
        const expected = (id, s) => {
          const a = person(id);
          const { sec, slip } = v.entry.fits[id][s];
          return sec + sum(v.entry.forecast[s < 4 ? 'out' : 'back'].odds.map((o) => (o.percent / 100) *
            (mixSec(s + 1, a, o.key) + tierSec(s + 1, a.nerve, null, o.key) + (o.key === 'snow' && (s === 3 || s === 4) ? (slip / 100) * MEAN_SLIP : 0))));
        };
        const least = cheapest(SECTIONS.map((_, s) => able.map((m) => expected(m.id, s))));
        const got = sum(action.lineup.map((id, s) => expected(id, s)));
        assert.ok(Math.abs(got - least) < 1e-6, `seed ${seed}：forecast の並び ${got}、最小は ${least}`);
        seen.lineup += 1;
        if (action.lineup.join() !== D.sim.choose(state, { ...ai, lineup: 'fit' }).lineup.join()) seen.differs += 1;
      }
      if (v.phase === 'race' && !v.race.done) {
        const { next, lineup, swap, weather, choices } = v.race;
        const leg = next <= 4 ? 'out' : 'back';
        let want = null;
        if (swap) {
          const value = (id, no) => {
            const f = swap.fits[id].find((x) => x.section === no);
            return f.sec + tierSec(no, person(id).nerve, null, weather[swap.leg].key) + (f.slip === null ? 0 : (f.slip / 100) * MEAN_SLIP);
          };
          let best = 0;
          for (const no of swap.sections) {
            for (const id of swap.bench) {
              const gain = value(lineup[no - 1].memberId, no) - value(id, no);
              if (gain >= 1 && gain > best) [best, want] = [gain, { type: 'swap', section: no, memberId: id }];
            }
          }
        }
        if (want) {
          assert.deepEqual(action, want, `seed ${seed} ${v.year}年目 ${next}区の前の入れ替え`);
          seen.swap += 1;
        } else {
          if (swap) seen.stay += 1;
          let call = choices.find((c) => c.best).call;
          const snowy = weather[leg].key === 'snow' && (next === 4 || next === 5);
          if (snowy) {
            const calm = choices.some((c) => c.call === 'calm');
            if (calm) call = 'calm';
            seen[calm ? 'snowCalm' : 'snowNone'] += 1;
          }
          assert.deepEqual(action, { type: 'run', call }, `seed ${seed} ${v.year}年目 ${next}区`);
        }
      }
      state = game.apply(state, action).state;
    }
  }
  assert.ok(seen.lineup > 80 && seen.differs > 40 && seen.swap > 30 && seen.stay > 50 && seen.snowCalm > 5 && seen.snowNone > 5, JSON.stringify(seen));
});

test('決め方の表のとおり：勧誘 pace・mark・gamble・safe・type。行き先は key を渡すと、払える夏はいつもそれ。40契約', () => {
  const seen = { years: new Set(), differ: 0, typeDiffers: 0, mark: 0, gamble: 0, safe: 0 };
  for (let seed = 1; seed <= 40; seed += 1) {
    let state = game.create({ seed: 9100 + seed, mode: seed % 4 ? 'normal' : 'easy' });
    const fixed = ['home', 'cross', 'altitude', 'abroad'][seed % 4];
    while (state.phase !== 'contract') {
      const v = game.view(state);
      const action = D.sim.choose(state, { ...BASE, recruit: 'type', place: fixed });
      if (v.phase === 'train' && !v.train.done) assert.equal(action.place, v.train.places.some((p) => p.key === fixed) ? fixed : 'home');
      if (v.phase === 'recruit') {
        assert.equal(triples.length, 20);
        const list = v.recruit.candidates;
        const want = expectedPicks(v.recruit, v.year);
        for (const [recruit, picks] of Object.entries(want)) {
          assert.deepEqual(sorted(D.sim.choose(state, { ...BASE, recruit }).picks), sorted(picks), `seed ${seed} ${v.year}年目 ${recruit}`);
        }
        // type：4年目まで残る部員と合わせて、値がいちばん大きい3人の組（20通り）
        const stays = v.members.filter((m) => m.grade + yearsOfRookie(v.year) - 1 <= 4)
          .map((m) => grow(Object.fromEntries(m.abilities.map((a) => [a.key, a.value])), grownBy(v.year, m)));
        const joined = list.map((c) => grow(guess(c), grownBy(v.year, c)));
        const values = triples.map((t) => bestValue([...stays, ...t.map((i) => joined[i])]));
        const mine = bestValue([...stays, ...list.map((c, i) => [c, i]).filter(([c]) => action.picks.includes(c.index)).map(([, i]) => joined[i])]);
        assert.equal(new Set(action.picks).size, 3);
        assert.ok(mine >= Math.max(...values) - 1e-6, `seed ${seed} ${v.year}年目 type：選んだ組 ${mine}、いちばんは ${Math.max(...values)}`);
        seen.years.add(v.year);
        const pace = sorted(want.pace).join();
        if (pace !== sorted(want.total).join()) seen.differ += 1;
        if (sorted(action.picks).join() !== pace) seen.typeDiffers += 1;
        for (const k of ['mark', 'gamble', 'safe']) if (sorted(want[k]).join() !== pace) seen[k] += 1;
      }
      state = game.apply(state, action).state;
    }
  }
  assert.ok(seen.years.size >= 7 && Object.entries(seen).every(([k, n]) => k === 'years' || n > 20), JSON.stringify({ ...seen, years: seen.years.size }));
});

// api.md 11.6節「自動プレイ」の ai.place と ai.menu の表
const PLACE_AIS = ['random', 'home', 'cross', 'altitude', 'abroad', 'use', 'sell', 'sellAlways', 'advised', 'camp'];
const MENU_AIS = ['advised', 'none', 'suit', 'next'];
test('決め方の表のとおり：行き先（ai.place の10通り）と個人メニュー（ai.menu の4通り。いつも12人ぶん、keep は空）。省くか知らない値は例外', () => {
  const seen = {};
  let summers = 0;
  for (let seed = 1; seed <= 120; seed += 1) {
    const way = { place: PLACE_AIS[seed % PLACE_AIS.length], menu: MENU_AIS[seed % MENU_AIS.length] };
    let state = game.create({ seed: 9500 + seed, mode: 'normal' });
    while (state.phase !== 'contract') {
      const v = game.view(state);
      if (v.phase === 'train' && !v.train.done) {
        const money = [state.money, 0, 100, 500][summers % 4];
        const at = { ...state, money };
        const now = game.view(at);
        const open = now.train.places.map((p) => p.key);
        const board = game.trainBoard(at, { menus: {} });
        const where = `seed ${seed} ${v.year}年目 ${v.season} 部費${money}`;
        if (v.season === 'summer') summers += 1;
        for (const place of PLACE_AIS) {
          for (const menu of MENU_AIS) {
            const action = D.sim.choose(at, { ...BASE, place, menu });
            assert.equal(action.type, 'train', where);
            assert.deepEqual(action.keep || [], [], where);
            assert.ok(open.includes(action.place), `${where} ${place}：${action.place}`);
            assert.notStrictEqual(game.apply(at, action).state, at, `${where} ${place} ${menu}`);
            const chosen = game.trainBoard(at, { menus: action.menus });
            const paid = now.train.places.filter((p) => p.key !== 'sales');
            const top = Math.max(...paid.map((p) => p.cost));
            const dearest = chosen.places.filter((p) => paid.some((q) => q.key === p.key && q.cost === top));
            const useOk = () => assert.ok(dearest.some((p) => p.key === action.place && p.sec === Math.max(...dearest.map((q) => q.sec))), `${where} use：${action.place}`);
            if (v.season !== 'summer') assert.equal(action.place, 'home', where);
            else if (place === 'random') assert.notEqual(action.place, 'sales', where);
            else if (['home', 'cross', 'altitude', 'abroad'].includes(place)) assert.equal(action.place, open.includes(place) ? place : 'home', where);
            else if (place === 'use') useOk();
            else if (place === 'sell') (v.year === 1 ? () => assert.equal(action.place, 'sales', where) : useOk)();
            else if (place === 'sellAlways') assert.equal(action.place, 'sales', where);
            else if (place === 'advised') assert.equal(action.place, chosen.places.find((p) => p.best).key, where);
            else {
              const camp = chosen.places.find((p) => p.order !== null && ['cross', 'altitude'].includes(p.key));
              assert.equal(action.place, (camp || chosen.places.find((p) => p.best)).key, `${where} camp`);
            }
            const ids = now.members.map((m) => m.id);
            const suggested = Object.fromEntries(now.train.menus.map((r) => [r.memberId, r.suggested.no]));
            if (menu === 'none') assert.deepEqual(action.menus || {}, {}, where);
            else {
              assert.deepEqual(Object.keys(action.menus).sort(), ids.slice().sort(), `${where} ${menu}：12人ぶん`);
              if (menu === 'advised') assert.deepEqual(action.menus, suggested, where);
              if (menu === 'suit') {
                for (const row of now.train.grid) {
                  const values = row.now.map((c) => c.value);
                  assert.equal(action.menus[row.memberId], values.indexOf(Math.max(...values)) + 1, `${where} suit ${row.memberId}`);
                }
              }
              if (menu === 'next') {
                const stays = now.train.board.members.filter((m) => m.options[0].next);
                const inLineup = stays.filter((m) => action.menus[m.memberId] !== suggested[m.memberId]);
                for (const m of now.members.filter((x) => !stays.some((y) => y.memberId === x.id))) assert.equal(action.menus[m.id], suggested[m.id], `${where} next（4年と最後の年はおすすめ）`);
                if (stays.length) {
                  // 来年の並びに入った人は、1区間に1人。その並びの値の合計は、いちばん大きい
                  const value = (m, i) => SECTIONS[i][1] * m.options[i].next.value;
                  const best = -cheapest(stays.length >= 8 ? SECTIONS.map((_, i) => stays.map((m) => -value(m, i))) : stays.map((m) => SECTIONS.map((_, i) => -value(m, i))));
                  const taken = new Set();
                  let got = 0;
                  // おすすめのままの人は、並びに入っていてもいなくてもよいので、入っている人から数えて、残りの区間を埋められるかを見る
                  for (const m of inLineup) {
                    const no = action.menus[m.memberId];
                    assert.ok(!taken.has(no), `${where} next：${no}区に2人`);
                    taken.add(no);
                    got += value(m, no - 1);
                  }
                  const rest = stays.filter((m) => !inLineup.includes(m) && !taken.has(suggested[m.memberId]));
                  for (const m of rest) {
                    if (taken.has(suggested[m.memberId])) continue;
                    const free = [...Array(8).keys()].filter((i) => !taken.has(i + 1));
                    if (free.includes(suggested[m.memberId] - 1)) {
                      taken.add(suggested[m.memberId]);
                      got += value(m, suggested[m.memberId] - 1);
                    }
                  }
                  assert.ok(got <= best + 1e-6, `${where} next`);
                  assert.ok(best - got <= 1e-6 || inLineup.length < Math.min(8, stays.length), `${where} next：${got} < ${best}`);
                }
              }
            }
            seen[`${place}`] = (seen[place] || 0) + 1;
          }
        }
      }
      const out = game.apply(state, D.sim.choose(state, { ...BASE, ...way }));
      assert.notStrictEqual(out.state, state);
      state = out.state;
    }
    for (const bad of [{ place: undefined }, { place: 'moon' }, { menu: undefined }, { menu: 'best' }]) {
      let s0 = game.create({ seed: 9500 + seed, mode: 'normal' });
      s0 = game.apply(s0, D.sim.choose(s0, BASE)).state;
      // 行き先は春は自校しかないので、どの値でも例外になるのは、知らない値を渡したとき
      assert.throws(() => D.sim.choose(s0, { ...BASE, ...bad }), JSON.stringify(bad));
    }
  }
  assert.ok(summers > 300, String(summers));
});

// 手で作った view（T-611 の5）。choose が決めるのに読むのは view だけなので、view を差し替えた写しに聞く
test('決め方の表のとおり（手で作った view）：見立ての期待値、残りの年、印の順、賭けの同じ大きさ、番号の順', () => {
  const E = load().D;
  const PACE_KEYS = ['genius', 'early', 'normal', 'late', 'lazy'];
  const read = (level, odds) => ({ stake: { level }, odds: Object.entries(odds).map(([key, percent]) => ({ key, percent })) });
  const cand = (index, total, level, odds, marks = []) => ({ index, total, read: read(level, odds), marks: marks.map((no) => ({ no })), pace: { key: PACE_KEYS[(index * 2) % 5] } });
  const ask = (year, candidates, weak = []) => {
    E.season.view = () => ({ phase: 'recruit', year, members: [], recruit: { pick: 3, weak: weak.map((no) => ({ no })), candidates } });
    return (recruit) => sorted(E.sim.choose({ seed: 1 }, { ...BASE, recruit }).picks);
  };
  // 1年目（残り4年）：凡才の総合30は 30＋40＝70。大ばくち（晩成50・サボり50＝1.1倍）の総合22は 22＋44＝66。
  // 早熟90・天才10（0.755倍）の総合39は 39＋30.2＝69.2。伸びしろ（0.81＋0.4＋0.06＝1.27倍）の総合20は 70.8
  const list = () => [
    cand(0, 30, 1, { normal: 100 }),
    cand(1, 22, 3, { late: 50, lazy: 50 }),
    cand(2, 39, 1, { early: 90, genius: 10 }),
    cand(3, 20, 2, { late: 45, normal: 40, lazy: 15 }),
    cand(4, 30, 1, { normal: 100 }),
    cand(5, 10, 2, { early: 70, genius: 30 }),
  ];
  let pick = ask(1, list());
  assert.deepEqual(pick('pace'), [0, 3, 4], '70.8、70、70（同じ見積もりは番号の順）');
  assert.deepEqual(pick('gamble'), [1, 3, 5], '賭けの大きさ 3 → 2 → 2');
  assert.deepEqual(pick('safe'), [0, 2, 4], '小の4人から、見積もりの高い順');
  assert.deepEqual(pick('total'), [0, 2, 4]);
  // 10年目（残り1年）：凡才30→40、大ばくち22→33、早熟39→46.55、伸びしろ20→32.7
  pick = ask(10, list());
  assert.deepEqual(pick('pace'), [0, 2, 4]);
  // 印：弱点 [4, 7]。2番が4区と7区の両方を持つので、7区ぶんは取らずに、残りは見積もりの順
  const marked = (marks) => list().map((c) => ({ ...c, marks: (marks[c.index] || []).map((no) => ({ no })) }));
  assert.deepEqual(ask(1, marked({ 5: [4, 7], 1: [7] }), [4, 7])('mark'), [0, 3, 5]);
  // 4区の印の中では見積もりの高い人、7区は別の人
  assert.deepEqual(ask(1, marked({ 5: [4], 1: [4], 2: [7] }), [4, 7])('mark'), [1, 2, 3]);
  // 4区の印がいないので飛ばし、7区の人を取る
  assert.deepEqual(ask(1, marked({ 5: [7] }), [4, 7])('mark'), [0, 3, 5]);
  assert.deepEqual(ask(1, marked({}), [])('mark'), [0, 3, 4]);
});

test('api.md 9.5節：sim.career の years に、その春に選んだ3人（型・見立て・本当の素質・印）と、弱点・印の数・並びの秒の合計が付く', () => {
  let ran = 0;
  let notRan = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const ai = { ...BASE, recruit: ['total', 'pace', 'type', 'random', 'mark', 'gamble', 'safe'][seed % 7] };
    const row = D.sim.career({ seed, mode: 'normal', prestige: 0, ai });
    let state = game.create({ seed, mode: 'normal', carry: { prestige: 0 } });
    const springs = {};
    const fitSec = {};
    while (state.phase !== 'contract') {
      const action = D.sim.choose(state, ai);
      const v = game.view(state);
      if (action.type === 'recruit') {
        const marked = (c) => c.marks.length > 0;
        springs[v.year] = {
          picked: action.picks.map((index) => {
            const raw = state.candidates.find((c) => c.index === index);
            return { type: raw.type, read: raw.read, pace: raw.pace, marked: marked(v.recruit.candidates.find((c) => c.index === index)) };
          }),
          weak: v.recruit.weak.map((s) => s.no),
          marked: v.recruit.candidates.filter(marked).length,
        };
      }
      const out = game.apply(state, action);
      if (action.type === 'enter') fitSec[v.year] = sum(action.lineup.map((id, i) => v.entry.fits[id][i].sec));
      state = out.state;
    }
    for (const y of row.years) {
      const key = (list) => list.map((x) => `${x.type}/${x.read}/${x.pace}/${x.marked}`).sort();
      assert.deepEqual(key(y.picked), key(springs[y.year].picked), `seed ${seed} ${y.year}年目`);
      assert.deepEqual([y.weak, y.marked], [springs[y.year].weak, springs[y.year].marked], `seed ${seed} ${y.year}年目`);
      assert.equal(y.fitSec, y.ran ? fitSec[y.year] : null, `seed ${seed} ${y.year}年目`);
      if (y.ran) ran += 1;
      else notRan += 1;
    }
  }
  assert.ok(ran > 50 && notRan > 0, `${ran} ${notRan}`);
});

test('api.md 9.5節・11.6節：sim.career の years の行き先・大当たり・収入・残り・社数・個人メニューの秒と、moneyLeft が、同じ操作を自分で回した数と合う', () => {
  let rows = 0;
  let sold = 0;
  let failed = 0;
  for (let seed = 1; seed <= 150; seed += 1) {
    const ai = { ...BASE, place: ['random', 'use', 'sell', 'sellAlways'][seed % 4] };
    const row = D.sim.career({ seed, mode: 'normal', prestige: 0, ai });
    let state = game.create({ seed, mode: 'normal', carry: { prestige: 0 } });
    const years = {};
    let now = { places: [], huge: [], income: state.money };
    let review = null;
    while (state.phase !== 'contract') {
      const action = D.sim.choose(state, ai);
      const before = state;
      const out = game.apply(state, action);
      state = out.state;
      if (action.type === 'train') {
        now.places.push(action.place);
        now.huge.push(out.events.some((e) => e.type === 'reelStopped' && (e.tier === 'huge' || e.tier === 'dopa')));
      }
      if (before.phase === 'review') review = game.view(before).review;
      if (out.events.some((e) => e.type === 'graduated')) {
        // money・sponsors は、その年の成績で動く前
        const ran = before.phase === 'review' ? review.result !== 'failed' : before.phase === 'result';
        const spared = before.phase === 'review' && review.verdict === 'spared';
        years[before.year] = { ...now, money: before.money, sponsors: before.sponsors, menuSec: D.season.menuSec(before), ran, spared, reputation: { before: before.prestige, after: state.prestige } };
        const next = out.events.find((e) => e.type === 'yearStarted');
        now = { places: [], huge: [], income: next ? next.income : null };
      }
    }
    assert.equal(row.moneyLeft, state.money, `seed ${seed} moneyLeft`);
    assert.equal(row.years.length, Object.keys(years).length, `seed ${seed}`);
    for (const y of row.years) {
      const want = years[y.year];
      const where = `seed ${seed} ${y.year}年目`;
      for (const key of ['places', 'huge', 'income', 'money', 'sponsors', 'menuSec']) assert.deepStrictEqual(structuredClone(y[key]), structuredClone(want[key]), `${where} ${key}`);
      // 評判の前と後・評判で続投した年か（api.md 11.7節「自動プレイ」）
      assert.deepStrictEqual([structuredClone(y.prestige), y.spared], [want.reputation, want.spared], `${where} 評判`);
      assert.deepStrictEqual([y.places.length, y.places[0], y.places[2]], [3, 'home', 'home'], `${where}：春と秋は自校`);
      assert.equal(y.menuSec === null, !want.ran, `${where}：走らなかった年は null`);
      rows += 1;
      if (y.places[1] === 'sales') sold += 1;
      if (!want.ran) failed += 1;
    }
  }
  assert.ok(rows > 400 && sold > 50 && failed > 20, `${rows} ${sold} ${failed}`);
});

test('tools/sim.mjs の I1〜I20 の実測と合否が、イベントから別に数えた値と合う（40人、ほかの組は10人）', () => {
  const N = 40; // 10年契約なので、年の数は4年契約の80人と同じくらい
  const FROM = 2000;
  const run = (n, over = {}) => Array.from({ length: n }, (_, i) => count(FROM + i, over.mode || 'normal', over.prestige || 0, { ...BASE, ...over.ai }));
  const fit = run(N);
  const advised = run(N, { ai: { call: 'advised' } });
  const anyCard = run(N, { ai: { call: 'random' } });
  const rarest = run(N, { ai: { call: 'rarest' } });
  const paceAi = run(N, { ai: { recruit: 'pace' } });
  const typeAi = run(N, { ai: { recruit: 'type' } });
  const gambleAi = run(N, { ai: { recruit: 'gamble' } });
  const safeAi = run(N, { ai: { recruit: 'safe' } });
  const markAi = run(N, { ai: { recruit: 'mark' } });
  const ready = run(N, { ai: { lineup: 'forecast', call: 'snow', swap: 'morning' } });
  const random = run(N / 4, { ai: { lineup: 'random' } });
  const famous = run(N / 4, { prestige: 100 });
  const easy = run(N / 4, { mode: 'easy' });
  const [home, cross, altitude, abroad, use, sell, sellAlways] = ['home', 'cross', 'altitude', 'abroad', 'use', 'sell', 'sellAlways'].map((place) => run(N, { ai: { place } }));

  const rate = (rows, key) => rows.filter((r) => r[key]).length / rows.length;
  const noSeed = fit.filter((r) => !r.seeded).length / fit.length; // 1 − 率 にすると、丸めの境で表示がずれる
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  const pt = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}pt`;
  const mean = (list) => sum(list) / list.length;
  const place = (rows, year) => mean(rows.flatMap((r) => r.ranks).filter((x) => !year || x.year === year).map((x) => x.rank));
  // 同じシードどうしの差と、差の平均の標準誤差（不偏分散 ÷ 人数の平方根）
  const paired = (a, b) => {
    const d = a.map((r, i) => Number(r.win) - Number(b[i].win));
    const m = mean(d);
    return { m, se: Math.sqrt(sum(d.map((x) => (x - m) ** 2)) / (d.length - 1) / d.length) };
  };
  const vsAny = paired(advised, anyCard);
  const vsRarest = paired(advised, rarest);
  const paceVsTotal = paired(paceAi, fit);
  const typeVsPace = paired(typeAi, paceAi);
  const gambleVsPace = paired(gambleAi, paceAi);
  const safeVsPace = paired(safeAi, paceAi);
  const gambleVsTotal = paired(gambleAi, fit);
  const markVsPace = paired(markAi, paceAi);
  const diff = ({ m, se }) => `${pt(m)}（±${(se * 100).toFixed(2)}）`;
  const inside = (x, lo, hi) => x >= lo && x <= hi;
  // 年ごとの平均順位（10年目まで。走った人がいない年は、道具では「—」で不合格）
  const byYear = Array.from({ length: 10 }, (_, i) => (fit.some((r) => r.ranks.some((x) => x.year === i + 1)) ? place(fit, i + 1) : null));
  const skill = place(random) - place(fit);
  // I5・I9 の合否は、道具と同じく整数のまま決める（小数を引くと、ちょうどの差が足りなく見えることがある）
  const rankSum = (rows) => [sum(rows.flatMap((r) => r.ranks).map((x) => x.rank)), rows.flatMap((r) => r.ranks).length];
  const [fitRankSum, fitRuns] = rankSum(fit);
  const [anyRankSum, anyRuns] = rankSum(random);
  const skillOk = anyRankSum * fitRuns - fitRankSum * anyRuns >= 3 * fitRuns * anyRuns; // でたらめの平均 − 合う区間の平均 ≧ 3位
  const winners = (rows) => rows.filter((r) => r.win).length;
  const gapOk = 5 * (winners(easy) * fit.length - winners(fit) * easy.length) >= fit.length * easy.length; // 差 ≧ 20pt ＝ 1/5
  const groups = [fit, advised, anyCard, rarest, paceAi, typeAi, gambleAi, safeAi, markAi, ready, random, famous, easy, home, cross, altitude, abroad, use, sell, sellAlways];
  // I18〜I20（backlog「段3の不変条件と、自動プレイ」、企画書11節）
  const vsAlways = [home, cross, altitude, abroad].map((rows) => paired(use, rows));
  const once = paired(sell, use);
  const every = paired(sellAlways, use);
  const left = sum(use.map((r) => r.moneyLeft));
  const lastIncome = sum(use.map((r) => r.income));

  // I15〜I17。雪の大会＝1日でも雪、晴れの大会＝2日とも晴れ。同じ契約の年どうしは似るので、標準誤差は契約を単位に出す
  const snowy = (y) => y.out === 'snow' || y.back === 'snow';
  const sunny = (y) => y.out === 'sunny' && y.back === 'sunny';
  const measure = (rows, test, value) => {
    const per = rows.map((r) => r.races.filter(test).map(value));
    const all = per.flat();
    const m = mean(all);
    return { m, sum: sum(all), n: all.length, pull: per.map((list) => (sum(list) - list.length * m) * (rows.length / all.length)) };
  };
  const seOf = (xs) => Math.sqrt(sum(xs.map((x) => x * x)) / (xs.length - 1) / xs.length);
  const shiftSnow = measure(fit, snowy, (y) => Math.abs(y.rank - y.power));
  const shiftSun = measure(fit, sunny, (y) => Math.abs(y.rank - y.power));
  const rankSnow = measure(fit, snowy, (y) => y.rank);
  const rankSun = measure(fit, sunny, (y) => y.rank);
  const rankReady = measure(ready, snowy, (y) => y.rank);
  const rankAdvised = measure(advised, snowy, (y) => y.rank); // I16 は、どちらも声の札を使う人どうし
  const times = shiftSnow.m / shiftSun.m;
  const timesSe = seOf(shiftSnow.pull.map((v, i) => (v - times * shiftSun.pull[i]) / shiftSun.m));
  const gain = rankAdvised.m - rankReady.m;
  const gainSe = seOf(rankAdvised.pull.map((v, i) => v - rankReady.pull[i]));
  const lean = rankSnow.m - rankSun.m;
  const leanSe = seOf(rankSnow.pull.map((v, i) => v - rankSun.pull[i]));
  assert.ok(shiftSnow.n > 10 && shiftSun.n > 10 && rankReady.n > 10, '雪と晴れの大会がある');
  const years = groups.flat().flatMap((r) => r.years);
  for (const y of years) {
    const total = y.train + y.qualify + y.run;
    assert.equal(total, y.exempt ? 11 : y.failed ? 4 : 12, 'イベントで数えても、1年のスピンは企画書のとおり');
  }

  const want = {
    I1: [pct(rate(fit, 'win')), inside(rate(fit, 'win'), 0.1, 0.2)],
    I2: [pct(noSeed), inside(noSeed, 0.05, 0.2)],
    I3: [pct(rate(fit, 'dismissed')), inside(rate(fit, 'dismissed'), 0.03, 0.1)],
    I4: [pct(rate(fit, 'failedFirst')), inside(rate(fit, 'failedFirst'), 0.15, 0.35)],
    I5: [`${skill.toFixed(2)}位（${place(fit).toFixed(2)} と ${place(random).toFixed(2)}）`, skillOk],
    I6: [byYear.map((x) => (x === null ? '—' : x.toFixed(2))).join(' → '), byYear.every((x, i) => x !== null && (i === 0 || x < byYear[i - 1]))],
    I7: [`でたらめに ${diff(vsAny)} / レア度の高い順に ${diff(vsRarest)}`, Math.max(vsAny.se, vsRarest.se) <= 0.003 && vsAny.m >= 0.01 && vsRarest.m >= 0],
    I8: [pct(rate(famous, 'win')), inside(rate(famous, 'win'), 0.35, 0.55) && rate(famous, 'win') > rate(fit, 'win')],
    I9: [`接待 ${pct(rate(easy, 'win'))} / 差 ${pt(rate(easy, 'win') - rate(fit, 'win'))}`, gapOk],
    I11: [`${diff(paceVsTotal)}（${pct(rate(paceAi, 'win'))} と ${pct(rate(fit, 'win'))}）`, paceVsTotal.se <= 0.003 && paceVsTotal.m >= 0.02],
    I12: [`${diff(typeVsPace)}（${pct(rate(typeAi, 'win'))} と ${pct(rate(paceAi, 'win'))}）`, typeVsPace.se <= 0.003 && typeVsPace.m >= 0.01],
    I13: [
      `見立てに 大きい順 ${diff(gambleVsPace)}・小さい順 ${diff(safeVsPace)} / 総合に 大きい順 ${diff(gambleVsTotal)}`,
      Math.max(gambleVsPace.se, safeVsPace.se, gambleVsTotal.se) <= 0.003 && gambleVsPace.m < 0.01 && safeVsPace.m < 0.01 && gambleVsTotal.m >= 0,
    ],
    I14: [`${diff(markVsPace)}（${pct(rate(markAi, 'win'))} と ${pct(rate(paceAi, 'win'))}）`, markVsPace.se <= 0.003 && markVsPace.m >= 0],
    I15: [`${times.toFixed(2)}倍（±${timesSe.toFixed(3)}）（${shiftSnow.m.toFixed(2)} と ${shiftSun.m.toFixed(2)}）`, timesSe <= 0.03 && times >= 1.4],
    I16: [`${gain.toFixed(2)}位（±${gainSe.toFixed(3)}）（${rankAdvised.m.toFixed(2)} と ${rankReady.m.toFixed(2)}）`, gainSe <= 0.06 && gain >= 0.5],
    I17: [`${lean >= 0 ? '+' : ''}${lean.toFixed(2)}位（±${leanSe.toFixed(3)}）（${rankSnow.m.toFixed(2)} と ${rankSun.m.toFixed(2)}）`, leanSe <= 0.06 && Math.abs(lean) <= 1],
    I18: [['自校', 'クロカン', '高所', '海外'].map((label, i) => `${label}に ${diff(vsAlways[i])}`).join('・'), Math.max(...vsAlways.map((d) => d.se)) <= 0.003 && vsAlways.every((d) => d.m >= 0.01)],
    I19: [`1年目だけ ${diff(once)} / 毎年 ${diff(every)}`, Math.max(once.se, every.se) <= 0.003 && once.m >= 0 && every.m < 0],
    I20: [`${(left / lastIncome).toFixed(2)}（${(left / use.length).toFixed(1)}万円 ÷ ${(lastIncome / use.length).toFixed(1)}万円）`, left * 2 <= lastIncome],
  };

  const out = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), '--n', String(N), '--seed-from', String(FROM), '--workers', '2'], { encoding: 'utf8' }).stdout;
  const table = new Map(out.split('\n').filter((l) => /^\| I\d/.test(l)).map((l) => l.split('|').map((c) => c.trim())).map((c) => [c[1], c]));
  assert.deepEqual([...table.keys()], Array.from({ length: 20 }, (_, i) => `I${i + 1}`));
  assert.match(out, new RegExp(`結果: ${[...Object.values(want).map(([, ok]) => ok), true].filter(Boolean).length}/20 合格\n$`));
  // 参考の表（合否にしない）：天候ごと、アクシデント、繰り上げ、雪に会った契約、悪路型の近道、いつも同じ方針
  for (const text of ['参考：天候ごとの正月', '自校の事故', 'ライバルの事故', '上位3校のどれかに', '繰り上げ', '雪に会った契約', 'いつも悪路型 − 見立てと年', '参考：行き先ごとの回数の割合', '参考：年ごとの、春の収入・年の終わりの残り', '参考：行き先を替えたときの I1〜I4', '参考：1年あたりの優勝の割合']) {
    assert.ok(out.includes(text), `参考の表に「${text}」がない`);
  }
  for (const [id, [actual, ok]] of Object.entries(want)) {
    assert.equal(table.get(id)[4], actual, `${id} の実測`);
    assert.equal(table.get(id)[5], ok ? '合格' : '不合格', `${id} の合否`);
  }
  assert.equal(table.get('I10')[4], '未完 0人 / 予選会あり 12、免除 11、予選落ち 4');
  assert.equal(table.get('I10')[5], '合格');
});

// ---- 合否の線（企画書11節の表） ----

const judgeTool = () => import(pathToFileURL(path.join(ROOT, 'tools', 'sim.mjs')).href);

function docRows() {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'game-design.md'), 'utf8');
  const section = doc.split('## 11. バランス設計')[1].split('\n## ')[0];
  return section.split('\n').filter((l) => /^\| I\d+ \|/.test(l)).map((l) => l.split('|').map((c) => c.trim())).map(([, id, condition, target]) => ({ id, condition, target }));
}

// judge に渡す、手で作った1人。ranks は年ごとの順位（null は予選落ちの年）
const person = ({ wins = 0, ranks = [7, 6, 5, 4], spins = null, moneyLeft = 0 } = {}) => ({
  wins,
  years: ranks.map((rank, i) => {
    const exempt = i > 0 && rank !== null && ranks[i - 1] !== null && ranks[i - 1] <= 8;
    const own = rank === null ? 4 : exempt ? 11 : 12;
    return { year: i + 1, exempt, passed: exempt ? null : rank !== null, ran: rank !== null, rank, spins: spins && spins[i] !== undefined ? spins[i] : own, income: 200 };
  }),
  moneyLeft,
});
// 組ごとの行と、数え上げた値。stats は条件ごとに書き換えて使う
function material(over = {}) {
  const full = () => Array.from({ length: 10000 }, () => person());
  const rows = {
    fit: over.fit || full(), advised: over.advised || over.fit || full(), anyCard: over.anyCard || over.fit || full(), rarest: over.rarest || over.fit || full(), pace: over.pace || full(), type: over.type || full(),
    gamble: over.gamble || over.pace || full(), safe: over.safe || over.pace || full(), mark: over.mark || over.pace || full(),
    ready: over.ready || over.fit || full(), rough: over.rough || over.pace || full(),
    random: over.random || [person({ ranks: [null, 9, 7, 6] })], prestige: over.prestige || [person()], easy: over.easy || [person()],
    ...Object.fromEntries(['home', 'cross', 'altitude', 'abroad', 'use', 'sell', 'sellAlways'].map((key) => [key, over[key] || full()])),
  };
  const base = { winRate: 0.15, noSeedRate: 0.1, dismissedRate: 0.05, firstQualifierFailRate: 0.25, meanRank: 6, meanRankByYear: [7, 6, 5, 4], unfinished: 0, spinsOk: true };
  const stats = Object.fromEntries(Object.keys(rows).map((key) => [key, { ...base }]));
  stats.prestige.winRate = 0.45;
  return { rows, stats };
}

test('I1〜I20 の番号と目標の文字は、企画書11節の表と同じ', async () => {
  const { judge } = await judgeTool();
  const { rows, stats } = material();
  const got = judge(rows, stats).results;
  const want = docRows();
  assert.deepEqual(want.map((r) => r.id), Array.from({ length: 20 }, (_, i) => `I${i + 1}`));
  assert.deepEqual(got.map((r) => r.id), want.map((r) => r.id));
  // I7 は、声の札で言葉が替わった（docs/backlog.md「足す不変条件と、直す不変条件」）。企画書11節の表は、まだ前の言葉（PO が T-645 の前に直す）
  for (let i = 0; i < 9; i += 1) assert.equal(got[i].target, i === 6 ? 'でたらめに 1pt以上、レア度の高い順に 0pt以上' : want[i].target, got[i].id);
  // I10 は、表の目標が「ちょうど」で、数は条件の文にある
  assert.equal(want[9].target, 'ちょうど');
  const [, a, b, c] = want[9].condition.match(/予選会ありで(\d+)回・なしで(\d+)回（予選落ちの年は(\d+)回）/);
  assert.equal(got[9].target, `${a}・${b}・${c} ちょうど`);
  // I11・I12：表は「+2pt以上」「+1pt以上」、道具の目標の欄は「+」なし。数と言い方が同じことを見る
  for (const i of [10, 11]) assert.equal(`+${got[i].target}`, want[i].target, got[i].id);
  // I13：表の目標は「3つとも」で、数は条件の文にある。I14 は同じ文字
  assert.equal(want[12].target, '3つとも');
  assert.match(want[12].condition, /1pt以上は上回らない。賭けの大きい順は、総合の高い順に負けない/);
  assert.equal(got[12].target, '見立てに +1pt未満、総合に 0pt以上');
  for (let i = 13; i < 17; i += 1) assert.equal(got[i].target, want[i].target, got[i].id);
  // I18・I19 は「+」と区切りの書き方だけが違う。I20 は、表では「最後の年の収入の」が前に付く
  assert.equal(got[17].target, want[17].target.replace('+', ''));
  assert.equal(got[18].target, want[18].target.replace('／', ' / '));
  assert.equal(want[19].target, `最後の年の収入の${got[19].target}`);
});

test('I15〜I17：1.4倍・0.5位・±1.0位ちょうどは合格、足りなければ不合格。標準誤差が 0.03倍・0.06位を超えたら不合格。どちらかの大会が0件なら不合格', async () => {
  const { judge } = await judgeTool();
  // 1契約＝雪の大会1つと晴れの大会1つ。ranks と実力順位（power）を、契約ごとに指定する
  const year = (weather, rank, power) => ({ year: 1, exempt: false, passed: true, ran: true, rank, spins: 12, weather, power });
  const contract = ({ snowRank = 12, snowPower = 5, sunRank = 11, sunPower = 6, snowDay = 'back' }) => ({
    wins: 0,
    years: [
      year(snowDay === 'out' ? { out: 'snow', back: 'rain' } : { out: 'sunny', back: 'snow' }, snowRank, snowPower),
      year({ out: 'sunny', back: 'sunny' }, sunRank, sunPower),
      year({ out: 'sunny', back: 'cold' }, 1, 16), // 雪でも晴れの大会でもない正月は、どちらにも数えない
    ],
  });
  const make = (n, f) => Array.from({ length: n }, (_, i) => contract(f(i)));
  const judged = (fit, ready) => {
    const { rows, stats } = material({ fit, pace: fit, type: fit, ready });
    return Object.fromEntries(judge(rows, stats).results.slice(14, 17).map((r) => [r.id, r.ok]));
  };
  // I15：雪のずれ 7、晴れのずれ 5 → ちょうど 1.4倍
  const fit = make(100, () => ({}));
  const ready = (rank, odd = 0) => make(100, (i) => ({ snowRank: i < odd ? rank - 1 : rank }));
  assert.equal(judged(fit, ready(11)).I15, true, 'ちょうど 1.4倍');
  assert.equal(judged(make(100, (i) => ({ snowRank: i === 0 ? 11 : 12, snowDay: 'out' })), ready(11)).I15, false, '1.398倍');
  // I16：雪に備える組の雪の大会が、ちょうど 0.5位よい
  assert.equal(judged(fit, ready(12, 50)).I16, true, 'ちょうど 0.5位');
  assert.equal(judged(fit, ready(12, 49)).I16, false, '0.49位');
  assert.equal(judged(fit, ready(13)).I16, false, '備えると悪くなる');
  // I16 の相手は、おすすめの札の人（fit ではない）
  const usesCards = material({ fit, pace: fit, type: fit, advised: make(100, () => ({ snowRank: 13 })), ready: ready(12) });
  assert.equal(judge(usesCards.rows, usesCards.stats).results[15].ok, true, 'おすすめの札の人より 1位よい');
  // I17：雪の大会 12位、晴れの大会 11位 → ちょうど +1.0位。−1.0位も合格
  assert.equal(judged(fit, ready(11)).I17, true, '+1.0位');
  assert.equal(judged(make(100, (i) => ({ sunRank: i === 0 ? 10 : 11 })), ready(11)).I17, false, '+1.01位');
  assert.equal(judged(make(100, () => ({ sunRank: 13 })), ready(11)).I17, true, '−1.0位');
  assert.equal(judged(make(100, (i) => ({ sunRank: i === 0 ? 14 : 13 })), ready(11)).I17, false, '−1.01位');
  // 標準誤差：平均は線の内側でも、ばらつきが大きくて人が少なければ不合格
  const wild = make(10, (i) => ({ snowRank: i % 2 ? 16 : 8, sunRank: 11, snowPower: 1, sunPower: 9 }));
  const far = make(10, () => ({ snowRank: 8, snowPower: 1 }));
  assert.deepEqual(judged(wild, far), { I15: false, I16: false, I17: false });
  // 雪の大会も晴れの大会も0件
  const none = [person()];
  assert.deepEqual(judged(none, none), { I15: false, I16: false, I17: false });
});

test('I13・I14：賭けの大きい順・小さい順は +1pt ちょうどで不合格、大きい順は総合と同じまで合格。印は見立てと同じまで合格', async () => {
  const { judge } = await judgeTool();
  const winners = (n, size = 10000) => Array.from({ length: size }, (_, i) => person({ wins: i < n ? 1 : 0 }));
  const judged = ({ total = 1000, pace = 1200, gamble = 1200, safe = 1200, mark = 1200, size = 10000 }) => {
    const { rows, stats } = material({
      fit: winners(total, size),
      pace: winners(pace, size), type: winners(pace, size), gamble: winners(gamble, size), safe: winners(safe, size), mark: winners(mark, size),
    });
    return Object.fromEntries(judge(rows, stats).results.map((r) => [r.id, r.ok]));
  };
  for (const [over, i13, i14] of [
    [{}, true, true],
    [{ gamble: 1299 }, true, true], // 見立てに +0.99pt
    [{ gamble: 1300 }, false, true], // 見立てに +1pt ちょうど
    [{ safe: 1299 }, true, true],
    [{ safe: 1300 }, false, true],
    [{ safe: 500 }, true, true], // 小さい順は、いくら弱くてもよい
    [{ gamble: 1000 }, true, true], // 総合と同じ
    [{ gamble: 999 }, false, true], // 総合に負ける
    [{ mark: 1199 }, true, false], // 印に従うと負ける
    [{ mark: 1400 }, true, true],
  ]) {
    const got = judged(over);
    assert.deepEqual([got.I13, got.I14], [i13, i14], JSON.stringify(over));
  }
  // 人が少なくて標準誤差が 0.3pt を超える差があれば、不合格
  for (const over of [{ gamble: 11 }, { safe: 9 }]) assert.equal(judged({ total: 10, pace: 12, gamble: 12, safe: 12, mark: 12, size: 100, ...over }).I13, false, JSON.stringify(over));
  assert.equal(judged({ total: 10, pace: 12, gamble: 12, safe: 12, mark: 40, size: 100 }).I14, false, '差は大きいが、人が少ない');
});

test('I11・I12：差がちょうど 2pt・1pt は合格、足りなければ不合格。差が足りても標準誤差が 0.3pt を超えたら不合格', async () => {
  const { judge } = await judgeTool();
  const winners = (n, size = 10000) => Array.from({ length: size }, (_, i) => person({ wins: i < n ? 1 : 0 }));
  for (const [id, total, pace, type, size, ok] of [
    ['I11', 1000, 1200, 1200, 10000, true], // ちょうど 2pt
    ['I11', 1000, 1199, 1199, 10000, false],
    ['I11', 10, 40, 40, 100, false], // 差は大きいが、人が少ない
    ['I12', 1000, 1200, 1300, 10000, true], // ちょうど 1pt
    ['I12', 1000, 1200, 1299, 10000, false],
    ['I12', 1000, 1200, 1100, 10000, false], // 逆向き
    ['I12', 10, 20, 40, 100, false],
  ]) {
    const { rows, stats } = material({ fit: winners(total, size), pace: winners(pace, size), type: winners(type, size) });
    assert.equal(judge(rows, stats).results.find((r) => r.id === id).ok, ok, `${id}：${total}・${pace}・${type} / ${size}`);
  }
});

test('I1〜I4・I8：企画書の幅の両端は合格、外は不合格。I8 は名門度0 より高いことも要る', async () => {
  const { judge } = await judgeTool();
  const keys = { I1: ['fit', 'winRate'], I2: ['fit', 'noSeedRate'], I3: ['fit', 'dismissedRate'], I4: ['fit', 'firstQualifierFailRate'], I8: ['prestige', 'winRate'] };
  for (const { id, target } of docRows().filter((r) => keys[r.id])) {
    const [, lo, hi] = target.match(/^(\d+)〜(\d+)%$/).map(Number);
    const [group, key] = keys[id];
    for (const [value, ok] of [[lo / 100, true], [hi / 100, true], [lo / 100 - 0.0001, false], [hi / 100 + 0.0001, false]]) {
      const { rows, stats } = material();
      stats[group][key] = value;
      assert.equal(judge(rows, stats).results.find((r) => r.id === id).ok, ok, `${id} = ${value}`);
    }
  }
  const { rows, stats } = material();
  stats.fit.winRate = stats.prestige.winRate;
  assert.equal(judge(rows, stats).results[7].ok, false, '名門度0 と同じ優勝率');
});

test('I6 は毎年よくなるときだけ。I7 はでたらめに 1pt以上・レア度の高い順に 0pt以上で、標準誤差が 0.3pt 以下のときだけ', async () => {
  const { judge } = await judgeTool();
  for (const [byYear, ok] of [[[7, 6, 5, 4], true], [[7, 6, 6, 4], false], [[7, 6, 5, 5.01], false], [[7, 6, 5, null], false]]) {
    const { rows, stats } = material();
    stats.fit.meanRankByYear = byYear;
    assert.equal(judge(rows, stats).results[5].ok, ok, JSON.stringify(byYear));
  }
  const winners = (n, size = 10000) => Array.from({ length: size }, (_, i) => person({ wins: i < n ? 1 : 0 }));
  for (const [advised, anyCard, rarest, size, ok] of [
    [1100, 1000, 1100, 10000, true], // でたらめに ちょうど 1pt、レア度の高い順に ちょうど 0pt
    [1099, 1000, 1000, 10000, false], // でたらめに 0.99pt
    [1100, 1000, 1101, 10000, false], // レア度の高い順に −0.01pt
    [30, 10, 30, 100, false], // 差は大きいが、人が少なくて標準誤差が足りない
    [112, 100, 112, 1000, false], // 差は 1.2pt でも、標準誤差が 0.34pt
  ]) {
    const same = winners(rarest, size); // I11〜I14 の組も、同じ人数でそろえる
    const { rows, stats } = material({ advised: winners(advised, size), anyCard: winners(anyCard, size), rarest: winners(rarest, size), fit: same, pace: same, type: same });
    assert.equal(judge(rows, stats).results[6].ok, ok, `${advised}・${anyCard}・${rarest} / ${size}`);
  }
});

test('I5・I9：差がちょうどでも、わずかに足りなくても、分数で数えた答えと同じ合否になる（2千組）', async () => {
  const { judge } = await judgeTool();
  const rng = D.rng.stream(1, 'qa-judge');
  const seen = { I5: [0, 0, 0], I9: [0, 0, 0] }; // 合格・不合格・ちょうど
  for (let t = 0; t < 2000; t += 1) {
    const size = () => 1 + Math.floor(rng.next() * 40); // 1人ずれが 1pt より小さい人数も入る
    const fit = Array.from({ length: size() }, () => person({ wins: rng.next() < 0.3 ? 1 : 0, ranks: [1 + Math.floor(rng.next() * 9), rng.next() < 0.2 ? null : 1 + Math.floor(rng.next() * 9)] }));
    const places = fit.flatMap((r) => r.years).filter((y) => y.ran).map((y) => y.rank);
    const wins = fit.filter((r) => r.wins > 0).length;
    // でたらめ：合う区間の順位を何回か写して3位ずつ下げ、ときどき1つだけ 1 ずらす（ちょうどの境を作る）
    const copies = 1 + Math.floor(rng.next() * 4);
    const moved = places.flatMap((r) => Array(copies).fill(r + 3));
    const nudge = Math.floor(rng.next() * 3) - 1;
    moved[0] += nudge;
    const random = moved.map((r) => person({ ranks: [r] }));
    // 接待：合う区間の優勝率 ＋ 20pt を、5倍の人数で作り、ときどき1人ずらす
    const n = fit.length * 5;
    const easyWins = Math.max(0, Math.min(n, wins * 5 + fit.length + Math.floor(rng.next() * 3) - 1));
    const easy = Array.from({ length: n }, (_, i) => person({ wins: i < easyWins ? 1 : 0 }));
    const { rows, stats } = material({ fit, pace: fit, type: fit, random, easy });
    const got = judge(rows, stats).results;

    const big = (list) => list.reduce((a, b) => a + BigInt(b), 0n);
    const d5 = big(moved) * BigInt(places.length) - big(places) * BigInt(moved.length) - 3n * BigInt(places.length) * BigInt(moved.length);
    const d9 = 5n * (BigInt(easyWins) * BigInt(fit.length) - BigInt(wins) * BigInt(n)) - BigInt(n) * BigInt(fit.length);
    for (const [id, i, d] of [['I5', 4, d5], ['I9', 8, d9]]) {
      assert.equal(got[i].ok, d >= 0n, `${id} ${t}：${got[i].actual}`);
      seen[id][d === 0n ? 2 : d > 0n ? 0 : 1] += 1;
    }
  }
  for (const [id, [over, under, exact]] of Object.entries(seen)) assert.ok(over > 100 && under > 100 && exact > 100, `${id} ${over}/${under}/${exact}`);
});

test('I10：3種類の年がどれも1件以上で 12・11・4 ちょうど、未完なし、のときだけ合格', async () => {
  const { judge } = await judgeTool();
  const run = (random, stat = {}) => {
    const only = (ranks) => [person({ ranks })];
    const rows = { fit: only([9, 9]), advised: only([9, 9]), anyCard: only([9, 9]), rarest: only([9, 9]), pace: only([9, 9]), type: only([9, 9]), gamble: only([9, 9]), safe: only([9, 9]), mark: only([9, 9]), ready: only([9, 9]), rough: only([9, 9]), random, prestige: only([9, 9]), easy: only([9, 9]), home: only([9, 9]), cross: only([9, 9]), altitude: only([9, 9]), abroad: only([9, 9]), use: only([9, 9]), sell: only([9, 9]), sellAlways: only([9, 9]) };
    const { stats } = material();
    Object.assign(stats.easy, stat);
    return judge(rows, stats).results[9].ok;
  };
  const all = () => [person({ ranks: [null, 3, 9, 9] })]; // 予選落ち・予選会あり・免除がそろう
  assert.equal(run(all()), true);
  assert.equal(run([person({ ranks: [9, 9] })]), false, '予選落ちも免除も0件');
  assert.equal(run([person({ ranks: [3, 9] })]), false, '予選落ちが0件');
  assert.equal(run([person({ ranks: [null, 9] })]), false, '免除が0件');
  for (const [i, spins] of [[0, 5], [1, 13], [2, 12]]) {
    const odd = all().concat(person({ ranks: [null, 3, 9, 9], spins: { [i]: spins } }));
    assert.equal(run(odd), false, `${i + 1}年目だけ ${spins} 回`);
  }
  assert.equal(run(all(), { unfinished: 1 }), false, '終わりに着かない人がいる');
  assert.equal(run(all(), { spinsOk: false }), false, '数え上げた側でスピンの数が合わない');
});

test('I18〜I20：差がちょうど 1pt・0pt・半分は企画書の線のとおり。標準誤差が 0.3pt を超えたら不合格', async () => {
  const { judge } = await judgeTool();
  const winners = (n, size = 10000, moneyLeft = 0) => Array.from({ length: size }, (_, i) => person({ wins: i < n ? 1 : 0, moneyLeft }));
  const judged = ({ use = 1200, home = 1100, cross = 1100, altitude = 1100, abroad = 1100, sell = 1200, sellAlways = 1199, left = 100, size = 10000 }) => {
    const { rows, stats } = material({
      use: winners(use, size, left), home: winners(home, size), cross: winners(cross, size), altitude: winners(altitude, size), abroad: winners(abroad, size),
      sell: winners(sell, size), sellAlways: winners(sellAlways, size),
    });
    return Object.fromEntries(judge(rows, stats).results.slice(17).map((r) => [r.id, r.ok]));
  };
  assert.deepEqual(judged({}), { I18: true, I19: true, I20: true }, 'どれもちょうど（+1pt、0pt、毎年は少し負け、残り 100 ÷ 収入 200）');
  assert.equal(judged({ abroad: 1101 }).I18, false, '海外に +0.99pt');
  assert.equal(judged({ home: 1300 }).I18, false, '自校に負ける');
  assert.equal(judged({ sell: 1199 }).I19, false, '1年目だけの営業が負ける');
  assert.equal(judged({ sellAlways: 1200 }).I19, false, '毎年の営業が負けていない');
  assert.equal(judged({ left: 101 }).I20, false, '残りが半分を超える');
  const few = judged({ use: 40, home: 10, cross: 10, altitude: 10, abroad: 10, sell: 70, sellAlways: 10, size: 100 });
  assert.deepEqual([few.I18, few.I19], [false, false], '差は大きいが、人が少ない');
});

// ---- H-012：AI の抽選は名前に依らない（api.md 9.5節、backlog の T-603 の4） ----

const LOTTERY = { recruit: 'random', place: 'random', menu: 'advised', lineup: 'random', call: 'none' };

test('H-012：姓と名の一覧を入れ替えても、Dopa.sim.careers の結果は変わらない（抽選を全部使う AI と、合う区間に置く AI）', () => {
  const run = (change) => {
    const E = load().D;
    change(E.names);
    const name = E.engine.create({ seed: 1, mode: 'normal' }).members[0].name;
    const rows = [LOTTERY, { ...LOTTERY, recruit: 'total', lineup: 'fit', call: 'dealer' }, { ...LOTTERY, recruit: 'type', call: 'random' }]
      .flatMap((ai) => E.sim.careers({ n: 60, mode: 'normal', prestige: 0, ai, seedFrom: 500 }));
    return { name, rows };
  };
  const base = run(() => {});
  const reversed = run((names) => {
    names.surnames.reverse();
    names.givenNames.reverse();
  });
  const replaced = run((names) => {
    names.surnames = names.surnames.map((_, i) => `甲${i}`);
    names.givenNames = names.givenNames.map((_, i) => `乙${i}`);
  });
  assert.equal(new Set([base.name, reversed.name, replaced.name]).size, 3, '名前が入れ替わっている');
  assert.deepEqual(reversed.rows, base.rows);
  assert.deepEqual(replaced.rows, base.rows);
});

test('H-012：同じシードなら、勧誘の決め方・並べ方・声が違っても行き先の抽選は同じ。シードが違えば違う', () => {
  // 夏の行き先。払えるものが同じ回どうしを比べる（部費は勧誘や成績で変わる）
  const places = (seed, ai) => {
    let state = game.create({ seed, mode: 'normal' });
    const out = {};
    while (state.phase !== 'contract') {
      const action = D.sim.choose(state, ai);
      const v = game.view(state);
      if (action.type === 'train' && v.season === 'summer') out[`${state.year}`] = { place: action.place, open: v.train.places.map((p) => p.key).join() };
      state = game.apply(state, action).state;
    }
    return out;
  };
  const kinds = new Set();
  let compared = 0;
  let differs = 0;
  let before = null;
  for (let seed = 1; seed <= 150; seed += 1) {
    const base = places(seed, LOTTERY);
    Object.values(base).forEach((p) => kinds.add(p.place));
    for (const over of [{ recruit: 'total' }, { recruit: 'pace', lineup: 'fit', call: 'dealer' }, { recruit: 'type', lineup: 'auto', call: 'random' }, { recruit: 'mark' }, { recruit: 'gamble' }]) {
      const other = places(seed, { ...LOTTERY, ...over });
      for (const key of Object.keys(base).filter((k) => k in other && other[k].open === base[k].open)) {
        assert.equal(other[key].place, base[key].place, `seed ${seed} ${key}`);
        compared += 1;
      }
    }
    const list = JSON.stringify(Object.values(base).map((p) => p.place));
    if (before && before !== list) differs += 1;
    before = list;
  }
  assert.ok(compared > 500 && kinds.size === 4 && differs > 90, `${compared} / ${[...kinds]} / ${differs}`);
});
