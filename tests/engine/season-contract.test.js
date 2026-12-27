'use strict';
// 契約の判定と、契約のあいだに積み上がるもの（企画書7節、docs/api.md 7節 contract、D-010）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { randomChooser, play, at, force } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const newGame = (D, over = {}) => D.season.create({ seed: 1, mode: 'normal', school: { name: '青空大学', color: 'gold' }, ...over });

// 年ごとに結果を決め打ちにして進める。plan は 'win' | 'top3' | 'seed' | 'lose' | 'fail' を1年目から。
// → { D, s, v：最後の state と view, reviews：{ 年: 契約更新の view（評判で続投や解任も）と、その次の state } }。over.sales なら、毎年の夏に営業
const PLACES = { win: 1, top3: 3, seed: 8, lose: 16 };
function contractOf(plan, { sales = false, ...over } = {}) {
  const D = loadEngineFast();
  let s = newGame(D, over);
  const reviews = {};
  plan.forEach((kind, i) => {
    if (kind === 'fail') force.fail(D);
    else force.pass(D);
    s = play(D, s, {
      choose: (actions, x) => (sales && x.phase === 'train' && x.train.done === 1 ? actions.find((a) => a.place === 'sales') : actions[0]),
      until: (x) => x.year === i + 2 || x.phase === 'contract' || x.phase === 'race',
      visit: (before, a, { state }) => note(before, state),
    });
    if (s.phase !== 'race') return;
    // place − 1 校に負けて、残りに勝つ
    s = { ...s, day: { ...s.day, rivals: s.day.rivals.map((r, j) => ({ ...r, times: r.times.map(() => (j < PLACES[kind] - 1 ? 1 : 99999)) })) } };
    s = play(D, s, { until: (x) => x.year === i + 2 || x.phase === 'contract', visit: (before, a, { state }) => note(before, state) });
  });
  function note(before, state) {
    if (before.phase === 'review') reviews[before.year] = { view: D.season.view(before), before, after: state };
  }
  return { D, s, v: D.season.view(s), reviews };
}
const carryOf = (prestige) => ({ prestige, bestRank: null, records: new Array(8).fill(null) });
const times = (n, kind) => new Array(n).fill(kind);

test('終わり方3つ：10年務めて優勝があれば名将、なければ勇退。続けて2年落ちたら解任。10年目は、更新の画面を通らない', () => {
  const rows = [
    // [年ごとの結果, 終わり方, 言葉, クリア, 評判の動き（30 から）, 優勝, シード, 最高順位]
    [['lose', 'lose', 'win', ...times(7, 'lose')], 'legend', '名将', true, 12 + 9, 1, 1, 1],
    [times(10, 'win'), 'legend', '名将', true, 70, 10, 10, 1],
    [['lose', 'seed', 'top3', ...times(7, 'lose')], 'retired', '勇退', false, 4 + 7 + 8, 0, 2, 3],
    [[...times(5, 'lose'), 'fail', ...times(4, 'lose')], 'retired', '勇退', false, 9 - 8, 0, 0, 16],
    [['fail', 'fail'], 'dismissed', '解任', false, -16, 0, 0, null],
    [['lose', 'lose', 'fail', 'fail'], 'dismissed', '解任', false, 2 - 16, 0, 0, 16],
  ];
  for (const [plan, ending, endingLabel, cleared, delta, wins, seeds, bestRank] of rows) {
    const { D, s, v, reviews } = contractOf(plan, { carry: carryOf(30) });
    const c = v.contract;
    assert.equal(s.phase, 'contract', plan.join());
    assert.equal(s.ending, ending);
    assert.deepEqual([c.ending, c.endingLabel, c.cleared, c.wins, c.seeds, c.bestRank], [ending, endingLabel, cleared, wins, seeds, bestRank], plan.join());
    assert.deepEqual(c.prestige, { before: 30, delta, after: 30 + delta }, plan.join());
    assert.equal(v.prestige, 30 + delta);
    assert.deepEqual(c.years.map((y) => y.year), plan.map((_, i) => i + 1));
    assert.deepEqual(c.years.map((y) => y.ran), plan.map((k) => k !== 'fail'));
    assert.deepEqual(c.years, v.history);
    assert.equal(s.members.length, 12);
    assert.deepEqual(Object.keys(reviews).map(Number), plan.map((_, i) => i + 1).filter((y) => y < 10));
    assert.deepEqual([v.review, v.stake], [null, null]);
    assert.equal(D.save.checkpoint(s), null);
  }
});

test('10年目は、続けて落ちても勇退（優勝があれば名将）。来年の話はしない', () => {
  for (const [first, ending] of [['lose', 'retired'], ['win', 'legend']]) {
    const { D, s, v } = contractOf([first, ...times(7, 'lose'), 'fail', 'fail']);
    assert.deepEqual([s.year, s.failStreak, v.contract.ending], [10, 2, ending]);
    assert.ok(v.history[9].income === null && v.history[8].income > 0);
    const last = play(D, { ...s, phase: 'recruit' }, { until: () => true });
    assert.equal(D.season.view({ ...last, phase: 'qualifier' }).qualifier.dismissed, false);
    assert.equal(D.season.view({ ...last, phase: 'qualifier' }).qualifier.budget, null);
  }
});

test('優勝したあとでも、2年続けて落ちたら解任（D-010）。優勝の回数は残る。落ちても、次の年に突破すれば数えなおし', () => {
  const { v } = contractOf(['win', 'lose', 'fail', 'fail']);
  assert.deepEqual([v.contract.ending, v.contract.cleared, v.contract.wins, v.contract.bestRank], ['dismissed', false, 1, 1]);
  assert.equal(contractOf(['fail', 'lose', 'fail', 'lose', 'fail', ...times(5, 'lose')]).v.contract.ending, 'retired');
});

test('評判は 0〜100 に収まる。delta は実際に動いた数', () => {
  const moves = (plan, prestige) => contractOf(plan, { carry: carryOf(prestige) }).v.history.map((y) => [y.prestige.before, y.prestige.after]);
  assert.deepEqual(moves(['fail', 'fail'], 5), [[5, 0], [0, 0]]);
  assert.deepEqual(moves(['win', 'win'], 90), [[90, 100], [100, 100]]);
  const { reviews } = contractOf(['fail', 'win'], { carry: carryOf(3) });
  assert.deepEqual([reviews[1].view.review.reputation, reviews[2].view.review.reputation], [{ before: 3, delta: -3, after: 0 }, { before: 0, delta: 12, after: 12 }]);
});

test('契約の更新：評判・来年の予算・抜ける4年生・見通しが手で数えた値のとおり。送ると、そのとおりに動く。送るまでは、評判も部費も部員も「去年の区間」も動かない', () => {
  // 評判 34、スポンサーは 2社から。3年目に4位相当（ここでは8位）でシード権
  const plan = ['seed', 'top3', 'win', 'lose', 'fail', 'lose'];
  const { D, reviews } = contractOf(plan, { carry: carryOf(20) });
  const want = [
    // [成績, 順位, 評判の前, 後, 社数の前, 後, 評判の分, 成績の分, 収入, 落ちたら]
    ['seeded', 8, 20, 24, 2, 3, 12, 40, 212, 'free'],
    ['top3', 3, 24, 31, 3, 4, 15, 60, 255, 'free'],
    ['won', 1, 31, 43, 4, 5, 21, 80, 301, 'free'],
    ['ran', 16, 43, 44, 5, 5, 22, 20, 242, 'free'],
    ['failed', null, 44, 36, 5, 4, 18, 0, 198, 'must'],
    ['ran', 16, 36, 37, 4, 4, 18, 20, 218, 'free'],
  ];
  want.forEach(([result, rank, before, after, had, has, reputation, amount, income, stake], i) => {
    const { view, before: s, after: spring } = reviews[i + 1];
    const seniors = s.members.filter((m) => m.grade === 4);
    assert.deepEqual(view.review, {
      verdict: 'renewed', result, rank, reputation: { before, delta: after - before, after },
      budget: {
        income, sponsors: { before: had, after: has, max: 5 },
        items: [
          { key: 'base', label: '大学から', amount: 100 }, { key: 'reputation', label: '評判', amount: reputation },
          { key: 'result', label: '今年の成績', amount }, { key: 'sponsor', label: 'スポンサー', amount: 20 * has },
        ],
      },
      next: { year: i + 2, left: 9 - i, exempt: rank !== null && rank <= 8, leaves: seniors.map((m) => ({ memberId: m.id, name: m.name, section: s.day && s.day.lineup.includes(m.id) ? s.day.lineup.indexOf(m.id) + 1 : null })) },
    });
    assert.deepEqual(view.stake, { key: stake, reputation: after });
    // まだ動いていない
    assert.deepEqual([view.prestige, view.money.amount, view.money.sponsors, view.members.length, view.history.length], [before, s.money, had, 12, i]);
    assert.ok(!view.result && !view.qualifier && !view.race);
    const lineup = i ? reviews[i].before.day && reviews[i].before.day.lineup : null; // 去年の並び
    view.members.forEach((m) => assert.deepEqual(m.last && m.last.ran && m.last.section.no, lineup && m.grade > 1 ? lineup.includes(m.id) && lineup.indexOf(m.id) + 1 : null, '今年の並びではなく、去年の'));
    // 送ると動く
    assert.deepEqual([spring.phase, spring.year, spring.prestige, spring.money - s.money, spring.sponsors], ['recruit', i + 2, after, income, has]);
    assert.equal(spring.exempt, view.review.next.exempt, '更新の画面で言ったとおり');
    const row = spring.history[i];
    assert.deepEqual([row.prestige, row.income, row.spared], [{ before, after }, income, false]);
    assert.equal(D.season.view(spring).recruit.candidates.length, 6);
  });
  assert.ok(reviews[1].view.review.next.leaves.some((m) => m.section !== null) && reviews[5].view.review.next.leaves.every((m) => m.section === null));
});

test('評判で続投：続けて2年落ちた年の評判（画面に出ていた数）が 40 以上なら、20 使って続く。39 なら解任。続けて落ちるたびに、同じように見る', () => {
  // 1年目の落選で −8。だから、2年目に 40 で迎えるのは 48 から
  const spared = contractOf(['fail', 'fail', 'lose'], { carry: carryOf(48) });
  const { review, stake } = spared.reviews[2].view;
  assert.deepEqual([review.verdict, review.reputation, review.budget.items.map((x) => x.amount)], ['spared', { before: 40, delta: -28, after: 12 }, [100, 6, 0, 0]]);
  assert.deepEqual(stake, { key: 'must', reputation: 12 });
  assert.deepEqual([spared.s.history[1].spared, spared.s.history[1].prestige, spared.s.failStreak, spared.s.year], [true, { before: 40, after: 12 }, 0, 4]);
  assert.deepEqual(spared.reviews[1].view.stake, { key: 'spare', reputation: 40 });

  const over = contractOf(['fail', 'fail'], { carry: carryOf(47) });
  assert.deepEqual(over.reviews[1].view.stake, { key: 'must', reputation: 39 });
  assert.deepEqual([over.reviews[2].view.review.verdict, over.reviews[2].view.review.reputation, over.reviews[2].view.review.budget, over.reviews[2].view.review.next], ['dismissed', { before: 39, delta: -8, after: 31 }, null, null]);
  assert.equal(over.reviews[2].view.stake, null);
  assert.deepEqual([over.s.phase, over.s.ending, over.v.contract.prestige], ['contract', 'dismissed', { before: 47, delta: -16, after: 31 }]);

  // 3年続けて落ちても、まだ 40 以上ならもう1年。その次は解任
  const again = contractOf(['fail', 'fail', 'fail', 'fail'], { carry: carryOf(100) });
  assert.deepEqual(Object.values(again.reviews).map(({ view }) => [view.review.verdict, view.review.reputation.after, view.failStreak]), [['renewed', 92, 1], ['spared', 64, 2], ['spared', 36, 3], ['dismissed', 28, 4]]);
});

test('見通し（stake）：毎年の春から、落ちたらどうなるかが見える。落ちたあとも、今年のうちは同じ。突破したら（免除の年も）free。言ったとおりになる', () => {
  const seen = {};
  const D = loadEngineFast();
  D.config.qualifier.line = 58; // 予選会に落ちる年を多くする
  for (let seed = 1; seed <= 250; seed += 1) {
    let spring = null;
    play(D, newGame(D, { seed, carry: carryOf((seed * 7) % 101) }), {
      choose: randomChooser(D, seed),
      visit: (s, a, { state }) => {
        const { stake } = D.season.view(state, { lazy: true });
        if (s.phase === 'recruit') spring = D.season.view(s, { lazy: true }).stake;
        const passed = state.exempt || (state.qualifier && state.qualifier.passed);
        if (!['review', 'contract', 'recruit'].includes(state.phase)) assert.deepEqual(stake, passed ? { ...spring, key: 'free' } : spring, `${state.phase}`);
        if (state.phase !== 'review' || state.day) return;
        const { verdict } = D.season.view(state).review;
        assert.equal(verdict, { free: 'renewed', spare: 'spared', must: 'dismissed' }[spring.key]);
        seen[verdict] = (seen[verdict] || 0) + 1;
      },
    });
  }
  assert.ok(['renewed', 'spared', 'dismissed'].every((key) => seen[key] > 15), JSON.stringify(seen));
});

test('年の記録：走った年と落ちた年', () => {
  const { v } = contractOf(['win', 'lose', 'fail', ...times(7, 'lose')]);
  const [win, lose, fail] = v.contract.years;
  assert.deepEqual([win.rank, win.outRank, win.backRank, win.seeded, win.won, win.prizes, win.handoffsLost], [1, 1, 1, true, true, 8, 0]);
  assert.deepEqual([win.exempt, win.qualifier.passed], [false, true]);
  assert.deepEqual([lose.exempt, lose.qualifier], [true, null], '優勝の翌年は免除');
  assert.deepEqual([lose.rank, lose.seeded, lose.won, lose.prizes], [16, false, false, 0]);
  assert.equal(lose.handoffsLost, 3, '復路の3つの中継所だけ');
  assert.deepEqual(fail, {
    year: 3, exempt: false, qualifier: fail.qualifier, ran: false, rank: null, outRank: null, backRank: null,
    seeded: false, won: false, prizes: 0, records: 0, handoffsLost: 0,
    prestige: { before: 13, after: 5 }, income: 162, spared: false,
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
        assert.deepEqual(runner.prizes[runner.prizes.length - 1], { year: before.year, section: run.section, time: run.time, isRecord: run.isRecord, weather: run.weather });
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
  assert.equal(total.prizes, 80);
  assert.ok(total.records > 6 && total.records < 80);
  assert.deepEqual(s.records[1], carried[1], '破れなかった記録はそのまま');
});

test('名鑑に入る卒業生：この契約で卒業した、区間賞のある部員だけ（最後の年と解任の年の4年生を含む）', () => {
  let dismissedWithPrize = 0;
  for (const plan of [['win', 'lose', 'win', ...times(7, 'lose')], ['win', 'lose', 'fail', 'fail']]) {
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
        until: (x) => x.year === i + 2 || x.phase === 'contract',
        choose: randomChooser(D, i),
        visit: (before, a, { events }) => {
          if (events.some((e) => e.type === 'graduated')) graduated.push(...before.members.filter((m) => m.grade === 4));
        },
      });
    }
    assert.equal(s.phase, 'contract');
    assert.equal(graduated.length, 3 * plan.length);
    const want = graduated.filter((m) => m.prizes.length > 0);
    const { alumni } = D.season.view(s).contract;
    assert.ok(want.length > 0 && want.length < graduated.length);
    assert.deepEqual(alumni, want.map((m) => ({
      id: m.id, name: m.name, school: { name: '青空大学', color: 'gold' }, mode: 'easy',
      sections: D.member.viewSuits(m.type),
      total: Math.floor(D.member.total(m)), rank: D.util.rankOf(D.member.total(m)), prizes: m.prizes,
      titles: D.member.titles(m.prizes),
    })));
    if (plan[3] === 'fail') dismissedWithPrize = graduated.slice(6).filter((m) => m.prizes.length > 0).length;
  }
  assert.ok(dismissedWithPrize > 0, '落ちた年に卒業した部員も、前に取った区間賞があれば入る');
});
