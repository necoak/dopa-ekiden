// 画面ごとの自己テストが使う小道具。検査用の1枚 dist/index.test.html にだけ入る（画面からは使わない）。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = {};

  // fn を試したあと、開いたときの状態（画面・エンジンの state・周回で残るものと続き・途中の状態・見ている位置）に戻す。押して確かめる項目は必ずこれで包む。fn が Promise を返したら、終わるのを待って戻す
  kit.restoring = function (fn) {
    return function (ctx) {
      var app = Object.assign({}, ui.app);
      var local = Object.assign({}, ui.app.local);
      var y = globalThis.scrollY;
      function back() {
        Object.assign(ui.app, app);
        ui.show(app.screen, local, app.cue);
        globalThis.scrollTo(0, y);
      }
      var result;
      try {
        result = fn(ctx);
      } catch (e) {
        back();
        throw e;
      }
      if (result && typeof result.then === 'function') {
        return result.then(function (r) { back(); return r; }, function (e) { back(); throw e; });
      }
      back();
      return result;
    };
  };

  kit.all = function (ctx, selector) {
    return Array.prototype.slice.call(ctx.root.querySelectorAll(selector));
  };
  kit.texts = function (ctx, selector) {
    return kit.all(ctx, selector).map(function (n) { return n.textContent; });
  };

  // 字そのものの箱（行の高さや余白を含まない）
  kit.inkRect = function (node) {
    var range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect();
  };

  // 卒業生の行の「得意」と「総合」（同じ大きさの字）の下端のずれ。1px 以上なら理由、合っていれば ''
  kit.alumnusProblem = function (ctx) {
    var bad = kit.all(ctx, '.alumnus-line').map(function (p) {
      return Math.abs(kit.inkRect(p.children[1].firstChild).bottom - kit.inkRect(p.children[2].firstChild).bottom);
    }).filter(function (d) { return d >= 1; });
    return bad.length ? '「得意」と「総合」の字の下端が ' + bad[0].toFixed(2) + 'px ずれている' : '';
  };

  // 主ボタン（ちょうど1つでなければ例外＝不合格）
  kit.primary = function (ctx) {
    var list = kit.all(ctx, '[data-primary]');
    if (list.length !== 1) throw new Error('主ボタンが ' + list.length + ' 個');
    return list[0];
  };

  // 主ボタンの文言と、いちばん下にあること。違えば理由、合っていれば ''
  kit.primaryProblem = function (ctx, label) {
    var button = kit.primary(ctx);
    if (button.textContent !== label) return '主ボタンが「' + button.textContent + '」（「' + label + '」のはず）';
    var bottom = button.getBoundingClientRect().bottom;
    var lower = kit.all(ctx, '.foot button').filter(function (b) { return b.getBoundingClientRect().bottom > bottom; });
    return lower.length || !button.closest('.foot') ? '主ボタンがいちばん下でない' : '';
  };

  // 上の帯が view のとおりか。違えば理由、合っていれば ''（プレイ中のどの画面でも使える）
  kit.hudProblem = function (ctx) {
    var v = ui.view();
    var season = { spring: '春', summer: '夏', autumn: '秋', winter: '12月', newyear: '正月' }[v.season];
    var state = v.result ? '' : v.exempt ? 'シード権あり' : v.failStreak === 1 && v.year < v.years ? '次に予選会で落ちたら解任' : '';
    var want = v.school.name + season + v.year + '年目（全' + v.years + '年）' + state;
    var hud = ctx.root.querySelector('.hud');
    if (!hud) return '上の帯がない';
    if (hud.textContent !== want) return '上の帯が「' + hud.textContent + '」（「' + want + '」のはず）';
    return hud.querySelector('.sash').getAttribute('data-sash') === v.school.color ? '' : '襷の色が違う';
  };

  // 縦に長い画面の崩れ：文字の折れ、名前のはみ出し、箱からの横のはみ出し。違えば理由、合っていれば ''
  kit.layoutProblem = function (ctx) {
    var bad = ui.nowrapProblems(ctx.root).concat(ui.nameFitProblems(ctx.root));
    kit.all(ctx, '*').forEach(function (n) {
      if (n.clientWidth && n.scrollWidth > n.clientWidth + 1) bad.push(n.className + ' の中身が横にはみ出す: ' + n.textContent);
    });
    if (document.documentElement.scrollWidth > globalThis.innerWidth) bad.push('横スクロールが出る');
    return bad[0] || '';
  };

  // いちばん下まで送ってあるか
  kit.scrolledToEnd = function () {
    return globalThis.scrollY > 0 && globalThis.scrollY + globalThis.innerHeight >= document.documentElement.scrollHeight - 1;
  };

  ui.selfTestKit = kit;
})();
