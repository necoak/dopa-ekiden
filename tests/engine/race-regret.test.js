'use strict';
// 悔いの1区間（企画書6節「悔いの1区間」、docs/api.md 7節 result）。
// 答え合わせの側は、企画書の式を書き直したもの（tests/helpers/naive-race.js）で、全部の入れ替えを並びごと作って合計し直す。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineEven } = require('../helpers/engine.js');
const naiveRace = require('../helpers/naive-race.js');

const Dopa = loadEngineEven();
const { race } = Dopa;
const plain = (v) => structuredClone(v);
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];

const totalOf = (day, members, lineup) => lineup.reduce((sum, id, i) => sum + naiveRace.runIn(day, members.find((m) => m.id === id), i).time, 0);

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
  // 動く部員のアクシデント：前と後で、だれが何秒止まるか
  const moved = [best.i, best.j].filter((i) => i !== null);
  const slipsOf = (lineup) => moved.map((i) => ({ name: nameOf(lineup[i]), sec: naiveRace.runIn(day, members.find((m) => m.id === lineup[i]), i).slipSec })).filter((x) => x.sec > 0);
  const [was, will] = [slipsOf(day.lineup), slipsOf(best.lineup)];
  const longest = was.sort((x, y) => y.sec - x.sec)[0];
  const want = {
    kind: best.kind,
    a: { section: best.i + 1, memberId: day.lineup[best.i], name: nameOf(day.lineup[best.i]) },
    b: { section: best.j === null ? null : best.j + 1, memberId: best.id, name: nameOf(best.id) },
    gainSec: actual - best.total,
    rank: to,
    reach: to === 1 && from > 1 ? 'win' : to <= 8 && from > 8 ? 'seed' : null,
    avoided: longest && !will.length ? { name: longest.name, label: longest.sec >= 270 ? '立ち往生' : '転倒', sec: longest.sec } : null,
  };
  return { want, lineup: best.lineup };
}

// 強さも能力の散らばりもまちまちなチーム。0〜4人が故障
function makeTeam(rng) {
  const level = 45 + rng.next() * 35; // ライバル（55〜84.4）の下から上まで
  const injured = rng.int(5);
  return Array.from({ length: 12 }, (_, i) => ({
    id: `m${String(i + 1).padStart(3, '0')}`, name: `部員 ${i + 1}`, grade: 4 - Math.floor(i / 3), type: 'sprint', pace: 'normal',
    abilities: Object.fromEntries(KEYS.map((k) => [k, Dopa.member.clampAbility(rng.normal(level, 12))])), delta: {}, rest: i % 5 < injured && i < 5 ? 1 : 0, prizes: [],
  }));
}
function finish(seed, members, lineup, calls, weather) {
  let day = race.start({ seed, year: 1, members, lineup, weather });
  for (const call of calls) day = race.run(day, members, call).day;
  return day;
}

// 2日とも晴れ・5つの天候のまざり・2日とも雪。雪は 200大会
const SKIES = ['sunny', 'cold', 'hot', 'rain', 'snow'];
const weatherOf = {
  晴れ: () => undefined,
  まざり: (seed) => ({ out: SKIES[seed % 5], back: SKIES[Math.floor(seed / 5) % 5] }),
  雪: () => ({ out: 'snow', back: 'snow' }),
};
for (const [sky, races] of [['晴れ', 500], ['まざり', 200], ['雪', 200]]) test(`${sky}：${races}大会で、素朴な総当たりの答えと一致する（部員どうし・補欠・なし・優勝・シード権のどれも出る）`, () => {
  const rng = Dopa.rng.stream('regret.test', 'teams', sky);
  const seen = {};
  const count = (key) => (seen[key] = (seen[key] || 0) + 1);
  for (let seed = 0; seed < races; seed += 1) {
    const members = makeTeam(rng);
    const runnable = members.filter((m) => m.rest === 0).map((m) => m.id);
    let lineup = seed % 2 ? race.autoLineup(members) : rng.shuffle(runnable).slice(0, 8);
    const at = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, rng.int(4));
    const calls = lineup.map((_, i) => (at.includes(i) ? rng.pick(naiveRace.CARDS) : null));
    const weather = weatherOf[sky](seed);
    let day = finish(seed, members, lineup, calls, weather);
    if (seed % 5 === 0) {
      // 直せるところがなくなるまで直した並びから始める
      for (let better = naive(day, members); better.want; better = naive(day, members)) {
        lineup = better.lineup;
        day = finish(seed, members, lineup, calls, weather);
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
    if (want && want.avoided) count('avoided');
  }
  const keys = ['swap', 'bench', 'none', 'win', 'seed', 'called', 'injured', ...(sky === '雪' ? ['avoided'] : [])];
  for (const key of keys) assert.ok(seen[key] >= 5, `${key} が ${seen[key] || 0} 回`);
});

test('悔いのとおりに並べ直して同じ大会を走ると、本当にその秒だけ速く、その順位になる', () => {
  const rng = Dopa.rng.stream('regret.test', 'replay');
  let checked = 0;
  for (let seed = 0; seed < 60; seed += 1) {
    const members = makeTeam(rng);
    const calls = [null, 'push', null, 'calm', null, null, 'push', null];
    const weather = weatherOf.まざり(seed);
    const day = finish(seed, members, race.autoLineup(members), calls, weather);
    const before = race.viewResult(day, members);
    if (!before.regret) continue;
    const { a, b, gainSec, rank } = before.regret;
    const lineup = plain(day.lineup);
    lineup[a.section - 1] = b.memberId;
    if (b.section !== null) lineup[b.section - 1] = a.memberId;
    const after = race.viewResult(finish(seed, members, lineup, calls, weather), members);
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
  for (const m of members) Object.assign(day, { forms: { ...day.forms, [m.id]: 0.5 }, likes: { ...day.likes, [m.id]: null } });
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
    gainSec: 40, rank: race.regret(day, members).rank, reach: race.regret(day, members).reach, avoided: null,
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

test('声の札は区間に付いたまま：入れ替わって来た部員に、その区間の声が効く', () => {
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
    day.rivals.forEach((r, i) => (r.times = naiveRace.BASE.map((base, s) => base + (s ? 0 : i < faster ? -100 : i < rankNow - 1 ? -10 : 10))));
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

test('avoided：動いた部員が、入れ替えた先でだれも転ばないときだけ。2つともなくなるなら長いほう', () => {
  // 4区と5区だけに差が出る、2日とも雪の大会。slips は [起きるか, 長さ]（悪路50 の見込みは 30%）
  const at = (slips, change = () => {}) => {
    const { members, day } = flat();
    Object.assign(day, { weather: { out: 'snow', back: 'snow' } });
    for (const m of members) day.slips[m.id] = [0.99, 0];
    for (const [no, slip] of Object.entries(slips)) day.slips[members[no - 1].id] = slip;
    change(members, day);
    return race.regret(day, members);
  };
  const fall = [0, 0]; // 150秒
  const stuck = [0, 0.99]; // 358秒
  // 4区の人が転倒：1区の人と替わる（1区では転ばない）
  assert.deepEqual([at({ 4: fall }).a.section, at({ 4: fall }).b.section, at({ 4: fall }).gainSec], [1, 4, 150]);
  assert.deepEqual(plain(at({ 4: fall }).avoided), { name: '部員 4', label: '転倒', sec: 150 });
  // 2つとも転んでいて、1つしか直せないなら、直したほう
  assert.deepEqual(plain(at({ 4: fall, 5: stuck }).avoided), { name: '部員 5', label: '立ち往生', sec: 358 });
  // 山の強い人が5区で転んでいて、4区に来ても転ぶ：速くなるが、転倒はなくならない
  const same = at({ 5: fall }, (members) => {
    for (const m of members) if (m.id !== 'm004') Object.assign(m.abilities, m.id === 'm005' ? { mountain: 90 } : { mountain: 0, rough: 0 });
  });
  assert.deepEqual([same.a.section, same.b.section, same.avoided], [4, 5, null]);
});
