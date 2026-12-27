// 下から出す板（parts-choose.js の ui.sheet と、選手の詳細 screen-profile.js）の、どの画面でも同じ約束の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  // 画面 → 板を開く物の data-key（前から合うもの）。2つめがあれば、開いた板の中から、もう1枚を重ねる
  var DOORS = {
    recruit: [['table']],
    train: [['member-'], ['table', 'row-']],
    entry: [['slot-'], ['table']],
    result: [['table']],
    race: [['log-open']],
  };
  var WAYS = {
    '「とじる」': function (back) { back.querySelector('[data-primary]').click(); },
    '板の外': function (back) { back.click(); },
    Esc: function () { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }, // フォーカスが、板の中になくても
  };

  function top(ctx) { return ctx.root.querySelector('.sheet-back'); }
  // いちばん上の板のほかは、全部押せないか（板がなければ、どれも押せるか）
  function layered(ctx) {
    var layers = Array.prototype.slice.call(ctx.root.children);
    return layers.every(function (n, i) { return n.hasAttribute('inert') === (!!top(ctx) && i > 0); }) && (!top(ctx) || layers[0] === top(ctx));
  }

  ui.registerSelfTest('下から出す板：「とじる」・板の外・Esc で1枚ずつ閉じ、いつも連打よけが始まる。後ろは、板のあるあいだだけ押せない', kit.restoring(function (ctx) {
    var name = ui.app.screen;
    if (!DOORS[name] || ctx.params.preset) return { ok: true, detail: ctx.params.preset ? '見本なしの画面で見る' : '板のない画面' };
    var guard = ui.tapGuard;
    var start = guard.start;
    var starts = 0;
    guard.start = function () { starts++; start(); };
    function shut(way, where) {
      starts = 0;
      WAYS[way](top(ctx));
      return !starts ? where + 'を' + way + ' で閉じたあと、続けて押した主ボタンが効く' : !layered(ctx) ? where + 'を' + way + ' で閉じたあとの、押せる所が違う' : '';
    }
    try {
      for (var d = 0; d < DOORS[name].length; d++) {
        for (var way in WAYS) {
          var keys = DOORS[name][d];
          for (var k = 0; k < keys.length; k++) {
            ctx.root.querySelector((k ? '.sheet-back ' : '') + '[data-key^="' + keys[k] + '"]').click();
            if (!top(ctx) || !layered(ctx)) return keys[k] + ' で板が開かないか、後ろが押せる';
          }
          // 板の中の顔から、選手の詳細を重ねる
          var under = top(ctx);
          var face = under.querySelector('[data-key^="face-"]');
          if (face) {
            face.click();
            if (top(ctx) === under || !layered(ctx)) return keys + ' の板から、詳細が開かないか、後ろが押せる';
            var bad = shut(way, keys + ' の上の詳細');
            if (bad) return bad;
            if (top(ctx) !== under) return way + ' で、下の板まで閉じた';
          }
          for (k = keys.length; k > 0; k--) {
            bad = shut(way, keys[k - 1] + ' の板');
            if (bad) return bad;
            if (kit.all(ctx, '.sheet-back').length !== (k > 1 ? 1 : 0)) return way + ' で、板が1枚だけ閉じない';
          }
        }
      }
      return true;
    } finally {
      guard.start = start;
    }
  }));
})();
