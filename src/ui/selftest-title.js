// タイトルの自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;

  var kit = ui.selfTestKit;
  var AGAIN = 'もう一度押してはじめる';
  var CONFIRM = 'はじめると、いまの続きは消えます';
  var BROKEN = '前の記録の一部が読めませんでした。読めた分だけ残しています';

  function modeButton(ctx, key) {
    return ctx.root.querySelector('[data-key="' + key + '"]');
  }

  ui.registerSelfTest('タイトル：ボタンの順と主ボタン（続きがなければ通常、あれば続きから）。名鑑と記録は、契約を終えていればいちばん上', function (ctx) {
    var run = ui.app.run;
    var want = (Dopa.save.profileView(ui.app.profile).contracts ? ['名鑑と記録'] : []).concat(Dopa.config.modes.map(function (m) {
      return run && ui.app.local.confirm === m.key ? AGAIN : m.label + 'ではじめる';
    }).reverse(), run ? '続きから' : []);
    var got = kit.texts(ctx, 'button');
    if (got.join('、') !== want.join('、')) return 'ボタンが違う: ' + got.join('、');
    var confirms = kit.all(ctx, '[data-confirm]').length;
    if (confirms !== (run ? Dopa.config.modes.length : 0)) return '2回押しの目印が ' + confirms + ' 個';
    return kit.primaryProblem(ctx, want[want.length - 1]) || true;
  }, { screen: 'title' });

  ui.registerSelfTest('タイトル：見本の条件', function (ctx) {
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    var run = Dopa.save.runView(ui.app.run);
    var kept = Dopa.save.profileView(ui.app.profile);
    // 続きの年・モード・シード権｜終えた契約の数｜2回押しの1回目
    var got = [run ? [run.year, run.mode.key, run.exempt].join() : '', kept.contracts, ui.app.local.confirm || ''].join('｜');
    var want = {
      continue: '2,normal,true｜0｜',
      confirm: '2,normal,true｜0｜normal',
      returning: '｜2｜',
      full: '3,normal,true｜1｜',
    }[ctx.params.preset] || '｜0｜';
    if (got !== want) return got + '（' + want + ' のはず）';
    if (!kept.contracts && kept.prestige) return '契約を終えていないのに、評判が ' + kept.prestige;
    return ctx.params.preset !== 'full' || run.school.name === ui.longName.school || '大学名が、いちばん長い見本でない: ' + run.school.name;
  }, { screen: 'title' });

  ui.registerSelfTest('タイトル：続きの1行と評判が、保存のとおり', function (ctx) {
    var run = ui.runView();
    var kept = Dopa.save.profileView(ui.app.profile);
    var got = [kit.texts(ctx, '#note-resume').join(), kit.texts(ctx, '.prestige').join()].join('｜');
    var want = [
      run ? run.school.name + run.year + '年目の春・' + run.mode.label + (run.exempt ? '・シード権あり' : '') : '',
      kept.contracts ? '評判 ' + kept.prestige + '高いほど、強い新入生と多い予算' : '',
    ].join('｜');
    return got === want || '「' + got + '」（「' + want + '」のはず）';
  }, { screen: 'title' });

  ui.registerSelfTest('タイトル：「続きから」で、その年の春の勧誘に戻る。「タイトルへ」で戻っても続きは残る', kit.restoring(function (ctx) {
    if (!ui.app.run) return { ok: true, detail: '続きなし' };
    var run = ui.app.run;
    kit.primary(ctx).click();
    if (ui.app.screen !== 'recruit' || ui.app.state !== run) return '保存した春の勧誘でない: ' + ui.app.screen;
    ctx.root.querySelector('[data-key="title"]').click();
    if (ui.app.screen !== 'title' || ui.app.state !== null || ui.app.run !== run) return '続きが残っていない';
    return kit.primaryProblem(ctx, '続きから') || true;
  }), { screen: 'title' });

  var FULL_TERM = { what: '最後の年まで務めた契約', seed: 1, until: function (v) { return v.phase === 'contract'; }, want: function (v) { return v.contract.years.length === v.years; } };

  // 書く時と回数、周回で残るもの（docs/api.md 8節）。書く所だけを差し替えて、本物の進み方で1契約を通す
  ui.registerSelfTest('タイトル：書くのは、契約の始まり・翌年の春・契約の終わりだけ（契約更新の画面では書かない）。契約を終えると続きは消える', kit.restoring(function () {
    var original = ui.store.save;
    var log = [];
    ui.store.save = function (data) {
      log.push((data.run ? Dopa.save.runView(data.run).year + '年目' : '続きなし') + data.profile.contracts);
      return true;
    };
    try {
      ui.sample.find(FULL_TERM);
      return log.join() === '1年目0,2年目0,3年目0,4年目0,5年目0,6年目0,7年目0,8年目0,9年目0,10年目0,続きなし1' || log.join();
    } finally {
      ui.store.save = original;
    }
  }), { screen: 'title' });

  // どの状態にも、出うる知らせ（読めなかった、2回押しの1回目、公開先で出るシリーズの案内の2通り）を全部重ねる
  ui.registerSelfTest('タイトル：知らせが重なっても1画面に収まる', kit.restoring(function (ctx) {
    var keys = Dopa.config.modes.map(function (m) { return m.key; });
    var bad = [];
    ['link', 'moved'].forEach(function (series) {
      (ui.app.run ? keys : [null]).forEach(function (key) {
        ui.show('title', { broken: true, confirm: key, series: series });
        ui.fitProblems(ctx.root).concat(kit.layoutProblem(ctx) || []).forEach(function (p) { bad.push(series + '：' + p); });
      });
    });
    return bad[0] || true;
  }), { screen: 'title' });

  // 書く所を見張って、行き来しただけでは書かないことも見る
  ui.registerSelfTest('タイトル：「名鑑と記録」へ行って戻れる。書かず、続きも消えない', kit.restoring(function (ctx) {
    var button = ctx.root.querySelector('[data-key="records"]');
    if (!Dopa.save.profileView(ui.app.profile).contracts) return !button || 'まだ契約を終えていないのに、ボタンがある';
    var run = ui.app.run;
    var profile = ui.app.profile;
    var original = ui.store.save;
    var writes = 0;
    ui.store.save = function () { writes += 1; return true; };
    try {
      button.click();
      if (ui.app.screen !== 'records') return '押しても ' + ui.app.screen;
      kit.primary(ctx).click();
      if (ui.app.screen !== 'title' || ui.app.run !== run || ui.app.profile !== profile || writes) return '戻ると、画面か続きか記録が変わる（書いた回数 ' + writes + '）';
      return kit.texts(ctx, '.notice').length === 0 || '戻ったあとに知らせが出る';
    } finally {
      ui.store.save = original;
    }
  }), { screen: 'title' });

  ui.registerSelfTest('タイトル：作品名・ひとこと・版が出ている', function (ctx) {
    var got = ctx.root.querySelector('.title-head').textContent;
    var want = 'ドパ襷' + '監督は、走れない。' + 'ver ' + Dopa.config.version;
    return got === want || '文字が違う: ' + got;
  }, { screen: 'title' });

  // 連打よけ：人の押し（isTrusted）はページの中から作れないので、見分けの関数と、click() が通ることだけを見る。
  // 本物の連打は e2e が見る
  ui.registerSelfTest('タイトル：連打よけは、進んだ直後の人の押しだけを止める', kit.restoring(function (ctx) {
    var human = { isTrusted: true };
    ui.app.run = null;
    ui.show('title');
    kit.primary(ctx).click();
    if (ui.app.screen !== 'school') return 'click() で大学の画面に進まない';
    if (!ui.tapGuard.blocks(human)) return '進んだ直後の人の押しを止めない';
    if (ui.tapGuard.blocks({ isTrusted: false })) return 'click() まで止める';
    kit.primary(ctx).click();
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

  ui.registerSelfTest('タイトル：知らせは、保存が壊れていたときと、2回押しの1回目だけ。はじめるボタンより上に出る', function (ctx) {
    var preset = ctx.params.preset;
    var want = [preset === 'broken' || preset === 'full' ? BROKEN : '', preset === 'confirm' ? CONFIRM : ''].filter(Boolean).join('｜');
    var notices = kit.all(ctx, '.notice');
    var got = kit.texts(ctx, '.notice').join('｜');
    if (got !== want) return '知らせが「' + got + '」（「' + want + '」のはず）';
    return notices.every(function (n) {
      return n.getBoundingClientRect().bottom <= modeButton(ctx, Dopa.config.modes[Dopa.config.modes.length - 1].key).getBoundingClientRect().top;
    }) || 'はじめるボタンより上にない';
  }, { screen: 'title' });

  ui.registerSelfTest('タイトル：続きがなければ、どちらのボタンも1回で、そのモードの大学の画面へ行く', kit.restoring(function (ctx) {
    ui.app.run = null;
    var went = Dopa.config.modes.map(function (mode) {
      ui.show('title');
      modeButton(ctx, mode.key).click();
      var got = ui.app.screen + ':' + ui.app.local.mode;
      return got === 'school:' + mode.key ? '' : mode.label + ' → ' + got;
    }).filter(Boolean);
    return went.length ? went.join(' / ') : true;
  }), { screen: 'title' });

  ui.registerSelfTest('タイトル：続きがあれば2回押し。もう片方を押すとそちらの1回目。続きが消えるのは、大学を決めたとき', kit.restoring(function (ctx) {
    if (!ui.app.run) return { ok: true, detail: '続きなし' };
    var run = ui.app.run;
    var modes = Dopa.config.modes;
    ui.show('title');
    var top = kit.primary(ctx).getBoundingClientRect().top;
    for (var i = 0; i < modes.length; i++) {
      var before = modeButton(ctx, modes[i].key).getBoundingClientRect();
      modeButton(ctx, modes[i].key).click();
      var button = modeButton(ctx, modes[i].key);
      if (ui.app.screen !== 'title' || button.textContent !== AGAIN) return modes[i].label + ' の1回目で「' + button.textContent + '」';
      if (kit.texts(ctx, '.notice').join('｜') !== CONFIRM) return '続きが消える知らせが出ない';
      if (kit.texts(ctx, 'button').filter(function (t) { return t === AGAIN; }).length !== 1) return '1回目のボタンが2つある';
      var after = button.getBoundingClientRect();
      if (Math.abs(after.top - before.top) > 1 || Math.abs(after.height - before.height) > 1) return '1回目でボタンが動く';
      if (Math.abs(kit.primary(ctx).getBoundingClientRect().top - top) > 1) return '1回目で「続きから」が動く';
    }
    var last = modes[modes.length - 1].key;
    modeButton(ctx, last).click();
    if (ui.app.screen !== 'school' || ui.app.local.mode !== last) return '2回目で大学の画面に進まない';
    ctx.root.querySelector('[data-key="back"]').click();
    if (ui.app.run !== run || kit.texts(ctx, '.notice').length) return '「もどる」のあと、続きが残っていないか、1回目のまま';
    modeButton(ctx, last).click();
    modeButton(ctx, last).click();
    kit.primary(ctx).click();
    return (ui.app.screen === 'recruit' && ui.app.run !== run && ui.view().year === 1) || '大学を決めても、新しい契約の続きにならない';
  }), { screen: 'title' });
})();
