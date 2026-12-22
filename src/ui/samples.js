// 見本の作り方：エンジンを最初から進めて、目当ての局面を用意する（docs/backlog.md「見本の決まり」）。state は書き換えない。
// 画面のファイルの open と presets から使う。
//   ui.sample.reach({ seed, until: function (view) { return …; }, ai: { lineup: 'auto' } })
//   - until が真になった最初の所で止め、ui.app.state に置く。until が読むのは view だけ
//   - ai は、いつもの決め方（下の AI）から変える所だけを渡す。なければ省く。school も、おまかせから変えるときだけ
//   - 周回で残るもの（profile）は、空から始める。ui.sample.career([シード, …], o) は、その契約を続けて終えたあとに o を進める
// 進め方は本物と同じ（ui.begin と ui.step）なので、続き（run）と profile も、遊んだときと同じになる。見本の URL では何も書かれない
// 演出の途中で止める見本は、open で押す前まで進め、hold: { beat, step, ai } を添える（次の1回は、決め方のとおりに押す）
// 局面の画面の open（見本なし）は ui.sample.phase('局面の名前', seed)。そのシードで最初に着いた所を見せる（?seed=N も同じ）
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;

  // docs/backlog.md「見本の決まり」の決め方（Dopa.sim.choose に渡す）
  var AI = { recruit: 'rumor', policy: 'random', lineup: 'fit', call: 'none' };

  var sample = {};

  function play(o) {
    var ai = Object.assign({}, AI, o.ai);
    ui.begin({ seed: o.seed, mode: Dopa.config.modes[0].key, school: o.school || Dopa.engine.suggestSchool(o.seed) });
    for (;;) {
      if (o.until(Dopa.engine.view(ui.app.state))) return;
      var action = Dopa.sim.choose(ui.app.state, ai);
      if (!action) throw new Error('シード ' + o.seed + ' では、見せたい局面に着きません');
      ui.step(action);
    }
  }

  sample.reach = function (o) {
    sample.career([], o);
  };

  sample.career = function (seeds, o) {
    ui.app.profile = Dopa.save.emptyProfile();
    seeds.forEach(function (seed) {
      play({ seed: seed, until: function (view) { return view.phase === 'contract'; } });
    });
    if (o) play(o);
  };

  sample.phase = function (phase, seed) {
    sample.reach({ seed: seed, until: function (view) { return view.phase === phase; } });
  };

  // いまの局面から1回押して、段 o.beat（の o.step 番目）で止めた cue（motion.js）
  sample.hold = function (o) {
    return ui.motion.hold(Dopa.sim.choose(ui.app.state, Object.assign({}, AI, o.ai)), o.beat, o.step);
  };

  ui.sample = sample;
})();
