'use strict';
// 部員と勧誘を、企画書の文から確かめる（持ち主：qa。T-101 の検証で足し、T-604・T-605 の検証で型に、T-610 の検証で素質と段に書き直した）。
//
// 期待値は docs/game-design.md の3節（部員と勧誘、型・素質・段と見立ての表）・4節（能力）・7節（名門度）・8節（接待）から
// 写した数と、その数から手で計算した分布。型・素質・見立ての key は docs/api.md 11.1節。config.js の値は期待値に使わない。
//
// 分布の計算（名門度0・通常）：
//   能力＝ 24 ＋ 型の分（型の能力だけ）＋ 段の分 ＋ 候補ごとの差（標準偏差2）＋ 能力ごとのぶれ（標準偏差3）。
//   型で足す数の5能力の平均は、能力1つの型が 28÷5＝5.6、2つの型が 32÷5＝6.4。型は各 20% なので、平均 5.92・分散 0.1536。
//   段の分は 高い +9・ふつう 0・低い −8 が2人ずつなので、1人で見ると 平均 1/3・分散 48.222。
//   総合＝平均 24＋5.92＋0.333＝30.25、分散 4＋9÷5＋0.1536＋48.222＝54.18（標準偏差 7.36）。
//   同じ年の2人は、段を「2人ずつの6枚から戻さずに引く」ので、総合の相関は −(48.222÷5)÷54.18＝−0.178。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');

const Dopa = loadEngineFast();
const { member, names } = Dopa;
const [NORMAL, EASY] = Dopa.config.modes;
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve']; // 企画書4節の表の順
// 企画書3節の型の表、素質の表（練習の伸び）、段と見立ての表（key は docs/api.md 11.1節）
const TYPES = {
  sprint: { high: ['speed'], bonus: 28 },
  distance: { high: ['speed', 'stamina'], bonus: 16 },
  marathon: { high: ['stamina'], bonus: 28 },
  mountain: { high: ['mountain'], bonus: 28 },
  rough: { high: ['rough', 'nerve'], bonus: 16 },
};
const GROWTH = { genius: 1.25, early: 0.7, normal: 1, late: 1.8, lazy: 0.4 };
const TIER_INITIAL = { high: 9, mid: 0, low: -8 };
const READS = {
  finished: { tier: 'high', share: 0.6, paces: { early: 0.9, genius: 0.1 } },
  promising: { tier: 'high', share: 0.4, paces: { early: 0.7, genius: 0.3 } },
  steady: { tier: 'mid', share: 1, paces: { normal: 1 } },
  upside: { tier: 'low', share: 0.6, paces: { late: 0.45, normal: 0.4, lazy: 0.15 } },
  gamble: { tier: 'low', share: 0.4, paces: { late: 0.5, lazy: 0.5 } },
};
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
const tierOf = (m) => READS[m.read].tier;
const initialOf = (m) => TIER_INITIAL[tierOf(m)];

const candidates = (over) => structuredClone(member.createCandidates({ seed: 1, year: 1, mode: NORMAL, prestige: 0, members: [], ...over }));
const veterans = (seed) => structuredClone(member.createVeterans(seed));

// 6,000人の候補（実装のテストと違うシード）
const SEEDS = Array.from({ length: 1000 }, (_, i) => 500000 + i * 7);
const lists = SEEDS.map((seed) => candidates({ seed }));
const crowd = lists.flat();

test('qa 3節：候補は6人の1年生。段は毎年2人ずつで、並びは混ざる。能力は5つで 1〜100。型は各20%、段と型は別々', () => {
  const seats = Array.from({ length: 6 }, () => new Set());
  for (const list of lists) {
    assert.equal(list.length, 6);
    assert.deepEqual(list.map(tierOf).sort(), ['high', 'high', 'low', 'low', 'mid', 'mid']);
    list.forEach((c, i) => {
      seats[i].add(tierOf(c));
      assert.equal(c.grade, 1);
      assert.ok(Object.hasOwn(TYPES, c.type), c.type);
      assert.ok(Object.hasOwn(GROWTH, c.pace), c.pace);
      assert.ok(Object.hasOwn(READS, c.read), c.read);
      assert.ok(c.pace in READS[c.read].paces, `${c.read} に ${c.pace} はない`);
      assert.deepEqual(Object.keys(c.abilities).sort(), [...KEYS].sort());
      for (const k of KEYS) assert.ok(c.abilities[k] >= 1 && c.abilities[k] <= 100);
      assert.ok(!('specialty' in c) && !('stars' in c), '古い項目は state に持たない');
    });
  }
  for (const [i, set] of seats.entries()) assert.equal(set.size, 3, `${i}番の位置に出る段：${[...set]}`);
  for (const type of Object.keys(TYPES)) near(crowd.filter((c) => c.type === type).length / crowd.length, 0.2, 0.02, `型 ${type}`);
  for (const type of Object.keys(TYPES)) {
    for (const tier of Object.keys(TIER_INITIAL)) near(crowd.filter((c) => c.type === type && tierOf(c) === tier).length / crowd.length, 0.2 / 3, 0.012, `${type}×${tier}`);
  }
});

// T-610 の2：2万人で、見立ての割合と、見立てごとの素質の割合が表の ±1.5pt 以内
test('qa 3節：2万人で、段の中の見立ての割合と、見立てごとの素質の割合が表のとおり（±1.5pt）。表にない素質は0人', () => {
  const many = Array.from({ length: 3334 }, (_, i) => candidates({ seed: 700000 + i * 11 })).flat();
  assert.ok(many.length >= 20000);
  for (const [read, { tier, share, paces }] of Object.entries(READS)) {
    const inTier = many.filter((c) => tierOf(c) === tier);
    const of = many.filter((c) => c.read === read);
    near(of.length / inTier.length, share, 0.015, `${read} の段の中の割合`);
    for (const pace of Object.keys(GROWTH)) {
      const hit = of.filter((c) => c.pace === pace).length;
      if (pace in paces) near(hit / of.length, paces[pace], 0.015, `${read} の ${pace}`);
      else assert.equal(hit, 0, `${read} に ${pace}`);
    }
  }
});

test('qa 3節：能力は 24 前後（標準偏差3）＋候補ごとの差（2）＋型の分＋段の初期値。段ごと・型ごとの平均と、総合の散り', () => {
  for (const [tier, initial] of Object.entries(TIER_INITIAL)) {
    const of = crowd.filter((c) => tierOf(c) === tier);
    const plain = of.flatMap((c) => rest(c).map((k) => c.abilities[k]));
    near(avg(plain), 24 + initial, 0.3, `${tier}：型でない能力の平均`);
    near(sd(plain), PLAIN_SD, 0.15, `${tier}：型でない能力の標準偏差`);
  }
  // 段の差は +9・0・−8（±0.3。T-610 の3）
  const mean = (tier) => avg(crowd.filter((c) => tierOf(c) === tier).flatMap((c) => rest(c).map((k) => c.abilities[k])));
  near(mean('high') - mean('mid'), 9, 0.3, '高い − ふつう');
  near(mean('low') - mean('mid'), -8, 0.3, '低い − ふつう');
  // 型ごと：5つの能力のそれぞれの平均（段の初期値を引いて比べる）
  for (const [type, { high: up, bonus }] of Object.entries(TYPES)) {
    const of = crowd.filter((c) => c.type === type);
    for (const k of KEYS) near(avg(of.map((c) => c.abilities[k] - initialOf(c))), 24 + (up.includes(k) ? bonus : 0), 0.4, `${type} の ${k}`);
    for (const k of up) near(sd(of.map((c) => c.abilities[k] - initialOf(c))), PLAIN_SD, 0.3, `${type} の ${k} の標準偏差`);
  }
  near(avg(crowd.map(total)), 30.25, 0.3, '総合の平均');
  near(sd(crowd.map(total)), Math.sqrt(54.18), 0.2, '総合の標準偏差');
  // 候補ごとの差は5能力で共通：同じ候補の2つの能力の相関は 4÷13（段の初期値は引いて見る）
  const pairs = crowd.map((c) => rest(c).slice(0, 2).map((k) => c.abilities[k] - initialOf(c)));
  near(corr(pairs.map((p) => p[0]), pairs.map((p) => p[1])), 4 / 13, 0.05, '同じ候補の能力どうしの相関');
});

test('qa 3節：候補ごとの差・型・見立て・素質は、年の間では別々。同じ年は、段が2人ずつのぶんだけ逆向き', () => {
  near(corr(lists.map((l) => total(l[0])), lists.map((l) => total(l[1]))), -0.178, 0.1, '同じ年の1番と2番');
  const next = SEEDS.map((seed) => candidates({ seed, year: 2 }));
  near(corr(lists.map((l) => total(l[0])), next.map((l) => total(l[0]))), 0, 0.1, '1年目と2年目の1番');
  // 別々に決まるときに、2人が同じになる割合。型は 20%。段は、同じ年なら 1/5、違う年なら 1/3
  near(avg(lists.map((l) => Number(l[0].type === l[1].type))), 0.2, 0.05, '同じ年の1番と2番の型が同じ');
  near(avg(lists.map((l, i) => Number(l[0].type === next[i][0].type))), 0.2, 0.05, '1年目と2年目の1番の型が同じ');
  near(avg(lists.map((l) => Number(tierOf(l[0]) === tierOf(l[1])))), 0.2, 0.05, '同じ年の1番と2番の段が同じ');
  near(avg(lists.map((l, i) => Number(tierOf(l[0]) === tierOf(next[i][0])))), 1 / 3, 0.05, '1年目と2年目の1番の段が同じ');
  // 素質の割合（全体）：天才 (0.2×0.1＋0.133×0.3)、早熟、凡才、晩成、サボり癖
  const overall = Object.fromEntries(Object.keys(GROWTH).map((p) => [p, Object.values(READS).reduce((a, r) => a + (r.share / 3) * (r.paces[p] || 0), 0)]));
  const same = Object.values(overall).reduce((a, p) => a + p * p, 0);
  near(avg(lists.map((l, i) => Number(l[0].pace === next[i][0].pace))), same, 0.05, '1年目と2年目の1番の素質が同じ');
});

test('qa 7節・8節：名門度 ÷ 100 × 8 と、接待の +6 は、候補の各能力だけに足される。型・見立て・素質は同じ', () => {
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
        assert.deepEqual([c.type, c.read, c.pace, c.name], [b.type, b.read, b.pace, b.name]);
        for (const k of KEYS) if (b.abilities[k] > 1) near(c.abilities[k] - b.abilities[k], bonus, 1e-9, `+${bonus} ${k}`);
      });
    }
  }
});

test('qa 3節：1年目に残っている部員は2〜4年生の9人。段は3分の1ずつ、見立てと素質は表の確率、学年が1つ上がるごとに +8 × 素質の倍率', () => {
  const all = [];
  for (let seed = 900000; seed < 905000; seed += 1) {
    const list = veterans(seed);
    assert.deepEqual(list.map((m) => m.grade).sort(), [2, 2, 2, 3, 3, 3, 4, 4, 4]);
    all.push(...list);
  }
  for (const m of all) assert.ok(Object.hasOwn(TYPES, m.type) && Object.hasOwn(GROWTH, m.pace) && m.pace in READS[m.read].paces, `${m.type} ${m.read} ${m.pace}`);
  for (const tier of Object.keys(TIER_INITIAL)) near(all.filter((m) => tierOf(m) === tier).length / all.length, 1 / 3, 0.01, `1年目の部員の段 ${tier}`);
  for (const [read, { tier, share, paces }] of Object.entries(READS)) {
    const of = all.filter((m) => m.read === read);
    near(of.length / all.filter((m) => tierOf(m) === tier).length, share, 0.015, `1年目の部員の見立て ${read}`);
    for (const [pace, p] of Object.entries(paces)) near(of.filter((m) => m.pace === pace).length / of.length, p, 0.02, `${read} の ${pace}`);
  }
  let seen = 0;
  for (const grade of [2, 3, 4]) {
    for (const [tier, initial] of Object.entries(TIER_INITIAL)) {
      for (const [pace, growth] of Object.entries(GROWTH)) {
        const of = all.filter((m) => m.grade === grade && tierOf(m) === tier && m.pace === pace);
        if (!of.length) continue;
        const plus = initial + 8 * (grade - 1) * growth;
        // 許す幅は、平均の標準誤差の4倍（1人の値の散りは、約2.6と約3.7）
        const tol = (spread) => (4 * spread) / Math.sqrt(of.length);
        near(avg(of.flatMap((m) => rest(m).map((k) => m.abilities[k]))), 24 + plus, tol(2.6), `${grade}年生・${tier}・${pace} の型でない能力の平均（${of.length}人）`);
        near(avg(of.flatMap((m) => high(m).map((k) => m.abilities[k] - TYPES[m.type].bonus))), 24 + plus, tol(3.7), `${grade}年生・${tier}・${pace} の型の能力（足す数を引く）`);
        seen += 1;
      }
    }
  }
  assert.equal(seen, 3 * 6, '段と素質の組は6通り × 3学年'); // 高い×(天才・早熟)、ふつう×凡才、低い×(晩成・凡才・サボり癖)
  // ぶれ：学年 × 素質ごと。段の初期値と学年の伸びを引いた残りは、新入生と同じ（能力ごとのぶれ3と、候補ごとの差2）
  for (const grade of [2, 3, 4]) {
    for (const [pace, growth] of Object.entries(GROWTH)) {
      const of = all.filter((m) => m.grade === grade && m.pace === pace);
      assert.ok(of.length > 500, `${grade}年生・${pace} が ${of.length} 人`);
      near(sd(of.flatMap((m) => rest(m).map((k) => m.abilities[k] - initialOf(m) - 8 * (grade - 1) * growth))), PLAIN_SD, 0.2, `${grade}年生・${pace} の型でない能力の標準偏差`);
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
      for (const k of KEYS) {
        if (!(m.type === 'marathon' && k === 'stamina')) near(other[i].abilities[k] - m.abilities[k], 0, 1e-9, `${seed} ${m.type} ${k}`);
        // 足した先が100を超えるぶんは、頭打ち（4節）。ちょうど100になる
        else if (m.abilities[k] + 5 <= 100) near(other[i].abilities[k] - m.abilities[k], 5, 1e-9, `${seed} ${m.type} ${k}`);
        else assert.equal(other[i].abilities[k], 100, `${seed} ${m.type} ${k}`);
      }
      if (m.type === 'marathon' && m.abilities.stamina + 5 <= 100) moved += 1;
    });
  }
  assert.ok(moved > 500);
});

test('qa api.md 11.1節：見立てと素質は別の流れから引く。段の初期値と素質の確率を替えても、型と、能力のほかの部分は動かない', () => {
  const E = loadEngineFast();
  for (const tier of E.config.member.tiers) {
    tier.initial = 0;
    for (const read of tier.reads) read.paces = [{ key: 'lazy', prob: 1 }]; // 全員がサボり癖
  }
  for (let seed = 1; seed <= 300; seed += 1) {
    const base = candidates({ seed });
    E.member.createCandidates({ seed, year: 1, mode: E.config.modes[0], prestige: 0, members: [] }).forEach((c, i) => {
      assert.deepEqual([c.pace, c.read, c.type, c.name], ['lazy', base[i].read, base[i].type, base[i].name]);
      for (const k of KEYS) near(c.abilities[k], base[i].abilities[k] - initialOf(base[i]), 1e-9, `${seed} ${k}`);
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
    // 名前の重なりを避けて引き直しても、能力・型・見立て・素質は動かない
    const clash = candidates({ seed, year: 2, members: [...members, ...want] });
    assert.notDeepEqual(clash.map((c) => c.name), want.map((c) => c.name));
    const bare = (list) => list.map(({ name, ...rest }) => rest);
    assert.deepEqual(bare(clash), bare(want));
  }
});
