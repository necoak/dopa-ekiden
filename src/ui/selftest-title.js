// タイトルの自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;

  ui.registerSelfTest('タイトル：ボタンは接待・通常の順で、いちばん下の通常が主ボタン', function (ctx) {
    var buttons = ctx.root.querySelectorAll('button');
    var texts = Array.prototype.map.call(buttons, function (b) { return b.textContent; }).join('、');
    if (texts !== '接待ではじめる、通常ではじめる') return 'ボタンが違う: ' + texts;
    if (buttons[0].hasAttribute('data-primary') || !buttons[1].hasAttribute('data-primary')) return '主ボタンが「通常ではじめる」だけでない';
    return buttons[0].getBoundingClientRect().bottom <= buttons[1].getBoundingClientRect().top || '主ボタンがいちばん下でない';
  }, { screen: 'title' });

  ui.registerSelfTest('タイトル：作品名・ひとこと・版が出ている', function (ctx) {
    var got = ctx.root.querySelector('.title-head').textContent;
    var want = 'ドパ襷' + '監督は、走れない。' + 'ver ' + Dopa.config.version;
    return got === want || '文字が違う: ' + got;
  }, { screen: 'title' });

  // 連打よけ：人の押し（isTrusted）はページの中から作れないので、見分けの関数と、click() が通ることだけを見る。
  // 本物の連打は e2e が見る
  ui.registerSelfTest('タイトル：連打よけは、進んだ直後の人の押しだけを止める', ui.selfTestKit.restoring(function (ctx) {
    var human = { isTrusted: true };
    ui.selfTestKit.primary(ctx).click();
    if (ui.app.screen !== 'school') return 'click() で大学の画面に進まない';
    if (!ui.tapGuard.blocks(human)) return '進んだ直後の人の押しを止めない';
    if (ui.tapGuard.blocks({ isTrusted: false })) return 'click() まで止める';
    ui.selfTestKit.primary(ctx).click();
    return ui.app.screen === 'recruit' || '進んだ直後の click() で進まない';
  }), { screen: 'title' });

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

  ui.registerSelfTest('タイトル：モードの一言が、それぞれのボタンのすぐ上にある', function (ctx) {
    var bad = [];
    Dopa.config.modes.forEach(function (mode) {
      var button = ctx.root.querySelector('[data-key="' + mode.key + '"]');
      var note = document.getElementById(button.getAttribute('aria-describedby'));
      if (!note || note.textContent !== mode.note) bad.push(mode.label + ' の一言が違う: ' + (note && note.textContent));
      else if (button.contains(note)) bad.push(mode.label + ' の一言がボタンの中にある');
      else {
        var gap = button.getBoundingClientRect().top - note.getBoundingClientRect().bottom;
        if (gap < 0 || gap > 12) bad.push(mode.label + ' の一言とボタンの間が ' + Math.round(gap) + 'px');
      }
    });
    return bad.length ? bad.join(' / ') : true;
  }, { screen: 'title' });

  ui.registerSelfTest('タイトル：保存が壊れていた知らせは、見本 broken のときだけボタンより上に出る', function (ctx) {
    var notices = ctx.root.querySelectorAll('.notice');
    if (ctx.params.preset !== 'broken') return notices.length === 0 || '知らせが出ている: ' + notices[0].textContent;
    if (notices.length !== 1) return '知らせが ' + notices.length + ' 個（1個のはず）';
    if (notices[0].textContent !== '前の記録の一部が読めませんでした。読めた分だけ残しています') return '文が違う: ' + notices[0].textContent;
    return notices[0].getBoundingClientRect().bottom <= ctx.root.querySelector('button').getBoundingClientRect().top || 'ボタンより上にない';
  }, { screen: 'title' });

  ui.registerSelfTest('タイトル：どちらのボタンも、そのモードの大学の画面へ行く', function (ctx) {
    var local = ui.app.local;
    var went = Dopa.config.modes.map(function (mode) {
      ctx.root.querySelector('[data-key="' + mode.key + '"]').click();
      var got = ui.app.screen + ':' + ui.app.local.mode;
      ui.show('title', local);
      return got === 'school:' + mode.key ? '' : mode.label + ' → ' + got;
    }).filter(Boolean);
    return went.length ? went.join(' / ') : true;
  }, { screen: 'title' });
})();
