'use strict';
// 本番の声の材料（docs/api.md 11.5節「本番」、企画書5節「声かけ」、D-047・D-049・D-050）：
// 区間の16校の強さ、うちの8区間、声の3択（抜く・抜かれる見込みとおすすめ）、効いた秒。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { step, randomChooser, play, force } = require('../helpers/season.js');
const { PER_POINT, weightsOf, runIn } = require('../helpers/naive-race.js');
const { eachOdds, bands } = require('../helpers/call-odds.js');

const Dopa = loadEngineFast();
const newGame = (seed, D = Dopa) => D.season.create({ seed, mode: 'normal', school: { name: '青空大学', color: 'gold' } });
const REASONS = { push: ['chase', 'away'], calm: ['steady', 'guard', 'slip'], null: ['plain'] };

// 天候を決めた（省いたら、ふつうの）契約を n 個、でたらめに遊び、本番の局面を全部見る
function walkRaces(n, visit, weather) {
  const D = loadEngineFast();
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

test('声を聞くのは、4区・5区・8区の前だけ。札は「行け！」・声なし・「落ち着け」の順。ほかの区間でも、声は今までどおり受ける', () => {
  walkRaces(4, (s, race, D) => {
    const asked = [4, 5, 8].includes(race.next) && race.callsLeft > 0;
    assert.equal(race.ask, asked, `${race.next}区`);
    assert.deepEqual(race.choices.map((c) => c.call), asked ? ['push', null, 'calm'] : []);
    // 残りがなければ、押しても断られる札は出さない
    for (const { call } of race.choices) assert.equal(D.season.apply(s, { type: 'run', call }).events[0].type, 'sectionRun');
    if (!race.done && race.callsLeft > 0) assert.equal(D.season.apply(s, { type: 'run', call: 'push' }).state.day.calls.at(-1), 'push');
  });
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
function naiveOdds({ i, weather, lead, nerve, slip, rivalSlip, call }) {
  const shares = (weights) => weights.map((w) => w / weights.reduce((a, b) => a + b, 0));
  const diffs = slipDiffs(slip, rivalSlip);
  const mine = shares(weightsOf(i, nerve, call, weather));
  const theirs = shares(weightsOf(i, 50, null, weather));
  // test(秒)：タイムの差（自分 − 相手）が当てはまるか → 当てはまる確率（%）
  return (test) => {
    let sum = 0;
    mine.forEach((p, a) => theirs.forEach((q, b) => {
      for (const [sec, share] of diffs) if (test(TIER_SEC[a] - TIER_SEC[b] + sec - PER_POINT[i] * lead)) sum += p * q * share;
    }));
    return 100 * sum;
  };
}

test('抜く・抜かれる見込み：役の表と、見えている強さの差と、秒差だけから数えたものと同じ。雪の峠の相手の転倒は、見えている強さから見込んだ悪路で', () => {
  const seen = { pass: 0, passed: 0, slip: 0 };
  for (const weather of ['sunny', 'cold', 'hot', 'rain', 'snow']) {
    walkRaces(6, (s, race) => {
      if (!race.ask) return;
      const i = race.next - 1;
      const { nerve, rough } = s.members.find((m) => m.id === s.day.lineup[i]).abilities;
      const slippery = weather === 'snow' && i < 5;
      const chance = (value) => (slippery ? Math.min(0.6, Math.max(0.02, 0.3 - (value - 50) * 0.01)) : 0);
      const { value } = race.field.rows.find((r) => r.isMine);
      for (const { call, pass, passed, slip } of race.choices) {
        const mySlip = chance(rough) * (call === 'calm' ? 0.5 : 1);
        assert.equal(slip, slippery ? Math.round(mySlip * 100) : null);
        if (slippery && call !== 'push') assert.equal(slip, race.nextSlip[call === 'calm' ? 'calm' : 'percent']);
        for (const [kind, near, got] of [['pass', race.ahead, pass], ['passed', race.behind, passed]]) {
          if (!near) {
            assert.equal(got, null);
            continue;
          }
          const theirs = race.field.rows.find((r) => r.name === near.name).value;
          const odds = naiveOdds({ i, weather, lead: value - theirs, nerve, slip: mySlip, rivalSlip: chance(50 + (theirs - 50) / 2), call });
          // 同じ秒なら自分が上
          const want = kind === 'pass' ? odds((sec) => sec <= -near.gapSec + 1e-9) : odds((sec) => sec > near.gapSec + 1e-9);
          assert.ok(Number.isInteger(got) && Math.abs(got - want) <= 0.5 + 1e-6, `${weather} ${race.next}区 ${call} ${kind}：${got}（${want}）`);
          seen[kind] += 1;
          if (slippery) seen.slip += 1;
        }
      }
    }, weather);
  }
  assert.ok(seen.pass > 300 && seen.passed > 300 && seen.slip > 20, JSON.stringify(seen));
});

test('おすすめは1つ：抜く − 抜かれる がいちばん大きい札。声なしとの差が2以内なら声なし。ただし、転倒の見込みが減るなら「落ち着け」。首位は、抜かれる見込みだけで決める。理由は、おすすめと食い違わない', () => {
  const seen = {};
  const check = (s, race) => {
    if (!race.ask) return;
    const { choices } = race;
    const plain = choices[1];
    const best = choices.filter((c) => c.best);
    assert.equal(best.length, 1);
    assert.ok(choices.every((c) => c.best || c.reason === null));
    const [{ call, pass, passed, slip, reason }] = best;
    const scoreOf = (c) => (c.pass || 0) - (c.passed || 0);
    const top = Math.max(...choices.map(scoreOf));
    const calm = choices[2];
    const saves = calm.slip !== null && calm.slip < plain.slip && scoreOf(plain) - scoreOf(calm) <= 2;
    if (top - scoreOf(plain) > 2) assert.equal(scoreOf(best[0]), top);
    else assert.equal(call, saves ? 'calm' : null);
    if (race.rank === 1 && call !== null && slip === null) assert.ok(passed < plain.passed);
    if (top - scoreOf(plain) <= 2 && saves) seen.saves = (seen.saves || 0) + 1;

    assert.ok(REASONS[call].includes(reason.key), `${call} ${reason.key}`);
    assert.deepEqual([reason.section.no, reason.section.name], [race.next, `${race.next}区`]);
    // 理由が言う数は、声なしより、かならずよくなっている
    if (['chase', 'steady'].includes(reason.key)) assert.ok(pass > plain.pass);
    if (['away', 'guard'].includes(reason.key)) assert.ok(passed < plain.passed);
    if (reason.key === 'slip') assert.ok(slip < plain.slip);
    if (call === 'calm') assert.equal(reason.key === 'slip', slip !== null);
    seen[reason.key] = (seen[reason.key] || 0) + 1;
    if (race.rank === 1) seen.first = (seen.first || 0) + 1;
    if (race.rank === 16) seen.last = (seen.last || 0) + 1;
  };
  walkRaces(60, check);
  const D = loadEngineFast();
  for (let seed = 1; seed <= 60; seed += 1) {
    let s = newGame(seed, D);
    for (let a = 1; a; ) {
      a = D.sim.choose(s, { recruit: 'type', policy: 'random', lineup: 'fit', call: 'advised' });
      if (!a) break;
      s = step(D, s, a).state;
      if (s.phase === 'race') check(s, D.season.view(s).race);
    }
  }
  for (const key of ['chase', 'away', 'steady', 'guard', 'slip', 'plain', 'first', 'last', 'saves']) assert.ok(seen[key] > 0, `${key}：${JSON.stringify(seen)}`);
});

test('見込みが当たる：1区のあとの全区間・3つの声で、晴れの日の見込みと実際の割合の差が、10%きざみの帯（500回以上）のどれも5pt以内', () => {
  const table = bands();
  eachOdds(1, 600, (row) => {
    if (row.weather === 'sunny') table.add(row.kind, row);
  });
  for (const kind of ['pass', 'passed']) {
    const rows = table.rows(kind).filter((b) => b.n >= 500);
    assert.ok(rows.length >= 7, `${kind}：${rows.length}`);
    for (const b of rows) assert.ok(Math.abs(b.expected - b.actual) <= 5, `${kind} ${b.from}%〜：見込み ${b.expected} 実際 ${b.actual}（${b.n}）`);
  }
});

test('効いた秒：声なしで同じ出来・同じアクシデントの数だったら、との差（負が速い）。声なしは null。走るまで、どこにも出ない', () => {
  const seen = { fast: 0, slow: 0, same: 0, slip: 0 };
  for (const weather of ['sunny', 'snow']) {
    walkRaces(20, (s, race, D) => {
      race.runs.forEach((run, i) => {
        assert.equal(run.time, runIn(s.day, s.members.find((m) => m.id === run.memberId), i).time);
        if (run.call === null) return assert.equal(run.callSec, null);
        const quiet = { ...s.day, calls: s.day.calls.map(() => null) };
        const without = runIn(quiet, s.members.find((m) => m.id === run.memberId), i);
        assert.equal(run.callSec, run.time - without.time);
        seen[run.callSec < 0 ? 'fast' : run.callSec > 0 ? 'slow' : 'same'] += 1;
        if (without.slipSec && !run.accident) seen.slip += 1;
      });
      if (race.done) return;
      const out = D.season.apply(s, { type: 'run', call: race.callsLeft ? 'calm' : null });
      assert.deepEqual(D.season.view(out.state).race.runs.at(-1), out.events[0].run);
      // まだ走っていない区間のぶんは、数えたものも出ない
      assert.equal((JSON.stringify(D.season.view(s)).match(/callSec/g) || []).length, race.runs.length);
    }, weather);
  }
  assert.ok(Object.values(seen).every((n) => n > 0), JSON.stringify(seen));
});

test('自動プレイの advised：聞かれた所で、いつもおすすめ。3回を超えず、足りなくもならない', () => {
  const calls = { push: 0, calm: 0, null: 0 };
  for (let seed = 1; seed <= 20; seed += 1) {
    let s = newGame(seed);
    for (;;) {
      const action = Dopa.sim.choose(s, { recruit: 'total', policy: 'random', lineup: 'fit', call: 'advised' });
      if (!action) break;
      if (action.type === 'run') {
        const { ask, next, choices, callsLeft } = Dopa.season.view(s).race;
        assert.equal(ask, [4, 5, 8].includes(next));
        assert.equal(action.call, ask ? choices.find((c) => c.best).call : null);
        assert.ok(!ask || callsLeft > 0);
        if (ask) calls[action.call] += 1;
      }
      s = step(Dopa, s, action).state;
    }
  }
  assert.ok(Object.values(calls).every((n) => n > 0), JSON.stringify(calls));
});
