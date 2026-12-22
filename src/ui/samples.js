// 見本の作り方：エンジンを最初から進めて、目当ての局面を用意する（docs/backlog.md「見本の決まり」）。state は書き換えない。
// 画面のファイルの open と presets から使う。
//   ui.sample.reach({ seed, until: function (view) { return …; }, ai: { lineup: 'auto' } })
//   - until が真になった最初の所で止め、ui.app.state に置く。until が読むのは view だけ
//   - ai は、いつもの決め方（下の AI）から変える所だけを渡す。なければ省く
// 局面の画面の open（見本なし）は ui.sample.phase('局面の名前', seed)。そのシードで最初に着いた所を見せる（?seed=N も同じ）
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;

  // docs/backlog.md「見本の決まり」の決め方（Dopa.sim.choose に渡す）
  var AI = { recruit: 'rumor', policy: 'random', lineup: 'fit', call: 'none' };

  var sample = {};

  sample.reach = function (o) {
    var ai = Object.assign({}, AI, o.ai);
    ui.create({ seed: o.seed, mode: Dopa.config.modes[0].key, school: Dopa.engine.suggestSchool(o.seed) });
    for (;;) {
      if (o.until(Dopa.engine.view(ui.app.state))) return;
      var action = Dopa.sim.choose(ui.app.state, ai);
      if (!action) throw new Error('シード ' + o.seed + ' では、見せたい局面に着きません');
      ui.app.state = Dopa.engine.apply(ui.app.state, action).state;
    }
  };

  sample.phase = function (phase, seed) {
    sample.reach({ seed: seed, until: function (view) { return view.phase === phase; } });
  };

  ui.sample = sample;
})();
