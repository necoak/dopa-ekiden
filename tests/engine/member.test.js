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
// 企画書3節の型の表（高い能力と、足す数）、段の表（初期値と、見立ての割合）、見立ての表（素質の確率、％）、素質の倍率
const TYPES = {
  sprint: { speed: 28 }, distance: { speed: 16, stamina: 16 }, marathon: { stamina: 28 }, mountain: { mountain: 28 }, rough: { rough: 16, nerve: 16 },
};
const TIERS = { high: { initial: 9, reads: { finished: 0.6, promising: 0.4 } }, mid: { initial: 0, reads: { steady: 1 } }, low: { initial: -8, reads: { upside: 0.6, gamble: 0.4 } } };
const READS = {
  finished: { early: 90, genius: 10 }, promising: { early: 70, genius: 30 }, steady: { normal: 100 }, upside: { late: 45, normal: 40, lazy: 15 }, gamble: { late: 50, lazy: 50 },
};
const TIMES = { genius: 1.25, early: 0.7, normal: 1, late: 1.8, lazy: 0.4 };
const tierOf = (m) => Object.keys(TIERS).find((t) => m.read in TIERS[t].reads);
const initialOf = (m) => TIERS[tierOf(m)].initial;
const boost = (type, key) => TYPES[type][key] || 0;
const share = (list, test) => list.filter(test).length / list.length;

// 約5千人の候補
const crowd = [];
for (let seed = 1; seed <= 850; seed += 1) crowd.push(...candidates({ seed }));

test('候補は6人で、番号・id・1年生・型・見立て・素質を持ち、★と得意は持たない。JSON にして戻しても同じ', () => {
  const list = candidates();
  assert.equal(list.length, 6);
  assert.deepEqual(list.map((c) => c.index), [0, 1, 2, 3, 4, 5]);
  assert.equal(new Set(list.map((c) => c.id)).size, 6);
  for (const c of list) {
    assert.deepEqual(Object.keys(c).sort(), ['abilities', 'delta', 'grade', 'id', 'index', 'name', 'pace', 'prizes', 'read', 'rest', 'type']);
    assert.equal(c.grade, 1);
    assert.deepEqual(Object.keys(c.abilities), KEYS);
    assert.ok(c.type in TYPES && c.read in READS && c.pace in TIMES);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(list)), list);
  assert.deepEqual(candidates(), list, '同じシードで違う候補になった');
});

test('型は5つから同じ割合で、段と関係しない', () => {
  for (const type of Object.keys(TYPES)) {
    const same = crowd.filter((c) => c.type === type);
    near(same.length / crowd.length, 0.2, 0.02, type);
    for (const tier of Object.keys(TIERS)) near(share(same, (c) => tierOf(c) === tier), 1 / 3, 0.05, `${type} の ${tier}`);
  }
});

test('候補6人は毎年、高い2・ふつう2・低い2 ちょうど（1000契約の4つの春）。並びは混ざり、どの位置にも3つの段が同じくらい出る', () => {
  const places = Array.from({ length: 6 }, () => ({ high: 0, mid: 0, low: 0 }));
  for (let seed = 1; seed <= 1000; seed += 1) {
    for (let year = 1; year <= 4; year += 1) {
      const tiers = candidates({ seed, year }).map(tierOf);
      assert.deepEqual(tiers.slice().sort(), ['high', 'high', 'low', 'low', 'mid', 'mid'], `シード${seed} ${year}年目`);
      tiers.forEach((t, i) => (places[i][t] += 1));
    }
  }
  for (const place of places) for (const t of Object.keys(TIERS)) near(place[t] / 4000, 1 / 3, 0.03, JSON.stringify(place));
});

// 候補か部員の一覧で、見立ての割合（段の中）と、見立てごとの素質の割合が表のとおりか
function assertTalents(list, tol, label) {
  for (const [tier, { reads }] of Object.entries(TIERS)) {
    const inTier = list.filter((m) => tierOf(m) === tier);
    for (const [read, rate] of Object.entries(reads)) {
      const same = inTier.filter((m) => m.read === read);
      near(same.length / inTier.length, rate, tol, `${label}：${tier} の ${read}`);
      for (const pace of Object.keys(TIMES)) {
        const got = share(same, (m) => m.pace === pace);
        if (READS[read][pace]) near(got, READS[read][pace] / 100, tol, `${label}：${read} の ${pace}`);
        else assert.equal(got, 0, `${label}：${read} に ${pace} はいない`);
      }
    }
  }
}

test('見立ての割合と、見立てごとの素質の割合が表の ±1.5pt 以内（候補3万6千人）。ありえない素質は0人', () => {
  const all = [];
  for (let seed = 1; seed <= 1500; seed += 1) for (let year = 1; year <= 4; year += 1) all.push(...member.createCandidates({ seed, year, mode: NORMAL, prestige: 0, members: [] }));
  assert.ok(all.length >= 20000);
  assertTalents(all, 0.015, '候補');
});

test('新入生の初期能力（5千人）：平均24 ＋ 型の分 ＋ 段の分（+9・0・−8 が ±0.3）。ぶれは能力ごと3・候補ごと2', () => {
  for (const type of Object.keys(TYPES)) {
    const same = crowd.filter((c) => c.type === type);
    for (const k of KEYS) near(mean(same.map((c) => c.abilities[k] - initialOf(c))), 24 + boost(type, k), 0.8, `${type} の ${k}`);
  }
  const meanOf = (tier) => mean(crowd.filter((c) => tierOf(c) === tier).flatMap((c) => KEYS.map((k) => c.abilities[k] - boost(c.type, k))));
  near(meanOf('mid'), 24, 0.3, 'ふつうの平均');
  near(meanOf('high') - meanOf('mid'), 9, 0.3, '高い');
  near(meanOf('low') - meanOf('mid'), -8, 0.3, '低い');
  const rest = (c) => KEYS.map((k) => c.abilities[k] - boost(c.type, k) - initialOf(c));
  near(sd(crowd.flatMap(rest)), Math.sqrt(3 ** 2 + 2 ** 2), 0.2, '1つの能力の標準偏差');
  // 候補ごとの差（5能力に共通）を分ける：5能力の平均の分散＝ 2² ＋ 3² ÷ 5
  near(sd(crowd.map((c) => mean(rest(c)))), Math.sqrt(2 ** 2 + 3 ** 2 / 5), 0.15, '候補の平均の標準偏差');
});

test('型と能力の抽選の流れは、段と素質を入れる前と同じ（引く数も順も。段の分を引いた能力が、前の版で出した値と一致する）', () => {
  // 改造の前（コミット ea7c1ac）のエンジンで出した、伸び方の分を引いた能力
  const before = [
    [1, 1, [
      ['樋渡 司', 'rough', 26.818833, 30.100221, 32.719522, 40.972235, 41.818866],
      ['日比野 伊吹', 'distance', 36.740993, 39.793634, 18.105517, 22.606465, 22.391981],
      ['雪村 匡平', 'distance', 45.107385, 40.115965, 20.807264, 30.333928, 29.155832],
    ]],
    [7, 3, [
      ['瀬名 龍之介', 'rough', 18.005828, 22.142661, 26.799854, 34.512893, 42.16781],
      ['氷川 多聞', 'marathon', 27.966819, 54.218979, 24.46944, 25.446615, 26.95743],
      ['真行寺 開智', 'marathon', 30.217304, 52.821986, 22.20471, 18.516962, 25.685774],
    ]],
  ];
  for (const [seed, year, rows] of before) {
    const got = candidates({ seed, year });
    rows.forEach(([name, type, ...values], i) => {
      assert.deepEqual([got[i].name, got[i].type], [name, type]);
      KEYS.forEach((k, n) => near(got[i].abilities[k] - initialOf(got[i]), values[n], 1e-5, `${name} の ${k}`));
    });
  }
  // もっと多くの人で：型 → 候補ごとの差 → 能力ごとのぶれ5つ、の順に7つ引く
  for (let seed = 1; seed <= 300; seed += 1) {
    candidates({ seed, year: 2 }).forEach((c, i) => {
      const rng = Dopa.rng.stream(seed, 'recruit', 2, i);
      assert.equal(c.type, rng.pick(Dopa.config.member.types).key);
      const person = rng.normal(0, 2);
      for (const k of KEYS) near(c.abilities[k], Math.min(100, Math.max(1, rng.normal(24, 3) + person + boost(c.type, k) + initialOf(c))), 1e-9, k);
    });
  }
});

test('素質の割合を替えても、段・見立て・型・能力・名前は動かない。見立ての割合を替えても、段は動かない', () => {
  const people = (D) => Array.from({ length: 80 }, (_, seed) => D.member.createCandidates({ seed, year: 1, mode: NORMAL, prestige: 0, members: [] })).flat();
  const flip = (change) => {
    const D = loadEngineFast();
    change((key) => D.config.member.tiers.flatMap((t) => t.reads).find((r) => r.key === key), D);
    return people(D);
  };
  const base = people(Dopa);
  const without = (keys) => (c) => ({ ...c, ...Object.fromEntries(keys.map((k) => [k, null])) });
  const lazier = flip((read) => read('gamble').paces.forEach((p) => (p.prob = p.key === 'lazy' ? 1 : 0)));
  assert.deepEqual(lazier.map(without(['pace'])), base.map(without(['pace'])));
  assert.ok(lazier.filter((c) => c.read === 'gamble').every((c) => c.pace === 'lazy'));
  const wilder = flip((read) => ((read('upside').share = 0), (read('gamble').share = 1)));
  assert.deepEqual(wilder.map(without(['pace', 'read'])), base.map(without(['pace', 'read'])));
  assert.deepEqual(wilder.map(tierOf), base.map(tierOf));
});

test('確率か割合の合計が 1 でない config と、0.01 の倍数でない確率は、作るときに例外になる', () => {
  const cases = {
    素質の確率を片方だけ: (tiers) => (tiers[2].reads[1].paces[0].prob = 0.55),
    見立ての割合を片方だけ: (tiers) => (tiers[0].reads[0].share = 0.5),
    '0.01 の倍数でない': (tiers) => ((tiers[2].reads[1].paces[0].prob = 0.505), (tiers[2].reads[1].paces[1].prob = 0.495)),
    負の確率: (tiers) => ((tiers[2].reads[1].paces[0].prob = 1.1), (tiers[2].reads[1].paces[1].prob = -0.1)),
  };
  for (const [name, change] of Object.entries(cases)) {
    const D = loadEngineFast();
    change(D.config.member.tiers);
    assert.throws(() => D.member.createCandidates({ seed: 1, year: 1, mode: NORMAL, prestige: 0, members: [] }), /1 でない|倍数でない/, name);
    assert.throws(() => D.season.create({ seed: 1 }), /1 でない|倍数でない/, name);
  }
  const D = loadEngineFast();
  D.config.member.tiers[2].reads[1].paces[0].prob = 0.55;
  D.config.member.tiers[2].reads[1].paces[1].prob = 0.45;
  assert.ok(D.season.create({ seed: 1 }), '2つ同時に替えれば測れる');
});

test('見立ての見せ方：ありうる素質だけを、素質の表の順に。％は整数で合計 100', () => {
  const labels = { finished: ['完成型', '小', 1], promising: ['大器かも', '中', 2], steady: ['堅実', '小', 1], upside: ['伸びしろ', '中', 2], gamble: ['大ばくち', '大', 3] };
  for (const [key, chances] of Object.entries(READS)) {
    const read = member.viewRead(key);
    assert.deepEqual([read.key, read.label, read.stake.label, read.stake.level], [key, ...labels[key]]);
    assert.deepEqual(read.odds.map((o) => [o.key, o.percent]), Object.keys(TIMES).filter((p) => chances[p]).map((p) => [p, chances[p]]));
    for (const o of read.odds) assert.deepEqual({ key: o.key, label: o.label, note: o.note }, member.viewPace(o.key));
    assert.ok(read.odds.every((o) => Number.isInteger(o.percent)));
    assert.equal(read.odds.reduce((sum, o) => sum + o.percent, 0), 100);
  }
  // 0% にした素質は出ない
  const D = loadEngineFast();
  D.config.member.tiers[2].reads[1].paces.forEach((p) => (p.prob = p.key === 'late' ? 1 : 0));
  assert.deepEqual(D.member.viewRead('gamble').odds.map((o) => [o.key, o.percent]), [['late', 100]]);
});

test('総合から素質は漏れない：同じ見立ての中で、素質ごとの総合の平均の差が 0.5 以内（1年目の春の候補だけで2万人あまり）', () => {
  const all = [];
  for (let seed = 1; seed <= 6000; seed += 1) all.push(...member.createCandidates({ seed, year: 1, mode: NORMAL, prestige: 0, members: [] }));
  let pairs = 0;
  for (const [read, chances] of Object.entries(READS)) {
    const means = Object.keys(chances).map((pace) => mean(all.filter((c) => c.read === read && c.pace === pace).map(member.total)));
    for (const m of means) assert.ok(Math.abs(m - means[0]) < 0.5, `${read}：${means}`);
    pairs += means.length - 1;
  }
  assert.equal(pairs, 5);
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
  for (const [before, after] of changed((m) => (m.types.find((t) => t.key === 'rough').bonus = 20))) {
    assert.deepEqual([after.type, after.read, after.pace, after.name], [before.type, before.read, before.pace, before.name]);
    for (const k of KEYS) {
      const add = before.type === 'rough' && ['rough', 'nerve'].includes(k) ? 4 : 0;
      if (before.abilities[k] > 1) near(after.abilities[k] - before.abilities[k], add, 1e-9, `${before.type} ${k}`);
      if (add) moved += 1;
    }
  }
  assert.ok(moved > 100);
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
      assert.deepEqual([c.type, c.read, c.pace], [base[i].type, base[i].read, base[i].pace]);
      assert.equal(c.name, base[i].name);
      for (const k of KEYS) if (base[i].abilities[k] > 1) near(c.abilities[k] - base[i].abilities[k], bonus, 1e-9, k);
    });
  }
}

test('名門度：100 で候補の各能力が +8、50 で +4、0 で 0', () => {
  assertShifted({ prestige: 100 }, 8);
  assertShifted({ prestige: 50 }, 4);
  assert.equal(member.prestigeBonus(0), 0);
});

test('接待：候補の各能力が +6。名門度の分と重なる', () => {
  assertShifted({ mode: EASY }, 6);
  assertShifted({ mode: EASY, prestige: 100 }, 14);
});

test('1年目に残っている部員：2〜4年生が3人ずつの9人。段は同じ確率、見立てと素質は表の確率、学年ごとの +8 に素質の倍率が掛かる（5千契約）', () => {
  const list = veterans(1);
  assert.deepEqual(list.map((m) => m.grade), [4, 4, 4, 3, 3, 3, 2, 2, 2]);
  assert.deepEqual(list.map((m) => m.id), list.map((m) => m.id).sort());
  const all = [];
  for (let seed = 1; seed <= 5000; seed += 1) all.push(...member.createVeterans(seed));
  for (const tier of Object.keys(TIERS)) near(share(all, (m) => tierOf(m) === tier), 1 / 3, 0.01, tier);
  assertTalents(all, 0.015, '残っている部員');
  const rest = (m) => KEYS.map((k) => m.abilities[k] - boost(m.type, k) - initialOf(m));
  for (const [pace, times] of Object.entries(TIMES)) {
    for (const grade of [2, 3, 4]) {
      const same = all.filter((m) => m.grade === grade && m.pace === pace);
      near(mean(same.flatMap(rest)), 24 + 8 * times * (grade - 1), 0.4, `${grade}年生の ${pace} の平均`);
      near(sd(same.flatMap(rest)), Math.sqrt(3 ** 2 + 2 ** 2), 0.25, `${grade}年生の ${pace} の標準偏差`);
    }
  }
  for (const type of Object.keys(TYPES)) {
    const same = all.filter((m) => m.type === type);
    near(same.length / all.length, 0.2, 0.01, type);
    for (const k of KEYS) near(mean(same.map((m) => m.abilities[k] - initialOf(m) - 8 * TIMES[m.pace] * (m.grade - 1))), 24 + boost(type, k), 0.3, `${type} の ${k}`);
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

test('向く区間：企画書3節の型の表のとおり（能力の重み × 足す数が、いちばん大きい区間の8割以上）。同じ組は2つない', () => {
  const want = { sprint: [2, 3, 6], distance: [2, 7], marathon: [7], mountain: [4], rough: [1, 5, 8] };
  const shorts = ['集団走', 'エース区間', '海風のつなぎ', '峠の上り', '朝の峠の下り', '海風の平地', 'いちばん長い区間', 'アンカー'];
  for (const type of Dopa.config.member.types) {
    const shown = member.viewSuits(type.key);
    assert.deepEqual(shown, want[type.key].map((no) => ({ no, name: `${no}区`, short: shorts[no - 1] })), type.label);
    assert.deepEqual(member.suitSections(type).map((s) => s.no), want[type.key]);
    assert.equal(member.typeOfSections(shown), type, '向く区間から型に戻せる');
  }
  assert.equal(new Set(Object.values(want).map(String)).size, 5);
  // 計算で出している：区間の重み・足す数・割合を替えると変わる
  const suits = (change, key) => {
    const D = loadEngineFast();
    change(D.config);
    return D.member.viewSuits(key).map((s) => s.no);
  };
  assert.deepEqual(suits((c) => (c.recruit.suitFrom = 0.5), 'mountain'), [4, 5]);
  assert.deepEqual(suits((c) => (c.recruit.suitFrom = 0.5), 'marathon'), [2, 7, 8]);
  assert.deepEqual(suits((c) => (c.race.sections[4].weights = [{ ability: 'mountain', weight: 1 }]), 'mountain'), [4, 5]);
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

test('いまいる部員の名前で候補の名前が変わっても、能力・型・見立て・素質は変わらない', () => {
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
