// 契約の終わりの画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('契約：' + name, fn, { screen: 'contract' });
  }
  function one(ctx, selector) {
    return kit.texts(ctx, selector).join('｜');
  }

  // 名将の祝い（演出の途中）が view のとおりで、1画面に収まるか。違えば理由、合っていれば ''
  function cheerProblem(ctx) {
    var v = ui.view();
    var c = v.contract;
    var want = {
      '.cheer': c.years.map(function (y) { return y.year + '年目' + (y.ran ? y.rank + '位' : '予選落ち') + (y.won ? '優勝' : ''); }).join('') + v.school.name + '名将クリア総合優勝' + c.wins + '回',
      '.cheer-years li': c.years.map(function (y) { return y.year + '年目' + (y.ran ? y.rank + '位' : '予選落ち') + (y.won ? '優勝' : ''); }).join('｜'),
      '.result-card, .card': '',
    };
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    if (ctx.root.getAttribute('data-beat') !== 'cheer') return 'data-beat が ' + ctx.root.getAttribute('data-beat');
    var stage = ctx.root.querySelector('.cheer');
    if (stage.getAttribute('data-sash') !== v.school.color) return '襷の色が違う';
    if (stage.scrollHeight > stage.clientHeight) return '祝いの中身が縦にはみ出す';
    // 文字どうしが重ならない（上から、10年分・襷・名将・クリア）
    var parts = kit.all(ctx, '.cheer-years, .band, .cheer-name, .cheer-note').map(function (n) { return n.getBoundingClientRect(); });
    var box = stage.getBoundingClientRect();
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].top < (i ? parts[i - 1].bottom : box.top) || parts[i].bottom > box.bottom) return '祝いの ' + i + ' 番目が重なるか、枠に入らない';
    }
    var name = kit.inkRect(ctx.root.querySelector('.cheer .band-name'));
    if (name.left < box.left + 8 || name.right > box.right - 8) return '大学名が、襷の左右いっぱいになる';
    return ui.fitProblems(ctx.root)[0] || kit.primaryProblem(ctx, ui.motion.skipLabel) || kit.layoutProblem(ctx);
  }

  // いま出ている画面が view のとおりか。違えば理由、合っていれば ''
  function problem(ctx) {
    if (ui.app.cue) return cheerProblem(ctx);
    if (kit.all(ctx, '.cheer').length || ctx.root.hasAttribute('data-beat') || ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy')) return '演出の要素か印が残っている';
    var v = ui.view();
    var c = v.contract;
    var p = c.prestige;
    var want = {
      '.band': v.school.name,
      '.ending-label': c.endingLabel + (c.cleared ? 'クリア' : ''),
      '.fact': '最高順位' + (c.bestRank === null ? '—' : c.bestRank + '位') + (c.seeds ? '' : 'シード権は' + Dopa.config.race.seedRank + '位以内') +
        '｜評判' + p.before + ' → ' + p.after + (p.delta > 0 ? '+' + p.delta : p.delta < 0 ? '−' + -p.delta : '±0'),
      '.years li': c.years.map(function (y) {
        return y.year + '年目' + (y.ran ? y.rank + '位' : '予選落ち') + (y.won ? '優勝' : '') + (y.seeded ? 'シード権' : '') + (y.handoffsLost ? '繰り上げ' + y.handoffsLost + '回' : '');
      }).join('｜'),
      '.count': ['優勝' + c.wins, 'シード権' + c.seeds, '区間賞' + c.prizes, '区間新' + c.records].join('｜'),
      '.imprint': 'ドパ襷 ver ' + v.version + v.mode.label + 'モード',
      '.card h2': '名鑑に入る卒業生' + (c.alumni.length ? '（' + c.alumni.length + '人）' : ''),
      '.grads li': c.alumni.map(function (m) {
        return m.name + kit.suitsText(m.sections) + '向き総合 ' + m.rank + ' ' + m.total + kit.titlesText(m.titles) + '区間賞' +
          m.prizes.map(function (x) { return x.year + '年目の' + x.section + '区' + (x.isRecord ? '区間新' : ''); }).join('');
      }).join('｜'),
      '.no-alumni': c.alumni.length ? '' : 'なし区間賞を取った部員が、卒業すると入る',
    };
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    if (ctx.root.querySelector('.band').getAttribute('data-sash') !== v.school.color) return '襷の色が違う';
    return kit.primaryProblem(ctx, 'タイトルへ') || kit.layoutProblem(ctx) || kit.alumnusProblem(ctx) || firstViewProblem(ctx);
  }

  // 開いてすぐ（送らずに）、結果カードの全部（10年ぶんの行と、4つの数、版まで）が見えるか
  function firstViewProblem(ctx) {
    var y = globalThis.scrollY;
    globalThis.scrollTo(0, 0);
    var bottom = ctx.root.querySelector('.result-card').getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
    globalThis.scrollTo(0, y);
    return bottom <= foot ? '' : '結果カードが、送らないと下まで見えない（' + Math.round(bottom) + ' > ' + Math.round(foot) + '）';
  }

  test('見本の条件', function (ctx) {
    var c = ui.view().contract;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    if (!ctx.params.preset && ctx.params.seed !== null) return true;
    switch (ctx.params.preset) {
      case 'legend':
        return c.cleared || 'クリアになっていない';
      case 'cheer':
        return (!!ui.app.cue && ui.app.cue.name === 'cheer') || '名将の祝いの途中でない';
      case 'end':
        return c.years.length < ui.view().years || '最後の年まで務めている';
      case 'alumni':
        return kit.scrolledToEnd() || '下まで送っていない';
    }
    return c.years.length === ui.view().years || '10年ぶんでない';
  });

  test('画面の文字が view のとおりで、10年ぶんの結果カードが送らずに全部見える', function (ctx) {
    return problem(ctx) || true;
  });

  // この画面へ進む前（最後の年の結果か落選のあと、または、解任を告げた契約更新の画面）
  function beforeEnd(v) {
    if (v.phase === 'result') return v.result.isLastYear;
    if (v.phase === 'review') return v.review.verdict === 'dismissed';
    return v.phase === 'qualifier' && v.qualifier.done && !v.qualifier.result.passed && v.qualifier.isLastYear;
  }
  // 終わり方・控えのシード・決め方（書き方は samples.js）。3つの終わり方を順に開き、押してタイトルに戻り、続けて次の契約を始める
  var ENDINGS = [['legend', 1, ui.sample.STRONG], ['retired', 16], ['dismissed', 59]].map(function (x) {
    return { what: '終わり方が ' + x[0], ending: x[0], seed: x[1], ai: x[2], press: true, until: beforeEnd, want: function (v) { return v.contract.ending === x[0]; } };
  });
  // この画面へ進む前まで進め、そのときの view を返す
  function toEnd(ending) {
    ui.sample.find(ending);
    return ui.view();
  }
  test('「タイトルへ」で戻り、続けて次の契約を始められる（3つの終わり方）。評判は、次の監督に残る', kit.restoring(function (ctx) {
    for (var i = 0; i < ENDINGS.length; i++) {
      toEnd(ENDINGS[i]);
      ui.step({ type: 'next' });
      ui.show('contract');
      var got = ENDINGS[i].ending;
      var after = ui.view().contract.prestige.after;
      if (problem(ctx)) return got + '：' + problem(ctx);
      kit.primary(ctx).click();
      if (ui.app.screen !== 'title' || ui.app.state !== null) return got + 'のあと、タイトルに戻らない';
      kit.primary(ctx).click();
      if (ui.app.screen !== 'school') return got + 'のあと、次の契約の大学を決める画面が出ない';
      kit.primary(ctx).click();
      if (ui.app.screen !== 'recruit' || ui.view().year !== 1) return got + 'のあと、次の契約が始まらない';
      if (ui.view().prestige !== after) return got + 'のあと、次の監督の評判が ' + ui.view().prestige + '（' + after + ' のはず）';
    }
    return true;
  }));

  // ---- 演出（motion.js）。人の押しは作れないので、始める所からあとを確かめる。押したときの効き方は e2e が見る ----

  var AI = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };

  test('演出：段の長さの上限。名将だけが祝いを通り、ほかの終わり方は、すぐに結果カードが出る', kit.withMs('contract', 40, function (ctx) {
    var bad = '';
    for (var i = 1; i < ENDINGS.length && !bad; i++) {
      var before = toEnd(ENDINGS[i]);
      var started = ui.motion.start(before, ui.step({ type: 'next' }));
      if (started || ui.view().contract.ending !== ENDINGS[i].ending) bad = ENDINGS[i].ending + 'で演出が始まる';
    }
    if (bad) return Promise.resolve(bad);
    toEnd(ENDINGS[0]);
    return kit.playThrough(ctx, 'contract', AI, 'cheer', true).then(function (why) {
      if (why) return why;
      toEnd(ENDINGS[0]);
      return kit.playThrough(ctx, 'contract', AI, 'cheer', false).then(function (w) { return w || problem(ctx) || true; });
    });
  }));

  test('演出：祝いは1.2秒まで。動きは、どれも1回で、段のうちに終わる。途中の click() はタイトルへ戻る', kit.restoring(function (ctx) {
    var ms = ui.motion.ms.contract;
    if (Object.keys(ms).join() !== 'cheer' || ms.cheer > 1200) return '段の長さが ' + JSON.stringify(ms);
    ui.motion.start(toEnd(ENDINGS[0]), ui.step({ type: 'next' }));
    // 場所は、止めた見本と「文字がいちばん長くても」で見る（動いている間は、拡大の途中の大きさになる）
    var bad = kit.all(ctx, '.cheer').length !== 1 ? '祝いが出ない' : kit.liveProblem(ctx, ms.cheer);
    if (bad) return bad;
    kit.primary(ctx).click();
    return (ui.app.cue === null && ui.app.screen === 'title') || '次の画面が ' + ui.app.screen;
  }));

  // まず出ない、いちばん長い文字と、襷の6色を、view の写しで描く（state には触らない）
  test('文字がいちばん長くても、どの襷の色でも崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.find(kit.sampleOf('contract', 'alumni'));
    var base = original();
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var prizes = base.years * ui.profileView().sections.length; // 10年間、全部の区間で
    var endings = [['legend', '名将'], ['retired', '勇退'], ['dismissed', '解任']];
    try {
      Dopa.config.school.colors.forEach(function (color, i) {
        var v = JSON.parse(JSON.stringify(base));
        var c = v.contract;
        v.school.color = color.key;
        Object.assign(c, { ending: endings[i % 3][0], endingLabel: endings[i % 3][1], cleared: i % 3 === 0, bestRank: 16, wins: 10, seeds: i % 2 ? 0 : 10, prizes: prizes, records: prizes });
        c.prestige = [{ before: 100, delta: 0, after: 100 }, { before: 100, delta: -5, after: 95 }][i % 2];
        c.years.forEach(function (y) { Object.assign(y, { ran: true, rank: 16, won: true, seeded: true, handoffsLost: 6 }); });
        c.alumni.forEach(function (m) {
          Object.assign(m, { total: 100, rank: 'S', sections: kit.longSuits });
          m.prizes = kit.longPrizes();
          m.titles = kit.longTitles;
        });
        ui.view = function () { return v; };
        ui.show('contract');
        if (problem(ctx)) throw new Error(color.key + '：' + problem(ctx));
        Object.assign(c, { ending: 'legend', endingLabel: '名将', cleared: true });
        if (i % 2) Object.assign(c.years[0], { ran: false, rank: null, won: false });
        ui.show('contract', null, { name: 'cheer', step: 0, live: false });
        if (problem(ctx)) throw new Error(color.key + 'の祝い：' + problem(ctx));
      });
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
