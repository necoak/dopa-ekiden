// 大学を決める画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
// 押して確かめる項目は、終わりに元の状態へ戻す（スクリーンショットを、開いたときの見た目で撮るため）。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;

  function test(name, fn) {
    ui.registerSelfTest('大学：' + name, fn, { screen: 'school' });
  }
  // fn を試したあと、開いたときの状態に戻す
  function restoring(fn) {
    return function (ctx) {
      var before = Object.assign({}, ui.app.local);
      try {
        return fn(ctx);
      } finally {
        ui.app.state = null;
        ui.show('school', before);
      }
    };
  }
  function input(ctx) {
    return ctx.root.querySelector('input[type="text"]');
  }
  function checked(ctx) {
    var on = ctx.root.querySelectorAll('input[type="radio"]:checked');
    return on.length === 1 ? on[0].value : on.length + '個';
  }
  function type(ctx, text) {
    input(ctx).value = text;
    input(ctx).dispatchEvent(new Event('input', { bubbles: true }));
  }
  function press(ctx, text) {
    Array.prototype.filter.call(ctx.root.querySelectorAll('button'), function (b) { return b.textContent === text; })[0].click();
  }

  test('ボタンは、もどる・おまかせ・この大学ではじめる。主ボタンは1つで、いちばん下', function (ctx) {
    var buttons = Array.prototype.slice.call(ctx.root.querySelectorAll('button'));
    var texts = buttons.map(function (b) { return b.textContent; }).join('、');
    if (texts !== 'もどる、おまかせ、この大学ではじめる') return 'ボタンが違う: ' + texts;
    if (ctx.root.querySelectorAll('[data-primary]').length !== 1 || !buttons[2].hasAttribute('data-primary')) return '主ボタンが「この大学ではじめる」だけでない';
    var top = buttons[2].getBoundingClientRect().top;
    return ctx.root.querySelector('.body').getBoundingClientRect().bottom <= top && buttons[1].getBoundingClientRect().bottom <= top || '主ボタンがいちばん下でない';
  });

  test('開いたときの名前と色（見本 long は、上限いっぱいの大学名と白の襷）', function (ctx) {
    var long = ctx.params.preset === 'long';
    var school = Dopa.engine.suggestSchool(ui.app.local.seed);
    var name = long || ctx.params.name === 'long' ? ui.longName.school : school.name;
    var color = long ? 'white' : school.color;
    var length = Array.from(ui.longName.school).length;
    if (length !== Dopa.config.school.nameMaxLength) return '長い大学名の見本が ' + length + ' 文字';
    if (input(ctx).value !== name) return '名前が違う: ' + input(ctx).value;
    if (checked(ctx) !== color) return '色が違う: ' + checked(ctx);
    return document.activeElement !== input(ctx) || '入力欄に勝手にフォーカスが当たっている';
  });

  test('襷の色は config の全部が名前付きで並び、どれも違う色。選んだ札にだけ印が付く', function (ctx) {
    var labels = Array.prototype.map.call(ctx.root.querySelectorAll('.choice'), function (n) { return n.textContent; }).join('、');
    var want = Dopa.config.school.colors.map(function (c) { return c.label; }).join('、');
    if (labels !== want) return '並びが違う: ' + labels;
    var seen = {};
    Array.prototype.forEach.call(ctx.root.querySelectorAll('.choice .sash'), function (n) { seen[getComputedStyle(n).backgroundColor] = true; });
    if (Object.keys(seen).length !== Dopa.config.school.colors.length) return '色の種類が ' + Object.keys(seen).length;
    var marked = Array.prototype.filter.call(ctx.root.querySelectorAll('.choice .face'), function (n) { return getComputedStyle(n, '::after').content !== 'none'; });
    return marked.length === 1 && marked[0].parentElement.querySelector('input').checked || '印の付いた札が ' + marked.length + ' 個';
  });

  test('色を押すと、選びと名前の横の襷が替わる', restoring(function (ctx) {
    var other = ctx.root.querySelector('input[type="radio"]:not(:checked)').value;
    ctx.root.querySelector('input[value="' + other + '"]').click();
    var beside = ctx.root.querySelector('.name-field .sash').getAttribute('data-sash');
    return (checked(ctx) === other && beside === other) || other + ' を押したのに 選び ' + checked(ctx) + '、名前の横 ' + beside;
  }));

  test('「おまかせ」で名前と色が替わる（続けて10回）', restoring(function (ctx) {
    for (var i = 0; i < 10; i++) {
      var name = input(ctx).value;
      var color = checked(ctx);
      press(ctx, 'おまかせ');
      if (input(ctx).value === name || checked(ctx) === color) return (i + 1) + '回目で替わらない: ' + name + '・' + color;
    }
    return true;
  }));

  test('上限を超えた名前は切られる。名前は HTML として読まれない', restoring(function (ctx) {
    var max = Dopa.config.school.nameMaxLength;
    type(ctx, '𠮷'.repeat(max + 1));
    if (input(ctx).value !== '𠮷'.repeat(max)) return '切られていない: ' + input(ctx).value;
    type(ctx, '<b>a</b>');
    press(ctx, 'この大学ではじめる');
    if (ctx.root.querySelector('b')) return '名前がタグになっている';
    var got = ui.view().school.name;
    return ctx.params.name === 'long' || got === '<b>a</b>' || '渡った名前: ' + got;
  }));

  test('空白だけの名前で進むと、おまかせの名前と選んだ色で始まる', restoring(function (ctx) {
    var local = ui.app.local;
    type(ctx, ' 　');
    press(ctx, 'この大学ではじめる');
    if (ui.app.screen === 'school') return '進んでいない';
    var got = Dopa.engine.view(ui.app.state);
    var want = Dopa.engine.suggestSchool(local.seed).name;
    if (got.school.name !== want || got.school.color !== local.color) return '始まった大学: ' + got.school.name + '・' + got.school.color;
    return got.mode.key === local.mode || 'モードが違う: ' + got.mode.key;
  }));

  test('「もどる」でタイトルへ', restoring(function (ctx) {
    press(ctx, 'もどる');
    return ui.app.screen === 'title' || ui.app.screen;
  }));
})();
