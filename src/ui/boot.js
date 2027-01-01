// 起動：URL の引数を読み、最初の画面を出して、html[data-ready] を立てる（docs/api.md 9節）。order.json のいちばん後ろに置く。
(function () {
  'use strict';
  var ui = globalThis.Dopa.ui;

  // ?screen= と ?preset= の画面を開く。引数がなければタイトル
  function open(root) {
    var want = ui.params.screen || 'title';
    var known = ui.findScreen(want) !== null;
    var name = known ? want : 'title';
    var seed = ui.previewSeed();
    var opening = ui.findScreen(name);
    if (ui.params.preset) {
      opening = (opening.presets || []).filter(function (p) { return p.preset === ui.params.preset; })[0];
      if (!opening) throw new Error('知らない見本: ' + name + ':' + ui.params.preset);
      document.documentElement.setAttribute('data-preset', ui.params.preset);
    }
    // 見本なしの画面に ?seed=N を付けたら、見本を探さず、そのシードの契約を見せる
    if (opening.sample) {
      if (ui.params.preset || ui.fixedSeed() === null) ui.sample.open(opening.sample);
      else if (opening.seeded) opening.seeded(seed);
      else ui.sample.phase(name, seed);
    }
    var local = opening.open ? opening.open(seed) : null;
    ui.show(name, local, opening.hold ? ui.sample.hold(opening.hold, opening.sample.ai) : null);
    if (opening.after) opening.after(root);
    if (!known) root.setAttribute('data-screen-unknown', want);
  }

  function boot() {
    var html = document.documentElement;
    ui.params = ui.readParams();
    if (ui.params.guarded) ui.store.disable();
    var failure = null;
    try {
      open(document.getElementById('app'));
      html.setAttribute('data-ready', '1');
    } catch (e) {
      html.setAttribute('data-ready', 'error');
      html.setAttribute('data-error', String(e && e.message ? e.message : e));
      failure = e;
    }
    // 画面の描画で例外が出ても自己テストは走らせ、結果を DOM に残す（src/ui/selftest.js。検査用の1枚にだけ入る）
    if (ui.params.selftest && typeof ui.runSelfTest === 'function') ui.runSelfTest();
    if (failure) throw failure;
  }

  if (globalThis.document) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else boot();
  }
})();
