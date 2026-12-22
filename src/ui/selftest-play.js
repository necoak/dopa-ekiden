// 仮の画面 play の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。T-205 で消す。
(function () {
  'use strict';
  var ui = globalThis.Dopa.ui;

  ui.registerSelfTest('プレイ：1行と主ボタン「進む」だけ', function (ctx) {
    var buttons = ctx.root.querySelectorAll('button');
    if (buttons.length !== 1) return 'ボタンが ' + buttons.length + ' 個（1個のはず）';
    if (!buttons[0].hasAttribute('data-primary')) return 'ボタンが主ボタンでない';
    return ctx.root.textContent === '作りかけの仮の画面です進む' || '文字が違う: ' + ctx.root.textContent;
  }, { screen: 'play' });
})();
