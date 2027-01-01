'use strict';
// 本番の声の材料（docs/api.md 11.5節「本番」「声の札」、D-047・D-049・D-060）：
// 区間の16校の強さ、うちの8区間、札の3枚（抜く・抜かれる・8位以内の見込みとおすすめ）、効いた秒。配り方と引き直しは race-deal.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineEven } = require('../helpers/engine.js');
const { step, randomChooser, play, force } = require('../helpers/season.js');
const { LIKE_SEC, CARDS, PER_POINT, weightsOf, runIn } = require('../helpers/naive-race.js');
const { eachOdds, bands } = require('../helpers/call-odds.js');

const Dopa = loadEngineEven();
const newGame = (seed, D = Dopa) => D.season.create({ seed, mode: 'normal', school: { name: '青空大学', color: 'gold' } });

// 天候を決めた（省いたら、ふつうの）契約を n 個、でたらめに遊び、本番の局面を全部見る
function walkRaces(n, visit, weather) {
  const D = loadEngineEven();
  if (weather) force.weather(D, weather);
  for (let seed = 0; seed < n; seed += 1) {
    play(D, newGame(seed, D), { choose: randomChooser(D, seed), visit: (_, action, { state }) => state.phase === 'race' && visit(state, D.season.view(state).race, D) });
  }
}

test('16校の強さ：次の区間を走る16校の、天候を見ない適性（0〜100 の整数とランク）。強い順、同じなら自分が先', () => {
  let ties = 0;
  let clamped = 0;
  walkRaces(6, (s, race, D) => {
    if (race.done) return assert.equal(race.field, null);
    const { section, order, rows } = race.field;
    const i = section - 1;
    assert.equal(section, race.next);
    const mine = Math.floor(D.member.fit(s.members.find((m) => m.id === s.day.lineup[i]), D.config.race.sections[i]));
    // 天候が何でも、ライバルの適性は同じ
    const want = D.race.drawRivals(s.seed, s.year, s.day.weather).map((r) => ({ name: r.name, isMine: false, value: Math.min(100, Math.max(0, Math.floor(r.fits[i]))) }));
    clamped += D.race.drawRivals(s.seed, s.year).filter((r) => r.fits[i] >= 101).length;
    ties += want.filter((r) => r.value === mine).length;
    const all = [{ name: '青空大学', isMine: true, value: mine }, ...want].sort((a, b) => b.value - a.value);
    assert.deepEqual(rows, all.map((r, k) => ({ order: k + 1, ...r, rank: D.util.rankOf(r.value) })));
    assert.equal(order, 1 + want.filter((r) => r.value > mine).length);
    assert.equal(rows[order - 1].isMine, true);
  });
  assert.ok(ties > 0 && clamped > 0, `${ties} ${clamped}`);
});

test('うちの8区間：1区から順に、走者・強さ・16校の中で何番目か。次の区間は field と同じ。朝の入れ替えで変わる', () => {
  let swapped = 0;
  walkRaces(6, (s, race, D) => {
    assert.deepEqual(race.ours.map((o) => [o.section, o.memberId]), s.day.lineup.map((id, i) => [i + 1, id]));
    const rivals = D.race.rivalFits(s.seed, s.year);
    race.ours.forEach((o, i) => {
      const fit = D.member.fit(s.members.find((m) => m.id === o.memberId), D.config.race.sections[i]);
      assert.deepEqual([o.value, o.rank], [Math.floor(fit), D.util.rankOf(fit)]);
      assert.equal(o.order, 1 + rivals.filter((fits) => Math.min(100, Math.floor(fits[i])) > o.value).length);
    });
    if (race.field) assert.equal(race.ours[race.next - 1].order, race.field.order);
    swapped += race.swaps.length;
  });
  assert.ok(swapped > 0);
});

// 答え合わせ：役5×5通りと、アクシデントの長さの差（起きる・起きないの4通りで、長さは211×211通り）を、全部足す（weightsOf は企画書の表の書き写し）
const TIER_SEC = [90, 20, 0, -30, -60];
const LENGTHS = Array.from({ length: 211 }, (_, k) => 150 + k);
const PAIRS = LENGTHS.flatMap((x) => LENGTHS.map((y) => x - y)).reduce((map, d) => map.set(d, (map.get(d) || 0) + 1), new Map());
function slipDiffs(p, q) {
  const diffs = [[0, (1 - p) * (1 - q)]];
  if (p) diffs.push(...LENGTHS.map((x) => [x, (p * (1 - q)) / 211]));
  if (q) diffs.push(...LENGTHS.map((y) => [-y, (q * (1 - p)) / 211]));
  if (p && q) diffs.push(...[...PAIRS].map(([d, n]) => [d, (p * q * n) / 211 ** 2]));
  return diffs;
}
// faster：ほかに速くなる秒（得意な天候の日）。相手は、だれが得意か分からないので、20% で 60秒速い・80% で 0秒、の2通りに分けて足す（晴れは 0秒だけ）
const rivalLikes = (weather) => (weather === 'sunny' ? [[0, 1]] : [[0, 0.8], [LIKE_SEC, 0.2]]);
const likesOf = (s, i, weather) => (s.day.likes[s.day.lineup[i]] === weather ? LIKE_SEC : 0);
function naiveOdds({ i, weather, lead, nerve, slip, rivalSlip, call, faster }) {
  const shares = (weights) => weights.map((w) => w / weights.reduce((a, b) => a + b, 0));
  const diffs = slipDiffs(slip, rivalSlip);
  const mine = shares(weightsOf(i, nerve, call, weather));
  const theirs = shares(weightsOf(i, 50, null, weather));
  // test(秒)：タイムの差（自分 − 相手）が当てはまるか → 当てはまる確率（%）
  return (test) => {
    let sum = 0;
    mine.forEach((p, a) => theirs.forEach((q, b) => {
      for (const [like, chance] of rivalLikes(weather)) {
        for (const [sec, share] of diffs) if (test(TIER_SEC[a] - TIER_SEC[b] + sec - PER_POINT[i] * lead - faster + like)) sum += p * q * share * chance;
      }
    }));
    return 100 * sum;
  };
}

// 部員の転倒の見込み（0〜1）
const slipOf = (value, slippery, call) => (slippery ? Math.min(0.6, Math.max(0.02, 0.3 - (value - 50) * 0.01)) * (call === 'calm' ? 0.5 : 1) : 0);

test('抜く・抜かれる見込み：役の表と、見えている強さの差と、秒差だけから数えたものと同じ。雪の峠の相手の転倒は、見えている強さから見込んだ悪路で。plain は声なしのもの', () => {
  const seen = { pass: 0, passed: 0, slip: 0, like: 0 };
  for (const weather of ['sunny', 'cold', 'hot', 'rain', 'snow']) {
    walkRaces(3, (s, race) => {
      if (race.done) return;
      const i = race.next - 1;
      const { nerve, rough } = s.members.find((m) => m.id === s.day.lineup[i]).abilities;
      const slippery = weather === 'snow' && (i === 3 || i === 4);
      const { value } = race.field.rows.find((r) => r.isMine);
      for (const { call = null, pass, passed, slip } of [...race.choices, race.plain]) {
        const mySlip = slipOf(rough, slippery, call);
        assert.equal(slip, slippery ? Math.round(mySlip * 100) : null);
        if (slippery) assert.equal(slip, race.nextSlip[call === 'calm' ? 'calm' : 'percent']);
        for (const [kind, near, got] of [['pass', race.ahead, pass], ['passed', race.behind, passed]]) {
          if (!near) {
            assert.equal(got, null);
            continue;
          }
          const theirs = race.field.rows.find((r) => r.name === near.name).value;
          const odds = naiveOdds({ i, weather, lead: value - theirs, nerve, slip: mySlip, rivalSlip: slipOf(50 + (theirs - 50) / 2, slippery), call, faster: likesOf(s, i, weather) });
          seen.like += likesOf(s, i, weather) > 0;
          // 同じ秒なら自分が上
          const want = kind === 'pass' ? odds((sec) => sec <= -near.gapSec + 1e-9) : odds((sec) => sec > near.gapSec + 1e-9);
          assert.ok(Number.isInteger(got) && Math.abs(got - want) <= 0.5 + 1e-6, `${weather} ${race.next}区 ${call} ${kind}：${got}（${want}）`);
          seen[kind] += 1;
          if (slippery) seen.slip += 1;
        }
      }
    }, weather);
  }
  assert.ok(seen.pass > 300 && seen.passed > 300 && seen.slip > 20 && seen.like > 50, JSON.stringify(seen));
});

test('1区の「8位以内で渡す」見込み：見えている16校の強さと役の表から、2万回引いて数えたものと同じ（±2pt）。ほかの区間は null、1区は抜く・抜かれるが null', () => {
  let checked = 0;
  walkRaces(3, (s, race, D) => {
    if (race.done) return;
    const all = [...race.choices, race.plain];
    if (race.next !== 1) return assert.ok(all.every((c) => c.top8 === null));
    assert.ok(all.every((c) => c.pass === null && c.passed === null && Number.isInteger(c.top8)));
    const weather = race.weather.out.key;
    const { nerve } = s.members.find((m) => m.id === s.day.lineup[0]).abilities;
    const mine = race.field.rows.find((r) => r.isMine).value;
    const rivals = race.field.rows.filter((r) => !r.isMine).map((r) => r.value);
    const rng = D.rng.stream(s.seed, 'race-call.test', s.year);
    const drawer = (weights) => {
      const total = weights.reduce((a, b) => a + b, 0);
      return () => {
        let left = rng.next() * total;
        return TIER_SEC[Math.max(0, weights.findIndex((w) => (left -= w) < 0))];
      };
    };
    const theirs = drawer(weightsOf(0, 50, null, weather));
    const likeOfRival = () => (weather !== 'sunny' && rng.next() < 0.2 ? LIKE_SEC : 0);
    for (const { call = null, top8 } of all) {
      const own = drawer(weightsOf(0, nerve, call, weather));
      let hits = 0;
      for (let k = 0; k < 20000; k += 1) {
        const time = own() - mine - likesOf(s, 0, weather);
        if (rivals.filter((v) => theirs() - v - likeOfRival() < time).length <= 7) hits += 1;
      }
      assert.ok(Math.abs(top8 - hits / 200) <= 2, `${call} ${top8}（${hits / 200}）`);
      checked += 1;
    }
  });
  assert.ok(checked >= 30, String(checked));
});

test('おすすめは1枚：抜く − 抜かれる（1区は8位以内）がいちばん大きい札。差が2以内の札どうしなら、平均の秒が速いほう。理由は、おすすめの％と食い違わない', () => {
  const seen = {};
  const count = (key) => (seen[key] = (seen[key] || 0) + 1);
  const check = (s, race) => {
    if (race.done) return assert.deepEqual([race.choices, race.plain], [[], null]);
    const { choices, plain } = race;
    assert.deepEqual(choices.map((c) => c.call), s.day.hand, '配った順のまま');
    const i = race.next - 1;
    const weather = (i < 4 ? race.weather.out : race.weather.back).key;
    const { nerve, rough } = s.members.find((m) => m.id === s.day.lineup[i]).abilities;
    const meanOf = ({ call }) => {
      const weights = weightsOf(i, nerve, call, weather);
      return weights.reduce((x, w, k) => x + w * TIER_SEC[k], 0) / weights.reduce((x, w) => x + w, 0) + 255 * slipOf(rough, plain.slip !== null, call);
    };
    const scoreOf = (c) => (c.pass || 0) - (c.passed || 0) + (c.top8 || 0);
    const top = Math.max(...choices.map(scoreOf));
    const close = choices.filter((c) => top - scoreOf(c) <= 2);
    const want = close.reduce((a, b) => (meanOf(b) < meanOf(a) ? b : a));
    assert.deepEqual(choices.filter((c) => c.best), [want]);
    if (scoreOf(want) < top) count('close');

    assert.ok(choices.every((c) => c.best || c.reason === null));
    const { reason, pass, passed, top8, slip, call } = want;
    assert.deepEqual([reason.section.no, reason.section.name], [race.next, `${race.next}区`]);
    const [gain, guard] = [pass - plain.pass + top8 - plain.top8, plain.passed - passed];
    if (['secret', 'zone'].includes(call)) assert.equal(reason.key, 'sure');
    else if (plain.slip !== null && slip < plain.slip) assert.deepEqual([reason.key, call], ['slip', 'calm']);
    else {
      // 「抜く」「抜かれにくい」と言うのは、3枚の中でもいちばんのときだけ
      const isTop = (worth) => choices.every((c) => worth(c) <= worth(want)) && new Set(choices.map(worth)).size > 1; // 3枚とも同じなら「いちばん」ではない
      const [leads, holds] = [isTop((c) => (c.pass || 0) + (c.top8 || 0)), isTop((c) => -(c.passed || 0))];
      if (gain > 0 && !leads && choices.every((c) => (c.pass || 0) + (c.top8 || 0) === (pass || 0) + (top8 || 0))) count('same');
      const says = [gain > 0 && leads && 'chase', guard > 0 && holds && 'guard'].filter(Boolean);
      const key = says.length === 2 ? (gain >= guard ? 'chase' : 'guard') : says[0] || (gain > 0 || guard > 0 ? 'both' : 'even');
      assert.equal(reason.key, key);
    }
    if (race.next === 1) assert.ok(reason.key !== 'guard' && reason.key !== 'slip');
    count(reason.key);
    count(call);
    if (race.rank === 1) count('first');
    if (race.rank === 16) count('last');
  };
  walkRaces(60, check);
  const D = loadEngineEven();
  for (let seed = 1; seed <= 60; seed += 1) {
    let s = newGame(seed, D);
    for (;;) {
      const a = D.sim.choose(s, { recruit: 'type', place: 'random', menu: 'advised', lineup: 'fit', call: 'advised' });
      if (!a) break;
      if (a.type === 'run') assert.equal(a.call, D.season.view(s).race.choices.find((c) => c.best).call);
      s = step(D, s, a).state;
      if (s.phase === 'race') check(s, D.season.view(s).race);
    }
  }
  for (const key of ['sure', 'slip', 'chase', 'guard', 'both', 'even', 'close', 'first', 'last', ...CARDS]) assert.ok(seen[key] > 0, `${key}：${JSON.stringify(seen)}`);
});

test('強さ合わせの手 paceSec：ライバルの全校・全区間がその秒だけ速くなり、見込みにも同じだけ入る。見えている強さは変わらない', () => {
  const D = loadEngineEven();
  D.config.race.rivals.paceSec = 30;
  const [a, b] = [Dopa, D].map((E) => E.race.drawRivals(5, 2));
  a.forEach((r, k) => assert.deepEqual([b[k].times, b[k].fits, b[k].tiers], [r.times.map((t) => t - 30), r.fits, r.tiers]));
  let lower = 0;
  let seeds = 0;
  walkRaces(6, (s, race) => {
    if (race.done) return;
    const faster = D.season.view(s).race; // 同じ state（秒差も同じ）を、速い相手の見込みで
    assert.deepEqual(faster.field, race.field);
    const { rows } = race.field;
    const i = race.next - 1;
    if (race.ahead && faster.plain.slip === null) {
      const lead = rows.find((r) => r.isMine).value - rows.find((r) => r.name === race.ahead.name).value;
      const { nerve } = s.members.find((m) => m.id === s.day.lineup[i]).abilities;
      const weather = (i < 4 ? race.weather.out : race.weather.back).key;
      const want = naiveOdds({ i, weather, lead: lead - 30 / PER_POINT[i], nerve, slip: 0, rivalSlip: 0, call: null, faster: likesOf(s, i, weather) })((sec) => sec <= -race.ahead.gapSec + 1e-9);
      assert.ok(Math.abs(faster.plain.pass - want) <= 0.5 + 1e-6);
      if (faster.plain.pass < race.plain.pass) lower += 1;
    }
    if (race.next === 1) {
      assert.ok(faster.plain.top8 < race.plain.top8 || race.plain.top8 === 0);
      seeds += 1;
    }
  });
  assert.ok(lower > 20 && seeds > 5);
});

test('見込みが当たる：全区間・配られた3枚と声なしで、晴れの日の見込みと実際の割合の差が、10%きざみの帯（500回以上）のどれも5pt以内。1区の「8位以内」は、全部の平均が5pt以内', () => {
  const table = bands();
  const first = { n: 0, percent: 0, hits: 0 }; // 1区は件数が少ないので、帯に分けず、全部の平均で
  eachOdds(1, 500, (row) => {
    if (row.weather !== 'sunny') return;
    table.add(row.kind, row);
    if (row.kind === 'top8') Object.assign(first, { n: first.n + 1, percent: first.percent + row.percent, hits: first.hits + (row.hit ? 100 : 0) });
  });
  assert.ok(first.n > 2000 && Math.abs(first.percent - first.hits) / first.n <= 5, JSON.stringify(first));
  for (const [kind, least] of [['pass', 7], ['passed', 7]]) {
    const rows = table.rows(kind).filter((b) => b.n >= 500);
    assert.ok(rows.length >= least, `${kind}：${rows.length}`);
    for (const b of rows) assert.ok(Math.abs(b.expected - b.actual) <= 5, `${kind} ${b.from}%〜：見込み ${b.expected} 実際 ${b.actual}（${b.n}）`);
  }
});

test('効いた秒：声なしで同じ出来・同じアクシデントの数だったら、との差（負が速い）。声なしは null。走るまで、どこにも出ない', () => {
  const seen = { fast: 0, slow: 0, same: 0 };
  for (const weather of ['sunny', 'snow']) {
    walkRaces(20, (s, race, D) => {
      race.runs.forEach((run, i) => {
        assert.equal(run.time, runIn(s.day, s.members.find((m) => m.id === run.memberId), i).time);
        if (run.call === null) return assert.equal(run.callSec, null);
        const quiet = { ...s.day, calls: s.day.calls.map(() => null) };
        const without = runIn(quiet, s.members.find((m) => m.id === run.memberId), i);
        assert.equal(run.callSec, run.time - without.time);
        seen[run.callSec < 0 ? 'fast' : run.callSec > 0 ? 'slow' : 'same'] += 1;
        if (without.slipSec && !run.accident) assert.equal(run.call, 'calm');
      });
      if (race.done) return;
      const out = D.season.apply(s, { type: 'run', call: s.day.hand[0] });
      assert.deepEqual(D.season.view(out.state).race.runs.at(-1), out.events[0].run);
      // まだ走っていない区間のぶんは、数えたものも出ない
      assert.equal((JSON.stringify(D.season.view(s)).match(/callSec/g) || []).length, race.runs.length);
    }, weather);
  }
  assert.ok(Object.values(seen).every((n) => n > 0), JSON.stringify(seen));
});
