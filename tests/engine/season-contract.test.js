'use strict';
// 契約の判定と、契約のあいだに積み上がるもの（企画書7節、docs/api.md 7節 contract、D-010）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { randomChooser, play, at, force } = require('../helpers/season.js');

const newGame = (D, over = {}) => D.season.create({ seed: 1, mode: 'normal', school: { name: '青空大学', color: 'gold' }, ...over });

// 年ごとに結果を決め打ちにして、契約の終わりまで進める。plan は 'win' | 'seed' | 'lose' | 'fail' を1年目から
function contractOf(plan, over = {}) {
  const D = loadEngineFast();
  let s = newGame(D, over);
  plan.forEach((kind, i) => {
    if (kind === 'fail') force.fail(D);
    else force.pass(D);
    if (kind === 'win') force.win(D);
    if (kind === 'lose' || kind === 'seed') force.lose(D);
    // 7校に負けて8校に勝つ：8位
    const until = (x) => x.year === i + 2 || x.phase === 'contract';
    if (kind === 'seed') {
      s = play(D, s, { until: (x) => until(x) || x.phase === 'race' });
      if (s.phase === 'race') s = { ...s, day: { ...s.day, rivals: s.day.rivals.map((r, j) => ({ ...r, times: r.times.map(() => (j < 7 ? 1 : 99999)) })) } };
    }
    s = play(D, s, { until });
  });
  return { D, s, v: D.season.view(s) };
}

test('終わり方4つ：名将・続投の打診・任期満了・解任。名門度は1回だけ動く', () => {
  const rows = [
    // [年ごとの結果, 終わり方, 言葉, クリア, 名門度の動き, 優勝, シード, 最高順位]
    [['lose', 'lose', 'win', 'lose'], 'legend', '名将', true, 20, 1, 1, 1],
    [['win', 'win', 'win', 'win'], 'legend', '名将', true, 20, 4, 4, 1],
    [['lose', 'seed', 'lose', 'lose'], 'renewal', '続投の打診', false, 8, 0, 1, 8],
    [['lose', 'fail', 'lose', 'fail'], 'expired', '任期満了', false, 3, 0, 0, 16],
    [['fail', 'fail'], 'dismissed', '解任', false, -5, 0, 0, null],
    [['lose', 'lose', 'fail', 'fail'], 'dismissed', '解任', false, -5, 0, 0, 16],
  ];
  for (const [plan, ending, endingLabel, cleared, delta, wins, seeds, bestRank] of rows) {
    const { s, v } = contractOf(plan, { carry: { prestige: 30, bestRank: null, records: new Array(8).fill(null) } });
    const c = v.contract;
    assert.equal(s.phase, 'contract', plan.join());
    assert.equal(s.ending, ending);
    assert.deepEqual([c.ending, c.endingLabel, c.cleared, c.wins, c.seeds, c.bestRank], [ending, endingLabel, cleared, wins, seeds, bestRank], plan.join());
    assert.deepEqual(c.prestige, { before: 30, delta, after: 30 + delta });
    assert.deepEqual(c.years.map((y) => y.year), plan.map((_, i) => i + 1));
    assert.deepEqual(c.years.map((y) => y.ran), plan.map((k) => k !== 'fail'));
    assert.deepEqual(c.years, v.history);
  }
});

test('優勝したあとでも、2年続けて落ちたら解任（D-010）。優勝の回数は残る', () => {
  const { v } = contractOf(['win', 'lose', 'fail', 'fail']);
  assert.deepEqual([v.contract.ending, v.contract.cleared, v.contract.wins, v.contract.bestRank], ['dismissed', false, 1, 1]);
});

test('落ちても、次の年に突破すれば数えなおし。2年目の終わりに解任なら、その時点で終わる', () => {
  assert.equal(contractOf(['fail', 'lose', 'fail', 'lose']).v.contract.ending, 'expired');
  const { s } = contractOf(['fail', 'fail']);
  assert.deepEqual([s.year, s.history.length, s.members.length], [2, 2, 12]);
});

test('名門度は 0〜100 に収まる。delta は実際に動いた数', () => {
  const at0 = contractOf(['fail', 'fail']).v.contract.prestige;
  assert.deepEqual(at0, { before: 0, delta: 0, after: 0 });
  const carry = { prestige: 90, bestRank: 3, records: new Array(8).fill(null) };
  assert.deepEqual(contractOf(['win', 'win', 'win', 'win'], { carry }).v.contract.prestige, { before: 90, delta: 10, after: 100 });
});

test('年の記録：走った年と落ちた年', () => {
  const { v } = contractOf(['win', 'lose', 'fail', 'lose']);
  const [win, lose, fail] = v.contract.years;
  assert.deepEqual([win.rank, win.outRank, win.backRank, win.seeded, win.won, win.prizes, win.handoffsLost], [1, 1, 1, true, true, 8, 0]);
  assert.deepEqual([win.exempt, win.qualifier.passed], [false, true]);
  assert.deepEqual([lose.exempt, lose.qualifier], [true, null], '優勝の翌年は免除');
  assert.deepEqual([lose.rank, lose.seeded, lose.won, lose.prizes], [16, false, false, 0]);
  assert.equal(lose.handoffsLost, 6, '4区から5区は数えない');
  assert.deepEqual(fail, {
    year: 3, exempt: false, qualifier: fail.qualifier, ran: false, rank: null, outRank: null, backRank: null,
    seeded: false, won: false, prizes: 0, records: 0, handoffsLost: 0,
  });
  assert.equal(fail.qualifier.passed, false);
});

test('最高順位の更新：carry とこの契約の終わった年より上のときだけ。初めて走った年も更新', () => {
  const bests = (plan, bestRank) => {
    const D = loadEngineFast();
    const out = [];
    let s = newGame(D, { carry: { prestige: 0, bestRank, records: new Array(8).fill(null) } });
    for (const kind of plan) {
      force.pass(D);
      force[kind](D);
      s = play(D, s, { until: at('result') });
      out.push(D.season.view(s).result.newBestRank);
      s = play(D, s, { until: (x) => x.phase !== 'result' });
    }
    return out;
  };
  assert.deepEqual(bests(['lose', 'lose', 'win', 'win'], null), [true, false, true, false]);
  assert.deepEqual(bests(['lose', 'win', 'win', 'lose'], 5), [false, true, false, false]);
  assert.deepEqual(bests(['win', 'win'], 1), [false, false]);
});

test('区間賞は部員に、区間新は記録に残る。次の年の区間新は、書き換わった記録と比べる', () => {
  const D = loadEngineFast();
  force.pass(D);
  force.win(D);
  const first = [3660, 3945, 3585, 4170, 3465, 3675, 4245, 4020]; // 企画書6節の表：記録の最初の値
  // 1区は最初の値、2区は速すぎて破れない記録、ほかは必ず破れる記録
  const holder = { name: '前の 人', school: '前の大学' };
  const carried = [null, { time: 1, holder }, ...new Array(6).fill({ time: 99999, holder })];
  let s = newGame(D, { carry: { prestige: 0, bestRank: null, records: carried } });
  let total = { prizes: 0, records: 0 };
  const best = [first[0], 1, ...new Array(6).fill(99999)];
  s = play(D, s, {
    visit: (before, a, { state, events }) => {
      if (a.type === 'run') {
        const { run } = events[0];
        const i = run.section - 1;
        assert.equal(run.isPrize, true);
        assert.equal(run.isRecord, run.time < best[i], `${before.year}年目 ${run.section}区`);
        const runner = state.members.find((m) => m.id === run.memberId);
        assert.deepEqual(runner.prizes[runner.prizes.length - 1], { year: before.year, section: run.section, time: run.time, isRecord: run.isRecord });
        assert.equal(D.season.view(state).members.find((m) => m.id === run.memberId).prizes, runner.prizes.length);
        if (run.isRecord) {
          best[i] = run.time;
          assert.deepEqual(state.records[i], { time: run.time, holder: { name: run.name, school: '青空大学' } });
        } else assert.deepEqual(state.records[i], before.records[i]);
        total = { prizes: total.prizes + 1, records: total.records + (run.isRecord ? 1 : 0) };
      }
    },
  });
  const c = D.season.view(s).contract;
  assert.deepEqual([c.prizes, c.records], [total.prizes, total.records]);
  assert.equal(total.prizes, 32);
  assert.ok(total.records > 6 && total.records < 32);
  assert.deepEqual(s.records[1], carried[1], '破れなかった記録はそのまま');
});

test('名鑑に入る卒業生：この契約で卒業した、区間賞のある部員だけ（最後の年と解任の年の4年生を含む）', () => {
  let dismissedWithPrize = 0;
  for (const plan of [['win', 'lose', 'win', 'win'], ['win', 'lose', 'fail', 'fail']]) {
    const D = loadEngineFast();
    const over = { mode: 'easy' };
    let s = newGame(D, over);
    const graduated = [];
    for (const [i, kind] of plan.entries()) {
      if (kind === 'fail') force.fail(D);
      else {
        force.pass(D);
        force[kind](D);
      }
      s = play(D, s, {
        until: (x) => x.year === i + 2,
        choose: randomChooser(D, i),
        visit: (before, a, { events }) => {
          if (events.some((e) => e.type === 'graduated')) graduated.push(...before.members.filter((m) => m.grade === 4));
        },
      });
    }
    assert.equal(s.phase, 'contract');
    assert.equal(graduated.length, 12);
    const want = graduated.filter((m) => m.prizes.length > 0);
    const { alumni } = D.season.view(s).contract;
    assert.ok(want.length > 0 && want.length < 12);
    assert.deepEqual(alumni, want.map((m) => ({
      id: m.id, name: m.name, school: { name: '青空大学', color: 'gold' }, mode: 'easy',
      sections: D.member.viewSuits(m.type), type: D.member.viewType(m.type), specialty: D.member.viewType(m.type), // type・specialty は古い項目の別名
      total: Math.floor(D.member.total(m)), rank: D.util.rankOf(D.member.total(m)), prizes: m.prizes,
    })));
    if (plan[3] === 'fail') dismissedWithPrize = graduated.slice(6).filter((m) => m.prizes.length > 0).length;
  }
  assert.ok(dismissedWithPrize > 0, '落ちた年に卒業した部員も、前に取った区間賞があれば入る');
});
