// 本番の窓で走る人の絵（自作のSVG）。見た目（色・姿勢）は src/styles/race-runner.css。
// 手足は関節ごとの入れ子で、どの部分も「関節から真下にのばした形」で描いてある。姿は、関節の角度（CSS の rotate）だけで決まる。
//   .fig-body（体の上下）> .fig-upper（腰から上。腰で前に倒れる）・.thigh（腰）> .shank（ひざ）> .shoe（足首）、.arm（肩）> .fore（ひじ）
//   奥の手足には .far が付く。正の角度は後ろへ、負の角度は前へ（右を向いて走っている）
// 動かすときは、同じ関節に @keyframes を付けるだけでよい（要素を足さない。#app[data-running] の中にだけ書く）
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;

  // 決まった絵の文字列 → 要素（使うたびに写しを作る）。渡してよいのは、この絵のような、コードに書いた文字だけ
  // （人が打った文字は入れない）。SVG の名前空間の URL を書かずに済むように、HTML として読ませる
  var drawn = {};
  ui.drawing = function (key, markup) {
    if (!drawn[key]) {
      var holder = document.createElement('template');
      holder.innerHTML = markup;
      drawn[key] = holder.content.firstChild;
    }
    return drawn[key].cloneNode(true);
  };

  function at(x, y, inner) {
    return '<g transform="translate(' + x + ' ' + y + ')">' + inner + '</g>';
  }
  function joint(name, inner) {
    return '<g class="' + name + '">' + inner + '</g>';
  }
  function path(cls, d) {
    return '<path class="' + cls + '" d="' + d + '"/>';
  }

  // 腰は (0, 0)、地面は y = 47。もも22・すね21・上腕14・前腕12
  function leg(far) {
    return joint(far ? 'thigh far' : 'thigh',
      at(0, 22, joint('shank',
        path('skin', 'M-3.5 -1.5C-6.2 4 -5.4 10 -2.3 20L2 20C2.9 13 3.9 6 3.4 -1.5Z') +
        path('sock', 'M-2.9 15.6L2.5 15.6L2.3 20.5L-2.6 20.5Z') +
        at(0, 21, joint('shoe', path('shoe-top', 'M-3.8 -2.4C-1.8 -1.4 .8 -1.6 2.4 -2.8C4 -.6 7.8 -.2 9.6 1.8C10.4 2.8 10 3.4 9.2 3.4L-3.9 3.4C-5.2 1.6 -4.8 -1 -3.8 -2.4Z') +
          path('sole', 'M-4.6 2.5L10.1 2.5C10.3 3.6 9.8 4.2 9 4.2L-3.8 4.2C-4.4 3.8 -4.6 3.2 -4.6 2.5Z'))))) +
      path('skin', 'M-6 -1C-6.4 8 -4.8 16 -3.6 22.4C-2.6 24.8 2.8 24.8 3.6 22.4C4.8 15 6 8 5.8 -1Z') +
      path('pants', 'M-7.2 -3.5C-8 3 -8 8 -7.6 12.4C-3 14 3 13.6 7.2 11.6C7.4 6 7.2 1 6.6 -3.5Z'));
  }
  function arm(far) {
    return at(-0.6, -25.5, joint(far ? 'arm far' : 'arm',
      at(0, 13.4, joint('fore',
        path('sleeve', 'M-2.6 -1C-2.9 4 -2.2 8 -1.6 12L1.6 12C2.3 7 2.8 3 2.5 -1Z') +
        '<ellipse class="hand" cx=".3" cy="13.4" rx="2.7" ry="3"/>')) +
      path('skin', 'M-3.3 -1.6C-3.8 5 -3 10 -2.5 13.6C-1.6 15.6 1.8 15.6 2.5 13.6C3.2 9 3.6 4 3.2 -1.6C2 -4 -2 -4 -3.3 -1.6Z')));
  }
  var TORSO = path('pants', 'M-7.2 -3.8L6.9 -3.8C7.4 -.4 7 2.6 6 4.4L-6.6 4.4C-7.8 2 -7.8 -1 -7.2 -3.8Z') +
    path('skin', 'M-2.6 -27L-1.4 -35L4.8 -35.6L4.4 -27Z') +
    path('top', 'M-7.3 -2.6C-7.6 -9 -8.6 -18 -7 -26.2C-6 -29.4 -3.8 -30.6 -2 -30.4C-.6 -28.6 2.4 -28.4 4 -30C6 -29 7.6 -26 8 -21.6C8.4 -15 7.4 -8 7.1 -2.6Z') +
    path('top-shade', 'M-7.3 -2.6C-7.6 -9 -8.6 -18 -7 -26.2C-6.4 -28 -5.4 -29.4 -4.2 -30C-5.6 -20 -4.8 -10 -3.4 -2.6Z');
  // 襷：前の肩から後ろの腰へ斜めに。端は腰の後ろで風になびく
  var BAND = path('tasuki', 'M1.6 -29.4C3 -29.2 3.6 -29.6 4.4 -30.2C6 -29.4 7.2 -27.6 7.7 -25.2C4 -16.6 -1 -9.6 -7.4 -3.4C-7.5 -6.4 -7.8 -9 -8.1 -12C-3.6 -17 -.4 -22.6 1.6 -29.4Z') +
    joint('tail', path('tasuki', 'M-7 -8.6C-11 -8 -13.4 -10.4 -17.4 -9.4C-19.4 -9 -20.6 -8 -22 -8.6L-21 -3.2C-18.6 -3 -17.4 -4.6 -15 -4.4C-12 -4 -10.6 -2.4 -7 -3Z'));
  var HEAD = joint('skull',
    path('skin', 'M-1.6 -42.4C-1.6 -48 1.6 -50.6 5 -50.4C8.6 -50.2 10.4 -47.6 10.5 -44.8C10.8 -43.4 12 -42.4 12 -41.8C12 -41.2 11 -41 10.8 -40.8C10.8 -38.8 10.4 -35.6 8.4 -34.8C6 -34.2 2.6 -34.4 .6 -36.6C-1 -38.2 -1.6 -40.4 -1.6 -42.4Z') +
    path('hair', 'M10.4 -45.6C8.6 -45.4 6.4 -46 5 -47C5 -45 3.6 -43.6 2.4 -43C2.2 -41.4 1.6 -39.6 .8 -38.4C-.4 -37.8 -1.6 -37.6 -2.6 -37.8C-5 -41.4 -5.2 -46.6 -2.6 -49.8C.4 -53.4 6 -53.8 9 -51.2C10.8 -49.6 11 -47.4 10.4 -45.6Z') +
    '<ellipse class="ear" cx="2" cy="-41.4" rx="1.4" ry="2"/><ellipse class="eye" cx="8.6" cy="-42.6" rx=".7" ry="1.2"/>');
  var FIGURE = '<svg class="figure" viewBox="-38 -54 76 102" aria-hidden="true" focusable="false">' +
    '<ellipse class="shade" cx="-2" cy="47" rx="21" ry="2.6"/>' +
    joint('fig-body', joint('fig-upper', arm(true)) + leg(true) + leg(false) + joint('fig-upper', TORSO + BAND + HEAD + arm(false))) + '</svg>';

  // 走者の絵。pose：'set'（スタートの構え）・'run1'〜'run3'（走っている。足の運びが違う）・'fall'（片ひざと手を地面に）・'stuck'（ひざに手）。
  // color：襷の色の key（自分の大学だけ。なければ、ほかの校の地味な1色）
  ui.raceRunner = function (pose, color) {
    return el('span', { class: 'fig', 'data-pose': pose, 'data-sash': color || null }, [ui.drawing('runner', FIGURE)]);
  };
})();
