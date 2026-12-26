// 見本の作り方：エンジンを最初から進めて、目当ての所を用意する。state は書き換えない（docs/api.md 9節「画面の見本」）。
// 見本は「見せたいものの条件」と「控えのシード」で書く。画面のファイルでの書き方（見本なしの画面にも、見本にも付けられる）：
//   sample: {
//     what: '4年目に総合優勝',              // 見せたいもの（合わないときの知らせに使う）
//     seed: 11,                             // 控えのシード。契約を続けて終えたあとを見せるなら seeds: [1, 2, 3]（最後の契約を until で止める）
//     until: function (view) { … },         // 止まる所。真になる所ごとに want を見て、両方が真になった最初の所で止める。省いたら契約の終わり
//     want: function (view, before, kept) { … },   // 見せたいものがそろっているか。省いたら until だけ
//     press: true,                          // 止まった所から1回押した「あと」の view で want を見る（演出の途中で止める見本）。before は押す前の view
//     ai: { lineup: 'auto' }, school,       // いつもの決め方（下の AI）・おまかせの大学から、変えるときだけ（seeds なら、最後の契約）
//     past: { recruit: 'advised' },         // seeds の、最後より前の契約の決め方。いつもの決め方から変えるときだけ
//   }
//   - until・want が読むのは view だけ。kept（周回で残るものの profileView）は seeds のときに入る
//   - 順位・秒差・大学名などの「ちょうどの値」を条件にしない（数値を変えるたびに書き直すことになる）
// 控えのシードで条件に合えば、それを使う。だめなら1から順に探し、最初に合ったものを使う（同じビルドなら、いつも同じ）。
// 探したときは <html data-sample-seed="見つけたシード"> が立つ。開くのが遅くなるので、終わる前に控えに書き写す。
// 自己テストの「見本の条件」は、同じ条件を ui.sample.fits で見る（条件を2か所に書かない）
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;

  // docs/backlog.md「見本の決まり」の決め方（Dopa.sim.choose に渡す）
  var AI = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
  // 探すのをあきらめるまでに、エンジンを進める回数（1契約は約160回。およそ280契約ぶん）
  var STEPS = 45000;

  var found = new Map(); // sample → { seeds, at: 最後の契約で、始めから何回進めた所か }

  // 控えのシードでは条件に合わず、探し直したもの：[{ what, seeds }]（自己テストが使うものも入る）
  var sample = { moved: [] };
  // 弱い並びの決め方。襷が途切れるほどおくれる場面は、ふつうの決め方では、まず出ない
  sample.WEAK = { recruit: 'random', lineup: 'random' };
  // 強い決め方（どの選びも、おすすめのまま）。優勝・区間賞・首位は、ふつうの決め方では、まれ
  sample.STRONG = { recruit: 'advised', place: 'advised', menu: 'advised', lineup: 'advised', call: 'advised' };

  function choose(state, ai) {
    return Dopa.sim.choose(state, Object.assign({}, AI, ai));
  }
  function atEnd(view) {
    return view.phase === 'contract';
  }

  // ---- 探す（画面の状態 ui.app には触らない） ----

  // 重い項目を、読まれたときに作る view（中身は同じ）。1契約は10年あるので、ふつうの view で全部の局面を見ると、開くのが遅い
  function glance(state) {
    return Dopa.engine.view(state, { lazy: true });
  }

  // state（と profile）で、o の条件に合うか
  function matches(o, state, profile) {
    var view = glance(state);
    if (!(o.until || atEnd)(view)) return false;
    if (!o.want) return true;
    var after = o.press ? glance(Dopa.engine.apply(state, choose(state, o.ai)).state) : view;
    return o.want(after, o.press ? view : null, o.seeds ? Dopa.save.profileView(Dopa.save.settle(profile, state)) : null) === true;
  }

  function create(seed, profile, school) {
    return Dopa.engine.create({ seed: seed, mode: Dopa.config.modes[0].key, school: school || Dopa.engine.suggestSchool(seed), carry: Dopa.save.carry(profile) });
  }

  // seeds の契約を続けて、最後の契約で条件に合う所まで進める → 進めた回数。合う所がなければ -1。count：進めるたびに呼ぶ
  function walk(o, seeds, count) {
    var profile = Dopa.save.emptyProfile();
    for (var i = 0; i < seeds.length; i++) {
      var last = i === seeds.length - 1;
      var state = create(seeds[i], profile, last && o.school);
      for (var at = 0; ; at++) {
        if (last && matches(o, state, profile)) return at;
        var action = choose(state, last ? o.ai : o.past);
        if (!action) break;
        state = Dopa.engine.apply(state, action).state;
        count();
      }
      profile = Dopa.save.settle(profile, state);
    }
    return -1;
  }

  function search(o) {
    var spare = o.seeds || [o.seed];
    var steps = 0;
    function count() { steps += 1; }
    var at = walk(o, spare, count);
    if (at >= 0) return { seeds: spare, at: at };
    for (var from = 1; steps < STEPS; from += spare.length) {
      var seeds = spare.map(function (_, i) { return from + i; });
      at = walk(o, seeds, count);
      if (at < 0) continue;
      sample.moved.push({ what: o.what, seeds: seeds });
      return { seeds: seeds, at: at };
    }
    throw new Error('見せたいもの（' + o.what + '）がそろうシードがありません（控え ' + spare.join() + ' と、1〜' + (from - 1) + 'を試した）');
  }

  // ---- 用意する。進め方は本物と同じ（ui.begin と ui.step）なので、続き（run）と profile も、遊んだときと同じになる ----

  // seed の契約を始め、stop(view, 進めた回数) が真になった所で止める
  function play(seed, stop, o) {
    ui.begin({ seed: seed, mode: Dopa.config.modes[0].key, school: o.school || Dopa.engine.suggestSchool(seed) });
    for (var at = 0; !stop(glance(ui.app.state), at); at++) {
      var action = choose(ui.app.state, o.ai);
      if (!action) throw new Error('シード ' + seed + ' では、見せたい局面に着きません');
      ui.step(action);
    }
  }

  // 契約を続けて終えたあと。周回で残るものは、空から始める。ai：いつもの決め方から変えるときだけ
  sample.career = function (seeds, ai) {
    ui.app.profile = Dopa.save.emptyProfile();
    seeds.forEach(function (seed) { play(seed, atEnd, { ai: ai }); });
  };

  // 条件に合う所を ui.app に用意する → 使ったシードの配列
  sample.find = function (o) {
    if (!found.has(o)) found.set(o, search(o));
    var hit = found.get(o);
    sample.career(hit.seeds.slice(0, -1), o.past);
    play(hit.seeds[hit.seeds.length - 1], function (_, at) { return at === hit.at; }, o);
    return hit.seeds;
  };

  // 画面か見本を開くとき（boot.js）。控えを使わなかったら、<html> に印を付ける
  sample.open = function (o) {
    var seeds = sample.find(o).join();
    if (seeds !== (o.seeds || [o.seed]).join()) document.documentElement.setAttribute('data-sample-seed', seeds);
  };

  // いま ui.app にあるものが、o の条件に合うか。before：演出の途中なら、押す前の view
  sample.fits = function (o, before) {
    var state = ui.app.state || ui.app.run;
    var view = state && Dopa.engine.view(state); // 契約を終えて、画面を離れたあとは null（読めるのは kept だけ）
    if (o.until && !o.until(before || view)) return false;
    return !o.want || o.want(view, before || null, o.seeds ? Dopa.save.profileView(ui.app.profile) : null) === true;
  };

  // o.seed の契約を、o.until が真になる所まで進める（探さない。着かなければ例外）
  sample.reach = function (o) {
    ui.app.profile = Dopa.save.emptyProfile();
    play(o.seed, o.until, o);
  };

  // そのシードで、局面 phase に最初に着いた所（?seed=N）
  sample.phase = function (phase, seed) {
    sample.reach({ seed: seed, until: function (view) { return view.phase === phase; } });
  };

  // いまの局面から1回押して、段 o.beat（の o.step 番目）で止めた cue（motion.js）。ai：次の1回の決め方
  sample.hold = function (o, ai) {
    return ui.motion.hold(choose(ui.app.state, ai), o.beat, o.step);
  };

  ui.sample = sample;
})();
