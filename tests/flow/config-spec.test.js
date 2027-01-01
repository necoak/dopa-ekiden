'use strict';
// 企画書の表から qa が写した数値と、Dopa.config を比べる（持ち主：qa。T-004 の検証で足した）。
//
// 期待値は docs/game-design.md から写す（自動プレイの決め方の数だけは docs/backlog.md、
// 突破の見込みの幅は docs/api.md 7節）。config.js や実装の側のテストから写さない。
// 企画書の数値を動かしたら（T-105）、下の DESIGN を企画書から写し直す。
// 値は「葉の道 → 値」で全部比べるので、config に足りないキーも、企画書にない余分な数も落ちる。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadConfig, loadEngineFast } = require('../helpers/engine.js');

const config = loadConfig();
const DOC = fs.readFileSync(path.resolve(__dirname, '..', '..', 'docs', 'game-design.md'), 'utf8');

const sec = (t) => t.split(':').reduce((a, x) => a * 60 + Number(x), 0);

// 企画書4節の表の順
const AB = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];

// 企画書6節「区間とタイム」の2つの表：性格、効く能力の重み、係数、基準のタイム、記録の最初の値
const SECTION_ROWS = [
  ['集団走。出遅れなければよい', { nerve: 0.6, speed: 0.4 }, 1.0, '1:02:30', '1:01:00'],
  ['エース区間', { speed: 0.5, stamina: 0.5 }, 2.5, '1:08:00', '1:05:45'],
  ['海風のつなぎ', { speed: 0.6, rough: 0.4 }, 1.5, '1:01:30', '0:59:45'],
  ['峠の上り。いちばん差がつく', { mountain: 1 }, 4.0, '1:12:30', '1:09:30'],
  ['朝の峠の下り。凍りやすい', { mountain: 0.5, rough: 0.5 }, 2.5, '1:00:00', '0:57:45'],
  ['海風の平地', { speed: 0.6, rough: 0.4 }, 1.5, '1:03:00', '1:01:15'],
  ['いちばん長い区間', { stamina: 1 }, 2.5, '1:13:00', '1:10:45'],
  ['アンカー。シード権争い', { nerve: 0.5, stamina: 0.5 }, 2.0, '1:09:00', '1:07:00'],
];

// config の形を、企画書の言葉で読めるまとまりに直してから比べる
// 役の重みの倍率を、役の順の表にする（書いていない役は1倍）
const times = (c, weightTimes) => Object.fromEntries(c.race.tiers.map((t) => [t.key, weightTimes[t.key] ?? 1]));
const T = (brake, hold, fast, blaze, good = 1) => ({ brake, hold, good, fast, blaze });

function actual() {
  const c = config;
  const byKey = (list, f) => Object.fromEntries(list.map((x) => [x.key, f(x)]));
  return {
    版: c.version,
    保存: { キー: c.storage.key, 名鑑の上限: c.storage.maxAlumni },
    能力の順: c.member.abilities.map((a) => [a.key, a.label]),
    ランク: c.ranks.map((r) => [r.rank, r.min]),
    部員: {
      範囲: c.member.range,
      学年: c.member.grades,
      学年の人数: c.member.perGrade,
      新入生: c.member.rookie,
      学年ごとの加算: c.member.veteran.bonusPerGrade,
      型: c.member.types.map((t) => [t.key, t.label, t.abilities, t.bonus]),
      素質: c.member.paces.map((p) => [p.key, p.label, p.growthTimes, p.note, p.mood, p.awakenTo ?? null]),
      賭け: c.member.stakes.map((k) => [k.key, k.label, k.level]),
      段: c.member.tiers.map((t) => [
        t.key,
        t.initial,
        t.reads.map((r) => [r.key, r.label, r.share, r.stake, Object.fromEntries(r.paces.map((p) => [p.key, p.prob]))]),
      ]),
    },
    勧誘: {
      候補: c.recruit.candidates,
      選ぶ: c.recruit.pick,
      候補の段: c.recruit.tiers,
      向く区間の割合: c.recruit.suitFrom,
      弱点: c.recruit.weak,
      // 勧誘の項目は、これで全部（段1の仮の★の表 rumor は T-621 で消えた）
      項目: Object.keys(c.recruit),
    },
    練習の役: c.reel.tiers.map((t) => [t.label, ...t.growth, t.prob]),
    特大以上の境目: c.reel.tiers.find((t) => t.key === c.reel.hugeTierFrom).label,
    練習: {
      時期: c.train.seasons,
      回数: c.train.count,
      部員のぶれ: c.train.memberSpread,
      行き先: c.train.places.map((p) => [
        p.key,
        p.label,
        p.name,
        p.cost,
        p.income,
        AB.map((k) => p.effects.filter((e) => e.ability === k).reduce((a, e) => a * e.times, 1)),
        p.hugeTimes,
        p.injuryTimes,
        p.sponsors,
      ]),
      高いほど伸びにくい: c.train.slowdown,
      行き先を選べる時期: c.train.placeSeason,
      個人メニュー: c.train.menu,
      行き先のおすすめ: c.train.advice,
      覚醒: c.train.awakening,
      故障: c.train.injury,
    },
    部費: c.money,
    得意な天候: c.race.likes,
    朝のすすめ: c.race.advice,
    大学: { 名前の長さ: c.school.nameMaxLength, 色: c.school.colors.map((x) => x.label) },
    契約: {
      年数: c.contract.years,
      解任の連続落選: c.contract.dismissFails,
      評判で続投: c.contract.spare,
      終わり方: c.contract.endings.map((e) => [e.key, e.label, e.cleared]),
      評判の範囲: c.prestige.range,
      成績ごとの評判: c.prestige.byYear,
      評判の加算の最大: c.prestige.rookieBonusMax,
    },
    予選会: c.qualifier,
    区間: c.race.sections.map((s) => [
      s.no,
      s.name,
      s.leg,
      s.trait,
      Object.fromEntries(s.weights.map((w) => [w.ability, w.weight])),
      s.secPerPoint,
      s.baseSec,
    ]),
    基準の適性: c.race.baseFit,
    本番の役: c.race.tiers.map((t) => [t.label, t.sec, t.weight]),
    本番力の式: c.race.nerveEffect,
    ライバル: c.race.rivals,
    天候: c.race.weathers.map((w) => [w.key, w.label, w.note, w.effects]),
    予報: c.race.forecasts.map((f) => [f.key, f.label, f.weight, byKey(f.odds, (o) => o.prob)]),
    アクシデント: c.race.accident,
    朝の入れ替えの回数: c.race.swapsPerDay,
    称号: [c.title.nerveGain, c.title.kinds],
    シード権の順位: c.race.seedRank,
    繰り上げ: c.race.handoff,
    記録の最初: c.race.firstRecord,
    声の札の数: { 配る: c.call.hand, 引き直し: c.call.deals, おすすめの差: c.call.adviceMargin, レア度: c.call.rares },
    声の札: c.call.kinds.map((k) => [k.key, k.label, k.rare, k.share, times(c, k.weightTimes), k.moves, k.accidentTimes, k.inWeather && [k.inWeather.weather, times(c, k.inWeather.weightTimes)], k.note]),
    自動プレイ: c.sim,
    モード: c.modes.map((m) => [m.key, m.label, m.hugeMultiplier, m.recruitBonus, m.injuryTimes]),
  };
}

const DESIGN = {
  版: '0.1',
  保存: { キー: 'dopaekiden.v1', 名鑑の上限: 40 },
  能力の順: [['speed', 'スピード'], ['stamina', 'スタミナ'], ['mountain', '山'], ['rough', '悪路'], ['nerve', '本番力']],
  ランク: [['S', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['F', 20], ['G', 0]],
  部員: {
    範囲: [1, 100],
    学年: 4,
    学年の人数: 3,
    新入生: { mean: 24, abilitySpread: 3, personSpread: 2 },
    学年ごとの加算: 8,
    // 企画書3節の型の表（どの型も同じ確率）と素質の表、段と見立ての表。key は docs/api.md 7節・9.5節
    型: [
      ['sprint', '短距離型', ['speed'], 28],
      ['distance', '長距離型', ['speed', 'stamina'], 16],
      ['marathon', 'マラソン型', ['stamina'], 28],
      ['mountain', '山型', ['mountain'], 28],
      ['rough', '悪路型', ['rough', 'nerve'], 16],
    ],
    素質: [
      ['genius', '天才', 1.25, 'はじめから強く、まだ伸びる', 'hit', null],
      ['early', '早熟', 0.7, 'はじめから強いが、伸びは小さい', 'even', null],
      ['normal', '凡才', 1, '強さも伸びも、ふつう', 'even', null],
      ['late', '晩成', 1.8, 'はじめは弱いが、大きく化ける', 'hit', null],
      ['lazy', 'サボり癖', 0.4, 'ほとんど伸びない', 'miss', 'normal'], // 3節「改心」：覚醒したら凡才
    ],
    賭け: [['small', '小', 1], ['mid', '中', 2], ['big', '大', 3]],
    段: [
      ['high', 9, [['finished', '完成型', 0.6, 'small', { early: 0.9, genius: 0.1 }], ['promising', '大器かも', 0.4, 'mid', { early: 0.7, genius: 0.3 }]]],
      ['mid', 0, [['steady', '堅実', 1, 'small', { normal: 1 }]]],
      ['low', -8, [['upside', '伸びしろ', 0.6, 'mid', { late: 0.45, normal: 0.4, lazy: 0.15 }], ['gamble', '大ばくち', 0.4, 'big', { late: 0.5, lazy: 0.5 }]]],
    ],
  },
  勧誘: {
    候補: 6,
    選ぶ: 3,
    // 3節「見立て」：高い2・ふつう2・低い2。「向く区間」：8割以上。「いまの弱点」：2つまで、2つ目は半分以上
    候補の段: ['high', 'high', 'mid', 'mid', 'low', 'low'],
    向く区間の割合: 0.8,
    弱点: { max: 2, secondFrom: 0.5 },
    項目: ['candidates', 'pick', 'tiers', 'suitFrom', 'weak'],
  },
  練習の役: [
    ['伸びなし', 0, 0, 0.2],
    ['小', 1, 2, 0.42],
    ['中', 3, 4, 0.24],
    ['大', 5, 6, 0.1],
    ['特大', 8, 10, 0.035],
    ['ドパ級', 14, 16, 0.005],
  ],
  特大以上の境目: '特大',
  練習: {
    時期: ['spring', 'summer', 'autumn'],
    回数: 3,
    部員のぶれ: [0.8, 1.44],
    // 企画書5節「夏の予算」の表（D-069・D-071）
    // [key, 札の名前, 名前, 費用, 収入, 倍率（能力の順）, 大当たりの重み, 故障, 増える社数]
    行き先: [
      ['home', '自校', '自校グラウンド', 0, 0, [1, 1, 1, 1, 1], 1, 1, 0],
      ['cross', 'クロカン', 'クロカン合宿', 100, 0, [1, 1, 1.8, 1.8, 1], 1, 1, 0],
      ['altitude', '高所', '高所トレ', 100, 0, [1.6, 2.2, 1, 1, 1], 1, 2, 0],
      ['abroad', '海外', '海外トレ', 330, 0, [1.6, 1.6, 1.6, 1.6, 1.6], 3, 1, 0],
      ['sales', '営業', '営業', 0, 80, [0.9, 0.9, 0.9, 0.9, 0.9], 1, 1, 1],
    ],
    // 企画書5節（D-069）：能力が 80 から上のぶんは、伸びが半分
    高いほど伸びにくい: [{ from: 80, times: 0.5 }],
    行き先を選べる時期: 'summer',
    // docs/api.md 11.6節「計算」「持ち方」「config」
    個人メニュー: [{ count: 1, hit: 1.8, rest: 0.8 }, { count: 2, hit: 1.6, rest: 0.6 }],
    // laterTimes（来年の夏の秒の重さ）の値は、約束の文にない（api.md 11.7節は名前だけ）。いまの値を控える
    行き先のおすすめ: { closeShare: 0.1, laterTimes: 1.1, camps: ['cross', 'altitude'] },
    覚醒: { prob: 0.04, abilities: 2, gain: 8 },
    故障: { prob: 0.03, restTurns: 1, outSeason: 'autumn', outMax: 4 },
  },
  // 企画書7節「部費とスポンサー」
  部費: {
    base: 100,
    results: { failed: 0, ran: 20, seeded: 40, top3: 60, won: 80 },
    topRank: 3,
    perReputation: 0.5,
    sponsor: { income: 20, start: 2, range: [0, 5], change: { failed: -1, seeded: 1, won: 1 } },
  },
  // D-062・D-065・D-068：60秒。4つが20%ずつ・なし20%。印が光るのは30%以上
  得意な天候: {
    sec: 60,
    litPercent: 30,
    kinds: [['rain', '雨に強い', '雨'], ['snow', '雪に強い', '雪'], ['hot', '暑さに強い', '暑'], ['cold', '寒さに強い', '寒']].map(([key, label, mark]) => ({ key, label, mark, share: 0.2 })),
  },
  朝のすすめ: { minGainSec: 15 },
  大学: { 名前の長さ: 8, 色: ['藍', '緋', '金', '若草', '藤', '白'] },
  // 企画書7節（D-061・D-071）
  契約: {
    年数: 10,
    解任の連続落選: 2,
    評判で続投: { reputation: 40, cost: 20 },
    終わり方: [['legend', '名将', true], ['retired', '勇退', false], ['dismissed', '解任', false]],
    評判の範囲: [0, 100],
    成績ごとの評判: { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 },
    評判の加算の最大: 8,
  },
  予選会: { runners: 8, spread: 3, line: 53.5, secPerPoint: 10, minMarginSec: 1, chanceRange: [1, 99] },
  区間: SECTION_ROWS.map(([trait, weights, k, base], i) => [
    i + 1,
    `${i + 1}区`,
    i < 4 ? 'out' : 'back',
    trait,
    weights,
    k,
    sec(base),
  ]),
  基準の適性: 50,
  本番の役: [['ブレーキ', 90, 5], ['粘り', 20, 25], ['好走', 0, 45], ['快走', -30, 21], ['激走', -60, 4]],
  本番力の式: { tier: 'brake', base: 3.5, slope: 5, per: 100 },
  // paceSec：強さ合わせの手（T-645・D-075 で 30秒。動かすときは、ここと決定記録も直す）
  ライバル: { count: 15, weakest: 55, step: 2.1, yearSpread: 3, sectionSpread: 7, nerve: 50, rough: { base: 50, pull: 0.5, spread: 10 }, staminaSpread: 7, paceSec: 30 },
  // 企画書6節の天候の表。key は docs/api.md 11.2節。effects は「どの区間に、何を混ぜ、どの役の重みを何倍にするか」
  天候: [
    ['sunny', '晴れ', '力どおりの日', []],
    ['cold', '寒い', '1区と5区で大失速しやすい', [{ sections: [1, 5], mix: null, tierTimes: { brake: 2 } }]],
    ['hot', '暑い', 'スタミナが効く。2・7・8区で大失速しやすい', [{ sections: [2, 7, 8], mix: { ability: 'stamina', weight: 0.3 }, tierTimes: { brake: 1.5 } }]],
    ['rain', '雨', '悪路が効く。5区で大失速しやすい', [
      { sections: [1, 2, 3, 6, 7, 8], mix: { ability: 'rough', weight: 0.1 }, tierTimes: {} },
      { sections: [4], mix: { ability: 'rough', weight: 0.15 }, tierTimes: {} },
      { sections: [5], mix: { ability: 'rough', weight: 0.15 }, tierTimes: { brake: 2 } },
    ]],
    ['snow', '雪', '悪路が効く。峠で転倒が出る', [
      { sections: [1, 2, 3, 6, 7, 8], mix: { ability: 'rough', weight: 0.2 }, tierTimes: { brake: 1.5, fast: 1.5, blaze: 1.5 } },
      { sections: [4, 5], mix: { ability: 'rough', weight: 0.35 }, tierTimes: { brake: 1.5, fast: 1.5, blaze: 1.5 } },
    ]],
  ],
  // 企画書6節の予報の表
  予報: [
    ['clear', '冬晴れ', 35, { sunny: 0.7, cold: 0.2, rain: 0.1 }],
    ['chill', '冷え込み', 20, { sunny: 0.3, cold: 0.45, snow: 0.25 }],
    ['wet', '雨模様', 18, { sunny: 0.2, cold: 0.1, rain: 0.55, snow: 0.15 }],
    ['snowy', '雪雲', 12, { sunny: 0.1, cold: 0.25, rain: 0.15, snow: 0.5 }],
    ['warm', '季節外れの陽気', 15, { sunny: 0.35, hot: 0.6, rain: 0.05 }],
  ],
  // 企画書6節「アクシデント」
  アクシデント: {
    weather: 'snow', sections: [4, 5], base: 0.3, baseRough: 50, slope: 0.01, range: [0.02, 0.6], sec: [150, 360],
    kinds: [{ key: 'fall', label: '転倒', from: 150 }, { key: 'stuck', label: '立ち往生', from: 270 }],
  },
  朝の入れ替えの回数: 1,
  // 企画書7節「称号」（名前の横に出す順）
  称号: [3, [
    { key: 'face', suffix: 'の顔', years: 2 },
    { key: 'snow', label: '雪将軍', weather: 'snow' },
    { key: 'rain', label: '雨将軍', weather: 'rain' },
    { key: 'record', label: '記録破り' },
    { key: 'all', label: '万能', sections: 2 },
    { key: 'section', labels: ['号砲の一番槍', '大黒柱', '海風切り', '峠の特急', '朝駆けの疾風', 'つなぎの名人', '鉄の脚', '締めの鬼'] },
  ]],
  シード権の順位: 8,
  // D-052（ユーザーの指定）：復路だけ。一斉スタートは10分、中継所の繰り上げは20分
  繰り上げ: { leg: 'back', massStartSec: 600, limitSec: 1200 },
  記録の最初: { fit: 80, tier: 'blaze' },
  // 声の札（D-060・D-065、企画書5節「声の札」の表）。[key, 名前, レア度, 出やすさ, 役の倍率, 重みを移す, アクシデントの倍率, 天候の特例, 一言]
  声の札の数: { 配る: 3, 引き直し: 3, おすすめの差: 2, レア度: ['normal', 'rare', 'super', 'dopa'] },
  声の札: [
    ['push', '行け！', 'normal', 26, T(8, 0.6, 4, 4), null, 1, null, '本番力B以上に。低いと大失速しやすい'],
    ['calm', '落ち着け', 'normal', 26, T(0, 0.5, 0.7, 0.7), null, 0.5, null, '大失速しない。雪の峠の転倒も半分'],
    ['water', '給水', 'normal', 20, T(0.5, 0.6, 1.2, 1.2), null, 1, ['hot', T(0, 0.6, 1.8, 1.8)], 'だれにでも少し効く。暑い日は大当たり'],
    ['cheer', '大声援', 'rare', 12, T(1, 1, 2.5, 2.5), null, 1, null, '快走が出やすい。前を追うときに'],
    ['front', '前に付け', 'rare', 10, T(1, 1, 1.4, 1.4), { from: ['brake', 'hold'], to: 'good' }, 1, null, '崩れない。順位を守るときに'],
    ['secret', '秘策', 'super', 5.3, T(0, 0, 1, 1, 0), null, 1, null, '快走か激走が、かならず出る'],
    ['zone', 'ゾーン', 'dopa', 0.7, T(0, 0, 0, 1, 0), null, 1, null, '激走が、かならず出る'],
  ],
  // growthPerYear は docs/backlog.md「自動プレイの決め方（改造）」の「1年の伸びの目安（10。config.sim）」
  // morning は backlog「段2の不変条件と、自動プレイ」の「期待値が1秒以上よくなる入れ替え」
  // deal は、docs/api.md 11.5節「声の札」の自動プレイの表：'dealer' は4区から、'early' は1区から、手に激レア以上がなければ引き直す
  自動プレイ: { growthPerYear: 10, deal: { rare: 'super', dealer: { fromSection: 4 }, early: { fromSection: 1 } }, morning: { minGainSec: 1 }, reader: { gambleUntil: 2 } },
  モード: [['normal', '通常', 1, 0, 1], ['easy', '接待', 3, 6, 0.5]],
};

test('企画書の表と Dopa.config が1対1で合う', () => {
  const got = actual();
  assert.deepEqual(Object.keys(got), Object.keys(DESIGN));
  for (const key of Object.keys(DESIGN)) assert.deepEqual(got[key], DESIGN[key], key);
});

test('企画書6節：config の firstRecord・係数・役の秒から出した記録の最初の値が、表の時刻になる', () => {
  const { sections, tiers, firstRecord, baseFit } = config.race;
  const tier = tiers.find((t) => t.key === firstRecord.tier);
  const got = sections.map((s) => Math.round(s.baseSec - s.secPerPoint * (firstRecord.fit - baseFit) + tier.sec));
  assert.deepEqual(got, SECTION_ROWS.map((row) => sec(row[4])));
});

test('企画書5節・8節：モードを選ぶ所の一言が、企画書の文と一字一句同じ', () => {
  const m = DOC.match(/モードを選ぶ所の一言：通常は「([^」]+)」、接待は「([^」]+)」。/);
  assert.ok(m, '企画書に「モードを選ぶ所の一言」の文がない');
  assert.deepEqual(config.modes.map((x) => x.note), [m[1], m[2]]);
});

test('企画書5節「声の札」：一言のとおりに効く（行け！は本番力B以上で得・低いと損、落ち着けは大失速なし、暑い日の給水は大失速なし、秘策は快走以上、ゾーンは激走）', () => {
  const D = loadEngineFast();
  const odds = (nerve, call, weather) => D.slot.raceProbabilities(nerve, call, {}, weather);
  const seconds = (nerve, call) => odds(nerve, call, 'sunny').reduce((a, x) => a + x.prob * x.tier.sec, 0); // 平均の秒。小さいほど速い
  const chance = (nerve, call, key, weather = 'sunny') => odds(nerve, call, weather).find((x) => x.tier.key === key).prob;
  for (let tenth = 10; tenth <= 1000; tenth += 1) {
    const nerve = tenth / 10;
    const none = seconds(nerve, null);
    if (nerve >= 60) assert.ok(seconds(nerve, 'push') < none, `本番力${nerve}：「行け！」が得でない`);
    if (nerve < 50) assert.ok(seconds(nerve, 'push') > none, `本番力${nerve}：「行け！」が損でない`);
    if (nerve < 70) assert.ok(chance(nerve, 'push', 'brake') > chance(nerve, null, 'brake'), `本番力${nerve}：「行け！」で大失速しやすくならない`);
    // 損になりうるのは「行け！」だけ（晴れ。ほかの札は、本番力がいくつでも平均の秒が声なしより遅くならない）
    for (const call of ['calm', 'water', 'cheer', 'front', 'secret', 'zone']) assert.ok(seconds(nerve, call) <= none + 1e-9, `本番力${nerve}：${call} が損`);
    for (const weather of ['sunny', 'cold', 'hot', 'rain', 'snow']) {
      assert.equal(chance(nerve, 'calm', 'brake', weather), 0);
      assert.equal(chance(nerve, 'front', 'brake', weather) + chance(nerve, 'front', 'hold', weather), 0);
      assert.ok(Math.abs(chance(nerve, 'secret', 'fast', weather) + chance(nerve, 'secret', 'blaze', weather) - 1) < 1e-9);
      assert.equal(chance(nerve, 'zone', 'blaze', weather), 1);
    }
    assert.equal(chance(nerve, 'water', 'brake', 'hot'), 0);
  }
});

test('写し間違いの自己点検：区間の2つの時刻の行と確率の列が、企画書の本文にそのままある', () => {
  // T-105 で動かした数値の書き方も、本文にそのままある
  for (const text of [
    '0.8〜1.44 倍（平均 1.12倍）',
    '×（3.5 − 本番力 ÷ 100 × 5）。0 より小さくしない',
    '20 × 社数',
    '予選落ち 0、出場 20、シード権 40、3位以内 60、優勝 80（いちばんよい1つ）',
    '53.5 を超えたら突破',
    'スポンサーははじめ2社',
    '1年目の春は 140万円',
    '評判 ÷ 100 × 8',
    '予選落ち −8、出場 +1、シード権 +4、3位以内 +7、優勝 +12',
    '80 から上のぶんは、伸びが半分',
    '40人まで',
    '弱い校から順に 55、57.1、…、84.4（2.1刻み）',
    '各能力 24 前後（ぶれの標準偏差 3）。候補ごとの差（標準偏差 2）',
    '各能力 +8 × 素質の倍率',
    '向き度が、その型のいちばん大きい向き度の8割以上の区間',
    '伸びしろがいちばん大きい区間と、その半分以上ある2つ目まで',
  ]) assert.ok(DOC.includes(text), text);
  for (const col of [3, 4]) {
    const line = `| ${SECTION_ROWS.map((row) => row[col]).join(' | ')} |`;
    assert.ok(DOC.includes(line), line);
  }
  for (const [label, , , prob] of DESIGN.練習の役) {
    assert.match(DOC, new RegExp(`\\| ${label} \\| [^|]+ \\| ${Math.round(prob * 1000) / 10}% \\|`), label);
  }
});

// 企画書4節の能力の表（名前とリールの順）と、6節の区間の表（性格の文、効く能力の順と重み、係数）を、本文から読む。
// 上の DESIGN の写し間違いと、「順は企画書の表の順」（docs/api.md 7節）の両方を見る
test('企画書4・6節の表を本文から読んで、能力の名前と順、区間の性格の文・効く能力の順と重み・係数が config と合う', () => {
  const part = (from, to) => DOC.split(from)[1].split(to)[0];
  const cells = (line) => line.split('|').slice(1, -1).map((c) => c.trim());
  const abilities = part('## 4. 能力', '## 5.').split('\n').filter((l) => / [1-5]本目 \|$/.test(l)).map((l) => cells(l)[0]);
  assert.deepEqual(config.member.abilities.map((a) => a.label), abilities);
  const rows = part('### 区間とタイム', '- 区間の適性').split('\n').filter((l) => /^\| [1-8]区 \|/.test(l) && cells(l).length === 4).map(cells);
  assert.equal(rows.length, 8);
  const label = Object.fromEntries(config.member.abilities.map((a) => [a.key, a.label]));
  const got = config.race.sections.map((s) => [s.name, s.trait, s.weights.map((w) => [label[w.ability], w.weight]), s.secPerPoint]);
  const want = rows.map(([name, trait, list, k]) => [
    name,
    trait,
    list.split('・').map((x) => { const [a, w] = x.split(' '); return [a, w === undefined ? 1 : Number(w)]; }),
    Number(k),
  ]);
  assert.deepEqual(got, want);
});

test('企画書7節：保存の形の版は本文の数（2）。state の版は 5（docs/api.md 11.3・11.6節）', () => {
  const D = loadEngineFast();
  const version = Number(DOC.match(/保存の形の版は (\d+)/)[1]);
  const run = D.engine.create({ seed: 1, mode: 'normal' });
  const packed = JSON.parse(D.save.pack({ profile: D.save.emptyProfile(), run }));
  assert.deepEqual([packed.format, packed.run.v, version], [2, 5, 2]);
});

test('企画書3節の型・素質・段の表を本文から読んで、config の名前・足す数・向く区間・倍率・説明・初期値・確率と合う', () => {
  const part = DOC.split('## 3. 部員と勧誘')[1].split('## 4.')[0];
  const rows = (head) => {
    assert.ok(part.includes(head), head);
    return part.split(head)[1].split('\n\n')[0].split('\n').slice(2).filter((l) => l.startsWith('|'))
      .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  };
  const D = loadEngineFast();
  const label = Object.fromEntries(config.member.abilities.map((a) => [a.key, a.label]));
  const types = rows('| 型 | 初期値に足す数 | 向く区間（下の決まりで計算した結果） |');
  assert.equal(types.length, 5);
  // 向く区間の列は「下の決まりで計算した結果」。エンジンが計算した区間の名前と合う
  assert.deepEqual(
    D.config.member.types.map((t) => [
      t.label,
      t.abilities.map((k) => `${label[k]} +${t.bonus}`).join('・'),
      D.member.suitSections(t).map((s) => s.name).join('・'),
    ]),
    types,
  );
  const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
  assert.deepEqual(
    config.member.paces.map((p) => [p.label, `${p.growthTimes}倍`, p.note]),
    rows('| 素質 | 練習の伸び | 説明 |'),
  );
  const paceLabel = Object.fromEntries(config.member.paces.map((p) => [p.key, p.label]));
  const stakeLabel = Object.fromEntries(config.member.stakes.map((k) => [k.key, k.label]));
  const TIER_LABEL = { high: '高い', mid: 'ふつう', low: '低い' };
  assert.deepEqual(
    config.member.tiers.flatMap((t) => t.reads.map((r) => [
      TIER_LABEL[t.key],
      signed(t.initial),
      r.label,
      `${Math.round(r.share * 100)}%`,
      r.paces.map((p) => `${paceLabel[p.key]} ${Math.round(p.prob * 100)}%`).join('・'),
      stakeLabel[r.stake],
    ])),
    rows('| 段 | 各能力の初期値 | 見立て | 段の中の割合 | 素質の確率 | 賭け |'),
  );
  assert.ok(part.includes('どの型も同じ確率'));
});

test('企画書6節の予報の表と天候の表を本文から読んで、型の名前・重み・確率、天候の名前・混ぜる割合・役の重み・一言が config と合う', () => {
  const part = DOC.split('### 天候と予報')[1].split('### アクシデント')[0];
  const rows = (head) => {
    assert.ok(part.includes(head), head);
    return part.split(head)[1].split('\n\n')[0].split('\n').slice(1).filter((l) => l.startsWith('|') && !/^\| ---/.test(l))
      .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  };
  const NAMES = ['晴れ', '寒い', '暑い', '雨', '雪'];
  const label = Object.fromEntries(config.race.weathers.map((w) => [w.key, w.label]));
  assert.deepEqual(config.race.weathers.map((w) => w.label), NAMES, '天候の順は表のとおり');
  // 予報の表：型・重み・5つの天候の％（— は、ありえない）
  const forecasts = rows('| 予報の型 | 重み | 晴れ | 寒い | 暑い | 雨 | 雪 |');
  assert.deepEqual(
    config.race.forecasts.map((f) => [
      f.label,
      String(f.weight),
      ...NAMES.map((name) => {
        const o = f.odds.find((x) => label[x.key] === name);
        return o ? `${Math.round(o.prob * 100)}%` : '—';
      }),
    ]),
    forecasts,
  );
  for (const row of forecasts) assert.equal(row.slice(2).reduce((a, x) => a + (x === '—' ? 0 : parseInt(x, 10)), 0), 100, row[0]);
  // 天候の表：一言は本文のとおり。混ぜる能力・割合・役の重みは、本文の文をこのテストで読み替えた表と突き合わせる
  const weathers = rows('| 天候 | 適性に混ぜる能力 | 役の重み | 画面の一言 |');
  assert.deepEqual(weathers.map((r) => [r[0], r[3]]), config.race.weathers.map((w) => [w.label, w.note]));
  assert.deepEqual(weathers.map((r) => [r[0], r[1], r[2]]), [
    ['晴れ', '—', '—'],
    ['寒い', '—', '1・5区でブレーキ 2倍'],
    ['暑い', '2・7・8区でスタミナ 0.3', '2・7・8区でブレーキ 1.5倍'],
    ['雨', '悪路 0.1（4・5区は 0.15）', '5区でブレーキ 2倍'],
    ['雪', '悪路 0.2（4・5区は 0.35）', '全区間でブレーキ・快走・激走 1.5倍'],
  ]);
});

test('企画書6・7節の文にある数（アクシデント・ライバル・称号）が、本文にそのままあり、config の称号の名前は本文の表のとおり', () => {
  for (const text of [
    '起きる見込み＝30% −（悪路 − 50）× 1.0%（2〜60%）。「落ち着け」で半分',
    '起きると +2分半〜6分（150〜360秒）。4分半（270秒）以上は「立ち往生」、それより短ければ「転倒」と呼ぶ',
    'ライバルの悪路＝50 ＋ 0.5 ×（その年の力 − 50）＋ 標準偏差10のぶれ、スタミナ＝力 ＋ 標準偏差7のぶれ',
    '○区の顔 → 雪将軍 → 雨将軍 → 記録破り → 万能 → 区間の称号（新しいもの）',
    '初めて区間賞を取った部員は、年の終わりに本番力 +3',
    '1日1回、取り消しなし',
  ]) assert.ok(DOC.includes(text), text);
  const [names] = DOC.split('\n').find((l) => l.startsWith('| 号砲の一番槍／')).split('|').slice(1).map((c) => c.trim());
  assert.deepEqual(config.title.kinds.find((k) => k.key === 'section').labels, names.split('／'));
});
