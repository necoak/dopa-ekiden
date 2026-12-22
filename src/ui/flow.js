// 進行：画面の登録と切り替え、契約の始まり、操作をエンジンに渡して次の画面を出すところ。ゲームのルールは持たない。
//
// 画面のファイル（screen-*.js）は、読み込みのときに登録する：
//   ui.registerScreen('名前', {
//     render(local) → 要素,         // local：その画面だけの途中の状態（選んだ札など）。書き換えたら ui.redraw()
//     open(seed) → local,           // ?screen=名前 で開くとき。局面の画面は、ここで ui.app.state を用意する
//     presets: [{ preset: '見本の名前', open(seed) → local, after(root) }],  // after：描いたあとにすること（下まで送るなど。なくてよい）
//   })
// 局面の画面は view.phase と同じ名前にする。登録すれば、その局面で自動で出る（まだない局面は、仮の play が出る）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  var screens = {}; // 登録した順（listScreens の順＝撮る順）

  // state：エンジンの state（中は読まない。読むのは ui.view()）。profile：周回で残るもの（保存から読むのは M3）
  var app = { screen: null, local: {}, state: null, profile: Dopa.save.emptyProfile() };

  // ---- 画面の登録 ----
  ui.registerScreen = function (name, def) {
    screens[name] = def;
  };
  ui.findScreen = function (name) {
    return Object.prototype.hasOwnProperty.call(screens, name) ? screens[name] : null;
  };
  ui.listScreens = function () {
    return Object.keys(screens);
  };
  ui.listPresets = function () {
    var out = [];
    ui.listScreens().forEach(function (name) {
      (screens[name].presets || []).forEach(function (p) { out.push({ screen: name, preset: p.preset }); });
    });
    return out;
  };

  // ---- 描く ----
  function draw() {
    var root = document.getElementById('app');
    var focused = document.activeElement && root.contains(document.activeElement) ? document.activeElement.getAttribute('data-key') : null;
    root.textContent = '';
    root.setAttribute('data-screen', app.screen);
    root.appendChild(screens[app.screen].render(app.local));
    if (focused === null) return;
    Array.prototype.some.call(root.querySelectorAll('[data-key]'), function (node) {
      if (node.getAttribute('data-key') !== focused) return false;
      node.focus({ preventScroll: true });
      return true;
    });
  }

  // 画面を替える（いちばん上から見せる）
  ui.show = function (name, local) {
    app.screen = name;
    app.local = local || {};
    if (document.activeElement) document.activeElement.blur(); // 前の画面のボタンのフォーカスを持ち込まない
    draw();
    globalThis.scrollTo(0, 0);
  };

  // 同じ画面を描き直す（見ている位置とフォーカスは動かさない）
  ui.redraw = draw;

  // ---- 遊びの進行 ----

  // 「はじめる」のたびに新しいシード。?seed= があればそれ（数でなければ既定のシード）
  var DEFAULT_SEED = 1; // ?screen= で開くときのシード（ゲームの数値ではない）
  ui.fixedSeed = function () {
    var raw = ui.params.seed;
    if (raw === null || raw === '') return null;
    return Number.isFinite(Number(raw)) ? Number(raw) : DEFAULT_SEED;
  };
  ui.previewSeed = function () {
    var fixed = ui.fixedSeed();
    return fixed === null ? DEFAULT_SEED : fixed;
  };
  ui.newSeed = function () {
    var fixed = ui.fixedSeed();
    return fixed === null ? Math.floor(Math.random() * 4294967296) : fixed;
  };

  // 契約を作る（画面は替えない）：{ seed, mode, school: { name, color } }
  ui.create = function (o) {
    app.state = Dopa.engine.create({ seed: o.seed, mode: o.mode, school: o.school, carry: Dopa.save.carry(app.profile) });
  };

  // 画面が読む形。?name=long のときは名前だけを差し替える
  ui.view = function () {
    var view = Dopa.engine.view(app.state);
    return ui.longName.on() ? ui.longName.apply(view) : view;
  };

  // いまの局面の画面を出す。その名前の画面がまだなければ play。play しかなく、出せる操作もなければ契約の終わりなので title
  ui.showState = function () {
    var phase = Dopa.engine.view(app.state).phase;
    if (ui.findScreen(phase)) ui.show(phase);
    else if (Dopa.engine.actions(app.state).length) ui.show('play');
    else ui.toTitle();
  };

  // 操作を1つ渡して、次の画面を出す
  ui.act = function (action) {
    app.state = Dopa.engine.apply(app.state, action).state;
    ui.showState();
  };

  ui.toTitle = function () {
    app.state = null;
    ui.show('title');
  };

  ui.app = app;
})();
