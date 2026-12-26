'use strict';
// T-639（勧誘の3案・練習の3択と結果）を、入口（Dopa.engine）から確かめる（持ち主：qa）。
//
// 期待値は docs/game-design.md 3節（いまの弱点・選び方・段と見立て）と6節（区間の表）、
// docs/decisions.md D-051・D-053、docs/api.md 7節・11.5節の決まりから写す。advice.js・train.js の式は写さない。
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

const AI = (recruit, policy) => ({ recruit, policy, lineup: 'fit', call: 'dealer', swap: 'morning' });
const RECRUITS = ['advised', 'total', 'gamble', 'random'];

function walk(seed, visit, mode = seed % 3 ? 'normal' : 'easy') {
  let state = game.create({ seed, mode });
  const ai = AI(RECRUITS[seed % RECRUITS.length], seed % 2 ? 'advised' : 'random');
  for (let i = 0; i < 200 && state.phase !== 'contract'; i += 1) {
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
// 勧誘の3案
// ===========================================================================

function checkPlans(state, seen) {
  const view = game.view(state).recruit;
  const { plans, candidates, weak, sections } = view;
  const year = state.year;
  const last = year === 4;
  const where = `seed ${state.seed} year ${year}`;

  assert.ok(plans.length === 2 || plans.length === 3, `${where}: 案は2つか3つ（${plans.length}）`);
  const sets = plans.map((p) => [...p.picks].sort().join(','));
  assert.equal(new Set(sets).size, plans.length, `${where}: どの2つも、少なくとも1人違う`);
  plans.forEach((p, i) => {
    assert.equal(p.picks.length, 3, where);
    assert.equal(new Set(p.picks).size, 3, `${where}: 同じ人を2回入れない`);
    assert.ok(p.picks.every((x) => x >= 0 && x < 6), where);
    assert.equal(p.best, i === 0, `${where}: 先頭だけがおすすめ`);
    assert.ok(p.reason && typeof p.reason.key === 'string', `${where}: 全部の案に理由`);
  });
  if (last) assert.equal(plans[0].key, 'now', `${where}: 最後の年のおすすめは「総合の高い3人」`);
  else assert.equal(plans[0].key, 'fill', `${where}: おすすめは、補強したい区間に向く子`);

  const byIndex = (i) => candidates.find((c) => c.index === i);
  const fits = (i, no) => byIndex(i).sections.some((s) => s.no === no);

  // now ＝ 総合の高い3人（見えている整数で）
  const now = plans.find((p) => p.key === 'now');
  if (now) {
    const top = candidates.map((c) => c.total).sort((a, b) => b - a).slice(0, 3);
    assert.deepEqual(now.picks.map((i) => byIndex(i).total).sort((a, b) => b - a), top, `${where}: now は総合の高い3人`);
  }
  // gamble ＝ 賭けの大きい3人
  const gamble = plans.find((p) => p.key === 'gamble');
  if (gamble) {
    const top = candidates.map((c) => c.read.stake.level).sort((a, b) => b - a).slice(0, 3);
    assert.deepEqual(gamble.picks.map((i) => byIndex(i).read.stake.level).sort((a, b) => b - a), top, `${where}: gamble は賭けの大きい3人`);
    assert.ok(gamble.spread, `${where}: 賭けの案には spread`);
    const { index, hit, miss, percent } = gamble.spread;
    assert.ok(gamble.picks.includes(index), `${where}: spread の人は案の3人の中`);
    const level = byIndex(index).read.stake.level;
    assert.equal(level, Math.max(...gamble.picks.map((i) => byIndex(i).read.stake.level)), `${where}: 賭けがいちばん大きい1人`);
    assert.ok(percent > 0 && percent < 100, `${where}: percent ${percent}`);
    // 当たりの確率は、見立ての確率の中の数（またはその和）
    const odds = byIndex(index).read.odds.map((o) => o.percent);
    const sumsOf = odds.reduce((acc, p) => acc.concat(acc.map((x) => x + p)), [0]);
    assert.ok(sumsOf.includes(percent), `${where}: percent ${percent} が見立て ${odds} から作れる`);
    assert.ok(hit.value > miss.value, `${where}: 当たり ${hit.value} > はずれ ${miss.value}`);
  }
  plans.filter((p) => p.key !== 'gamble').forEach((p) => assert.equal(p.spread, null, `${where}: 賭けでない案に spread はない`));

  // fill：弱点に向く子を先に。理由の区間
  const fill = plans.find((p) => p.key === 'fill');
  if (fill) {
    const able = (no) => candidates.some((c) => c.sections.some((s) => s.no === no));
    for (const w of weak) if (able(w.no)) assert.ok(fill.picks.some((i) => fits(i, w.no)), `${where}: 弱点 ${w.no}区に向く子が入る`);
    if (weak.some((w) => sections[w.no - 1].gain === 0)) seen.weakZero += 1;
    if (weak.length) {
      const { key, section } = fill.reason;
      if (key === 'fill') {
        assert.equal(section.no, weak[0].no, `${where}: fill の区間は、いちばん補強したい区間`);
        assert.ok(able(section.no), where);
      } else {
        assert.equal(key, 'fillNext', `${where}: fill の案の理由`);
        assert.ok(!able(weak[0].no), `${where}: fillNext は、いちばん補強したい区間に向く子がいないときだけ`);
        assert.ok(able(section.no), `${where}: fillNext の区間には向く子がいる`);
        // section より伸びしろが大きい区間には、向く子がいない（weak の2つ目を先に見る。伸びしろは整数なので、同じ数は許す）
        if (weak[1] && able(weak[1].no)) assert.equal(section.no, weak[1].no, `${where}: 2つ目の弱点`);
        else {
          const better = sections.filter((x) => able(x.no) && x.gain > sections[section.no - 1].gain);
          assert.deepEqual(better.map((x) => x.no), [], `${where}: 次に補強したい区間`);
        }
        seen.fillNext += 1;
      }
      assert.ok(fits(fill.picks[0], fill.reason.section.no), `${where}: 先頭の人が、理由の区間に向く`);
    }
  }

  // 「来年」：3人の中の人だけ、区間は重ならない。最後の年でなければ2〜3件
  for (const p of plans) {
    const ids = p.picks.map((i) => byIndex(i).id);
    assert.ok(p.next.every((n) => ids.includes(n.id)), `${where}: next はその案の3人`);
    assert.equal(new Set(p.next.map((n) => n.id)).size, p.next.length, where);
    assert.equal(new Set(p.next.map((n) => n.no)).size, p.next.length, where);
    if (!last) assert.ok(p.next.length >= 2 && p.next.length <= 3, `${where} ${p.key}: 来年は2〜3人（${p.next.length}）`);
    else assert.ok(p.next.length <= 3, where);
    const lead = p.reason.section ? p.reason.section.no : null;
    const nos = p.next.map((n) => n.no);
    const rest = nos.filter((n) => n !== lead);
    assert.deepEqual(nos, nos.includes(lead) ? [lead, ...rest.sort((a, b) => a - b)] : [...rest].sort((a, b) => a - b), `${where}: 理由の区間が先、あとは番号順`);
    assert.ok(Number.isInteger(p.grown.value) && p.grown.value >= 1 && p.grown.value <= 100, where);
    seen.nextTotal += 1;
    if (last && p.next.length === 0) seen.lastEmpty += 1;
    if (p.key === 'fill' && lead && !nos.includes(lead)) seen.fillLeadMissing += 1;
  }
  // おすすめが、見せている数（来年・4年生で）で、ほかの案に全部負けている（画面だけでは、選ぶ理由が数で見えない）
  if (!last) {
    const best = plans[0];
    const val = (p, no) => (p.next.find((n) => n.no === no) || { value: -1 }).value;
    const beaten = plans.slice(1).some((p) => p.grown.value >= best.grown.value
      && best.next.every((n) => val(p, n.no) >= n.value)
      && (p.grown.value > best.grown.value || p.next.some((n) => n.value > val(best, n.no))));
    seen.springs += 1;
    if (beaten) seen.beaten += 1;
  }
}

test('勧誘の案：3人の作り方・おすすめ・理由・来年・賭け（600契約の全部の春）', () => {
  const seen = { fillNext: 0, weakZero: 0, nextTotal: 0, lastEmpty: 0, fillLeadMissing: 0, springs: 0, beaten: 0 };
  let springs = 0;
  for (let seed = 1; seed <= 600; seed += 1) {
    walk(seed, (state) => {
      if (state.phase === 'recruit') { springs += 1; checkPlans(state, seen); }
    });
  }
  assert.ok(springs > 1000);
  assert.ok(seen.fillNext > 0, '向く子がいない春も通っている');
  console.log('  勧誘の案の記録', JSON.stringify({ springs, ...seen }));
});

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
  for (let seed = 1; seed <= 120; seed += 1) {
    walk(seed, (state) => {
      if (state.phase !== 'recruit') return;
      const base = json(game.view(state));
      const picks = json(D.sim.choose(state, AI('advised', 'advised')));
      for (const how of hows) {
        const other = hide(state, how);
        assert.equal(json(game.view(other)), base, `seed ${seed} year ${state.year} ${json(how)}: view が変わる`);
        assert.equal(json(D.sim.choose(other, AI('advised', 'advised'))), picks, `seed ${seed}: 自動の選びが変わる`);
      }
      count += 1;
    });
  }
  assert.ok(count > 200);
});

test('漏れない：まだ開いていない新入生の素質を替えても、練習の見込み・表・おすすめが変わらない', () => {
  let count = 0;
  for (let seed = 1; seed <= 150; seed += 1) {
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
  assert.ok(count > 200);
});

// ===========================================================================
// 練習の見込みと、結果の秒
// ===========================================================================

function checkPolicies(view, where, seen) {
  const { policies, sections } = view;
  assert.equal(policies.length, 4, '方針は4つのまま');
  for (const p of policies) {
    assert.equal(p.sections.length, 8, where);
    assert.ok(p.sections.every((s) => Number.isInteger(s) && s >= 0), where);
    assert.equal(sum(p.sections), p.sec, `${where} ${p.key}: 区間の秒の合計が、札の秒`);
  }
  const cards = policies.filter((p) => p.order !== null).sort((a, b) => a.order - b.order);
  assert.deepEqual(cards.map((p) => p.order), [1, 2, 3], `${where}: 札は3枚`);
  const hidden = policies.find((p) => p.order === null);
  assert.ok(cards.every((c) => c.sec >= hidden.sec), `${where}: 出さない1枚が、いちばん小さい`);
  assert.deepEqual(policies.filter((p) => p.best).map((p) => p.order), [1], `${where}: おすすめは1枚目だけ`);
  assert.deepEqual(policies.filter((p) => p.reason).map((p) => p.order), [1], `${where}: 理由は1枚目だけ`);

  // おすすめ：見込みがいちばん大きいもの。ただし上の2つの差が1割以内なら、弱い区間（gain が最大）に効くほう
  const weakNo = [...sections].sort((a, b) => Number(b.weak) - Number(a.weak) || b.gain - a.gain || a.no - b.no)[0];
  const [a, b] = [...cards].sort((x, y) => y.sec - x.sec);
  const close = weakNo.weak && a.sec - b.sec <= a.sec * 0.1;
  const first = cards[0];
  if (!close) assert.equal(first.sec, a.sec, `${where}: 差が1割より大きいので、いちばん大きいもの`);
  else {
    // 秒は丸めた数なので、弱い区間の秒の大小は1秒の幅を持たせる
    const tied = cards.filter((c) => a.sec - c.sec <= a.sec * 0.1 + 1);
    assert.ok(tied.includes(first), `${where}: 1割以内の中から`);
    const other = first === a ? b : a;
    assert.ok(first.sections[weakNo.no - 1] >= other.sections[weakNo.no - 1] - 1, `${where}: 弱い区間に効くほう`);
    seen.close += 1;
    if (first.sec < a.sec) seen.smallerFirst += 1;
  }
  assert.ok(cards[1].sec >= cards[2].sec, `${where}: 2枚目と3枚目は大きい順`);
  if (first.reason.key === 'weak') assert.ok(first.sections[first.reason.section.no - 1] >= 1, `${where}: 「4区が速くなる」と言う区間は1秒以上`);
  else assert.equal(first.reason.key, 'fast', where);
}

function checkResult(before, after, key, where, seen) {
  const shown = game.view(before).train;
  const view = game.view(after).train;
  const last = view.last;
  const policy = shown.policies.find((p) => p.key === key);
  assert.equal(last.expected, policy.sec, `${where}: 「見込み」は、回す前に見せた数`);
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

test('練習：3択の秒・おすすめ・理由と、結果の秒を数え直す（400契約の全部の練習）', () => {
  const seen = { close: 0, smallerFirst: 0, expected: {}, actual: {}, spins: 0 };
  for (let seed = 1001; seed <= 1400; seed += 1) {
    walk(seed, (state, action, out) => {
      if (state.phase !== 'train') return;
      if (state.train.done < 3) checkPolicies(game.view(state).train, `seed ${seed} year ${state.year} ${state.train.done + 1}回目`, seen);
      if (action.type !== 'spin' && !(out.state.train && out.state.train.done === state.train.done + 1)) return;
      checkResult(state, out.state, out.state.train.policy, `seed ${seed} year ${state.year} ${state.train.done + 1}回目`, seen);
      seen.spins += 1;
    });
  }
  assert.ok(seen.spins > 2000, `回した数 ${seen.spins}`);
  assert.ok(seen.close > 0);
  const ratio = Object.fromEntries(Object.keys(seen.expected).map((k) => [k, +(seen.actual[k] / seen.expected[k] - 1).toFixed(3)]));
  console.log('  練習の記録', JSON.stringify({ spins: seen.spins, close: seen.close, smallerFirst: seen.smallerFirst, ratio }));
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
  const ai = AI('advised', 'advised');
  let spins = 0;
  for (let i = 0; i < 200 && state.phase !== 'contract'; i += 1) {
    const view = game.view(state);
    if (state.phase === 'recruit') {
      assert.ok(view.recruit.plans.length >= 2, where);
      assert.equal(view.recruit.sections.length, 8, where);
    }
    if (state.phase === 'train') {
      assert.equal(view.train.sections.length, 8, where);
      if (view.train.last && view.train.done > 0) { assert.equal(view.train.last.sections.length, 8, where); spins += 1; }
    }
    state = game.apply(state, D.sim.choose(state, ai)).state;
  }
  assert.equal(state.phase, 'contract', where);
  return spins;
}

test('前の版の保存（段1・段2）から続けて、3案と見込みを出し、終わりまで遊べる', () => {
  assert.ok(continueFrom(readText('save-stage1.json'), 'stage1') > 0);
  const { format, profile, runs } = JSON.parse(readText('save-stage2.json'));
  assert.ok(runs.length >= 200);
  let spins = 0;
  runs.forEach((run, i) => { spins += continueFrom(JSON.stringify({ format, profile, run }), `stage2 ${i}`); });
  assert.ok(spins > 0);
  console.log(`  前の版の保存: ${runs.length + 1}通り`);
});
