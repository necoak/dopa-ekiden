'use strict';
// 自動プレイ（docs/api.md 9.5節、docs/backlog.md「自動プレイの決め方」）と、tools/sim.mjs --next。

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { play, at, deepFreeze } = require('../helpers/season.js');

const BASE = { recruit: 'rumor', policy: 'random', lineup: 'fit', call: 'none' };
const create = (D, seed, mode = 'normal') => D.season.create({ seed, mode });
const walk = (D, seed, ai, visit, until) => play(D, create(D, seed), { choose: (_, s) => D.sim.choose(s, ai), visit, until });

// 作った view を見せて、操作を1つ選ばせる。state に触ったら落ちる
const untouchable = new Proxy({}, {
  get(_, key) { throw new Error(`state.${String(key)} を読んだ`); },
  has() { throw new Error('state を調べた'); },
  ownKeys() { throw new Error('state を調べた'); },
});
function chooseFrom(view, ai) {
  const D = loadEngineFast();
  D.season.view = () => deepFreeze(structuredClone(view));
  return D.sim.choose(untouchable, { ...BASE, ...ai });
}

// ---- choose ----

test('choose が読むのは view だけ。どの局面でも、state に触らずに同じ操作を選ぶ', () => {
  const D = loadEngineFast();
  const ais = [BASE, { recruit: 'random', policy: 'random', lineup: 'random', call: 'push' }, { ...BASE, lineup: 'total', call: 'smart' }, { ...BASE, lineup: 'auto' }];
  const phases = new Set();
  for (const ai of ais) {
    const E = loadEngineFast();
    let view = null;
    E.season.view = () => view;
    walk(D, 3, ai, (state, action) => {
      view = deepFreeze(D.season.view(state));
      phases.add(state.phase);
      assert.deepEqual(E.sim.choose(untouchable, ai), action);
      assert.deepEqual(D.sim.choose(state, ai), action, '2回聞いても同じ');
    });
  }
  assert.equal(phases.size, 6);
  const end = walk(D, 3, BASE);
  assert.equal(D.sim.choose(end, BASE), null, '契約が終わっていれば null');
});

test('勧誘 rumor：★の多い順に3人。同じなら番号の小さいほう。random：重なりなしの3人を、かたよりなく', () => {
  const view = (stars) => ({ phase: 'recruit', year: 1, members: [], recruit: { pick: 3, candidates: stars.map((s, index) => ({ index, stars: s })) } });
  assert.deepEqual(chooseFrom(view([1, 3, 2, 5, 3, 3])).picks, [3, 1, 4]);
  assert.deepEqual(chooseFrom(view([2, 2, 2, 2, 2, 2])).picks, [0, 1, 2]);
  assert.deepEqual(chooseFrom(view([1, 2, 3, 4, 5, 5])).picks, [4, 5, 3]);

  const D = loadEngineFast();
  const n = 3000;
  const counts = new Array(6).fill(0);
  for (let seed = 1; seed <= n; seed += 1) {
    const { picks } = D.sim.choose(create(D, seed), { ...BASE, recruit: 'random' });
    assert.equal(new Set(picks).size, 3);
    for (const i of picks) counts[i] += 1;
  }
  for (const c of counts) assert.ok(Math.abs(c / n - 0.5) < 0.04, counts.join());
});

test('方針 random：4つから毎回抽選。年と時期が変われば引きなおす', () => {
  const D = loadEngineFast();
  const counts = {};
  let total = 0;
  let same = 0;
  for (let seed = 1; seed <= 1000; seed += 1) {
    const list = [];
    walk(D, seed, BASE, (state, action) => {
      if (action.type === 'train') list.push(action.policy);
    }, at('train', 2));
    assert.equal(list.length, 3);
    for (const p of list) counts[p] = (counts[p] || 0) + 1;
    total += 3;
    if (list[0] === list[1]) same += 1;
  }
  assert.deepEqual(Object.keys(counts).sort(), ['distance', 'hill', 'speed', 'tune']);
  for (const c of Object.values(counts)) assert.ok(Math.abs(c / total - 0.25) < 0.03, JSON.stringify(counts));
  assert.ok(Math.abs(same / 1000 - 0.25) < 0.05, '春と夏は別の抽選');
});

// fits の sec の合計の最小を、全部の並びを試して出す（途中で、残りが全部いちばん速くても届かない枝だけを切る）
function smallestTotal(fits, prune) {
  const rows = Object.values(fits).map((f) => f.map((x) => x.sec));
  const floor = new Array(9).fill(0);
  for (let s = 7; s >= 0; s -= 1) floor[s] = floor[s + 1] + Math.min(...rows.map((r) => r[s]));
  let best = Infinity;
  const used = new Array(rows.length).fill(false);
  const place = (s, sum) => {
    if (s === 8) {
      best = Math.min(best, sum);
      return;
    }
    if (prune && sum + floor[s] >= best) return;
    for (let m = 0; m < rows.length; m += 1) {
      if (used[m]) continue;
      used[m] = true;
      place(s + 1, sum + rows[m][s]);
      used[m] = false;
    }
  };
  place(0, 0);
  return best;
}

test('並べ方 fit：entry.fits の sec の合計が、総当たりの最小と一致する（12人から60例、8人から枝を切らずに10例）', () => {
  const D = loadEngineFast();
  const totalOf = (fits, lineup) => lineup.reduce((sum, id, s) => sum + fits[id][s].sec, 0);
  let cases = 0;
  let injured = 0;
  for (let seed = 1; cases < 60; seed += 1) {
    walk(D, seed, BASE, (state, action) => {
      if (state.phase !== 'entry' || cases >= 60) return;
      const { fits, unavailable } = D.season.view(state).entry;
      assert.equal(new Set(action.lineup).size, 8);
      assert.equal(totalOf(fits, action.lineup), smallestTotal(fits, true), `seed ${seed} ${state.year}年目`);
      cases += 1;
      if (unavailable.length) injured += 1;
      if (cases <= 10) {
        const eight = Object.fromEntries(Object.entries(fits).slice(-8));
        const view = { ...D.season.view(state), entry: { ...D.season.view(state).entry, fits: eight } };
        assert.equal(totalOf(eight, chooseFrom(view).lineup), smallestTotal(eight, false));
      }
    });
  }
  assert.ok(injured > 0, '故障の部員がいる例も入っている');
});

test('並べ方 total：総合の高い順に1区から。random：走れる8人の抽選。auto：おまかせのまま', () => {
  const D = loadEngineFast();
  let seen = 0;
  const starts = new Set();
  for (let seed = 1; seed <= 60; seed += 1) {
    walk(D, seed, BASE, (state) => {
      if (state.phase !== 'entry') return;
      seen += 1;
      const view = D.season.view(state);
      const lineup = (kind) => D.sim.choose(state, { ...BASE, lineup: kind }).lineup;
      const able = view.members.filter((m) => m.canRun);
      const totals = lineup('total').map((id) => able.find((m) => m.id === id).total);
      assert.deepEqual(totals, able.map((m) => m.total).sort((a, b) => b - a).slice(0, 8));
      assert.deepEqual(lineup('auto'), view.entry.auto);
      const random = lineup('random');
      assert.ok(random.length === 8 && new Set(random).size === 8 && random.every((id) => able.some((m) => m.id === id)));
      starts.add(view.members.findIndex((m) => m.id === random[0]));
    });
  }
  assert.ok(seen > 100);
  assert.equal(starts.size, 12, 'でたらめの1区に、だれもが置かれうる');
});

// 本番の途中の view。nerves：1区から順の、走者の本番力
function raceView({ next, callsLeft = 3, rank, nerves }) {
  const members = nerves.map((value, i) => ({ id: `m${i}`, name: `部員 ${i}`, canRun: true, abilities: [{ key: 'speed', value: 99 }, { key: 'nerve', value }] }));
  return { phase: 'race', year: 1, members, race: { done: false, next, callsLeft, rank, lineup: members.map((m, i) => ({ section: i + 1, memberId: m.id })) } };
}

test('声 none と push：push は1区から3回続けて「行け！」', () => {
  const D = loadEngineFast();
  const calls = [];
  walk(D, 2, { ...BASE, call: 'push' }, (state, action) => action.type === 'run' && state.year === state.history.length + 1 && calls.push(action.call));
  assert.ok(calls.length >= 8);
  calls.forEach((call, i) => assert.equal(call, i % 8 < 3 ? 'push' : null));
  walk(D, 2, BASE, (state, action) => action.type === 'run' && assert.equal(action.call, null));
});

test('声 smart：首位で6区からあとなら「落ち着け」。2位以下で2区からあとは、本番力の高い走者に「行け！」', () => {
  const flat = [50, 50, 50, 50, 50, 50, 50, 50];
  const cases = [
    // [次の区間, 順位, 残り, 本番力, 選ぶ声, 説明]
    [1, null, 3, flat, null, '1区の前は順位がない'],
    [5, 1, 3, flat, null, '首位でも5区までは使わない'],
    [6, 1, 3, flat, 'calm', '首位で6区'],
    [8, 1, 1, [1, 1, 1, 1, 1, 1, 1, 1], 'calm', '首位で8区'],
    [8, 1, 0, flat, null, '残りがない'],
    [2, 2, 3, flat, 'push', '2位で2区'],
    [2, 16, 3, [50, 40, 50, 50, 39, 30, 30, 30], 'push', '40以上。高い人は2人 ＜ 残り3回'],
    [2, 2, 3, [50, 39, 1, 1, 1, 1, 1, 1], null, '本番力40に届かない'],
    [2, 2, 3, [99, 50, 51, 52, 53, 1, 1, 1], null, '高い人が3人いて、残り3回より少なくない'],
    [2, 2, 3, [99, 50, 50, 52, 53, 1, 1, 1], 'push', '同じ本番力は「高い」に数えない。走り終えた人も数えない'],
    [7, 5, 1, [1, 1, 1, 1, 1, 1, 60, 61], null, '残り1回は、もっと高いアンカーに取っておく'],
    [8, 5, 1, [1, 1, 1, 1, 1, 1, 60, 61], 'push', 'アンカー'],
    [8, 5, 0, flat, null, '残りがない'],
  ];
  for (const [next, rank, callsLeft, nerves, call, why] of cases) {
    assert.deepEqual(chooseFrom(raceView({ next, rank, callsLeft, nerves }), { call: 'smart' }), { type: 'run', call }, why);
  }
});

// ---- 運は AI によらない ----

test('同じ seed なら、どの AI でもライバル・リール・当日の出来・候補の能力が同じ（B7 は同じ seed どうしで比べる）', () => {
  const D = loadEngineFast();
  const record = (seed, ai) => {
    const out = {};
    walk(D, seed, ai, (state, action, { state: next }) => {
      const key = (what) => `${what}${state.year}`;
      if (action.type === 'recruit') out[key('候補')] = state.candidates.map((c) => [c.specialty, c.abilities, c.stars]);
      if (action.type === 'train') out[key('リール') + next.train.done] = next.train.last.reels.map((r) => [r.tier, r.base]);
      if (action.type === 'enter') {
        out[key('ライバル')] = next.day.rivals;
        out[key('出来')] = next.day.forms;
        out[key('部員')] = next.members.map((m) => [m.id, m.name, m.abilities, m.rest]);
      }
    });
    return out;
  };
  const same = (a, b, skip) => {
    let compared = 0;
    for (const key of Object.keys(a)) {
      if (!(key in b) || skip.some((s) => key.startsWith(s))) continue;
      assert.deepEqual(a[key], b[key], key);
      compared += 1;
    }
    assert.ok(compared >= 5);
  };
  for (let seed = 1; seed <= 25; seed += 1) {
    const base = record(seed, BASE);
    // 声と並べ方だけが違うなら、部員の育ち方まで同じ
    for (const change of [{ call: 'push' }, { call: 'smart' }, { lineup: 'random' }, { lineup: 'total' }]) same(base, record(seed, { ...BASE, ...change }), []);
    same(base, record(seed, { ...BASE, recruit: 'random' }), ['部員', '出来']);
  }
});

// ---- career・careers・summary ----

test('career：api.md の形で、数え方が合う。同じ seed なら同じ結果', () => {
  const D = loadEngineFast();
  const endings = new Set();
  for (const mode of ['normal', 'easy']) {
    for (const row of D.sim.careers({ n: 100, mode, prestige: 0, ai: BASE, seedFrom: 1000 })) {
      assert.deepEqual(Object.keys(row), ['seed', 'mode', 'ending', 'wins', 'seeds', 'bestRank', 'years', 'spins', 'ended']);
      assert.deepEqual([row.mode, row.ended], [mode, true]);
      endings.add(row.ending);
      const ran = row.years.filter((y) => y.ran);
      assert.equal(row.wins, ran.filter((y) => y.rank === 1).length);
      assert.equal(row.seeds, ran.filter((y) => y.rank <= 8).length);
      assert.equal(row.bestRank, ran.length ? Math.min(...ran.map((y) => y.rank)) : null);
      assert.equal(row.spins, row.years.reduce((sum, y) => sum + y.spins, 0));
      row.years.forEach((y, i) => {
        assert.deepEqual(Object.keys(y), ['year', 'exempt', 'passed', 'ran', 'rank', 'spins']);
        assert.equal(y.year, i + 1);
        assert.equal(y.passed === null, y.exempt, '免除の年は null');
        assert.equal(y.ran, y.exempt || y.passed);
        assert.equal(y.spins, y.exempt ? 11 : y.passed ? 12 : 4);
      });
    }
  }
  assert.deepEqual([...endings].sort(), ['dismissed', 'expired', 'legend', 'renewal']);
  const [a, b] = D.sim.careers({ n: 2, mode: 'normal', prestige: 0, ai: BASE, seedFrom: 7 });
  assert.deepEqual([a.seed, b.seed], [7, 8]);
  assert.deepEqual(D.sim.career({ seed: 8, mode: 'normal', prestige: 0, ai: BASE }), b);
  assert.equal(D.sim.careers({ n: 1, mode: 'normal', prestige: 0, ai: BASE })[0].seed, 1, 'seedFrom を省いたら1から');
});

test('career：名門度が候補の能力に効く', () => {
  const D = loadEngineFast();
  const rate = (prestige) => D.sim.summary(D.sim.careers({ n: 80, mode: 'normal', prestige, ai: BASE })).meanRank;
  assert.ok(rate(100) < rate(0) - 0.5);
});

test('summary：手で作った行のとおりに数える', () => {
  const D = loadEngineFast();
  const year = (y, kind, rank = null) => ({ year: y, exempt: kind === 'exempt', passed: kind === 'exempt' ? null : kind === 'pass', ran: kind !== 'fail', rank, spins: { exempt: 11, pass: 12, fail: 4 }[kind] });
  const row = (over, years) => ({ seed: 1, mode: 'normal', ending: 'expired', wins: 0, seeds: 0, bestRank: null, years, spins: 0, ended: true, ...over });
  const rows = [
    row({ ending: 'legend', wins: 2, seeds: 3 }, [year(1, 'pass', 8), year(2, 'exempt', 1), year(3, 'exempt', 1), year(4, 'exempt', 9)]),
    row({ ending: 'dismissed', wins: 1, seeds: 1 }, [year(1, 'pass', 1), year(2, 'exempt', 10), year(3, 'fail'), year(4, 'fail')]), // 優勝のあとの解任も、優勝に数える
    row({ ending: 'dismissed' }, [year(1, 'fail'), year(2, 'fail')]),
    row({ ending: 'expired' }, [year(1, 'fail'), year(2, 'pass', 16), year(3, 'pass', 12), year(4, 'pass', 11)]),
  ];
  assert.deepEqual(D.sim.summary(rows), {
    n: 4, winRate: 0.5, noSeedRate: 0.5, dismissedRate: 0.5, firstQualifierFailRate: 0.5,
    meanRank: (8 + 1 + 1 + 9 + 1 + 10 + 16 + 12 + 11) / 9, meanRankByYear: [4.5, 9, 6.5, 10], unfinished: 0, spinsOk: true,
  });
  const off = structuredClone(rows);
  off[0].years[1].spins = 12;
  off[1].ended = false;
  assert.deepEqual([D.sim.summary(off).spinsOk, D.sim.summary(off).unfinished], [false, 1]);
  assert.deepEqual(D.sim.summary([]), {
    n: 0, winRate: 0, noSeedRate: 0, dismissedRate: 0, firstQualifierFailRate: 0, meanRank: null, meanRankByYear: [null, null, null, null], unfinished: 0, spinsOk: true,
  });
});

// ---- tools/sim.mjs --next ----

const run = (...args) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test('tools/sim.mjs --next：B1〜B10 を1行ずつ出し、最後の行は「結果: 合格数/10 合格」。結果は分担の数で変わらない', () => {
  const small = run('--next', '--n', '260', '--workers', '1');
  const rows = small.out.split('\n').filter((l) => /^\| B\d/.test(l)).map((l) => l.split('|').map((c) => c.trim()));
  assert.deepEqual(rows.map((r) => r[1]), ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10']);
  assert.deepEqual(rows.map((r) => r[3]), ['10〜20%', '5〜20%', '3〜10%', '15〜35%', '3位以上', '毎年よくなる', 'どちらも 1pt以上', '35〜55%', '20pt以上', '12・11・4 ちょうど']);
  const passed = rows.filter((r) => r[5] === '合格').length;
  assert.ok(rows.every((r) => ['合格', '不合格'].includes(r[5])));
  assert.equal(small.out.trimEnd().split('\n').pop(), `結果: ${passed}/10 合格`);
  assert.equal(small.code, passed === 10 ? 0 : 1);
  assert.equal(rows[9][5], '合格');
  const strip = (text) => text.replace(/[\d.]+秒/, '');
  assert.equal(strip(run('--next', '--n', '260', '--workers', '3').out), strip(small.out));
});

test('tools/sim.mjs --next：--set で値を替え、--seed-from で別の人たちを測る。知らない道・種類の違う値は断る（終了コード2）', () => {
  const line = (r, id) => r.out.split('\n').find((l) => l.startsWith(`| ${id} `));
  const few = ['--next', '--n', '40'];
  const all = run(...few, '--set', 'qualifier.line=-1000', '--set', 'call.kinds.push.weightTimes.brake=15');
  assert.match(all.out, /qualifier\.line：51\.5 → -1000/);
  assert.match(all.out, /call\.kinds\.push\.weightTimes\.brake：14 → 15/);
  assert.match(line(all, 'B4'), / 0\.0% /, 'だれも予選会に落ちない');
  assert.match(line(run(...few, '--set', 'qualifier.line=1000'), 'B3'), / 100\.0% /, '全員が解任');
  assert.notEqual(line(run(...few), 'B6'), line(run(...few, '--seed-from', '5000'), 'B6'));
  for (const bad of ['qualifier.lines=1', 'qualifier.line="52"', 'reel.tiers.x.prob=1', 'qualifier.line', 'race.tiers=1', 'qualifier.line=abc']) {
    const r = run(...few, '--set', bad);
    assert.equal(r.code, 2, bad);
    assert.ok(r.err.length > 0);
  }
  assert.equal(run('--set', 'qualifier.line=1').code, 2, '--next なしでは使えない');
});
