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
  ['朝の峠の下り', { mountain: 0.5, rough: 0.5 }, 2.5, '1:00:00', '0:57:45'],
  ['海風の平地', { speed: 0.6, rough: 0.4 }, 1.5, '1:03:00', '1:01:15'],
  ['いちばん長い区間', { stamina: 1 }, 2.5, '1:13:00', '1:10:45'],
  ['アンカー。シード権争い', { nerve: 0.5, stamina: 0.5 }, 2.0, '1:09:00', '1:07:00'],
];

// config の形を、企画書の言葉で読めるまとまりに直してから比べる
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
      // ★の表は企画書にない仮のもの（docs/api.md 11.1節。T-621 で消す）。噂のずれの確率は消えていること
      噂の項目: Object.keys(c.recruit.rumor),
    },
    練習の役: c.reel.tiers.map((t) => [t.label, ...t.growth, t.prob]),
    特大以上の境目: c.reel.tiers.find((t) => t.key === c.reel.hugeTierFrom).label,
    練習: {
      時期: c.train.seasons,
      回数: c.train.count,
      部員のぶれ: c.train.memberSpread,
      方針: c.train.policies.map((p) => [
        p.label,
        AB.map((k) => p.effects.filter((e) => e.ability === k).reduce((a, e) => a * e.times, 1)),
        p.injuryTimes,
      ]),
      最初の方針: c.train.policies.find((p) => p.key === c.train.defaultPolicy).label,
      合宿: c.train.camp,
      覚醒: c.train.awakening,
      故障: c.train.injury,
    },
    大学: { 名前の長さ: c.school.nameMaxLength, 色: c.school.colors.map((x) => x.label) },
    契約: {
      年数: c.contract.years,
      解任の連続落選: c.contract.dismissFails,
      終わり方: c.contract.endings.map((e) => [e.label, e.cleared, c.prestige.byEnding[e.key]]),
      名門度の範囲: c.prestige.range,
      名門度の加算の最大: c.prestige.rookieBonusMax,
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
    シード権の順位: c.race.seedRank,
    繰り上げ: c.race.handoff,
    記録の最初: c.race.firstRecord,
    声かけの回数: c.call.max,
    声かけ: c.call.kinds.map((k) => [k.label, k.note, byKey(c.race.tiers.map((t) => ({ key: t.key })), (t) => k.weightTimes[t.key] ?? 1)]),
    自動プレイ: c.sim,
    モード: c.modes.map((m) => [m.key, m.label, m.hugeMultiplier, m.recruitBonus, m.injuryTimes]),
  };
}

const DESIGN = {
  版: '0.1',
  保存: { キー: 'dopaekiden.v1', 名鑑の上限: 20 },
  能力の順: [['speed', 'スピード'], ['stamina', 'スタミナ'], ['mountain', '山'], ['rough', '悪路'], ['nerve', '本番力']],
  ランク: [['S', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['F', 20], ['G', 0]],
  部員: {
    範囲: [1, 100],
    学年: 4,
    学年の人数: 3,
    新入生: { mean: 24, abilitySpread: 3, personSpread: 2 },
    学年ごとの加算: 8,
    // 企画書3節の型の表（どの型も同じ確率）と素質の表、段と見立ての表。key は docs/api.md 11.1節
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
    噂の項目: ['stars'],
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
    方針: [
      ['スピード', [2, 1, 1, 1, 1], 1],
      ['距離', [1, 2, 1, 1, 1], 1],
      ['山', [1, 1, 1.5, 1.5, 1], 1],
      ['調整', [0.7, 0.7, 0.7, 0.7, 0.7], 0.25],
    ],
    最初の方針: 'スピード',
    合宿: { season: 'summer', growthTimes: 1.4, injuryTimes: 2 },
    覚醒: { prob: 0.04, abilities: 2, gain: 8 },
    故障: { prob: 0.03, restTurns: 1, outSeason: 'autumn', outMax: 4 },
  },
  大学: { 名前の長さ: 8, 色: ['藍', '緋', '金', '若草', '藤', '白'] },
  契約: {
    年数: 4,
    解任の連続落選: 2,
    終わり方: [['名将', true, 20], ['続投の打診', false, 8], ['任期満了', false, 3], ['解任', false, -5]],
    名門度の範囲: [0, 100],
    名門度の加算の最大: 8,
  },
  予選会: { runners: 8, spread: 3, line: 55.2, secPerPoint: 10, minMarginSec: 1, chanceRange: [1, 99] },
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
  ライバル: { count: 15, weakest: 55, step: 2.1, yearSpread: 3, sectionSpread: 7, nerve: 50 },
  シード権の順位: 8,
  繰り上げ: { limitSec: 480, exemptSections: [5] },
  記録の最初: { fit: 80, tier: 'blaze' },
  声かけの回数: 3,
  声かけ: [
    // ボタンに添える一言は、企画書5節のとおり（下の別のテストで、本文の文とも突き合わせる）
    ['行け！', '本番力A以上に。低いと大失速しやすい', { brake: 14, hold: 1, good: 1, fast: 3, blaze: 3 }],
    ['落ち着け', '大失速しない。本番力D以下に', { brake: 0, hold: 1, good: 1, fast: 0.5, blaze: 0.5 }],
  ],
  // growthPerYear は docs/backlog.md「自動プレイの決め方（改造）」の「1年の伸びの目安（10。config.sim）」
  自動プレイ: { growthPerYear: 10, push: { fromSection: 1 }, smart: { calm: { fromSection: 6 }, push: { fromSection: 2, minNerve: 40 } } },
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

test('企画書5節：声かけの一言が言う「向くランク」が、声かけの表の「向いているとき」と合う', () => {
  const row = (label) => DOC.split('\n').find((line) => line.startsWith(`| 「${label}」 |`));
  const push = row('行け！').match(/（([SABCDEFG])以上なら得/);
  const calm = row('落ち着け').match(/（([SABCDEFG])以下なら得/);
  assert.ok(push && calm, '企画書の表から向くランクが読めない');
  const note = Object.fromEntries(config.call.kinds.map((k) => [k.label, k.note]));
  assert.ok(note['行け！'].includes(`本番力${push[1]}以上`), note['行け！']);
  assert.ok(note['落ち着け'].includes(`本番力${calm[1]}以下`), note['落ち着け']);
  assert.match(row('落ち着け'), /ブレーキなし/);
  assert.match(note['落ち着け'], /大失速しない/);
});

test('企画書5節・8節：声かけのボタンの一言と、モードを選ぶ所の一言が、企画書の文と一字一句同じ', () => {
  const quoted = (head, a, b) => {
    const m = DOC.match(new RegExp(`${head}：${a}は「([^」]+)」、${b}は「([^」]+)」。`));
    assert.ok(m, `企画書に「${head}」の文がない`);
    return [m[1], m[2]];
  };
  assert.deepEqual(config.call.kinds.map((k) => k.note), quoted('ボタンに添える一言', '「行け！」', '「落ち着け」'));
  assert.deepEqual(config.modes.map((m) => m.note), quoted('モードを選ぶ所の一言', '通常', '接待'));
});

test('企画書5節：本番力のランクごとの向き不向き（「行け！」はA以上に得・C以下に損、「落ち着け」はD以下に得・B以上に損、Cはどちらも要らない）', () => {
  const D = loadEngineFast();
  const seconds = (nerve, call) => D.slot.raceProbabilities(nerve, call).reduce((a, x) => a + x.prob * x.tier.sec, 0); // 平均の秒。小さいほど速い
  for (let tenth = 10; tenth <= 1000; tenth += 1) {
    const nerve = tenth / 10;
    const [none, push, calm] = [null, 'push', 'calm'].map((call) => seconds(nerve, call));
    if (nerve >= 70) assert.ok(push < none, `本番力${nerve}：「行け！」が得でない`);
    if (nerve < 60) assert.ok(push > none, `本番力${nerve}：「行け！」が損でない`);
    if (nerve < 50) assert.ok(calm < none, `本番力${nerve}：「落ち着け」が得でない`);
    if (nerve >= 60) assert.ok(calm > none, `本番力${nerve}：「落ち着け」が損でない`);
    // C：どちらの声でも、声なしより速くならない（許す差は、企画書の試算の表と同じ 0.5秒）
    if (nerve >= 50 && nerve < 60) assert.ok(push > none - 0.5 && calm > none - 0.5, `本番力${nerve}：Cで声が要る`);
  }
});

test('写し間違いの自己点検：区間の2つの時刻の行と確率の列が、企画書の本文にそのままある', () => {
  // T-105 で動かした数値の書き方も、本文にそのままある
  for (const text of [
    '0.8〜1.44 倍（平均 1.12倍）',
    '×（3.5 − 本番力 ÷ 100 × 5）。0 より小さくしない',
    '快走・激走の重み 3倍、ブレーキの重み 14倍',
    '55.2 を超えたら突破',
    '名門度 ÷ 100 × 8',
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
// 上の DESIGN の写し間違いと、「順は企画書の表の順」（docs/api.md 11.1節）の両方を見る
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

test('企画書7節：保存の形の版は本文の数（2）。state の版は 4（docs/api.md 11.1節の「保存」、T-610）', () => {
  const D = loadEngineFast();
  const version = Number(DOC.match(/保存の形の版は (\d+)/)[1]);
  const run = D.engine.create({ seed: 1, mode: 'normal' });
  const packed = JSON.parse(D.save.pack({ profile: D.save.emptyProfile(), run }));
  assert.deepEqual([packed.format, packed.run.v, version], [2, 4, 2]);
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
