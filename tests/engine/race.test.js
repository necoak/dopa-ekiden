'use strict';
// 予選会と大会（企画書5節「本番のスピン」「声の札」、6節「大会」、docs/api.md 1・6・7節）。
// 期待する数字は企画書から写し、手で計算した。悔いの1区間は race-regret.test.js。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineEven } = require('../helpers/engine.js');
const { CARDS } = require('../helpers/naive-race.js');

const Dopa = loadEngineEven();
const { race } = Dopa;
const plain = (v) => structuredClone(v);
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const TIERS = ['ブレーキ', '粘り', '好走', '快走', '激走'];
const CALLS = [null, ...CARDS];
const BASE = [3750, 4080, 3690, 4350, 3600, 3780, 4380, 4140]; // 1:02:30 1:08:00 1:01:30 1:12:30 1:00:00 1:03:00 1:13:00 1:09:00
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}：${got}（目標 ${want} ± ${tol}）`);
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sdOf = (xs) => {
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};

const person = (no, value = 50, over = {}, rest = 0) => ({
  id: `m${String(no).padStart(3, '0')}`, name: `部員 ${no}`, grade: 1 + (no % 4), type: 'sprint', pace: 'normal',
  abilities: { ...Object.fromEntries(KEYS.map((k) => [k, value])), ...over }, delta: {}, rest, prizes: [],
});
const team = (value = 50, n = 12) => Array.from({ length: n }, (_, i) => person(i + 1, value));

// 能力50・出来0.5（好走）の8人が基準のタイムちょうどで走る大会。rival(校, 区間) はライバルの、基準との差（秒）
function flatDay(rival, records) {
  const members = team();
  const day = race.start({ seed: 1, year: 1, members, lineup: members.slice(0, 8).map((m) => m.id), records });
  for (const m of members) day.forms[m.id] = 0.5;
  day.rivals.forEach((r, i) => (r.times = BASE.map((b, s) => b + rival(i, s))));
  return { members, day };
}
// 冬晴れ（1日目）と雪雲（2日目）の予報
const FORECASTS = race.viewForecasts({ out: { forecast: 'clear' }, back: { forecast: 'snowy' } });
function runAll(day, members, calls = []) {
  const events = [];
  for (let i = 0; i < 8; i += 1) {
    const r = race.run(day, members, calls[i] || null);
    day = r.day;
    events.push(...plain(r.events));
  }
  return { day, events };
}

// ---------------------------------------------------------------------------
// 区間のタイム
// ---------------------------------------------------------------------------

test('区間のタイム：手で計算した例と合う（8区間、声なしと7つの札）', () => {
  // 本番力50 だとブレーキの重みは 5×1.0。役の境目は
  //   声なし（合計100）5 / 30 / 75 / 96％、行け！（40・15・45・84・16＝200）20 / 27.5 / 50 / 92％、
  //   落ち着け（0・12.5・45・14.7・2.8＝75）0 / 16.7 / 76.7 / 96.3％、給水（2.5・15・45・25.2・4.8＝92.5）2.7 / 18.9 / 67.6 / 94.8％、
  //   大声援（5・25・45・52.5・10＝137.5）3.6 / 21.8 / 54.5 / 92.7％、前に付け（0・0・75・29.4・5.6＝110）0 / 0 / 68.2 / 94.9％、秘策（21・4）快走が 84％ まで
  const p = person(1, 0, { speed: 62.4, stamina: 57.3, mountain: 71.3, rough: 44.5, nerve: 50 });
  const cases = [
    // [区, 出来, 声, 役, 秒] 基準 − 係数×（適性−50）＋ 役
    [1, 0.03, null, 'ブレーキ', 3835], // 適性 54.96（50×0.6 ＋ 62.4×0.4）。3750 − 4.96 + 90 = 3835.04
    [2, 0.25, 'push', '粘り', 4075], // 適性 59.85。4080 − 24.625 + 20 = 4075.375
    [3, 0.1, 'calm', '粘り', 3702], // 適性 55.24（62.4×0.6 ＋ 44.5×0.4）。3690 − 7.86 + 20 = 3702.14
    [4, 0.8, null, '快走', 4235], // 4350 − 85.2 − 30 = 4234.8
    [5, 0.95, 'push', '激走', 3520], // 適性 57.9（71.3 と 44.5 の半分ずつ）。3600 − 19.75 − 60 = 3520.25
    [6, 0.9, 'calm', '快走', 3742], // 適性 55.24。3780 − 7.86 − 30 = 3742.14
    [7, 0.5, null, '好走', 4362], // 4380 − 18.25 = 4361.75
    [8, 0.2, null, '粘り', 4153], // 適性 53.65。4140 − 7.3 + 20 = 4152.7
    // 同じ部員・同じ区間・同じ出来で、声だけを変える
    [8, 0.08, null, '粘り', 4153],
    [8, 0.08, 'push', 'ブレーキ', 4223], // 4140 − 7.3 + 90 = 4222.7
    [8, 0.08, 'calm', '粘り', 4153],
    [4, 0.7, null, '好走', 4265], // 4264.8
    [4, 0.7, 'push', '快走', 4235],
    [4, 0.7, 'calm', '好走', 4265],
    [4, 0.7, 'water', '快走', 4235],
    [4, 0.6, 'water', '好走', 4265],
    [4, 0.6, 'cheer', '快走', 4235],
    [4, 0.01, 'cheer', 'ブレーキ', 4355], // 4350 − 85.2 + 90 = 4354.8
    [4, 0.6, 'front', '好走', 4265],
    [4, 0, 'front', '好走', 4265],
    [4, 0, 'secret', '快走', 4235],
    [4, 0.85, 'secret', '激走', 4205], // 4350 − 85.2 − 60 = 4204.8
    [4, 0, 'zone', '激走', 4205],
  ];
  for (const [no, form, call, tier, time] of cases) {
    const got = race.perform(Dopa.config.race.sections[no - 1], p, form, call);
    assert.deepEqual([got.tier.label, got.time], [tier, time], `${no}区 出来${form} ${call}`);
  }
});

test('適性：効く能力の重み付きの平均（企画書6節の表）', () => {
  const p = person(1, 0, { speed: 10, stamina: 20, mountain: 30, rough: 40, nerve: 50 });
  assert.deepEqual(plain(Dopa.config.race.sections.map((s) => Dopa.member.fit(p, s))), [34, 15, 22, 30, 35, 22, 20, 35]);
});

test('出来 → 役：悪い順に並び、出来がよいほど役が悪くならない。出来0でも、「落ち着け」と本番力70以上はブレーキに、「前に付け」は粘りにならず、「秘策」は快走、「ゾーン」は激走', () => {
  for (const nerve of [1, 30, 60, 69, 70, 100]) {
    for (const call of CALLS) {
      let last = -1;
      const worst = { calm: '粘り', front: '好走', secret: '快走', zone: '激走' }[call] || (nerve >= 70 ? '粘り' : 'ブレーキ');
      for (let i = 0; i < 2000; i += 1) {
        const at = TIERS.indexOf(Dopa.slot.raceTier(i / 2000, nerve, call).label);
        assert.ok(at >= last);
        last = at;
      }
      assert.equal(last, 4);
      assert.equal(Dopa.slot.raceTier(0, nerve, call).label, worst);
      assert.equal(Dopa.slot.raceTier(1 - 2 ** -32, nerve, call).label, '激走');
    }
  }
  assert.equal(Dopa.slot.raceTier(0.05, 50, null).label, '粘り'); // ブレーキは0以上0.05未満。境目ちょうどは次の役
  // 重みは 0 で止まり、負にならない：70 から上は、ほかの役の確率も変わらない（25・45・21・4＝95）
  for (const nerve of [70, 85, 100]) {
    const probs = Dopa.slot.raceProbabilities(nerve, null).map((r) => r.prob);
    [0, 25, 45, 21, 4].forEach((w, i) => near(probs[i], w / 95, 1e-12, `本番力${nerve} ${TIERS[i]}`));
  }
});

test('札ごとの平均とぶれ（docs/backlog.md T-649 の表の重みから、手で計算した。晴れ）を、平均±0.5秒・ぶれ±1秒で再現する', () => {
  const table = {
    // 声なし・行け！・落ち着け・給水・大声援・前に付け・秘策・ゾーン
    30: [[5, 34], [16.8, 55], [-4.8, 19], [-3.1, 30], [-5.4, 35], [-10.6, 17], [-34.8, 11], [-60, 0]],
    60: [[-1.5, 25], [-7.7, 40], [-4.8, 19], [-6.9, 24], [-10.7, 27], [-11.3, 17], [-34.8, 11], [-60, 0]],
    90: [[-3.9, 21], [-19.9, 22], [-4.8, 19], [-8.3, 21], [-12.6, 23], [-11.6, 18], [-34.8, 11], [-60, 0]],
  };
  const n = 100000;
  for (const [nerve, row] of Object.entries(table)) {
    CALLS.forEach((call, c) => {
      // 0〜1をむらなく刻んだ出来を、本番と同じ関数に通す
      const secs = Array.from({ length: n }, (_, i) => Dopa.slot.raceTier((i + 0.5) / n, Number(nerve), call).sec);
      near(avg(secs), row[c][0], 0.5, `本番力${nerve} ${call} 平均`);
      near(sdOf(secs), row[c][1], 1, `本番力${nerve} ${call} ぶれ`);
    });
  }
});

test('記録の最初の値（企画書6節の表）を、区間のタイムと同じ式で出す', () => {
  assert.deepEqual(plain(race.firstRecords()), [3660, 3945, 3585, 4170, 3465, 3675, 4245, 4020]);
});

// ---------------------------------------------------------------------------
// ライバルと当日の出来
// ---------------------------------------------------------------------------

test('ライバル15校：力は弱い順に 55〜84.4（2.1刻み）、毎年のぶれ3、区間のぶれ7、役は本番力50の表', () => {
  const n = 3000;
  const powers = Array.from({ length: 15 }, () => []);
  const noises = [];
  const tiers = {};
  for (let seed = 0; seed < n; seed += 1) {
    const rivals = race.drawRivals(seed, 1 + (seed % 4));
    assert.deepEqual(plain(rivals.map((r) => r.name)), plain(Dopa.names.rivals), '校名と力の組み合わせはいつも同じ');
    rivals.forEach((r, i) => {
      powers[i].push(r.power);
      r.fits.forEach((f, s) => {
        noises.push(f - r.power);
        tiers[r.tiers[s]] = (tiers[r.tiers[s]] || 0) + 1;
        const tierSec = { brake: 90, hold: 20, good: 0, fast: -30, blaze: -60 }[r.tiers[s]];
        assert.equal(r.times[s], Math.round(BASE[s] - [1, 2.5, 1.5, 4, 2.5, 1.5, 2.5, 2][s] * (f - 50) + tierSec));
      });
    });
  }
  powers.forEach((xs, i) => {
    near(avg(xs), 55 + 2.1 * i, 0.25, `${i + 1}校目の力`);
    near(sdOf(xs), 3, 0.2, `${i + 1}校目の毎年のぶれ`);
  });
  near(avg(noises), 0, 0.1, '区間のぶれの平均');
  near(sdOf(noises), 7, 0.1, '区間のぶれ');
  const total = n * 15 * 8;
  Object.entries({ brake: 0.05, hold: 0.25, good: 0.45, fast: 0.21, blaze: 0.04 }).forEach(([k, p]) => near(tiers[k] / total, p, 0.004, k));
});

test('ライバルの毎年のぶれは、前の年を引きずらない', () => {
  const a = [];
  const b = [];
  for (let seed = 0; seed < 3000; seed += 1) {
    a.push(race.drawRivals(seed, 1)[7].power - 69.7);
    b.push(race.drawRivals(seed, 2)[7].power - 69.7);
  }
  near(avg(a.map((x, i) => x * b[i])) / 9, 0, 0.08, '1年目と2年目の相関');
});

test('乱数の約束 守ること1・2：並びと声を変えた200通りで、ライバルのタイムと、部員の出来・役が変わらない', () => {
  const pick = Dopa.rng.stream('race.test', 'orders');
  const members = Array.from({ length: 12 }, (_, i) =>
    person(i + 1, 0, Object.fromEntries(KEYS.map((k) => [k, 30 + pick.next() * 50]))));
  const start = (lineup) => race.start({ seed: 77, year: 3, members, lineup });
  const first = plain(start(members.slice(0, 8).map((m) => m.id)));
  assert.equal(new Set(Object.values(first.forms)).size, 12, '補欠を含む12人に、別々の出来がある');
  const seen = new Map(); // 部員・声 → 役
  const places = new Map(); // 部員 → 走った区間
  for (let k = 0; k < 200; k += 1) {
    const lineup = pick.shuffle(members.map((m) => m.id)).slice(0, 8);
    const at = pick.shuffle([0, 1, 2, 3, 4, 5, 6, 7]).slice(0, pick.int(4));
    const calls = lineup.map((_, i) => (at.includes(i) ? pick.pick(CARDS) : null));
    const { day } = runAll(start(lineup), members, calls);
    assert.deepEqual(plain(day.rivals), first.rivals);
    assert.deepEqual(plain(day.forms), first.forms);
    const view = plain(race.viewRace(day, members, '自分'));
    const totals = Object.fromEntries(view.standings.filter((t) => !t.isMine).map((t) => [t.name, t.total]));
    assert.deepEqual(totals, Object.fromEntries(first.rivals.map((r) => [r.name, r.times.reduce((x, y) => x + y)])));
    for (const r of view.runs) {
      const key = `${r.memberId} ${r.call}`;
      assert.equal(r.tier, seen.get(key) || r.tier, `${key} の役が、置き場所で変わった`);
      seen.set(key, r.tier);
      places.set(r.memberId, (places.get(r.memberId) || new Set()).add(r.section));
    }
  }
  assert.ok([...places.values()].every((s) => s.size === 8), '12人とも、8区間すべてを走った例がある');
});

test('当日の出来は年と部員ごとに違い、部員の並び順や能力に影響されない', () => {
  const members = team();
  const a = plain(race.drawForms(5, 1, members));
  assert.notDeepEqual(plain(race.drawForms(5, 2, members)), a);
  assert.deepEqual(plain(race.drawForms(5, 1, team(90).reverse())), a);
});

// ---------------------------------------------------------------------------
// 予選会
// ---------------------------------------------------------------------------

test('予選会：走れる部員の総合の上位8人の平均。故障の部員と9人目からは数えない', () => {
  const values = [60, 58, 56, 54, 52, 50, 48, 46, 10, 10, 10];
  const members = [...values.map((v, i) => person(i + 1, v)), person(12, 99, {}, 1)];
  assert.equal(race.qualifierScore(members), 53);
});

test('予選会：突破ラインを超えたら突破。1点＝10秒、ぴったりは落選、0秒にはならない', () => {
  const D = loadEngineEven();
  D.config.qualifier.spread = 0;
  D.config.qualifier.line = 54.5; // 「ぴったり」を小数の誤差なしに作れる値で見る（55.2 は8人の平均で誤差が出る）
  const at = (v) => plain(D.race.qualify({ seed: 1, year: 1, members: team(v) }));
  assert.deepEqual(at(54.5), { passed: false, marginSec: -1 });
  assert.deepEqual(at(54.51), { passed: true, marginSec: 1 });
  assert.deepEqual(at(54.49), { passed: false, marginSec: -1 });
  assert.deepEqual(at(55.74), { passed: true, marginSec: 12 });
  assert.deepEqual(at(53.3), { passed: false, marginSec: -12 });
});

test('予選会：ぶれの標準偏差は3点（30秒）。突破の割合が「見込み」の % と合う', () => {
  const n = 20000;
  for (const [value, percent] of [[52.2, 16], [55.2, 50], [56.7, 69], [58.2, 84]]) {
    const members = team(value);
    assert.equal(race.qualifyChance(members), percent);
    const rows = Array.from({ length: n }, (_, seed) => race.qualify({ seed, year: 1, members }));
    near((rows.filter((r) => r.passed).length / n) * 100, percent, 1.5, `総合${value} の突破`);
    near(avg(rows.map((r) => r.marginSec)), (value - 55.2) * 10, 1, `総合${value} の秒の平均`);
    near(sdOf(rows.map((r) => r.marginSec)), 30, 1, `総合${value} の秒のぶれ`);
  }
});

test('突破の見込み（秋の練習のあと）：故障の部員は数えない', () => {
  const members = [...Array.from({ length: 4 }, (_, i) => person(i + 1, 63.7, {}, 1)), ...Array.from({ length: 8 }, (_, i) => person(i + 5, 53.7))];
  assert.equal(race.qualifyChance(members), 31); // (53.7 − 55.2) ÷ 3
  // 4人が治れば (58.7 − 55.2) ÷ 3
  assert.equal(race.qualifyChance(members.map((m) => ({ ...m, rest: 0 }))), 88);
});

test('突破の見込みは 1〜99%', () => {
  assert.equal(race.qualifyChance(team(20)), 1);
  assert.equal(race.qualifyChance(team(90)), 99);
});

// ---------------------------------------------------------------------------
// おまかせと、エントリーの見せる形
// ---------------------------------------------------------------------------

test('おまかせ：1区から順に、残っている中でその区間の適性がいちばん高い人（いちばん速い並びではない）', () => {
  // m001 は本番力も山もいちばん高いので、先に見る1区に取られ、4区は次の m002 になる
  const members = team(40);
  Object.assign(members[0].abilities, { nerve: 90, mountain: 90 });
  members[1].abilities.mountain = 60;
  members[8].abilities.speed = 80; // 2区（スピードが半分効く）
  members[9].abilities.speed = 70; // 3区
  members[10].abilities.rough = 45; // 5区（悪路が半分効く）
  members[11].abilities.speed = 41; // 6区
  members[4].abilities.stamina = 42; // 7区
  members[3].abilities.stamina = 41.5; // 8区
  assert.deepEqual(plain(race.autoLineup(members)), ['m001', 'm009', 'm010', 'm002', 'm011', 'm012', 'm005', 'm004']);
});

test('おまかせ：適性が同じなら総合の高いほう、それも同じなら id の順。members の並び順によらない', () => {
  const members = team(40);
  members[6].abilities.rough = 50; // 悪路は1区に効かないので、1区は全員同じ適性。総合は m007 が高い
  const want = ['m007', 'm001', 'm002', 'm003', 'm004', 'm005', 'm006', 'm008'];
  assert.deepEqual(plain(race.autoLineup(members)), want);
  assert.deepEqual(plain(race.autoLineup(members.slice().reverse())), want);
});

test('故障の部員は、おまかせの並びにも適性の一覧にも入らない', () => {
  const members = team(40).map((m, i) => (i < 4 ? person(i + 1, 95, {}, 1) : m));
  assert.deepEqual(plain(race.autoLineup(members)).sort(), ['m005', 'm006', 'm007', 'm008', 'm009', 'm010', 'm011', 'm012']);
  assert.deepEqual(Object.keys(race.viewFits(members, FORECASTS)), ['m005', 'm006', 'm007', 'm008', 'm009', 'm010', 'm011', 'm012']);
});

test('適性の一覧：value は切り捨て、sec は適性50との差（負が速い。天候は見ない）。slip は雪がありうる日の4区・5区だけ。Section に係数と能力の名前', () => {
  const p = person(1, 0, { speed: 62.4, stamina: 57.3, mountain: 71.3, rough: 44.5, nerve: 50 });
  assert.deepEqual(plain(race.viewFits([p], FORECASTS)).m001, [
    { value: 54, rank: 'C', sec: -5, slip: null }, { value: 59, rank: 'C', sec: -25, slip: null }, { value: 55, rank: 'C', sec: -8, slip: null }, { value: 71, rank: 'A', sec: -85, slip: null },
    // 悪路44.5：30 ＋ 5.5 ＝ 35.5%
    { value: 57, rank: 'C', sec: -20, slip: 36 }, { value: 55, rank: 'C', sec: -8, slip: null }, { value: 57, rank: 'C', sec: -18, slip: null }, { value: 53, rank: 'C', sec: -7, slip: null },
  ]);
  const sections = plain(race.viewSections());
  assert.deepEqual(sections[1], {
    no: 2, name: '2区', leg: 'out', trait: 'エース区間', short: 'エース区間', abilities: [{ key: 'speed', label: 'スピード' }, { key: 'stamina', label: 'スタミナ' }], secPerPoint: 2.5,
  });
  assert.deepEqual(sections.map((s) => s.leg), ['out', 'out', 'out', 'out', 'back', 'back', 'back', 'back']);
});

// ---------------------------------------------------------------------------
// 順位・記録・繰り上げ
// ---------------------------------------------------------------------------

test('順位：同じ秒なら自分が上、ライバルどうしは一覧の順。前後の校と先頭との秒差', () => {
  // 1校目が5秒速く、2〜4校目は同じ秒、ほかは10秒遅い（1区だけ）
  const { members, day } = flatDay((i) => (i === 0 ? -5 : i < 4 ? 0 : 10));
  const view = plain(race.viewRace(race.run(day, members, null).day, members, '自分大学'));
  const names = plain(Dopa.names.rivals);
  assert.deepEqual(view.standings.map((t) => t.name), [names[0], '自分大学', ...names.slice(1)]);
  assert.deepEqual(view.standings.map((t) => t.rank), Array.from({ length: 16 }, (_, i) => i + 1));
  assert.deepEqual(view.standings.slice(0, 2), [
    { rank: 1, name: names[0], isMine: false, total: 3745, gapSec: 0 },
    { rank: 2, name: '自分大学', isMine: true, total: 3750, gapSec: 5 },
  ]);
  assert.deepEqual([view.rank, view.leaderGap, view.ahead, view.behind], [2, 5, { name: names[0], gapSec: 5 }, { name: names[1], gapSec: 0 }]);
});

test('首位なら ahead が、最下位なら behind が null。先頭との秒差は、首位なら0', () => {
  for (const [diff, rank, gap] of [[10, 1, 0], [-10, 16, 10]]) {
    const { members, day } = flatDay(() => diff);
    const view = race.viewRace(race.run(day, members, null).day, members, 'x');
    assert.deepEqual([view.rank, view.leaderGap, view.ahead === null, view.behind === null], [rank, gap, rank === 1, rank === 16]);
  }
});

test('総合・往路・復路・区間の順位を、それぞれの合計で決める', () => {
  // 往路（1〜4区）は3校が各10秒速い → 4位。復路は同じ3校が各30秒遅い → 1位。総合は1位
  const { members, day } = flatDay((i, s) => (i >= 3 ? 50 : s < 4 ? -10 : 30));
  const { day: end, events } = runAll(day, members);
  const view = plain(race.viewRace(end, members, 'x'));
  assert.deepEqual(view.legs, { out: { rank: 4, time: 15870, won: false }, back: { rank: 1, time: 15900, won: true } });
  assert.deepEqual(view.runs.map((r) => r.sectionRank), [4, 4, 4, 4, 1, 1, 1, 1]);
  assert.deepEqual(view.rankHistory, [4, 4, 4, 4, 4, 1, 1, 1]); // 5区まで −40+30、6区で −40+60
  assert.deepEqual(events.filter((e) => e.type === 'legFinished'), [
    { type: 'legFinished', leg: 'out', rank: 4, won: false }, { type: 'legFinished', leg: 'back', rank: 1, won: true },
  ]);
  assert.deepEqual(events.at(-1), { type: 'raceFinished', rank: 1, seeded: true, won: true });
  const result = race.viewResult(end, members);
  assert.deepEqual([result.rank, result.total, result.seeded, result.won], [1, 31770, true, true]);
});

test('シード権は総合8位以内', () => {
  for (const [faster, seeded] of [[7, true], [8, false]]) {
    const { members, day } = flatDay((i) => (i < faster ? -1 : 1));
    const result = race.viewResult(runAll(day, members).day, members);
    assert.deepEqual([result.rank, result.seeded, result.won], [faster + 1, seeded, false]);
  }
});

test('区間新：区間賞で、かつ記録を破ったときだけ。同じ秒は破っていない。ライバルは記録を動かさない', () => {
  // 1区：区間賞で記録より速い、2区：区間賞で記録と同じ、3区：区間賞だが記録に届かない、4区：記録より速いが区間2位
  const records = [BASE[0] + 1, BASE[1], BASE[2] - 1, BASE[3] + 5, null, null, null, null];
  const { members, day } = flatDay((i, s) => (s === 3 && i === 9 ? -1000 : 0), records);
  const { day: end, events } = runAll(day, members);
  const runs = plain(race.viewRuns(end, members));
  assert.deepEqual(runs.slice(0, 5).map((r) => [r.isPrize, r.isRecord]), [[true, true], [true, false], [true, false], [false, false], [true, false]]);
  assert.deepEqual(events.filter((e) => e.type === 'sectionRecord'), [{ type: 'sectionRecord', section: 1, time: 3750, previous: 3751 }]);
  assert.deepEqual(plain(end.records), [3751, 4080, 3689, 4355, 3465, 3675, 4245, 4020]);
});

// 1校だけが速い（自分とほかの14校は、BASE のとおり）。fast：区間ごとに、その校が何秒速いか
const oneFast = (fast) => flatDay((i, s) => (i === 0 ? -(fast[s] || 0) : 0));
const walk = (day, members) => {
  const seen = [plain(race.viewRace(day, members, 'x'))];
  const events = [];
  for (let d = day; !race.isDone(d); ) {
    const next = race.run(d, members, null);
    d = next.day;
    events.push(...plain(next.events).filter((e) => e.type === 'handoffLost'));
    seen.push(plain(race.viewRace(d, members, 'x')));
  }
  return { seen, events: events.map((e) => e.section), last: seen[seen.length - 1] };
};

test('襷：往路では、どんなにおくれても途切れない。線も出さない', () => {
  const { members, day } = oneFast([3000]);
  const { seen, last } = walk(day, members);
  for (const v of seen.slice(0, 4)) assert.deepEqual([v.handoff, v.nextHandoffLost, v.massStart], [{ limitSec: 1200, leftSec: null, lineSec: null, counts: false }, false, null]);
  assert.deepEqual(last.runs.map((r) => r.time), BASE, '順位とタイムは変えない');
  assert.deepEqual([last.rank, last.leaderGap], [2, 3000]);
});

test('襷：復路の一斉スタート。往路で600秒以上おくれた校は、道の上では600秒あとから出る。襷は途切れず、差は本当の差のまま', () => {
  for (const [sec, mine] of [[599, false], [600, true], [3000, true]]) {
    const { members, day } = oneFast([sec]);
    const { seen, events, last } = walk(day, members);
    const before5 = seen[4];
    assert.deepEqual(before5.massStart, mine ? { limitSec: 600, names: ['x', ...day.rivals.slice(1).map((r) => r.name)], mine: true } : null, `${sec}秒`);
    const road = Math.min(sec, 600);
    assert.deepEqual(before5.handoff, { limitSec: 1200, leftSec: 1200 - road, lineSec: sec + 1200 - road, counts: true });
    assert.deepEqual([before5.leaderGap, before5.nextHandoffLost, events, last.handoffsLost], [sec, false, [], []]);
    assert.ok(seen.every((v, i) => i === 4 || v.massStart === null));
  }
});

test('襷：復路の中継所で、先頭が通ってから1200秒たっても来なければ途切れる。繰り上げのあとは、道の上では1200秒差から', () => {
  // 往路で3000秒おくれ（一斉スタートで、道の上は600秒）。5区で599秒ひらいても途切れず、600秒なら途切れる
  const near = oneFast([3000, 0, 0, 0, 599]);
  const a = walk(near.day, near.members);
  assert.deepEqual([a.events, a.seen[5].handoff], [[], { limitSec: 1200, leftSec: 1, lineSec: 3600, counts: true }]);

  const late = oneFast([3000, 0, 0, 0, 640, -200, 100, 5000]);
  const b = walk(late.day, late.members);
  assert.deepEqual([b.seen[5].nextHandoffLost, b.seen[5].handoff], [true, { limitSec: 1200, leftSec: -40, lineSec: 3600, counts: true }], '線は、途切れた中継所のときの場所のまま');
  // 6区で200秒つめると、6→7区はつながる。7区で100秒ひらいても、まだ1100秒。最後の区間のあとは、渡す相手がいない
  assert.deepEqual([b.seen[6].nextHandoffLost, b.seen[6].handoff.leftSec, b.seen[7].handoff.counts], [false, 200, false]);
  assert.deepEqual([b.events, b.last.handoffsLost, b.last.nextHandoffLost], [[6], [6], false]);

  const always = oneFast([0, 0, 0, 0, 1200, 1, 1, 9999]);
  assert.deepEqual(walk(always.day, always.members).events, [6, 7, 8]);
});

// ---------------------------------------------------------------------------
// 進め方と、見せる形
// ---------------------------------------------------------------------------

test('1区の前の view.race：順位も順位表もなく、次は1区、引き直しは3回', () => {
  const { members, day } = flatDay(() => 0);
  const view = plain(race.viewRace(day, members, 'x'));
  assert.deepEqual(
    [view.done, view.next, view.nextHandoffLost, view.dealsLeft, view.dealsMax, view.runs, view.rank, view.leaderGap, view.ahead, view.behind, view.standings, view.rankHistory, view.legs, view.handoffsLost],
    [false, 1, false, 3, 3, [], null, null, null, null, null, [], { out: null, back: null }, []],
  );
  assert.deepEqual(view.calls.map((c) => [c.key, c.label, c.rare]), [
    ['push', '行け！', 'normal'], ['calm', '落ち着け', 'normal'], ['water', '給水', 'normal'], ['cheer', '大声援', 'rare'], ['front', '前に付け', 'rare'], ['secret', '秘策', 'super'], ['zone', 'ゾーン', 'dopa'],
  ]);
  assert.deepEqual(view.lineup[7], { section: 8, memberId: 'm008', name: '部員 8', grade: 1 });
});

test('1区間ずつ進む：Run とイベントの形、8区で終わり。渡された day と members は変わらない', () => {
  const { members, day } = flatDay(() => 1);
  const before = plain({ day, members });
  const one = race.run(day, members, 'calm');
  assert.deepEqual(plain({ day, members }), before);
  const run = {
    section: 1, memberId: 'm001', name: '部員 1', grade: 2, call: 'calm', callSec: 0, tier: 'good', tierLabel: '好走', tierSec: 0, time: 3750,
    sectionRank: 1, isPrize: true, isRecord: false, rankAfter: 1, gapAfter: 0, weather: 'sunny', accident: null, like: null,
  };
  assert.deepEqual(plain(one.events), [{ type: 'sectionRun', run, rankBefore: null, rankAfter: 1, gapBefore: null, gapAfter: 0 }]);
  const two = race.run(one.day, members, null);
  assert.deepEqual([two.events[0].rankBefore, two.events[0].gapBefore], [1, 0]);
  const { day: end } = runAll(day, members);
  const view = race.viewRace(end, members, 'x');
  assert.deepEqual([race.isDone(end), view.done, view.next, view.runs.length], [true, true, null, 8]);
  assert.deepEqual(JSON.parse(JSON.stringify(end)), plain(end), 'day は JSON にできる素の値だけ');
});

test('見せてはいけない値：まだ走っていない区間のライバルのタイムと、走っていない部員の出来を変えても、view は同じ', () => {
  const members = team(55);
  let day = race.start({ seed: 9, year: 2, members, lineup: members.slice(0, 8).map((m) => m.id) });
  for (let n = 0; n <= 8; n += 1) {
    const other = plain(day);
    for (const r of other.rivals) r.times = r.times.map((t, s) => (s < n ? t : t - 777));
    for (const m of members.slice(n)) other.forms[m.id] = 1 - other.forms[m.id] / 2;
    const text = JSON.stringify(race.viewRace(day, members, 'x'));
    assert.equal(JSON.stringify(race.viewRace(other, members, 'x')), text, `${n}区間のあと`);
    // 朝の入れ替えの fits（docs/api.md 11.2節の swap.fits）だけは、見せてよい適性
    const { swap, ...rest } = race.viewRace(day, members, 'x');
    assert.ok(!/"(forms|form|slips|power|rough|fits|regret|seed)":/.test(JSON.stringify(rest)));
    assert.ok(!/"(forms|form|slips|power|rough|regret|seed)":/.test(text));
    if (n < 8) day = race.run(day, members, null).day;
  }
  assert.deepEqual(Object.keys(race.qualify({ seed: 1, year: 1, members })), ['passed', 'marginSec']);
});

test('同じシードと同じ選びなら、同じ大会になる', () => {
  const play = () => {
    const members = team(60);
    const { day, events } = runAll(race.start({ seed: '襷', year: 4, members, lineup: race.autoLineup(members) }), members, [null, 'push', 'calm']);
    return JSON.stringify([day, events, race.viewResult(day, members)]);
  };
  assert.equal(play(), play());
});
