'use strict';
// 自動プレイとバランス検証（持ち主：qa）。企画書11節、docs/backlog.md「自動プレイの決め方」、docs/api.md 9.5節から書く。
//
// - 決め方：Dopa.sim.choose の操作を、このファイルで決め方の表から書いた選びと1手ずつ突き合わせる
// - 数え方：tools/sim.mjs の I1〜I10 の表の値と合否を、少ない人数でイベントから別に数えて突き合わせる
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
const BASE = { recruit: 'rumor', policy: 'random', lineup: 'fit', call: 'none' };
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

test('決め方の表のとおり：勧誘・並べ方（fit は別の解き方の最小と一致）・声。60契約', () => {
  const seen = { fit: 0, push: 0, calm: 0, waited: 0 };
  for (let seed = 1; seed <= 60; seed += 1) {
    const ai = { ...BASE, call: seed % 3 === 0 ? 'push' : 'smart' };
    let state = game.create({ seed: 7000 + seed, mode: seed % 4 ? 'normal' : 'easy' });
    while (state.phase !== 'contract') {
      const v = game.view(state);
      const action = D.sim.choose(state, ai);
      if (v.phase === 'recruit') {
        const stars = v.recruit.candidates.slice().sort((a, b) => b.stars - a.stars || a.index - b.index).slice(0, 3);
        assert.deepEqual(action.picks.slice().sort(), stars.map((c) => c.index).sort());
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
        const { next, callsLeft, rank, lineup } = v.race;
        let want = null;
        if (callsLeft > 0 && ai.call === 'push') want = 'push';
        else if (callsLeft > 0 && rank === 1 && next >= 6) want = 'calm';
        else if (callsLeft > 0 && rank !== null && rank > 1 && next >= 2) {
          const nerve = (l) => v.members.find((m) => m.id === l.memberId).abilities.find((a) => a.key === 'nerve').value;
          const mine = nerve(lineup.find((l) => l.section === next));
          const higher = lineup.filter((l) => l.section > next && nerve(l) > mine).length;
          if (mine >= 40 && higher < callsLeft) want = 'push';
          else seen.waited += 1;
        }
        assert.equal(action.call, want, `seed ${seed} ${v.year}年目 ${next}区`);
        if (want) seen[want] += 1;
        assert.equal(D.sim.choose(state, { ...ai, call: 'none' }).call, null);
      }
      state = game.apply(state, action).state;
    }
  }
  assert.ok(seen.fit > 80 && seen.push > 100 && seen.calm > 5 && seen.waited > 50, JSON.stringify(seen));
});

// 1契約を、イベントだけから数える
function count(seed, mode, prestige, ai) {
  let state = game.create({ seed, mode, carry: { prestige } });
  const row = { win: false, seeded: false, dismissed: false, failedFirst: false, ranks: [], years: [] };
  let spins = { train: 0, qualify: 0, run: 0, exempt: false, failed: false };
  const close = () => row.years.push(spins);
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
      if (e.type === 'raceFinished') {
        row.win = row.win || e.rank === 1;
        row.seeded = row.seeded || e.rank <= 8;
        row.ranks.push({ year: row.years.length + 1, rank: e.rank });
      }
      if (e.type === 'yearStarted') {
        close();
        spins = { train: 0, qualify: 0, run: 0, exempt: e.exempt, failed: false };
      }
      if (e.type === 'contractEnded') {
        row.dismissed = e.ending === 'dismissed';
        close();
      }
    }
  }
  return row;
}

test('tools/sim.mjs の I1〜I10 の実測と合否が、イベントから別に数えた値と合う（80人、ほかの組は20人）', () => {
  const N = 80;
  const FROM = 2000;
  const run = (n, over = {}) => Array.from({ length: n }, (_, i) => count(FROM + i, over.mode || 'normal', over.prestige || 0, { ...BASE, ...over.ai }));
  const fit = run(N);
  const smart = run(N, { ai: { call: 'smart' } });
  const push = run(N, { ai: { call: 'push' } });
  const random = run(N / 4, { ai: { lineup: 'random' } });
  const famous = run(N / 4, { prestige: 100 });
  const easy = run(N / 4, { mode: 'easy' });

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
  const vsNone = paired(smart, fit);
  const vsPush = paired(smart, push);
  const diff = ({ m, se }) => `${pt(m)}（±${(se * 100).toFixed(2)}）`;
  const inside = (x, lo, hi) => x >= lo && x <= hi;
  const byYear = [1, 2, 3, 4].map((y) => place(fit, y));
  const skill = place(random) - place(fit);
  // I5・I9 の合否は、道具と同じく整数のまま決める（小数を引くと、ちょうどの差が足りなく見えることがある）
  const rankSum = (rows) => [sum(rows.flatMap((r) => r.ranks).map((x) => x.rank)), rows.flatMap((r) => r.ranks).length];
  const [fitRankSum, fitRuns] = rankSum(fit);
  const [anyRankSum, anyRuns] = rankSum(random);
  const skillOk = anyRankSum * fitRuns - fitRankSum * anyRuns >= 3 * fitRuns * anyRuns; // でたらめの平均 − 合う区間の平均 ≧ 3位
  const winners = (rows) => rows.filter((r) => r.win).length;
  const gapOk = 5 * (winners(easy) * fit.length - winners(fit) * easy.length) >= fit.length * easy.length; // 差 ≧ 20pt ＝ 1/5
  const groups = [fit, smart, push, random, famous, easy];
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
    I6: [byYear.map((x) => x.toFixed(2)).join(' → '), byYear.every((x, i) => i === 0 || x < byYear[i - 1])],
    I7: [`声なしに ${diff(vsNone)} / いつも行け！に ${diff(vsPush)}`, Math.max(vsNone.se, vsPush.se) <= 0.003 && vsNone.m >= 0.01 && vsPush.m >= 0.01],
    I8: [pct(rate(famous, 'win')), inside(rate(famous, 'win'), 0.35, 0.55) && rate(famous, 'win') > rate(fit, 'win')],
    I9: [`接待 ${pct(rate(easy, 'win'))} / 差 ${pt(rate(easy, 'win') - rate(fit, 'win'))}`, gapOk],
  };

  const out = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), '--n', String(N), '--seed-from', String(FROM)], { encoding: 'utf8' }).stdout;
  const table = new Map(out.split('\n').filter((l) => /^\| I\d/.test(l)).map((l) => l.split('|').map((c) => c.trim())).map((c) => [c[1], c]));
  assert.deepEqual([...table.keys()], Array.from({ length: 10 }, (_, i) => `I${i + 1}`));
  assert.match(out, new RegExp(`結果: ${[...Object.values(want).map(([, ok]) => ok), true].filter(Boolean).length}/10 合格\n$`));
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
const person = ({ wins = 0, ranks = [7, 6, 5, 4], spins = null } = {}) => ({
  wins,
  years: ranks.map((rank, i) => {
    const exempt = i > 0 && rank !== null && ranks[i - 1] !== null && ranks[i - 1] <= 8;
    const own = rank === null ? 4 : exempt ? 11 : 12;
    return { year: i + 1, exempt, passed: exempt ? null : rank !== null, ran: rank !== null, rank, spins: spins && spins[i] !== undefined ? spins[i] : own };
  }),
});
// 組ごとの行と、数え上げた値。stats は条件ごとに書き換えて使う
function material(over = {}) {
  const full = () => Array.from({ length: 10000 }, () => person());
  const rows = { fit: full(), smart: full(), push: full(), random: [person({ ranks: [null, 9, 7, 6] })], prestige: [person()], easy: [person()], ...over };
  const base = { winRate: 0.15, noSeedRate: 0.1, dismissedRate: 0.05, firstQualifierFailRate: 0.25, meanRank: 6, meanRankByYear: [7, 6, 5, 4], unfinished: 0, spinsOk: true };
  const stats = Object.fromEntries(Object.keys(rows).map((key) => [key, { ...base }]));
  stats.prestige.winRate = 0.45;
  return { rows, stats };
}

test('I1〜I10 の番号と目標の文字は、企画書11節の表と同じ', async () => {
  const { judge } = await judgeTool();
  const { rows, stats } = material();
  const got = judge(rows, stats).results;
  const want = docRows();
  assert.deepEqual(want.map((r) => r.id), Array.from({ length: 10 }, (_, i) => `I${i + 1}`));
  assert.deepEqual(got.map((r) => r.id), want.map((r) => r.id));
  for (let i = 0; i < 9; i += 1) assert.equal(got[i].target, want[i].target, got[i].id);
  // I10 は、表の目標が「ちょうど」で、数は条件の文にある
  assert.equal(want[9].target, 'ちょうど');
  const [, a, b, c] = want[9].condition.match(/予選会ありで(\d+)回・なしで(\d+)回（予選落ちの年は(\d+)回）/);
  assert.equal(got[9].target, `${a}・${b}・${c} ちょうど`);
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

test('I6 は毎年よくなるときだけ。I7 は差が2つとも 1pt以上で、標準誤差が 0.3pt 以下のときだけ', async () => {
  const { judge } = await judgeTool();
  for (const [byYear, ok] of [[[7, 6, 5, 4], true], [[7, 6, 6, 4], false], [[7, 6, 5, 5.01], false], [[7, 6, 5, null], false]]) {
    const { rows, stats } = material();
    stats.fit.meanRankByYear = byYear;
    assert.equal(judge(rows, stats).results[5].ok, ok, JSON.stringify(byYear));
  }
  const winners = (n, size = 10000) => Array.from({ length: size }, (_, i) => person({ wins: i < n ? 1 : 0 }));
  for (const [smart, fit, push, size, ok] of [
    [1100, 1000, 1000, 10000, true], // どちらも ちょうど 1pt
    [1099, 1000, 999, 10000, false], // 声なしに 0.99pt
    [1100, 1000, 1001, 10000, false], // いつも行け！に 0.99pt
    [30, 10, 10, 100, false], // 差は大きいが、人が少なくて標準誤差が足りない
    [112, 100, 100, 1000, false], // 差は 1.2pt でも、標準誤差が 0.34pt
  ]) {
    const { rows, stats } = material({ smart: winners(smart, size), fit: winners(fit, size), push: winners(push, size) });
    assert.equal(judge(rows, stats).results[6].ok, ok, `${smart}・${fit}・${push} / ${size}`);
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
    const { rows, stats } = material({ fit, smart: fit, push: fit, random, easy });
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
    const rows = { fit: only([9, 9]), smart: only([9, 9]), push: only([9, 9]), random, prestige: only([9, 9]), easy: only([9, 9]) };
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

// ---- H-012：AI の抽選は名前に依らない（api.md 9.5節・11.1節、backlog の T-603 の4） ----

const LOTTERY = { recruit: 'random', policy: 'random', lineup: 'random', call: 'none' };

test('H-012：姓と名の一覧を入れ替えても、Dopa.sim.careers の結果は変わらない（抽選を全部使う AI と、合う区間に置く AI）', () => {
  const run = (change) => {
    const E = load().D;
    change(E.names);
    const name = E.engine.create({ seed: 1, mode: 'normal' }).members[0].name;
    const rows = [LOTTERY, { ...LOTTERY, recruit: 'rumor', lineup: 'fit', call: 'smart' }]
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

test('H-012：同じシードなら、勧誘の決め方・並べ方・声が違っても方針の抽選は同じ。シードが違えば違う', () => {
  const policies = (seed, ai) => {
    let state = game.create({ seed, mode: 'normal' });
    const out = {};
    while (state.phase !== 'contract') {
      const action = D.sim.choose(state, ai);
      if (action.type === 'train') out[`${state.year}-${game.view(state).train.index}`] = action.policy;
      state = game.apply(state, action).state;
    }
    return out;
  };
  const kinds = new Set();
  let compared = 0;
  let differs = 0;
  let before = null;
  for (let seed = 1; seed <= 40; seed += 1) {
    const base = policies(seed, LOTTERY);
    Object.values(base).forEach((p) => kinds.add(p));
    for (const over of [{ recruit: 'rumor' }, { recruit: 'rumor', lineup: 'fit', call: 'smart' }, { lineup: 'auto', call: 'push' }]) {
      const other = policies(seed, { ...LOTTERY, ...over });
      for (const key of Object.keys(base).filter((k) => k in other)) {
        assert.equal(other[key], base[key], `seed ${seed} ${key}`);
        compared += 1;
      }
    }
    if (before && JSON.stringify(Object.values(before)) !== JSON.stringify(Object.values(base))) differs += 1;
    before = base;
  }
  assert.ok(compared > 500 && kinds.size === 4 && differs > 35, `${compared} / ${[...kinds]} / ${differs}`);
});
