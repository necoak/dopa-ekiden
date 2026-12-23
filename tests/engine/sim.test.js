'use strict';
// 自動プレイ（docs/api.md 9.5節、docs/backlog.md「自動プレイの決め方」）と、tools/sim.mjs。

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { play, at, deepFreeze } = require('../helpers/season.js');

const BASE = { recruit: 'total', policy: 'random', lineup: 'fit', call: 'none' };
const create = (D, seed, mode = 'normal') => D.season.create({ seed, mode });
const walk = (D, seed, ai, visit, until) => play(D, create(D, seed), { choose: (_, s) => D.sim.choose(s, ai), visit, until });

// 触ったら落ちる state。seed を渡したときだけ、抽選の種の state.seed は読める（docs/api.md 11.1節「自動プレイ」）
const guarded = (seed) => new Proxy({}, {
  get(_, key) {
    if (key === 'seed' && seed !== undefined) return seed;
    throw new Error(`state.${String(key)} を読んだ`);
  },
  has() { throw new Error('state を調べた'); },
  ownKeys() { throw new Error('state を調べた'); },
});
const untouchable = guarded();
// 作った view を見せて、操作を1つ選ばせる。state に触ったら落ちる
function chooseFrom(view, ai) {
  const D = loadEngineFast();
  D.season.view = () => deepFreeze(structuredClone(view));
  return D.sim.choose(untouchable, { ...BASE, ...ai });
}

// ---- choose ----

test('choose が読むのは view だけ。state から読むのは、抽選で決めるときの種（state.seed）だけで、同じ操作を選ぶ', () => {
  const D = loadEngineFast();
  const ais = [BASE, { recruit: 'random', policy: 'random', lineup: 'random', call: 'push' }, { ...BASE, lineup: 'total', call: 'smart' }, { ...BASE, lineup: 'auto' }, { ...BASE, recruit: 'pace', policy: 'hill' }, { ...BASE, recruit: 'type' }];
  const phases = new Set();
  for (const ai of ais) {
    const E = loadEngineFast();
    let view = null;
    E.season.view = () => view;
    walk(D, 3, ai, (state, action) => {
      view = deepFreeze(D.season.view(state));
      phases.add(state.phase);
      // 抽選で決めるのは、方針と、勧誘・並べ方が random のとき。ほかは seed も読まない
      const draws = (action.type === 'train' && ai.policy === 'random') || (action.type === 'recruit' && ai.recruit === 'random') || (action.type === 'enter' && ai.lineup === 'random');
      assert.deepEqual(E.sim.choose(draws ? guarded(state.seed) : untouchable, ai), action);
      assert.deepEqual(D.sim.choose(state, ai), action, '2回聞いても同じ');
    });
  }
  assert.equal(phases.size, 6);
  const end = walk(D, 3, BASE);
  assert.equal(D.sim.choose(end, BASE), null, '契約が終わっていれば null');
});

test('勧誘 total：見えている総合の高い順に3人。同じなら番号の小さいほう。rumor はその別名。random：重なりなしの3人を、かたよりなく', () => {
  const view = (totals) => ({ phase: 'recruit', year: 1, members: [], recruit: { pick: 3, candidates: totals.map((total, index) => ({ index, total })) } });
  for (const recruit of ['total', 'rumor']) {
    const picks = (totals) => chooseFrom(view(totals), { recruit }).picks;
    assert.deepEqual(picks([21, 33, 22, 45, 33, 33]), [3, 1, 4]);
    assert.deepEqual(picks([22, 22, 22, 22, 22, 22]), [0, 1, 2]);
    assert.deepEqual(picks([9, 20, 30, 40, 100, 100]), [4, 5, 3]);
  }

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

// 勧誘の場面の view。list：候補の [総合, 伸び方, 型]
const recruitView = (year, list, members = []) => ({
  phase: 'recruit', year, members,
  recruit: { pick: 3, candidates: list.map(([total, pace = 'normal', type = 'sprint'], index) => ({ index, total, pace: { key: pace }, type: { key: type } })) },
});

test('勧誘 pace：総合 ＋ 1年の伸びの目安 × 残りの年 × 伸び方の倍率 の高い順。同じなら番号の小さいほう', () => {
  const { growthPerYear } = loadEngineFast().config.sim;
  const times = Object.fromEntries(loadEngineFast().config.member.paces.map((p) => [p.key, p.growthTimes]));
  // 残りの年は、1年目の春なら4、4年目の春なら1。早熟と晩成の見積もりが並ぶ点の、上と下を見る
  for (const [year, left] of [[1, 4], [2, 3], [3, 2], [4, 1]]) {
    const even = 50 + growthPerYear * left * (times.late - times.early); // 晩成50と並ぶ、早熟の総合
    const picks = (early) => chooseFrom(recruitView(year, [[early, 'early'], [50, 'late'], [0], [0], [99], [99]]), { recruit: 'pace' }).picks;
    assert.deepEqual(picks(even + 0.5), [4, 5, 0], `${year}年目`);
    assert.deepEqual(picks(even - 0.5), [4, 5, 1], `${year}年目`);
  }
  assert.deepEqual(chooseFrom(recruitView(2, [[30], [31], [31], [31], [31], [30]]), { recruit: 'pace' }).picks, [1, 2, 3]);
});

// 人（区間ごとの値の表）を区間に1人ずつ置いたときの、値の合計の最大。置かない人も、空く区間もあってよい
function largestTotal(rows) {
  const memo = new Map();
  const from = (m, used) => {
    if (m === rows.length) return 0;
    const key = m * 256 + used;
    if (!memo.has(key)) {
      let best = from(m + 1, used);
      rows[m].forEach((value, s) => {
        if (!(used & (1 << s))) best = Math.max(best, value + from(m + 1, used | (1 << s)));
      });
      memo.set(key, best);
    }
    return memo.get(key);
  };
  return from(0, 0);
}

test('勧誘 type：4年目にいる部員と合わせて、4年目の適性 × 係数の合計の見積もりが、20通りの組でいちばん大きい', () => {
  const D = loadEngineFast();
  const { abilities, types, paces } = D.config.member;
  const { growthPerYear } = D.config.sim;
  const seen = [0, 0, 0, 0];
  let differs = 0;
  for (let seed = 1; seed <= 12; seed += 1) {
    walk(D, seed, { ...BASE, recruit: 'type' }, (state, action) => {
      if (action.type !== 'recruit') return;
      const view = D.season.view(state);
      // 4年目の春までの4つの春から、残りの練習の年を数える
      const row = (person, now) => {
        const grown = growthPerYear * (5 - view.year) * paces.find((p) => p.key === person.pace.key).growthTimes;
        return D.config.race.sections.map((s) => s.secPerPoint * s.weights.reduce((sum, w) => sum + w.weight * Math.min(100, Math.max(1, now(w.ability) + grown)), 0));
      };
      const stay = view.members.filter((m) => m.grade + (4 - view.year) <= 4).map((m) => row(m, (key) => m.abilities.find((a) => a.key === key).value));
      assert.equal(stay.length, 3 * (view.year - 1));
      const rookies = view.recruit.candidates.map((c) => {
        const type = types.find((t) => t.key === c.type.key);
        const base = c.total - (type.bonus * type.abilities.length) / abilities.length;
        return row(c, (key) => base + (type.abilities.includes(key) ? type.bonus : 0));
      });
      const totalOf = (picks) => largestTotal([...stay, ...picks.map((i) => rookies[i])]);
      let best = 0;
      for (let a = 0; a < 6; a += 1) for (let b = a + 1; b < 6; b += 1) for (let c = b + 1; c < 6; c += 1) best = Math.max(best, totalOf([a, b, c]));
      assert.ok(Math.abs(totalOf(action.picks) - best) < 1e-6, `seed ${seed} ${view.year}年目`);
      assert.equal(new Set(action.picks).size, 3);
      seen[view.year - 1] += 1;
      const pace = D.sim.choose(state, { ...BASE, recruit: 'pace' }).picks;
      if (pace.slice().sort().join() !== action.picks.slice().sort().join()) differs += 1;
    });
  }
  assert.ok(seen.every((n) => n >= 8), seen.join());
  assert.ok(differs > 10, '伸び方だけで選ぶのとは違う組になる');
});

test('勧誘 type：総合と伸び方が同じなら、型で足りない所を埋める。いる部員が変われば、選ぶ型も変わる', () => {
  const abilitiesOf = (high) => ['speed', 'stamina', 'mountain', 'rough', 'nerve'].map((key) => ({ key, value: high.includes(key) ? 80 : 50 }));
  const member = (high, i) => ({ id: `m${i}`, grade: 3, pace: { key: 'normal' }, abilities: abilitiesOf(high) });
  // 4年目の春。残る9人は、山か、山以外が高い
  const pickedTypes = (high) => {
    const list = ['sprint', 'mountain', 'marathon', 'mountain', 'sprint', 'marathon'].map((type) => [45, 'normal', type]);
    const { picks } = chooseFrom(recruitView(4, list, Array.from({ length: 9 }, (_, i) => member(high, i))), { recruit: 'type' });
    return new Set(picks.map((i) => list[i][2]));
  };
  assert.ok(pickedTypes(['speed', 'stamina', 'rough', 'nerve']).has('mountain'), '山に強い人がいないので、山型を入れる');
  const others = pickedTypes(['mountain', 'rough']);
  assert.ok(others.has('sprint') && others.has('marathon'), '山は足りているので、スピードとスタミナを入れる');
});

test('伸び方の値：平均的な早熟と晩成を pace の見積もりで比べると、1年目の春は晩成が上で、2年目か3年目の春に早熟が上になる', () => {
  const { member, contract, sim } = loadEngineFast().config;
  const guess = (key, year) => {
    const pace = member.paces.find((p) => p.key === key);
    return pace.initial + sim.growthPerYear * (contract.years - year + 1) * pace.growthTimes;
  };
  const better = [1, 2, 3, 4].map((year) => guess('early', year) > guess('late', year));
  assert.ok(guess('late', 1) > guess('early', 1));
  assert.ok([1, 2].includes(better.indexOf(true)), better.join());
  assert.ok(better.slice(better.indexOf(true)).every(Boolean), '入れ替わったら戻らない');
});

test('方針：key を渡すと、いつもその方針を選ぶ', () => {
  const D = loadEngineFast();
  for (const { key } of D.config.train.policies) {
    const used = new Set();
    walk(D, 5, { ...BASE, policy: key }, (state, action) => action.type === 'train' && used.add(action.policy));
    assert.deepEqual([...used], [key]);
  }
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

test('同じ seed なら、どの AI でもライバル・リール・当日の出来・候補の能力が同じ（I7 は同じ seed どうしで比べる）', () => {
  const D = loadEngineFast();
  const record = (seed, ai) => {
    const out = {};
    walk(D, seed, ai, (state, action, { state: next }) => {
      const key = (what) => `${what}${state.year}`;
      if (action.type === 'recruit') out[key('候補')] = state.candidates.map((c) => [c.type, c.pace, c.abilities]);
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

// ---- AI の抽選の種（H-012） ----

test('部員の名前は結果に関係しない：姓と名の一覧を入れ替えても、careers の結果が1つも変わらない', () => {
  const ais = [BASE, { recruit: 'random', policy: 'random', lineup: 'random', call: 'smart' }];
  const D = loadEngineFast();
  const nameOf = (E) => create(E, 1).members.map((m) => m.name).join();
  const rows = (E) => ais.map((ai) => E.sim.careers({ n: 120, mode: 'normal', prestige: 0, ai }));
  const want = rows(D);
  const { surnames, givenNames } = D.names;
  const changes = {
    一覧の並びを逆に: { surnames: surnames.slice().reverse(), givenNames: givenNames.slice().reverse() },
    姓の一覧と名の一覧を取り替え: { surnames: givenNames, givenNames: surnames },
  };
  for (const [what, lists] of Object.entries(changes)) {
    const E = loadEngineFast();
    Object.assign(E.names, structuredClone(lists));
    assert.notEqual(nameOf(E), nameOf(D), what);
    assert.deepEqual(rows(E), want, what);
  }
});

test('同じ seed なら、勧誘・並べ方・声の決め方が違っても、方針の抽選は同じ。seed が違えば変わる', () => {
  const D = loadEngineFast();
  const drawn = (seed, change) => {
    const out = {};
    walk(D, seed, { ...BASE, ...change }, (state, action) => {
      if (action.type === 'train') out[`${state.year}年目 ${state.train.done + 1}回目`] = action.policy;
    });
    return out;
  };
  const all = new Set();
  let compared = 0;
  for (let seed = 1; seed <= 40; seed += 1) {
    const base = drawn(seed, {});
    all.add(Object.values(base).slice(0, 6).join());
    for (const change of [{ recruit: 'random' }, { lineup: 'random' }, { call: 'push' }, { recruit: 'random', lineup: 'total', call: 'smart' }]) {
      const other = drawn(seed, change);
      // 解任で早く終わる年は、片方にしかないことがある
      for (const key of Object.keys(base).filter((k) => k in other)) {
        assert.equal(other[key], base[key], `seed ${seed} ${key}`);
        compared += 1;
      }
    }
  }
  assert.ok(compared > 40 * 4 * 6 && all.size > 30);
});

// ---- career・careers・summary ----

test('career：api.md の形で、数え方が合う。同じ seed なら同じ結果', () => {
  const D = loadEngineFast();
  const endings = new Set();
  // 4つの終わり方が、いまの強さのつり合いによらず出るように、予選会とライバルを厳しくした組も回す
  const hard = loadEngineFast();
  hard.config.qualifier.line = 62;
  hard.config.race.rivals.weakest = 64;
  for (const [E, mode] of [[D, 'normal'], [D, 'easy'], [hard, 'normal']]) {
    for (const row of E.sim.careers({ n: 100, mode, prestige: 0, ai: BASE, seedFrom: 1000 })) {
      assert.deepEqual(Object.keys(row), ['seed', 'mode', 'ending', 'wins', 'seeds', 'bestRank', 'years', 'spins', 'ended']);
      assert.deepEqual([row.mode, row.ended], [mode, true]);
      endings.add(row.ending);
      const ran = row.years.filter((y) => y.ran);
      assert.equal(row.wins, ran.filter((y) => y.rank === 1).length);
      assert.equal(row.seeds, ran.filter((y) => y.rank <= 8).length);
      assert.equal(row.bestRank, ran.length ? Math.min(...ran.map((y) => y.rank)) : null);
      assert.equal(row.spins, row.years.reduce((sum, y) => sum + y.spins, 0));
      row.years.forEach((y, i) => {
        assert.deepEqual(Object.keys(y), ['year', 'exempt', 'passed', 'ran', 'rank', 'spins', 'picked', 'fitSec']);
        assert.equal(y.picked.length, 3);
        assert.equal(Number.isInteger(y.fitSec), y.ran, '走らなかった年は null');
        if (!y.ran) assert.equal(y.fitSec, null);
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

test('career：picked は春に選んだ3人の型と伸び方、fitSec は渡した並びの sec の合計', () => {
  const D = loadEngineFast();
  for (let seed = 1; seed <= 15; seed += 1) {
    const picked = [];
    const fitSec = [];
    const ai = { ...BASE, recruit: ['total', 'pace', 'type', 'random'][seed % 4], lineup: seed % 2 ? 'auto' : 'fit' };
    walk(D, seed, ai, (state, action) => {
      if (action.type === 'recruit') {
        picked.push(action.picks.map((i) => ({ type: state.candidates[i].type, pace: state.candidates[i].pace })));
        fitSec.push(null);
      }
      if (action.type === 'enter') {
        const { fits } = D.season.view(state).entry;
        let sum = 0;
        action.lineup.forEach((id, i) => (sum += fits[id][i].sec));
        fitSec[fitSec.length - 1] = sum;
      }
    });
    const { years } = D.sim.career({ seed, mode: 'normal', prestige: 0, ai });
    assert.deepEqual(years.map((y) => y.fitSec), fitSec);
    assert.deepEqual(years.map((y) => y.picked), picked);
  }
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

// ---- tools/sim.mjs ----

const run = (...args) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test('tools/sim.mjs：I1〜I12 を1行ずつ出し、最後の行は「結果: 合格数/12 合格」。結果は分担の数で変わらない', () => {
  const small = run('--n', '260', '--workers', '1');
  const rows = small.out.split('\n').filter((l) => /^\| I\d/.test(l)).map((l) => l.split('|').map((c) => c.trim()));
  assert.deepEqual(rows.map((r) => r[1]), ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7', 'I8', 'I9', 'I10', 'I11', 'I12']);
  assert.deepEqual(rows.map((r) => r[3]), ['10〜20%', '5〜20%', '3〜10%', '15〜35%', '3位以上', '毎年よくなる', 'どちらも 1pt以上', '35〜55%', '20pt以上', '12・11・4 ちょうど', '2pt以上', '1pt以上']);
  const passed = rows.filter((r) => r[5] === '合格').length;
  assert.ok(rows.every((r) => ['合格', '不合格'].includes(r[5])));
  assert.equal(small.out.trimEnd().split('\n').pop(), `結果: ${passed}/12 合格`);
  assert.equal(small.code, passed === 12 ? 0 : 1);
  assert.equal(rows[9][5], '合格');
  const strip = (text) => text.replace(/[\d.]+秒/, '');
  assert.equal(strip(run('--n', '260', '--workers', '3').out), strip(small.out));
});

test('tools/sim.mjs：--set で値を替え、--seed-from で別の人たちを測る。知らない道・種類の違う値は断る（終了コード2）', () => {
  const line = (r, id) => r.out.split('\n').find((l) => l.startsWith(`| ${id} `));
  const few = ['--n', '40'];
  const all = run(...few, '--set', 'qualifier.line=-1000', '--set', 'call.kinds.push.weightTimes.brake=15');
  assert.match(all.out, /qualifier\.line：54\.8 → -1000/);
  assert.match(all.out, /call\.kinds\.push\.weightTimes\.brake：14 → 15/);
  assert.match(line(all, 'I4'), / 0\.0% /, 'だれも予選会に落ちない');
  assert.match(line(run(...few, '--set', 'qualifier.line=1000'), 'I3'), / 100\.0% /, '全員が解任');
  assert.notEqual(line(run(...few), 'I6'), line(run(...few, '--seed-from', '5000'), 'I6'));
  for (const bad of ['qualifier.lines=1', 'qualifier.line="52"', 'reel.tiers.x.prob=1', 'qualifier.line', 'race.tiers=1', 'qualifier.line=abc']) {
    const r = run(...few, '--set', bad);
    assert.equal(r.code, 2, bad);
    assert.ok(r.err.length > 0);
  }
  // 予選落ちが1件もないと、その年のスピンの数を確かめていないので、I10 は合格にしない
  assert.match(line(all, 'I10'), /予選落ち 0件 .*\| 不合格 \|$/);
});

// 手で作った行：wins は優勝した人数、ranks は年ごとの順位（全員同じ。null は予選落ちの年）
const people = (n, { wins = 0, ranks = [7, 6, 5, 4] } = {}) =>
  Array.from({ length: n }, (_, i) => ({
    ending: 'expired', wins: i < wins ? 1 : 0, seeds: 1, ended: true,
    years: ranks.map((rank, y) => {
      const exempt = y > 0 && rank !== null;
      return { year: y + 1, exempt, passed: exempt ? null : rank !== null, ran: rank !== null, rank, spins: rank === null ? 4 : exempt ? 11 : 12 };
    }),
  }));
async function judgeWith(groups) {
  const D = loadEngineFast();
  const { judge } = await import(pathToFileURL(path.join(ROOT, 'tools', 'sim.mjs')).href);
  const rows = { fit: people(40), smart: people(40), push: people(40), random: people(10), prestige: people(10), easy: people(10), ...groups() };
  rows.pace = rows.pace || rows.fit;
  rows.type = rows.type || rows.pace;
  const stats = Object.fromEntries(Object.entries(rows).map(([key, list]) => [key, D.sim.summary(list)]));
  return Object.fromEntries(judge(rows, stats).results.map((r) => [r.id, r]));
}

test('I9：差がちょうど 20pt なら合格、1人ぶんでも足りなければ不合格（小数の誤差で動かない）', async () => {
  for (let wins = 0; wins <= 32; wins += 4) {
    const at = async (easy, fit) => (await judgeWith(() => ({ fit: people(40, { wins: fit }), easy: people(10, { wins: easy }) }))).I9;
    const just = await at(wins / 4 + 2, wins);
    assert.equal(just.ok, true, `接待 ${wins / 4 + 2}/10、通常 ${wins}/40：${just.actual}`);
    assert.equal((await at(wins / 4 + 2, wins + 1)).ok, false, `通常 ${wins + 1}/40`);
  }
  assert.ok(0.3 - 0.1 < 0.2, '小数のまま引くと、ちょうどの差が足りなく見える例');
});

test('I5：平均順位の差がちょうど3位なら合格、少しでも足りなければ不合格（小数の誤差で動かない）', async () => {
  // 通常は 10人 × 1年で順位の合計が sum、でたらめはその全員が3位ずつ下
  const spread = (sum) => Array.from({ length: 10 }, (_, i) => people(1, { ranks: [Math.floor(sum / 10) + (i < sum % 10 ? 1 : 0)] })[0]);
  let slips = 0;
  for (let sum = 10; sum <= 120; sum += 1) {
    const at = async (random) => (await judgeWith(() => ({ fit: spread(sum), smart: spread(sum), push: spread(sum), random: spread(random) }))).I5.ok;
    assert.equal(await at(sum + 30), true, `合計 ${sum}`);
    assert.equal(await at(sum + 29), false, `合計 ${sum}`);
    if ((sum + 30) / 10 - sum / 10 < 3) slips += 1;
  }
  assert.ok(slips > 0, '小数のまま引くと外れる例が入っている');
});

test('I10：3種類の年がどれも1件以上あり、数がちょうどのときだけ合格', async () => {
  const random = (ranks) => () => ({ random: people(10, { ranks }) });
  const all = (await judgeWith(random([null, 9, 9, 9]))).I10;
  assert.deepEqual([all.ok, all.actual], [true, '未完 0人 / 予選会あり 12、免除 11、予選落ち 4']);
  const noFail = (await judgeWith(random([9, 9, 9, 9]))).I10;
  assert.deepEqual([noFail.ok, noFail.actual], [false, '未完 0人 / 予選会あり 12、免除 11、予選落ち 0件']);
  const off = (await judgeWith(() => {
    const rows = people(10, { ranks: [null, 9, 9, 9] });
    rows[3].years[0].spins = 5;
    return { random: rows };
  })).I10;
  assert.deepEqual([off.ok, off.actual], [false, '未完 0人 / 予選会あり 12、免除 11、予選落ち 4・5']);
});

test('I11・I12：差が目標ちょうどで合格、1人ぶん足りなければ不合格。標準誤差が 0.3pt を超えたら、差が足りていても不合格', async () => {
  const n = 2000;
  const at = async (fit, pace, type) => {
    const got = await judgeWith(() => ({ fit: people(n, { wins: fit }), smart: people(n), push: people(n), pace: people(n, { wins: pace }), type: people(n, { wins: type }) }));
    return [got.I11.ok, got.I12.ok];
  };
  // people は先頭から優勝させるので、差のある人だけが食い違う
  assert.deepEqual(await at(200, 240, 260), [false, true], '2pt 食い違うと、2000人では標準誤差が 0.31pt');
  assert.deepEqual(await at(200, 239, 258), [false, false]);
  const big = 8000;
  const wide = async (fit, pace, type) => {
    const got = await judgeWith(() => ({ fit: people(big, { wins: fit }), smart: people(big), push: people(big), pace: people(big, { wins: pace }), type: people(big, { wins: type }) }));
    return [got.I11.ok, got.I12.ok];
  };
  assert.deepEqual(await wide(800, 960, 1040), [true, true]);
  assert.deepEqual(await wide(800, 959, 1038), [false, false]);
});
