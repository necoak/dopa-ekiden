'use strict';
// 自動プレイとバランス検証（持ち主：qa）。企画書11節、docs/backlog.md「自動プレイの決め方」、docs/api.md 9.5節から書く。
//
// - 決め方：Dopa.sim.choose の操作を、このファイルで決め方の表から書いた選びと1手ずつ突き合わせる
// - 数え方：tools/sim.mjs --next の表の値と合否を、少ない人数でイベントから別に数えて突き合わせる

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { ROOT } = require('../helpers/engine.js');
const { load } = require('./entry.js');

const { D, game } = load();

// 企画書6節の区間の表：効く能力と係数
const SECTIONS = [
  [{ nerve: 1 }, 1.0], [{ speed: 0.5, stamina: 0.5 }, 2.5], [{ speed: 1 }, 1.5], [{ climb: 1 }, 4.0],
  [{ descent: 1 }, 2.5], [{ speed: 1 }, 1.5], [{ stamina: 1 }, 2.5], [{ nerve: 0.5, stamina: 0.5 }, 2.0],
];
const BASE = { recruit: 'rumor', policy: 'random', lineup: 'fit', call: 'none' };
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// 割り当て問題（ハンガリー法）。cost[区間][部員] の合計の最小。実装の並べ方とは別の解き方
function cheapest(cost) {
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

test('tools/sim.mjs --next の B1〜B10 の実測と合否が、イベントから別に数えた値と合う（80人、ほかの組は20人）', () => {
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
  const groups = [fit, smart, push, random, famous, easy];
  const years = groups.flat().flatMap((r) => r.years);
  for (const y of years) {
    const total = y.train + y.qualify + y.run;
    assert.equal(total, y.exempt ? 11 : y.failed ? 4 : 12, 'イベントで数えても、1年のスピンは企画書のとおり');
  }

  const want = {
    B1: [pct(rate(fit, 'win')), inside(rate(fit, 'win'), 0.1, 0.2)],
    B2: [pct(noSeed), inside(noSeed, 0.05, 0.2)],
    B3: [pct(rate(fit, 'dismissed')), inside(rate(fit, 'dismissed'), 0.03, 0.1)],
    B4: [pct(rate(fit, 'failedFirst')), inside(rate(fit, 'failedFirst'), 0.15, 0.35)],
    B5: [`${skill.toFixed(2)}位（${place(fit).toFixed(2)} と ${place(random).toFixed(2)}）`, skill >= 3],
    B6: [byYear.map((x) => x.toFixed(2)).join(' → '), byYear.every((x, i) => i === 0 || x < byYear[i - 1])],
    B7: [`声なしに ${diff(vsNone)} / いつも行け！に ${diff(vsPush)}`, Math.max(vsNone.se, vsPush.se) <= 0.003 && vsNone.m >= 0.01 && vsPush.m >= 0.01],
    B8: [pct(rate(famous, 'win')), inside(rate(famous, 'win'), 0.35, 0.55) && rate(famous, 'win') > rate(fit, 'win')],
    B9: [`接待 ${pct(rate(easy, 'win'))} / 差 ${pt(rate(easy, 'win') - rate(fit, 'win'))}`, rate(easy, 'win') - rate(fit, 'win') >= 0.2],
  };

  const out = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), '--next', '--n', String(N), '--seed-from', String(FROM)], { encoding: 'utf8' }).stdout;
  const table = new Map(out.split('\n').filter((l) => /^\| B\d/.test(l)).map((l) => l.split('|').map((c) => c.trim())).map((c) => [c[1], c]));
  for (const [id, [actual, ok]] of Object.entries(want)) {
    assert.equal(table.get(id)[4], actual, `${id} の実測`);
    assert.equal(table.get(id)[5], ok ? '合格' : '不合格', `${id} の合否`);
  }
  assert.equal(table.get('B10')[4], '未完 0人 / 予選会あり 12、免除 11、予選落ち 4');
  assert.equal(table.get('B10')[5], '合格');
});
