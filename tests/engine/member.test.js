'use strict';
// 部員の作成と勧誘（企画書3節、4節、7節の名門度、8節の接待）。期待する数字は企画書から写す。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

const Dopa = loadEngineFast();
const { member } = Dopa;
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const NORMAL = Dopa.config.modes[0];
const EASY = Dopa.config.modes[1];

const candidates = (over) => structuredClone(member.createCandidates({ seed: 1, year: 1, mode: NORMAL, prestige: 0, members: [], ...over }));
const veterans = (seed) => structuredClone(member.createVeterans(seed));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}：${got}（目標 ${want} ± ${tol}）`);
// 企画書3節の型の表（高い能力と、足す数）と、伸び方の表（確率・初期値・伸びの倍率）
const TYPES = {
  sprint: { speed: 20 }, distance: { speed: 12, stamina: 12 }, marathon: { stamina: 20 }, mountain: { mountain: 20 }, rough: { rough: 12, nerve: 12 },
};
const PACES = { early: { prob: 0.25, initial: 10, times: 0.75 }, normal: { prob: 0.5, initial: 0, times: 1 }, late: { prob: 0.25, initial: -8, times: 1.35 } };
const boost = (type, key) => TYPES[type][key] || 0;
const share = (list, test) => list.filter(test).length / list.length;

// 約5千人の候補
const crowd = [];
for (let seed = 1; seed <= 850; seed += 1) crowd.push(...candidates({ seed }));

test('候補は6人で、番号・id・1年生・型・伸び方を持ち、★と得意は持たない。JSON にして戻しても同じ', () => {
  const list = candidates();
  assert.equal(list.length, 6);
  assert.deepEqual(list.map((c) => c.index), [0, 1, 2, 3, 4, 5]);
  assert.equal(new Set(list.map((c) => c.id)).size, 6);
  for (const c of list) {
    assert.deepEqual(Object.keys(c).sort(), ['abilities', 'delta', 'grade', 'id', 'index', 'name', 'pace', 'prizes', 'rest', 'type']);
    assert.equal(c.grade, 1);
    assert.deepEqual(Object.keys(c.abilities), KEYS);
    assert.ok(c.type in TYPES && c.pace in PACES);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(list)), list);
  assert.deepEqual(candidates(), list, '同じシードで違う候補になった');
});

test('型は5つから同じ割合、伸び方は 25%・50%・25%。型と伸び方は関係しない', () => {
  for (const type of Object.keys(TYPES)) {
    const same = crowd.filter((c) => c.type === type);
    near(same.length / crowd.length, 0.2, 0.02, type);
    for (const [pace, { prob }] of Object.entries(PACES)) near(share(same, (c) => c.pace === pace), prob, 0.05, `${type} の ${pace}`);
  }
  for (const [pace, { prob }] of Object.entries(PACES)) near(share(crowd, (c) => c.pace === pace), prob, 0.02, pace);
});

test('新入生の初期能力（5千人）：平均24 ＋ 型の分 ＋ 伸び方の分。ぶれは能力ごと5・候補ごと4', () => {
  for (const type of Object.keys(TYPES)) {
    const same = crowd.filter((c) => c.type === type);
    for (const k of KEYS) near(mean(same.map((c) => c.abilities[k] - PACES[c.pace].initial)), 24 + boost(type, k), 0.8, `${type} の ${k}`);
  }
  for (const [pace, { initial }] of Object.entries(PACES)) {
    const values = crowd.filter((c) => c.pace === pace).flatMap((c) => KEYS.map((k) => c.abilities[k] - boost(c.type, k)));
    near(mean(values), 24 + initial, 0.5, `${pace} の平均`);
  }
  const rest = (c) => KEYS.map((k) => c.abilities[k] - boost(c.type, k) - PACES[c.pace].initial);
  near(sd(crowd.flatMap(rest)), Math.sqrt(5 ** 2 + 4 ** 2), 0.2, '1つの能力の標準偏差');
  // 候補ごとの差（5能力に共通）を分ける：5能力の平均の分散＝ 4² ＋ 5² ÷ 5
  near(sd(crowd.map((c) => mean(rest(c)))), Math.sqrt(4 ** 2 + 5 ** 2 / 5), 0.15, '候補の平均の標準偏差');
});

// config の1か所を変えたエンジンの、候補と1年目の部員（変えないエンジンの同じ人と並べる）
function changed(change) {
  const D = loadEngineFast();
  change(D.config.member);
  const people = (E) => Array.from({ length: 60 }, (_, seed) => [
    ...E.member.createCandidates({ seed, year: 1, mode: E.config.modes[0], prestige: 0, members: [] }), ...E.member.createVeterans(seed),
  ]).flat();
  const after = people(D);
  return people(Dopa).map((before, i) => [before, after[i]]);
}

test('足す数は型ごと：1つの型の数だけを替えると、その型の高い能力だけが動く', () => {
  let moved = 0;
  for (const [before, after] of changed((m) => (m.types.find((t) => t.key === 'rough').bonus = 16))) {
    assert.deepEqual([after.type, after.pace, after.name], [before.type, before.pace, before.name]);
    for (const k of KEYS) {
      const add = before.type === 'rough' && ['rough', 'nerve'].includes(k) ? 4 : 0;
      if (before.abilities[k] > 1) near(after.abilities[k] - before.abilities[k], add, 1e-9, `${before.type} ${k}`);
      if (add) moved += 1;
    }
  }
  assert.ok(moved > 100);
});

test('伸び方は別の流れから引く：確率を替えても、型・能力のぶれ・名前は変わらない', () => {
  const flat = (m) => (m.paces.forEach((p) => Object.assign(p, { initial: 0, growthTimes: 1 })), m);
  const pairs = changed((m) => flat(m).paces.forEach((p) => (p.prob = p.key === 'late' ? 1 : 0)));
  for (const [before, after] of pairs) {
    assert.equal(after.pace, 'late');
    assert.deepEqual([after.id, after.name, after.type], [before.id, before.name, before.type]);
    const { initial, times } = PACES[before.pace];
    const grown = 8.5 * (before.grade - 1);
    for (const k of KEYS) {
      if (before.abilities[k] > 1 && after.abilities[k] > 1) near(after.abilities[k] - before.abilities[k], grown - grown * times - initial, 1e-9, k);
    }
  }
});

test('★の表（仮のもの）：20未満 1、20〜23 2、24〜27 3、28〜31 4、32以上 5', () => {
  for (const [total, stars] of [[1, 1], [19.99, 1], [20, 2], [23.99, 2], [24, 3], [27.99, 3], [28, 4], [31.99, 4], [32, 5], [100, 5]]) {
    assert.equal(member.starsOf(total), stars, `総合 ${total}`);
  }
  assert.deepEqual([1, 2, 3, 4, 5].map(member.starsLabel), ['素材', 'まずまず', '有望', '逸材', '大物']);
});

// 端に当たらない候補なら、足した分だけがちょうど違う（抽選は動かない）
function assertShifted(over, bonus) {
  for (let seed = 1; seed <= 50; seed += 1) {
    const base = candidates({ seed });
    const got = candidates({ seed, ...over });
    got.forEach((c, i) => {
      assert.deepEqual([c.type, c.pace], [base[i].type, base[i].pace]);
      assert.equal(c.name, base[i].name);
      for (const k of KEYS) if (base[i].abilities[k] > 1) near(c.abilities[k] - base[i].abilities[k], bonus, 1e-9, k);
    });
  }
}

test('名門度：100 で候補の各能力が +10、50 で +5、0 で 0', () => {
  assertShifted({ prestige: 100 }, 10);
  assertShifted({ prestige: 50 }, 5);
  assert.equal(member.prestigeBonus(0), 0);
});

test('接待：候補の各能力が +6。名門度の分と重なる', () => {
  assertShifted({ mode: EASY }, 6);
  assertShifted({ mode: EASY, prestige: 100 }, 16);
});

test('1年目に残っている部員：2〜4年生が3人ずつの9人。伸び方の初期値が付き、学年ごとの +8.5 に伸び方の倍率が掛かる（5千契約）', () => {
  const list = veterans(1);
  assert.deepEqual(list.map((m) => m.grade), [4, 4, 4, 3, 3, 3, 2, 2, 2]);
  assert.deepEqual(list.map((m) => m.id), list.map((m) => m.id).sort());
  const all = [];
  for (let seed = 1; seed <= 5000; seed += 1) all.push(...member.createVeterans(seed));
  const rest = (m) => KEYS.map((k) => m.abilities[k] - boost(m.type, k));
  for (const [pace, { prob, initial, times }] of Object.entries(PACES)) {
    for (const grade of [2, 3, 4]) {
      const same = all.filter((m) => m.grade === grade && m.pace === pace);
      near(same.length / (all.length / 3), prob, 0.015, `${grade}年生の ${pace} の割合`);
      near(mean(same.flatMap(rest)), 24 + initial + 8.5 * times * (grade - 1), 0.3, `${grade}年生の ${pace} の平均`);
      near(sd(same.flatMap(rest)), Math.sqrt(5 ** 2 + 4 ** 2), 0.2, `${grade}年生の ${pace} の標準偏差`);
    }
  }
  for (const type of Object.keys(TYPES)) {
    const same = all.filter((m) => m.type === type);
    near(same.length / all.length, 0.2, 0.01, type);
    for (const k of KEYS) near(mean(same.map((m) => m.abilities[k] - PACES[m.pace].initial - 8.5 * PACES[m.pace].times * (m.grade - 1))), 24 + boost(type, k), 0.3, `${type} の ${k}`);
  }
  // 名門度と接待の分は付かない：受け取る口がない（シードだけで決まる）
  assert.equal(member.createVeterans.length, 1);
});

test('能力は1〜100に収まる（ぶれを大きくしても）', () => {
  const D = loadEngineFast();
  D.config.member.rookie.abilitySpread = 80;
  const all = [];
  for (let seed = 1; seed <= 50; seed += 1) {
    all.push(...D.member.createVeterans(seed), ...D.member.createCandidates({ seed, year: 1, mode: D.config.modes[0], prestige: 0, members: [] }));
  }
  const values = all.flatMap((m) => KEYS.map((k) => m.abilities[k]));
  assert.equal(Math.min(...values), 1);
  assert.equal(Math.max(...values), 100);
});

test('総合は5つの能力の平均で、小数のまま', () => {
  const m = { abilities: { speed: 10, stamina: 20, mountain: 30, rough: 40, nerve: 51 } };
  near(member.total(m), 30.2, 1e-9, '総合');
});

test('4年分の勧誘：id が契約を通して重ならず、いまいる部員と候補の姓名が重ならない。id の順が学年の高い順', () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    let members = veterans(seed);
    const ids = new Set(members.map((m) => m.id));
    for (let year = 1; year <= 4; year += 1) {
      if (year > 1) members = members.filter((m) => m.grade < 4).map((m) => ({ ...m, grade: m.grade + 1 }));
      const list = candidates({ seed, year, members });
      for (const c of list) {
        assert.ok(!ids.has(c.id), `id の重なり ${c.id}`);
        ids.add(c.id);
      }
      assert.equal(new Set([...members, ...list].map((m) => m.name)).size, 15);
      members.push(...[5, 0, 3].map((i) => structuredClone(member.join(list[i]))));
      assert.equal(members.length, 12);
      const byId = [...members].sort((a, b) => (a.id < b.id ? -1 : 1)).map((m) => m.grade);
      assert.deepEqual(byId, [4, 4, 4, 3, 3, 3, 2, 2, 2, 1, 1, 1]);
    }
  }
});

test('年が違えば、別の候補になる（能力も名前も）', () => {
  const years = [1, 2, 3, 4].map((year) => candidates({ year }));
  assert.equal(new Set(years.flat().map((c) => c.abilities.speed)).size, 24);
  assert.equal(new Set(years.map((list) => list.map((c) => c.name).join())).size, 4);
});

test('いまいる部員の名前で候補の名前が変わっても、能力・型・伸び方は変わらない', () => {
  const free = candidates({ seed: 9 });
  const clash = candidates({ seed: 9, members: free.map((c) => ({ name: c.name })) });
  assert.notDeepEqual(clash.map((c) => c.name), free.map((c) => c.name));
  const rest = (c) => ({ ...c, name: '' });
  assert.deepEqual(clash.map(rest), free.map(rest));
});

test('入部：候補だけの項目（番号）が消え、渡した候補は変わらない', () => {
  const [c] = candidates();
  const before = structuredClone(c);
  const m = structuredClone(member.join(c));
  assert.deepEqual(c, before);
  const { index, ...rest } = before;
  assert.deepEqual(m, rest);
  assert.deepEqual(Object.keys(m), Object.keys(veterans(1)[0]));
});
