'use strict';
// 選んだ結果が見えるようにするための view の項目（docs/api.md 7節）：区間ごとの戦力（recruit.sections）、
// 練習の結果の部員の全員の数（train.last.members）、襷が途切れる線までの残り（race.handoff）。
// 期待する値は、エンジンの道具を使わずに計算したもの（弱点そのものの正しさは race-weak.test.js）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { randomChooser, play, deepFreeze, force } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const { season } = Dopa;
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
// 企画書6節の表から写した、区間の [係数, 能力の重み]
const SECTIONS = [
  [1, { nerve: 0.6, speed: 0.4 }], [2.5, { speed: 0.5, stamina: 0.5 }], [1.5, { speed: 0.6, rough: 0.4 }], [4, { mountain: 1 }],
  [2.5, { mountain: 0.5, rough: 0.5 }], [1.5, { speed: 0.6, rough: 0.4 }], [2.5, { stamina: 1 }], [2, { nerve: 0.5, stamina: 0.5 }],
];
const fitOf = (m, i) => Object.entries(SECTIONS[i][1]).reduce((sum, [k, w]) => sum + m.abilities[k] * w, 0);
const totalOf = (m) => KEYS.reduce((sum, k) => sum + m.abilities[k], 0) / 5;
const secOf = (m, i) => -SECTIONS[i][0] * fitOf(m, i);
const near = (a, b) => Math.abs(a - b) < 1e-6;
const strength = (members) => Dopa.race.viewStrength(members);
const runnerIds = (sections) => sections.map((s) => s.runner.memberId);

// 適性の高い順。同じなら総合、次に id
const orderOf = (members, i) => members.slice().sort((a, b) => fitOf(b, i) - fitOf(a, i) || totalOf(b) - totalOf(a) || (a.id < b.id ? -1 : 1));

// 1区から順に、部員を1人ずつ置いてみる総当たり。置いてみるのは適性の高い順なので、同じ速さなら、先に見つけたものが
// 「1区から順に、適性の高い順で先の人を置いた並び」になる
function fastest(members) {
  const orders = SECTIONS.map((_, i) => orderOf(members, i).map((m) => ({ id: m.id, sec: secOf(m, i) })));
  // この先の区間を、だれとも重ならないものとして数えた下限。これでも勝てない枝は見ない
  const floor = SECTIONS.map((_, i) => orders.slice(i).reduce((sum, rows) => sum + rows[0].sec, 0)).concat([0]);
  let best = { sec: Infinity, ids: null };
  const place = (ids, sec) => {
    const i = ids.length;
    if (sec + floor[i] >= best.sec - 1e-6) return;
    if (i === SECTIONS.length) best = { sec, ids };
    else for (const row of orders[i]) if (!ids.includes(row.id)) place([...ids, row.id], sec + row.sec);
  };
  place([], 0);
  return best;
}

test('区間ごとの戦力：走者・適性の順・数とランク・弱点と伸びしろが、総当たりと、120契約の全部の春で合う', () => {
  const seen = { springs: 0, second: 0, zero: 0 };
  const years = new Set();
  const look = (s) => {
    if (s.phase !== 'recruit') return;
    years.add(s.year);
    seen.springs += 1;
    const { weak, sections } = season.view(s).recruit;
    const byId = new Map(s.members.map((m) => [m.id, m]));
    assert.equal(s.members.length, 9);
    assert.deepEqual(sections.map(({ no, name, short }) => ({ no, name, short })), Dopa.config.race.sections.map(Dopa.member.viewSection));

    const want = fastest(s.members);
    assert.deepEqual(runnerIds(sections), want.ids, `seed ${s.seed} ${s.year}年目`);
    assert.ok(near(sections.reduce((sum, row, i) => sum + secOf(byId.get(row.runner.memberId), i), 0), want.sec));
    sections.forEach((row, i) => {
      const rows = orderOf(s.members, i).map((m) => {
        const value = Math.floor(fitOf(m, i));
        return { memberId: m.id, value, rank: Dopa.util.rankOf(value) };
      });
      assert.deepEqual(row.ranking, rows);
      assert.deepEqual(row.runner, rows.find((r) => r.memberId === row.runner.memberId));
    });

    assert.deepEqual(sections.filter((r) => r.weak).map((r) => r.no), weak.map((w) => w.no).sort());
    assert.ok(sections.every((r) => Number.isInteger(r.gain) && r.gain >= 0));
    assert.equal(sections[2].gain, sections[5].gain, '3区と6区は、いつも同じ');
    const gains = weak.map((w) => sections[w.no - 1].gain);
    const rest = sections.filter((r) => !r.weak).map((r) => r.gain);
    assert.ok(gains.every((g, i) => g >= Math.max(...rest, ...gains.slice(i + 1))), '弱点が、伸びしろの大きい順');
    if (gains.length === 2) assert.ok(gains[1] >= gains[0] / 2 - 1);
    else assert.ok(Math.max(...rest) <= (gains[0] || 0) / 2 + 1, '半分以上のものがほかにあれば、弱点は2つ');
    seen.second += gains.length === 2;
    seen.zero += rest.includes(0);
  };
  for (let seed = 1; seed <= 120; seed += 1) play(Dopa, season.create({ seed }), { choose: randomChooser(Dopa, seed), visit: look });
  assert.ok(years.size === 10 && seen.springs > 700 && seen.second > 50 && seen.second < seen.springs && seen.zero > 50, JSON.stringify(seen));
});

test('手計算：全員がすべて50。並びは id の順、伸びしろは企画書の数を丸めたもの、足りている区間は0', () => {
  const flat = (n, over = {}) => ({ id: `m${n}`, rest: 0, abilities: { ...Object.fromEntries(KEYS.map((k) => [k, 50])), ...over } });
  const same = Array.from({ length: 9 }, (_, n) => flat(n));
  for (const members of [same, same.slice().reverse()]) { // 渡す順によらない
    const got = strength(members);
    assert.deepEqual(runnerIds(got), ['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7']);
    assert.deepEqual(got.map((s) => s.gain), [3, 24, 17, 90, 4, 17, 56, 3]); // 3.2・24・16.8・89.6・4・16.8・56・3.2
    assert.deepEqual(got.filter((s) => s.weak).map((s) => s.no), [4, 7]);
    assert.deepEqual(got[0].ranking.map((r) => r.memberId), same.map((m) => m.id));
    assert.deepEqual(got[0].runner, { memberId: 'm0', value: 50, rank: Dopa.util.rankOf(50) });
  }
  // 山100が1人：4区を走り、4区の伸びしろは0（中では負）。故障中でも同じ
  const climber = [...same.slice(1), flat(9, { mountain: 100 })];
  for (const members of [climber, climber.map((m) => ({ ...m, rest: 1 }))]) {
    const fourth = strength(members)[3];
    assert.deepEqual([fourth.runner, fourth.gain, fourth.weak], [{ memberId: 'm9', value: 100, rank: 'S' }, 0, false]);
  }
});

test('同じ速さの並びが2通り以上あっても、いつも同じ：3区と6区は、適性の高いほうが3区', () => {
  let differs = 0;
  for (let seed = 1; seed <= 100; seed += 1) {
    const { members } = season.create({ seed });
    const got = strength(members);
    const place = (i) => got[i].ranking.findIndex((r) => r.memberId === got[i].runner.memberId);
    assert.ok(place(2) < place(5));
    assert.deepEqual(got[2].ranking, got[5].ranking);
    assert.deepEqual(strength(members.slice().reverse()), got);
    differs += got[2].runner.value !== got[5].runner.value;
  }
  assert.ok(differs > 50);
});

test('素質・見立て・seed・候補・天候・ライバルを替えても、戦力の表は同じ。state も書き換えない', () => {
  const D = loadEngineFast();
  D.config.race.rivals.weakest = 90;
  force.weather(D, 'snow');
  let looked = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    play(Dopa, season.create({ seed }), {
      choose: randomChooser(Dopa, seed),
      visit: (s) => {
        if (s.phase !== 'recruit') return;
        looked += 1;
        const shown = season.view(deepFreeze(s)).recruit.sections;
        const other = structuredClone(s);
        other.seed += 1;
        for (const m of other.members) Object.assign(m, { pace: 'lazy', read: 'gamble' });
        other.candidates.reverse().forEach((c, i) => Object.assign(c, { index: i, type: 'rough', pace: 'late', abilities: { ...c.abilities, speed: 99 } }));
        assert.deepEqual(season.view(other).recruit.sections, shown);
        assert.deepEqual(D.season.view(s).recruit.sections, shown);
      },
    });
  }
  assert.ok(looked > 140, `${looked}`);
});

test('練習の結果：部員の全員・5つの能力の前と後が、練習の前と後の一覧の数と、300契約で合う（覚醒・改心・故障・回復の回も）', () => {
  const seen = { spins: 0, awakened: 0, reformed: 0, injured: 0, recovered: 0, resting: 0, still: 0 };
  const visit = (s, action, out) => {
    if (s.phase === 'recruit') assert.equal(season.view(out.state).train.last, null);
    if (action.type !== 'train') return;
    const before = season.view(s).members;
    const now = season.view(out.state);
    // menu（めざす区間の前と後）は menu.test.js で見る
    const last = { ...now.train.last, members: now.train.last.members.map(({ menu, ...row }) => row) };
    seen.spins += 1;
    assert.equal(last.members.length, 12);
    assert.deepEqual(last.members, now.members.map((m, n) => {
      assert.equal(before[n].id, m.id);
      return {
        memberId: m.id,
        abilities: m.abilities.map(({ key, value, rank }, k) => {
          const old = before[n].abilities[k];
          assert.ok(old.key === key && key === KEYS[k]);
          return { key, before: old.value, value, rank, gain: value - old.value };
        }),
      };
    }));
    for (const kind of ['awakened', 'reformed', 'injured', 'recovered']) seen[kind] += last[kind].length;
    for (const { memberId, abilities, gain } of last.awakened) {
      const rows = last.members.find((m) => m.memberId === memberId).abilities.filter((a) => abilities.includes(a.key));
      assert.ok(rows.length === abilities.length && rows.every((a) => a.gain >= gain || a.value === 100), '覚醒のぶんも入る');
    }
    s.members.forEach((m, n) => {
      if (m.rest === 0) return;
      seen.resting += 1;
      assert.ok(last.members[n].abilities.every((a) => a.gain === 0), '故障中は伸びない');
    });
    seen.still += last.members.some((m) => m.abilities.every((a) => a.gain === 0));
    assert.ok(!('members' in out.state.train.last), 'state には足さない');
  };
  for (let seed = 1; seed <= 120; seed += 1) play(Dopa, season.create({ seed }), { choose: randomChooser(Dopa, seed), visit });
  assert.ok(Object.values(seen).every((n) => n > 20), JSON.stringify(seen));
});

// 道の上の差を、大会の記録（各校の区間のタイム）から数え直す。D-052 の決まりを、エンジンとは別に書いたもの
// [自分, …ライバル] の区間ごとのタイム → { left：区間 no の前の、線までの残り, lost：途切れて繰り上げになった区間, mass：一斉スタートの校の番号 }
function roadLog(times, MASS, LIMIT) {
  const out = times.map((t) => t.slice(0, 4).reduce((a, b) => a + b));
  const top = Math.min(...out);
  const mass = out.map((t, k) => (t - top >= MASS ? k : -1)).filter((k) => k >= 0);
  let clock = out.map((t) => Math.min(t - top, MASS)); // 5区を出る時刻（先頭が 0）
  const left = { 5: LIMIT - clock[0] };
  const lost = [];
  for (let no = 5; no <= 7; no += 1) {
    const come = clock.map((t, k) => t + times[k][no - 1]);
    const shut = Math.min(...come) + LIMIT; // 中継所で、次の走者が先に出る時刻
    if (come[0] >= shut) lost.push(no + 1);
    left[no + 1] = shut - come[0]; // 0以下なら途切れた
    clock = come.map((t) => Math.min(t, shut));
  }
  return { left, lost, mass };
}

test('襷が途切れる決まり：600大会で、線までの残り・途切れた区間・一斉スタートの校が、別に数え直したものと合う。往路では何も起きない', () => {
  const D = loadEngineFast();
  force.pass(D); // 毎年、正月を走る
  const MASS = 300;
  const LIMIT = 480;
  Object.assign(D.config.race.handoff, { massStartSec: MASS, limitSec: LIMIT }); // 20分だと、まず起きない。線の近くの大会を増やす
  D.config.race.rivals.weakest += 8;
  const seen = { races: 0, lost: 0, safe: 0, mass: 0, noMass: 0, back: 0 };
  const none = { limitSec: LIMIT, leftSec: null, lineSec: null, counts: false };
  let views = [];
  const visit = (s, action, out) => {
    if (action.type === 'enter') views = [];
    if (!['enter', 'run'].includes(action.type)) return;
    const { race } = D.season.view(out.state);
    views.push(race);
    if (!race.done) return;
    seen.races += 1;
    const names = [out.state.school.name, ...out.state.day.rivals.map((r) => r.name)];
    const want = roadLog([race.runs.map((r) => r.time), ...out.state.day.rivals.map((r) => r.times)], MASS, LIMIT);
    views.forEach((v, i) => {
      const next = i + 1; // 次に走る区間
      if (next < 5 || next > 7) assert.deepEqual(v.handoff, none, `${next}区の前`);
      else assert.deepEqual(v.handoff, { limitSec: LIMIT, leftSec: want.left[next], lineSec: v.leaderGap + want.left[next], counts: true }, `${next}区の前`);
      assert.equal(v.nextHandoffLost, want.lost.includes(next), `${next}区の前`);
      assert.deepEqual(v.handoffsLost, want.lost.filter((no) => no <= next));
      assert.deepEqual(v.massStart, next === 5 && want.mass.length ? { limitSec: MASS, names: want.mass.map((k) => names[k]), mine: want.mass.includes(0) } : null);
    });
    seen[want.lost.length ? 'lost' : 'safe'] += 1;
    seen[want.mass.includes(0) ? 'mass' : 'noMass'] += 1;
    seen.back += want.lost.some((no) => no < 8 && !want.lost.includes(no + 1)); // 途切れたあと、次はつながった
  };
  for (let seed = 1; seen.races < 600; seed += 1) play(D, D.season.create({ seed }), { choose: randomChooser(D, seed), visit });
  assert.ok(Object.values(seen).every((n) => n > 5), JSON.stringify(seen));
});

test('自動プレイ用の軽い view（lazy）は、重い項目を読まれたときに作るだけで、中身も項目の順も同じ', () => {
  const visit = (s, action, out) => assert.equal(JSON.stringify(season.view(out.state, { lazy: true })), JSON.stringify(season.view(out.state)));
  for (let seed = 1; seed <= 20; seed += 1) play(Dopa, season.create({ seed }), { choose: randomChooser(Dopa, seed), visit });
});
