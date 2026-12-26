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
  // いま出ている画面が view のとおりか（演出の途中は、窓のほかは押す前のまま）。違えば理由、合っていれば ''
  function problem(ctx) {
    var cue = ui.app.cue;
    var v = cue ? cue.before : ui.view();
    var q = v.qualifier;
    var want = cue ? { board: '結果は…ラインとの差を計測中', next: ui.motion.skipLabel } : expected(v);
    if (!cue && (ctx.root.hasAttribute('data-beat') || ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy'))) return '演出の印が残っている';
    if (ctx.root.querySelector('.board').getAttribute('data-result') !== (cue ? 'wait' : !q.done ? 'idle' : q.result.passed ? 'passed' : 'failed')) return '窓の印が違う';
    var board = kit.texts(ctx, '.board-window').join();
    if (board !== want.board) return '窓が「' + board + '」（「' + want.board + '」のはず）';
    var squad = kit.texts(ctx, '.squad li').join('／');
    var leavers = kit.texts(ctx, '.leavers li').join('／');
    var wantSquad = q.graduates ? '' : v.members.map(function (m) { return m.name + (m.canRun ? m.rank + ' ' + m.total : '故障'); }).join('／');
    var wantLeavers = (q.graduates || []).map(function (m) { return m.name + kit.suitsText(m.sections) + '向き総合 ' + m.rank + ' ' + m.total; }).join('／');
    var able = v.members.filter(function (m) { return m.canRun; }).length;
    var wantTitle = q.graduates ? '走らずに卒業する4年生' : '走れる部員（' + able + '人）' + (able < v.members.length ? 'と故障（' + (v.members.length - able) + '人）' : '');
    if (kit.texts(ctx, '.card h2').join() !== wantTitle) return '見出しが違う: ' + kit.texts(ctx, '.card h2').join();
    if (squad !== wantSquad) return '走れる部員が違う: ' + squad;
    if (leavers !== wantLeavers) return '卒業する4年生が違う: ' + leavers;
    if (q.dismissed !== (ctx.root.textContent.indexOf('2年続けて落ちたため、解任') >= 0)) return '解任の知らせの出方が違う';
    return kit.hudProblem(ctx, v) || kit.primaryProblem(ctx, want.next) || ui.fitProblems(ctx.root).concat(ui.nowrapProblems(ctx.root), ui.nameFitProblems(ctx.root))[0] || '';
  }

  test('見本の条件', function (ctx) {
    var v = ui.view();
    var q = v.qualifier;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    switch (ctx.params.preset) {
      case 'failed':
        return ctx.root.textContent.indexOf('次に予選会で落ちたら解任') >= 0 || '解任の知らせがない';
      case 'dismissed':
        return v.failStreak === 2 || '続けて落ちた数が ' + v.failStreak;
      case 'wait':
        return (!!ui.app.cue && ui.app.cue.name === 'wait') || '結果を待っている途中でない';
      case 'passed':
        return true;
    }
    return !q.done || '回したあとになっている';
  });

  test('窓、部員、卒業生、主ボタンが view のとおり', function (ctx) {
    return problem(ctx) || true;
  });

  test('秒の見せ方', function () {
    var got = [0, 13, -59, 60, -80, 120, 605].map(ui.span).concat([0, -12, 80, -120].map(ui.diff)).join('／');
    return got === '0秒／13秒／59秒／1分／1分20秒／2分／10分5秒／±0秒／−12秒／+1分20秒／−2分' || got;
  });

  // ふつうに遊んで着く結果を順に開き、押して、次の画面まで見る。[結果, 控えのシード, 次の局面, 決め方]（書き方は samples.js。4年目だけの落選は少ないので、部員をでたらめに選んで出す）
  function kindOf(v) {
    var q = v.qualifier;
    return q.result.passed ? '突破' : q.dismissed ? '解任' : q.isLastYear ? '4年目の落選' : '落選';
  }
  var PATHS = [
    ['突破', 3, 'entry'],
    ['落選', 2, 'recruit'],
    ['解任', 19, 'contract'],
    ['4年目の落選', 91, 'contract', { recruit: 'random' }],
  ].map(function (x) {
    return {
      what: '予選会で' + x[0], kind: x[0], next: x[2], seed: x[1], ai: x[3], press: true,
      until: function (v) { return v.phase === 'qualifier' && !v.qualifier.done; },
      want: function (v) { return kindOf(v) === x[0]; },
    };
  });
  test('挑むと結果が出て、次の局面へ進む（突破・落選・解任・4年目の落選）', kit.restoring(function (ctx) {
    for (var i = 0; i < PATHS.length; i++) {
      var where = PATHS[i].kind + '：';
      ui.sample.find(PATHS[i]);
      ui.show('qualifier');
      if (problem(ctx)) return where + '回す前の' + problem(ctx);
      kit.primary(ctx).click();
      var q = ui.view().qualifier;
      if (!q || !q.done) return where + '結果が出ない';
      if (problem(ctx)) return where + '回したあとの' + problem(ctx);
      kit.primary(ctx).click();
      var phase = ui.app.screen;
      if (phase !== PATHS[i].next) return where + '次が ' + phase;
    }
    return true;
  }));

  // ---- 演出（motion.js）。押したときの効き方は e2e が見る ----

  var AI = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };

  // 突破でも落選でも、押す前の見た目から窓だけが変わる。卒業する4年生も、帯の「次に落ちたら解任」も、まだ出ない
  test('演出：結果を待つあいだ、突破か落選かが、画面のどこにも（属性にも）出ていない', kit.restoring(function (ctx) {
    var original = ui.view;
    if (Object.keys(ui.motion.ms.qualifier).join() !== 'wait' || ui.motion.ms.qualifier.wait > 800) return '段の長さが違う: ' + JSON.stringify(ui.motion.ms.qualifier);
    try {
      for (var i = 0; i < PATHS.length; i++) {
        ui.sample.find(PATHS[i]);
        ui.show('qualifier');
        var top = kit.primary(ctx).getBoundingClientRect().top;
        var idle = original();
        var bad = kit.eachBeat('qualifier', AI, {}, function (cue) {
          if (problem(ctx)) return problem(ctx);
          if (kit.primary(ctx).getBoundingClientRect().top !== top) return '主ボタンが動いた';
          var shown = ctx.root.cloneNode(true);
          cue.events.length = 0;
          // 結果を消した view（押す前と同じ）でも、結果が逆の view でも、同じ見た目
          var other = JSON.parse(JSON.stringify(original()));
          Object.assign(other, { failStreak: 1, exempt: false });
          Object.assign(other.qualifier, { result: { passed: !other.qualifier.result.passed, marginSec: 7 }, dismissed: !other.qualifier.dismissed, graduates: other.qualifier.graduates ? null : other.members.slice(0, 2) });
          for (var k = 0; k < 2; k++) {
            ui.view = [function () { return other; }, function () { return idle; }][k];
            ui.redraw();
            var same = ctx.root.isEqualNode(shown);
            ui.view = original;
            if (!same) return '結果が見えている';
          }
          return '';
        });
        if (bad) return PATHS[i].kind + '：' + bad;
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  test('演出：待っても、途中で止めても、最後の見た目は演出がないときと同じ', kit.withMs('qualifier', 20, function (ctx) {
    return [[0, true], [1, true], [2, true], [1, false]].reduce(function (chain, x) {
      return chain.then(function (bad) {
        if (bad !== true) return bad;
        ui.sample.find(PATHS[x[0]]);
        return kit.playThrough(ctx, 'qualifier', AI, 'wait', x[1]).then(function (why) { return why ? PATHS[x[0]].kind + '：' + why : true; });
      });
    }, Promise.resolve(true));
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('秒が長くても、故障がいても、崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    var base = original();
    try {
      for (var i = 0; i < 4; i++) {
        var v = JSON.parse(JSON.stringify(base));
        v.members.forEach(function (m, n) { Object.assign(m, { canRun: n % 4 !== 1, total: 100, rank: 'S', sections: kit.longSuits }); });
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
