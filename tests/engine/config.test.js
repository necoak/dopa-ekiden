'use strict';
// config.js のテスト。数値はすべて config に置く（CLAUDE.md）。
// 前半は形と整合、後半（「企画書」で始まるテスト）は docs/game-design.md の表から手で写した値と比べる。
// 企画書の値を動かしたら（T-105）、ここも企画書から写し直す（config から写さない）。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../helpers/engine.js');

const config = loadConfig();

test('役の確率の合計は1', () => {
  const sum = config.reel.tiers.reduce((a, t) => a + t.prob, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `合計 ${sum}`);
});

test('役は伸びの小さい順に並び、伸びの幅は min ≤ max', () => {
  let last = -1;
  for (const t of config.reel.tiers) {
    assert.ok(t.growth[0] <= t.growth[1], t.key);
    assert.ok(t.growth[0] >= last, `${t.key} が前の役より小さい`);
    last = t.growth[0];
  }
  assert.ok(config.reel.tiers.some((t) => t.key === config.reel.hugeTierFrom));
});

test('ランクは S から G まで、min の大きい順', () => {
  assert.deepEqual(config.ranks.map((r) => r.rank), ['S', 'A', 'B', 'C', 'D', 'E', 'F', 'G']);
  for (let i = 1; i < config.ranks.length; i += 1) assert.ok(config.ranks[i].min < config.ranks[i - 1].min);
  assert.equal(config.ranks[config.ranks.length - 1].min, 0);
});

test('モードの最初は通常', () => {
  assert.equal(config.modes[0].key, 'normal');
});

// 版の形（docs/decisions.md S-08）：0.2 か 0.2.1。3つめは付けるなら 1 以上、先頭の 0 埋めはしない
const VERSION_FORM = /^(0|[1-9]\d*)\.(0|[1-9]\d*)(\.[1-9]\d*)?$/;

test('版の形の判定：0.2 か 0.2.1 の形だけを通す', () => {
  for (const ok of ['0.1', '0.1.1', '0.2', '1.0', '0.10.3']) assert.match(ok, VERSION_FORM, ok);
  for (const ng of ['0.2.0', '01.2', '0.2.1.1', 'v0.2', '0', '0.', '0.01', '']) {
    assert.doesNotMatch(ng, VERSION_FORM, ng);
  }
});

test('config の版は 0.2 か 0.2.1 の形（S-08）', () => {
  assert.equal(typeof config.version, 'string');
  assert.match(config.version, VERSION_FORM, `config.version = ${config.version}`);
});

// =========================================================================
// 企画書の表から写した値
// =========================================================================
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}：${a} と ${b}`);
const sumOf = (list, f) => list.reduce((a, x) => a + f(x), 0);
const toSec = (text) => text.split(':').reduce((a, x) => a * 60 + Number(x), 0); // '1:02:30' → 3750
const ABILITIES = [
  ['speed', 'スピード'],
  ['stamina', 'スタミナ'],
  ['mountain', '山'],
  ['rough', '悪路'],
  ['nerve', '本番力'],
];
const pairs = (list) => list.map((x) => [x.key, x.label]);

test('企画書3・4節：能力5つの順と範囲、部員の数、新入生と1年目の残り', () => {
  const m = config.member;
  assert.deepEqual(pairs(m.abilities), ABILITIES);
  assert.deepEqual(m.range, [1, 100]);
  assert.equal(m.grades * m.perGrade, 12);
  assert.equal(m.perGrade, 3);
  assert.deepEqual(m.rookie, { mean: 24, abilitySpread: 3, personSpread: 2 });
  assert.deepEqual(m.veteran, { bonusPerGrade: 8 });
});

test('企画書3節：型の表。高い能力はリールの順で、足す数は型ごとに持つ', () => {
  const { types, abilities } = config.member;
  assert.deepEqual(types.map((t) => [t.key, t.label, t.abilities, t.bonus]), [
    ['sprint', '短距離型', ['speed'], 28],
    ['distance', '長距離型', ['speed', 'stamina'], 16],
    ['marathon', 'マラソン型', ['stamina'], 28],
    ['mountain', '山型', ['mountain'], 28],
    ['rough', '悪路型', ['rough', 'nerve'], 16],
  ]);
  const order = abilities.map((a) => a.key);
  for (const t of types) assert.deepEqual(t.abilities, order.filter((k) => t.abilities.includes(k)), t.label);
});

test('企画書3節：素質の表。サボり癖だけに改心の先（凡才）がある', () => {
  const { paces } = config.member;
  assert.deepEqual(paces.map((p) => [p.key, p.label, p.growthTimes, p.note, p.mood, p.awakenTo]), [
    ['genius', '天才', 1.25, 'はじめから強く、まだ伸びる', 'hit', undefined],
    ['early', '早熟', 0.7, 'はじめから強いが、伸びは小さい', 'even', undefined],
    ['normal', '凡才', 1, '強さも伸びも、ふつう', 'even', undefined],
    ['late', '晩成', 1.8, 'はじめは弱いが、大きく化ける', 'hit', undefined],
    ['lazy', 'サボり癖', 0.4, 'ほとんど伸びない', 'miss', 'normal'],
  ]);
  for (const p of paces) assert.ok(!('prob' in p) && !('initial' in p), '確率は見立てが、初期値は段が持つ');
});

test('企画書3節：段と見立ての表。割合と確率の合計は1で、確率は 0.01 の倍数。見立ての key は1つずつ', () => {
  const { tiers, stakes, paces } = config.member;
  const label = (list, key) => list.find((x) => x.key === key).label;
  assert.deepEqual(stakes.map((s) => [s.key, s.label, s.level]), [['small', '小', 1], ['mid', '中', 2], ['big', '大', 3]]);
  assert.deepEqual(tiers.map((t) => [t.key, t.initial]), [['high', 9], ['mid', 0], ['low', -8]]);
  const rows = tiers.flatMap((t) => t.reads.map((r) => [t.key, r.key, r.label, r.share, label(stakes, r.stake), Object.fromEntries(r.paces.map((p) => [label(paces, p.key), p.prob]))]));
  assert.deepEqual(rows, [
    ['high', 'finished', '完成型', 0.6, '小', { 早熟: 0.9, 天才: 0.1 }],
    ['high', 'promising', '大器かも', 0.4, '中', { 早熟: 0.7, 天才: 0.3 }],
    ['mid', 'steady', '堅実', 1, '小', { 凡才: 1 }],
    ['low', 'upside', '伸びしろ', 0.6, '中', { 晩成: 0.45, 凡才: 0.4, サボり癖: 0.15 }],
    ['low', 'gamble', '大ばくち', 0.4, '大', { 晩成: 0.5, サボり癖: 0.5 }],
  ]);
  for (const t of tiers) {
    near(sumOf(t.reads, (r) => r.share), 1, t.key);
    for (const r of t.reads) {
      near(sumOf(r.paces, (p) => p.prob), 1, r.label);
      for (const p of r.paces) near(p.prob * 100, Math.round(p.prob * 100), r.label);
    }
  }
  assert.deepEqual(config.recruit.tiers.slice().sort(), ['high', 'high', 'low', 'low', 'mid', 'mid']);
});

test('企画書3節：向く区間は8割以上。いまの弱点は2つまでで、2つ目は半分以上', () => {
  assert.equal(config.recruit.suitFrom, 0.8);
  assert.deepEqual(config.recruit.weak, { max: 2, secondFrom: 0.5 });
});

test('企画書3節：勧誘の人数', () => {
  const r = config.recruit;
  assert.equal(r.candidates, 6);
  assert.equal(r.pick, 3);
});

test('企画書5節：練習の役の伸びと確率', () => {
  assert.deepEqual(config.reel.tiers.map((t) => [t.label, t.growth[0], t.growth[1], t.prob]), [
    ['伸びなし', 0, 0, 0.2],
    ['小', 1, 2, 0.42],
    ['中', 3, 4, 0.24],
    ['大', 5, 6, 0.1],
    ['特大', 8, 10, 0.035],
    ['ドパ級', 14, 16, 0.005],
  ]);
  assert.equal(config.reel.tiers.find((t) => t.key === config.reel.hugeTierFrom).label, '特大');
});

test('企画書5節：練習の回数・ぶれ・行き先・覚醒・故障', () => {
  const t = config.train;
  assert.deepEqual(t.seasons, ['spring', 'summer', 'autumn']);
  assert.equal(t.count, 3);
  assert.deepEqual(t.memberSpread, [0.8, 1.44]);
  assert.deepEqual(t.slowdown, [{ from: 80, times: 0.5 }]); // 高いほど伸びにくい（docs/decisions.md D-069）

  // 行き先の表を、5能力ぶんの倍率（スピード・スタミナ・山・悪路・本番力）に直して比べる。名前・部費・倍率・故障・特大以上・スポンサー
  const table = t.places.map((p) => {
    for (const e of p.effects) assert.ok(ABILITIES.some(([key]) => key === e.ability), `${p.key}：${e.ability}`);
    assert.equal(new Set(p.effects.map((e) => e.ability)).size, p.effects.length, p.key);
    const times = ABILITIES.map(([key]) => (p.effects.find((e) => e.ability === key) || { times: 1 }).times);
    return [p.key, p.name, p.income - p.cost, times, p.injuryTimes, p.hugeTimes, p.sponsors];
  });
  assert.deepEqual(table, [
    ['home', '自校グラウンド', 0, [1, 1, 1, 1, 1], 1, 1, 0],
    ['cross', 'クロカン合宿', -100, [1, 1, 1.8, 1.8, 1], 1, 1, 0],
    ['altitude', '高所トレ', -100, [1.6, 2.2, 1, 1, 1], 2, 1, 0],
    ['abroad', '海外トレ', -330, [1.6, 1.6, 1.6, 1.6, 1.6], 1, 3, 0],
    ['sales', '営業', 80, [0.9, 0.9, 0.9, 0.9, 0.9], 1, 1, 1],
  ]);
  assert.deepEqual(t.places.map((p) => p.label), ['自校', 'クロカン', '高所', '海外', '営業']);
  assert.ok(t.places.every((p) => Math.min(p.cost, p.income) === 0), '使うか入るかの、どちらか');
  assert.deepEqual(t.awakening, { prob: 0.04, abilities: 2, gain: 8 });
  assert.deepEqual(t.injury, { prob: 0.03, restTurns: 1, outSeason: 'autumn', outMax: 4 });
  // 行き先を選べるのは夏だけ。夏の札と、先の見込みに使う合宿の2つ（docs/api.md 11.6節）
  assert.equal(t.placeSeason, 'summer');
  assert.deepEqual(t.advice, { closeShare: 0.1, laterTimes: 1.1, camps: ['cross', 'altitude'] });
});

test('個人メニューの倍率（docs/api.md 11.6節）：効く能力が1つの区間は 1.8倍とほか 0.8倍、2つなら 1.6倍とほか 0.6倍。どの区間も、5つの合計が 5.0', () => {
  const { menu } = config.train;
  assert.deepEqual(menu, [{ count: 1, hit: 1.8, rest: 0.8 }, { count: 2, hit: 1.6, rest: 0.6 }]);
  for (const { count, hit, rest } of menu) assert.ok(Math.abs(count * hit + (5 - count) * rest - 5) < 1e-9);
  assert.ok(config.race.sections.every((s) => menu.some((m) => m.count === s.weights.length)));
});

test('企画書7節：部費とスポンサー（万円）', () => {
  assert.deepEqual(config.money, {
    base: 100,
    results: { failed: 0, ran: 20, seeded: 40, top3: 60, won: 80 },
    topRank: 3,
    perReputation: 0.5,
    sponsor: { income: 20, start: 1, range: [0, 5], change: { failed: -1, seeded: 1, won: 1 } },
  });
});

test('秋の故障が上限まで出ても、走れる部員が区間の数を割らない', () => {
  const all = config.member.grades * config.member.perGrade;
  assert.ok(all - config.train.injury.outMax >= config.race.sections.length);
  assert.ok(all - config.train.injury.outMax >= config.qualifier.runners);
});

test('企画書10節：大学名の長さと襷の6色', () => {
  assert.equal(config.school.nameMaxLength, 8);
  assert.deepEqual(config.school.colors.map((c) => c.label), ['藍', '緋', '金', '若草', '藤', '白']);
  assert.equal(new Set(config.school.colors.map((c) => c.key)).size, 6);
});

test('企画書7節（docs/api.md 11.7節）：最長10年・解任の数・評判で続投・終わり方と、評判の動き', () => {
  assert.equal(config.contract.years, 10);
  assert.equal(config.contract.dismissFails, 2);
  assert.deepEqual(config.contract.spare, { reputation: 40, cost: 20 });
  assert.deepEqual(config.contract.endings.map((e) => [e.key, e.label, e.cleared]), [['legend', '名将', true], ['retired', '勇退', false], ['dismissed', '解任', false]]);
  assert.deepEqual(config.prestige.byYear, { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 });
  assert.deepEqual(Object.keys(config.prestige.byYear), Object.keys(config.money.results));
  assert.deepEqual(config.prestige.range, [0, 100]);
  assert.equal(config.prestige.rookieBonusMax, 8);
  assert.equal(config.storage.maxAlumni, 40);
});

test('企画書6節：予選会', () => {
  assert.deepEqual(config.qualifier, {
    runners: 8,
    spread: 3,
    line: 55.2,
    secPerPoint: 10,
    minMarginSec: 1,
    chanceRange: [1, 99],
  });
});

// 企画書6節の「区間とタイム」の2つの表：性格、効く能力（スピード・スタミナ・山・悪路・本番力の重み）、係数、
// 基準のタイム、記録の最初の値
const SECTIONS = [
  ['1区', '集団走。出遅れなければよい', [0.4, 0, 0, 0, 0.6], 1.0, '1:02:30', '1:01:00'],
  ['2区', 'エース区間', [0.5, 0.5, 0, 0, 0], 2.5, '1:08:00', '1:05:45'],
  ['3区', '海風のつなぎ', [0.6, 0, 0, 0.4, 0], 1.5, '1:01:30', '0:59:45'],
  ['4区', '峠の上り。いちばん差がつく', [0, 0, 1, 0, 0], 4.0, '1:12:30', '1:09:30'],
  ['5区', '朝の峠の下り。凍りやすい', [0, 0, 0.5, 0.5, 0], 2.5, '1:00:00', '0:57:45'],
  ['6区', '海風の平地', [0.6, 0, 0, 0.4, 0], 1.5, '1:03:00', '1:01:15'],
  ['7区', 'いちばん長い区間', [0, 1, 0, 0, 0], 2.5, '1:13:00', '1:10:45'],
  ['8区', 'アンカー。シード権争い', [0, 0.5, 0, 0, 0.5], 2.0, '1:09:00', '1:07:00'],
];

test('企画書6節：区間は8つ（往路4・復路4）で、重みの合計は区間ごとに1', () => {
  const { sections } = config.race;
  assert.equal(sections.length, 8);
  assert.deepEqual(sections.map((s) => s.no), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(sections.map((s) => s.leg), ['out', 'out', 'out', 'out', 'back', 'back', 'back', 'back']);
  for (const s of sections) {
    near(sumOf(s.weights, (w) => w.weight), 1, `${s.name} の重みの合計`);
    for (const w of s.weights) assert.ok(ABILITIES.some(([key]) => key === w.ability), `${s.name}：${w.ability}`);
    assert.equal(new Set(s.weights.map((w) => w.ability)).size, s.weights.length, s.name);
  }
});

test('企画書6節：区間の性格・効く能力・係数・基準のタイム', () => {
  const table = config.race.sections.map((s) => [
    s.name,
    s.trait,
    ABILITIES.map(([key]) => (s.weights.find((w) => w.ability === key) || { weight: 0 }).weight),
    s.secPerPoint,
    s.baseSec,
  ]);
  assert.deepEqual(table, SECTIONS.map(([name, trait, weights, k, base]) => [name, trait, weights, k, toSec(base)]));
  assert.equal(config.race.name, '初日峠駅伝');
  assert.equal(config.race.baseFit, 50);
});

test('企画書6節：記録の最初の値は、適性80・激走のタイムとして表のとおりに出る', () => {
  const { sections, tiers, firstRecord, baseFit } = config.race;
  const tier = tiers.find((t) => t.key === firstRecord.tier);
  assert.equal(firstRecord.fit, 80);
  assert.equal(tier.label, '激走');
  assert.deepEqual(
    sections.map((s) => s.baseSec - s.secPerPoint * (firstRecord.fit - baseFit) + tier.sec),
    SECTIONS.map((row) => toSec(row[5])),
  );
});

test('企画書5節：本番の役は悪い順。秒と重み、本番力の式の数', () => {
  const { tiers, nerveEffect } = config.race;
  assert.deepEqual(tiers.map((t) => [t.key, t.label, t.sec, t.weight]), [
    ['brake', 'ブレーキ', 90, 5],
    ['hold', '粘り', 20, 25],
    ['good', '好走', 0, 45],
    ['fast', '快走', -30, 21],
    ['blaze', '激走', -60, 4],
  ]);
  for (let i = 1; i < tiers.length; i += 1) assert.ok(tiers[i].sec < tiers[i - 1].sec, tiers[i].key);
  assert.equal(sumOf(tiers, (t) => t.weight), 100);
  assert.deepEqual(nerveEffect, { tier: 'brake', base: 3.5, slope: 5, per: 100 });
});

test('企画書6節：ライバル15校の力とぶれ', () => {
  const r = config.race.rivals;
  assert.equal(r.count, 15);
  assert.deepEqual(
    Array.from({ length: r.count }, (_, i) => Math.round((r.weakest + r.step * i) * 10) / 10),
    [55, 57.1, 59.2, 61.3, 63.4, 65.5, 67.6, 69.7, 71.8, 73.9, 76, 78.1, 80.2, 82.3, 84.4],
  );
  assert.equal(r.yearSpread, 3);
  assert.equal(r.sectionSpread, 7);
  assert.equal(r.nerve, 50);
  assert.deepEqual(r.rough, { base: 50, pull: 0.5, spread: 10 });
  assert.equal(r.staminaSpread, 7);
});

test('企画書6節：予報の型の重みと、天候の確率（%）', () => {
  const WEATHERS = ['晴れ', '寒い', '暑い', '雨', '雪'];
  const { weathers, forecasts } = config.race;
  assert.deepEqual(weathers.map((w) => w.label), WEATHERS);
  const table = forecasts.map((f) => [f.key, f.label, f.weight, ...WEATHERS.map((label) => {
    const odds = f.odds.find((o) => weathers.find((w) => w.key === o.key).label === label);
    return odds ? Math.round(odds.prob * 100) : 0;
  })]);
  assert.deepEqual(table, [
    ['clear', '冬晴れ', 35, 70, 20, 0, 10, 0],
    ['chill', '冷え込み', 20, 30, 45, 0, 0, 25],
    ['wet', '雨模様', 18, 20, 10, 0, 55, 15],
    ['snowy', '雪雲', 12, 10, 25, 0, 15, 50],
    ['warm', '季節外れの陽気', 15, 35, 0, 60, 5, 0],
  ]);
  assert.equal(sumOf(forecasts, (f) => f.weight), 100);
});

test('企画書6節：天候の表（混ぜる能力と割合、役の重みの倍率、一言）', () => {
  const { weathers } = config.race;
  assert.deepEqual(weathers.map((w) => [w.key, w.note]), [
    ['sunny', '力どおりの日'],
    ['cold', '1区と5区で大失速しやすい'],
    ['hot', 'スタミナが効く。2・7・8区で大失速しやすい'],
    ['rain', '悪路が効く。5区で大失速しやすい'],
    ['snow', '悪路が効く。峠で転倒が出る'],
  ]);
  // 区間ごとの [混ぜる能力, 割合, 倍率]。書いていない区間は null
  const none = null;
  const cold = [null, 0, { brake: 2 }];
  const hot = ['stamina', 0.3, { brake: 1.5 }];
  const rain = ['rough', 0.1, {}];
  const snow = { brake: 1.5, fast: 1.5, blaze: 1.5 };
  const want = {
    sunny: [none, none, none, none, none, none, none, none],
    cold: [cold, none, none, none, cold, none, none, none],
    hot: [none, hot, none, none, none, none, hot, hot],
    rain: [rain, rain, rain, ['rough', 0.15, {}], ['rough', 0.15, { brake: 2 }], rain, rain, rain],
    snow: [1, 2, 3, 4, 5, 6, 7, 8].map((no) => ['rough', no === 4 || no === 5 ? 0.35 : 0.2, snow]),
  };
  for (const { key, effects } of weathers) {
    const got = config.race.sections.map(({ no }) => {
      const found = effects.filter((e) => e.sections.includes(no));
      assert.ok(found.length <= 1, `${key} の ${no}区が2回書いてある`);
      return found.length ? [found[0].mix && found[0].mix.ability, found[0].mix ? found[0].mix.weight : 0, found[0].tierTimes] : none;
    });
    assert.deepEqual(got, want[key], key);
  }
});

test('得意な天候（docs/decisions.md D-062・D-068）：4つの天候が20%ずつ、なしが20%。どの区間でも60秒。予報で30%以上なら印が光る', () => {
  const { sec, litPercent, kinds } = config.race.likes;
  assert.deepEqual([sec, litPercent], [60, 30]);
  assert.deepEqual(kinds.map((k) => [k.key, k.label, k.mark, k.share]), [['rain', '雨に強い', '雨', 0.2], ['snow', '雪に強い', '雪', 0.2], ['hot', '暑さに強い', '暑', 0.2], ['cold', '寒さに強い', '寒', 0.2]]);
  assert.ok(kinds.every((k) => config.race.weathers.some((w) => w.key === k.key)));
});

test('企画書6節：アクシデントの数。「落ち着け」で見込みが半分', () => {
  assert.deepEqual(config.race.accident, {
    weather: 'snow', sections: [4, 5], base: 0.3, baseRough: 50, slope: 0.01, range: [0.02, 0.6], sec: [150, 360],
    kinds: [{ key: 'fall', label: '転倒', from: 150 }, { key: 'stuck', label: '立ち往生', from: 270 }],
  });
  assert.deepEqual(config.call.kinds.filter((k) => k.accidentTimes !== 1).map((k) => [k.key, k.accidentTimes]), [['calm', 0.5]]);
});

test('企画書6節：シード権と、襷がつながらない決まり（復路の中継所だけ。一斉スタート10分、繰り上げ20分）', () => {
  const { seedRank, handoff } = config.race;
  assert.equal(seedRank, 8);
  assert.deepEqual(handoff, { leg: 'back', massStartSec: 600, limitSec: 1200 });
});

test('声の札（docs/backlog.md T-649 の表。効き方は「直しの案」）：3枚ずつ、引き直しは3回。7つの札のレア度・出やすさ・効き方', () => {
  const { hand, deals, adviceMargin, rares, kinds } = config.call;
  assert.deepEqual([hand, deals, adviceMargin], [3, 3, 2]);
  assert.deepEqual(rares, ['normal', 'rare', 'super', 'dopa']);
  assert.deepEqual(kinds.map((k) => [k.key, k.label, k.rare, k.share, k.weightTimes]), [
    ['push', '行け！', 'normal', 26, { brake: 8, hold: 0.6, fast: 4, blaze: 4 }],
    ['calm', '落ち着け', 'normal', 26, { brake: 0, hold: 0.5, fast: 0.7, blaze: 0.7 }],
    ['water', '給水', 'normal', 20, { brake: 0.5, hold: 0.6, fast: 1.2, blaze: 1.2 }],
    ['cheer', '大声援', 'rare', 12, { fast: 2.5, blaze: 2.5 }],
    ['front', '前に付け', 'rare', 10, { fast: 1.4, blaze: 1.4 }],
    ['secret', '秘策', 'super', 5.3, { brake: 0, hold: 0, good: 0 }],
    ['zone', 'ゾーン', 'dopa', 0.7, { brake: 0, hold: 0, good: 0, fast: 0 }],
  ]);
  assert.ok(Math.abs(kinds.reduce((x, k) => x + k.share, 0) - 100) < 1e-9);
  const only = (field) => Object.fromEntries(kinds.filter((k) => k[field] !== null).map((k) => [k.key, k[field]]));
  assert.deepEqual(only('moves'), { front: { from: ['brake', 'hold'], to: 'good' } });
  assert.deepEqual(only('inWeather'), { water: { weather: 'hot', weightTimes: { brake: 0, hold: 0.6, fast: 1.8, blaze: 1.8 } } });
  assert.equal(new Set(kinds.map((k) => k.note)).size, 7);
  for (const k of kinds) {
    for (const key of Object.keys(k.weightTimes)) assert.ok(config.race.tiers.some((t) => t.key === key), `${k.key}：${key}`);
  }
  assert.equal(config.race.rivals.paceSec, 22);
});

test('企画書8節：モードの倍率・勧誘・故障', () => {
  assert.deepEqual(config.modes.map((m) => [m.key, m.label, m.hugeMultiplier, m.recruitBonus, m.injuryTimes]), [
    ['normal', '通常', 1, 0, 1],
    ['easy', '接待', 3, 6, 0.5],
  ]);
});

test('自動プレイの決め方の数（docs/backlog.md「自動プレイの決め方」「自動プレイの決め方（改造）」「段2の不変条件と、自動プレイ」）', () => {
  assert.deepEqual(config.sim, {
    growthPerYear: 10,
    deal: { rare: 'super', dealer: { fromSection: 4 }, early: { fromSection: 1 } },
    morning: { minGainSec: 1 },
    reader: { gambleUntil: 2 },
  });
});

test('企画書6節・7節：朝の入れ替えは1日1回。称号の名前と順、初めての区間賞の本番力 +3', () => {
  assert.equal(config.race.swapsPerDay, 1);
  assert.deepEqual(config.race.advice, { minGainSec: 15 }); // 聞くのは、期待値が15秒以上よくなる日だけ
  assert.deepEqual(config.title, {
    nerveGain: 3,
    kinds: [
      { key: 'face', suffix: 'の顔', years: 2 },
      { key: 'snow', label: '雪将軍', weather: 'snow' },
      { key: 'rain', label: '雨将軍', weather: 'rain' },
      { key: 'record', label: '記録破り' },
      { key: 'all', label: '万能', sections: 2 },
      { key: 'section', labels: ['号砲の一番槍', '大黒柱', '海風切り', '峠の特急', '朝駆けの疾風', 'つなぎの名人', '鉄の脚', '締めの鬼'] },
    ],
  });
});
