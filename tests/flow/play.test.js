'use strict';
// 通しプレイの自動テスト（持ち主：qa）。でたらめな操作で多数回、契約の終わりまで遊ばせる。
// - 例外が出ない、必ず終わりに着く、能力が 1〜100、人数と学年の数が合う、順位・秒差・合計の数が合う
// - apply は渡された state を書き換えない（state を凍らせて渡す）。view とイベントは state と中身を共有しない
// - 途中で壊れた操作を混ぜる：例外が出ない。企画書と docs/api.md 5節に合わない操作は断り、state は同じもの
// - 見せてはいけない値（docs/api.md 7節の表）を、目立つ値に差し替えても、view とイベントに出ない
// 保存（企画書7節）は T-104 で足す。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { engineFiles } = require('../helpers/engine.js');
const { load } = require('./entry.js');

const { D, game } = load();
const RUNS = 200; // 2千回の「終わりに着く」は tests/engine/season-play.test.js。ここは1歩ごとに全部を見る

function freeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}

// JSON にできる素の値だけ（NaN・Infinity・undefined・関数なし）
function plain(v, path) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
  if (typeof v === 'number') return assert.ok(Number.isFinite(v), `${path} = ${v}`);
  assert.equal(typeof v, 'object', `${path} の型`);
  for (const [k, x] of Object.entries(v)) plain(x, `${path}.${k}`);
}

// 出せる操作かを、docs/api.md 5節の文だけで決める
function legal(state, v, a) {
  if (!a || typeof a !== 'object') return false;
  const distinct = (list, n) => Array.isArray(list) && Array.from(list).length === n && new Set(list).size === n;
  const now = { recruit: 'recruit', entry: 'enter', result: 'next' }[v.phase]
    || (v.phase === 'review' ? 'next' : v.phase === 'train' ? (v.train.done ? 'next' : 'train') : v.phase === 'qualifier' ? (v.qualifier.done ? 'next' : 'qualify') : v.phase === 'race' ? (v.race.done ? 'next' : 'run') : null);
  // 引き直し（T-649）：本番の途中で、残りがあるときだけ
  if (a.type === 'deal') return v.phase === 'race' && !v.race.done && v.race.dealsLeft > 0;
  if (typeof a.type !== 'string' || a.type !== now) return false;
  if (now === 'recruit') return distinct(a.picks, 3) && Array.from(a.picks).every((i) => v.recruit.candidates.some((c) => c.index === i));
  if (now === 'train') return legalTrain(state, v, a);
  if (now === 'enter') return distinct(a.lineup, 8) && Array.from(a.lineup).every((id) => v.members.some((m) => m.id === id && m.canRun));
  // 声の札（T-649）：声なしか、いま手にある3枚のどれか
  if (now === 'run') return a.call === undefined || a.call === null || state.day.hand.includes(a.call);
  return true;
}

// 行き先と個人メニュー（docs/api.md 11.6節「操作」と断る条件の表）。menus・keep は省ける
const COSTS = { home: 0, cross: 100, altitude: 100, abroad: 330, sales: 0 };
function legalTrain(state, v, a) {
  if (typeof a.place !== 'string' || !Object.hasOwn(COSTS, a.place)) return false;
  if (a.place !== 'home' && v.season !== 'summer') return false;
  if (COSTS[a.place] > v.money.amount) return false;
  const menus = a.menus === undefined ? {} : a.menus;
  if (menus === null || typeof menus !== 'object' || Array.isArray(menus)) return false;
  if (!Object.keys(menus).every((id) => state.members.some((m) => m.id === id))) return false;
  if (!Object.values(menus).every((no) => Number.isInteger(no) && no >= 1 && no <= 8)) return false;
  const keep = a.keep === undefined ? [] : a.keep;
  return Array.isArray(keep) && Array.from(keep).every((id) => Object.hasOwn(menus, id)) && new Set(Array.from(keep)).size === keep.length;
}

// 壊れた操作（型の違い、欠け、NaN、文字列の番号、穴のある配列、など）
function junk(rng, state) {
  const ids = state.members.map((m) => m.id);
  const odd = [undefined, null, NaN, Infinity, -1, 0, 1, 1.5, 6, 1e9, '', '0', '1', 'push', 'calm', 'zone', 'secret', 'speed', true, {}, [], ['push'], '__proto__', 'constructor'];
  const item = () => (rng.next() < 0.5 ? rng.pick(odd) : rng.next() < 0.5 ? rng.pick(ids) : rng.int(6));
  const list = (n) => {
    const base = rng.next() < 0.5 ? rng.shuffle(ids) : rng.shuffle([0, 1, 2, 3, 4, 5]);
    const out = base.slice(0, rng.next() < 0.7 ? n : rng.int(n + 3));
    const at = rng.int(Math.max(1, out.length));
    const how = rng.int(5);
    if (how === 0) out[at] = item();
    if (how === 1) delete out[at]; // 穴（欠けた値）
    if (how === 2) out[at] = out[(at + 1) % out.length];
    if (how === 3) out.push(item());
    return out;
  };
  const type = rng.next() < 0.8 ? rng.pick(['recruit', 'train', 'qualify', 'enter', 'run', 'deal', 'next']) : rng.pick(odd);
  const action = { type };
  if (type === 'recruit') action.picks = rng.next() < 0.9 ? list(3) : rng.pick(odd);
  if (type === 'enter') action.lineup = rng.next() < 0.9 ? list(8) : rng.pick(odd);
  if (type === 'train') {
    if (rng.next() < 0.9) action.place = rng.next() < 0.6 ? rng.pick(['home', 'home', 'cross', 'altitude', 'abroad', 'sales']) : item();
    if (rng.next() < 0.5) action.menus = rng.next() < 0.3 ? item() : Object.fromEntries(Array.from(list(3), (id) => [id, rng.next() < 0.85 ? 1 + rng.int(8) : item()]));
    if (rng.next() < 0.3) action.keep = rng.next() < 0.3 ? item() : rng.next() < 0.5 ? Object.keys(action.menus || {}).slice(0, 2) : list(2);
  }
  if (type === 'run' && rng.next() < 0.9) action.call = item();
  return rng.next() < 0.97 ? action : rng.pick(odd);
}

test(`でたらめな操作で ${RUNS} 回：例外なく契約の終わりに着き、能力・人数・順位・秒差・合計が合う`, () => {
  const endings = new Set();
  // でたらめに遊ぶと、いまの強さ（D-066 の仮の強さ）では優勝がまず出ず、「名将」の終わり方を通らない。
  // 運に任せず通すために、ライバルをいちばん弱くしたエンジンでも8回まわす（確かめる中身は同じ）
  const strong = load();
  strong.D.config.race.rivals.weakest = -1000;
  for (let seed = 1; seed <= RUNS + 8; seed += 1) {
    const g = seed > RUNS ? strong.game : game;
    const rng = D.rng.stream(seed, 'qa-play');
    let state = freeze(g.create({ seed: 100000 + seed, mode: rng.pick(['normal', 'easy']), school: { name: rng.pick(['', 'あ', 'とても長い大学の名前です']), color: rng.pick(['gold', 'x']) } }));
    const sum = { prizes: 0, records: 0 };
    let spins = 0;
    let steps = 0;
    for (;;) {
      const actions = g.actions(state);
      if (!actions.length) break;
      let action = rng.pick(actions);
      if (action.type === 'enter') {
        action = { type: 'enter', lineup: rng.shuffle(state.members.filter((m) => m.rest === 0).map((m) => m.id)).slice(0, 8) };
      }
      if (action.type === 'train') {
        const menus = Object.fromEntries(state.members.filter(() => rng.next() < 0.6).map((m) => [m.id, 1 + rng.int(8)]));
        action = { ...action, menus, keep: Object.keys(menus).filter(() => rng.next() < 0.2) };
      }
      const year = state.year;
      const out = g.apply(state, action);
      assert.ok(!out.events.some((e) => e.type === 'rejected'), `seed ${seed}：actions の操作が断られた`);
      state = freeze(out.state);
      steps += 1;
      // 上限は、朝の入れ替え（最大8手）と引き直し（大会ごとに3手、最大12手）を足した数
      // 10年ぶん（1年は多くて23手＋引き直しと入れ替え）
      assert.ok(steps <= 260, `seed ${seed}：終わらない`);
      if (['train', 'qualify', 'run'].includes(action.type)) spins += 1;

      const v = g.view(state);
      plain(v, 'view');
      plain(out.events, 'events');
      plain(state, 'state');
      for (const m of state.members) for (const x of Object.values(m.abilities)) assert.ok(x >= 1 && x <= 100, `seed ${seed} 能力 ${x}`);
      const grades = [1, 2, 3, 4].map((g) => v.members.filter((m) => m.grade === g).length);
      assert.deepEqual(grades, v.phase === 'recruit' ? [0, 3, 3, 3] : [3, 3, 3, 3], `seed ${seed} ${v.phase}`);
      assert.equal(new Set(v.members.map((m) => m.id)).size, v.members.length);
      assert.equal(new Set(v.members.map((m) => m.name)).size, v.members.length);
      assert.ok(v.year >= 1 && v.year <= 10 && v.failStreak >= 0 && v.failStreak <= 10);
      assert.ok(v.members.filter((m) => m.canRun).length >= 8, `seed ${seed}：走れる部員が8人を割った`);
      if (action.type === 'run') {
        const run = out.events[0].run;
        sum.prizes += run.isPrize ? 1 : 0;
        sum.records += run.isRecord ? 1 : 0;
        const s = v.race.standings;
        const at = s.findIndex((t) => t.isMine);
        assert.ok(run.rankAfter >= 1 && run.rankAfter <= 16 && run.gapAfter >= 0 && run.sectionRank >= 1 && run.sectionRank <= 16);
        assert.deepEqual(s.map((t) => [t.rank, t.gapSec]), s.map((t, i) => [i + 1, t.total - s[0].total]));
        assert.deepEqual(v.race.ahead, at ? { name: s[at - 1].name, gapSec: s[at].total - s[at - 1].total } : null);
        assert.deepEqual(v.race.behind, at < 15 ? { name: s[at + 1].name, gapSec: s[at + 1].total - s[at].total } : null);
        assert.equal(v.race.nextHandoffLost, v.race.next !== null && v.race.handoffsLost.includes(v.race.next));
      }
      // 年が終わったら、その年のスピンの数（予選会ありで12、免除で11、落選の年は4）
      if (state.year !== year || v.phase === 'contract') {
        const y = v.history.at(-1);
        assert.equal(spins, y.exempt ? 11 : y.qualifier.passed ? 12 : 4, `seed ${seed} ${y.year}年目のスピン`);
        spins = 0;
      }
    }
    const v = g.view(state);
    assert.equal(v.phase, 'contract');
    const total = (key) => v.history.reduce((n, y) => n + y[key], 0);
    assert.deepEqual([v.contract.prizes, v.contract.records], [sum.prizes, sum.records]);
    assert.deepEqual([total('prizes'), total('records')], [sum.prizes, sum.records]);
    assert.equal(v.contract.wins, v.history.filter((y) => y.won).length);
    assert.equal(v.contract.seeds, v.history.filter((y) => y.seeded).length);
    const ranks = v.history.filter((y) => y.ran).map((y) => y.rank);
    assert.equal(v.contract.bestRank, ranks.length ? Math.min(...ranks) : null);
    const p = v.contract.prestige;
    assert.ok(p.after >= 0 && p.after <= 100 && p.after === p.before + p.delta);
    endings.add(v.contract.ending);
  }
  assert.deepEqual([...endings].sort(), ['dismissed', 'legend', 'retired']);
});

// 配列の穴は「穴」と書く（JSON では null と見分けがつかないため）
const dump = (a) => JSON.stringify(a, (k, x) => (Array.isArray(x) ? Array.from({ length: x.length }, (_, i) => (i in x ? x[i] : '穴')) : x));

test('勧誘は、ちょうど3人を選んだときだけ通る（長さ3でも中が2人しかない配列は断る）', () => {
  const state = game.create({ seed: 1 });
  const holes = new Array(3);
  holes[0] = 0;
  holes[1] = 1;
  for (const picks of [[0, 1, , ], [, 0, 1], [0, , 1], holes]) { // eslint-disable-line no-sparse-arrays
    const out = game.apply(state, { type: 'recruit', picks });
    assert.deepEqual([out.events[0].type, out.state.members.length], ['rejected', 9], dump(picks));
    assert.equal(out.state, state);
  }
});

test('壊れた操作：例外が出ない。出せない操作は rejected で state は渡されたもの、出せる操作だけが通る', () => {
  const rng = D.rng.stream(7, 'qa-junk');
  const phases = new Set();
  let rejected = 0;
  const wrong = [];
  for (let seed = 1; seed <= 60; seed += 1) {
    let state = freeze(game.create({ seed }));
    for (;;) {
      const actions = game.actions(state);
      const v = game.view(state);
      phases.add(v.phase);
      for (let i = 0; i < 25; i += 1) {
        const action = junk(rng, state);
        const out = game.apply(state, action); // 例外が出たら落ちる
        const ok = !(out.events[0] && out.events[0].type === 'rejected');
        if (ok !== legal(state, v, action)) wrong.push(`${v.phase} seed ${seed}：${ok ? '通った' : '断られた'} ${dump(action)}`);
        if (!ok) {
          rejected += 1;
          assert.equal(out.state, state);
          assert.equal(out.events.length, 1);
        }
      }
      if (!actions.length) break;
      const next = rng.pick(actions);
      state = freeze(game.apply(state, next).state);
    }
  }
  assert.equal(phases.size, 8);
  assert.ok(rejected > 10000);
  assert.deepEqual(wrong.slice(0, 8), [], `${wrong.length}件が約束と違う`);
});

test('view とイベントを書き換えても、state と次の view は変わらない', () => {
  const smash = (v) => {
    if (!v || typeof v !== 'object') return;
    for (const k of Object.keys(v)) {
      smash(v[k]);
      v[k] = 'x';
    }
  };
  for (let seed = 1; seed <= 8; seed += 1) {
    let state = game.create({ seed });
    for (;;) {
      const actions = game.actions(state);
      const before = JSON.stringify([state, game.view(state), D.config]);
      smash(game.view(state));
      assert.equal(JSON.stringify([state, game.view(state), D.config]), before);
      if (!actions.length) break;
      const out = game.apply(state, actions[0]);
      const kept = JSON.stringify([out.state, D.config]);
      smash(out.events);
      assert.equal(JSON.stringify([out.state, D.config]), kept, actions[0].type);
      state = out.state;
    }
  }
});

// 見せてはいけない値を、目立つ値（9百万台など）に差し替えて、view とイベントの全部の数と文字から探す
test('見せてはいけない値：候補の能力、これからの出来・ライバルのタイム・記録、seed、突破ラインが、view とイベントに現れない', () => {
  const marks = /9\d{6}|700000123|4123456789|987654/;
  const scan = (value, label) => {
    const json = JSON.stringify(value);
    assert.ok(!marks.test(json), `${label}：${json.match(marks)}`);
    assert.ok(!/"(seed|forms?|day|rivals|power|score|luck|line|carryBest|lastSeed)":/.test(json), `${label}：中の項目の名前がある`);
  };
  const poisoned = (s) => {
    const x = structuredClone(s);
    x.seed = 4123456789;
    // 候補の5つの能力は見せないが、総合は札に出る（docs/api.md 7節）。総合を変えずに、能力だけを目立つ値にする
    (x.candidates || []).forEach((c, i) => {
      const before = D.member.total(c);
      const keys = Object.keys(c.abilities);
      [9000000 + i, -(9000000 + i), 9100000 + i, -(9100000 + i)].forEach((shift, k) => (c.abilities[keys[k]] += shift));
      assert.equal(Math.floor(D.member.total(c)), Math.floor(before), '総合が変わっていない');
    });
    if (x.day) {
      const n = x.day.calls.length;
      for (const id of Object.keys(x.day.forms)) if (!x.day.lineup.slice(0, n).includes(id)) x.day.forms[id] = 0.700000123;
      for (const r of x.day.rivals) for (let i = n; i < 8; i += 1) r.times[i] = 9100000 + i;
      for (let i = n; i < 8; i += 1) x.day.records[i] = 9200000 + i;
    }
    return x;
  };
  const line = load();
  line.D.config.qualifier.line = 987654.5;
  const phases = new Set();
  for (let seed = 1; seed <= 40; seed += 1) {
    const rng = D.rng.stream(seed, 'qa-secret');
    let state = game.create({ seed });
    for (;;) {
      const dirty = poisoned(state);
      phases.add(state.phase);
      scan(game.view(dirty), `seed ${seed} ${state.phase} の view`);
      // T-604 の2：候補の能力だけを変えた（総合は同じ）state から、勧誘の view は1つも変わらない。
      // seed も違う state からは、seed と id で決まる顔と得意な天候（api.md 11.5・11.8節）のほかは変わらない
      if (state.phase === 'recruit') {
        assert.deepStrictEqual(game.view({ ...dirty, seed: state.seed }), game.view(state), `seed ${seed} ${state.year}年目の勧誘の view（候補の能力）`);
        const strip = (view) => JSON.parse(JSON.stringify(view, (k, x) => (k === 'face' || k === 'like' ? undefined : x)));
        assert.deepStrictEqual(strip(game.view(dirty)), strip(game.view(state)), `seed ${seed} ${state.year}年目の勧誘の view（seed も）`);
      }
      scan(line.game.view(state), `seed ${seed} ${state.phase} の view（突破ライン）`);
      scan(game.apply(dirty, { type: 'x' }).events, '断ったイベント');
      const actions = game.actions(state);
      if (!actions.length) break;
      const action = rng.pick(actions);
      // 次の1区間のぶんは本物にして走らせ、その先の目立つ値がイベントに出ないことを見る
      if (action.type === 'run') {
        const n = state.day.calls.length;
        dirty.day.forms[state.day.lineup[n]] = state.day.forms[state.day.lineup[n]];
        dirty.day.rivals.forEach((r, i) => (r.times[n] = state.day.rivals[i].times[n]));
        dirty.day.records[n] = state.day.records[n];
        const out = game.apply(dirty, action);
        scan(out.events, `seed ${seed} ${n + 1}区のイベント`);
        scan(game.view(out.state), `seed ${seed} ${n + 1}区のあとの view`);
      } else {
        const out = game.apply(dirty, action);
        scan(out.events, `seed ${seed} ${action.type} のイベント`);
      }
      state = game.apply(state, action).state;
    }
  }
  assert.equal(phases.size, 8);
});

// ほかの通しのテストは速い読み込み（loadEngineFast）を使うので、Node の道具が見えてしまう。
// ここだけは何もないコンテキストに読み込み、乱数と時計も使えなくして、1契約を通す
test('エンジンは画面・Node・Math.random・Date に頼らずに、1契約を最後まで通せる', () => {
  const context = vm.createContext({});
  vm.runInContext("Math.random = () => { throw new Error('Math.random'); }; Date = undefined;", context);
  for (const file of engineFiles()) vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  const bare = load(() => context.Dopa).game;
  let state = bare.create({ seed: 1 });
  for (let guard = 0; guard < 500 && bare.actions(state).length; guard += 1) {
    const out = bare.apply(state, bare.actions(state)[0]);
    assert.notEqual(out.events[0]?.type, 'rejected');
    state = out.state;
    bare.view(state);
  }
  assert.equal(state.phase, 'contract');
});
