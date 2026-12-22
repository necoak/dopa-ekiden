// 画面ごとの自己テスト（テンプレートの見本の画面のもの）。検査用の1枚 dist/index.test.html にだけ入る。
// 画面を足したら、その画面の確かめごとをここ（か selftest-<画面>.js）に足す（docs/api.md 9節）。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;

  ui.registerSelfTest('タイトル：主ボタンがいちばん下にある', function (ctx) {
    var buttons = ctx.root.querySelectorAll('.actions button');
    if (!buttons.length) return 'ボタンがない';
    return buttons[buttons.length - 1].hasAttribute('data-primary') || 'いちばん下のボタンが主ボタンでない';
  }, { screen: 'title' });

  // ---- タイトルのシリーズの案内（S-09。docs/api.md 9節） ----
  // 見本から期待する見分け（見本なしは location.hostname から決める。ファイル・手元のサーバー・e2e では null）
  function expectedSeriesKind(ctx) {
    var preset = ctx.params && ctx.params.preset;
    if (preset === 'series-link') return 'link';
    if (preset === 'moved') return 'moved';
    return ui.seriesLinkKind(globalThis.location ? globalThis.location.hostname : '');
  }

  ui.registerSelfTest('タイトル：シリーズの見分けの関数', function () {
    var cases = [
      ['dopa-games.pages.dev', 'link'],
      ['x.pages.dev', 'link'],
      ['necoak.github.io', 'moved'],
      ['', null],
      ['localhost', null],
      ['127.0.0.1', null],
      ['pages.dev', null],
      ['xpages.dev', null],
      ['pages.dev.example.com', null],
      ['github.io.example.com', null],
    ];
    var bad = [];
    cases.forEach(function (c) {
      var got = ui.seriesLinkKind(c[0]);
      if (got !== c[1]) bad.push('「' + c[0] + '」→ ' + got + '（' + c[1] + ' のはず）');
    });
    return bad.length ? bad.join(' / ') : { ok: true, detail: cases.length + '例' };
  }, { screen: 'title' });

  ui.registerSelfTest('タイトル：シリーズの案内が見分けのとおり', function (ctx) {
    var kind = expectedSeriesKind(ctx);
    var links = ctx.root.querySelectorAll('[data-series="link"]');
    var moved = ctx.root.querySelectorAll('[data-series="moved"]');
    if (kind === 'link') {
      if (links.length !== 1) return '[data-series="link"] が ' + links.length + ' 個（1個のはず）';
      if (moved.length) return '[data-series="moved"] がある';
      var a = links[0];
      if (a.tagName !== 'A') return 'リンクが <a> でない: ' + a.tagName;
      if (a.getAttribute('href') !== '../') return 'href が「' + a.getAttribute('href') + '」（ちょうど ../ のはず）';
      if (a.hasAttribute('target')) return 'target が付いている';
      if (a.textContent !== ui.series.linkText) return 'リンクの文言が違う: ' + a.textContent;
      return { ok: true, detail: 'link、href=../' };
    }
    if (kind === 'moved') {
      if (moved.length !== 1) return '[data-series="moved"] が ' + moved.length + ' 個（1個のはず）';
      if (links.length) return '[data-series="link"] がある';
      var m = moved[0];
      if (m.tagName === 'A' || m.closest('a')) return '案内が <a> か、<a> の中にある';
      if (m.querySelector('a, [href]') || m.hasAttribute('href')) return '案内の中に <a> か href がある';
      if (m.hasAttribute('onclick') || m.onclick || m.hasAttribute('role') || m.hasAttribute('tabindex')) return '案内に押す処理の目印がある';
      if (m.textContent !== ui.series.movedText) return '案内の文言が違う: ' + m.textContent;
      return { ok: true, detail: 'moved、リンクなし' };
    }
    var any = ctx.root.querySelectorAll('[data-series]').length;
    var hrefs = ctx.root.querySelectorAll('a[href]').length;
    if (any || hrefs) return '案内を出さない場所なのに [data-series] ' + any + '個、a[href] ' + hrefs + '個';
    return { ok: true, detail: '案内なし（見分け null）' };
  }, { screen: 'title' });

  ui.registerSelfTest('タイトル：シリーズの案内が主ボタンより上で小さい', function (ctx) {
    var note = ctx.root.querySelector('[data-series]');
    if (!note) return { ok: true, detail: '案内なし' };
    var primary = ctx.root.querySelector('[data-primary]');
    if (!primary) return '主ボタンがない';
    var nr = note.getBoundingClientRect();
    var pr = primary.getBoundingClientRect();
    if (!(nr.bottom <= pr.top)) return '案内の下端 ' + Math.round(nr.bottom) + ' が主ボタンの上端 ' + Math.round(pr.top) + ' より下';
    var nf = parseFloat(getComputedStyle(note).fontSize);
    var pf = parseFloat(getComputedStyle(primary).fontSize);
    if (!(nf < pf)) return '案内の文字 ' + nf + 'px が主ボタンの文字 ' + pf + 'px より小さくない';
    return { ok: true, detail: '下端 ' + Math.round(nr.bottom) + ' < 主ボタン ' + Math.round(pr.top) + '、文字 ' + nf + 'px < ' + pf + 'px' };
  }, { screen: 'title' });

  ui.registerSelfTest('プレイ：能力の行が能力の数だけある', function (ctx) {
    var n = ctx.root.querySelectorAll('.ability').length;
    return n === Dopa.config.abilityKeys.length || '能力の行が ' + n + ' 行（' + Dopa.config.abilityKeys.length + ' 行のはず）';
  }, { screen: 'play' });

  ui.registerSelfTest('プレイ：残りの回数がエンジンの view と同じ', function (ctx) {
    var v = Dopa.engine.view(ui.app.state);
    var btn = ctx.root.querySelector('[data-primary]');
    return (btn && btn.textContent.indexOf('残り' + v.turnsLeft + '回') >= 0) || '主ボタンの残りの回数が view.turnsLeft と違う';
  }, { screen: 'play' });

  ui.registerSelfTest('結果：見出しがクリアかどうかと合う', function (ctx) {
    var h = ctx.root.querySelector('h2');
    var cleared = !!ui.app.state.cleared;
    if (!h) return '見出しがない';
    return h.classList.contains(cleared ? 'win' : 'lose') || '見出しがエンジンの cleared と合わない';
  }, { screen: 'result' });
})();
