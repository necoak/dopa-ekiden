'use strict';
// ドパ襷のゲームの数値。企画書 docs/game-design.md の表と1対1で対応させる。
// コードに数値を直書きしない（CLAUDE.md「コードの決まり」）。どの表から来た値かをコメントに書く。
//
// テンプレートの見本のゲーム（能力3つ・10スピンで総合を目標まで上げる）の値です。
// 新しいゲームでは、このファイルを企画書に合わせて書き直す。値を動かすのは node tools/sim.mjs で
// 不変条件（企画書「バランス設計」）を測りながら。規則の形（式そのもの）を変えるときはPOの判断が要る。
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
    maxRecords: 20, // 名鑑に残す数。超えたら古い順に消す
  };

  // =========================================================================
  // 能力（企画書「能力」）。1能力＝リール1本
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

  // 選手の作成（企画書「選手作成」）
  const player = {
    startAbility: [10, 25], // 初期能力の幅（両端を含む）
    abilityCap: 100, // 能力の上限
    nameMaxLength: 8,
    defaultName: 'ドパ太郎', // 名前を入れなかったとき
  };

  // =========================================================================
  // スロット（企画書「スロットの役」）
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

  // 1プレイの長さ（企画書「基本ゲームループ」）
  const game = {
    turns: 10, // スピンの回数
    goalTotal: 45, // 最後の総合（全能力の平均。切り捨て）がこれ以上ならクリア
  };

  // =========================================================================
  // 難易度モード（企画書「難易度モード」）
  // =========================================================================
  const modes = [
    { key: 'normal', label: '通常', hugeMultiplier: 1.0, note: '当たりは控えめ' },
    { key: 'easy', label: '接待', hugeMultiplier: 3.0, note: '特大以上が3倍出る' },
  ];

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
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
