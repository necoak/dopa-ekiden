'use strict';
// バランス検証の数え方（持ち主：qa）：tools/sim.mjs の I1〜I15 の表の値と合否を、少ない人数でイベントから別に数えて突き合わせる（組の中身は企画書11節の条件の文から組む）。
// 道具は sim-kit.js。3本に分けてある（H-036）。

const test = require('node:test');
const {
  assert, path, spawnSync, ROOT, sum, count, ADVISED, FIXED, GROUPS_DOC, tally, winsOf, meanOfList, seOfPull, perYear, gapOf, ratioOf, sameNumbers,
} = require('./sim-kit.js');

test('tools/sim.mjs の I1〜I15 の実測と合否が、イベントから別に数えた値と合う（おすすめのままの人と雪を測る人は60人、ほかの組は24人）', () => {
  const N = 24;
  const FROM = 2000;
  const setup = { famed: { prestige: 100 }, easy: { mode: 'easy' } };
  const g = Object.fromEntries(GROUPS_DOC.map(([key, over]) => {
    const { mode = 'normal', prestige = 0 } = setup[key] || {};
    const n = key === 'advised' || key === 'silent' ? N * 2.5 : N; // 1つの数で線を見る2組は 2.5倍（1600 → 4000 の比）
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
  // 標準誤差の上限 0.03倍（docs/backlog.md「段2の不変条件と、自動プレイ」）
  put('I13', [upset, upsetSe, snowy.m, sunny.m], upsetSe <= 0.03 && upset >= 1.4 - 1e-9);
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
