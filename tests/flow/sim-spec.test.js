'use strict';
// 自動プレイとバランス検証（持ち主：qa）。企画書11節、docs/backlog.md「自動プレイの決め方」「自動プレイの決め方（改造）」
// 「段2の不変条件と、自動プレイ」、docs/api.md 9.5節・11.2節から書く。
//
// - 決め方：Dopa.sim.choose の操作を、このファイルで決め方の表から書いた選びと1手ずつ突き合わせる
// - 数え方：tools/sim.mjs の I1〜I15 の表の値と合否を、少ない人数でイベントから別に数えて突き合わせる（組の中身は企画書11節の条件の文から組む）
// - 合否の線：tools/sim.mjs の judge の番号・目標・境目を、企画書11節の表の「目標」の列のとおりか、ちょうどの数を作って確かめる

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

test('決め方の表のとおり：勧誘・並べ方（fit は別の解き方の最小と一致）・声の札。72契約', () => {
  const seen = { fit: 0, ...Object.fromEntries(CALL_AIS.map((k) => [k, 0])), dealtDealer: 0, dealtEarly: 0, waited: 0, notBest: 0, had: 0, lacked: 0 };
  assert.deepEqual(D.config.call.kinds.map((k) => k.key), CARD_AIS, '声の札の種類');
  for (let seed = 1; seed <= 72; seed += 1) {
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
          if (ai.call === 'left') assert.equal(action.call, hand[0], where);
          if (CARD_AIS.includes(ai.call)) {
            assert.equal(action.call, hand.includes(ai.call) ? ai.call : best, where);
            seen[hand.includes(ai.call) ? 'had' : 'lacked'] += 1;
          }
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
  assert.ok(seen.fit > 80 && CALL_AIS.every((k) => seen[k] > 100) && seen.dealtDealer > 20 && seen.dealtEarly > 20 && seen.waited > 50 && seen.notBest > 50 && seen.had > 100 && seen.lacked > 100, JSON.stringify(seen));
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
  const ties = [];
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
          const gainOf = (no, id) => value(lineup[no - 1].memberId, no) - value(id, no);
          let best = 0;
          for (const no of swap.sections) {
            for (const id of swap.bench) {
              const gain = gainOf(no, id);
              // 同じなら前の区間、一覧で先の補欠（小数の誤差ぶんは同じと数える）
              if (gain >= 1 && gain > best + 1e-9) [best, want] = [gain, { type: 'swap', section: no, memberId: id }];
            }
          }
          // 同じ得の入れ替えが2つあるとき、決まりと違うほうを選んだものは、数えてから落とす（ほかの確かめを止めない）
          if (want && action.type === 'swap' && JSON.stringify(action) !== JSON.stringify(want) && Math.abs(gainOf(action.section, action.memberId) - best) < 1e-9) {
            ties.push(`seed ${seed} ${v.year}年目 ${next}区の前：${action.section}区 ${action.memberId}（決まりは ${want.section}区 ${want.memberId}。得はどちらも ${best.toFixed(3)}秒）`);
            want = action;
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
  assert.deepEqual(ties, [], `入れ替えの同点で、決まり（前の区間、一覧で先の補欠）と違う選び ${ties.length}件`);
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
const MENU_AIS = ['advised', 'none', 'suit', 'next', 'random'];
test('決め方の表のとおり：行き先（ai.place の10通り）と個人メニュー（ai.menu の5通り。いつも12人ぶん、keep は空）。省くか知らない値は例外', () => {
  const seen = {};
  let summers = 0;
  let mixed = 0;
  const anyMenu = new Set();
  for (let seed = 1; seed <= 120; seed += 1) {
    const way = { place: PLACE_AIS[seed % PLACE_AIS.length], menu: MENU_AIS[seed % MENU_AIS.length] };
    let state = game.create({ seed: 9500 + seed, mode: 'normal' });
    while (state.phase !== 'contract') {
      const v = game.view(state);
      // 行き先10通り × メニュー5通り（50の組）は重いので、練習の回の3つに1つで見る（10年の契約なので、見る回の数は前の4年・40通りと同じくらい）
      if (v.phase === 'train' && !v.train.done && (seed + v.year + v.train.index) % 3 === 0) {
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
              if (menu === 'random') {
                // でたらめ：どれも1〜8区で、同じ state なら同じ選び
                assert.ok(Object.values(action.menus).every((no) => Number.isInteger(no) && no >= 1 && no <= 8), where);
                assert.deepEqual(D.sim.choose(at, { ...BASE, place, menu }).menus, action.menus, `${where} random：同じ state で違う選び`);
                Object.values(action.menus).forEach((no) => anyMenu.add(no));
                if (new Set(Object.values(action.menus)).size > 3) mixed += 1;
              }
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
  assert.ok(anyMenu.size === 8 && mixed > 1000, `でたらめのメニュー：${[...anyMenu]}・${mixed}`);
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

test('tools/sim.mjs の I1〜I15 の実測と合否が、イベントから別に数えた値と合う（おすすめのままの人は60人、ほかの組は24人）', () => {
  const N = 24;
  const FROM = 2000;
  const setup = { famed: { prestige: 100 }, easy: { mode: 'easy' } };
  const g = Object.fromEntries(GROUPS_DOC.map(([key, over]) => {
    const { mode = 'normal', prestige = 0 } = setup[key] || {};
    const n = key === 'advised' ? N * 2.5 : N;
    return [key, Array.from({ length: n }, (_, i) => count(FROM + i, mode, prestige, { ...ADVISED, ...over }))];
  }));
  const main = g.advised;
  const n = main.length;
  const share = (test) => main.filter(test).length / n;
  const rate = (v) => [100 * v, 100 * Math.sqrt((v * (1 - v)) / n)];
  const within = (v, lo, hi) => v >= lo - 1e-9 && v <= hi + 1e-9;
  const all = tally(main);
  const inYear = (no) => all.years.filter((y) => y.year === no);
  const winRate = (list) => list.filter((y) => y.rank === 1).length / list.length;
  const want = {};
  const put = (id, values, ok) => { want[id] = { values, ok }; };

  put('I1', rate(share((r) => winsOf(r) > 0)), within(share((r) => winsOf(r) > 0), 0.45, 0.6));
  const main2 = perYear(main);
  put('I2', [100 * main2.mean, 100 * seOfPull(main2.pull)], within(main2.mean, 0.08, 0.14));
  put('I3', rate(share((r) => r.failedFirst)), within(share((r) => r.failedFirst), 0.15, 0.3));
  put('I4', rate(share((r) => r.dismissed)), within(share((r) => r.dismissed), 0.05, 0.15));
  const ranks = [1, 2, 3, 4].map((no) => meanOfList(main.flatMap((r) => r.ranks).filter((x) => x.year === no).map((x) => x.rank)));
  put('I5', ranks, ranks.every((v, i) => i === 0 || v < ranks[i - 1]));
  const late = all.years.filter((y) => y.year >= 7);
  const times6 = winRate(late) / winRate(inYear(4));
  put('I6', [times6, 100 * winRate(late), 100 * winRate(inYear(4)), 10, 100 * winRate(inYear(10))], times6 <= 1.8 && winRate(inYear(10)) <= 0.3);
  for (const [id, key, min] of [['I7', 'chance', 0.04], ['I8', 'left', 0.01], ['I9', 'plain', 0.02]]) {
    const d = gapOf(main, g[key]);
    put(id, [100 * d.gap, 100 * d.se, 100 * d.a, 100 * d.b], d.se <= 0.003 && d.gap >= min - 1e-9);
  }
  const fixed = FIXED.map(([key]) => gapOf(g[key], main));
  put('I10', fixed.flatMap((d) => [100 * d.gap, 100 * d.se]), fixed.every((d) => d.se <= 0.003 && d.gap <= 0.005 + 1e-9));
  for (const [id, key, lo, hi] of [['I11', 'famed', 1.3, 2.5], ['I12', 'easy', 3, Infinity]]) {
    const r = ratioOf(g[key], main);
    put(id, [r.times, r.se, 100 * r.a, 100 * r.b], within(r.times, lo, hi));
  }
  // I13：雪の大会（1日でも雪）÷ 2日とも晴れの大会の、順位のずれ。声の札と朝の2択を使わない人
  const shiftOf = (test) => {
    const per = g.silent.map((r) => r.races.filter(test).map((y) => Math.abs(y.rank - y.power)));
    const list = per.flat();
    const m = meanOfList(list);
    return { m, n: list.length, pull: per.map((x) => ((sum(x) - x.length * m) * g.silent.length) / list.length) };
  };
  const snowy = shiftOf((y) => y.out === 'snow' || y.back === 'snow');
  const sunny = shiftOf((y) => y.out === 'sunny' && y.back === 'sunny');
  assert.ok(snowy.n > 20 && sunny.n > 20, `雪 ${snowy.n}・晴れ ${sunny.n}`);
  const upset = snowy.m / sunny.m;
  const upsetSe = seOfPull(snowy.pull.map((v, i) => (v - upset * sunny.pull[i]) / sunny.m));
  // 標準誤差の上限 0.05倍は、道具の決まり（企画書にはない）
  put('I13', [upset, upsetSe, snowy.m, sunny.m], upsetSe <= 0.05 && upset >= 1.4 - 1e-9);
  const left = sum(main.map((r) => r.moneyLeft));
  const income = sum(main.map((r) => r.income));
  put('I14', [left / income, left / n, income / n], 2 * left <= income);
  for (const rows of Object.values(g)) {
    for (const r of rows) {
      assert.ok(r.dismissed || r.years.length === 10, '終わりは、10年か解任');
      for (const y of r.years) assert.equal(y.train + y.qualify + y.run, y.exempt ? 11 : y.failed ? 4 : 12, 'イベントで数えても、1年のスピンは企画書のとおり');
    }
  }
  assert.ok(all.years.some((y) => y.exempt) && all.years.some((y) => y.failed) && all.years.some((y) => !y.exempt && !y.failed), '3種類の年がそろう');

  const run = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), '--n', String(N), '--seed-from', String(FROM), '--workers', '2'], { encoding: 'utf8' });
  const out = run.stdout;
  const table = new Map(out.split('\n').filter((l) => /^\| I\d/.test(l)).map((l) => l.split('|').map((c) => c.trim())).map((c) => [c[1], c]));
  const ids = Array.from({ length: 15 }, (_, i) => `I${i + 1}`);
  assert.deepEqual([...table.keys()], ids);
  for (const [id, { values, ok }] of Object.entries(want)) {
    sameNumbers(table.get(id)[4], values, id);
    assert.equal(table.get(id)[5], ok ? '合格' : '不合格', `${id} の合否`);
  }
  assert.equal(table.get('I15')[4], '未完 0人 / 予選会あり 12、免除 11、予選落ち 4');
  assert.equal(table.get('I15')[5], '合格');
  // 合格の数と終了コードは、表のとおり（不合格が1つでもあれば1）
  const passed = ids.filter((id) => table.get(id)[5] === '合格').length;
  assert.match(out, new RegExp(`結果: ${passed}/15 合格\n$`));
  assert.equal(run.status, passed === 15 ? 0 : 1);
  for (const text of ['参考：組ごと', '参考：おすすめのままの人の、年ごと', '参考：1年あたりの優勝、年ごと', '参考：勧誘で選んだ人', '参考：おすすめのままの人が使った声の札', '参考：おすすめのままの人の、天候ごとの正月', '参考：雪の番狂わせ']) {
    assert.ok(out.includes(text), `参考の表「${text}」がない`);
  }
});

test('tools/sim.mjs の --part：3つに分けて回すと、I1〜I15 が全部そろい、どれも一度に回したときと同じ値になる', () => {
  const run = (args) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), '--n', '10', '--seed-from', '300', '--workers', '2', ...args], { encoding: 'utf8' }).stdout;
  const rowsOf = (out) => out.split('\n').filter((l) => /^\| I\d/.test(l)).map((l) => l.split('|').map((c) => c.trim())).map((c) => ({ id: c[1], actual: c[4], ok: c[5] }));
  const whole = rowsOf(run([]));
  const parts = ['1', '2', '3'].map((p) => rowsOf(run(['--part', p])));
  // おすすめのままの人の組は、どの分けにも入るので、同じ条件が2つ以上の分けに出る。I15（全員が終わりに着く・スピンの数）は回した組の全部を見る
  const seen = new Set();
  for (const [p, list] of parts.entries()) {
    assert.ok(list.length > 0, `--part ${p + 1} に条件がない`);
    for (const row of list) {
      seen.add(row.id);
      if (row.id !== 'I15') assert.deepEqual(whole.find((w) => w.id === row.id), row, `--part ${p + 1} の ${row.id}`);
    }
  }
  assert.deepEqual([...seen].sort(), whole.map((r) => r.id).sort());
  assert.equal(whole.length, 15);
});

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

test('I1〜I15 の番号と目標の文字は、企画書11節の表と同じ', async () => {
  const { judge } = await judgeTool();
  const { rows, stats } = material();
  const got = judge(rows, stats).results;
  const want = docRows();
  assert.deepEqual(want.map((r) => r.id), Array.from({ length: 15 }, (_, i) => `I${i + 1}`));
  assert.deepEqual(got.map((r) => r.id), want.map((r) => r.id));
  for (let i = 0; i < 14; i += 1) assert.equal(got[i].target, want[i].target, got[i].id);
  // I15 は、表の目標が「ちょうど」で、数は条件の文にある
  assert.equal(want[14].target, 'ちょうど');
  const [, a, b, c] = want[14].condition.match(/予選会ありで(\d+)回・なしで(\d+)回・予選落ちの年は(\d+)回/);
  assert.equal(got[14].target, `${a}・${b}・${c} ちょうど`);
});

const judgeWith = async (over, patch) => {
  const { judge } = await judgeTool();
  const { rows, stats } = material(over);
  if (patch) patch(stats, rows);
  return Object.fromEntries(judge(rows, stats).results.map((r) => [r.id, r.ok]));
};

test('I1・I3・I4・I5：企画書の幅の両端は合格、外は不合格。順位は1年目から4年目まで毎年よくなるときだけ', async () => {
  for (const [id, key, lo, hi] of [['I1', 'winRate', 0.45, 0.6], ['I3', 'firstQualifierFailRate', 0.15, 0.3], ['I4', 'dismissedRate', 0.05, 0.15]]) {
    for (const [value, ok] of [[lo, true], [hi, true], [lo - 0.0001, false], [hi + 0.0001, false]]) {
      assert.equal((await judgeWith({}, (stats) => { stats.advised[key] = value; }))[id], ok, `${id} = ${value}`);
    }
  }
  for (const [byYear, ok] of [[[7, 6, 5, 4, 9, 9], true], [[7, 6, 6, 4], false], [[7, 6, 5, 5.01], false], [[7, 6, 5, null], false]]) {
    assert.equal((await judgeWith({}, (stats) => { stats.advised.meanRankByYear = byYear; })).I5, ok, JSON.stringify(byYear));
  }
});

test('I2：1年あたりの優勝 8〜14%（務めた年で割る）', async () => {
  for (const [total, ok] of [[800, true], [1400, true], [799, false], [1401, false]]) assert.equal((await judgeWith({ advised: spread(total) })).I2, ok, `${total} / 10000`);
  // 走れなかった年（予選落ち）も、分母に入る：走ったのは1年目だけで優勝。走った年で割れば100%、務めた年で割れば10%
  const short = Array.from({ length: 1000 }, () => person({ ranks: [1, null, null, null, null, null, null, null, null, null] }));
  assert.equal((await judgeWith({ advised: short })).I2, true, '走った年で割れば100%、務めた年で割れば10%');
});

test('I6：7〜10年目を合わせた1年あたりの優勝が4年目の1.8倍以下で、10年目が30%以下', async () => {
  const years = (fourth, late) => (stats) => {
    stats.advised.winsByYear = Array.from({ length: 10 }, (_, i) => (i === 3 ? { n: 1000, winRate: fourth } : i >= 6 ? late[i - 6] : { n: 1000, winRate: 0.05 }));
  };
  const flat = (r, last = r) => [{ n: 1000, winRate: r }, { n: 1000, winRate: r }, { n: 1000, winRate: r }, { n: 1000, winRate: last }];
  for (const [fourth, late, ok] of [
    [0.1, flat(0.18), true],
    [0.1, flat(0.1801), false],
    [0.2, flat(0.2, 0.3), true], // 10年目ちょうど30%
    [0.2, flat(0.2, 0.3001), false],
    // 「1年あたり」は、務めた年を合わせて割る：7年目の人数が多いと、その年の率が効く
    [0.1, [{ n: 1000, winRate: 0.2 }, { n: 1, winRate: 0 }, { n: 1, winRate: 0 }, { n: 1, winRate: 0 }], false],
  ]) assert.equal((await judgeWith({}, years(fourth, late))).I6, ok, `${fourth} ${JSON.stringify(late)}`);
});

test('I7〜I10：差がちょうど +4pt・+1pt・+2pt・+0.5pt は線の内側、わずかに外れると不合格。差が足りても標準誤差が 0.3pt を超えたら不合格', async () => {
  for (const [id, key, min] of [['I7', 'chance', 400], ['I8', 'left', 100], ['I9', 'plain', 200]]) {
    assert.equal((await judgeWith({ [key]: spread(1100 - min) }))[id], true, `${id} ちょうど`);
    assert.equal((await judgeWith({ [key]: spread(1100 - min + 1) }))[id], false, `${id} 足りない`);
    // 平均の差は大きくても、人が少なくてばらつく
    const wild = (mine) => Array.from({ length: 10 }, (_, i) => person({ wins: mine && i < 5 ? 10 : 0 }));
    assert.equal((await judgeWith({ advised: wild(true), [key]: wild(false) }))[id], false, `${id} 標準誤差`);
  }
  for (const [key] of FIXED) {
    assert.equal((await judgeWith({ [key]: spread(1150) })).I10, true, `${key}：+0.5pt ちょうど`);
    assert.equal((await judgeWith({ [key]: spread(1151) })).I10, false, `${key}：+0.51pt`);
    assert.equal((await judgeWith({ [key]: spread(0) })).I10, true, `${key}：いくら弱くてもよい`);
  }
});

test('I11・I12：評判100は 1.3〜2.5倍、接待は 3倍以上', async () => {
  for (const [total, ok] of [[1430, true], [2750, true], [1429, false], [2751, false]]) assert.equal((await judgeWith({ famed: spread(total) })).I11, ok, `famed ${total} / 1100`);
  for (const [total, ok] of [[3300, true], [3299, false], [9000, true]]) assert.equal((await judgeWith({ easy: spread(total) })).I12, ok, `easy ${total} / 1100`);
});

test('I13：声の札と朝の2択を使わない人の、雪の大会のずれが、2日とも晴れの大会の 1.4倍以上。どちらかが0件・ばらつきが大きいときは不合格', async () => {
  const year = (weather, rank, power) => ({ year: 1, exempt: false, passed: true, ran: true, rank, spins: 12, income: 200, weather, power });
  const contract = ({ snowRank = 12, snowPower = 5, sunRank = 11, sunPower = 6, snowDay = 'back' } = {}) => ({
    wins: 0, moneyLeft: 0, ended: true, ending: 'retired',
    years: [
      year(snowDay === 'out' ? { out: 'snow', back: 'rain' } : { out: 'sunny', back: 'snow' }, snowRank, snowPower),
      year({ out: 'sunny', back: 'sunny' }, sunRank, sunPower),
      year({ out: 'sunny', back: 'cold' }, 1, 16), // 雪でも晴れの大会でもない正月は、どちらにも数えない
    ],
  });
  const make = (f = () => ({}), size = 1000) => Array.from({ length: size }, (_, i) => contract(f(i)));
  assert.equal((await judgeWith({ silent: make() })).I13, true, 'ちょうど 1.4倍（雪 7、晴れ 5）');
  assert.equal((await judgeWith({ silent: make((i) => ({ snowRank: i === 0 ? 11 : 12, snowDay: 'out' })) })).I13, false, '1.4倍に届かない');
  // 測る人は silent。おすすめのままの人の大会は、合否に使わない（D-075）
  const calm = make(() => ({ snowRank: 10 })); // 1.0倍
  const asAdvised = (list) => list.map((r) => ({ ...person(), years: r.years }));
  assert.equal((await judgeWith({ silent: make(), advised: asAdvised(calm) })).I13, true);
  assert.equal((await judgeWith({ silent: calm, advised: asAdvised(make()) })).I13, false);
  assert.equal((await judgeWith({ silent: make((i) => ({ snowRank: i % 2 ? 16 : 8, snowPower: 1, sunRank: 11, sunPower: 9 }), 10) })).I13, false, '標準誤差が大きい');
  assert.equal((await judgeWith({ silent: spread(1100) })).I13, false, '天候のある正月が0件');
});

test('I14：契約の終わりの残りは、最後の年の収入の半分まで', async () => {
  assert.equal((await judgeWith({ advised: spread(1100, 1000, { moneyLeft: 100 }) })).I14, true, '残り 100 ÷ 収入 200');
  const over = spread(1100, 1000, { moneyLeft: 100 });
  over[0].moneyLeft = 101;
  assert.equal((await judgeWith({ advised: over })).I14, false);
  // 収入は最後の年のもの（前の年がいくら多くても、分母は変わらない）
  const rich = spread(1100, 1000, { moneyLeft: 101 });
  rich.forEach((r) => r.years.slice(0, -1).forEach((y) => { y.income = 100000; }));
  assert.equal((await judgeWith({ advised: rich })).I14, false);
});

test('I15：3種類の年がどれも1件以上で 12・11・4 ちょうど、全員が10年か解任に着くときだけ合格', async () => {
  const good = () => person({ ranks: [null, 3, 9, 9, 9, 9, 9, 9, 9, 9] }); // 予選落ち・予選会あり・免除がそろう
  const run = async (odd, patch) => {
    const over = Object.fromEntries(KEYS.map((key) => [key, [good()]]));
    if (odd) over.advised = [good(), odd];
    return (await judgeWith(over, patch)).I15;
  };
  assert.equal(await run(), true);
  for (const [i, spins] of [[0, 5], [1, 13], [2, 12]]) assert.equal(await run(person({ ranks: [null, 3, 9, 9, 9, 9, 9, 9, 9, 9], spins: { [i]: spins } })), false, `${i + 1}年目だけ ${spins} 回`);
  assert.equal(await run({ ...good(), ended: false }), false, '終わりに着かない');
  const stopped = { ...good(), years: good().years.slice(0, 4) };
  assert.equal(await run(stopped), false, '10年より前に、解任でなく終わる');
  assert.equal(await run({ ...stopped, ending: 'dismissed' }), true, '解任なら、10年より前に終わってよい');
  assert.equal(await run(null, (stats) => { stats.easy.spinsOk = false; }), false, '数え上げた側でスピンの数が合わない');
  const noFail = Object.fromEntries(KEYS.map((key) => [key, [person({ ranks: Array(10).fill(3) })]]));
  assert.equal((await judgeWith(noFail)).I15, false, '予選落ちの年が1件もない');
});

// ---- H-012：AI の抽選は名前に依らない（api.md 9.5節、backlog の T-603 の4） ----

const LOTTERY = { recruit: 'random', place: 'random', menu: 'advised', lineup: 'random', call: 'none' };

test('H-012：姓と名の一覧を入れ替えても、Dopa.sim.careers の結果は変わらない（抽選を全部使う AI と、合う区間に置く AI）', () => {
  const run = (change) => {
    const E = load().D;
    change(E.names);
    const name = E.engine.create({ seed: 1, mode: 'normal' }).members[0].name;
    const rows = [LOTTERY, { ...LOTTERY, recruit: 'total', lineup: 'fit', call: 'dealer' }, { ...LOTTERY, recruit: 'type', call: 'random' }, CHANCE]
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
