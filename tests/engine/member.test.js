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
// 企画書3節の★の表
const starsOf = (total) => (total < 20 ? 1 : total < 24 ? 2 : total < 28 ? 3 : total < 32 ? 4 : 5);

// 約5千人の候補
const crowd = [];
for (let seed = 1; seed <= 850; seed += 1) crowd.push(...candidates({ seed }));

test('候補は6人で、番号・id・1年生・噂の★を持ち、JSON にして戻しても同じ', () => {
  const list = candidates();
  assert.equal(list.length, 6);
  assert.deepEqual(list.map((c) => c.index), [0, 1, 2, 3, 4, 5]);
  assert.equal(new Set(list.map((c) => c.id)).size, 6);
  for (const c of list) {
    assert.equal(c.grade, 1);
    assert.deepEqual(Object.keys(c.abilities), KEYS);
    assert.ok(KEYS.includes(c.specialty));
  }
  assert.deepEqual(JSON.parse(JSON.stringify(list)), list);
  assert.deepEqual(candidates(), list, '同じシードで違う候補になった');
});

test('新入生の初期能力（5千人）：平均24、ぶれは能力ごと5・候補ごと4、得意だけ +12', () => {
  const plain = crowd.flatMap((c) => KEYS.filter((k) => k !== c.specialty).map((k) => c.abilities[k]));
  const special = crowd.map((c) => c.abilities[c.specialty]);
  near(mean(plain), 24, 0.3, '得意でない能力の平均');
  near(mean(special), 36, 0.4, '得意の能力の平均');
  near(sd(plain), Math.sqrt(5 ** 2 + 4 ** 2), 0.2, '1つの能力の標準偏差');
  // 候補ごとの差（5能力に共通）を分ける：得意の分を引いた5能力の平均の分散＝ 4² ＋ 5² ÷ 5
  const level = crowd.map((c) => mean(KEYS.map((k) => c.abilities[k] - (k === c.specialty ? 12 : 0))));
  near(sd(level), Math.sqrt(4 ** 2 + 5 ** 2 / 5), 0.15, '候補の平均の標準偏差');
});

test('得意は5つの能力から同じ割合で1つ', () => {
  for (const k of KEYS) near(crowd.filter((c) => c.specialty === k).length / crowd.length, 0.2, 0.02, k);
});

test('★の表：20未満 1、20〜23 2、24〜27 3、28〜31 4、32以上 5。言葉も表のとおり', () => {
  for (const [total, stars] of [[1, 1], [19.99, 1], [20, 2], [23.99, 2], [24, 3], [27.99, 3], [28, 4], [31.99, 4], [32, 5], [100, 5]]) {
    assert.equal(member.starsOf(total), stars, `総合 ${total}`);
  }
  assert.deepEqual([1, 2, 3, 4, 5].map(member.starsLabel), ['素材', 'まずまず', '有望', '逸材', '大物']);
});

test('噂：上に1つが20%、下に1つが20%、1〜5は超えない', () => {
  const rows = crowd.map((c) => ({ real: starsOf(mean(KEYS.map((k) => c.abilities[k]))), rumor: c.stars }));
  assert.ok(rows.every((r) => r.rumor >= 1 && r.rumor <= 5 && Math.abs(r.rumor - r.real) <= 1));
  const share = (list, shift) => list.filter((r) => r.rumor - r.real === shift).length / list.length;
  const middle = rows.filter((r) => r.real >= 2 && r.real <= 4);
  near(share(middle, 1), 0.2, 0.02, '上にずれた割合');
  near(share(middle, -1), 0.2, 0.02, '下にずれた割合');
  const lowest = rows.filter((r) => r.real === 1);
  const highest = rows.filter((r) => r.real === 5);
  assert.ok(lowest.length > 100 && highest.length > 100);
  near(share(lowest, 1), 0.2, 0.06, '★1 が上にずれた割合');
  near(share(highest, -1), 0.2, 0.06, '★5 が下にずれた割合');
});

// 端に当たらない候補なら、足した分だけがちょうど違う（抽選は動かない）
function assertShifted(over, bonus) {
  for (let seed = 1; seed <= 50; seed += 1) {
    const base = candidates({ seed });
    const got = candidates({ seed, ...over });
    got.forEach((c, i) => {
      assert.equal(c.specialty, base[i].specialty);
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

test('1年目に残っている部員：2〜4年生が3人ずつの9人。学年が1つ上がるごとに +8.5', () => {
  const list = veterans(1);
  assert.deepEqual(list.map((m) => m.grade), [4, 4, 4, 3, 3, 3, 2, 2, 2]);
  assert.deepEqual(list.map((m) => m.id), list.map((m) => m.id).sort());
  const all = [];
  for (let seed = 1; seed <= 1200; seed += 1) all.push(...veterans(seed));
  for (const grade of [2, 3, 4]) {
    const plain = all.filter((m) => m.grade === grade).flatMap((m) => KEYS.filter((k) => k !== m.specialty).map((k) => m.abilities[k]));
    near(mean(plain), 24 + 8.5 * (grade - 1), 0.3, `${grade}年生の平均`);
    near(sd(plain), Math.sqrt(5 ** 2 + 4 ** 2), 0.2, `${grade}年生の標準偏差`);
  }
  near(mean(all.map((m) => m.abilities[m.specialty] - 8.5 * (m.grade - 1))), 36, 0.3, '得意の +12');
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

test('いまいる部員の名前で候補の名前が変わっても、能力・得意・噂は変わらない', () => {
  const free = candidates({ seed: 9 });
  const clash = candidates({ seed: 9, members: free.map((c) => ({ name: c.name })) });
  assert.notDeepEqual(clash.map((c) => c.name), free.map((c) => c.name));
  const rest = (c) => ({ ...c, name: '' });
  assert.deepEqual(clash.map(rest), free.map(rest));
});

test('入部：候補だけの項目（番号・噂）が消え、渡した候補は変わらない', () => {
  const [c] = candidates();
  const before = structuredClone(c);
  const m = structuredClone(member.join(c));
  assert.deepEqual(c, before);
  const { index, stars, ...rest } = before;
  assert.deepEqual(m, rest);
  assert.deepEqual(Object.keys(m), Object.keys(veterans(1)[0]));
});
