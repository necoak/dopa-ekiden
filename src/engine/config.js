'use strict';
// ドパ襷のゲームの数値。企画書 docs/game-design.md の表と1対1で対応させる。
// コードに数値を直書きしない（CLAUDE.md「コードの決まり」）。どの表から来た値かをコメントに書く。
//
// 値を動かすのは、不変条件（企画書11節「バランス設計」）を測りながら。規則の形（式そのもの）を変えるときはPOの判断が要る。
// 動かしたら、企画書の表と tests/engine/config.test.js（企画書から写した値と比べる）も合わせる。
//
// 「見本」と書いたキーは、テンプレートの見本のゲーム（能力3つ・10スピン）だけが使う。
// 新しいエンジンに差し替えるとき（T-106。docs/backlog.md「乗り換え方」）に消す。それまで値を変えない。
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

  // 保存（企画書「保存」）
  const storage = {
    key: 'dopaekiden.v1', // 名鑑
    maxRecords: 20, // 見本：名鑑に残す数。超えたら古い順に消す
    maxAlumni: 20, // 企画書7節「残るもの」：卒業生の名鑑は20人まで。超えたら古い順に消す
  };

  // =========================================================================
  // 見本：能力。1能力＝リール1本（新しいゲームの能力は、下の member.abilities）
  // =========================================================================
  const abilities = [
    { key: 'power', label: 'パワー' },
    { key: 'speed', label: 'スピード' },
    { key: 'stamina', label: 'スタミナ' },
  ];
  const abilityKeys = abilities.map((a) => a.key);

  // 能力の見せ方（企画書「能力」：G〜Sの8段階）。上から見て最初に min 以上になったもの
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

  // 見本：選手の作成
  const player = {
    startAbility: [10, 25], // 初期能力の幅（両端を含む）
    abilityCap: 100, // 能力の上限
    nameMaxLength: 8,
    defaultName: 'ドパ太郎', // 名前を入れなかったとき
  };

  // =========================================================================
  // 練習のスピンの役（企画書5節「練習のスピン」の役の表：伸びと、通常の確率）。見本と新しいゲームの両方が使う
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

  // 見本：1プレイの長さ
  const game = {
    turns: 10, // スピンの回数
    goalTotal: 45, // 最後の総合（全能力の平均。切り捨て）がこれ以上ならクリア
  };

  // =========================================================================
  // 難易度モード（企画書8節「難易度モード」の表）
  //   hugeMultiplier：特大以上の倍率。recruitBonus：勧誘の候補の各能力に足す数。injuryTimes：故障の倍率
  // =========================================================================
  const modes = [
    { key: 'normal', label: '通常', hugeMultiplier: 1.0, recruitBonus: 0, injuryTimes: 1.0, note: '当たりは控えめ' },
    { key: 'easy', label: '接待', hugeMultiplier: 3.0, recruitBonus: 6, injuryTimes: 0.5, note: '特大以上が3倍出る' },
  ];

  // =========================================================================
  // 部員（企画書3節「部員と勧誘」の表、4節「能力」の表）
  // =========================================================================
  const member = {
    // 企画書4節の表。この順がリールの順（1本目〜5本目）
    abilities: [
      { key: 'speed', label: 'スピード' },
      { key: 'stamina', label: 'スタミナ' },
      { key: 'climb', label: '上り' },
      { key: 'descent', label: '下り' },
      { key: 'nerve', label: '本番力' },
    ],
    range: [1, 100], // 能力の範囲（両端を含む）
    grades: 4, // 学年の数
    perGrade: 3, // 各学年の人数。部員は grades × perGrade ＝ 12人
    // 新入生の初期能力＝ mean ＋ 能力ごとのぶれ ＋ 候補ごとの差（5能力共通）＋ 得意の分 ＋ 名門度の分 ＋ モードの分
    rookie: {
      mean: 24, // 各能力の前後の中心
      abilitySpread: 5, // 能力ごとのぶれ（標準偏差）
      personSpread: 4, // 候補ごとの差（標準偏差）
      specialtyBonus: 12, // 得意（1人に1つ）の能力だけに足す数
    },
    // 1年目に残っている2〜4年生：新入生と同じ作り方に、学年が1つ上がるごとに足す数。名門度とモードの分は付かない
    veteran: { bonusPerGrade: 8.5 },
  };

  // 勧誘（企画書3節「勧誘」と★の表）
  const recruit = {
    candidates: 6, // 候補の人数
    pick: member.perGrade, // 選ぶ人数。1学年の人数と同じもの（3人）
    rumor: {
      // 噂の★。総合が min 以上になるもののうち、いちばん上（★1は20未満）
      stars: [
        { stars: 1, label: '素材', min: 0 },
        { stars: 2, label: 'まずまず', min: 20 },
        { stars: 3, label: '有望', min: 24 },
        { stars: 4, label: '逸材', min: 28 },
        { stars: 5, label: '大物', min: 32 },
      ],
      upProb: 0.2, // 本当の★より1つ上にずれる確率（1〜5は超えない）
      downProb: 0.2, // 1つ下にずれる確率
    },
  };

  // =========================================================================
  // 練習（企画書5節「練習のスピン」）。役の表は上の reel
  // =========================================================================
  const trainSeasons = ['spring', 'summer', 'autumn']; // 企画書2節の表：春・夏・秋に1回ずつ
  const train = {
    seasons: trainSeasons,
    count: trainSeasons.length, // 1年の練習の回数（3回）
    memberSpread: [0.8, 1.44], // 部員ごとの伸びのぶれ（倍率の幅。1回に1つ、5能力共通）
    // 企画書5節の方針の表。effects は伸びの倍率（書いていない能力は1倍）、injuryTimes は故障の倍率
    policies: [
      { key: 'speed', label: 'スピード', effects: [{ ability: 'speed', times: 2 }], injuryTimes: 1 },
      { key: 'distance', label: '距離', effects: [{ ability: 'stamina', times: 2 }], injuryTimes: 1 },
      {
        key: 'hill',
        label: '山',
        effects: [
          { ability: 'climb', times: 1.5 },
          { ability: 'descent', times: 1.5 },
        ],
        injuryTimes: 1,
      },
      {
        key: 'tune',
        label: '調整',
        effects: member.abilities.map((a) => ({ ability: a.key, times: 0.7 })), // 全部 0.7倍
        injuryTimes: 0.25, // 4分の1
      },
    ],
    defaultPolicy: 'speed', // 1年目の春に選ばれている方針（企画書に決まりがないので、表の先頭）
    camp: { season: 'summer', growthTimes: 1.4, injuryTimes: 2 }, // 夏は合宿
    awakening: { prob: 0.04, abilities: 2, gain: 8 }, // 覚醒：部員ごとに1回のスピンで。違う能力2つが +8（倍率は掛けない）
    injury: {
      prob: 0.03, // 故障：部員ごとに1回のスピンで
      restTurns: 1, // 伸びない回数（次の1回）
      outSeason: 'autumn', // この時期に故障すると、その年の予選会と正月は走れない
      outMax: 4, // その人数の上限（走れる部員が8人を割らないように）
    },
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
  // 契約と名門度（企画書7節）
  // =========================================================================
  const contract = {
    years: 4, // 契約の長さ（企画書1節の表：最長4年）
    dismissFails: 2, // 続けてこの回数だけ予選会に落ちたら解任
    // 終わり方の表の順。判定は解任を先に見る（優勝したあとでも解任。D-010）。cleared はクリアになるもの
    endings: [
      { key: 'legend', label: '名将', cleared: true }, // 4年目まで務め、総合優勝が1回以上
      { key: 'renewal', label: '続投の打診', cleared: false }, // 優勝はないが、シード権を1回以上取った
      { key: 'expired', label: '任期満了', cleared: false }, // シード権を一度も取れなかった
      { key: 'dismissed', label: '解任', cleared: false }, // 2年続けて予選会に落ちた
    ],
  };

  const prestige = {
    range: [0, 100],
    byEnding: { legend: 20, renewal: 8, expired: 3, dismissed: -5 }, // 契約の終わりに1回だけ動く。key は contract.endings
    rookieBonusMax: 10, // 新入生の初期能力に足す数：名門度 ÷ 100（range の上）× これ
  };

  // =========================================================================
  // 予選会（企画書6節「予選会・シード権・繰り上げ」）
  // =========================================================================
  const qualifier = {
    runners: 8, // 走れる部員のうち、総合の上位何人の平均か
    spread: 3, // 平均に足すぶれ（標準偏差）
    line: 51.5, // 突破ライン。これを超えたら突破（ぴったりは落選）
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
      { no: 1, name: '1区', leg: 'out', trait: '集団走。出遅れなければよい', weights: [{ ability: 'nerve', weight: 1 }], secPerPoint: 1.0, baseSec: hms(1, 2, 30) },
      { no: 2, name: '2区', leg: 'out', trait: 'エース区間', weights: [{ ability: 'speed', weight: 0.5 }, { ability: 'stamina', weight: 0.5 }], secPerPoint: 2.5, baseSec: hms(1, 8, 0) },
      { no: 3, name: '3区', leg: 'out', trait: '海風のつなぎ', weights: [{ ability: 'speed', weight: 1 }], secPerPoint: 1.5, baseSec: hms(1, 1, 30) },
      { no: 4, name: '4区', leg: 'out', trait: '峠の上り。いちばん差がつく', weights: [{ ability: 'climb', weight: 1 }], secPerPoint: 4.0, baseSec: hms(1, 12, 30) },
      { no: 5, name: '5区', leg: 'back', trait: '峠の下り', weights: [{ ability: 'descent', weight: 1 }], secPerPoint: 2.5, baseSec: hms(1, 0, 0) },
      { no: 6, name: '6区', leg: 'back', trait: 'つなぎ。流れが決まる', weights: [{ ability: 'speed', weight: 1 }], secPerPoint: 1.5, baseSec: hms(1, 3, 0) },
      { no: 7, name: '7区', leg: 'back', trait: 'いちばん長い区間', weights: [{ ability: 'stamina', weight: 1 }], secPerPoint: 2.5, baseSec: hms(1, 13, 0) },
      { no: 8, name: '8区', leg: 'back', trait: 'アンカー。シード権争い', weights: [{ ability: 'nerve', weight: 0.5 }, { ability: 'stamina', weight: 0.5 }], secPerPoint: 2.0, baseSec: hms(1, 9, 0) },
    ],
    baseFit: 50, // 区間の差（秒）＝ −係数 ×（適性 − これ）＋ 役の秒数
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
    // 企画書6節「ライバル15校」。力は弱い校から weakest、weakest ＋ step、…（45〜80）
    rivals: {
      count: 15,
      weakest: 45,
      step: 2.5,
      yearSpread: 3, // 校の力の、毎年のぶれ（標準偏差。前の年は引きずらない）
      sectionSpread: 7, // 区間の適性の、校の力からのぶれ（標準偏差）
      nerve: 50, // 役のスピンで使う本番力（声なし）
    },
    seedRank: 8, // シード権：総合がこの順位以内
    // 繰り上げスタート：襷を渡すときに先頭から limitSec 以上遅れていたら、次の区間に付く。
    // exemptSections は数えない「次の区間」（4区から5区は翌日の出発）
    handoff: { limitSec: 480, exemptSections: [5] },
    // 記録の最初の値：この適性・この役で走ったときの区間のタイム。企画書6節の表の時刻はここには持たず、
    // 区間のタイムと同じ式で出す（係数や役の秒数を動かしたとき、記録だけが古い値で残らないように）
    firstRecord: { fit: 80, tier: 'blaze' },
  };

  // 声かけ（企画書5節「声かけ」の表）。weightTimes は役の重みの倍率（書いていない役は1倍。key は race.tiers）
  const call = {
    max: 3, // 1大会に使える回数
    kinds: [
      { key: 'push', label: '行け！', note: '本番力A以上に。低いと大失速しやすい', weightTimes: { brake: 14, fast: 3, blaze: 3 } },
      { key: 'calm', label: '落ち着け', note: '大失速しない。本番力D以下に', weightTimes: { brake: 0, fast: 0.5, blaze: 0.5 } },
    ],
  };

  // =========================================================================
  // 自動プレイの決め方の数（docs/backlog.md「自動プレイの決め方」の表）。遊ぶ人の規則には使わない
  // =========================================================================
  const sim = {
    push: { fromSection: 1 }, // いつも「行け！」：この区間から、使える回数だけ続けて
    // 使い分け：首位で calm.fromSection 区からあとなら「落ち着け」。
    // 2位以下で push.fromSection 区からあと、次の走者の本番力が push.minNerve 以上なら「行け！」（ほかの条件は表のとおり）
    smart: { calm: { fromSection: 6 }, push: { fromSection: 2, minNerve: 40 } },
  };

  Dopa.config = {
    version,
    storage,
    abilities,
    abilityKeys,
    ranks,
    player,
    reel,
    game,
    modes,
    member,
    recruit,
    train,
    school,
    contract,
    prestige,
    qualifier,
    race,
    call,
    sim,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
