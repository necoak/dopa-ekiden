'use strict';
// ドパ襷のゲームの数値。企画書 docs/game-design.md の表と1対1で対応させる。
// コードに数値を直書きしない（CLAUDE.md「コードの決まり」）。どの表から来た値かをコメントに書く。
//
// 値を動かすのは、不変条件（企画書11節「バランス設計」）を測りながら。規則の形（式そのもの）を変えるときはPOの判断が要る。
// 動かしたら、企画書の表と tests/engine/config.test.js（企画書から写した値と比べる）も合わせる。
//
// モジュールではなく普通のスクリプト。globalThis.Dopa に登録する（docs/dev-plan.md 8節）。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  // =========================================================================
  // 基本
  // =========================================================================
  // 版。正はここ（docs/game-design.md と docs/changelog.md はここから写す）。
  // 形と上げ方は docs/decisions.md S-08（形は 0.2 か 0.2.1。main に入れるときだけ1回上げる）
  const version = '0.1'; // 企画書「概要・コンセプト」。タイトル画面に「ver 0.1」と出す

  // 保存（企画書7節「保存」）
  const storage = {
    key: 'dopaekiden.v1',
    maxAlumni: 40, // 企画書7節「残るもの」：卒業生の名鑑は40人まで（1契約で最大30人が卒業する）。超えたら古い順に消す
  };

  // 能力の見せ方（企画書4節「能力」：G〜Sの8段階）。上から見て最初に min 以上になったもの
  const ranks = [
    { rank: 'S', min: 80 },
    { rank: 'A', min: 70 },
    { rank: 'B', min: 60 },
    { rank: 'C', min: 50 },
    { rank: 'D', min: 40 },
    { rank: 'E', min: 30 },
    { rank: 'F', min: 20 },
    { rank: 'G', min: 0 },
  ];

  // =========================================================================
  // 練習のスピンの役（企画書5節「練習のスピン」の役の表：伸びと、通常の確率）
  // =========================================================================
  const reel = {
    tiers: [
      { key: 'none', label: '伸びなし', growth: [0, 0], prob: 0.2 },
      { key: 'small', label: '小', growth: [1, 2], prob: 0.42 },
      { key: 'mid', label: '中', growth: [3, 4], prob: 0.24 },
      { key: 'big', label: '大', growth: [5, 6], prob: 0.1 },
      { key: 'huge', label: '特大', growth: [8, 10], prob: 0.035 },
      { key: 'dopa', label: 'ドパ級', growth: [14, 16], prob: 0.005 },
    ],
    hugeTierFrom: 'huge', // 「特大以上」。モードの倍率が効く境目
  };

  // =========================================================================
  // 難易度モード（企画書8節「難易度モード」の表）
  //   hugeMultiplier：特大以上の倍率。recruitBonus：勧誘の候補の各能力に足す数。injuryTimes：故障の倍率。
  //   note：モードを選ぶ所の一言
  // =========================================================================
  const modes = [
    { key: 'normal', label: '通常', hugeMultiplier: 1.0, recruitBonus: 0, injuryTimes: 1.0, note: '当たりは控えめ' },
    { key: 'easy', label: '接待', hugeMultiplier: 3.0, recruitBonus: 6, injuryTimes: 0.5, note: '当たりが3倍、新入生が強く、故障は半分' },
  ];

  // =========================================================================
  // 部員（企画書3節「部員と勧誘」の表、4節「能力」の表）
  // =========================================================================
  const member = {
    // 企画書4節の表。この順がリールの順（1本目〜5本目）
    abilities: [
      { key: 'speed', label: 'スピード' },
      { key: 'stamina', label: 'スタミナ' },
      { key: 'mountain', label: '山' },
      { key: 'rough', label: '悪路' },
      { key: 'nerve', label: '本番力' },
    ],
    range: [1, 100], // 能力の範囲（両端を含む）
    grades: 4, // 学年の数
    perGrade: 3, // 各学年の人数。部員は grades × perGrade ＝ 12人
    // 新入生の初期能力＝ mean ＋ 能力ごとのぶれ ＋ 候補ごとの差（5能力共通）＋ 型の分 ＋ 段の分 ＋ 評判の分 ＋ モードの分
    rookie: {
      mean: 24, // 各能力の前後の中心
      abilitySpread: 3, // 能力ごとのぶれ（標準偏差）
      personSpread: 2, // 候補ごとの差（標準偏差）
    },
    // 企画書3節の型の表。1人に1つ、どれも同じ確率。
    // abilities（リールの順に書く）の能力のそれぞれに、bonus を足す。数は型ごとに持つ
    types: [
      { key: 'sprint', label: '短距離型', abilities: ['speed'], bonus: 28 },
      { key: 'distance', label: '長距離型', abilities: ['speed', 'stamina'], bonus: 16 },
      { key: 'marathon', label: 'マラソン型', abilities: ['stamina'], bonus: 28 },
      { key: 'mountain', label: '山型', abilities: ['mountain'], bonus: 28 },
      { key: 'rough', label: '悪路型', abilities: ['rough', 'nerve'], bonus: 16 },
    ],
    // 企画書3節の素質の表。1人に1つ。入部のときは隠し、最初の春の練習で開く（docs/api.md 7節 Pace）
    //   growthTimes：練習の役の伸びの倍率（覚醒には掛けない）。note：意味を伝える1文（画面がそのまま出す）
    //   mood：開いたときの当たり外れ（'hit'・'even'・'miss'）。awakenTo：開いたあとに覚醒したら変わる先（改心。サボり癖だけ）
    paces: [
      { key: 'genius', label: '天才', growthTimes: 1.25, note: 'はじめから強く、まだ伸びる', mood: 'hit' },
      { key: 'early', label: '早熟', growthTimes: 0.7, note: 'はじめから強いが、伸びは小さい', mood: 'even' },
      { key: 'normal', label: '凡才', growthTimes: 1, note: '強さも伸びも、ふつう', mood: 'even' },
      { key: 'late', label: '晩成', growthTimes: 1.8, note: 'はじめは弱いが、大きく化ける', mood: 'hit' },
      { key: 'lazy', label: 'サボり癖', growthTimes: 0.4, note: 'ほとんど伸びない', mood: 'miss', awakenTo: 'normal' },
    ],
    // 賭けの大きさ（企画書3節の見立ての表の「賭け」）
    stakes: [
      { key: 'small', label: '小', level: 1 },
      { key: 'mid', label: '中', level: 2 },
      { key: 'big', label: '大', level: 3 },
    ],
    // 企画書3節の段と見立ての表。段が初期値を決め、見立てが素質の確率を決める。
    //   initial：各能力の初期値に足す数。reads：見立て（見える）。share：段の中の割合。stake：賭けの大きさ
    //   reads の paces：素質の確率。合計は 1、どれも 0.01 の倍数（画面に整数の％で出すため）。ありえない素質は書かない
    // --set で動かすときは、合計が 1 のままになるように2つ同時に替える（合わなければ Dopa.member が例外を投げる）
    tiers: [
      {
        key: 'high', // 高い
        initial: 9,
        reads: [
          { key: 'finished', label: '完成型', share: 0.6, stake: 'small', paces: [{ key: 'early', prob: 0.9 }, { key: 'genius', prob: 0.1 }] },
          { key: 'promising', label: '大器かも', share: 0.4, stake: 'mid', paces: [{ key: 'early', prob: 0.7 }, { key: 'genius', prob: 0.3 }] },
        ],
      },
      {
        key: 'mid', // ふつう
        initial: 0,
        reads: [{ key: 'steady', label: '堅実', share: 1, stake: 'small', paces: [{ key: 'normal', prob: 1 }] }],
      },
      {
        key: 'low', // 低い
        initial: -8,
        reads: [
          { key: 'upside', label: '伸びしろ', share: 0.6, stake: 'mid', paces: [{ key: 'late', prob: 0.45 }, { key: 'normal', prob: 0.4 }, { key: 'lazy', prob: 0.15 }] },
          { key: 'gamble', label: '大ばくち', share: 0.4, stake: 'big', paces: [{ key: 'late', prob: 0.5 }, { key: 'lazy', prob: 0.5 }] },
        ],
      },
    ],
    // 1年目に残っている2〜4年生：新入生と同じ作り方に、学年が1つ上がるごとに足す数（× 素質の growthTimes）。
    // 段は同じ確率で引き、見立てと素質は表の確率で引く。
    // 評判とモードの分は付かない
    veteran: { bonusPerGrade: 8 },
  };

  // 勧誘（企画書3節「勧誘」）
  const recruit = {
    candidates: 6, // 候補の人数
    pick: member.perGrade, // 選ぶ人数。1学年の人数と同じもの（3人）
    tiers: ['high', 'high', 'mid', 'mid', 'low', 'low'], // 企画書3節：候補6人の段。毎年、並びだけを混ぜる
    suitFrom: 0.8, // 企画書3節「向く区間」：向き度が、その型のいちばん大きい向き度のこの割合以上の区間
    // 企画書3節「いまの弱点」：max つまで。2つ目からは、伸びしろがいちばん大きい区間の secondFrom 倍以上あるときだけ
    weak: { max: 2, secondFrom: 0.5 },
  };

  // =========================================================================
  // 練習（企画書5節「練習のスピン」）。役の表は上の reel
  // =========================================================================
  const trainSeasons = ['spring', 'summer', 'autumn']; // 企画書2節の表：春・夏・秋に1回ずつ
  const everyAbility = (times) => member.abilities.map((a) => ({ ability: a.key, times })); // 全部の能力に同じ倍率
  const train = {
    seasons: trainSeasons,
    count: trainSeasons.length, // 1年の練習の回数（3回）
    memberSpread: [0.8, 1.44], // 部員ごとの伸びのぶれ（倍率の幅。1回に1つ、5能力共通）
    // 選手ごとの個人メニュー（docs/api.md 11.6節「計算」）：めざす区間に効く能力の数（count）ごとの、伸びの倍率。
    //   hit：効く能力、rest：ほかの能力。5つの合計は、どれも 5.0（自校なら、総合の伸びはメニューで変わらない。count × hit ＋ (5 − count) × rest）
    menu: [
      { count: 1, hit: 1.8, rest: 0.8 },
      { count: 2, hit: 1.6, rest: 0.6 },
    ],
    // 高いほど伸びにくい（docs/decisions.md D-069）：能力が from から上にいるあいだ、伸び（行き先・メニュー・ぶれ・素質を掛けたあと）が times 倍。低い順。
    // 覚醒の +8 と、年の終わりの本番力には掛けない
    slowdown: [{ from: 80, times: 0.5 }],
    placeSeason: 'summer', // 行き先を選べるのは、この時期の1回だけ。ほかの回は自校
    // 企画書5節「練習の行き先」の表。先頭は自校（いつでも選べる）。
    //   label：札の短い名前。cost・income：使う部費と、入る部費（万円）。effects：伸びの倍率（書いていない能力は1倍）
    //   hugeTimes：特大以上の重みの倍率（モードの倍率と掛け合わせる）。injuryTimes：故障の倍率
    //   sponsors：行くと増えるスポンサーの社数
    places: [
      { key: 'home', label: '自校', name: '自校グラウンド', cost: 0, income: 0, effects: [], hugeTimes: 1, injuryTimes: 1, sponsors: 0 },
      {
        key: 'cross',
        label: 'クロカン',
        name: 'クロカン合宿',
        cost: 100,
        income: 0,
        effects: [
          { ability: 'mountain', times: 1.8 },
          { ability: 'rough', times: 1.8 },
        ],
        hugeTimes: 1,
        injuryTimes: 1,
        sponsors: 0,
      },
      {
        key: 'altitude',
        label: '高所',
        name: '高所トレ',
        cost: 100,
        income: 0,
        effects: [
          { ability: 'stamina', times: 2.2 },
          { ability: 'speed', times: 1.6 },
        ],
        hugeTimes: 1,
        injuryTimes: 2,
        sponsors: 0,
      },
      { key: 'abroad', label: '海外', name: '海外トレ', cost: 330, income: 0, effects: everyAbility(1.6), hugeTimes: 3, injuryTimes: 1, sponsors: 0 },
      { key: 'sales', label: '営業', name: '営業', cost: 0, income: 80, effects: everyAbility(0.9), hugeTimes: 1, injuryTimes: 1, sponsors: 1 },
    ],
    // 夏の「予算をどう使うか」の札と、先の回の見込み（docs/api.md 11.6節）
    //   closeShare：1つ目と2つ目の差が、1つ目のこの割合以内なら、いちばん補強したい区間に効くほうをすすめる
    //   laterTimes：いちばん高い行き先の部費が足りない夏は、来年の夏の秒も足して比べる。その重さ（営業で増えたスポンサーは、そのあとの年も入るので、1より少し重く）
    //   camps：合宿。札にするのは、このうち1つだけ（速くなる秒の大きいほう）。まだ行き先を選んでいない夏は、この2つの倍率の平均で回すとみなす
    advice: { closeShare: 0.1, laterTimes: 1.1, camps: ['cross', 'altitude'] },
    awakening: { prob: 0.04, abilities: 2, gain: 8 }, // 覚醒：部員ごとに1回のスピンで。違う能力2つが +8（倍率は掛けない）
    injury: {
      prob: 0.03, // 故障：部員ごとに1回のスピンで
      restTurns: 1, // 伸びない回数（次の1回）
      outSeason: 'autumn', // この時期に故障すると、その年の予選会と正月は走れない
      outMax: 4, // その人数の上限（走れる部員が8人を割らないように）
    },
  };

  // =========================================================================
  // 部費とスポンサー（企画書7節「部費とスポンサー」。万円の整数）
  // =========================================================================
  const money = {
    base: 100, // 毎年の春、大学から
    results: { failed: 0, ran: 20, seeded: 40, top3: 60, won: 80 }, // 前の年の成績（いちばんよい1つ）：予選落ち・出場・シード権・3位以内・優勝
    topRank: 3, // 「3位以内」の順位
    perReputation: 0.5, // 評判（prestige）1につき、いくら増えるか。1万円に満たない分は切り捨て
    // スポンサー：1社あたりの収入、はじめの社数、社数の範囲、成績での増減（優勝した年は seeded と won の両方が付く）
    sponsor: { income: 20, start: 1, range: [0, 5], change: { failed: -1, seeded: 1, won: 1 } },
  };

  // =========================================================================
  // 大学（企画書10節「画面一覧」の school の行）
  // =========================================================================
  const school = {
    nameMaxLength: 8,
    // 襷の色。実際の色は CSS が持つ。知らない key が来たら先頭を使う（docs/api.md 3節）
    colors: [
      { key: 'indigo', label: '藍' },
      { key: 'scarlet', label: '緋' },
      { key: 'gold', label: '金' },
      { key: 'grass', label: '若草' },
      { key: 'wisteria', label: '藤' },
      { key: 'white', label: '白' },
    ],
  };

  // =========================================================================
  // 契約の更新と評判（企画書7節。docs/api.md 11.7節）
  // =========================================================================
  const contract = {
    years: 10, // 監督を務められる年数。毎年の契約更新で続投できれば、最長でこの年数で勇退
    dismissFails: 2, // 続けてこの回数だけ予選会に落ちたら解任（最後の年は、落ちても勇退）
    spare: { reputation: 40, cost: 20 }, // ただし、その年の評判（画面に出ていた数）が reputation 以上なら、評判を cost 使って1年だけ続投
    // 終わり方。cleared はクリアになるもの
    endings: [
      { key: 'legend', label: '名将', cleared: true }, // 最後の年まで務め、総合優勝が1回以上
      { key: 'retired', label: '勇退', cleared: false }, // 最後の年まで務めた
      { key: 'dismissed', label: '解任', cleared: false }, // 続けて予選会に落ちた（優勝したあとでも。D-010）
    ],
  };

  // 評判（中の名前は prestige）。毎年の終わりに動き、次の監督にも引き継ぐ
  const prestige = {
    range: [0, 100],
    byYear: { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 }, // その年の成績（money.results と同じ分け方。いちばんよい1つ）で動く数
    rookieBonusMax: 8, // 新入生の初期能力に足す数：その春の評判 ÷ 100（range の上）× これ
  };

  // =========================================================================
  // 予選会（企画書6節「予選会・シード権・繰り上げ」）
  // =========================================================================
  const qualifier = {
    runners: 8, // 走れる部員のうち、総合の上位何人の平均か
    spread: 3, // 平均に足すぶれ（標準偏差）
    line: 55.2, // 突破ライン。これを超えたら突破（ぴったりは落選）
    secPerPoint: 10, // 秒での見せ方：1点＝10秒
    minMarginSec: 1, // 突破は +1秒以上、落選は −1秒以下で見せる（docs/backlog.md 論点14。0秒にしない）
    chanceRange: [1, 99], // 「突破の見込み ○%」の範囲（docs/api.md 7節 qualifyChance）
  };

  // =========================================================================
  // 大会（企画書6節、本番の役は5節「本番のスピン」）
  // =========================================================================
  const hms = (h, m, s) => h * 3600 + m * 60 + s; // 表の「1:02:30」を秒にする

  const race = {
    name: '初日峠駅伝', // 企画書6節：大会の名前（架空）
    // 企画書6節の区間の表と、基準のタイムの表。1区から順に。
    //   leg：'out'＝往路（1〜4区）、'back'＝復路（5〜8区）。weights：効く能力（重み。合計1）
    //   secPerPoint：係数（適性1点が何秒か）。baseSec：基準のタイム（適性が baseFit で好走のとき）
    sections: [
      { no: 1, name: '1区', leg: 'out', trait: '集団走。出遅れなければよい', weights: [{ ability: 'nerve', weight: 0.6 }, { ability: 'speed', weight: 0.4 }], secPerPoint: 1.0, baseSec: hms(1, 2, 30) },
      { no: 2, name: '2区', leg: 'out', trait: 'エース区間', weights: [{ ability: 'speed', weight: 0.5 }, { ability: 'stamina', weight: 0.5 }], secPerPoint: 2.5, baseSec: hms(1, 8, 0) },
      { no: 3, name: '3区', leg: 'out', trait: '海風のつなぎ', weights: [{ ability: 'speed', weight: 0.6 }, { ability: 'rough', weight: 0.4 }], secPerPoint: 1.5, baseSec: hms(1, 1, 30) },
      { no: 4, name: '4区', leg: 'out', trait: '峠の上り。いちばん差がつく', weights: [{ ability: 'mountain', weight: 1 }], secPerPoint: 4.0, baseSec: hms(1, 12, 30) },
      { no: 5, name: '5区', leg: 'back', trait: '朝の峠の下り。凍りやすい', weights: [{ ability: 'mountain', weight: 0.5 }, { ability: 'rough', weight: 0.5 }], secPerPoint: 2.5, baseSec: hms(1, 0, 0) },
      { no: 6, name: '6区', leg: 'back', trait: '海風の平地', weights: [{ ability: 'speed', weight: 0.6 }, { ability: 'rough', weight: 0.4 }], secPerPoint: 1.5, baseSec: hms(1, 3, 0) },
      { no: 7, name: '7区', leg: 'back', trait: 'いちばん長い区間', weights: [{ ability: 'stamina', weight: 1 }], secPerPoint: 2.5, baseSec: hms(1, 13, 0) },
      { no: 8, name: '8区', leg: 'back', trait: 'アンカー。シード権争い', weights: [{ ability: 'nerve', weight: 0.5 }, { ability: 'stamina', weight: 0.5 }], secPerPoint: 2.0, baseSec: hms(1, 9, 0) },
    ],
    baseFit: 50, // 区間の差（秒）＝ −係数 ×（天候込みの適性 − これ）＋ 役の秒数 ＋ アクシデントの秒数
    // 企画書5節「本番のスピン」の表。悪い順（当日の出来を、この順に当てはめる）。sec はタイムへの影響
    tiers: [
      { key: 'brake', label: 'ブレーキ', sec: 90, weight: 5 },
      { key: 'hold', label: '粘り', sec: 20, weight: 25 },
      { key: 'good', label: '好走', sec: 0, weight: 45 },
      { key: 'fast', label: '快走', sec: -30, weight: 21 },
      { key: 'blaze', label: '激走', sec: -60, weight: 4 },
    ],
    // 本番力で変わる重み：tier の重み ×（base − 本番力 ÷ per × slope）。0 より小さくしない（本番力50で ×1、70以上は 0）
    nerveEffect: { tier: 'brake', base: 3.5, slope: 5, per: 100 },
    // 企画書6節「ライバル15校」。力は弱い校から weakest、weakest ＋ step、…（55〜84.4）
    rivals: {
      count: 15,
      weakest: 55,
      step: 2.1,
      yearSpread: 3, // 校の力の、毎年のぶれ（標準偏差。前の年は引きずらない）
      sectionSpread: 7, // 区間の適性の、校の力からのぶれ（標準偏差）
      nerve: 50, // 役のスピンで使う本番力（声なし）
      // 企画書6節「天候と予報」。悪路 ＝ base ＋ pull ×（その年の力 − base）＋ ぶれ（標準偏差 spread）。スタミナ ＝ その年の力 ＋ ぶれ
      rough: { base: 50, pull: 0.5, spread: 10 },
      staminaSpread: 7,
      paceSec: 22, // 強さ合わせの手（仮。T-645 で合わせる）（docs/api.md 11.5節「声の札」）：全校・全区間のタイムを、この秒数（整数）だけ速くする
    },
    // 企画書6節の天候の表。effects：効く区間ごとに、混ぜる能力と割合（mix。天候込みの適性 ＝ 適性 ×（1 − weight）＋ 能力 × weight）と、
    // 役の重みの倍率（tierTimes。書いていない役は1倍）。書いていない区間は、晴れと同じ。note は画面の一言
    weathers: [
      { key: 'sunny', label: '晴れ', note: '力どおりの日', effects: [] },
      { key: 'cold', label: '寒い', note: '1区と5区で大失速しやすい', effects: [{ sections: [1, 5], mix: null, tierTimes: { brake: 2 } }] },
      { key: 'hot', label: '暑い', note: 'スタミナが効く。2・7・8区で大失速しやすい', effects: [{ sections: [2, 7, 8], mix: { ability: 'stamina', weight: 0.3 }, tierTimes: { brake: 1.5 } }] },
      {
        key: 'rain',
        label: '雨',
        note: '悪路が効く。5区で大失速しやすい',
        effects: [
          { sections: [1, 2, 3, 6, 7, 8], mix: { ability: 'rough', weight: 0.1 }, tierTimes: {} },
          { sections: [4], mix: { ability: 'rough', weight: 0.15 }, tierTimes: {} },
          { sections: [5], mix: { ability: 'rough', weight: 0.15 }, tierTimes: { brake: 2 } },
        ],
      },
      {
        key: 'snow',
        label: '雪',
        note: '悪路が効く。峠で転倒が出る',
        effects: [
          { sections: [1, 2, 3, 6, 7, 8], mix: { ability: 'rough', weight: 0.2 }, tierTimes: { brake: 1.5, fast: 1.5, blaze: 1.5 } },
          { sections: [4, 5], mix: { ability: 'rough', weight: 0.35 }, tierTimes: { brake: 1.5, fast: 1.5, blaze: 1.5 } },
        ],
      },
    ],
    // 企画書6節の予報の表。1日ごとに、型を weight の重みで引き、その型の確率で天候を引く。
    // odds の prob は合計 1、どれも 0.01 の倍数（画面に整数の％で出すため。合わなければ Dopa.race が例外を投げる）。ありえない天候は書かない
    forecasts: [
      { key: 'clear', label: '冬晴れ', weight: 35, odds: [{ key: 'sunny', prob: 0.7 }, { key: 'cold', prob: 0.2 }, { key: 'rain', prob: 0.1 }] },
      { key: 'chill', label: '冷え込み', weight: 20, odds: [{ key: 'sunny', prob: 0.3 }, { key: 'cold', prob: 0.45 }, { key: 'snow', prob: 0.25 }] },
      { key: 'wet', label: '雨模様', weight: 18, odds: [{ key: 'sunny', prob: 0.2 }, { key: 'cold', prob: 0.1 }, { key: 'rain', prob: 0.55 }, { key: 'snow', prob: 0.15 }] },
      { key: 'snowy', label: '雪雲', weight: 12, odds: [{ key: 'sunny', prob: 0.1 }, { key: 'cold', prob: 0.25 }, { key: 'rain', prob: 0.15 }, { key: 'snow', prob: 0.5 }] },
      { key: 'warm', label: '季節外れの陽気', weight: 15, odds: [{ key: 'sunny', prob: 0.35 }, { key: 'hot', prob: 0.6 }, { key: 'rain', prob: 0.05 }] },
    ],
    // 企画書6節「アクシデント」。weather の日の sections だけで起きる。
    // 見込み ＝ base −（悪路 − baseRough）× slope を range に収めたもの（声の札の accidentTimes を、そのあとに掛ける）。
    // sec：長さの幅（秒。両端を含む整数）。kinds：長さが from 以上のときの呼び名（短い順。いちばん下のものが勝つ）
    accident: {
      weather: 'snow',
      sections: [4, 5],
      base: 0.3,
      baseRough: 50,
      slope: 0.01,
      range: [0.02, 0.6],
      sec: [150, 360],
      kinds: [
        { key: 'fall', label: '転倒', from: 150 },
        { key: 'stuck', label: '立ち往生', from: 270 },
      ],
    },
    // 得意な天候（docs/api.md 11.5節「得意な天候」、docs/decisions.md D-062・D-065）。1人に1つか「なし」。
    //   kinds：key は天候の key。label は意味、mark は1文字の印。share：その人がこれを得意な確率（足して1に足りないぶんが「なし」）
    //   sec：得意な天候の日に、どの区間でも速くなる秒数（整数）。ライバルの走者にも、同じ割合・同じ秒で付く（D-068）
    //   litPercent：区間エントリーで印を光らせるのは、予報でその天候になる確率（%）がこの数以上の日があるとき
    likes: {
      sec: 60,
      litPercent: 30,
      kinds: [
        { key: 'rain', label: '雨に強い', mark: '雨', share: 0.2 },
        { key: 'snow', label: '雪に強い', mark: '雪', share: 0.2 },
        { key: 'hot', label: '暑さに強い', mark: '暑', share: 0.2 },
        { key: 'cold', label: '寒さに強い', mark: '寒', share: 0.2 },
      ],
    },
    swapsPerDay: 1, // 朝の入れ替え（企画書6節）：1日に何回まで
    advice: { minGainSec: 15 }, // 朝の入れ替えをすすめる（聞く）のは、区間の秒の期待値がこの秒数以上よくなる日だけ（企画書6節）
    seedRank: 8, // シード権：総合がこの順位以内
    // 襷がつながらない決まり（企画書6節）。起きるのは復路（leg）の中継所だけ。
    // massStartSec：往路でこれ以上おくれた校は、復路を、先頭のこの秒数あとにまとめて出る（襷は途切れない。差は本当の差のまま）
    // limitSec：中継所を先頭が通ってから、これだけたっても来ない校は、次の走者が繰り上げで出て、襷が途切れる
    handoff: { leg: 'back', massStartSec: 600, limitSec: 1200 },
    // 記録の最初の値：この適性・この役で走ったときの区間のタイム。企画書6節の表の時刻はここには持たず、
    // 区間のタイムと同じ式で出す（係数や役の秒数を動かしたとき、記録だけが古い値で残らないように）
    firstRecord: { fit: 80, tier: 'blaze' },
  };

  // 声の札（企画書5節「声の札」の表、docs/backlog.md T-649 の表、docs/api.md 11.5節「声の札」）
  const call = {
    hand: 3, // 1区間に配る札の数
    deals: 3, // 引き直し：1大会に使える回数
    adviceMargin: 2, // いちばんよい札との差（見込みの%の差で）がこれ以内の札どうしは、平均の秒が速いほうをすすめる
    rares: ['normal', 'rare', 'super', 'dopa'], // レア度（低い順）：ふつう・レア・激レア・ドパ級
    // 札の表。share：1枚あたりの出やすさの重み（同じ札は並ばないので、2枚目からは残りの札で割り戻す）。
    // weightTimes：役の重みの倍率（書いていない役は1倍。key は race.tiers）。
    // moves：from の役の重みを、倍率を掛ける前に全部 to の役へ移す（なければ null）。accidentTimes：アクシデントの見込みの倍率。
    // inWeather：その天候の日は、weightTimes の代わりにこちらを使う（どの区間でも。なければ null）
    kinds: [
      { key: 'push', label: '行け！', note: '本番力B以上に。低いと大失速しやすい', rare: 'normal', share: 26, weightTimes: { brake: 8, hold: 0.6, fast: 4, blaze: 4 }, moves: null, accidentTimes: 1, inWeather: null },
      { key: 'calm', label: '落ち着け', note: '大失速しない。雪の峠の転倒も半分', rare: 'normal', share: 26, weightTimes: { brake: 0, hold: 0.5, fast: 0.7, blaze: 0.7 }, moves: null, accidentTimes: 0.5, inWeather: null },
      {
        key: 'water',
        label: '給水',
        note: 'だれにでも少し効く。暑い日は大当たり',
        rare: 'normal',
        share: 20,
        weightTimes: { brake: 0.5, hold: 0.6, fast: 1.2, blaze: 1.2 },
        moves: null,
        accidentTimes: 1,
        inWeather: { weather: 'hot', weightTimes: { brake: 0, hold: 0.6, fast: 1.8, blaze: 1.8 } },
      },
      { key: 'cheer', label: '大声援', note: '快走が出やすい。前を追うときに', rare: 'rare', share: 12, weightTimes: { fast: 2.5, blaze: 2.5 }, moves: null, accidentTimes: 1, inWeather: null },
      { key: 'front', label: '前に付け', note: '崩れない。順位を守るときに', rare: 'rare', share: 10, weightTimes: { fast: 1.4, blaze: 1.4 }, moves: { from: ['brake', 'hold'], to: 'good' }, accidentTimes: 1, inWeather: null },
      { key: 'secret', label: '秘策', note: '快走か激走が、かならず出る', rare: 'super', share: 5.3, weightTimes: { brake: 0, hold: 0, good: 0 }, moves: null, accidentTimes: 1, inWeather: null },
      { key: 'zone', label: 'ゾーン', note: '激走が、かならず出る', rare: 'dopa', share: 0.7, weightTimes: { brake: 0, hold: 0, good: 0, fast: 0 }, moves: null, accidentTimes: 1, inWeather: null },
    ],
  };

  // =========================================================================
  // 称号（企画書7節「称号」の表）。名前と、見せる順
  // =========================================================================
  const title = {
    nerveGain: 3, // 初めて区間賞を取った部員の、年の終わりの本番力（1人1回。来年も残る部員だけ）
    // 名前の横に出す順（上ほど先）。key が face と section のものは、区間ごとに1つある（key のうしろに区間の番号が付く）
    kinds: [
      { key: 'face', suffix: 'の顔', years: 2 }, // ○区の顔：同じ区間の区間賞を、years 年続けて。名前は区間の名前 ＋ suffix
      { key: 'snow', label: '雪将軍', weather: 'snow' }, // その天候の日の区間賞
      { key: 'rain', label: '雨将軍', weather: 'rain' },
      { key: 'record', label: '記録破り' }, // 区間新
      { key: 'all', label: '万能', sections: 2 }, // この数より多いか同じだけの、違う区間で区間賞
      { key: 'section', labels: ['号砲の一番槍', '大黒柱', '海風切り', '峠の特急', '朝駆けの疾風', 'つなぎの名人', '鉄の脚', '締めの鬼'] }, // 1区から順に
    ],
  };

  // =========================================================================
  // 自動プレイの決め方の数（docs/backlog.md「自動プレイの決め方」の表）。遊ぶ人の規則には使わない
  // =========================================================================
  const sim = {
    growthPerYear: 10, // 勧誘の見積もり（pace・type など）：1年の練習で、能力1つがどれだけ伸びるかの目安（素質の倍率を掛ける前）
    // 声の札の引き直し：fromSection 区から先で、手に rare 以上の札がなければ、残りがあるかぎり引き直す
    deal: { rare: 'super', dealer: { fromSection: 4 }, early: { fromSection: 1 } },
    morning: { minGainSec: 1 }, // 朝の入れ替え：期待値がこの秒数以上よくなるときだけ
    reader: { gambleUntil: 2 }, // 読む人（ai.reader）：この年まで、勧誘は賭けの大きい3人
  };

  Dopa.config = {
    version,
    storage,
    ranks,
    reel,
    modes,
    member,
    recruit,
    train,
    money,
    school,
    contract,
    prestige,
    qualifier,
    race,
    call,
    title,
    sim,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
