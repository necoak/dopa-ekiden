'use strict';
// 部員と勧誘を、企画書の文から確かめる（持ち主：qa。T-101 の検証で足し、T-604・T-605 の検証で型と伸び方に書き直した）。
//
// 期待値は docs/game-design.md の3節（部員と勧誘、型の表、伸び方の表）・4節（能力）・7節（名門度）・8節（接待）から
// 写した数と、その数から手で計算した分布。型と伸び方の key は docs/api.md 11.1節。config.js の値は期待値に使わない。
//
// 分布の計算（名門度0・通常）：
//   能力＝ 24 ＋ 型の分（型の能力だけ）＋ 伸び方の初期値 ＋ 候補ごとの差（標準偏差2）＋ 能力ごとのぶれ（標準偏差3）。
//   型で足す数の5能力の平均は、能力1つの型が 28÷5＝5.6、2つの型が 32÷5＝6.4。型は各 20% なので、平均 5.92・分散 0.1536。
//   伸び方の初期値は 早熟 +9（25%）・ふつう 0（50%）・晩成 −8（25%）なので、平均 0.25・分散 36.1875。
//   総合＝平均 24＋5.92＋0.25＝30.17、分散 4＋9÷5＋0.1536＋36.1875＝42.14（標準偏差 6.49）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

const Dopa = loadEngineFast();
const { member, names } = Dopa;
const [NORMAL, EASY] = Dopa.config.modes;
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve']; // 企画書4節の表の順
// 企画書3節の型の表と伸び方の表（key は docs/api.md 11.1節）
const TYPES = {
  sprint: { high: ['speed'], bonus: 28 },
  distance: { high: ['speed', 'stamina'], bonus: 16 },
  marathon: { high: ['stamina'], bonus: 28 },
  mountain: { high: ['mountain'], bonus: 28 },
  rough: { high: ['rough', 'nerve'], bonus: 16 },
};
const PACES = { early: { share: 0.25, initial: 9, growth: 0.75 }, normal: { share: 0.5, initial: 0, growth: 1 }, late: { share: 0.25, initial: -8, growth: 1.35 } };
const PLAIN_SD = Math.sqrt(9 + 4); // 能力ごとのぶれ3と、候補ごとの差2

const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => {
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};
const corr = (xs, ys) => {
  const mx = avg(xs);
  const my = avg(ys);
  return avg(xs.map((x, i) => (x - mx) * (ys[i] - my))) / (sd(xs) * sd(ys));
};
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}：${got.toFixed(4)}（企画書からの値 ${want} ± ${tol}）`);
const total = (m) => avg(KEYS.map((k) => m.abilities[k]));
const high = (m) => TYPES[m.type].high;
const rest = (m) => KEYS.filter((k) => !high(m).includes(k));

const candidates = (over) => structuredClone(member.createCandidates({ seed: 1, year: 1, mode: NORMAL, prestige: 0, members: [], ...over }));
const veterans = (seed) => structuredClone(member.createVeterans(seed));

// 6,000人の候補（実装のテストと違うシード）
const SEEDS = Array.from({ length: 1000 }, (_, i) => 500000 + i * 7);
const lists = SEEDS.map((seed) => candidates({ seed }));
const crowd = lists.flat();

test('qa 3節：候補は6人の1年生。型と伸び方は1つずつ、能力は5つで 1〜100。型は各20%、伸び方は 25・50・25%', () => {
  for (const list of lists) {
    assert.equal(list.length, 6);
    for (const c of list) {
      assert.equal(c.grade, 1);
      assert.ok(Object.hasOwn(TYPES, c.type), c.type);
      assert.ok(Object.hasOwn(PACES, c.pace), c.pace);
      assert.deepEqual(Object.keys(c.abilities).sort(), [...KEYS].sort());
      for (const k of KEYS) assert.ok(c.abilities[k] >= 1 && c.abilities[k] <= 100);
      assert.ok(!('specialty' in c) && !('stars' in c), '古い項目は state に持たない');
    }
  }
  for (const type of Object.keys(TYPES)) near(crowd.filter((c) => c.type === type).length / crowd.length, 0.2, 0.02, `型 ${type}`);
  for (const [pace, { share }] of Object.entries(PACES)) near(crowd.filter((c) => c.pace === pace).length / crowd.length, share, 0.02, `伸び方 ${pace}`);
  // 型と伸び方は別々に決まる
  for (const type of Object.keys(TYPES)) {
    for (const [pace, { share }] of Object.entries(PACES)) near(crowd.filter((c) => c.type === type && c.pace === pace).length / crowd.length, 0.2 * share, 0.012, `${type}×${pace}`);
  }
});

test('qa 3節：能力は 24 前後（標準偏差3）＋候補ごとの差（2）＋型の分＋伸び方の初期値。型ごと・伸び方ごとの平均と、総合の散り', () => {
  for (const [pace, { initial }] of Object.entries(PACES)) {
    const of = crowd.filter((c) => c.pace === pace);
    const plain = of.flatMap((c) => rest(c).map((k) => c.abilities[k]));
    near(avg(plain), 24 + initial, 0.3, `${pace}：型でない能力の平均`);
    near(sd(plain), PLAIN_SD, 0.15, `${pace}：型でない能力の標準偏差`);
  }
  // 型ごと：5つの能力のそれぞれの平均（伸び方の初期値を引いて比べる）
  for (const [type, { high: up, bonus }] of Object.entries(TYPES)) {
    const of = crowd.filter((c) => c.type === type);
    for (const k of KEYS) near(avg(of.map((c) => c.abilities[k] - PACES[c.pace].initial)), 24 + (up.includes(k) ? bonus : 0), 0.4, `${type} の ${k}`);
    for (const k of up) near(sd(of.map((c) => c.abilities[k] - PACES[c.pace].initial)), PLAIN_SD, 0.3, `${type} の ${k} の標準偏差`);
  }
  near(avg(crowd.map(total)), 30.17, 0.3, '総合の平均');
  near(sd(crowd.map(total)), Math.sqrt(42.14), 0.2, '総合の標準偏差');
  // 候補ごとの差は5能力で共通：同じ候補の2つの能力の相関は 4÷13（伸び方の初期値は引いて見る）
  const pairs = crowd.map((c) => rest(c).slice(0, 2).map((k) => c.abilities[k] - PACES[c.pace].initial));
  near(corr(pairs.map((p) => p[0]), pairs.map((p) => p[1])), 4 / 13, 0.05, '同じ候補の能力どうしの相関');
});

test('qa 3節：候補ごとの差・型・伸び方は、候補の間でも年の間でも別々（相関がない）', () => {
  near(corr(lists.map((l) => total(l[0])), lists.map((l) => total(l[1]))), 0, 0.1, '同じ年の1番と2番');
  const next = SEEDS.map((seed) => candidates({ seed, year: 2 }));
  near(corr(lists.map((l) => total(l[0])), next.map((l) => total(l[0]))), 0, 0.1, '1年目と2年目の1番');
  for (const [label, key] of [['型', 'type'], ['伸び方', 'pace']]) {
    const share = key === 'type' ? 0.2 : 0.25 ** 2 * 2 + 0.5 ** 2; // 別々に決まるときに、2人が同じになる割合
    near(avg(lists.map((l) => Number(l[0][key] === l[1][key]))), share, 0.05, `同じ年の1番と2番の${label}が同じ`);
    near(avg(lists.map((l, i) => Number(l[0][key] === next[i][0][key]))), share, 0.05, `1年目と2年目の1番の${label}が同じ`);
  }
});

test('qa 7節・8節：名門度 ÷ 100 × 8 と、接待の +6 は、候補の各能力だけに足される。型と伸び方は同じ', () => {
  const cases = [
    [{ prestige: 100 }, 8],
    [{ prestige: 25 }, 2],
    [{ mode: EASY }, 6],
    [{ mode: EASY, prestige: 100 }, 14],
  ];
  for (const [over, bonus] of cases) {
    for (let seed = 1; seed <= 100; seed += 1) {
      const base = candidates({ seed });
      candidates({ seed, ...over }).forEach((c, i) => {
        const b = base[i];
        assert.deepEqual([c.type, c.pace, c.name], [b.type, b.pace, b.name]);
        for (const k of KEYS) if (b.abilities[k] > 1) near(c.abilities[k] - b.abilities[k], bonus, 1e-9, `+${bonus} ${k}`);
      });
    }
  }
});

test('qa 3節：1年目に残っている部員は2〜4年生の9人。新入生と同じ作り方に、学年が1つ上がるごとに +8 × 伸び方の倍率', () => {
  const all = [];
  for (let seed = 900000; seed < 905000; seed += 1) {
    const list = veterans(seed);
    assert.deepEqual(list.map((m) => m.grade).sort(), [2, 2, 2, 3, 3, 3, 4, 4, 4]);
    all.push(...list);
  }
  for (const m of all) assert.ok(Object.hasOwn(TYPES, m.type) && Object.hasOwn(PACES, m.pace), `${m.type} ${m.pace}`);
  for (const [pace, { share }] of Object.entries(PACES)) near(all.filter((m) => m.pace === pace).length / all.length, share, 0.01, `1年目の部員の伸び方 ${pace}`);
  for (const grade of [2, 3, 4]) {
    for (const [pace, { initial, growth }] of Object.entries(PACES)) {
      const plus = initial + 8 * (grade - 1) * growth;
      const of = all.filter((m) => m.grade === grade && m.pace === pace);
      const plain = of.flatMap((m) => rest(m).map((k) => m.abilities[k]));
      near(avg(plain), 24 + plus, 0.25, `${grade}年生・${pace} の型でない能力の平均`);
      near(sd(plain), PLAIN_SD, 0.2, `${grade}年生・${pace} の標準偏差`);
      near(avg(of.flatMap((m) => high(m).map((k) => m.abilities[k] - TYPES[m.type].bonus))), 24 + plus, 0.3, `${grade}年生・${pace} の型の能力（足す数を引く）`);
    }
  }
});

test('qa T-604 の7：型で足す数は型ごと。1つの型の数だけを替えると、その型の能力だけが動く', () => {
  const E = loadEngineFast();
  E.config.member.types.find((t) => t.key === 'marathon').bonus += 5;
  let moved = 0;
  for (let seed = 1; seed <= 300; seed += 1) {
    const options = { seed, year: 1, prestige: 0, members: [] };
    const base = [...veterans(seed), ...candidates({ seed })];
    const other = [...E.member.createVeterans(seed), ...E.member.createCandidates({ ...options, mode: E.config.modes[0] })];
    base.forEach((m, i) => {
      for (const k of KEYS) near(other[i].abilities[k] - m.abilities[k], m.type === 'marathon' && k === 'stamina' ? 5 : 0, 1e-9, `${seed} ${m.type} ${k}`);
      if (m.type === 'marathon') moved += 1;
    });
  }
  assert.ok(moved > 500);
});

test('qa api.md 11.1節：伸び方は別の流れから引く。伸び方の確率と初期値を替えても、型と、能力のほかの部分は動かない', () => {
  const E = loadEngineFast();
  E.config.member.paces.forEach((p, i) => {
    p.prob = i === 2 ? 1 : 0; // 全員が晩成
    p.initial = 0;
  });
  for (let seed = 1; seed <= 300; seed += 1) {
    const base = candidates({ seed });
    E.member.createCandidates({ seed, year: 1, mode: E.config.modes[0], prestige: 0, members: [] }).forEach((c, i) => {
      assert.deepEqual([c.pace, c.type, c.name], ['late', base[i].type, base[i].name]);
      for (const k of KEYS) near(c.abilities[k], base[i].abilities[k] - PACES[base[i].pace].initial, 1e-9, `${seed} ${k}`);
    });
  }
});

// ★は企画書からなくなった。画面が使わなくなるまでの別名（docs/api.md 11.1節「乗り換えのあいだだけ」）で、T-621 で消す
test('qa 古い項目の別名の★：総合から決め（ずれなし）、境は改造の前の表のまま 20・24・28・32', () => {
  const LABELS = ['素材', 'まずまず', '有望', '逸材', '大物'];
  const starsByTable = (total) => (total < 20 ? 1 : total < 24 ? 2 : total < 28 ? 3 : total < 32 ? 4 : 5);
  for (let tenth = 10; tenth <= 1000; tenth += 1) {
    const t = tenth / 10;
    assert.equal(member.starsOf(t), starsByTable(Math.floor(t)), `総合 ${t}`);
  }
  for (let s = 1; s <= 5; s += 1) assert.equal(member.starsLabel(s), LABELS[s - 1]);
});

test('qa 4節：能力は 1〜100（ぶれと底上げを大げさにした写しでも、はみ出さない）', () => {
  for (const meanValue of [-500, 500]) {
    const D = loadEngineFast();
    D.config.member.rookie.mean = meanValue;
    const list = [...D.member.createVeterans(3), ...D.member.createCandidates({ seed: 3, year: 1, mode: D.config.modes[1], prestige: 100, members: [] })];
    for (const m of list) for (const k of KEYS) assert.equal(m.abilities[k], meanValue < 0 ? 1 : 100);
  }
});

test('qa 3節・完了条件6：4年分（勧誘する3人を変える）で、同じ姓名の部員がいない。姓は3文字まで・名は3文字まで', () => {
  for (let seed = 1; seed <= 1000; seed += 1) {
    let members = veterans(seed);
    for (let year = 1; year <= 4; year += 1) {
      if (year > 1) members = members.filter((m) => m.grade < 4).map((m) => ({ ...m, grade: m.grade + 1 }));
      const list = candidates({ seed, year, members });
      const everyone = [...members, ...list].map((m) => m.name);
      assert.equal(new Set(everyone).size, everyone.length, `seed ${seed} year ${year} ${everyone}`);
      for (const n of everyone) {
        const parts = n.split(' ');
        assert.equal(parts.length, 2, n);
        assert.ok(Array.from(parts[0]).length <= 3 && Array.from(parts[1]).length <= 3, n);
        assert.ok(names.surnames.includes(parts[0]) && names.givenNames.includes(parts[1]), n);
      }
      const start = (seed + year) % 4; // 選び方をばらす
      members = [...members, ...list.slice(start, start + 3).map((c) => structuredClone(member.join(c)))];
      assert.equal(members.length, 12);
      assert.equal(new Set(members.map((m) => m.id)).size, 12);
    }
  }
});

test('qa 乱数の約束：候補は seed・年・名門度・モードといまいる部員の姓だけで決まる。部員の能力や並びでは変わらない', () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const members = veterans(seed);
    const want = candidates({ seed, year: 2, members });
    const changed = members
      .slice()
      .reverse()
      .map((m) => ({ ...m, abilities: Object.fromEntries(KEYS.map((k) => [k, 99])), rest: 1, grade: 2 }));
    assert.deepEqual(candidates({ seed, year: 2, members: changed }), want);
    // 名前の重なりを避けて引き直しても、能力・型・伸び方は動かない
    const clash = candidates({ seed, year: 2, members: [...members, ...want] });
    assert.notDeepEqual(clash.map((c) => c.name), want.map((c) => c.name));
    const bare = (list) => list.map(({ name, ...rest }) => rest);
    assert.deepEqual(bare(clash), bare(want));
  }
});
