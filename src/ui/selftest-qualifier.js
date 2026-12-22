// 予選会の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var ui = globalThis.Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('予選会：' + name, fn, { screen: 'qualifier' });
  }
  // view のとおりの、窓の文字と主ボタンの文言
  function expected(v) {
    var q = v.qualifier;
    var r = q.result;
    if (!r) return { board: '突破の見込み' + v.qualifyChance + '%', next: '予選会に挑む' };
    if (r.passed) return { board: '突破！ラインより ' + ui.span(r.marginSec) + '速い', next: '区間エントリーへ' };
    return { board: '落選突破ラインまで あと' + ui.span(r.marginSec), next: q.dismissed || q.isLastYear ? '契約の判定へ' : '来年の春へ' };
  }
  // いま出ている画面が view のとおりか。違えば理由、合っていれば ''
  function problem(ctx) {
    var v = ui.view();
    var q = v.qualifier;
    var want = expected(v);
    var board = kit.texts(ctx, '.board-window').join();
    if (board !== want.board) return '窓が「' + board + '」（「' + want.board + '」のはず）';
    var squad = kit.texts(ctx, '.squad li').join('／');
    var leavers = kit.texts(ctx, '.leavers li').join('／');
    var wantSquad = q.graduates ? '' : v.members.map(function (m) { return m.name + (m.canRun ? m.rank + ' ' + m.total : '故障'); }).join('／');
    var wantLeavers = (q.graduates || []).map(function (m) { return m.name + '得意 ' + m.specialty.label + '総合 ' + m.rank + ' ' + m.total; }).join('／');
    var able = v.members.filter(function (m) { return m.canRun; }).length;
    var wantTitle = q.graduates ? '走らずに卒業する4年生' : '走れる部員（' + able + '人）' + (able < v.members.length ? 'と故障（' + (v.members.length - able) + '人）' : '');
    if (kit.texts(ctx, '.card h2').join() !== wantTitle) return '見出しが違う: ' + kit.texts(ctx, '.card h2').join();
    if (squad !== wantSquad) return '走れる部員が違う: ' + squad;
    if (leavers !== wantLeavers) return '卒業する4年生が違う: ' + leavers;
    if (q.dismissed !== (ctx.root.textContent.indexOf('2年続けて落ちたため、解任') >= 0)) return '解任の知らせの出方が違う';
    return kit.hudProblem(ctx) || kit.primaryProblem(ctx, want.next) || ui.fitProblems(ctx.root).concat(ui.nowrapProblems(ctx.root), ui.nameFitProblems(ctx.root))[0] || '';
  }

  test('見本の条件', function (ctx) {
    var v = ui.view();
    var q = v.qualifier;
    var is = {
      passed: q.done && q.result.passed,
      failed: q.done && !q.result.passed && !q.dismissed && !q.isLastYear && ctx.root.textContent.indexOf('次に予選会で落ちたら解任') >= 0,
      dismissed: q.dismissed && v.failStreak === 2,
    };
    return ctx.params.preset ? is[ctx.params.preset] === true : !q.done || '回したあとになっている';
  });

  test('窓、部員、卒業生、主ボタンが view のとおり', function (ctx) {
    return problem(ctx) || true;
  });

  test('秒の見せ方', function () {
    var got = [0, 13, -59, 60, -80, 120, 605].map(ui.span).concat([0, -12, 80, -120].map(ui.diff)).join('／');
    return got === '0秒／13秒／59秒／1分／1分20秒／2分／10分5秒／±0秒／−12秒／+1分20秒／−2分' || got;
  });

  // ふつうに遊んで着く結果を順に開き、押して、次の画面まで見る。[シード, 年, 結果, 次の局面]
  var PATHS = [
    [3, 1, '突破', 'entry'],
    [1, 1, '落選', 'recruit'],
    [16, 2, '解任', 'contract'],
    [72, 4, '4年目の落選', 'contract'],
  ];
  test('挑むと結果が出て、次の局面へ進む（突破・落選・解任・4年目の落選）', kit.restoring(function (ctx) {
    for (var i = 0; i < PATHS.length; i++) {
      var where = 'シード' + PATHS[i][0] + '・' + PATHS[i][1] + '年目：';
      ui.sample.reach({ seed: PATHS[i][0], until: function (v) { return v.phase === 'qualifier' && v.year === PATHS[i][1]; } });
      ui.show('qualifier');
      if (problem(ctx)) return where + '回す前の' + problem(ctx);
      kit.primary(ctx).click();
      var q = ui.view().qualifier;
      if (!q || !q.done) return where + '結果が出ない';
      if (problem(ctx)) return where + '回したあとの' + problem(ctx);
      var kind = q.result.passed ? '突破' : q.dismissed ? '解任' : q.isLastYear ? '4年目の落選' : '落選';
      if (kind !== PATHS[i][2]) return where + kind + '（' + PATHS[i][2] + ' のはず。数値を変えたなら、シードを選び直す）';
      kit.primary(ctx).click();
      var phase = ui.app.state ? ui.view().phase : 'contract'; // contract の画面がないあいだは、契約が終わると title に戻る
      if (phase !== PATHS[i][3]) return where + kind + 'の次が ' + phase;
    }
    return true;
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('秒が長くても、故障がいても、崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = original();
    try {
      for (var i = 0; i < 4; i++) {
        var v = JSON.parse(JSON.stringify(base));
        v.members.forEach(function (m, n) { Object.assign(m, { canRun: n % 4 !== 1, total: 100, rank: 'S' }); });
        v.qualifyChance = i ? null : 99;
        v.failStreak = i;
        Object.assign(v.qualifier, {
          done: i > 0,
          result: [null, { passed: true, marginSec: 754 }, { passed: false, marginSec: -754 }, { passed: false, marginSec: -754 }][i],
          dismissed: i === 3,
          isLastYear: i === 2,
          graduates: i > 1 ? v.members.slice(0, 3) : null,
        });
        ui.view = function () { return v; };
        ui.show('qualifier');
        if (problem(ctx)) return (i + 1) + '：' + problem(ctx);
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
