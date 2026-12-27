'use strict';
// 保存と、周回で残るもの（持ち主：qa）。企画書7節、docs/api.md 8節、D-014 から書く。
//
// 名鑑・記録・名門度などの「あるべき値」は、save.js や view.contract を読まず、遊んでいる間のイベント
// （区間賞、卒業、区間新、大会の順位、終わり方）だけから、このファイルで組み立てて突き合わせる。

const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./entry.js');

const { D, game } = load();
// 企画書7節（D-061）：評判は毎年の成績で動く。名鑑は40人まで
const BY_YEAR = { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 };
const MAX_ALUMNI = 40;
// 1契約のイベントから、評判を年ごとに数える。start：契約の始めの評判
function reputationAfter(events, start) {
  let reputation = start;
  let fails = 0;
  let result = null;
  let year = 1;
  for (const e of events.flat()) {
    if (e.type === 'qualified') {
      fails = e.passed ? 0 : fails + 1;
      if (!e.passed) result = 'failed';
    }
    if (e.type === 'raceFinished') {
      fails = 0;
      result = e.rank === 1 ? 'won' : e.rank <= 3 ? 'top3' : e.rank <= 8 ? 'seeded' : 'ran';
    }
    if (e.type === 'graduated') {
      const spared = year < 10 && fails >= 2 && reputation >= 40;
      reputation = Math.max(0, Math.min(100, reputation + BY_YEAR[result] - (spared ? 20 : 0)));
      year += 1;
    }
  }
  return reputation;
}
const AI = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'advised' };
// 先頭の2契約は、勇退（名鑑と評判が残る）と解任（評判が残ったまま次の監督へ）になる種を置く（この AI で探した。2026-12-27、T-645 の強さで探し直した）
const RETIRED_SEED = 31001;
const DISMISSED_SEED = 31025;

// docs/api.md 8節の「UI の手順」のとおりに1契約を遊ぶ。disk は保存してある文字列
function career(disk, seed, mode) {
  let { profile, run } = D.save.unpack(disk);
  assert.equal(run, null, '前の契約は終わっている');
  let state = game.create({ seed, mode, school: { name: '遠野', color: 'white' }, carry: D.save.carry(profile) });
  const log = { actions: [], events: [], springs: [], start: state };
  const write = () => {
    disk = D.save.pack({ profile, run: D.save.checkpoint(state) });
    const read = D.save.unpack(disk);
    assert.deepStrictEqual(read, { profile, run: state, broken: false }, `seed ${seed} ${state.year}年目：春の保存が読み戻せる`);
    log.springs.push({ at: log.actions.length, disk });
  };
  write();
  while (state.phase !== 'contract') {
    const action = D.sim.choose(state, AI);
    const out = game.apply(state, action);
    assert.notEqual(out.state, state, '断られない');
    state = out.state;
    log.actions.push(action);
    log.events.push(out.events);
    assert.deepStrictEqual(D.save.settle(profile, state).contracts, profile.contracts + (state.phase === 'contract' ? 1 : 0));
    if (D.save.checkpoint(state)) write();
  }
  profile = D.save.settle(profile, state);
  disk = D.save.pack({ profile, run: null });
  return { disk, profile, state, log };
}

// イベントだけから、この契約で残るはずのもの
function expected(seed, events) {
  const prizes = new Map();
  const out = { ending: null, wins: 0, ranks: [], records: [], alumni: [] };
  let year = 1;
  const sky = {}; // 発表された天候（1〜4区は1日目、5〜8区は2日目）。区間賞の1件には、その日の天候が付く（api.md 11.2節）
  for (const e of events.flat()) {
    if (e.type === 'weatherSet') sky[e.leg] = e.weather.key;
    if (e.type === 'sectionRun' && e.run.isPrize) {
      const { memberId, section, time, isRecord } = e.run;
      prizes.set(memberId, [...(prizes.get(memberId) || []), { year, section, time, isRecord, weather: sky[section <= 4 ? 'out' : 'back'] }]);
    }
    if (e.type === 'sectionRecord') out.records.push({ section: e.section, time: e.time, previous: e.previous });
    if (e.type === 'raceFinished') {
      out.ranks.push(e.rank);
      out.wins += e.rank === 1 ? 1 : 0;
    }
    if (e.type === 'graduated') {
      for (const m of e.members) if (prizes.has(m.id)) out.alumni.push({ id: m.id, name: m.name, prizes: prizes.get(m.id) });
    }
    if (e.type === 'yearStarted') year = e.year;
    if (e.type === 'contractEnded') out.ending = e.ending;
  }
  return out;
}

test('61契約を1つの保存データで続ける：評判・回数・優勝・最高順位・区間の記録・名鑑40人が、遊んだ出来事のとおり', () => {
  const first = D.race.firstRecords();
  let disk = null;
  let prestige = 0;
  let top = 0;
  let wins = 0;
  let best = null;
  const records = new Array(8).fill(null);
  let alumni = [];
  const endings = new Set();
  let newRecords = 0;
  let cut = 0;
  for (let n = 1; n <= 61; n += 1) {
    // 1つ目は勇退、2つ目は解任の契約。3つ目からの59契約は、シード 31114 から7ずつで、3つに1つが接待
    const seed = n === 1 ? RETIRED_SEED : n === 2 ? DISMISSED_SEED : 31100 + (n - 1) * 7;
    const done = career(disk, seed, n > 1 && (n - 1) % 3 === 0 ? 'easy' : 'normal');
    const want = expected(seed, done.log.events);
    if (n === 1) assert.equal(want.ending, 'retired', '先頭の契約は勇退');
    if (n === 2) assert.equal(want.ending, 'dismissed', '2つ目の契約は解任');
    disk = done.disk;
    endings.add(want.ending);
    prestige = reputationAfter(done.log.events, prestige);
    top = Math.max(top, prestige);
    wins += want.wins;
    for (const r of want.ranks) best = best === null ? r : Math.min(best, r);
    for (const r of want.records) {
      const now = records[r.section - 1] ? records[r.section - 1].time : first[r.section - 1];
      assert.ok(r.time < now, `契約${n} ${r.section}区：区間新は、それまでの記録より速い（${r.time} と ${now}）`);
      records[r.section - 1] = { time: r.time };
      newRecords += 1;
    }
    const added = want.alumni.map((a) => ({ ...a, id: `c${n}-${a.id}` }));
    cut += Math.max(0, alumni.length + added.length - MAX_ALUMNI);
    alumni = [...alumni, ...added].slice(-MAX_ALUMNI);

    const { profile } = done;
    assert.deepEqual([profile.contracts, profile.prestige, profile.wins, profile.bestRank], [n, prestige, wins, best], `契約${n}`);
    assert.deepEqual(profile.records.map((r) => (r ? r.time : null)), records.map((r) => (r ? r.time : null)), `契約${n} の記録`);
    assert.deepEqual(profile.alumni.map((a) => ({ id: a.id, name: a.name, prizes: a.prizes })), alumni, `契約${n} の名鑑`);
    assert.equal(new Set(profile.alumni.map((a) => a.id)).size, profile.alumni.length, 'id が重ならない');

    // 読み直してから同じ契約を渡しても、増えない（契約の画面で閉じて開く、二度押し）
    const reread = D.save.unpack(disk);
    assert.deepStrictEqual(reread, { profile, run: null, broken: false });
    assert.deepStrictEqual(D.save.settle(reread.profile, done.state), profile, `契約${n} の二重`);
    assert.deepStrictEqual(D.save.settle(D.save.settle(reread.profile, done.state), done.state), profile);
  }
  assert.ok(alumni.some((a) => a.prizes.some((p) => p.weather === 'snow')), '雪の日の区間賞がある名鑑');
  assert.deepEqual([...endings].sort(), ['dismissed', 'legend', 'retired']);
  assert.ok(cut > 5 && newRecords > 3 && top === 100, `消えた名鑑 ${cut}、区間新 ${newRecords}、評判の最大 ${top}`);
});

test('好きな所で閉じて、最後の春の保存から同じ選びを繰り返すと、同じイベントと同じ結果になる（記録を持ち越した契約も）', () => {
  let disk = null;
  const rng = D.rng.stream(1, 'qa-quit');
  let later = 0;
  for (let n = 1; n <= 25; n += 1) {
    const done = career(disk, 52000 + n, n % 2 ? 'normal' : 'easy');
    disk = done.disk;
    const quit = rng.int(done.log.actions.length);
    const spring = done.log.springs.filter((s) => s.at <= quit).pop();
    if (spring.at > 0) later += 1;
    let { run: state } = D.save.unpack(spring.disk);
    for (let i = spring.at; i < done.log.actions.length; i += 1) {
      const out = game.apply(state, done.log.actions[i]);
      assert.deepStrictEqual(out.events, done.log.events[i], `契約${n} の ${i} 手目`);
      state = out.state;
    }
    assert.deepStrictEqual(state, done.state);
  }
  assert.ok(later > 8, `2年目以降から続けた例が ${later}`);
});

test('壊れた保存の4つ（壊れた文字列・形の版違い・run だけ・名鑑の1件だけ）は、例外を出さず api.md 8節のとおりに読める', () => {
  let disk = null;
  for (let n = 1; n <= 6; n += 1) disk = career(disk, 64000 + n, 'easy').disk;
  const { profile } = D.save.unpack(disk);
  assert.ok(profile.alumni.length >= 3);
  const run = game.create({ seed: 64999, mode: 'normal', carry: D.save.carry(profile) });
  const saved = JSON.parse(D.save.pack({ profile, run }));
  const empty = D.save.emptyProfile();
  const read = (change) => {
    const data = structuredClone(saved);
    change(data);
    return D.save.unpack(JSON.stringify(data));
  };
  const text = JSON.stringify(saved);
  for (const bad of [text.slice(0, text.length >> 1), `${text}}`, '\u0000', 'undefined']) {
    assert.deepStrictEqual(D.save.unpack(bad), { profile: empty, run: null, broken: true });
  }
  assert.deepStrictEqual(read((d) => (d.format += 1)), { profile: empty, run: null, broken: true });
  assert.deepStrictEqual(read((d) => (d.run.v += 1)), { profile, run: null, broken: true });
  assert.deepStrictEqual(read((d) => d.run.members.pop()), { profile, run: null, broken: true });
  assert.deepStrictEqual(read((d) => delete d.profile.alumni[1].prizes), {
    profile: { ...profile, alumni: profile.alumni.filter((_, i) => i !== 1) }, run, broken: true,
  });
  for (const nothing of [null, '']) assert.deepStrictEqual(D.save.unpack(nothing), { profile: empty, run: null, broken: false });
});

test('carry.prestige が数でなくても、契約は 0〜100 の数の名門度で始まり、候補の能力が数になる', () => {
  for (const value of [undefined, null, NaN, 'x', '', {}, [], 'constructor', '50', Infinity, -Infinity, -7, 300]) {
    const state = game.create({ seed: 5, mode: 'normal', carry: { prestige: value } });
    const v = game.view(state);
    assert.ok(Number.isFinite(v.prestige) && v.prestige >= 0 && v.prestige <= 100, `${String(value)} → ${v.prestige}`);
    for (const c of state.candidates) for (const x of Object.values(c.abilities)) assert.ok(x >= 1 && x <= 100);
    assert.equal(D.save.unpack(D.save.pack({ profile: D.save.emptyProfile(), run: state })).broken, false, String(value));
  }
});

test('profileView と runView：api.md の形。まだ何もないときと、途中の契約があるとき', () => {
  const view = D.save.profileView(D.save.emptyProfile());
  assert.deepEqual(Object.keys(view).sort(), ['alumni', 'alumniMax', 'bestRank', 'contracts', 'prestige', 'sections', 'wins']);
  // 企画書6節と論点9：記録の最初の値は、1区から 1:01:00、1:05:45、0:59:45、1:09:30、0:57:45、1:01:15、1:10:45、1:07:00
  assert.deepEqual(view.sections.map((s) => [s.no, s.name, s.time, s.holder]), [3660, 3945, 3585, 4170, 3465, 3675, 4245, 4020].map((t, i) => [i + 1, `${i + 1}区`, t, null]));
  assert.equal(D.save.runView(null), null);
  const run = game.create({ seed: 8, mode: 'easy', school: { name: '白波', color: 'indigo' } });
  assert.deepEqual(D.save.runView(run), { school: { name: '白波', color: 'indigo' }, mode: { key: 'easy', label: '接待' }, year: 1, years: 10, exempt: false });
});

// 改造の前（版1。能力は上り・下り）の試遊版の保存は、引き継がない（企画書7節、api.md 8節）
test('版1の保存データ（改造の前の形）は、例外を出さず、名鑑も続きも空になって broken', () => {
  let disk = null;
  for (let n = 1; n <= 6; n += 1) disk = career(disk, 64000 + n, 'easy').disk;
  const { profile } = D.save.unpack(disk);
  assert.ok(profile.alumni.length >= 3 && profile.contracts === 6);
  const run = game.create({ seed: 64999, mode: 'normal', carry: D.save.carry(profile) });
  const rename = { mountain: 'climb', rough: 'descent' };
  const old = JSON.parse(D.save.pack({ profile, run }).replace(/"(mountain|rough)"/g, (_, k) => `"${rename[k]}"`));
  assert.ok(JSON.stringify(old).includes('"climb"'), '古い key に替わっている');
  old.format = 1;
  old.run.v = 1;
  assert.deepStrictEqual(D.save.unpack(JSON.stringify(old)), { profile: D.save.emptyProfile(), run: null, broken: true });
});

// 版3（素質と見立てがない形。api.md 8節、T-610 の8）：途中の契約は捨て、名門度・名鑑・記録は残る
test('版3の途中の契約は読めず（run は null、broken）、名門度・名鑑・記録は残る。版5の run は、見立てや素質の key が知らないものなら捨てる', () => {
  let disk = null;
  for (let n = 1; n <= 6; n += 1) disk = career(disk, 64000 + n, 'easy').disk;
  const { profile } = D.save.unpack(disk);
  assert.ok(profile.alumni.length >= 3 && profile.prestige > 0 && profile.records.some((r) => r));
  const run = game.create({ seed: 64999, mode: 'normal', carry: D.save.carry(profile) });
  assert.equal(run.v, 5);
  const saved = JSON.parse(D.save.pack({ profile, run }));
  const read = (change) => {
    const data = structuredClone(saved);
    change(data.run);
    return D.save.unpack(JSON.stringify(data));
  };
  const dropped = { profile, run: null, broken: true };
  // 版3の形：見立て（read）がなく、素質の代わりに伸び方（early・normal・late）
  assert.deepStrictEqual(read((r) => {
    r.v = 3;
    for (const m of [...r.members, ...r.candidates]) {
      delete m.read;
      m.pace = 'normal';
    }
  }), dropped);
  assert.deepStrictEqual(read((r) => (r.v = 3)), dropped);
  for (const [key, value] of [['read', 'unknown'], ['pace', 'slow'], ['type', 'x'], ['read', undefined], ['pace', undefined]]) {
    assert.deepStrictEqual(read((r) => (r.members[0][key] = value)), dropped, `部員の ${key} = ${value}`);
    assert.deepStrictEqual(read((r) => (r.candidates[5][key] = value)), dropped, `候補の ${key} = ${value}`);
  }
  assert.deepStrictEqual(read(() => {}), { profile, run, broken: false });
});
