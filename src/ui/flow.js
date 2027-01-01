// 進行：画面の登録と切り替え、契約の始まり、操作をエンジンに渡して次の画面を出すところ。ゲームのルールは持たない。
//
// 画面のファイル（screen-*.js）は、読み込みのときに登録する：
//   ui.registerScreen('名前', {
//     render(local, cue) → 要素,    // local：その画面だけの途中の状態（選んだ札など）。書き換えたら ui.redraw()。cue：演出の途中だけ（motion.js）
//     sample,                       // ?screen=名前 で開くとき、ui.app に用意するもの（samples.js）。?seed=N が付いていたら、そのシードで、この局面に最初に着いた所
//     seeded(seed),                 // ?seed=N のとき、代わりに呼ぶもの（局面でない画面だけ）
//     open(seed) → local,           // 用意ができたあと、この画面だけの途中の状態を決める（なくてよい）
//     sheet(local) → 下から出す板,   // 開いているときだけ中身を返す（parts-choose.js。なくてよい）
//     presets: [{ preset: '見本の名前', sample, open(seed) → local, after(root) }],  // after：描いたあとにすること（下まで送るなど。なくてよい）
//   })
// 演出が終わっても動き続けるものがある画面（本番の走者の足）は、running: true を足す（#app[data-running] が付く）。
// 演出のある画面は、ほかに beats・steps と、見本の hold を足す（motion.js のはじめに書いてある）。
// 局面の画面は view.phase と同じ名前にする。登録すれば、その局面で自動で出る。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  var screens = {}; // 登録した順（listScreens の順＝撮る順）

  // state：エンジンの state。profile：周回で残るもの。run：続きから始める契約（この年の春の state）か null。
  // どれも中は読まない（読むのは ui.view()・ui.runView()・ui.profileView()）。
  // profile と run は、保存できない端末でも、開いているあいだはここにあるものを使う。unsaved：最後に書こうとして、書けなかった
  // cue：演出のいまの段（motion.js）。演出していないときは null
  // answered：答えた、本番の朝の2択（screen-race.js）。契約を作るか続きから始めると消える
  var app = { screen: null, local: {}, cue: null, answered: null, state: null, profile: Dopa.save.emptyProfile(), run: null, unsaved: false };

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
  // root の印を付けるか、消す
  function mark(root, name, value) {
    if (value) root.setAttribute(name, value);
    else if (root.getAttribute(name) !== null) root.removeAttribute(name);
  }

  // 終わらない動き（本番の走者の足など。docs/api.md 9節の data-running）を、動かしてよいか：
  // その動きのある画面（登録の running）で、動きを減らす設定でなく、このページで人が1回でも押したあと。
  // 描き直しても動きが最初に戻らないように、いまの時刻だけ先に進めておく（--clock を animation-delay に使う）
  var touched = false;
  function keepRunning(root) {
    var on = touched && !!app.screen && !!screens[app.screen].running && !globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
    mark(root, 'data-running', on && 'true');
    mark(root, 'style', on && '--clock: ' + -Math.round(performance.now()) + 'ms');
  }
  // window で聞く：演出のあいだの押しは、document で止まる（motion.js）
  if (globalThis.addEventListener) {
    globalThis.addEventListener('click', function (event) {
      if (touched || !event.isTrusted) return;
      touched = true;
      keepRunning(document.getElementById('app'));
    }, true);
  }

  // data-key が key の、押せるものにフォーカスを移す（板の後ろのものには移らない）
  function focusOn(root, key) {
    Array.prototype.some.call(root.querySelectorAll('[data-key]'), function (node) {
      if (node.getAttribute('data-key') !== key) return false;
      node.focus({ preventScroll: true });
      return document.activeElement === node;
    });
  }
  var opener = null; // 下から出す板を開く前に、フォーカスのあった所の key
  var sheetOpen = false;

  function draw() {
    var root = document.getElementById('app');
    var focused = document.activeElement && root.contains(document.activeElement) ? document.activeElement.getAttribute('data-key') : null;
    // 中だけが動く箱の、送った位置（下から出す板など）。描き直したあと、同じ名前の箱に戻す
    var kept = {};
    Array.prototype.forEach.call(root.querySelectorAll('[data-keep-scroll]'), function (n) { kept[n.getAttribute('data-keep-scroll')] = n.scrollTop; });
    root.textContent = '';
    root.setAttribute('data-screen', app.screen);
    mark(root, 'data-beat', app.cue && app.cue.name);
    mark(root, 'data-live', app.cue && app.cue.live && 'true');
    mark(root, 'aria-busy', app.cue && 'true'); // 読み上げは、演出が終わってから1回だけ
    keepRunning(root);
    root.appendChild(screens[app.screen].render(app.local, app.cue));
    var sheet = !app.cue && screens[app.screen].sheet && screens[app.screen].sheet(app.local); // 下から出す板（parts-choose.js）
    if (sheet) ui.sheet.attach(root, sheet);
    Array.prototype.forEach.call(root.querySelectorAll('[data-keep-scroll]'), function (n) { n.scrollTop = kept[n.getAttribute('data-keep-scroll')] || 0; });
    if (app.local.profile) ui.profile.attach(root, app.local.profile); // 選手の詳細の板（screen-profile.js）。描き直しても開いたまま
    var turned = sheetOpen !== !!sheet;
    sheetOpen = !!sheet;
    if (sheet && turned) opener = focused;
    if (focused === null) return;
    focusOn(root, focused);
    if (root.contains(document.activeElement)) return;
    // 板が開いたら板の中へ、閉じたら開く前の所へ
    if (sheet) focusOn(root, 'sheet-close');
    else if (turned && opener !== null) focusOn(root, opener);
  }

  // ---- 連打よけ（docs/api.md 9節の tapGuard） ----
  // 進んだ直後の短い間、主ボタンと2回押しのボタンを人が押しても受け付けない（連打で次の画面を飛ばさない）。
  // 見た目は変えない。押す側は parts.button。よけている間に押しても、間は延びない
  var guardFrom = -Infinity;
  ui.tapGuard = {
    ms: 400,
    start: function () { guardFrom = performance.now(); },
    // この押しを受け付けないか。Enter・スペースの押しも isTrusted。自己テストの click() は false なので、いつも通す
    blocks: function (event) {
      return !!event && event.isTrusted && performance.now() - guardFrom < ui.tapGuard.ms;
    },
  };

  // 画面を替える（いちばん上から見せる）。同じ画面のまま局面が進むとき（スピンなど）も、ここを通る。
  // cue を渡すと、演出の段の見た目で出す。渡さなければ、前の演出はここで片付く
  ui.show = function (name, local, cue) {
    var opening = app.screen === null; // ページを開いて最初の画面。すぐに押せる
    app.screen = name;
    app.local = local || {};
    app.cue = cue || null;
    if (document.activeElement) document.activeElement.blur(); // 前の画面のボタンのフォーカスを持ち込まない
    draw();
    globalThis.scrollTo(0, 0);
    if (!opening) ui.tapGuard.start(); // 描き終わってから数える（描くのが遅い端末でも、間が短くならない）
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

  // ---- 保存（docs/api.md 8節「UI の手順」）。書くのは、契約の始まり・翌年の春・契約の終わりに着いたときだけ ----

  // 開いたときに読む → 壊れていて、捨てたか直した所があったか
  ui.restore = function () {
    var kept = ui.store.load();
    app.profile = kept.profile;
    app.run = kept.run;
    return kept.broken;
  };

  function save() {
    app.unsaved = !ui.store.save({ profile: app.profile, run: app.run });
  }

  // 契約を作る（書かない）：{ seed, mode, school: { name, color } }
  ui.create = function (o) {
    app.answered = null;
    app.state = Dopa.engine.create({ seed: o.seed, mode: o.mode, school: o.school, carry: Dopa.save.carry(app.profile) });
  };

  // 契約を始める。前の続きは、ここで消える
  ui.begin = function (o) {
    ui.create(o);
    app.run = Dopa.save.checkpoint(app.state);
    save();
  };

  // 操作を1つ渡す → イベント。年の区切りか契約の終わりに着いたら、残して書く
  ui.step = function (action) {
    var done = Dopa.engine.apply(app.state, action);
    app.state = done.state;
    if (action.type === 'next') keep();
    return done.events;
  };

  function keep() {
    var spring = Dopa.save.checkpoint(app.state);
    if (spring) {
      app.run = spring;
    } else if (Dopa.engine.view(app.state).phase === 'contract') {
      app.profile = Dopa.save.settle(app.profile, app.state);
      app.run = null;
    } else {
      return;
    }
    save();
  }

  // 続きから（書かない）
  ui.resume = function () {
    app.answered = null;
    app.state = app.run;
    ui.showState();
  };

  // 「続きから」の1行。続きがなければ null。?name=long のときは大学名だけを差し替える
  ui.runView = function () {
    var run = Dopa.save.runView(app.run);
    return run && ui.longName.on() ? ui.longName.applyRun(run) : run;
  };

  // 周回で残るものの、画面が読む形。?name=long のときは名前だけを差し替える
  ui.profileView = function () {
    var kept = Dopa.save.profileView(app.profile);
    return ui.longName.on() ? ui.longName.applyProfile(kept) : kept;
  };

  // 画面が読む形。?name=long のときは名前だけを差し替える
  ui.view = function () {
    var view = Dopa.engine.view(app.state);
    return ui.longName.on() ? ui.longName.apply(view) : view;
  };

  // いまの局面の画面を出す（局面と画面は同じ名前。docs/api.md 4節）
  ui.showState = function () {
    ui.show(Dopa.engine.view(app.state).phase);
  };

  // 操作を1つ渡して、次の画面を出す。event：押したときのもの。人が押したときだけ、演出を通る（motion.js）
  ui.act = function (action, event) {
    var before = event && event.isTrusted ? ui.view() : null;
    var events = ui.step(action);
    if (before && ui.motion.play(before, events)) return;
    ui.showState();
  };

  // 契約を手放してタイトルへ（run は残る。書かない）
  ui.toTitle = function () {
    app.state = null;
    ui.show('title');
  };

  ui.app = app;
})();
