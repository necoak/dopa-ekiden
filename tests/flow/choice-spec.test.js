'use strict';
// 練習の見込みと結果の秒、漏れ、前の版の保存からの続き（持ち主：qa。T-639 の検証で足し、段3と個人メニューの形に直した）。
// 「勧誘の3案」は1つの表（T-648）に替わった。その確かめは recruit-grid-spec.test.js。札の順・おすすめ・理由は menu-spec.test.js。
//
// 期待値は docs/game-design.md 6節（区間の表）、docs/api.md 7節・11.5節・11.6節の決まりから写す。advice.js・train.js の式は写さない。
// 見込みと結果の秒は、state の能力と、下の区間の表（秒＝係数×適性）から数え直す。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./entry.js');

const { D, game } = load();

const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const PACE_KEYS = ['genius', 'early', 'normal', 'late', 'lazy'];
// 企画書6節の区間の表：[係数（秒／適性1）, 効く能力]
const SECTIONS = [
  [1.0, { nerve: 0.6, speed: 0.4 }],
  [2.5, { speed: 0.5, stamina: 0.5 }],
  [1.5, { speed: 0.6, rough: 0.4 }],
  [4.0, { mountain: 1 }],
  [2.5, { mountain: 0.5, rough: 0.5 }],
  [1.5, { speed: 0.6, rough: 0.4 }],
  [2.5, { stamina: 1 }],
  [2.0, { nerve: 0.5, stamina: 0.5 }],
];
const fitOf = (abilities, no) => Object.entries(SECTIONS[no - 1][1]).reduce((a, [k, w]) => a + abilities[k] * w, 0);
const json = (v) => JSON.stringify(v);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

const AI = (recruit, place, menu = 'advised') => ({ recruit, place, menu, lineup: 'fit', call: 'dealer', swap: 'morning' });
const RECRUITS = ['advised', 'total', 'gamble', 'random'];
const PLACE_WAYS = ['advised', 'random', 'use', 'sell', 'camp'];
const MENU_WAYS = ['advised', 'none', 'suit', 'next'];

function walk(seed, visit, mode = seed % 3 ? 'normal' : 'easy') {
  let state = game.create({ seed, mode });
  const ai = AI(RECRUITS[seed % RECRUITS.length], PLACE_WAYS[seed % PLACE_WAYS.length], MENU_WAYS[seed % MENU_WAYS.length]);
  for (let i = 0; i < 600 && state.phase !== 'contract'; i += 1) {
    const action = D.sim.choose(state, ai);
    const out = game.apply(state, action);
    assert.notEqual(out.state, state, '断られない');
    visit(state, action, out);
    state = out.state;
  }
  assert.equal(state.phase, 'contract');
  return state;
}

// ===========================================================================
// 漏れない
// ===========================================================================

// 候補の、見せていない能力（合計はそのまま）と素質を替える
function hide(state, how) {
  const next = JSON.parse(JSON.stringify(state));
  next.candidates.forEach((c, i) => {
    if (how.pace !== undefined) c.pace = PACE_KEYS[(how.pace + i) % PACE_KEYS.length];
    if (how.turn) {
      const values = KEYS.map((k) => c.abilities[k]);
      KEYS.forEach((k, j) => { c.abilities[k] = values[(j + how.turn) % KEYS.length]; });
    }
    if (how.flat) {
      const mean = sum(KEYS.map((k) => c.abilities[k])) / KEYS.length;
      KEYS.forEach((k) => { c.abilities[k] = mean; });
    }
  });
  return next;
}

test('漏れない：候補の能力と素質だけを替えても、勧誘の view と自動の選びが1文字も変わらない', () => {
  const hows = [{ pace: 0 }, { pace: 1 }, { pace: 2 }, { pace: 3 }, { pace: 4 }, { turn: 1 }, { turn: 2 }, { turn: 3 }, { turn: 4 }, { flat: true }];
  let count = 0;
  for (let seed = 1; seed <= 50; seed += 1) {
    walk(seed, (state) => {
      if (state.phase !== 'recruit') return;
      const base = json(game.view(state));
      const picks = json(D.sim.choose(state, AI('advised', 'advised', 'advised')));
      for (const how of hows) {
        const other = hide(state, how);
        assert.equal(json(game.view(other)), base, `seed ${seed} year ${state.year} ${json(how)}: view が変わる`);
        assert.equal(json(D.sim.choose(other, AI('advised', 'advised', 'advised'))), picks, `seed ${seed}: 自動の選びが変わる`);
      }
      count += 1;
    });
  }
  assert.ok(count > 350, String(count));
});

test('漏れない：まだ開いていない新入生の素質を替えても、練習の見込み・表・おすすめが変わらない', () => {
  let count = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    walk(seed, (state) => {
      if (state.phase !== 'train' || state.train.done !== 0) return;
      const base = json(game.view(state));
      for (let p = 0; p < PACE_KEYS.length; p += 1) {
        const other = JSON.parse(JSON.stringify(state));
        other.members.filter((m) => m.grade === 1).forEach((m, i) => { m.pace = PACE_KEYS[(p + i) % PACE_KEYS.length]; });
        assert.equal(json(game.view(other)), base, `seed ${seed} year ${state.year} pace ${p}`);
      }
      count += 1;
    });
  }
  assert.ok(count > 350, String(count));
});

// ===========================================================================
// 練習の見込みと、結果の秒
// ===========================================================================

function checkResult(before, after, action, where, seen) {
  const shown = game.view(before).train;
  const view = game.view(after).train;
  const last = view.last;
  const board = game.trainBoard(before, { menus: action.menus || {}, place: action.place });
  for (const p of board.places) {
    assert.ok(p.sections.length === 8 && p.sections.every((x) => Number.isInteger(x) && x >= 0), where);
    assert.equal(sum(p.sections), p.sec, `${where} ${p.key}: 区間の秒の合計が、札の秒`);
  }
  assert.equal(last.expected, board.places.find((p) => p.key === action.place).sec, `${where}: 「見込み」は、回す前に見せた数`);
  const key = action.place;
  assert.equal(sum(last.sections.map((s) => s.sec)), last.sec, `${where}: 区間の秒の合計が「実際」`);
  assert.equal(last.sections.length, 8, where);
  const raw = (state, id) => state.members.find((m) => m.id === id).abilities;
  for (const s of last.sections) {
    const runner = shown.sections[s.no - 1].runner;
    assert.equal(s.memberId, runner.memberId, `${where}: ${s.no}区の並びは回す前のまま`);
    const gain = Math.max(0, fitOf(raw(after, s.memberId), s.no) - fitOf(raw(before, s.memberId), s.no));
    const sec = SECTIONS[s.no - 1][0] * gain;
    assert.ok(Math.abs(s.sec - sec) <= 0.5 + 1e-6, `${where} ${s.no}区: ${s.sec}秒、数え直すと ${sec.toFixed(2)}秒`);
    assert.equal(s.before.value, runner.value, `${where}: 前の適性`);
    assert.ok(Math.abs(s.value - Math.floor(fitOf(raw(after, s.memberId), s.no) + 1e-9)) <= 0, `${where} ${s.no}区: 後の適性 ${s.value}`);
    assert.equal(view.sections.find((x) => x.no === s.no) !== undefined, true);
  }
  assert.equal(last.members.length, after.members.length, `${where}: 全員`);
  for (const row of last.members) {
    const b = raw(before, row.memberId);
    const a = raw(after, row.memberId);
    assert.deepEqual(row.abilities.map((x) => x.key), KEYS, where);
    for (const x of row.abilities) {
      assert.equal(x.before, Math.floor(b[x.key] + 1e-9), `${where}: before`);
      assert.equal(x.value, Math.floor(a[x.key] + 1e-9), `${where}: value`);
      assert.equal(x.gain, x.value - x.before, `${where}: gain`);
      assert.ok(x.value <= 100, where);
    }
  }
  seen.expected[key] = (seen.expected[key] || 0) + last.expected;
  seen.actual[key] = (seen.actual[key] || 0) + last.sec;
}

test('練習：結果の秒と能力を数え直し、「見込み」は回す前に見せた数（200契約の全部の練習。行き先と個人メニューの決め方はいろいろ）', () => {
  const seen = { expected: {}, actual: {}, spins: 0 };
  for (let seed = 1001; seed <= 1200; seed += 1) {
    walk(seed, (state, action, out) => {
      if (action.type !== 'train') return;
      checkResult(state, out.state, action, `seed ${seed} year ${state.year} ${state.train.done + 1}回目`, seen);
      seen.spins += 1;
    });
  }
  assert.ok(seen.spins > 4000, `回した数 ${seen.spins}`);
  assert.deepEqual(Object.keys(seen.expected).sort(), ['abroad', 'altitude', 'cross', 'home', 'sales']);
  const ratio = Object.fromEntries(Object.keys(seen.expected).map((k) => [k, +(seen.actual[k] / seen.expected[k] - 1).toFixed(3)]));
  console.log('  練習の記録', JSON.stringify({ spins: seen.spins, ratio }));
  const all = sum(Object.values(seen.actual)) / sum(Object.values(seen.expected)) - 1;
  assert.ok(Math.abs(all) <= 0.1, `見込みと実際の合計の差 ${(all * 100).toFixed(1)}%`);
});

// ===========================================================================
// 前の版の保存から続ける
// ===========================================================================

const readText = (name) => fs.readFileSync(path.join(__dirname, '..', 'helpers', name), 'utf8').trim();

function continueFrom(text, where) {
  const read = D.save.unpack(text);
  assert.equal(read.broken, false, where);
  let state = read.run;
  assert.ok(state && state.phase === 'recruit', `${where}: 春の保存`);
  const ai = AI('advised', 'advised', 'advised');
  let spins = 0;
  for (let i = 0; i < 600 && state.phase !== 'contract'; i += 1) {
    const view = game.view(state);
    if (state.phase === 'recruit') {
      assert.equal(view.recruit.grid.candidates.length, 6, where);
      assert.ok(game.recruitBoard(state, []).suggest, where);
      assert.equal(view.recruit.sections.length, 8, where);
    }
    if (state.phase === 'train') {
      assert.equal(view.train.sections.length, 8, where);
      if (!view.train.done) assert.ok(view.train.board.places.length >= 1 && view.train.menus.length === 12, where);
      if (view.train.last && view.train.done > 0) { assert.equal(view.train.last.sections.length, 8, where); spins += 1; }
    }
    state = game.apply(state, D.sim.choose(state, ai)).state;
  }
  assert.equal(state.phase, 'contract', where);
  return spins;
}

test('前の版の保存（段1・段2）から続けて、勧誘の表と見込みを出し、終わりまで遊べる', () => {
  assert.ok(continueFrom(readText('save-stage1.json'), 'stage1') > 0);
  const { format, profile, runs } = JSON.parse(readText('save-stage2.json'));
  assert.ok(runs.length >= 200);
  let spins = 0;
  runs.forEach((run, i) => { spins += continueFrom(JSON.stringify({ format, profile, run }), `stage2 ${i}`); });
  assert.ok(spins > 0);
  console.log(`  前の版の保存: ${runs.length + 1}通り`);
});
