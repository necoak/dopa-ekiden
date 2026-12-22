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

  // いま出ている画面が view のとおりか。違えば理由、合っていれば ''
  function problem(ctx) {
    var v = ui.view();
    var c = v.contract;
    var p = c.prestige;
    var want = {
      '.band': v.school.name,
      '.ending-label': c.endingLabel + (c.cleared ? 'クリア' : ''),
      '.fact': '最高順位' + (c.bestRank === null ? '—' : c.bestRank + '位') + (c.seeds ? '' : 'シード権は' + Dopa.config.race.seedRank + '位以内') +
        '｜名門度' + p.before + ' → ' + p.after + (p.delta > 0 ? '+' + p.delta : p.delta < 0 ? '−' + -p.delta : '±0'),
      '.years li': c.years.map(function (y) {
        return y.year + '年目' + (y.ran ? y.rank + '位' : '予選落ち') + (y.won ? '優勝' : '') + (y.seeded ? 'シード権' : '') + (y.handoffsLost ? '繰り上げ' + y.handoffsLost + '回' : '');
      }).join('｜'),
      '.count': ['優勝' + c.wins, 'シード権' + c.seeds, '区間賞' + c.prizes, '区間新' + c.records].join('｜'),
      '.imprint': 'ドパ襷 ver ' + v.version + v.mode.label + 'モード',
      '.card h2': '名鑑に入る卒業生' + (c.alumni.length ? '（' + c.alumni.length + '人）' : ''),
      '.grads li': c.alumni.map(function (m) {
        return m.name + '得意 ' + m.specialty.label + '総合 ' + m.rank + ' ' + m.total + '区間賞' +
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

  // 開いてすぐ（送らずに）、終わり方・最高順位・名門度が見えるか
  function firstViewProblem(ctx) {
    var y = globalThis.scrollY;
    globalThis.scrollTo(0, 0);
    var bottom = ctx.root.querySelector('.facts').getBoundingClientRect().bottom;
    var foot = ctx.root.querySelector('.foot').getBoundingClientRect().top;
    globalThis.scrollTo(0, y);
    return bottom <= foot ? '' : '最高順位と名門度が、送らないと見えない';
  }

  test('見本の条件', function (ctx) {
    var c = ui.view().contract;
    switch (ctx.params.preset) {
      case 'legend':
        return (c.ending === 'legend' && c.cleared && c.wins === 2) || '優勝2回の名将でない';
      case 'dismissed':
        return (c.ending === 'dismissed' && c.bestRank === null && !c.alumni.length && c.prestige.before === 0 && c.prestige.after === 0) || '正月を一度も走らない解任でない';
      case 'end':
        if (c.alumni.length !== 7) return '名鑑に入る卒業生が ' + c.alumni.length + ' 人';
        return kit.scrolledToEnd() || '下まで送っていない';
      default:
        if (ctx.params.seed !== null) return true; // ?seed=N は、表にない状態を開くためのもの
        return c.ending === 'renewal' || '続投の打診でない';
    }
  });

  test('画面の文字が view のとおりで、終わり方・最高順位・名門度が送らずに見える', function (ctx) {
    return problem(ctx) || true;
  });

  // [シード, 終わり方]。4つの終わり方を順に開き、押してタイトルに戻り、続けて次の契約を始める
  var ENDINGS = [[48, 'legend'], [8, 'renewal'], [72, 'expired'], [16, 'dismissed']];
  test('「タイトルへ」で戻り、続けて次の契約を始められる（4つの終わり方）', kit.restoring(function (ctx) {
    for (var i = 0; i < ENDINGS.length; i++) {
      ui.sample.phase('contract', ENDINGS[i][0]);
      ui.show('contract');
      var got = ui.view().contract.ending;
      if (got !== ENDINGS[i][1]) return 'シード' + ENDINGS[i][0] + 'が ' + got + '（' + ENDINGS[i][1] + ' のはず。数値を変えたなら、シードを選び直す）';
      if (problem(ctx)) return got + '：' + problem(ctx);
      kit.primary(ctx).click();
      if (ui.app.screen !== 'title' || ui.app.state !== null) return got + 'のあと、タイトルに戻らない';
      kit.primary(ctx).click();
      if (ui.app.screen !== 'school') return got + 'のあと、次の契約の大学を決める画面が出ない';
      kit.primary(ctx).click();
      if (ui.app.screen !== 'recruit' || ui.view().year !== 1) return got + 'のあと、次の契約が始まらない';
    }
    return true;
  }));

  // まず出ない、いちばん長い文字と、襷の6色を、view の写しで描く（state には触らない）
  test('文字がいちばん長くても、どの襷の色でも崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.phase('contract', 8);
    var base = original();
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var endings = [['legend', '名将'], ['renewal', '続投の打診'], ['expired', '任期満了'], ['dismissed', '解任']];
    try {
      Dopa.config.school.colors.forEach(function (color, i) {
        var v = JSON.parse(JSON.stringify(base));
        var c = v.contract;
        v.school.color = color.key;
        Object.assign(c, { ending: endings[i % 4][0], endingLabel: endings[i % 4][1], cleared: i % 4 === 0, bestRank: 16, wins: 4, seeds: i % 2 ? 0 : 4, prizes: 32, records: 32 });
        c.prestige = [{ before: 100, delta: 0, after: 100 }, { before: 100, delta: -5, after: 95 }][i % 2];
        c.years.forEach(function (y) { Object.assign(y, { ran: true, rank: 16, won: true, seeded: true, handoffsLost: 6 }); });
        c.alumni.forEach(function (m) {
          Object.assign(m, { total: 100, rank: 'S', specialty: { key: 'stamina', label: 'スタミナ' } });
          m.prizes = [1, 2, 3, 4].map(function (year) { return { year: year, section: 8, time: 1, isRecord: true }; });
        });
        ui.view = function () { return v; };
        ui.show('contract');
        if (problem(ctx)) throw new Error(color.key + '：' + problem(ctx));
      });
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
