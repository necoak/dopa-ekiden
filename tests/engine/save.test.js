'use strict';
// 保存の形と、周回で残るもの（docs/api.md 8節、企画書7節「残るもの」「保存」、D-014）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { play, at, deepFreeze, force } = require('../helpers/season.js');

const AI = { recruit: 'random', place: 'random', menu: 'advised', lineup: 'fit', call: 'advised' };
const chooser = (D, ai = AI) => (actions, state) => D.sim.choose(state, ai);
const create = (D, seed, over = {}) => D.season.create({ seed, mode: 'normal', school: { name: '青空大学', color: 'gold' }, ...over });
const toEnd = (D, state) => play(D, state, { choose: chooser(D) });

// 終わった契約。kind：'win'（10年とも優勝。区間賞は全部で、区間新も出やすくする）| 'lose'（10年とも16位）| 'fail'（続けて落ちて解任）
function contractOf(kind, seed, over) {
  const D = loadEngineFast();
  if (kind !== 'fail') force.pass(D);
  force[kind](D);
  if (kind === 'win') D.config.race.firstRecord.fit = 30;
  return { D, state: toEnd(D, create(D, seed, over)) };
}

// 名鑑・記録・途中の契約がそろった、ふつうの保存データ
function richSave() {
  const D = loadEngineFast();
  let profile = D.save.emptyProfile();
  for (const seed of [11, 12]) {
    const { state } = contractOf('win', seed, { carry: D.save.carry(profile) });
    profile = D.save.settle(profile, state);
  }
  let run = create(D, 5, { carry: D.save.carry(profile) });
  for (let seed = 5; ; seed += 1) {
    run = play(D, create(D, seed, { carry: D.save.carry(profile) }), { choose: chooser(D), until: at('recruit', 3) });
    if (run.phase === 'recruit' && run.history[1].ran && run.members.some((m) => m.prizes.length)) return { D, profile, run };
  }
}

// ---- 周回で残るもの ----

test('settle：結果を1回だけ足す。同じ契約を2回渡しても1回分。元の profile は書き換えない', () => {
  const { D, state } = contractOf('win', 7);
  const before = deepFreeze(D.save.emptyProfile());
  const once = deepFreeze(D.save.settle(before, state));
  assert.deepEqual([once.contracts, once.wins, once.prestige, once.bestRank, once.lastSeed], [1, 10, 100, 1, 7]);
  assert.deepEqual(D.save.settle(once, state), once, '2回目は何も足さない');
  assert.deepEqual(D.save.settle(D.save.unpack(D.save.pack({ profile: once, run: null })).profile, state), once, '読み直したあとでも足さない');
  const twice = D.save.settle(once, contractOf('win', 8).state);
  assert.deepEqual([twice.contracts, twice.wins, twice.prestige, twice.lastSeed], [2, 20, 100, 8]);
  assert.deepEqual(before, D.save.emptyProfile());
});

test('settle：契約の途中の state では、どの局面でも何も足さない', () => {
  const D = loadEngineFast();
  force.win(D);
  const profile = D.save.emptyProfile();
  const phases = new Set();
  play(D, create(D, 3), {
    choose: chooser(D),
    visit(state) {
      phases.add(state.phase);
      assert.deepEqual(D.save.settle(profile, state), profile, state.phase);
    },
  });
  assert.deepEqual([...phases].sort(), ['entry', 'qualifier', 'race', 'recruit', 'result', 'review', 'train']);
  assert.deepEqual(D.save.settle(profile, null), profile);
});

test('settle：次の監督には、契約の終わりの評判をそのまま引き継ぐ。毎年の成績で動き、0〜100 に収まる', () => {
  for (const [kind, before, after] of [
    ['win', 0, 100], ['win', 100, 100],
    ['lose', 0, 10], ['lose', 99, 100],
    ['fail', 0, 0], ['fail', 3, 0], ['fail', 40, 24], ['fail', 50, 6], // 50 → 42 → 評判で続投して 14 → 解任で 6
  ]) {
    const { D, state } = contractOf(kind, 9, { carry: { prestige: before } });
    const profile = { ...D.save.emptyProfile(), prestige: before };
    assert.equal(D.save.settle(profile, state).prestige, after, `${kind} ${before}`);
    assert.equal(D.season.view(state).contract.prestige.after, after, '契約の画面と同じ値になる');
  }
});

test('settle：名鑑は40人まで。古い順に消える。id は契約どうしで重ならない', () => {
  const D = loadEngineFast();
  force.win(D);
  let profile = D.save.emptyProfile();
  const all = [];
  for (let seed = 1; seed <= 4; seed += 1) {
    const state = toEnd(D, create(D, seed));
    const alumni = D.season.view(state).contract.alumni;
    assert.ok(alumni.length > 5 && alumni.every((a) => /^m\d+$/.test(a.id)), '契約の画面の id は部員の id');
    const { alumni: kept } = state; // 保存するのは、向く区間の代わりに型を持つ形
    assert.deepEqual(alumni.map((a) => a.id), kept.map((a) => a.id));
    all.push(...kept.map((a) => ({ ...a, id: `c${seed}-${a.id}` })));
    profile = D.save.settle(profile, state);
    assert.deepEqual(profile.alumni, all.slice(-40), `契約${seed}`);
  }
  assert.ok(all.length > 41, `例が41人を超えていない（${all.length}）`);
  assert.equal(new Set(all.map((a) => a.id)).size, all.length);
  assert.ok(new Set(all.map((a) => a.id.split('-')[1])).size < all.length, '同じ部員の id が、別の契約に出ている例になっている');

  // ちょうど41人目：1人目だけが消える
  const { state } = contractOf('win', 99);
  const one = D.season.view(state).contract.alumni.length;
  const full = { ...profile, alumni: Array.from({ length: 41 - one }, (_, i) => ({ ...all[0], id: `c4-m${100 + i}` })) };
  const next = D.save.settle(full, state).alumni;
  assert.equal(next.length, 40);
  assert.equal(next[0].id, 'c4-m101');
});

test('settle：記録は速いほう、最高順位は上のほうが残る', () => {
  const { D, state } = contractOf('win', 21);
  const broken = state.records.map((r, i) => (r ? i : -1)).filter((i) => i >= 0);
  assert.ok(broken.length > 0, '区間新のある例になっている');
  const [k] = broken;
  const holder = { name: '前の 人', school: '前の大学' };
  const withTime = (time) => {
    const profile = D.save.emptyProfile();
    profile.records[k] = { time, holder };
    return D.save.settle(profile, state).records;
  };
  const mine = state.records[k];
  assert.deepEqual(withTime(mine.time + 1)[k], mine);
  assert.deepEqual(withTime(mine.time)[k], { time: mine.time, holder }, '同じ秒なら、前の記録のまま');
  assert.deepEqual(withTime(mine.time - 1)[k], { time: mine.time - 1, holder });
  assert.deepEqual(withTime(1).map((r) => r === null), state.records.map((r, i) => i !== k && r === null));
  assert.equal(mine.holder.school, '青空大学');

  const lost = contractOf('lose', 22).state; // 16位だけ
  const best = (bestRank, s) => D.save.settle({ ...D.save.emptyProfile(), bestRank }, s).bestRank;
  assert.deepEqual([best(null, lost), best(5, lost), best(5, state)], [16, 5, 1]);
  assert.equal(best(5, contractOf('fail', 23).state), 5, '一度も走らなかった契約では動かない');
});

test('carry：渡した評判・最高順位・記録で契約が始まり、profile とは中身を共有しない', () => {
  const { D, profile } = richSave();
  const carry = D.save.carry(profile);
  assert.deepEqual(carry, { prestige: profile.prestige, bestRank: profile.bestRank, records: profile.records });
  const state = create(D, 1, { carry });
  assert.deepEqual([state.prestige, state.prestigeStart, state.carryBest, state.records], [100, 100, 1, profile.records]);
  carry.records[0] = 'x';
  assert.notEqual(profile.records[0], 'x');
  assert.deepEqual(D.save.carry(D.save.emptyProfile()), { prestige: 0, bestRank: null, records: new Array(8).fill(null) });
});

// ---- 文字列にする・読む ----

test('checkpoint：毎年の春だけ state を返す（1年目の始めも）', () => {
  const D = loadEngineFast();
  let springs = 0;
  play(D, create(D, 4), {
    choose: chooser(D),
    visit(state) {
      const run = D.save.checkpoint(state);
      assert.equal(run, state.phase === 'recruit' ? state : null);
      if (run) springs += 1;
    },
  });
  assert.ok(springs >= 2);
  assert.equal(D.save.checkpoint(contractOf('win', 1).state), null);
});

test('pack → unpack で同じ値に戻る。50契約の、どの春の state も壊れていないと読める', () => {
  const { D, profile, run } = richSave();
  assert.deepStrictEqual(D.save.unpack(D.save.pack({ profile, run })), { profile, run, broken: false });
  assert.deepStrictEqual(D.save.unpack(D.save.pack({ profile, run: null })), { profile, run: null, broken: false });
  let springs = 0;
  for (let seed = 1; seed <= 50; seed += 1) {
    play(D, create(D, seed, { mode: seed % 2 ? 'normal' : 'easy', carry: D.save.carry(profile) }), {
      choose: chooser(D),
      visit(state) {
        const spring = D.save.checkpoint(state);
        if (!spring) return;
        springs += 1;
        assert.deepStrictEqual(D.save.unpack(D.save.pack({ profile, run: spring })), { profile, run: spring, broken: false }, `seed ${seed} ${state.year}年目`);
      },
    });
  }
  assert.ok(springs > 300);
});

test('続きから遊んだ結果が、保存せずに遊び続けた結果と同じ（同じ選びなら）', () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    const D = loadEngineFast();
    const straight = toEnd(D, create(D, seed));
    // 春が来るたびに文字列にして閉じ、別に読み込んだエンジンで続ける
    let engine = D;
    let state = create(D, seed);
    while (state.phase !== 'contract') {
      const text = engine.save.pack({ profile: engine.save.emptyProfile(), run: engine.save.checkpoint(state) });
      engine = loadEngineFast();
      const { run } = engine.save.unpack(text);
      const { year } = run;
      state = play(engine, run, { choose: chooser(engine), until: (s) => s.phase === 'recruit' && s.year > year });
    }
    assert.deepStrictEqual(state, straight, `seed ${seed}`);
    assert.deepStrictEqual(engine.save.settle(engine.save.emptyProfile(), state), D.save.settle(D.save.emptyProfile(), straight));
  }
});

// ---- 壊れた保存 ----

test('unpack：何もなければ空で broken: false。壊れた文字列・形の版違いは空で broken: true', () => {
  const { D, profile, run } = richSave();
  const empty = D.save.emptyProfile();
  for (const nothing of [null, undefined, '']) assert.deepEqual(D.save.unpack(nothing), { profile: empty, run: null, broken: false });
  const good = D.save.pack({ profile, run });
  const versioned = JSON.stringify({ ...JSON.parse(good), format: 999 });
  for (const bad of [good.slice(0, -1), good.slice(0, 500), 'こわれた', '{', 'null', '1', '"x"', '[]', '{}', '{"format":1}', '{"format":2}', versioned, 42, {}]) {
    assert.deepEqual(D.save.unpack(bad), { profile: empty, run: null, broken: true }, String(bad).slice(0, 20));
  }
});

// 改造の前（形の版1）の保存データ：能力が climb・descent だったときの形に戻したもの
function oldSave({ profile, run }) {
  const text = JSON.stringify({ format: 1, profile, run: { ...run, v: 1 } });
  return text.replaceAll('"mountain"', '"climb"').replaceAll('"rough"', '"descent"');
}

test('形の版は、保存データが 2、state が 5。版1（改造の前）のデータは、例外なく空になり broken: true', () => {
  const { D, profile, run } = richSave();
  const data = JSON.parse(D.save.pack({ profile, run }));
  assert.deepEqual([data.format, data.run.v, create(D, 1).v], [2, 5, 5]);
  const empty = { profile: D.save.emptyProfile(), run: null, broken: true };
  const old = oldSave({ profile, run });
  assert.ok(old.includes('"climb"') && !old.includes('"mountain"'));
  assert.deepEqual(D.save.unpack(old), empty);
  assert.deepEqual(D.save.unpack(JSON.stringify({ ...data, format: 1 })), empty, '中身が新しい形でも、版1なら空');
  assert.deepEqual(D.save.unpack(JSON.stringify({ ...data, format: '2' })), empty);
  // 保存データの版だけが新しくても、版1の途中の契約と、なくなった能力の名鑑は読まない
  assert.deepEqual(D.save.unpack(D.save.pack({ profile, run: JSON.parse(old).run })), { profile, run: null, broken: true });
  // 型を入れる前の版2：名鑑の1件（得意だけ）は、その1件だけを捨てる。途中の契約（state の版2）は読まない
  const { type, ...untyped } = profile.alumni[0];
  const alumni = [{ ...untyped, specialty: { key: 'speed', label: 'スピード' } }, { ...profile.alumni[1], type: { key: 'speed', label: 'スピード' } }, ...profile.alumni.slice(2)];
  assert.deepEqual(D.save.unpack(D.save.pack({ profile: { ...profile, alumni }, run: { ...run, v: 2 } })), {
    profile: { ...profile, alumni: profile.alumni.slice(2) }, run: null, broken: true,
  });
  // 伸び方のころの途中の契約（state の版3。見立てがない）は捨て、評判・名鑑・記録は残す。版の数だけを直しても読まない
  const strip = (list) => list.map(({ read, ...m }) => ({ ...m, pace: ['early', 'normal', 'late'].includes(m.pace) ? m.pace : 'normal' }));
  const version3 = { ...run, v: 3, members: strip(run.members), candidates: strip(run.candidates) };
  for (const v of [3, 4, 5]) assert.deepEqual(D.save.unpack(D.save.pack({ profile, run: { ...version3, v } })), { profile, run: null, broken: true });
  assert.deepEqual(D.save.unpack(D.save.pack({ profile, run: { ...run, v: 3 } })), { profile, run: null, broken: true });
  assert.equal(D.save.profileView(D.save.unpack(old).profile).contracts, 0, '空から遊べる');
});

test('unpack：run だけが壊れていたら、profile を生かして run は null', () => {
  const { D, profile, run } = richSave();
  const cases = {
    形の版が違う: { v: run.v + 1 },
    部員が足りない: { members: run.members.slice(1) },
    部員が多い: { members: [...run.members, run.members[0]] },
    部員の重なり: { members: [run.members[0], run.members[0], ...run.members.slice(2)] },
    候補が足りない: { candidates: run.candidates.slice(1) },
    春でない: { phase: 'train' },
    知らないモード: { mode: 'x' },
    年と記録が合わない: { year: 2 },
    免除が合わない: { exempt: !run.exempt },
    落ちた数が合わない: { failStreak: run.failStreak ? 0 : 1 },
    評判がない: { prestige: undefined },
    評判が範囲の外: { prestige: 101 },
    評判が最後の年と合わない: { prestige: run.prestige ? run.prestige - 1 : 1 },
    始まりの評判がない: { prestigeStart: undefined },
    始まりの評判が1年目と合わない: { prestigeStart: run.prestigeStart ? run.prestigeStart - 1 : 1 },
    年の評判がない: { history: run.history.map(({ prestige, ...y }) => y) },
    年の評判がつながらない: { history: run.history.map((y, i) => (i ? { ...y, prestige: { before: y.prestige.before - 1, after: y.prestige.after } } : y)) },
    年の収入がない: { history: run.history.map((y) => ({ ...y, income: null })) },
    走った年が評判で続投: { history: run.history.map((y) => ({ ...y, spared: true })) },
    能力が文字列: { members: run.members.map((m) => ({ ...m, abilities: { ...m.abilities, speed: '30' } })) },
    知らない型: { members: run.members.map((m) => ({ ...m, type: 'speed' })) },
    候補の素質がない: { candidates: run.candidates.map(({ pace, ...c }) => c) },
    知らない素質: { members: run.members.map((m) => ({ ...m, pace: 'x' })) },
    候補の見立てがない: { candidates: run.candidates.map(({ read, ...c }) => c) },
    知らない見立て: { members: run.members.map((m) => ({ ...m, read: 'high' })) },
    去年の並びがない: { lastLineup: null },
    去年の並びが足りない: { lastLineup: run.lastLineup.slice(1) },
    去年の並びの重なり: { lastLineup: [run.lastLineup[1], ...run.lastLineup.slice(1)] },
    去年の並びに今年の候補: { lastLineup: [run.candidates[0].id, ...run.lastLineup.slice(1)] },
    去年の並びに知らない部員が多い: { lastLineup: run.lastLineup.map((id, i) => (i < 4 ? `m90${i}` : id)) },
    去年の区間順位がない項目: { lastRanks: undefined },
    去年の区間順位が足りない: { lastRanks: run.lastRanks.slice(1) },
    去年の区間順位が範囲の外: { lastRanks: run.lastRanks.map((r, i) => (i ? r : 17)) },
    去年の区間順位が文字列: { lastRanks: run.lastRanks.map(String) },
    去年の区間順位と区間賞の数が合わない: { lastRanks: run.lastRanks.map((r) => (r === 1 ? 2 : r)).map((r, i) => (run.history[1].prizes || i ? r : 1)) },
    部費が負: { money: -1 },
    部費が小数: { money: 120.5 },
    部費が文字列: { money: '120' },
    部費がない: { money: undefined },
    スポンサーが上限より多い: { sponsors: 6 },
    スポンサーが負: { sponsors: -1 },
    スポンサーが小数: { sponsors: 1.5 },
    練習の途中の数が残っている: { train: { ...run.train, base: {} } },
    練習の途中の数がない項目: { train: { ...run.train, base: undefined } },
    個人メニューがない: { menus: undefined },
    個人メニューが配列: { menus: [] },
    個人メニューにいない部員: { menus: { m999: 1 } },
    個人メニューに候補: { menus: { [run.candidates[0].id]: 1 } },
    個人メニューが9区: { menus: { [run.members[0].id]: 9 } },
    個人メニューが0区: { menus: { [run.members[0].id]: 0 } },
    個人メニューが小数: { menus: { [run.members[0].id]: 1.5 } },
    個人メニューが文字列: { menus: { [run.members[0].id]: '4' } },
    能力が範囲の外: { members: run.members.map((m) => ({ ...m, abilities: { ...m.abilities, nerve: 101 } })) },
  };
  for (const [name, change] of Object.entries(cases)) {
    assert.deepEqual(D.save.unpack(D.save.pack({ profile, run: { ...run, ...change } })), { profile, run: null, broken: true }, name);
  }
  for (const bad of ['x', 1, [], {}]) assert.deepEqual(D.save.unpack(D.save.pack({ profile, run: bad })), { profile, run: null, broken: true });
  // profile だけが壊れていたら、run は生かす
  assert.deepEqual(D.save.unpack(D.save.pack({ profile: null, run })), { profile: D.save.emptyProfile(), run, broken: true });
});

test('unpack：名鑑の壊れた1件は、その1件だけを捨てる', () => {
  const { D, profile } = richSave();
  const { alumni } = profile;
  assert.ok(alumni.length >= 3);
  const without = { ...profile, alumni: [alumni[0], ...alumni.slice(2)] };
  const damaged = [null, 1, 'x', {}, { ...alumni[1], name: '' }, { ...alumni[1], school: null }, { ...alumni[1], total: 'x' }, { ...alumni[1], prizes: [{}] }, { ...alumni[1], id: 'm001' }, { ...alumni[1], id: alumni[0].id }];
  for (const bad of damaged) {
    const list = alumni.slice();
    list[1] = bad;
    assert.deepEqual(D.save.unpack(D.save.pack({ profile: { ...profile, alumni: list }, run: null })), { profile: without, run: null, broken: true }, JSON.stringify(bad));
  }
});

test('数でない値の保存データ：数の文字列は数に直し、ほかは捨てる。次の契約は必ず数で始まる', () => {
  const { D, profile } = richSave();
  const read = (change) => D.save.unpack(D.save.pack({ profile: { ...profile, ...change }, run: null }));
  for (const [value, fixed] of [['50', 50], [50.5, 50], ['x', 0], ['', 0], [null, 0], [[], 0], [{}, 0], [true, 0], [-5, 0], [150, 100]]) {
    const { profile: got, broken } = read({ prestige: value });
    assert.deepEqual([got.prestige, broken], [fixed, true], JSON.stringify(value));
    assert.equal(create(D, 1, { carry: D.save.carry(got) }).prestige, fixed);
    assert.equal(create(D, 1, { carry: D.save.carry({ ...profile, prestige: value }) }).prestige, fixed, 'unpack を通さなくても');
  }
  for (const [value, fixed] of [['3', 3], [0, null], [17, null], ['x', null], [2.5, null]]) assert.equal(read({ bestRank: value }).profile.bestRank, fixed, JSON.stringify(value));
  const good = { time: 3600, holder: { name: '甲 乙', school: '丙大学' } };
  const records = [good, { ...good, time: '3600' }, { time: 3600 }, 'x', { ...good, time: -1 }, null, 7];
  assert.deepEqual(read({ records }), { profile: { ...profile, records: [good, null, null, null, null, null, null, null] }, run: null, broken: true });
  // エンジンに直接渡されても、数で始まる
  assert.equal(create(D, 1, { carry: { prestige: '50' } }).prestige, 50);
  assert.equal(create(D, 1, { carry: { prestige: 'x' } }).prestige, 0);
});

test('契約の回数だけが失われても、次に足す名鑑の id は、残っているものと重ならない', () => {
  const { D, profile } = richSave();
  const { profile: got } = D.save.unpack(D.save.pack({ profile: { ...profile, contracts: 'x' }, run: null }));
  assert.equal(got.contracts, 2);
  const next = D.save.settle(got, contractOf('win', 31).state);
  assert.equal(new Set(next.alumni.map((a) => a.id)).size, next.alumni.length);
});

test('保存データのどこか1か所を壊しても例外が出ない。読めた run は最後まで遊べて、足せる', () => {
  const { D, profile, run } = richSave();
  const text = D.save.pack({ profile, run });
  const paths = [];
  const walk = (value, path) => {
    if (path.length) paths.push(path);
    if (value && typeof value === 'object') for (const key of Object.keys(value)) walk(value[key], [...path, key]);
  };
  walk(JSON.parse(text), []);
  const garbage = [null, 'x', -1, 1.5, 1e12, true, [], {}];
  let played = 0;
  let dropped = 0;
  paths.forEach((path, n) => {
    // どの場所にも2つずつ、順ぐりに違うものを入れる。「消す」も試す
    for (const bad of [undefined, garbage[n % garbage.length], garbage[(n + 3) % garbage.length]]) {
      const data = JSON.parse(text);
      let parent = data;
      for (const key of path.slice(0, -1)) parent = parent[key];
      parent[path[path.length - 1]] = bad;
      const got = D.save.unpack(JSON.stringify(data));
      D.save.profileView(got.profile);
      D.save.runView(got.run);
      assert.deepStrictEqual(D.save.unpack(D.save.pack(got)), { ...got, broken: false }, '読めたものは、そのまま保存しなおせる');
      if (path[0] !== 'run') continue;
      assert.deepEqual(got.profile, profile);
      if (!got.run) dropped += 1;
      else if (n % 5 === 0) {
        played += 1;
        assert.equal(D.save.settle(got.profile, toEnd(D, got.run)).contracts, 3, path.join('.'));
      }
    }
  });
  assert.ok(dropped > 500 && played > 5, `捨てた ${dropped}、遊べた ${played}`);
});

// ---- 画面が読む形 ----

test('profileView：api.md の形。記録のない区間は最初の値で holder が null。名鑑は新しい順', () => {
  const { D, profile } = richSave();
  const first = D.race.firstRecords();
  const empty = D.save.profileView(D.save.emptyProfile());
  assert.deepEqual(empty, {
    prestige: 0, contracts: 0, wins: 0, bestRank: null,
    sections: D.config.race.sections.map((s, i) => ({ no: i + 1, name: `${i + 1}区`, time: first[i], holder: null })),
    alumni: [], alumniMax: 40,
  });
  const view = D.save.profileView(deepFreeze(profile));
  assert.deepEqual(Object.keys(view), Object.keys(empty));
  assert.deepEqual([view.prestige, view.contracts, view.wins, view.bestRank], [100, 2, 20, 1]);
  assert.deepEqual(view.alumni, profile.alumni.slice().reverse().map(({ type, ...a }) => ({ ...a, sections: D.member.viewSuits(type.key), titles: D.member.titles(a.prizes) })));
  profile.records.forEach((r, i) => assert.deepEqual([view.sections[i].time, view.sections[i].holder], r ? [r.time, r.holder] : [first[i], null]));
  assert.ok(profile.records.some(Boolean) && !('lastSeed' in view));
});

test('保存する中身：名鑑の1件は型の key と label を持つ。見せるときに作るもの（向く区間・称号など）は入れない', () => {
  const { D, profile, run } = richSave();
  assert.ok(profile.alumni.length > 0);
  for (const a of [...profile.alumni, ...run.alumni]) assert.deepEqual(a.type, { key: a.type.key, label: D.config.member.types.find((t) => t.key === a.type.key).label });
  assert.ok(!/sections|marks|weak|odds|titles/.test(D.save.pack({ profile, run })), '向く区間・弱点・印・確率・称号は、見せるときに作る');
});

test('runView：続きからの1行。なければ null', () => {
  const { D, run } = richSave();
  assert.deepEqual(D.save.runView(run), { school: { name: '青空大学', color: 'gold' }, mode: { key: 'normal', label: '通常' }, year: 3, years: 10, exempt: run.exempt });
  assert.equal(D.save.runView(null), null);
});
