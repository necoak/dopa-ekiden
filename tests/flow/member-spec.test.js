'use strict';
// 部員と勧誘を、企画書の文から確かめる（持ち主：qa。T-101 の検証で足した）。
//
// 期待値は docs/game-design.md の3節（部員と勧誘、★の表）・4節（能力）・7節（名門度）・8節（接待）から写した数と、
// その数から手で計算した分布。config.js の値は期待値に使わない。
//
// 分布の計算（名門度0・通常）：総合＝5能力の平均＝ 24 ＋ 12÷5（得意）＋ 候補ごとの差（標準偏差4）＋ 能力ごとのぶれ5つの平均
//（標準偏差 5÷√5）なので、平均 26.4、標準偏差 √(16＋5)＝4.583 の正規分布。★の境目 20・24・28・32 で切ると、
// 本当の★は 8.1・21.9・33.6・25.3・11.1%。噂は、上に1つ 20%・下に1つ 20%（1〜5は超えない）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

const Dopa = loadEngineFast();
const { member, names } = Dopa;
const [NORMAL, EASY] = Dopa.config.modes;
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve']; // 企画書4節の表の順

const LABELS = ['素材', 'まずまず', '有望', '逸材', '大物'];
const REAL_SHARE = [0.0813, 0.2190, 0.3359, 0.2527, 0.1110];
// 噂の分布＝本当の★の分布を、下20%・そのまま60%・上20%でずらす（端は、超える分がそのまま残る）
const RUMOR_SHARE = (() => {
  const out = [0, 0, 0, 0, 0];
  REAL_SHARE.forEach((p, i) => {
    out[Math.max(0, i - 1)] += p * 0.2;
    out[i] += p * 0.6;
    out[Math.min(4, i + 1)] += p * 0.2;
  });
  return out;
})();

const starsByTable = (total) => (total < 20 ? 1 : total < 24 ? 2 : total < 28 ? 3 : total < 32 ? 4 : 5);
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

const candidates = (over) => structuredClone(member.createCandidates({ seed: 1, year: 1, mode: NORMAL, prestige: 0, members: [], ...over }));
const veterans = (seed) => structuredClone(member.createVeterans(seed));

// 6,000人の候補（実装のテストと違うシード）
const SEEDS = Array.from({ length: 1000 }, (_, i) => 500000 + i * 7);
const lists = SEEDS.map((seed) => candidates({ seed }));
const crowd = lists.flat();

test('qa 3節：候補は6人の1年生。得意は1つ、能力は5つで 1〜100', () => {
  for (const list of lists) {
    assert.equal(list.length, 6);
    for (const c of list) {
      assert.equal(c.grade, 1);
      assert.ok(KEYS.includes(c.specialty), c.specialty);
      assert.deepEqual(Object.keys(c.abilities).sort(), [...KEYS].sort());
      for (const k of KEYS) assert.ok(c.abilities[k] >= 1 && c.abilities[k] <= 100);
    }
  }
  for (const k of KEYS) near(crowd.filter((c) => c.specialty === k).length / crowd.length, 0.2, 0.02, `得意 ${k}`);
});

test('qa 3節：能力は 24 前後（標準偏差5）＋候補ごとの差（4）＋得意 +12。総合は 26.4 ± 4.58 に散る', () => {
  const plain = crowd.flatMap((c) => KEYS.filter((k) => k !== c.specialty).map((k) => c.abilities[k]));
  near(avg(plain), 24, 0.25, '得意でない能力の平均');
  near(sd(plain), Math.sqrt(41), 0.15, '得意でない能力の標準偏差');
  near(avg(crowd.map((c) => c.abilities[c.specialty])), 36, 0.3, '得意の能力の平均');
  near(sd(crowd.map((c) => c.abilities[c.specialty])), Math.sqrt(41), 0.2, '得意の能力の標準偏差');
  near(avg(crowd.map(total)), 26.4, 0.2, '総合の平均');
  near(sd(crowd.map(total)), Math.sqrt(21), 0.15, '総合の標準偏差');
  // 候補ごとの差は5能力で共通：同じ候補の2つの能力の相関は 16÷41
  const pairs = crowd.map((c) => KEYS.filter((k) => k !== c.specialty).slice(0, 2).map((k) => c.abilities[k]));
  near(corr(pairs.map((p) => p[0]), pairs.map((p) => p[1])), 16 / 41, 0.04, '同じ候補の能力どうしの相関');
});

test('qa 3節：候補ごとの差は、候補の間でも年の間でも別々（相関がない）', () => {
  near(corr(lists.map((l) => total(l[0])), lists.map((l) => total(l[1]))), 0, 0.1, '同じ年の1番と2番');
  const next = SEEDS.map((seed) => candidates({ seed, year: 2 }));
  near(corr(lists.map((l) => total(l[0])), next.map((l) => total(l[0]))), 0, 0.1, '1年目と2年目の1番');
  near(corr(lists.map((l) => l[0].stars - starsByTable(total(l[0]))), lists.map((l) => l[1].stars - starsByTable(total(l[1])))), 0, 0.1, '噂のずれ');
});

test('qa 3節の★の表：本当の★の分布は 8・22・34・25・11%。噂は上下に1つ 20% ずつで、端は超えない', () => {
  const real = crowd.map((c) => starsByTable(total(c)));
  REAL_SHARE.forEach((p, i) => near(real.filter((s) => s === i + 1).length / crowd.length, p, 0.015, `本当の★${i + 1}`));
  RUMOR_SHARE.forEach((p, i) => near(crowd.filter((c) => c.stars === i + 1).length / crowd.length, p, 0.015, `噂の★${i + 1}`));
  // 本当の★ごとに、ずれの割合を見る。★1は下へ、★5は上へ行けず、そのまま残る（ずれを反対へ回さない）
  for (let s = 1; s <= 5; s += 1) {
    const rows = crowd.filter((c) => starsByTable(total(c)) === s);
    const share = (shift) => rows.filter((c) => c.stars - s === shift).length / rows.length;
    const tol = 4 * Math.sqrt((0.2 * 0.8) / rows.length);
    near(share(1), s === 5 ? 0 : 0.2, s === 5 ? 0 : tol, `★${s} が上にずれた割合`);
    near(share(-1), s === 1 ? 0 : 0.2, s === 1 ? 0 : tol, `★${s} が下にずれた割合`);
    near(share(0), s === 1 || s === 5 ? 0.8 : 0.6, 4 * Math.sqrt(0.24 / rows.length), `★${s} がずれない割合`);
  }
  for (let s = 1; s <= 5; s += 1) {
    assert.equal(member.starsLabel(s), LABELS[s - 1]);
  }
});

test('qa 3節の★の表の境目：20未満・20〜23・24〜27・28〜31・32以上（小数は切り捨てて読むのと同じ）', () => {
  for (let tenth = 10; tenth <= 1000; tenth += 1) {
    const t = tenth / 10;
    assert.equal(member.starsOf(t), starsByTable(Math.floor(t)), `総合 ${t}`);
  }
});

test('qa 7節・8節：名門度 ÷ 100 × 10 と、接待の +6 は、候補の各能力だけに足される。得意と噂のずれは同じ', () => {
  const cases = [
    [{ prestige: 100 }, 10],
    [{ prestige: 25 }, 2.5],
    [{ mode: EASY }, 6],
    [{ mode: EASY, prestige: 100 }, 16],
  ];
  for (const [over, bonus] of cases) {
    for (let seed = 1; seed <= 100; seed += 1) {
      const base = candidates({ seed });
      candidates({ seed, ...over }).forEach((c, i) => {
        const b = base[i];
        assert.equal(c.specialty, b.specialty);
        assert.equal(c.name, b.name);
        for (const k of KEYS) if (b.abilities[k] > 1) near(c.abilities[k] - b.abilities[k], bonus, 1e-9, `+${bonus} ${k}`);
        // 噂は、上がったあとの本当の★から、同じ向きにずれる（端は超えない）。
        // 元が★1・★5の候補は、端で止まったのか「ずれなし」なのか分からないので見ない
        const real = starsByTable(total(b));
        if (real === 1 || real === 5) return;
        assert.equal(c.stars, Math.min(5, Math.max(1, starsByTable(total(c)) + b.stars - real)));
      });
    }
  }
});

test('qa 3節：1年目に残っている部員は2〜4年生の9人。新入生と同じ作り方に、学年が1つ上がるごとに +8.5', () => {
  const all = [];
  for (let seed = 900000; seed < 901500; seed += 1) {
    const list = veterans(seed);
    assert.deepEqual(list.map((m) => m.grade).sort(), [2, 2, 2, 3, 3, 3, 4, 4, 4]);
    all.push(...list);
  }
  for (const grade of [2, 3, 4]) {
    const plus = 8.5 * (grade - 1);
    const of = all.filter((m) => m.grade === grade);
    const plain = of.flatMap((m) => KEYS.filter((k) => k !== m.specialty).map((k) => m.abilities[k]));
    near(avg(plain), 24 + plus, 0.25, `${grade}年生の得意でない能力の平均`);
    near(sd(plain), Math.sqrt(41), 0.2, `${grade}年生の標準偏差`);
    near(avg(of.map((m) => m.abilities[m.specialty])), 36 + plus, 0.3, `${grade}年生の得意の平均`);
  }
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
    // 名前の重なりを避けて引き直しても、能力・得意・噂は動かない
    const clash = candidates({ seed, year: 2, members: [...members, ...want] });
    assert.notDeepEqual(clash.map((c) => c.name), want.map((c) => c.name));
    const bare = (list) => list.map(({ name, ...rest }) => rest);
    assert.deepEqual(bare(clash), bare(want));
  }
});
