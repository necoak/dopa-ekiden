'use strict';
// 改造の段2（コミット 62ab55f）で保存した途中の契約（state の版4）が、読めて、最後まで続けられる（docs/api.md 11.3節「state と保存」、T-631 完了条件7）。
//
// tests/helpers/save-stage2.json は、そのコミットのエンジンで作った本物の保存。profile（名鑑20人）は1つにまとめ、runs に途中の契約が1行に1つ。
// 1〜4年目の春を50通りずつ。シードは 5001 から順に、5の倍数は接待、3の倍数は profile の carry つき。
// 決め方は、シードを4で割った余りの順に { type・random・forecast・snow・morning }、{ pace・distance・fit・smart }、{ random・hill・random・push }、{ mark・tune・fit・none }（勧誘・方針・並べ方・声・朝の入れ替え）。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadEngineFast } = require('../helpers/engine.js');
const { randomChooser, play, at, deepFreeze } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const { save, season } = Dopa;
const { format, profile, runs } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'helpers', 'save-stage2.json'), 'utf8'));
const textOf = (run) => JSON.stringify({ format, profile, run });

// 企画書7節「部費とスポンサー」と「評判」を手で書き直したもの：終わった年の成績 → [スポンサーの増減, 収入, 評判の動き]
function byHand(start, history) {
  let sponsors = 1;
  let prestige = start;
  let income = 120 + Math.floor(start / 2);
  const rows = history.map(({ ran, rank }) => {
    const [change, amount, move] = !ran ? [-1, 0, -8] : rank === 1 ? [2, 80, 12] : rank <= 3 ? [1, 60, 7] : rank <= 8 ? [1, 40, 4] : [0, 20, 1];
    const before = prestige;
    prestige = Math.min(100, Math.max(0, prestige + move));
    sponsors = Math.min(5, Math.max(0, sponsors + change));
    income = 100 + Math.floor(prestige / 2) + amount + 20 * sponsors;
    return { prestige: { before, after: prestige }, income, spared: false };
  });
  return { sponsors, prestige, money: income, rows };
}

test('版4 の途中の契約200通りが broken: false で読め、部費・スポンサー・評判が手で数えた値と合い、ほかは1文字も変わらない', () => {
  const years = {};
  const reputations = new Set();
  const amounts = new Set();
  const counts = new Set();
  for (const old of runs) {
    assert.equal(old.v, 4);
    const { profile: kept, run, broken } = save.unpack(textOf(old));
    assert.equal(broken, false);
    assert.equal(JSON.stringify(kept), JSON.stringify(profile), '名鑑・記録・評判');
    const want = byHand(old.prestige, old.history);
    assert.deepEqual([run.prestigeStart, run.prestige], [old.prestige, want.prestige]);
    assert.deepEqual(run.history, old.history.map((y, i) => ({ ...y, ...want.rows[i] })));
    reputations.add(want.prestige);
    assert.deepEqual([run.v, run.money, run.sponsors], [5, want.money, want.sponsors], JSON.stringify(old.history));
    assert.deepEqual(run.train, { done: 0, base: null, last: null, teamDelta: old.train.teamDelta });
    assert.deepEqual(run.menus, {}, '個人メニューは、まだだれも替えていない');
    assert.equal(run.lastRanks, null, '去年の区間順位は残っていない（区間だけ出る）');
    const same = ({ v, money, sponsors, train, lastRanks, menus, prestige, prestigeStart, history, ...rest }) => JSON.stringify(rest);
    assert.equal(same(run), same(old));
    // 版5 で書き直して読んでも同じ
    assert.deepEqual(save.unpack(save.pack({ profile: kept, run })), { profile: kept, run, broken: false });
    assert.deepEqual(season.view(run).money, { amount: want.money, sponsors: want.sponsors, sponsorsMax: 5 });
    years[run.year] = (years[run.year] || 0) + 1;
    amounts.add(want.money);
    counts.add(want.sponsors);
  }
  assert.deepEqual(years, { 1: 50, 2: 50, 3: 50, 4: 50 });
  assert.ok(reputations.size > 10, `${[...reputations]}`);
  assert.ok(amounts.size >= 8 && [0, 1, 2, 3, 4, 5].every((n) => counts.has(n)), `${[...amounts]} ${[...counts]}`);
});

test('読み替えた契約は、4年目でも終わらず、どれも最後（多くは10年目）まで進める。次の春の保存も、往復で同じ', () => {
  let full = 0;
  runs.forEach((old, i) => {
    const { run } = deepFreeze(save.unpack(textOf(old)));
    const choose = randomChooser(Dopa, i);
    {
      const next = play(Dopa, run, { choose, until: (s) => s.phase === 'contract' || at('recruit', run.year + 1)(s) });
      if (next.phase === 'recruit') assert.deepEqual(save.unpack(save.pack({ profile, run: next })), { profile, run: next, broken: false });
    }
    const end = play(Dopa, run, { choose });
    assert.equal(end.phase, 'contract');
    assert.equal(save.settle(profile, end).contracts, profile.contracts + 1);
    if (end.ending === 'dismissed') assert.ok(end.failStreak >= 2);
    else {
      assert.equal(end.year, 10);
      full += 1;
    }
  });
  assert.ok(full > 100, `${full}`);
});

test('読み替えは、ほかの壊れたデータを直さない：おかしな所があれば run は null で broken: true。例外は投げない', () => {
  const good = runs.find((r) => r.year === 3);
  const cases = {
    版が3: { v: 3 },
    版が文字列: { v: '4' },
    練習がない: { train: null },
    練習が途中: { train: { ...good.train, done: 1 } },
    成績がない: { history: undefined },
    成績が配列でない: { history: { length: 2 } },
    成績の中身がない: { history: [null, null] },
    成績の順位が文字列: { history: good.history.map((y) => ({ ...y, rank: '1' })) },
    評判がない: { prestige: undefined },
    評判が文字列: { prestige: '40' },
    成績が足りない: { history: good.history.slice(1) },
    知らない天候の区間賞: { members: good.members.map((m) => ({ ...m, prizes: [{ year: 1, section: 1, time: 3700, isRecord: false, weather: 'fog' }] })) },
  };
  for (const [name, change] of Object.entries(cases)) {
    assert.deepEqual(save.unpack(textOf({ ...good, ...change })), { profile, run: null, broken: true }, name);
  }
  // 版だけを 5 にしたもの（部費がない）は、版5 としては読めない
  assert.deepEqual(save.unpack(textOf({ ...good, v: 5 })), { profile, run: null, broken: true });
  // profile に直した所があれば、run を読み替えても broken: true のまま
  const fixed = save.unpack(JSON.stringify({ format, profile: { ...profile, prestige: 999 }, run: good }));
  assert.deepEqual([fixed.broken, fixed.run.v], [true, 5]);
});
