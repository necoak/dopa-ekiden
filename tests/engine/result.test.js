'use strict';
// 結果の画面の「今年の選びが返る」3つ（docs/api.md 11.6節「結果の画面」、T-646）：view.result の menus・rookies・calls。
// 答えは、その年の操作とイベントをたどって数え直したものと比べる。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { randomChooser, play, at, step, deepFreeze } = require('../helpers/season.js');
const { PER_POINT, FIT } = require('../helpers/naive-race.js');

const Dopa = loadEngineFast();
const { season } = Dopa;
const round = (v) => Math.round(v) + 0; // −0 は 0
const sumOf = (list) => list.reduce((a, b) => a + b, 0);
const shown = (v) => ({ value: Math.floor(v), rank: Dopa.util.rankOf(v) });
const MOODS = { genius: 'hit', late: 'hit', early: 'even', normal: 'even', lazy: 'miss' };

// 部員の全員にメニューを書いて送る（画面と同じ）。kept の人だけ、自分で替えた区間を残す
const advised = { recruit: 'random', place: 'random', menu: 'advised', lineup: 'advised', call: 'none' };
function chooserOf(seed) {
  const usual = randomChooser(Dopa, seed);
  const rng = Dopa.rng.stream(seed, 'test-result');
  return (actions, s) => {
    if (s.phase !== 'train' || s.train.done >= 3 || seed % 4 === 0) return usual(actions, s); // 4つに1つは、でたらめ（だれも書かない回もある）
    const action = Dopa.sim.choose(s, advised);
    const keep = seed % 4 === 1 ? [] : s.members.filter((m) => s.menus[m.id] || rng.next() < 0.01).map((m) => m.id);
    const own = Object.fromEntries(keep.map((id) => [id, s.menus[id] || rng.between(1, 8)]));
    return { ...action, menus: { ...action.menus, ...own }, keep };
  };
}

// 結果の局面を見て回る → visit(state, その年にした操作 [{ before, action, events }])
function results(contracts, visit) {
  for (let seed = 1; seed <= contracts; seed += 1) {
    let year = [];
    play(Dopa, season.create({ seed }), {
      choose: chooserOf(seed),
      visit: (before, action, { state, events }) => {
        if (before.phase === 'recruit') year = [];
        year.push({ before, action, events });
        if (state.phase === 'result') visit(state, year);
      },
    });
  }
}

test('menus：秒は、走った区間でのメニューなしとの差の合計。出す1人は、自分で替えて走った人 → 自分で替えたが走らなかった人 → 全員のうち走った人。中身は、年の始まりと秋のあとの適性・走った区間と区間順位・走らなかったわけ', () => {
  const seen = { none: 0, own: 0, other: 0, same: 0, moved: 0, injured: 0, bench: 0, minus: 0, ownRuns: 0 };
  results(220, (s, year) => {
    const { menus } = season.view(deepFreeze(s)).result;
    const spins = year.filter((x) => x.action.type === 'train');
    // だれも書かなかったか、書いた人が故障で伸びなかっただけの年（画面からは、いつも12人ぶん送るので起きない）
    if (s.members.every((m) => JSON.stringify(m.abilities) === JSON.stringify(s.train.base[m.id].plain))) {
      seen.none += 1;
      return assert.equal(menus, null);
    }
    const start = spins[0].before.members;
    const runs = year.filter((x) => x.action.type === 'run').map((x) => x.events[0].run);
    const find = (list, id) => list.find((m) => m.id === id);
    const extra = (id, no) => round(PER_POINT[no - 1] * (FIT[no - 1](find(s.members, id).abilities) - FIT[no - 1](s.train.base[id].plain)));
    assert.equal(menus.sec, sumOf(runs.map((r) => extra(r.memberId, r.section))));
    assert.equal(menus.sec, season.menuSec(s));
    seen.minus += menus.sec < 0;

    // めざす区間は、秋のメニュー。残した人が「自分で替えた人」
    const { menus: autumn = {}, keep = [] } = spins[2].action;
    const people = s.members.filter((m) => autumn[m.id]).map(({ id }) => {
      const run = runs.find((r) => r.memberId === id);
      return { id, isOwn: keep.includes(id), run, sec: run && extra(id, run.section) };
    });
    const top = (list) => list.filter((p) => p.run).sort((a, b) => b.sec - a.sec)[0]; // 同じなら、一覧の順のまま
    const mine = people.filter((p) => p.isOwn);
    const want = top(mine) || mine[0] || top(people);
    if (!want) return assert.equal(menus.pick, null);
    const { pick } = menus;
    const no = autumn[want.id];
    const refOf = (n) => Dopa.member.viewSection(Dopa.config.race.sections[n - 1]);
    const isHurt = spins[2].events.some((e) => e.type === 'injured' && e.memberId === want.id);
    assert.deepEqual(pick, {
      memberId: want.id, name: find(s.members, want.id).name, isOwn: want.isOwn, section: refOf(no),
      from: shown(FIT[no - 1](find(start, want.id).abilities)), to: shown(FIT[no - 1](find(s.members, want.id).abilities)),
      ran: want.run ? { section: refOf(want.run.section), rank: want.run.sectionRank, sec: want.sec } : null,
      out: want.run ? null : isHurt ? 'injured' : 'bench',
    });
    seen[want.isOwn ? 'own' : 'other'] += 1;
    if (want.run) seen[want.run.section === no ? 'same' : 'moved'] += 1;
    else seen[pick.out] += 1;
    seen.ownRuns += mine.length > 1 && Boolean(want.run);
    return undefined;
  });
  assert.ok(Object.values(seen).every((n) => n > 5), JSON.stringify(seen));
});

test('rookies：この春に取った3人の、開いた素質と当たり外れ。改心した人は、いまの素質。calls：声の札の数と、声なしとの差の合計（正が速い）。声なしだけなら null', () => {
  const seen = { rookies: 0, reformed: 0, calls: 0, silent: 0, slower: 0 };
  const look = (s, year) => {
    const { rookies, calls } = season.view(s).result;
    const joined = year.find((x) => x.action.type === 'recruit').events[0].members;
    const reformed = year.flatMap((x) => x.events).filter((e) => e.type === 'reformed');
    const opened = year.flatMap((x) => x.events).filter((e) => e.type === 'opened');
    assert.deepEqual(rookies.map((r) => [r.memberId, r.name]), joined.map((m) => [m.id, m.name]));
    for (const r of rookies) {
      const later = reformed.find((e) => e.memberId === r.memberId);
      const { pace } = later || opened.find((e) => e.memberId === r.memberId);
      assert.deepEqual([r.pace, r.mood], [pace, MOODS[pace.key]]);
      seen.rookies += 1;
      seen.reformed += Boolean(later);
    }
    const called = year.filter((x) => x.action.type === 'run' && x.action.call);
    if (!called.length) {
      seen.silent += 1;
      return assert.equal(calls, null);
    }
    // 同じ場面を、声なしで走り直した差
    const sec = sumOf(called.map(({ before, events }) => step(Dopa, before, { type: 'run', call: null }).events[0].run.time - events[0].run.time));
    assert.deepEqual(calls, { count: called.length, sec });
    seen.calls += 1;
    seen.slower += sec < 0;
    return undefined;
  };
  results(100, look);
  for (let seed = 1; seed <= 6; seed += 1) {
    let year = [];
    play(Dopa, season.create({ seed }), {
      choose: (_, s) => Dopa.sim.choose(s, advised), // いつも声なし
      visit: (before, action, { state, events }) => {
        if (before.phase === 'recruit') year = [];
        year.push({ before, action, events });
        if (state.phase === 'result') look(state, year);
      },
    });
  }
  assert.ok(seen.rookies > 500 && seen.reformed > 0 && seen.calls > 200 && seen.silent > 10 && seen.slower > 5, JSON.stringify(seen));
});

test('state には何も足さない。見せるための計算を省いた state（brief。自動プレイ）でも、秒・新入生・声の札は同じ', () => {
  let start = null; // 1年目に正月を走る契約
  for (let seed = 1; !start; seed += 1) {
    const s = play(Dopa, season.create({ seed }), { until: at('train') });
    if (play(Dopa, s, { choose: (_, x) => Dopa.sim.choose(x, { ...advised, call: 'advised' }), until: (x) => ['result', 'review'].includes(x.phase) }).phase === 'result') start = s;
  }
  const go = (brief) => {
    let s = start;
    while (s.phase !== 'result') {
      const action = Dopa.sim.choose(s, { ...advised, call: 'advised' });
      s = season.apply(s, action, { brief }).state;
    }
    return s;
  };
  const [full, brief] = [false, true].map(go);
  assert.deepEqual(Object.keys(full), Object.keys(season.create({ seed: 1 })));
  const [a, b] = [full, brief].map((s) => season.view(s).result);
  assert.deepEqual([b.menus.sec, b.rookies, b.calls], [a.menus.sec, a.rookies, a.calls]);
  assert.ok(a.menus.pick && b.menus.pick === null, '1人の名前は、めざす区間が残っていないので出ない');
});
