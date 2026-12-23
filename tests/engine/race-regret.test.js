'use strict';
// 悔いの1区間（企画書6節「悔いの1区間」、docs/api.md 7節 result）。
// 答え合わせの側は、企画書の式をここに書き直したもので、全部の入れ替えを並びごと作って合計し直す。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

const Dopa = loadEngineFast();
const { race } = Dopa;
const plain = (v) => structuredClone(v);
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];

// --- 企画書5節・6節から写した式 ---
const SECTIONS = [
  [3750, 1, (a) => a.nerve * 0.6 + a.speed * 0.4], [4080, 2.5, (a) => a.speed * 0.5 + a.stamina * 0.5], [3690, 1.5, (a) => a.speed * 0.6 + a.rough * 0.4],
  [4350, 4, (a) => a.mountain], [3600, 2.5, (a) => a.mountain * 0.5 + a.rough * 0.5], [3780, 1.5, (a) => a.speed * 0.6 + a.rough * 0.4],
  [4380, 2.5, (a) => a.stamina], [4140, 2, (a) => a.nerve * 0.5 + a.stamina * 0.5],
];
function tierSec(form, nerve, call) {
  const w = [5 * Math.max(0, 3.5 - (nerve / 100) * 5), 25, 45, 21, 4];
  if (call === 'push') { w[0] *= 14; w[3] *= 3; w[4] *= 3; }
  if (call === 'calm') { w[0] = 0; w[3] /= 2; w[4] /= 2; }
  let left = form * w.reduce((x, y) => x + y);
  const i = w.findIndex((v) => (left -= v) < 0);
  return [90, 20, 0, -30, -60][i];
}
const timeOf = (s, m, form, call) => Math.round(SECTIONS[s][0] - SECTIONS[s][1] * (SECTIONS[s][2](m.abilities) - 50) + tierSec(form, m.abilities.nerve, call));
const totalOf = (day, members, lineup) =>
  lineup.reduce((sum, id, s) => sum + timeOf(s, members.find((m) => m.id === id), day.forms[id], day.calls[s]), 0);

function naive(day, members) {
  const actual = totalOf(day, members, day.lineup);
  const nameOf = (id) => members.find((m) => m.id === id).name;
  const rankAt = (total) => 1 + day.rivals.filter((r) => r.times.reduce((x, y) => x + y) < total).length;
  const tries = [];
  for (let i = 0; i < 8; i += 1) {
    for (let j = i + 1; j < 8; j += 1) {
      const lineup = [...day.lineup];
      [lineup[i], lineup[j]] = [lineup[j], lineup[i]];
      tries.push(['swap', i, j, day.lineup[j], lineup]);
    }
  }
  const bench = members.filter((m) => m.rest === 0 && !day.lineup.includes(m.id)).map((m) => m.id);
  for (let i = 0; i < 8; i += 1) for (const id of bench) tries.push(['bench', i, null, id, day.lineup.map((x, s) => (s === i ? id : x))]);
  assert.equal(tries.length, 28 + 8 * bench.length);

  let best = null;
  for (const [kind, i, j, id, lineup] of tries) {
    const total = totalOf(day, members, lineup);
    if (total < (best ? best.total : actual)) best = { total, kind, i, j, id, lineup };
  }
  if (!best) return { want: null };
  const [from, to] = [rankAt(actual), rankAt(best.total)];
  const want = {
    kind: best.kind,
    a: { section: best.i + 1, memberId: day.lineup[best.i], name: nameOf(day.lineup[best.i]) },
    b: { section: best.j === null ? null : best.j + 1, memberId: best.id, name: nameOf(best.id) },
    gainSec: actual - best.total,
    rank: to,
    reach: to === 1 && from > 1 ? 'win' : to <= 8 && from > 8 ? 'seed' : null,
  };
  return { want, lineup: best.lineup };
}

// 強さも能力の散らばりもまちまちなチーム。0〜4人が故障
function makeTeam(rng) {
  const level = 45 + rng.next() * 35; // ライバル（54〜83.4）の下から上まで
  const injured = rng.int(5);
  return Array.from({ length: 12 }, (_, i) => ({
    id: `m${String(i + 1).padStart(3, '0')}`, name: `部員 ${i + 1}`, grade: 4 - Math.floor(i / 3), type: 'sprint', pace: 'normal',
    abilities: Object.fromEntries(KEYS.map((k) => [k, Dopa.member.clampAbility(rng.normal(level, 12))])), delta: {}, rest: i % 5 < injured && i < 5 ? 1 : 0, prizes: [],
  }));
}
function finish(seed, members, lineup, calls) {
  let day = race.start({ seed, year: 1, members, lineup });
  for (const call of calls) day = race.run(day, members, call).day;
  return day;
}

test('500大会で、素朴な総当たりの答えと一致する（部員どうし・補欠・なし・優勝・シード権のどれも出る）', () => {
  const rng = Dopa.rng.stream('regret.test', 'teams');
  const seen = {};
  const count = (key) => (seen[key] = (seen[key] || 0) + 1);
  for (let seed = 0; seed < 500; seed += 1) {
    const members = makeTeam(rng);
    const runnable = members.filter((m) => m.rest === 0).map((m) => m.id);
    let lineup = seed % 2 ? race.autoLineup(members) : rng.shuffle(runnable).slice(0, 8);
    const at = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, rng.int(4));
    const calls = lineup.map((_, i) => (at.includes(i) ? rng.pick(['push', 'calm']) : null));
    let day = finish(seed, members, lineup, calls);
    if (seed % 5 === 0) {
      // 直せるところがなくなるまで直した並びから始める
      for (let better = naive(day, members); better.want; better = naive(day, members)) {
        lineup = better.lineup;
        day = finish(seed, members, lineup, calls);
      }
    }
    const { want } = naive(day, members);
    const got = plain(race.regret(day, members));
    assert.deepEqual(got, want, `シード${seed}`);
    assert.deepEqual(plain(race.viewResult(day, members).regret), want);
    count(want ? want.kind : 'none');
    if (want && want.reach) count(want.reach);
    if (calls.some(Boolean)) count('called');
    if (runnable.length < 12) count('injured');
  }
  for (const key of ['swap', 'bench', 'none', 'win', 'seed', 'called', 'injured']) assert.ok(seen[key] >= 10, `${key} が ${seen[key] || 0} 回`);
});

test('悔いのとおりに並べ直して同じ大会を走ると、本当にその秒だけ速く、その順位になる', () => {
  const rng = Dopa.rng.stream('regret.test', 'replay');
  let checked = 0;
  for (let seed = 0; seed < 60; seed += 1) {
    const members = makeTeam(rng);
    const calls = [null, 'push', null, 'calm', null, null, 'push', null];
    const day = finish(seed, members, race.autoLineup(members), calls);
    const before = race.viewResult(day, members);
    if (!before.regret) continue;
    const { a, b, gainSec, rank } = before.regret;
    const lineup = plain(day.lineup);
    lineup[a.section - 1] = b.memberId;
    if (b.section !== null) lineup[b.section - 1] = a.memberId;
    const after = race.viewResult(finish(seed, members, lineup, calls), members);
    assert.deepEqual([after.total, after.rank], [before.total - gainSec, rank]);
    checked += 1;
  }
  assert.ok(checked > 30);
});

// 能力50・出来0.5（好走）で、どう並べても基準のタイムちょうどになる大会
function flat() {
  const members = Array.from({ length: 12 }, (_, i) => ({
    id: `m${String(i + 1).padStart(3, '0')}`, name: `部員 ${i + 1}`, grade: 1, type: 'sprint', pace: 'normal', abilities: Object.fromEntries(KEYS.map((k) => [k, 50])), delta: {}, rest: 0, prizes: [],
  }));
  const day = finish(1, members, members.slice(0, 8).map((m) => m.id), new Array(8).fill(null));
  for (const m of members) day.forms[m.id] = 0.5;
  return { members, day };
}

test('1秒も速くならなければ null（これ以上の並びはなかった）', () => {
  const { members, day } = flat();
  assert.equal(race.regret(day, members), null);
});

test('同じ秒なら、部員どうし → 補欠、区間の小さい順。故障の補欠は試さない', () => {
  const { members, day } = flat();
  members[6].abilities.mountain = 60; // 7区の人が4区なら −40秒
  members[8].abilities.mountain = 60; // 補欠が4区でも −40秒
  assert.deepEqual(plain(race.regret(day, members)), {
    kind: 'swap', a: { section: 4, memberId: 'm004', name: '部員 4' }, b: { section: 7, memberId: 'm007', name: '部員 7' },
    gainSec: 40, rank: race.regret(day, members).rank, reach: race.regret(day, members).reach,
  });
  members[6].abilities.mountain = 50;
  members[9].abilities.mountain = 60;
  const bench = race.regret(day, members);
  assert.deepEqual([bench.kind, bench.a.section, bench.b.section, bench.b.memberId], ['bench', 4, null, 'm009']);
  members[8].rest = 1;
  assert.equal(race.regret(day, members).b.memberId, 'm010');
  members[9].rest = 1;
  assert.equal(race.regret(day, members), null);
});

test('声かけは区間に付いたまま：入れ替わって来た部員に、その区間の声が効く', () => {
  const { members, day } = flat();
  day.calls[0] = 'calm'; // 1区だけ「落ち着け」
  day.forms.m008 = 0.01; // 8区の人は、声なしならブレーキ（+90）、落ち着けなら粘り（+20）
  const got = race.regret(day, members.slice(0, 8));
  assert.deepEqual([got.kind, got.a.section, got.b.section, got.gainSec], ['swap', 1, 8, 70]);
});

test('reach：優勝とシード権は、実際に届いていなかったときだけ。優勝が先', () => {
  const at = (rankNow, faster) => {
    const { members, day } = flat();
    members[8].abilities.mountain = 60; // −40秒
    // rankNow − 1 校が自分より速い。そのうち faster 校は、40秒速くても届かない
    day.rivals.forEach((r, i) => (r.times = SECTIONS.map(([base], s) => base + (s ? 0 : i < faster ? -100 : i < rankNow - 1 ? -10 : 10))));
    const { rank, reach } = race.regret(day, members);
    return [race.viewResult(day, members).rank, rank, reach];
  };
  assert.deepEqual(at(12, 0), [12, 1, 'win']);
  assert.deepEqual(at(5, 0), [5, 1, 'win']);
  assert.deepEqual(at(1, 0), [1, 1, null]);
  assert.deepEqual(at(12, 7), [12, 8, 'seed']);
  assert.deepEqual(at(12, 8), [12, 9, null]);
  assert.deepEqual(at(6, 3), [6, 4, null]);
});
